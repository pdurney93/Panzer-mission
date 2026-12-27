// Data only. These are tuning presets for scenario authors, not orders of battle.
const defaults = {
  area: 4000,
  slotArea: 1000,
  wind: 1,
  wetness: 0,
  forestCost: 0,
  radioRange: 4,
  delay: 0,
  he: 4,
  smoke: 3,
  callTime: 3,
  rounds: 3,
  adjustedScatter: 0.2,
  blindScatter: 0.68,
  velocity: 750,
  dispersion: 0.003,
  gravity: 9.81,
  blastRadius: 21,
  fireChance: 0.32,
  roles: ["leader", "gunner", "medic", "radio", "assistant"],
  parts: ["tracks", "gun", "engine", "optics", "turret", "crew"],
};
export const theatres = {
  western: {},
  eastern: { wetness: 2, radioRange: 3, he: 6, fireChance: 0.22 },
  pacific: { wetness: 2, forestCost: 1, radioRange: 2, fireChance: 0.15 },
  korea: { radioRange: 5, he: 5, smoke: 4, callTime: 2 },
  greatWar: {
    radioRange: 1,
    delay: 1,
    wetness: 2,
    he: 8,
    callTime: 5,
    roles: ["leader", "gunner", "medic", "runner", "assistant"],
  },
  civilWar: {
    velocity: 360,
    dispersion: 0.008,
    radioRange: 1,
    delay: 2,
    he: 2,
    smoke: 0,
    callTime: 6,
    roles: ["leader", "bearer", "medic", "runner"],
    parts: [],
  },
};
export function rulesFor(theatre = "western", overrides = {}) {
  if (!Object.hasOwn(theatres, theatre))
    throw new Error("Unknown theatre " + theatre);
  const data = { ...defaults, ...theatres[theatre], ...overrides };
  return { ...data, parts: [...data.parts], roles: [...data.roles] };
}
