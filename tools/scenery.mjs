import { MeshoptSimplifier as opt } from "meshoptimizer";
import { readFileSync, writeFileSync } from "node:fs";
await opt.ready;
function source(name) {
  const doc = JSON.parse(readFileSync(name + ".gltf", "utf-8"));
  const bin = readFileSync(doc.buffers[0].uri);
  function view(i) {
    const a = doc.accessors[i],
      b = doc.bufferViews[a.bufferView],
      T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[
        a.componentType
      ];
    return new T(
      bin.buffer,
      bin.byteOffset + (b.byteOffset || 0) + (a.byteOffset || 0),
      a.count * { VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type],
    );
  }
  return function (mesh, part = 0) {
    const p = doc.meshes[mesh].primitives[part];
    return [
      view(p.attributes.POSITION),
      view(p.attributes.NORMAL),
      view(p.attributes.TEXCOORD_0),
      view(p.indices),
    ];
  };
}
const oak = source("tree_small_02"),
  rock = source("rock_moss_set_01"),
  fern = source("fern_02");
const table = {},
  files = [],
  anchors = [];
function add(name, source, budget, scale, bark = false) {
  let [v, n, uv, i] = source;
  if (bark) {
    const remap = opt.generatePositionRemap(v, 3);
    i = Uint32Array.from(i, (a) => remap[a]);
  }
  const [simp] = opt.simplify(Uint32Array.from(i), v, 3, 3 * budget, 0.18, [
    "Prune",
    "Permissive",
  ]);
  const [remap, count] = opt.compactMesh(simp);
  const verts = new Float32Array(count * 8);
  for (let j = 0; j < remap.length; j++)
    if (remap[j] < count) {
      const a = remap[j] * 8;
      for (let k = 0; k < 3; k++) {
        verts[a + k] = v[3 * j + k] * scale;
        verts[a + 3 + k] = n[3 * j + k];
      }
      verts[a + 6] = uv[j * 2];
      verts[a + 7] = 1 - uv[j * 2 + 1];
    }
  if (bark)
    for (let j = 0; j < count; j++)
      anchors.push([...verts.slice(j * 8, j * 8 + 3)]);
  table[name] = [count, simp.length];
  console.log(name, table[name]);
  files.push(
    Buffer.from(verts.buffer),
    Buffer.from(Uint32Array.from(simp).buffer),
  );
}
add("trunk", oak(0, 2), 950, 0.236, true);
add("branch", oak(0, 0), 1280, 0.236, true);
add("fern", fern(2), 400, 0.145);
add("rockA", rock(0), 194, 0.397);
add("rockB", rock(3), 200, 0.55);
const leaves = oak(0, 1)[0];
table.crown = [];
for (let i = 0; i < 85; i++) {
  const j = Math.floor(((i + 0.55) * leaves.length) / (3 * 85)) * 3;
  const pos = [...leaves.slice(j, j + 3)].map((a) => a * 0.236);
  const dist = (a) => Math.hypot(...a.map((e, k) => e - pos[k]));
  const closest = anchors.reduce((a, b) => (dist(a) < dist(b) ? a : b));
  table.crown.push(closest.map((a, i) => Math.round(a * 1000) / 1000));
}
const meta = Buffer.from(JSON.stringify(table));
const header = Buffer.alloc(4);
header.writeUInt32LE(meta.length);
writeFileSync(
  "grove.bin",
  Buffer.concat([
    header,
    meta,
    Buffer.alloc((4 - (meta.length % 4)) % 4),
    ...files,
  ]),
);
