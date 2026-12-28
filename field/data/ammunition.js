import { periodValues } from "../theatre.js";
// Initial AP share in engagement units. Scenario tuning, not historical stowage.
export const apShare = {
  ...periodValues("ap"),
  sherman:.5, panzer4:.5, panther:.6, pershing:.6,
  m10:.75, m8:.4, greyhound222:.4, wespe:0, priest:0,
};
