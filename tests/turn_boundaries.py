"""Check late movement and fire adjustment at save boundaries without a renderer."""
from functools import partial
from http.server import ThreadingHTTPServer
import os
import shutil
from threading import Thread

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT
from field_stress import expose_engine

if __name__ == "__main__":
    handler = partial(LocalHandler, directory=str(ROOT))
    with ThreadingHTTPServer(("127.0.0.1",0),handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=None if os.getenv("CI") else shutil.which("chromium"))
        page=browser.new_page()
        page.route("**/assets/index-*.js",expose_engine)
        page.goto(f"http://127.0.0.1:{server.server_port}/?metricGeometry=1")
        page.wait_for_function("window.simAPI && window.game",timeout=180000)
        ev=page.evaluate
        ev("""()=>{
          const engine=game.createEngineForMission(simAPI.as("havel-gate"),"standard");
          window.copy=()=>simAPI.Ir.fromSaved(structuredClone(engine.state));
          const core=simAPI.ky(engine.state);
          [core[1],core[2]]=[core[2],core[1]];
          const swapped=game.createEngineForMission(simAPI.as("havel-gate"),"standard",core);
          const infantry=swapped.getUnit(1), sherman=swapped.getUnit(2);
          if(infantry.crew || infantry.magazine || !infantry.team ||
             sherman.team || sherman.line || sherman.crew?.length!==5 ||
             sherman.magazine?.ap+sherman.magazine?.he!==sherman.ammo)
            throw Error("Deployment retained personnel from the previous platform");
        }""")
        ev("""()=>{
          const e=copy(),actor=e.getUnit(2),from=actor.q+","+actor.r;
          e.wegoSecond=55;
          if(!e.tryRetreat(actor,e.getUnit(10),[]) || actor.withdrawal?.from!==from ||
             actor.q+","+actor.r!==from)throw Error("Moved before a late withdrawal could finish");
          const to=actor.withdrawal.to;
          const saved=structuredClone(e.state);
          const repeat=()=>{
            const loaded=e.constructor.fromSaved(structuredClone(saved));
            const result=loaded.executeWegoTurn([{kind:"fortify",unitId:actor.id}],[]);
            const move=result.events.find(v=>v.unitId===actor.id && v.withdrawal);
            if(!move || move.path[0]!==from || move.path[1]!==to || move.simTime<0 ||
               move.simTime+move.moveSeconds>60 || loaded.getUnit(actor.id).withdrawal)
              throw Error("Withdrawal continuation");
            return JSON.stringify(result);
          };
          if(repeat()!==repeat())throw Error("Withdrawal save drift");
        }""")
        ev("""()=>{
          const e=copy(),actor=e.getUnit(10);
          e.wegoSecond=55;
          if(!e.tryRetreat(actor,e.getUnit(2),[]))throw Error("Failed to queue enemy withdrawal");
          const {from,to}=actor.withdrawal;
          const visible=e.canSideSeeUnit.bind(e);
          e.canSideSeeUnit=(side,u)=>side===0&&u.id===actor.id?u.q+","+u.r===to:visible(side,u);
          const expected=e.ops.travelDistance(actor,e.getTile(to));
          const result=e.executeWegoTurn([],[]);
          const move=result.events.find(v=>v.unitId===actor.id && v.withdrawal);
          if(!move || move.observedSegments.some(path=>path.includes(from)))
            throw Error("Unobserved starting position exposed");
          const speed=actor.method==="leg"?3.5:actor.cls==="recon"?9:6.5;
          if(Math.abs((move.moveSeconds-move.ramp)*speed-expected)>1e-5)
            throw Error("Wrong movement length");
        }""")
        ev("""()=>{
          const e=copy(), actor=e.getUnit(2), enemy=e.getUnit(10);
          e.wegoSecond=55;
          if(!e.tryRetreat(actor,enemy,[]))throw Error("No withdrawal queued");
          const near=e.ops.api.adjacent(actor.q,actor.r).map(p=>e.getTileAt(p.q,p.r))
            .find(t=>t && !e.getUnitsAt(t.q,t.r).length && t.key!==actor.withdrawal.to);
          Object.assign(enemy,{q:near.q,r:near.r,initiative:20});
          e.ops.place(enemy);
          // Isolate the pending-order check from terrain and spotting.
          e.acquired=()=>true;
          e.lineClear=()=>true;
          e.canWegoFireAt=(a,b)=>a===enemy && b===actor;
          e.wegoBestTarget=()=>null;
          e.getSupportUnits=()=>[];
          const result=e.executeWegoTurn([],[{kind:"attack",unitId:enemy.id,targetId:actor.id}]);
          if(!result.events.some(v=>v.type==="strike" && v.targetId===actor.id && v.unitId===enemy.id))
            throw Error("Unit awaiting withdrawal became untargetable");
          if(result.events.some(v=>v.type==="strike" && v.unitId===actor.id))
            throw Error("Withdrawing unit fired");
        }""")
        print("PASS  Deferred withdrawal survives save and takes precedence over stance",flush=True)
        ev("""()=>{
          const e=copy(),o=e.ops,events=[],initial=o.env.he;
          o.rules.blindScatter=0;
          if(o.request(2,"-2,15","he"))throw Error("HE request");
          const at=o.env.pending.at;
          o.pulse(at,events);
          if(events.filter(v=>v.offmap).length!==1 || !events[0].spottingRound ||
             !o.env.pending?.ranging?.observed || o.env.pending.at!==at+1)
             throw Error("Missing observed spotting round");
          const saved=structuredClone(e.state);
          function repeat(link){
            const restored=e.constructor.fromSaved(structuredClone(saved));
            restored.getUnit(2).comms=link;
            const salvo=[];
            restored.ops.pulse(at+1,salvo);
            const shells=salvo.filter(v=>v.offmap);
            if(shells.length!==2 || shells.some(v=>v.adjusted!==link) ||
               restored.ops.env.pending || restored.ops.env.he!==initial-1)
              throw Error("Fire for effect");
            return JSON.stringify(salvo);
          }
          if(repeat(true)!==repeat(true))throw Error("Nonrepeatable adjustment");
          repeat(false);
          o.cancel();
          if(o.env.he!==initial-1)throw Error("Spent salvo refunded");
        }""")
        print("PASS  Ranging, saved correction, observer link lost and ammunition",flush=True)
        browser.close()
        server.shutdown()
