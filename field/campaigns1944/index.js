// 1944–45 campaign expansion integrated onto main v26+.
import { ARNHEM_SCENARIOS, ARNHEM_CAMPAIGN } from "./arnhem.js";
import { NORMANDY_SCENARIOS, NORMANDY_CAMPAIGN } from "./normandy.js";
import { GERMAN_SCENARIOS, GERMAN_CAMPAIGN } from "./german.js";

export const EXTRA_SCENARIOS_1944 = [
  ...ARNHEM_SCENARIOS,
  ...NORMANDY_SCENARIOS,
  ...GERMAN_SCENARIOS,
];

export const EXTRA_CAMPAIGNS_1944 = [
  ARNHEM_CAMPAIGN,
  NORMANDY_CAMPAIGN,
  GERMAN_CAMPAIGN,
];
