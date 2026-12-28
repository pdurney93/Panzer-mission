// A self-contained map recorder. Only allowlisted fields reach the document.
// Neither the local 3D camera nor its private roster is needed for playback.
import { distanceAt } from "./simulation/motion.js";
import { playerRecord } from "./simulation/review.js";

export function mapReview(clip,tiles,radius) {
  const record=playerRecord(clip);
  const terrain=tiles.map(({q,r,type,road,bridge})=>[q,r,type,!!road,!!bridge]);
  const payload=JSON.stringify({record,terrain,radius}).replaceAll("<","\\u003c");
  return `<!doctype html><meta charset=utf-8>
<meta name=viewport content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
<title>Iron Front Command • Field record</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#131c1b;color:#f2edd9;font:16px system-ui}
main{margin:auto;max-width:1120px;padding:2vh 3vw}header,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
strong{letter-spacing:.1em;color:#e9c475}canvas{width:100%;display:block;margin:2vh 0;max-height:69vh;object-fit:contain}
button,select{color:inherit;background:#263632;padding:9px 15px;border:1px solid #68766a;border-radius:4px;font:inherit}
input{flex:1;min-width:100px;accent-color:#e9c475}output{font-variant-numeric:tabular-nums}
small{color:#bfc7bc}#turn{margin-right:auto}
nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0}
#event{flex:1;min-width:190px;color:#e9c475}button:disabled{opacity:.45}
#roster{display:flex;gap:6px;flex-wrap:wrap}
#roster button{font-size:13px;padding:6px 9px}
#roster button[aria-pressed=true]{background:#30597b;border-color:#89bfde}
#roster button.lost{color:#ac9c8a;text-decoration:line-through}

</style><main><header><strong>IRON FRONT COMMAND</strong><span id=turn></span>
<small>Blue · friendly &nbsp; Red · observed movement &nbsp; Gold · fire</small></header>
<canvas width=1440 height=880 aria-label="Turn replay map"></canvas>
<footer><button id=play>Play</button><input id=seek type=range min=0 value=0 step=.01 aria-label="Elapsed seconds">
<output></output><select aria-label="Speed"><option>0.5×</option><option selected>1×</option><option>2×</option><option>4×</option></select></footer>
<nav aria-label="Review fire"><button id=previous>Previous shot</button><button id=next>Next shot</button><span id=event></span></nav>
<section id=roster aria-label="Friendly strength"></section>
<p><small>Choose a unit to trace its route. Numbers show remaining strength. Player view · Positions between reports are approximate. Contacts disappear when observation ends.</small></p></main>
<script>(${playMap.toString()})(${payload},${distanceAt.toString()})</script>`;
}

