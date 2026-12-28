import { periodValues } from "../theatre.js";
// Provisional operating stations, not a claim about a specific vehicle serial.
// Roles indicate primary responsibility. Other fit crew can take over at a cost.
const tank = ["commander","driver","gunner","loader","radio"];
export const stations = {
  ...periodValues("crew"),
  sherman:tank, panzer4:tank, pershing:tank, panther:tank,
  m10:["commander","driver","gunner","loader","assistant"],
  m8:["commander","driver","gunner","radio"],
  greyhound222:["commander","driver","gunner"],
  wespe:["commander","driver","gunner","loader","assistant"],
  priest:["commander","driver","gunner","loader","assistant","ammunition","radio"],
};
