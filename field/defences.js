import { kit } from "./kit.js";

export function fieldMesh(name, Geometry, Attribute) {
  const [positions, indices, rgb, materials] = kit[name];
  const g = new Geometry();
  g.setAttribute(
    "position",
    new Attribute(
      Float32Array.from(positions, (v) => v / 100000),
      3,
    ),
  );
  g.setAttribute(
    "color",
    new Attribute(
      Float32Array.from(rgb, (v) => (v / 255) ** 2.2),
      3,
    ),
  );
  g.setAttribute(
    "uv",
    new Attribute(Float32Array.from(materials.flatMap((n) => [n, 0])), 2),
  );
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Walls are fixed to a unit's position, independent of tactical counter scale.
export function sandbags(view, engine, Geometry, Attribute, Mesh, facing) {
  if (!engine.ops) return () => {};
  const walls = ["bags", "bags2"].map((name) =>
    view.geometry(fieldMesh(name, Geometry, Attribute)),
  );
  const material = view.material({ vertexColors: true, roughness: 0.98 });
  const sites = [];
  for (const u of engine.state.units)
    if (u.cls === "infantry") {
      const wall = new Mesh(walls[u.id % 2], material);
      wall.userData.dynamic = true;
      wall.castShadow = wall.receiveShadow = true;
      wall.visible = false;
      view.battlefieldRoot.add(wall);
      sites.push([u.id, wall]);
    }
  return () => {
    for (const [id, wall] of sites) {
      const u = view.cinema
        ? view.cinema.runtimeUnits.get(id)
        : engine.getUnit(id);
      const root = view.unitVisuals.get(id).root;
      wall.visible =
        !!u &&
        root.visible &&
        u.strength > 0 &&
        u.entrenchment >= 3 &&
        !u.movedThisTurn;
      if (!wall.visible) continue;
      const yaw = facing(u);
      wall.rotation.y = yaw;
      const x = root.position.x + Math.sin(yaw) * 0.21,
        z = root.position.z + Math.cos(yaw) * 0.21;
      wall.position.set(x, view.filmGround({ x, z }) - 0.01, z);
    }
  };
}
