import { periodValues } from "./theatre.js";
// A metre in the modelling space and in the landscape, respectively.
export const metre = 0.25,
  worldMetre = 0.06,
  fieldScale = worldMetre / metre;
export const bridgeClear = 4.26 * worldMetre;
// Hull length, width, forward length, deck height, turret transverse scale,
// turret vertical scale, barrel outer diameter. Dimensions in metres except
// the two turret multipliers. See SCALE.md for datum choices and limits.
export const profiles = {
  sherman: [6.274, 2.667, 6.274, 1.82, 0.84, 0.88, 0.132],
  panzer4: [5.92, 2.88, 7.02, 1.71, 0.82, 0.7, 0.13],
  panther: [6.87, 3.42, 8.66, 1.8, 0.86, 0.81, 0.14],
  pershing: [6.337, 3.51, 8.649, 1.7, 0.87, 0.73, 0.16],
  m10: [5.97, 3.05, 6.83, 1.59, 0.89, 0.84, 0.14],
  priest: [6.02, 2.87, 6.02, 1.48, 0.83, 0.83, 0.19],
  wespe: [4.81, 2.28, 4.81, 1.21, 0.74, 0.74, 0.18],
  m8: [4.7, 2.31, 4.7, 1.36, 0.72, 0.68, 0.081],
  greyhound222: [4.8, 1.95, 4.8, 1.42, 0.68, 0.59, 0.059],
};
function bounds(mesh) {
  mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox;
}
// Bake the chassis dimensions before posing. Scaling the parent of a
// rotating turret would also stretch its gun when traversing broadside.
export function fitRig(rig, unit) {
  const type = unit.archetype,
    spec = profiles[type];
  if (!spec) {
    rig.body.scale.setScalar(unit.cls === "infantry" ? 0.69 : 0.76);
    return;
  }
  const [length, width, forward, deck, across, vertical, diameter] = spec;
  const { suspension, turret, gun, recoilSlide, muzzle } = rig;
  const hull = suspension.children.find((m) => m.isMesh);
  const { min, max } = bounds(hull);
  const sx = (width * metre) / (max.x - min.x),
    sz = (length * metre) / (max.z - min.z);
  const sy = (deck * metre) / turret.position.y;
  const rear = min.z * sz;
  hull.geometry.scale(sx, sy, sz);
  suspension.position.y = rig.baseSuspensionY = 0.003;
  for (const wheel of rig.wheels) {
    const centre = wheel.position;
    const tyre = type === "m8" || type === "greyhound222";
    const radius = bounds(wheel.children[0]).max.y;
    const radial = tyre
      ? 0.116 / radius
      : type === "sherman"
        ? 0.0635 / radius
        : Math.min(sy, sz);
    if (wheel === rig.wheels[0]) rig.wheelRadius = radial * radius;
    centre.set(
      centre.x * sx,
      tyre ? 0.116 : radius * radial + 0.029 * sy,
      centre.z * sz,
    );
    wheel.scale.set(sx, radial, radial);
  }

  turret.position.x *= sx;
  turret.position.z *= sz;
  turret.position.y = rig.turretRestY = deck * metre;
  for (const mesh of turret.children)
    if (mesh.isMesh) mesh.geometry.scale(across, vertical, across);
  gun.position.x *= across;
  gun.position.y *= vertical;
  gun.position.z *= across;
  const tube = recoilSlide.children.find((m) => m.isMesh);
  const end = rear + forward * metre - turret.position.z - gun.position.z;
  const radial = (diameter * metre) / (2 * rig.boreRadius);
  tube.geometry.scale(radial, radial, end / bounds(tube).max.z);
  muzzle.position.z = rig.barrelLength = end;
}

// Approximate loaded tonnes for gameplay. Scenarios may override per vehicle.
export const vehicleTonnes = {
  ...periodValues("tonnes"),
  sherman: 32, panzer4: 25, panther: 45, pershing: 42, m10: 30,
  priest: 23, wespe: 11, m8: 8, greyhound222: 5,
};

// Collision and sight use physical dimensions independently of the source mesh.
export const footprints = {...profiles,...periodValues("dimensions")};
