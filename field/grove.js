// Poly Haven tree, fern and scanned stone geometry. See CREDITS.md.
// Packed glTF vertices retain the original UVs and normals.
async function readGrove() {
  const response = await fetch(new URL("../media/grove.bin", import.meta.url));
  if (!response.ok) throw Error(response.statusText);
  const data = await response.arrayBuffer();
  const n = new DataView(data).getUint32(0, true);
  const { crown, ...table } = JSON.parse(
    new TextDecoder().decode(new Uint8Array(data, 4, n)),
  );
  let offset = 4 + ((n + 3) & ~3);
  const parts = {};
  for (const [key, [count, indices]] of Object.entries(table)) {
    const entries = new Float32Array(data, offset, 8 * count);
    offset += entries.byteLength;
    const index = new Uint32Array(data, offset, indices);
    offset += index.byteLength;
    function read(column, size) {
      const a = new Float32Array(count * size);
      for (let i = 0; i < count; i++)
        for (let k = 0; k < size; k++)
          a[i * size + k] = entries[8 * i + column + k];
      return a;
    }
    parts[key] = {
      position: read(0, 3),
      normal: read(3, 3),
      uv: read(6, 2),
      index,
    };
  }
  return { parts, crown };
}
const data = await readGrove().catch((e) =>
  console.warn("Scenery fallback", e),
);
export function grove(Buffer, Attribute) {
  if (!data) return null;
  function mesh(name) {
    const { position, normal, uv, index } = data.parts[name];
    const g = new Buffer();
    g.setAttribute("position", new Attribute(position, 3));
    g.setAttribute("normal", new Attribute(normal, 3));
    g.setAttribute("uv", new Attribute(uv, 2));
    g.setIndex(new Attribute(index, 1));
    if (name === "trunk" || name === "branch") {
      g.computeVertexNormals();
      const p = g.attributes.position,
        tex = g.attributes.uv;
      for (let i = 0; i < p.count; i++)
        tex.setXY(i, (p.getX(i) + p.getZ(i)) * 3, p.getY(i) * 2);
    }
    return g;
  }
  return { mesh, crown: data.crown };
}
