"""Check the cache layout and optionally load it in headless Godot."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import shutil
import subprocess
import sys
import unittest
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "cinematic"))
from export_godot import R, matrices, rows, normals, visible, export, wheel_marks, save_marks


class WheelContacts(unittest.TestCase):
    def test_hidden_gaps_and_first_contact(self):
        tr={"visible":np.array([[1],[1],[0],[1],[1]]),"wreck":np.zeros((5,1))}
        body=np.tile(np.eye(4),(5,1,1))
        body[:,2,3]=[0,1,2,1,0]
        marks=list(wheel_marks(tr,0,body,3,True))
        self.assertEqual([r[0] for r in marks],[1,4,1,4])
        with TemporaryDirectory() as tmp:
            save_marks(Path(tmp),marks,128)
            with Image.open(Path(tmp)/"contact.png") as raster:
                self.assertEqual(set(map(tuple,np.asarray(raster).reshape(-1,3))),{(0,0,0),(0,2,255)})
        tr["visible"][:]=0
        self.assertFalse(list(wheel_marks(tr,0,body,3,True)))


class Capture:
    def __init__(self, path):
        self.path = path
        self.C = R.T.copy()
        self.B4 = R.T.copy()
        self.unit_pivot_flat = {(7, 0): 0}
        self.tracks = {"visible": np.array([[1], [0], [1]]),
                       "wreck": np.array([[0], [1], [1]]),
                       "step_time": np.array([0., .04, .08]), "unit_ids": np.array([7])}
        md = {"pos": np.array([[0., 0., 0.], [1., 0., 0.], [0., 0., 1.]]),
              "idx": np.array([0, 2, 1]), "uv": np.zeros((3, 2)), "nor": None}
        group = {"material": {"color": "678253"}, "meshes": [md]}
        pivot = {"label": "hull", "groups": [group]}
        self.manifest = {
            "nFrames": 3, "fps": 25, "roadMaskFile": "mask.png",
            "statics": [{"worldMatrix": np.eye(4).flatten(), "mesh": md,
                         "material": {}, "role": "terrain"}],
            "instancedGroups": [{"batchMatrix": np.eye(4).flatten(),
                "matrices": np.tile(np.eye(4), (2, 1, 1)),
                "parts": [{"mesh": md, "info": {}}]}],
            "units": [{"id": 7, "archetype": "test"}],
            "templates": {"test": {"pivots": [pivot]}},
            "steps": [{"kind": "strike", "start": 0, "muzzleAt": 0,
                       "event": {"unitId": 7, "sourceVisible": True}}],
            "effects": [{"kind": "muzzle", "time": 0, "seed": i, "from": [i, 0, 0]}
                        for i in [7, 8]]}
        Image.new("RGB", (4, 4), "green").save(path / "mask.png")
        np.savez(path / "cinematography.npz", eye=np.tile([1, 2, 3], (3, 1)),
                 quat=np.tile([1, 0, 0, 0], (3, 1)), lens=np.full(3, 18.))

    def mesh_array(self, value):
        return value

    def world_pivot_matrices(self):
        result = np.tile(np.eye(4), (3, 1, 1, 1))
        result[:, 0, 0, 3] = [0, 1, 2]
        return result


class TestReplay(unittest.TestCase):
    def test_transform(self):
        q = np.array([[1, 0, 0, 1]])
        pose = matrices([[2, 3, 4]], q)
        np.testing.assert_allclose(rows(R @ pose)[0, 9:], [2, 4, -3])
        np.testing.assert_allclose(rows(pose)[0, :3], [0, 1, 0], atol=1e-7)
        with self.assertRaises(ValueError):
            matrices([[0, 0, 0]], np.zeros_like(q))

    def test_legs(self):
        tracks = {"visible": np.ones((3, 1)), "figures": np.array([[[1]], [[2]], [[0]]])}
        np.testing.assert_array_equal(visible(tracks, 0, "s0_leftLeg"), [1, 0, 0])
        np.testing.assert_array_equal(visible(tracks, 0, "s0_rightLeg_lower"), [0, 1, 0])

    def test_friendly_camera(self):
        with TemporaryDirectory() as work:
            root=Path(work)
            pkg=Capture(root)
            pkg.manifest["units"][0]["side"]=0
            pkg.manifest["units"].append({"id":12345,"side":1,"archetype":"SECRET"})
            pkg.manifest["effects"].append({"kind":"explosion","time":0,"from":[900,900,900]})
            (root/"soundtrack.wav").write_bytes(b"SECRET")
            (root/"cinematography.npz").unlink()
            cache=root/"share"
            with self.assertRaises(ValueError):
                export(pkg,cache,12345)
            with self.assertRaises(ValueError):
                export(pkg,cache,7)
            pkg.tracks["visible"][:]=1
            export(pkg,cache,7)
            record=json.loads((cache/"replay.json").read_text())
            self.assertEqual(record["perspective"],"friendly-only")
            self.assertEqual({p["unit"] for p in record["moving"]},{7})
            self.assertEqual([f["kind"] for f in record["flashes"]],["muzzle"])
            self.assertFalse((cache/"soundtrack.wav").exists())
            offset,length=record["camera"]
            cam=np.fromfile(cache/"arrays.bin",dtype="<f4",offset=offset,count=length//4).reshape(-1,13)
            np.testing.assert_allclose(cam[:,12],51)
            self.assertGreater(cam[-1,9],cam[0,9])
            self.assertNotIn("SECRET",json.dumps(record))

    def test_live_armour_uses_patina_and_metric_uvs(self):
        with TemporaryDirectory() as work:
            pkg=Capture(Path(work))
            group=pkg.manifest["templates"]["test"]["pivots"][0]["groups"][0]
            group["material"].update(hasPatina=True,vertexColors=True)
            md=group["meshes"][0]
            md["pat"]=np.array([[.5,.7,1/255]]*3)
            md["col"]=np.zeros((3,3))
            md["uv"]=np.array([[1.9,4.8]]*3)
            cache=Path(work)/"viewer"
            export(pkg,cache)
            record=json.loads((cache/"replay.json").read_text())
            mesh=record["meshes"][record["moving"][0]["meshes"][0]]
            def values(name):
                offset,length=mesh[name]
                return np.fromfile(cache/"arrays.bin",dtype="<f4",offset=offset,count=length//4)
            self.assertEqual(mesh["info"]["paintModel"],"test")
            np.testing.assert_allclose(values("uv").reshape(-1,2),md["uv"])
            np.testing.assert_allclose(values("color").reshape(-1,4)[:,:3],md["pat"])

    def test_cache(self):
        with TemporaryDirectory() as work:
            pkg = Capture(Path(work))
            cache = pkg.path / "godot"
            export(pkg, cache)
            data = json.loads((cache / "replay.json").read_text())
            blob = (cache / "arrays.bin").read_bytes()

            def read(ref, dtype="<f4"):
                start, size = ref
                self.assertLessEqual(start+size, len(blob))
                return np.frombuffer(blob[start:start+size], dtype=dtype)

            self.assertEqual(len(data["flashes"]), 1)
            self.assertEqual(data["flashes"][0]["pos"], [7, 0, 0])
            self.assertEqual(len(data["static"]), 2)
            self.assertEqual(len(read(data["static"][1]["instances"])), 24)
            np.testing.assert_allclose(read(data["camera"]).reshape(3, 13)[:, 12], 90)
            np.testing.assert_allclose(read(data["meshes"][0]["nor"]), [0, 1, 0]*3)
            np.testing.assert_array_equal(read(data["meshes"][0]["idx"], "<i4"), [1, 2, 0])
            part = data["moving"][0]
            np.testing.assert_array_equal(read(part["visible"], "u1"), [1, 0, 1])
            np.testing.assert_array_equal(read(part["poses"]).reshape(3, 12)[:, 9], [0, 0, 2])
            np.testing.assert_array_equal(read(part["wreck"], "u1"), [0, 0, 1])
            if shutil.which("godot"):
                check = subprocess.run(["godot", "--headless", "--path", str(ROOT / "desktop"),
                    "--quit-after", "12", "--", str(cache), "--benchmark"],
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=45)
                print(check.stdout)
                self.assertEqual(check.returncode, 0)
                self.assertNotIn("SCRIPT ERROR", check.stdout)
                self.assertNotIn("SHADER ERROR", check.stdout)
                self.assertEqual(check.stdout.count("median_ms"), 2)
                navigation = subprocess.run(["godot","--headless","--path",str(ROOT/"desktop"),
                    "--script",str(ROOT/"tests"/"navigation.gd"),"--",str(cache)],
                    capture_output=True,text=True,timeout=45)
                self.assertIn("PASS native seek",navigation.stdout,navigation.stderr)
                self.assertEqual(navigation.returncode,0)
                self.assertNotIn("SCRIPT ERROR",navigation.stderr)


if __name__ == "__main__":
    unittest.main()
