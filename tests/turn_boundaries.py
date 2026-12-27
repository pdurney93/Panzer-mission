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
