"""Load a standalone WEGO map without network access, exercise its clock and seek."""
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import check_output
import os
import shutil
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
source="""
import { mapReview } from "./field/share.js";
const units=[{id:1,side:0,strength:10,q:0,r:0},{id:77777,side:1,q:12,r:5,private:"SECRET"}];
const clip={kind:"turn-review",round:2,initialUnits:units,finalUnits:units,events:[
 {type:"move",unitId:1,path:["0,0","1,0"],post:{x:0,z:0,secret:"SECRET"},simTime:0,moveSeconds:10},
 {type:"strike",targetId:1,unitId:77777,sourceVisible:false,from:"SECRET",to:"1,0",simTime:11},
 {type:"retreat",unitId:77777,observed:true,path:["SECRET","SECRET"],simTime:15},
]};
console.log(mapReview(clip,[{q:0,r:0,type:"clear"},{q:1,r:0,type:"forest",private:"SECRET"}],2));
"""
if __name__=="__main__":
    html=check_output(["node","--input-type=module","-e",source],cwd=ROOT).decode()
    assert "SECRET" not in html and "77777" not in html
    with TemporaryDirectory() as directory, sync_playwright() as pw:
        path=Path(directory)/"replay.html"
        path.write_text(html)
        browser=pw.chromium.launch(executable_path=None if os.getenv("CI") else shutil.which("chromium"))
        try:
            page=browser.new_page(offline=True)
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.set_content(path.read_text())
            page.click("#play")
            expect(page.locator("output")).not_to_have_text("0.0 / 60.0 s",timeout=30000)
            page.click("#play")
            def sample(t):
                return page.evaluate("""t=>{
                  const range=document.querySelector('#seek');
                  range.value=t; range.dispatchEvent(new Event('input'));
                  return document.querySelector('canvas').toDataURL()
                }""",t)
            first=sample(4)
            assert first!=sample(11.4)
            assert first==sample(4)
            assert not errors, errors
            print("PASS private fields, offline playback, frame change and rewind")
        finally:
            browser.close()
