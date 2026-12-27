// World-space relief around logged HE impacts. Preserve each affected
// vertex's original height so a seek never compounds a previous excavation.
import { worldMetre } from "./scale.js";

export function soilRelief(radius) {
  const bowl = Math.max(0, 1 - (radius / 2.6) ** 2);
  const lip = Math.max(0, 1 - ((radius - 2.9) / 1.1) ** 2);
  return worldMetre * (.09 * lip * lip - .31 * bowl * bowl);
}

export function deformGround(geometry, columns, rows) {
  const pos = geometry.attributes.position;
  const stride = columns + 1;
  const left = pos.getX(0), top = pos.getZ(0);
  const dx = (pos.getX(columns) - left) / columns;
  const dz = (pos.getZ(rows * stride) - top) / rows;
  const saved = new Map();
  let previous = "";
  return holes => {
    const key = holes.map(p => p.x + "," + p.z).join("/");
    if (key === previous) return saved.size;
    previous = key;
    for (const [index,y] of saved) pos.setY(index,y);
    saved.clear();
    const extent = 4 * worldMetre;
    for (const {x,z} of holes) {
      const x0 = Math.max(0,Math.ceil((x - extent - left) / dx));
      const x1 = Math.min(columns,Math.floor((x + extent - left) / dx));
      const z0 = Math.max(0,Math.ceil((z - extent - top) / dz));
      const z1 = Math.min(rows,Math.floor((z + extent - top) / dz));
      for (let row=z0;row<=z1;row++) for (let col=x0;col<=x1;col++) {
        const index = row * stride + col;
        const d = Math.hypot(pos.getX(index)-x,pos.getZ(index)-z);
        const offset = soilRelief(d/worldMetre);
        if (!offset) continue;
        const old = pos.getY(index);
        if (!saved.has(index)) saved.set(index,old);
        const base = saved.get(index);
        // Overlapping bowls take the lower floor, with no additive sink.
        const y = base + offset;
        pos.setY(index,old < base || y < base ? Math.min(old,y) : Math.max(old,y));
      }
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    return saved.size;
  };
}
