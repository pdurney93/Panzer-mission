import { periodValues } from "../theatre.js";
import { rangeRating } from "../simulation/armour.js";
const bands = Object.fromEntries(Object.entries(periodValues("penetration")).map(
  ([key,table])=>[key,[457.2,914.4,1371.6].map(d=>Math.round(rangeRating(table,d)))]));
// Existing scenario balance data. Armour values already fold in the assumed
// slope. Do not apply a second slope correction to these effective ratings.
// Bands are near, middle and far, in the original range scale.
export const armour = {
    ...periodValues("armour"),
    sherman: { front: 80, side: 40, rear: 38 },
    panzer4: { front: 80, side: 32, rear: 25 },
    panther: { front: 115, side: 45, rear: 40 },
    pershing: { front: 120, side: 60, rear: 50 },
    m10: { front: 45, side: 25, rear: 20 },
    m8: { front: 22, side: 12, rear: 10 },
    greyhound222: { front: 30, side: 10, rear: 10 },
    priest: { front: 22, side: 14, rear: 12 },
    wespe: { front: 20, side: 12, rear: 10 },
};
export const penetrationBands = {
    ...bands,
    sherman: [96, 84, 70],
    pershing: [145, 128, 112],
    m10: [106, 92, 78],
    m8: [46, 38, 30],
    panzer4: [99, 86, 72],
    panther: [140, 126, 112],
    greyhound222: [28, 22, 16],
    pak40: [108, 94, 80],
    rifles: [105, 0, 0],
    grenadiers: [115, 0, 0],
    volksgren: [95, 0, 0],
    priest: [28, 22, 16],
    wespe: [26, 20, 15],
  };
