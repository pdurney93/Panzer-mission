// Work in metres in the neutral pose. Store the result on the existing mesh
// so neither turret traverse nor a camera cut can make the finish swim.
const cell = .075;
const directions = [];
for (let x=-1;x<=1;x++) for (let y=-1;y<=1;y++) for (let z=-1;z<=1;z++) {
  const length=Math.hypot(x,y,z);
  if (length) directions.push([x/length,y/length,z/length]);
}

// Fill a sparse surface grid from the triangles themselves. Sampling only
// corners would miss most of a large flat plate behind small fittings.
function raster(occupied, position, offset) {
  const [ox,oy,oz]=offset;
  const p=position.array;
  for(let j=0;j<p.length;j+=9){
    const x=p[j]+ox,y=p[j+1]+oy,z=p[j+2]+oz;
    const ax=p[j+3]-p[j],ay=p[j+4]-p[j+1],az=p[j+5]-p[j+2];
    const bx=p[j+6]-p[j],by=p[j+7]-p[j+1],bz=p[j+8]-p[j+2];
    const n=Math.max(1,Math.ceil(Math.max(Math.hypot(ax,ay,az),
      Math.hypot(bx,by,bz),Math.hypot(ax-bx,ay-by,az-bz))/cell));
    for(let i=0;i<=n;i++) for(let k=0;k<=n-i;k++){
      occupied.add(key(x+(i*ax+k*bx)/n,y+(i*ay+k*by)/n,z+(i*az+k*bz)/n));
    }
  }
}

// 256 cells per axis covers 19.2 m, larger than any of these models.
function key(x,y,z) {
  return Math.round(x/cell)+256*Math.round(y/cell)+65536*Math.round(z/cell);
}

export function vehicleFinish(groups) {
  const occupied=new Set();
  for(const [parts,offset] of groups)
    for(const mesh of parts.geos) raster(occupied,mesh.attributes.position,offset);
  for(const [parts,[ox,oy,oz]] of groups) for(const mesh of parts.geos){
    const {position,normal,color,uv}=mesh.attributes;
    for(let i=0;i<position.count;i++){
      const x=position.getX(i)+ox,y=position.getY(i)+oy,z=position.getZ(i)+oz;
      // Negative V distinguishes bind height from ordinary texture coordinates.
      uv.setY(i,-10-y);
      const nx=normal.getX(i),ny=normal.getY(i),nz=normal.getZ(i);
      let blocked=0,weight=0;
      for(const [dx,dy,dz] of directions){
        const cosine=dx*nx+dy*ny+dz*nz;
        if(cosine<.24)continue;
        weight+=cosine;
        if(occupied.has(key(x+dx*.13,y+dy*.13,z+dz*.13))) blocked+=cosine;
        else if(occupied.has(key(x+dx*.265,y+dy*.265,z+dz*.265))) blocked+=.54*cosine;
      }
      const shade=1-.66*blocked/Math.max(1,weight);
      color.setXYZ(i,color.getX(i)*shade,color.getY(i)*shade,color.getZ(i)*shade);
    }
  }
}
