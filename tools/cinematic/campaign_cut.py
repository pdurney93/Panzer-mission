"""Assemble the six campaign reviews without re-encoding intermediate films."""
import argparse
from io import BytesIO
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from PIL import Image
from video_qa import probe_video

SHOTS = [
    ("havel-gate",3,7), ("elbe-crossing",4,34), ("spree-heights",4,30),
    ("seelow-counterstroke",4,12), ("spremberg-relief",2,16), ("teltow-stand",2,10),
]
CREDIT = ("Adapted armour by Joanthan To (Toshueyi), CC BY 4.0. "
          "https://github.com/pdurney93/Panzer-mission/blob/main/CREDITS.md")


def assemble(source, out):
    with TemporaryDirectory() as temp:
        audio = Path(temp)/"mix.f32"
        chapters = Path(temp)/"chapters.txt"
        game = None
        with audio.open("wb") as mix, chapters.open("w") as labels:
            labels.write(";FFMETADATA1\n")
            for i,(slug,turn,start) in enumerate(SHOTS):
                folder = source/slug
                spec = json.loads((folder/"capture.json").read_text())
                game = game or spec["game"]
                expected = dict(game=game,scenario=slug,turn=turn,start=start,end=start+12,
                                fps=24,width=1280,height=720,quality="high")
                if any(spec[k]!=v for k,v in expected.items()) or not spec.get("orders") or (
                    spec.get("style","natural") != ("natural" if i<3 else "acrylic")
                ):
                    raise ValueError(f"Unexpected capture settings for {slug}")
                name = slug.replace("-"," ").title()
                labels.write(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={15000*i}\n"
                             f"END={15000*(i+1)}\ntitle={name} - Turn {turn}\n")
                with (folder/"review.f32").open("rb") as s:
                    s.seek(start*24000*4)
                    sample = s.read(12*24000*4)
                    if len(sample)!=12*24000*4:
                        raise ValueError(f"Incomplete audio for {slug}")
                    mix.write(bytes(3*24000*4))
                    mix.write(sample)

        cmd = ["ffmpeg","-v","error","-n","-threads","2","-f","image2pipe",
               "-framerate","24","-vcodec","mjpeg","-i","pipe:0","-f","f32le",
               "-ar","24000","-ac","1","-i",str(audio),"-f","ffmetadata","-i",str(chapters),
               "-map","0:v","-map","1:a","-map_chapters","2","-filter_threads","1",
               "-vf","scale=in_range=full:out_range=tv,format=yuv420p","-color_range","tv",
               "-c:v","libx264","-threads","2","-crf","19","-maxrate","9500k","-bufsize","14M",
               "-force_key_frames","expr:gte(t,n_forced*3)","-movflags","+faststart",
               "-c:a","aac","-ac","2","-ar","48000","-b:a","160k","-metadata","comment="+CREDIT,str(out)]
        with subprocess.Popen(cmd,stdin=subprocess.PIPE) as encoder:
            for slug,_,_ in SHOTS:
                folder = source/slug
                still = BytesIO()
                with Image.open(folder/"orders.png") as img:
                    if img.size!=(1280,720):
                        raise ValueError("Incompatible order screen size")
                    img.convert("RGB").save(still,"JPEG",quality=97,subsampling=2)
                for _ in range(72):
                    encoder.stdin.write(still.getvalue())
                for frame in range(288):
                    encoder.stdin.write((folder/f"{frame:05d}.jpg").read_bytes())
        if encoder.returncode:
            raise subprocess.CalledProcessError(encoder.returncode,cmd)
        report = probe_video(out,360*len(SHOTS),24)
        print(report)
        if not report["pass"]:
            raise RuntimeError("Failed video verification")


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("captures",type=Path)
    parser.add_argument("output",type=Path)
    parser.add_argument("--record",action="store_true",help="Render missing scenes first")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new filename")
    if args.record:
        import sys
        for i,(slug,turn,start) in enumerate(SHOTS):
            folder = args.captures/slug
            clip = folder.with_suffix(".mp4")
            if probe_video(clip,288,24)["pass"]:
                continue
            subprocess.run([sys.executable,str(Path(__file__).with_name("browser_movie.py")),
                "--campaign-orders","--scenario",slug,"--turn",str(turn),"--start",str(start),
                "--end",str(start+12),"--fps","24","--width","1280","--height","720",
                "--style","natural" if i<3 else "acrylic","--work",str(folder),"--out",str(clip)]
                + (["--resume"] if (folder/"capture.json").exists() else []),check=True)
    assemble(args.captures,args.output)
