// Browser-side authoritative replay and scene exporter for offline Cycles rendering.
// Runs inside the live Iron Front Command page. Never mutates engine.state while
// sampling; every pose comes from v.updateCinema(reviewTime) on the recorded clip.
(function () {
  "use strict";

  function toB64(typed) {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function worldVec3(v, node) {
    const p = v.unitVisuals.values().next().value.root.position.clone();
    return node.getWorldPosition(p);
  }

  function hexOfColor(mat) {
    if (mat && mat.color && typeof mat.color.getHexString === "function")
      return mat.color.getHexString();
    return "ffffff";
  }

  function materialInfo(mat, geomHasColor, geomHasPatina) {
    const info = {
      type: mat ? mat.type : "MeshStandardMaterial",
      color: hexOfColor(mat),
      roughness: mat && mat.roughness !== undefined ? mat.roughness : 0.85,
      metalness: mat && mat.metalness !== undefined ? mat.metalness : 0.05,
      vertexColors: !!(mat && mat.vertexColors) || geomHasColor,
      hasPatina: !!geomHasPatina,
      map: null,
      normalMap: null,
      transparent: !!(mat && mat.transparent),
      alphaTest: mat && mat.alphaTest !== undefined ? mat.alphaTest : 0,
      alphaHash: !!(mat && mat.alphaHash),
      doubleSide: !!(mat && mat.side === 2),
    };
    const texName = (t) => {
      if (!t) return null;
      const src =
        (t.image && t.image.src) ||
        (t.source && t.source.data && t.source.data.src) ||
        "";
      if (!src) return "canvas";
      const parts = src.split("/");
      return parts[parts.length - 1] || null;
    };
    info.map = texName(mat && mat.map);
    info.normalMap = texName(mat && mat.normalMap);
    info.matKey = JSON.stringify([
      info.type, info.color, info.map, info.normalMap, info.vertexColors,
      info.hasPatina, info.roughness.toFixed(2), info.metalness.toFixed(2),
      info.doubleSide, info.transparent, info.alphaTest.toFixed(3),
    ]);
    return info;
  }

  // Extract geometry of mesh relative to pivotNode into flat arrays (Three axes).
  function meshArraysRelative(geometry, mesh, pivotNode, M4, V3) {
    geometry.computeBoundingBox();
    const inv = new M4().copy(pivotNode.matrixWorld).invert();
    const rel = inv.multiply(mesh.matrixWorld);
    const posAttr = geometry.attributes.position;
    const norAttr = geometry.attributes.normal;
    const uvAttr = geometry.attributes.uv;
    const colAttr = geometry.attributes.color;
    const patAttr = geometry.attributes.patina;
    const n = posAttr.count;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const col = colAttr ? new Float32Array(n * 3) : null;
    const pat = patAttr ? new Float32Array(n * 3) : null;
    const covAttr = geometry.attributes.cover;
    const cov = covAttr ? new Float32Array(n * 3) : null;
    const e = rel.elements;
    // Exact normal matrix = cofactor(A) / det(A) applied to normal column vectors.
    const r00 = e[0], r01 = e[4], r02 = e[8];
    const r10 = e[1], r11 = e[5], r12 = e[9];
    const r20 = e[2], r21 = e[6], r22 = e[10];
    const c00 = r11 * r22 - r12 * r21;
    const c01 = -(r10 * r22 - r12 * r20);
    const c02 = r10 * r21 - r11 * r20;
    const c10 = -(r01 * r22 - r02 * r21);
    const c11 = r00 * r22 - r02 * r20;
    const c12 = -(r00 * r21 - r01 * r20);
    const c20 = r01 * r12 - r02 * r11;
    const c21 = -(r00 * r12 - r02 * r10);
    const c22 = r00 * r11 - r01 * r10;
    const det = r00 * c00 + r01 * c10 + r02 * c20 || 1.0;
    const invDet = 1.0 / det;

    const tmp = new V3();
    for (let i = 0; i < n; i++) {
      const x = posAttr.getX(i), y = posAttr.getY(i), z = posAttr.getZ(i);
      pos[i * 3] = e[0] * x + e[4] * y + e[8] * z + e[12];
      pos[i * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      pos[i * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (norAttr) {
        const nx = norAttr.getX(i), ny = norAttr.getY(i), nz = norAttr.getZ(i);
        const rx = (c00 * nx + c01 * ny + c02 * nz) * invDet;
        const ry = (c10 * nx + c11 * ny + c12 * nz) * invDet;
        const rz = (c20 * nx + c21 * ny + c22 * nz) * invDet;
        const len = Math.hypot(rx, ry, rz) || 1;
        nor[i * 3] = rx / len;
        nor[i * 3 + 1] = ry / len;
        nor[i * 3 + 2] = rz / len;
      } else {
        nor[i * 3 + 1] = 1;
      }
      if (uvAttr) {
        uv[i * 2] = uvAttr.getX(i);
        uv[i * 2 + 1] = uvAttr.getY(i);
      }
      if (col) {
        col[i * 3] = colAttr.getX(i);
        col[i * 3 + 1] = colAttr.getY(i);
        col[i * 3 + 2] = colAttr.getZ(i);
      }
      if (pat) {
        pat[i * 3] = patAttr.getX(i);
        pat[i * 3 + 1] = patAttr.getY(i);
        pat[i * 3 + 2] = patAttr.getZ(i);
      }
      if (cov) {
        cov[i * 3] = covAttr.getX(i);
        cov[i * 3 + 1] = covAttr.getY(i);
        cov[i * 3 + 2] = covAttr.getZ(i);
      }
    }
    void tmp;
    let idx;
    if (geometry.index) {
      idx = new Uint32Array(geometry.index.count);
      for (let i = 0; i < idx.length; i++) idx[i] = geometry.index.getX(i);
    } else {
      idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
    }
    return {
      pos: toB64(pos),
      nor: toB64(nor),
      uv: toB64(uv),
      col: col ? toB64(col) : null,
      pat: pat ? toB64(pat) : null,
      cov: cov ? toB64(cov) : null,
      idx: toB64(idx),
      n: n,
      m: idx.length,
    };
  }

  function nodePathFrom(root, node) {
    const path = [];
    let cur = node;
    while (cur && cur !== root) {
      const idx = cur.parent.children.indexOf(cur);
      if (idx < 0) return null;
      path.unshift(idx);
      cur = cur.parent;
    }
    return cur === root ? path : null;
  }

  function resolvePath(root, path) {
    let cur = root;
    for (const idx of path) {
      if (!cur || !cur.children[idx]) return null;
      cur = cur.children[idx];
    }
    return cur;
  }

  // Build selected pivot tree and owned prototype geometry for an archetype template.
  function buildArchetypeTemplate(id, u, archetype, method) {
    const { rig } = u;
    const selected = [];
    const slotOf = new Map();
    const addPivot = (node, label) => {
      if (!node || slotOf.has(node)) return slotOf.get(node);
      slotOf.set(node, selected.length);
      selected.push({ node, label });
      return selected.length - 1;
    };

    const imported = !!(rig.detail && rig.detail.full && rig.detail.full.length);
    addPivot(u.root, "root");
    if (u.body && u.body !== u.root) addPivot(u.body, "body");
    if (rig.suspension) addPivot(rig.suspension, "suspension");
    if (rig.turret) addPivot(rig.turret, "turret");
    if (rig.gun) addPivot(rig.gun, "gun");
    if (rig.recoilSlide) addPivot(rig.recoilSlide, "recoilSlide");
    if (rig.muzzle) addPivot(rig.muzzle, "muzzle");

    if (imported) {
      rig.detail.full.forEach((m, j) => addPivot(m, "full" + j));
      // Wheels that exist outside detail (proxy wheels are hidden when detail on;
      // include rig.wheels only if they own visible meshes not in proxy).
    } else if (rig.wheels) {
      rig.wheels.forEach((w, j) => addPivot(w, "wheel" + j));
    }

    const drive = rig.tracks;
    if (drive) {
      if (!imported) drive.gear?.forEach((mesh,i) => addPivot(mesh,"runningGear"+i));
      addPivot(drive.mesh, "shoe");
    }
    // Templates are shared by full and understrength squads. Keep both
    // leg variants, then select one per soldier and frame during playback.
    const toggled = new Set();
    rig.soldiers.forEach((man, i) => {
      const prefix = "s"+i+"_";
      toggled.add(man.group);
      addPivot(man.group,prefix+"stance");
      for (const part of ["upper","head","leftArm","rightArm","rifle"])
        addPivot(man[part],prefix+part);
      for (const side of ["leftLeg","rightLeg"]) {
        const leg=man[side];
        toggled.add(leg.straight);
        toggled.add(leg.flex);
        addPivot(leg,prefix+side);
        for (const key of ["top","calf","boot"])
          addPivot(leg.joints[key],prefix+side+"_"+key);
      }
    });

    // Compute parent pivot slot for each selected node (nearest selected ancestor).
    const pivots = selected.map(({ node, label }) => {
      let p = node.parent;
      while (p && !slotOf.has(p)) p = p.parent;
      return {
        label,
        path: nodePathFrom(u.root, node),
        parentSlot: p && slotOf.has(p) ? slotOf.get(p) : -1,
      };
    });

    const proxySet = new Set(imported ? rig.detail.proxy : []);
    const detailSet = new Set(imported ? rig.detail.full : []);
    if (drive) detailSet.add(drive.mesh);
    const slots = selected.map(() => new Map());

    const considerMesh = (mesh) => {
      if (!mesh.isMesh || mesh.isSprite) return;
      if (imported && !detailSet.has(mesh)) return;
      if (proxySet.has(mesh)) return;
      if (mesh.userData && mesh.userData.isLabel) return;
      const isDetailPart = imported && detailSet.has(mesh);
      // Skip straight/flex hidden subtrees and label-like flat overlays.
      let anc = mesh;
      let visibleUp = true;
      while (anc && anc !== u.body) {
        if (!anc.visible && !toggled.has(anc)) { visibleUp = false; break; }
        anc = anc.parent;
      }
      if (!isDetailPart && !visibleUp) return;
      let owner = slotOf.has(mesh) ? mesh : mesh.parent;
      while (owner && !slotOf.has(owner)) owner = owner.parent;
      if (!owner || !slotOf.has(owner)) return;
      const slot = slotOf.get(owner);
      const m = mesh.material;
      if (Array.isArray(m)) return; // no multi-material groups in these rigs
      const geom = mesh.geometry;
      const info = materialInfo(
        m,
        !!(geom.attributes && geom.attributes.color),
        !!(geom.attributes && geom.attributes.patina),
      );
      const data = meshArraysRelative(geom, mesh, owner, u.root.matrix.constructor, u.root.position.constructor);
      if (!slots[slot].has(info.matKey)) slots[slot].set(info.matKey, []);
      slots[slot].get(info.matKey).push({ info, data });
    };

    if (imported) {
      for (const m of detailSet) considerMesh(m);
    } else if (u.body) {
      u.body.traverse(considerMesh);
    }

    const templatePivots = pivots.map((p, slot) => ({
      label: p.label,
      path: p.path,
      parentSlot: p.parentSlot,
      groups: [...slots[slot].entries()].map(([key, items]) => ({
        matKey: key,
        material: items[0].info,
        meshes: items.map((x) => x.data),
      })),
    }));

    // One mesh prototype and a small path table replace hundreds of
    // redundant matrices per frame. Distances and suspension are recorded.
    const track = drive && {
      count: drive.count, pitch: drive.pitch, rear: drive.rear, offset: drive.offset,
      road: drive.axles.map(w=>w[1]),
      path: drive.loop.points.map(p=>[p.at,p.z,p.y]),
    };
    return { archetype, imported, pivots: templatePivots, track };
  }

  function selectedNodesForTemplate(u, template) {
    return template.pivots.map((p) => resolvePath(u.root, p.path));
  }

  // Exact muzzle world position and firing direction at current pose.
  function muzzleInfo(u) {
    const rig = u.rig;
    if (!rig.muzzle) return null;
    const V3 = u.root.position.constructor;
    const q = rig.muzzle.getWorldQuaternion(rig.muzzle.quaternion.clone());
    const pos = rig.muzzle.getWorldPosition(new V3());
    const dir = new V3(0, 0, 1).applyQuaternion(q).normalize();
    return {
      pos: [pos.x, pos.y, pos.z],
      dir: [dir.x, dir.y, dir.z],
    };
  }

  // Port of director.js stepLeg + followSquad for optional infantry near-impact
  // reactions evaluated on film time; disabled by default (use recorded rig).
  window.IFCExport = {
    async startRecording(opts) {
      const scenario = opts.scenario || "havel-gate";
      const difficulty = opts.difficulty || "standard";
      const rounds = opts.rounds || 3;
      const orderPlan = opts.orderPlan || "havel-west-duel";
      window.dbg = window.__IRON_DEBUG__;
      window.v = game.view;
      game.crewSight = !!opts.crewSight;
      dbg.startMission(scenario, difficulty);
      const initialStateJSON = JSON.stringify(dbg.getState());
      const ordersByRound = [];
      const aiOrdersByRound = [];
      let beforeFinalRoundJSON = null;
      const log = [];

      const bestRoadMove = (id, targetX, targetZ) => {
        const eng = game.engine, u = eng.getUnit(id);
        if (!u || u.strength <= 0) return;
        const reach = eng.computeReachable(id);
        let bestK = null, bestScore = 1e9;
        for (const k of Object.keys(reach)) {
          const t = eng.getTile(k), e = reach[k];
          if (!t || e.cost <= 0 || (t.type === "river" && !t.bridge)) continue;
          const w = v.worldForKey(k, eng);
          const score = Math.hypot(w.x - targetX, w.z - targetZ) - (t.road ? 4.0 : 0) + e.cost * 0.2;
          if (score < bestScore) { bestScore = score; bestK = k; }
        }
        if (bestK) {
          const r = dbg.plotWegoMove(id, bestK);
          log.push({ cmd: "move", id, key: bestK, ok: r.ok, reason: r.reason || null });
        }
      };

      for (let round = 1; round <= rounds; round++) {
        dbg.autoPlotWegoPlayer();
        if (orderPlan === "havel-west-duel") {
          if (round === 1) {
            bestRoadMove(1, 12.68, 14.64);
            bestRoadMove(4, 21.13, 16.47);
            bestRoadMove(5, 14.79, 20.13);
          } else {
            for (const sid of [1, 4, 5, 7]) {
              const ok12 = dbg.plotWegoAttack(sid, 12);
              if (!ok12.ok) dbg.plotWegoAttack(sid, 13);
            }
            if (round === 3) bestRoadMove(5, 13.5, 18.3);
          }
        }
        ordersByRound.push({ round, orders: dbg.getWegoOrders() });
        aiOrdersByRound.push({ round, orders: dbg.planWegoAi() });
        if (round === rounds) beforeFinalRoundJSON = JSON.stringify(dbg.getState());
        const r = dbg.executeWego(true);
        if (!r.ok) throw new Error("WEGO execute failed at round " + round + ": " + r.reason);
        if (round < rounds) {
          dbg.watchTurnReview();
          dbg.skipPlayback();
        }
      }

      const postTurnStateJSON = JSON.stringify(dbg.getState());
      const rawTurnEvents = JSON.parse(JSON.stringify(dbg.getTurnEvents()));
      dbg.watchTurnReview();
      await Promise.all(v.battlefieldTextures.map((t) => t.userData.pending && t.userData.pending.decode && t.userData.pending.decode()));
      v.sun.shadow.mapSize.set(1024, 1024);
      v.setQuality("high");
      v.resize(1280, 720);
      game.refreshView();
      v.resize(1280, 720);
      const c = v.cinema;
      if (!c.directed) throw new Error("Expected directed cinema review after watchTurnReview");

      const scaleMod = await import("./field/scale.js");
      const worldMetre = scaleMod.worldMetre;
      const metre = scaleMod.metre;

      // Pick origin at the westernmost bridge crossing (West Crossing of Havel Gate).
      const crossings = v.landscape.crossings;
      const west = crossings.slice().sort((a, b) => a.x - b.x)[0];
      const originScene = [west ? west.x : 0, 0.24, west ? west.z : 0];

      const tiles = game.engine.state.tiles.map((t) => {
        const w = v.worldForKey(t.key, game.engine);
        return {
          key: t.key, q: t.q, r: t.r, col: t.col, row: t.row, type: t.type,
          road: t.road, bridge: t.bridge, height: t.height,
          wx: w.x, wy: w.y, wz: w.z,
        };
      });

      const steps = c.steps.map((s, index) => ({
        index,
        kind: s.kind,
        start: s.start,
        duration: s.duration,
        muzzleAt: s.muzzleAt,
        impact: s.impact,
        total: s.total,
        path: s.path.map((p) => [p.x, p.y, p.z]),
        event: s.event
          ? {
              type: s.event.type,
              unitId: s.event.unitId,
              targetId: s.event.targetId,
              from: s.event.from,
              to: s.event.to,
              position: s.event.position,
              support: !!s.event.support,
              opportunity: !!s.event.opportunity,
              midMove: !!s.event.midMove,
              casualties: s.event.casualties || 0,
              sourceVisible: s.event.sourceVisible !== false,
              ammoAfter: s.event.ammoAfter,
              outcome: s.event.outcome || null,
              facingZone: s.event.facingZone || null,
              immobilized: !!s.event.immobilized,
              pulse: s.event.pulse,
              simTime: s.event.simTime,
              text: s.event.text,
            }
          : null,
      }));

      const effects = c.effects.map((e, index) => ({
        index,
        kind: e.kind,
        time: e.time,
        endTime: e.endTime,
        duration: e.duration,
        arc: e.arc,
        from: e.from ? [e.from.x, e.from.y, e.from.z] : [0, 0, 0],
        to: e.to ? [e.to.x, e.to.y, e.to.z] : [0, 0, 0],
        count: e.count || 0,
        casualties: e.casualties || 0,
        seed: e.seed || 0,
        scale: e.scale !== undefined ? e.scale : 1,
        small: !!e.small,
        targetId: e.targetId !== undefined ? e.targetId : null,
        outcome: e.outcome || null,
        approach: e.approach ? [e.approach.x, e.approach.y, e.approach.z] : null,
      }));

      const units = game.engine.state.units.map((u0) => {
        const base = c.baseUnits.get(u0.id);
        const u = v.unitVisuals.get(u0.id);
        return {
          id: u0.id,
          archetype: u0.archetype,
          name: u0.name,
          shortName: u0.shortName,
          side: u0.side,
          cls: u0.cls,
          method: u0.method,
          imported: !!(u && u.rig.detail && u.rig.detail.full && u.rig.detail.full.length),
          hasSoldiers: !!(u && u.rig.soldiers && u.rig.soldiers.length),
          soldierCount: u && u.rig.soldiers ? u.rig.soldiers.length : 0,
          maxRecoil: u && u.rig.maxRecoil !== undefined ? u.rig.maxRecoil : 0,
          wheelRadius: u && u.rig.wheelRadius !== undefined ? u.rig.wheelRadius : 0,
          baseStrength: base ? base.strength : u0.strength,
          finalStrength: u0.strength,
          baseSuppression: base ? base.suppression : u0.suppression,
          q: u0.q, r: u0.r,
          deathReviewTime: c.unitDeathTime.has(u0.id) ? c.unitDeathTime.get(u0.id) : null,
          wreckVisibleFrom: c.wreckVisibleFrom.has(u0.id) ? c.wreckVisibleFrom.get(u0.id) : null,
          profile: scaleMod.profiles[u0.archetype] || null,
        };
      });

      window.__CINE_SESSION__ = {
        v, c, game, originScene, worldMetre, metre,
        secondsAt: (await import("./field/replayClock.js")).secondsAt,
      };

      return {
        scenario, difficulty, rounds, orderPlan,
        weather: c.clip.weather,
        clipRound: c.clip.round,
        clipEvents: c.clip.events,
        observations: c.clip.observations || [],
        clipInitialUnits: c.clip.initialUnits,
        clipFinalUnits: c.clip.finalUnits,
        initialStateJSON, postTurnStateJSON, beforeFinalRoundJSON,
        ordersByRound, aiOrdersByRound, rawTurnEvents, log,
        worldMetre, metre, bridgeClear: scaleMod.bridgeClear,
        profiles: scaleMod.profiles,
        originScene,
        mapWidth: v.fieldSurface.geometry.parameters.width,
        mapDepth: v.fieldSurface.geometry.parameters.height,
        reviewDuration: c.duration,
        reviewFilmDuration: c.film ? c.film.duration : null,
        gameShots: c.film ? c.film.shots.map((s) => ({
          kind: s.kind, id: s.id, at: s.at, length: s.length, start: s.start, end: s.end,
          // Absolute (review, step) pairs strictly inside this take.
          knots: c.reviewClock.filter(([, step]) => step > s.start && step < s.end),
        })) : [],
        crossings, lots: v.landscape.lots,
        roads: v.landscape.roads.map((r) => r.map((p) => ({ x: p.x, z: p.z }))),
        tiles, steps, effects, units,
      };
    },

    // Export static scenery and per-archetype unit templates. Returns JSON with base64 arrays.
    exportGeometry(opts) {
      const { v, originScene, worldMetre } = window.__CINE_SESSION__;
      const { M4, V3 } = (() => {
        const u = v.unitVisuals.values().next().value;
        return { M4: u.root.matrix.constructor, V3: u.root.position.constructor };
      })();

      // Static meshes: fieldSurface (terrain), horizon skirt, river water.
      const statics = [];
      v.battlefieldRoot.children.forEach((ch, idx) => {
        if (!ch.isMesh || ch.isInstancedMesh) return;
        ch.geometry.computeBoundingBox();
        const geom = ch.geometry;
        const mapSrc =
          (ch.material && ch.material.map && ch.material.map.image && ch.material.map.image.src) || "";
        const name = mapSrc.split("/").pop();
        const b = geom.boundingBox;
        const nverts = geom.attributes.position.count;
        const spanY = b.max.y - b.min.y;
        const isTerrain = ch === v.fieldSurface;
        const isHorizon = name === "aerial_grass_rock_diff.jpg" && nverts > 1000 && nverts < 100000;
        const isWater = !isTerrain && !isHorizon && spanY < 1e-4 && nverts > 100000;
        let role = null;
        if (isTerrain) role = "terrain";
        else if (isHorizon) role = "horizon";
        else if (isWater) role = "water";
        if (!role) return;
        ch.updateMatrixWorld(true);
        const data = meshArraysRelative(geom, ch, ch, M4, V3); // local to ch
        statics.push({
          role, index: idx, material: materialInfo(ch.material, !!geom.attributes.color, false),
          worldMatrix: Array.from(ch.matrixWorld.elements),
          mesh: data,
        });
      });
      // Instanced scenery in battlefieldRoot with count > 0. Group sub-batches that
      // share identical instanceMatrix arrays into one prototype with parts.
      const instBatches = [];
      v.battlefieldRoot.traverse((o) => {
        if (o.isInstancedMesh && o.count > 0 && !o.userData.dynamic && !(o.userData.damageStage>0)) {
          const arr = o.instanceMatrix.array.slice(0, o.count * 16);
          const b64 = toB64(new Float32Array(arr));
          const geom = o.geometry;
          geom.computeBoundingBox();
          o.updateMatrixWorld(true);
          instBatches.push({
            matricesB64: b64,
            count: o.count,
            batchMatrix: Array.from(o.matrixWorld.elements),
            part: {
              info: materialInfo(o.material, !!geom.attributes.color, false),
              data: meshArraysRelative(geom, o, o, M4, V3), // relative to o -> local geometry
            },
            bbox: [geom.boundingBox.min.x, geom.boundingBox.min.y, geom.boundingBox.min.z, geom.boundingBox.max.x, geom.boundingBox.max.y, geom.boundingBox.max.z],
          });
        }
      });
      const groups = new Map();
      for (const b of instBatches) {
        const key = b.matricesB64;
        if (!groups.has(key)) groups.set(key, { count: b.count, matricesB64: key, batchMatrix: b.batchMatrix, parts: [], bboxes: [] });
        const g = groups.get(key);
        g.parts.push(b.part);
        g.bboxes.push(b.bbox);
      }
      const instancedGroups = [...groups.values()];

      // Unit archetype templates (only for units present in scene).
      const templates = {};
      for (const [id, u] of [...v.unitVisuals.entries()].sort((a, b) => a[0] - b[0])) {
        const simU = window.__CINE_SESSION__.game.engine.getUnit(id);
        const arch = simU.archetype;
        if (!templates[arch]) {
          u.root.updateMatrixWorld(true);
          templates[arch] = buildArchetypeTemplate(id, u, arch, simU.method);
        }
      }

      // High-resolution ground height & road mask sampling grid (in scene units).
      const gridN = opts.gridN || 256;
      v.fieldSurface.geometry.computeBoundingBox();
      const bb = v.fieldSurface.geometry.boundingBox;
      const gx0 = bb.min.x, gz0 = bb.min.z, gx1 = bb.max.x, gz1 = bb.max.z;
      const heights = new Float32Array(gridN * gridN);
      const travelH = new Float32Array(gridN * gridN);
      for (let j = 0; j < gridN; j++) {
        const z = gz0 + ((gz1 - gz0) * j) / (gridN - 1);
        for (let i = 0; i < gridN; i++) {
          const x = gx0 + ((gx1 - gx0) * i) / (gridN - 1);
          heights[j * gridN + i] = v.soilHeight(x, z);
          travelH[j * gridN + i] = v.filmGround({ x, z });
        }
      }

      // Exact road/contact-shadow/rut mask canvas matching renderer.js.
      const N = 2048;
      const cv = document.createElement("canvas");
      cv.width = N; cv.height = N;
      const ctx = cv.getContext("2d");
      const width = gx1 - gx0, depth = gz1 - gz0;
      const cx = (gx0 + gx1) / 2, cz = (gz0 + gz1) / 2;
      ctx.fillStyle = "#00ff00";
      ctx.fillRect(0, 0, N, N);
      ctx.scale(N / width, N / depth);
      ctx.translate(width / 2 - cx, depth / 2 - cz);
      v.landscape.paint(ctx);
      for (const site of v.landscape.lots) {
        const r = 0.69, amount = 0.87, offset = 0.036;
        const grad = ctx.createRadialGradient(site.x + offset, site.z + offset / 2, 0, site.x + offset, site.z + offset / 2, r);
        grad.addColorStop(0, "rgba(0,0,0," + amount + ")");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(site.x + offset - r, site.z + offset / 2 - r, 2 * r, 2 * r);
      }
      const maskPixels = ctx.getImageData(0, 0, N, N).data;
      // Sample R (road), G (contact shadow), B (rut) into the grid for fast CPU tests.
      const roadR = new Float32Array(gridN * gridN);
      const rutB = new Float32Array(gridN * gridN);
      for (let j = 0; j < gridN; j++) {
        const z = gz0 + ((gz1 - gz0) * j) / (gridN - 1);
        for (let i = 0; i < gridN; i++) {
          const x = gx0 + ((gx1 - gx0) * i) / (gridN - 1);
          const px = Math.max(0, Math.min(N - 1, Math.round(((x - gx0) / width) * (N - 1))));
          const py = Math.max(0, Math.min(N - 1, Math.round(((z - gz0) / depth) * (N - 1))));
          roadR[j * gridN + i] = maskPixels[(py * N + px) * 4] / 255;
          rutB[j * gridN + i] = maskPixels[(py * N + px) * 4 + 2] / 255;
        }
      }

      const result = {
        originScene, worldMetre,
        grid: {
          n: gridN, gx0, gz0, gx1, gz1,
          heights: toB64(heights),
          travel: toB64(travelH),
          road: toB64(roadR),
          rut: toB64(rutB),
        },
        roadMaskPng: cv.toDataURL("image/png").split(",")[1],
        statics, instancedGroups, templates,
      };
      window.__CINE_GEOM_CACHE__ = result;
      return result;
    },

    // Sample rig local transforms at each review time in `rTimes` (film-ordered per
    // frame). Also records unit world positions, muzzle world position & direction,
    // visibility, wreck flags, active recorded effects, and soldier leg info.
    sampleFrames(rTimes) {
      const { v, c, game } = window.__CINE_SESSION__;
      const sceneGeo = window.__CINE_GEOM_CACHE__;
      const templates = sceneGeo.templates;
      const V3 = v.unitVisuals.values().next().value.root.position.constructor;
      const M4 = v.unitVisuals.values().next().value.root.matrix.constructor;

      // Cache resolved pivot nodes per unit id from template paths.
      const unitNodes = new Map();
      for (const [id, u] of v.unitVisuals) {
        const arch = game.engine.getUnit(id).archetype;
        const t = templates[arch];
        unitNodes.set(id, selectedNodesForTemplate(u, t));
      }

      const frames = [];
      for (let fi = 0; fi < rTimes.length; fi++) {
        const r = rTimes[fi];
        v.updateCinema(r);
        v.scene.updateMatrixWorld(true);
        const unitRows = [];
        const activeEffects = [];
        for (const e of c.effects) {
          if (e.time <= v.elapsed && v.elapsed < e.endTime) {
            activeEffects.push(e.index);
          }
        }
        const sortedIds = [...v.unitVisuals.keys()].sort((a, b) => a - b);
        for (const id of sortedIds) {
          const u = v.unitVisuals.get(id);
          const nodes = unitNodes.get(id);
          const rootInv = new M4().copy(u.root.matrixWorld).invert();
          const pivots = [];
          for (let s = 0; s < nodes.length; s++) {
            const node = nodes[s];
            if (!node) { pivots.push(null); continue; }
            // Local matrix relative to parent selected pivot (or identity parent).
            let m;
            const ps = templates[game.engine.getUnit(id).archetype].pivots[s].parentSlot;
            if (ps >= 0 && nodes[ps]) {
              const pinv = new M4().copy(nodes[ps].matrixWorld).invert();
              m = pinv.multiply(node.matrixWorld);
            } else {
              m = new M4().copy(node.matrixWorld);
            }
            pivots.push(Array.from(m.elements));
          }
          const wp = u.root.position;
          const mi = muzzleInfo(u);
          unitRows.push({
            id,
            visible: !!u.root.visible,
            wreck: !!u.wreckApplied,
            rootPos: [wp.x, wp.y, wp.z],
            muzzle: mi,
            pivots,
            figures: u.rig.soldiers.map(m => !m.group.visible ? 0 : m.leftLeg.flex.visible ? 2 : 1),
            belts: u.rig.tracks?.travel.map((t, side)=>[t,...u.rig.tracks.springs[side]]),
            speedEnv: c.unitMoveInfo.get(id) ? c.unitMoveInfo.get(id).speedEnv : 0,
            inMoveInfo: c.unitMoveInfo.has(id),
            yaw: c.unitYaws.get(id) !== undefined ? c.unitYaws.get(id) : 0,
          });
        }
        frames.push({ r, stepTime: v.elapsed, activeEffects, units: unitRows });
      }

      // Map step-clock time i to director clock r via exact inverse of sampleFilm.
      const reviewClockForStep = step =>
        window.__CINE_SESSION__.secondsAt(c.reviewClock, step);

      // Record exact strike fire muzzle positions/directions at exact tFire step-clock times.
      const strikeMuzzles = [];
      for (let si = 0; si < c.steps.length; si++) {
        const s = c.steps[si];
        if (s.kind !== "strike" || !s.event) continue;
        if (s.event.sourceVisible === false) continue; // hidden shooter: never expose muzzle
        const iFire = s.start + (s.muzzleAt || 0.14);
        const rFire = reviewClockForStep(iFire);
        v.updateCinema(rFire);
        v.scene.updateMatrixWorld(true);
        const u = v.unitVisuals.get(s.event.unitId);
        const mi = u ? muzzleInfo(u) : null;
        strikeMuzzles.push({
          stepIndex: si,
          iFire, rFire, stepTimeActual: v.elapsed, rImpactStep: s.start + (s.impact || 0.5),
          unitId: s.event.unitId, targetId: s.event.targetId,
          visibleAtFire: u ? u.root.visible : false,
          muzzle: mi,
        });
      }
      v.updateCinema(0);
      void V3;
      return { frames, strikeMuzzles };
    },

    // Re-execute the final recorded turn from saved planning state with recorded
    // player and AI orders; assert identical outcomes, RNG state and positions.
    verifySimulation(record) {
      const finalR = record.rounds;
      const playerRow = record.ordersByRound.find((r) => r.round === finalR);
      const aiRow = record.aiOrdersByRound.find((r) => r.round === finalR);
      const liveStateBefore = JSON.stringify(game.engine.state);
      const E = game.engine.constructor.fromSaved(JSON.parse(record.beforeFinalRoundJSON));
      const res = E.executeWegoTurn(playerRow.orders, aiRow.orders);
      const resimState = E.state;
      const origState = JSON.parse(record.postTurnStateJSON);
      const fields = ["id", "q", "r", "strength", "suppression", "ammo"];
      const mismatches = [];
      for (const u0 of origState.units) {
        const u1 = resimState.units.find((x) => x.id === u0.id);
        for (const f of fields) {
          const a = u0[f] || 0;
          const b = u1 ? (u1[f] || 0) : 0;
          if (a !== b) mismatches.push({ id: u0.id, field: f, expected: a, got: b });
        }
        const imA = !!u0.immobilized, imB = !!(u1 && u1.immobilized);
        if (imA !== imB) mismatches.push({ id: u0.id, field: "immobilized", expected: imA, got: imB });
      }
      return {
        ok: res.ok && mismatches.length === 0 && resimState.rngState === origState.rngState && resimState.round === origState.round,
        rngMatch: resimState.rngState === origState.rngState,
        expectedRng: origState.rngState,
        gotRng: resimState.rngState,
        mismatches: mismatches.slice(0, 20),
        liveStateUntouched: JSON.stringify(game.engine.state) === liveStateBefore,
      };
    },
  };
})();

