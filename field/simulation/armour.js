// Scenario authoring helpers. Angles are degrees from plate normal.
// These simplified line-of-sight thicknesses do not model metallurgy.
export function plateResistance(plates,aspect) {
  const a=Math.abs(((aspect%360)+540)%360-180);
  const face=a<=45?"front":a>=135?"rear":"side";
  const plate=plates[face];
  if(!plate || !(plate.mm>0) || !Number.isFinite(plate.mm) ||
     !Number.isFinite(a) || !(Math.abs(plate.slope??0)<90))throw RangeError("Invalid plate");
  const offset=face==="front"?a:face==="rear"?180-a:a-90;
  const radians=Math.PI/180;
  return plate.mm/(Math.cos((plate.slope??0)*radians)*Math.cos(offset*radians));
}

// Piecewise linear interpolation between [range in metres, rating] pairs.
// A zero final rating lets authors specify a hard range limit.
export function rangeRating(bands,metres) {
  if(!Number.isFinite(metres) || metres<0 || !bands.length)throw RangeError("Invalid range");
  let previous=-1;
  for(const [d,rating] of bands) {
    if(!Number.isFinite(d)||!Number.isFinite(rating)||d<0||d<=previous||rating<0)
      throw RangeError("Invalid range table");
    previous=d;
  }
  if(metres<=bands[0][0])return bands[0][1];
  for(let i=1;i<bands.length;i++){
    const [end,b]=bands[i], [start,a]=bands[i-1];
    if(metres<=end)return a+(b-a)*(metres-start)/(end-start);
  }
  return bands.at(-1)[1];
}
