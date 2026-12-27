"""Composite deterministic film particles against the camera's Cycles depth pass.

Run after render_cinematic.py --fx-mode depth. Inputs are the clean PNG, Z EXR
and original 3D camera tracks. This path uses display-linear colours for the
overlay. Use --fx-mode two-pass instead for fully scene-linear compositing.
"""
import argparse
from pathlib import Path

import numpy as np
import OpenEXR
from PIL import Image

from replay_io import ReplayPackage, GroundGrid
from render_audio import quat_to_rot
from vfx_model import PlumeEvaluator


def smooth(x):
    x = np.clip(x, 0, 1)
    return x*x*(3-2*x)


def draw(frame, depth, eye, rotation, lens, particles, atlas):
    h, w = depth.shape
    f = w*lens/36.
    pos = (particles["pos_bl"] - eye) @ rotation
    rgb = np.power(frame/np.float32(255.), 2.2)
    # Z is distance along the ray, projection uses forward camera depth.
    yy, xx = np.ogrid[:h,:w]
    z = depth / np.sqrt(1 + ((xx+.5-w/2)**2+(yy+.5-h/2)**2)/f**2)
    for i in np.argsort(pos[:,2],kind="stable"):
        x,y,d = pos[i]
        d = -d
        if d < 1.5:
            continue
        cx, cy = w*.5+f*x/d, h*.5-f*y/d
        sx, sy = f*particles["w"][i]/d, f*particles["h"][i]/d
        if min(sx, sy)<.35:
            continue
        angle = particles["angle"][i]
        c,s = np.cos(angle), np.sin(angle)
        rx,ry = .5*(abs(c*sx)+abs(s*sy)), .5*(abs(s*sx)+abs(c*sy))
        x0,x1 = max(0,int(cx-rx)), min(w,int(cx+rx)+1)
        y0,y1 = max(0,int(cy-ry)), min(h,int(cy+ry)+1)
        if x1<=x0 or y1<=y0:
            continue
        occl = z[y0:y1,x0:x1]
        if occl.max() < d-.5:
            continue
        dx = np.arange(x0,x1,dtype=np.float32)[None,:]+(.5-cx)
        dy = (cy-.5)-np.arange(y0,y1,dtype=np.float32)[:,None]
        u,v = (c*dx+s*dy)/sx, (c*dy-s*dx)/sy
        radius = np.sqrt(u*u+v*v)
        tile = particles["tile"][i]
        strength = particles["opacity"][i] * smooth((d-1.5)/4.5)
        tint = particles["color"][i]
        if tile < 0:
            alpha = strength*np.maximum(0.,1-4*radius**2)
            if tile == -2:
                alpha **= 2
            light = tint
        else:
            clock = particles["clock"][i]
            a = u+.5
            b = v+.5
            au = a+.016*np.sin(b*16+clock+np.sin(a*7-clock))
            av = b+.016*np.sin(a*16+clock+np.sin(b*7-clock))
            px = (tile%4+np.clip(au,.024,.976))*atlas.shape[1]/4-.5
            py = (tile//4+1-np.clip(av,.024,.976))*atlas.shape[0]/4-.5
            ix,iy = px.astype(int),py.astype(int)
            fx,fy = (px-ix)[...,None],(py-iy)[...,None]
            cloud = ((1-fx)*atlas[iy,ix]+fx*atlas[iy,ix+1])*(1-fy) + (
                (1-fx)*atlas[iy+1,ix]+fx*atlas[iy+1,ix+1])*fy
            alpha = strength*cloud[:,:,0]*(1-smooth((radius-.35)/.125))
            heat = particles["heat"][i]*np.clip(1.43*cloud[:,:,2]+.25*cloud[:,:,1]+.06,0,1)
            light = (.27+1.19*cloud[:,:,1]+.17*b)[...,None]*tint
            light += (heat*smooth((heat-.04)/.265))[...,None]*np.stack(
                (np.full_like(heat,2.9),1.12*np.clip(heat,.13,1.6),.3*np.minimum(heat**2,1.3)),axis=2)
        # Soft particles suppress hard intersections with hulls and embankments.
        alpha *= smooth((occl-d+.18)/.46)
        a = np.clip(alpha,0,1)[...,None]
        patch = rgb[y0:y1,x0:x1]
        patch += a*(light-patch)
    return np.rint(np.clip(rgb,0,1)**(1/2.2)*255).astype('uint8')


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--package", type=Path, required=True)
    ap.add_argument("--clean", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int)
    ap.add_argument("--resume",action="store_true")
    args = ap.parse_args()
    pkg = ReplayPackage(args.package)
    atlas = np.asarray(Image.open(Path(__file__).resolve().parents[2]/"field/plume.webp").convert("RGB"),dtype="f4")/255.
    evaluator = PlumeEvaluator(pkg, GroundGrid(pkg))
    cine = dict(np.load(args.package/"cinematography.npz"))
    args.out.mkdir(parents=True, exist_ok=True)
    if args.out.resolve()==args.clean.resolve():
        ap.error("Keep input and output frames in different folders")
    end = args.end if args.end is not None else len(pkg.anim)
    if not 1 <= args.start <= end <= len(pkg.anim):
        ap.error("Invalid frame range")
    for frame in range(args.start, end+1):
        i = frame-1
        path = args.out/f"frame_{frame:04d}.png"
        if args.resume and path.exists():
            continue
        source = args.clean/path.name
        if not source.exists():
            stills = list(args.clean.glob(f"still_f{frame:04d}_*.png"))
            if len(stills) != 1:
                raise FileNotFoundError(source)
            source = stills[0]
        base = np.asarray(Image.open(source).convert("RGB"))
        channels = OpenEXR.File(str(args.clean/"depth"/f"z_{frame:04d}.exr")).channels()
        depth = next(iter(channels.values())).pixels
        if depth.ndim==3:
            depth=depth[:,:,0]
        if base.shape[:2]!=depth.shape:
            raise ValueError("Depth and colour size mismatch")
        eye,rot = cine["eye"][i],quat_to_rot(cine["quat"][i])
        fx = evaluator.evaluate(pkg.tracks["step_time"][i],eye,i,rot[:,0],rot[:,1],max_particles=920)
        result = draw(base,depth,eye,rot,float(cine["lens"][i]),fx,atlas)
        tmp = path.with_suffix(".partial.png")
        Image.fromarray(result).save(tmp, compress_level=2)
        tmp.replace(path)
        print("Composited",frame,flush=True)


if __name__=="__main__":
    main()