function playMap({record,terrain,radius},positionAt) {
  const $=s=>document.querySelector(s), canvas=$("canvas"), ctx=canvas.getContext("2d");
  const play=$("#play"),seek=$("#seek"),clock=$("output");
  $("#turn").textContent="Turn "+record.round+"  /  Field record";
  const span=Math.sqrt(3)*radius;
  const world=(q,r,post)=>[q+r/2+(post?.x||0)/span,r*Math.sqrt(3)/2+(post?.z||0)/span];
  const points=terrain.map(([q,r])=>world(q,r));
  const bounds=i=>[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))];
  const [left,right]=bounds(0), [top,bottom]=bounds(1);
  const scale=Math.min(1400/(right-left+1.25),840/(bottom-top+1.25));
  const xy=(q,r,post)=>{
    const [x,y]=world(q,r,post);
    return [720+(x-(left+right)/2)*scale,440+(y-(top+bottom)/2)*scale];
  };
  const tile=(id,post)=>xy(...id.split(",").map(Number),post);
  const colors={forest:"#354f40",woods:"#354f40",town:"#816e57",river:"#356377",hill:"#79744d",clear:"#58674b"};
  for(const [q,r,type,road,bridge] of terrain){
    const [x,y]=xy(q,r);
    ctx.beginPath();
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      ctx.lineTo(x+Math.sin(a)*scale/Math.sqrt(3),y+Math.cos(a)*scale/Math.sqrt(3));
    }
    ctx.closePath();ctx.fillStyle=colors[type]||"#526049";ctx.fill();
    ctx.strokeStyle="#1d2b2b88";ctx.stroke();
    if(road||bridge){ctx.fillStyle=bridge?"#fff1bd":"#ae9f78";ctx.fillRect(x-4,y-3,8,6)}
  }
  const map=ctx.getImageData(0,0,1440,880);
  const end=Math.max(60,...record.events.map(e=>(e.simTime||0)+(e.moveSeconds||e.flight||0)));
  seek.max=end;
  const mark=([x,y],label,fill)=>{
    ctx.fillStyle=fill;ctx.strokeStyle="#172222";ctx.lineWidth=3;
    ctx.beginPath();ctx.arc(x,y,15,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.fillStyle="#fff";ctx.textAlign="center";ctx.font="bold 16px system-ui";ctx.fillText(label,x,y+6);
  };
  const roster=new Map();
  const shots=record.events.filter(e=>e.type==="strike" && e.to).sort((a,b)=>a.simTime-b.simTime);
  const caption=e=>e.offmap?e.offmap.toUpperCase()+
    (e.spottingRound?" ranging":e.adjusted===true?" adjusted":e.adjusted===false?" uncorrected":""):
    e.unitId!=null?"Unit "+e.unitId+(e.munition?" · "+e.munition:""):"Incoming fire";
  let t=0,playing=false,last,selected=null;
  for(const u of record.initialUnits) {
    const b=document.createElement("button");
    b.onclick=()=>{selected=selected===u.id?null:u.id;draw()};
    $("#roster").append(b);
    roster.set(u.id,b);
  }
  function jump(e) {
    if(!e)return;
    playing=false;cancelAnimationFrame(frame);play.textContent="Play";
    t=e.simTime;draw();
  }
  const past=()=>shots.findLast(e=>e.simTime<t-.001);
  const future=()=>shots.find(e=>e.simTime>t+.001);
  $("#previous").onclick=()=>jump(past());
  $("#next").onclick=()=>jump(future());
  function draw(){
    ctx.putImageData(map,0,0);
    const units=new Map(record.initialUnits.map(u=>[u.id,{p:xy(u.q,u.r,u.post),strength:u.strength}]));
    const route=selected==null?[]:[units.get(selected).p];
    for(const e of record.events){
      const dt=t-(e.simTime||0);
      if(dt<0)continue;
      const actor=units.get(e.unitId);
      if(e.path?.length>1){
        const f=positionAt(dt,e.moveSeconds||5,e.ramp)*(e.path.length-1);
        const i=Math.min(Math.floor(f),e.path.length-2);
        const a=i===0&&actor?actor.p:tile(e.path[i]);
        const b=tile(e.path[i+1],i===e.path.length-2?e.post:null);
        const p=a.map((v,k)=>v+(b[k]-v)*(f-i));
        if(actor) {
          actor.p=p;
          if(e.unitId===selected)route.push(p);
        }
        else if(dt<(e.moveSeconds||5))mark(p,"?","#a34e3c");
      }
      if(e.type==="strike"&&e.to){
        const target=units.get(e.targetId);
        if(target&&dt>=(e.flight||0))target.strength-=e.casualties||0;
        const p=tile(e.to,e.targetPost);
        if(e.excavated && dt>=(e.flight||0)){
          ctx.fillStyle="#332c20";ctx.strokeStyle="#c6a676";ctx.lineWidth=1;
          ctx.beginPath();ctx.arc(...p,4,0,2*Math.PI);ctx.fill();ctx.stroke();
        }
        if(dt>(e.flight||0)+.9)continue;
        ctx.strokeStyle=e.offmap==="smoke"?"#dedfdd":"#ffe18b";ctx.lineWidth=4;ctx.beginPath();
        if(e.from){ctx.moveTo(...tile(e.from,e.post));ctx.lineTo(...p)}
        if(dt>=(e.flight||0)){ctx.moveTo(p[0]+22,p[1]);ctx.arc(...p,22,0,2*Math.PI)}
        ctx.stroke();
      }
    }
    if(t>=end){
      units.clear();
      for(const u of record.finalUnits)units.set(u.id,{p:xy(u.q,u.r,u.post),strength:u.strength});
    }
    if(route.length>1){
      ctx.strokeStyle="#c7e7ff";ctx.lineWidth=3;ctx.beginPath();
      for(const p of route)ctx.lineTo(...p);
      ctx.stroke();
    }
    const focused=units.get(selected);
    if(focused?.strength>0){
      ctx.beginPath();ctx.arc(...focused.p,21,0,2*Math.PI);
      ctx.lineWidth=3;ctx.strokeStyle="#f9dfa1";ctx.stroke();
    }
    for(const u of record.initialUnits){
      const b=roster.get(u.id),value=Math.max(0,units.get(u.id)?.strength||0);
      const label=u.id+" · "+u.archetype+" · "+value;
      if(b.textContent!==label)b.textContent=label;
      b.classList.toggle("lost",value===0);
      b.setAttribute("aria-pressed",String(selected===u.id));
    }
    const current=shots.findLast(e=>e.simTime<=t+.001);
    $("#event").textContent=current?current.simTime.toFixed(2)+" s · "+caption(current)+" → "+current.to:"Start of turn";
    $("#previous").disabled=!past();$("#next").disabled=!future();
    for(const [id,u] of units)if(u.strength>0)mark(u.p,id,"#245c88");
    seek.value=t;clock.textContent=t.toFixed(1)+" / "+end.toFixed(1)+" s";
  }
  function tick(now){
    if(!playing)return;
    t=Math.min(end,t+(now-last)*parseFloat($("select").value)/1000);
    last=now;draw();
    if(t>=end){playing=false;play.textContent="Play"}
    else frame=requestAnimationFrame(tick);
  }
  let frame;
  play.onclick=()=>{
    playing=!playing;play.textContent=playing?"Pause":"Play";
    if(!playing){cancelAnimationFrame(frame);return}
    if(t>=end)t=0;
    last=performance.now();frame=requestAnimationFrame(tick);
  };
  seek.oninput=()=>{t=Number(seek.value);draw()};
  draw();
}
