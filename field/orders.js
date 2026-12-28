import { loadout } from "./simulation/ammunition.js";
import { capacity, footprint } from "./operations.js";

let menu, aim;
export function dismissOrders() {
  const hadMenu = !!menu;
  menu?.remove();
  menu = null;
  aim = null;
  return hadMenu;
}
const close = dismissOrders;
function panel(g, title) {
  close();
  menu = document.createElement("section");
  menu.className = "fire-panel";
  menu.setAttribute("aria-label", title);
  menu.unit = g.selectedId;
  menu.engine = g.engine;
  document.body.append(menu);
  const row = add("header", title);
  button("Close", close, false, row);
  return menu;
}
function add(tag, text, parent = menu) {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
}
function button(label, action, disabled = false, parent = menu) {
  const b = add("button", label, parent);
  b.disabled = disabled;
  b.onclick = action;
  return b;
}
function describe(e, t) {
  const occupants = e.ops.units(t).filter((v) => e.isUnitVisibleToPlayer(v));
  const room = occupants.reduce((n, v) => n + footprint(v), 0);
  return [
    t.bridge ? "Bridge" : t.type,
    room + "/" + capacity(t, e.ops.rules) + " spaces",
    "Dig-in limit " + e.fortLimit(t),
    t.damage && "Damage " + t.damage + "/4",
    t.smoke && "Smoke",
    t.fire && "Fire",
    t.wrecks && "Wreckage",
    t.shellHoles?.length && "Shell holes " + t.shellHoles.length,
    t.hedge && t.damage < 3 && "Hedge",
  ]
    .filter(Boolean)
    .join(" · ");
}
export function syncOrders(g) {
  if (
    menu &&
    (g.engine !== menu.engine ||
      !g.isInteractivePlay() ||
      g.view.inspecting ||
      g.engine.state.activeSide !== 0 ||
      menu.unit !== g.selectedId)
  )
    close();
}
export function openOrders(g) {
  const e = g.engine,
    o = e.ops,
    u = e.getUnit(g.selectedId);
  if (!o || !u || u.side || !u.strength) return;
  const f = o.env,
    t = o.tile(u);
  panel(g, "Field orders");
  add("strong", u.name);
  add("p", describe(e, t));
  add(
    "p",
    "Delay " +
      o.delay(u) * 5 +
      "s · fatigue " +
      u.fatigue +
      "/10 · stress " +
      u.stress +
      (u.comms ? "" : " · link lost") +
      (u.parts.length
        ? " · damaged " + u.parts.join(", ") + " · repair via Resupply"
        : ""),
  );
  const wait=o.stoppage(u);
  if(wait) add("p","Clearing weapon stoppage · "+wait+"s remaining");
  const rack=loadout(u);
  if (rack) add("p","Ammunition · AP "+rack.ap+" · HE "+rack.he+" engagements");
  if (rack && rack.capacityAP>0 && rack.capacityAP<u.maxAmmo) {
    const row=add("div","");
    row.setAttribute("role","group");
    row.setAttribute("aria-label","Ammunition preference");
    for (const type of ["Auto","AP","HE"]) {
      const b=button(type,()=>{
        if(type==="Auto")delete u.preferredRound;
        else u.preferredRound=type;
        for(const child of row.children)
          child.setAttribute("aria-pressed",String(child===b));
        g.refreshView();
      },false,row);
      b.setAttribute("aria-pressed",String((u.preferredRound??"Auto")===type));
    }
    add("p","Auto selects by target. If the preferred type runs out, crews use the remaining rounds.");
  }
  if (u.crew) {
    const wounded=u.crew.filter(s=>s.status!=="fit");
    add("p","Crew "+(u.crew.length-wounded.length)+"/"+u.crew.length+
      (wounded.length ? " · wounded "+wounded.map(s=>s.role).join(", ") : ""));
  }
  if (u.team) {
    const specialists = u.team
      .filter((m) => m.role !== "rifle")
      .map((m) => m.role + (m.status === "fit" ? "" : " (" + m.status + ")"));
    add("p", specialists.join(" · "));
  }
  if (o.rules.metricGeometry && !t.bridge && g.isWegoInteractive()) {
    add("strong", "Adjust position within sector");
    const row = add("div", "");
    for (const metres of [-8,8]) {
      const back = u.method === "leg" ? "Back" : "Reverse";
      button((metres<0 ? back : "Advance")+" 8 m", () => {
        if (g.plotShift(u.id,metres).ok) close();
      }, !o.shiftPost(u,metres,true) || e.wegoMoveBudget(u)<1, row);
    }
  }
  add("strong", "Off-map battery");
  add(
    "p",
    "Wind " +
      ["E", "NE", "NW", "W", "SW", "SE"][f.wind] +
      " · " +
      (f.wetness >= 2 ? "soft ground" : "firm ground"),
  );
  if (f.pending) {
    const m = f.pending;
    add(
      "p",
      m.kind.toUpperCase() +
        " on " +
        m.destination +
        " · " +
        (g.activeTurnMode === "wego" ? "T+" + m.at * 5 + "s" : "end of turn"),
    );
    button("Cancel fire mission", () => {
      o.cancel();
      close();
      g.refreshView();
    });
  } else {
    add(
      "p",
      "One mission per turn. Select a visible hex. Shells can scatter and hit friendly troops.",
    );
    const row = add("div", "");
    for (const kind of ["he", "smoke"])
      button(
        (kind === "he" ? "HE" : "Smoke") + " ×" + f[kind],
        () => {
          panel(g, "Target · " + kind.toUpperCase()).classList.add("aiming");
          aim = { kind, id: u.id };
          add("p", "Tap a hex in this observer’s line of sight.");
        },
        !f[kind] || !u.comms,
        row,
      );
  }
}
export function fieldPick(g, tile) {
  const e = g.engine,
    t = e.getTile(tile.key),
    selected = e.getUnit(g.selectedId);
  if (aim) {
    const message = e.ops.request(aim.id, t.key, aim.kind);
    if (message) {
      menu.querySelector("p").textContent = message;
      return true;
    }
    close();
    g.showBanner("Fire mission plotted · " + t.key, "info");
    g.refreshView();
    return true;
  }
  close();
  const units = e.ops.units(t).filter((v) => e.isUnitVisibleToPlayer(v));
  const move =
    selected?.side === 0 && g.reachableMap[t.key]?.cost && units[0]?.side === 0;
  if (!move && units.length < 2) return false;
  panel(g, "Hex " + t.key);
  add("p", describe(e, t));
  if (move)
    button(
      "Move " + selected.name + " here",
      () => {
        close();
        g.commandMove(t.key);
      },
      g.activeTurnMode === "wego" &&
        !e.ops.canReserve(selected, t, g.wegoOrders),
    );
  for (const v of units) {
    button(
      "Select " + v.name + " · " + v.strength + "/" + v.maxStrength,
      () => {
        close();
        g.selectUnit(v.id);
      },
    );
    if (v.side && selected?.side === 0)
      button("Target " + v.name, () => {
        close();
        if (g.activeTurnMode === "wego") {
          const result = g.plotWegoAttack(selected.id, v.id);
          if (!result.ok) g.showBanner(result.reason, "enemy");
        } else if (g.lockedTargetId === v.id) g.commitAttack(v.id);
        else {
          g.lockedTargetId = v.id;
          g.refreshView();
        }
      });
  }
  return true;
}
