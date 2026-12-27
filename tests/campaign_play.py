"""Replay Standard campaigns from orders only. Never inject a result, seed, or force."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import json
import os
import shutil

from playwright.sync_api import sync_playwright
from smoke import LocalHandler, ROOT, manual_clock


def play(page, base, folder, campaigns):
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("**/assets/index-*.js",manual_clock)
    page.set_default_timeout(240000)
    page.goto(base+"?metricGeometry=1")
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    for campaign in campaigns:
        page.evaluate("""name=>{
          __IRON_DEBUG__.startCampaignMission(name,0,'standard');
        }""",campaign)
        for i in range(3):
            scenario=page.evaluate("__IRON_DEBUG__.getCampaignSession().missionId")
            turns=json.loads((folder/(scenario+".json")).read_text())
            print(campaign,scenario,len(turns),flush=True)
            for n,data in enumerate(turns,1):
                status=page.evaluate("""([n,{orders,fire}])=>{
                  const e=game.engine;
                  if(e.state.status!=='active'||e.state.round!==n)throw Error('Wrong turn');
                  if(fire && e.ops.request(...fire))throw Error('Fire request unavailable');
                  game.wegoOrders.clear();
                  for(const order of orders){
                    const u=e.getUnit(order.unitId);
                    if(!u||u.side!==0||u.strength<=0||u.withdrawal)throw Error('Ineligible unit');
                    if(order.kind==='move'){
                      const reachable=e.computeReachable(u.id);
                      if(!reachable[order.destination]||
                         JSON.stringify(e.reconstructPath(reachable,order.destination))!==JSON.stringify(order.path))
                        throw Error('Illegal route '+u.id+' on turn '+n);
                    }
                    game.wegoOrders.set(u.id,order);
                  }
                  const out=__IRON_DEBUG__.executeWego(true);
                  if(!out.ok)throw Error(out.reason);
                  return e.state.status;
                }""",[n,data])
            assert status=="victory",(campaign,scenario,status)
            run=page.evaluate("__IRON_DEBUG__.getCampaignProgress().runs["+json.dumps(campaign)+"]")
            if i<2:
                assert run["missionIndex"]==i+1
                page.evaluate("__IRON_DEBUG__.advanceToNextMission()")
                assert page.evaluate("__IRON_DEBUG__.getCampaignSession().core")==run["core"]
            else:
                assert not run
            print("PASS",scenario,status,flush=True)
    before=page.evaluate("__IRON_DEBUG__.getCampaignProgress()")
    page.reload()
    page.wait_for_function("window.__IRON_DEBUG__!=null")
    assert page.evaluate("__IRON_DEBUG__.getCampaignProgress()")==before
    assert len(before["records"])==3*len(campaigns)
    assert not errors,errors


if __name__=="__main__":
    with ThreadingHTTPServer(("127.0.0.1",0),partial(LocalHandler,directory=str(ROOT))) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=shutil.which("chromium"),args=[
            "--ignore-gpu-blocklist","--use-gl=angle","--use-angle=gl-egl"])
        try:
            play(browser.new_page(),f"http://127.0.0.1:{server.server_port}/",
                 Path(os.getenv("IFC_ORDERS",ROOT/"tests"/"campaign_orders")),
                 os.getenv("IFC_CAMPAIGNS","western-shield iron-ring").split())
        finally:
            browser.close()
            server.shutdown()
