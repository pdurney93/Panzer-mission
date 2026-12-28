import { periodValues } from "../theatre.js";
// Optional European scenario limits for deliberate direct fire. These are
// playtest envelopes, not ballistic maxima. See docs/metric-prototype.md.
export const directFireMetres = {
  ...periodValues("direct"),
  m8:600, greyhound222:450, sherman:1200, panzer4:1200,
  m10:1400, pershing:1500, panther:1500, pak40:1400,
};
