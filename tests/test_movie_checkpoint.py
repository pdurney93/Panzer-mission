"""Offline browser capture checkpoint integrity."""
from pathlib import Path
from types import SimpleNamespace
from tempfile import TemporaryDirectory
import sys
import unittest
from unittest.mock import patch

from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"tools"/"cinematic"))
import browser_movie as movie


class FrameCache(unittest.TestCase):
    def test_settings_and_source_guard(self):
        with TemporaryDirectory() as tmp, patch.object(movie,"REPO_ROOT",Path(tmp)):
            field=Path(tmp)/"field"
            field.mkdir()
            source=field/"demo.js"
            source.write_text("one")
            args=SimpleNamespace(work=Path(tmp)/"frames",resume=False,
                scenario="havel-gate",turn=2,start=0,end=60,fps=24,width=1280,height=720,quality="high")
            movie.checkpoint(args)
            with self.assertRaises(FileExistsError):
                movie.checkpoint(args)
            args.resume=True
            movie.checkpoint(args)
            args.style="acrylic"
            with self.assertRaises(ValueError):
                movie.checkpoint(args)
            args.style="natural"
            movie.checkpoint(args)
            args.start=1
            with self.assertRaises(ValueError):
                movie.checkpoint(args)
            args.start=0
            source.write_text("two")
            with self.assertRaises(ValueError):
                movie.checkpoint(args)

    def test_campaign_history(self):
        folder=movie.REPO_ROOT/"tests"/"campaign_orders"
        plan=movie.recorded_orders("spree-heights",2,folder)
        self.assertEqual(plan["campaign"],"western-shield")
        self.assertEqual([len(m["turns"]) for m in plan["missions"]],[12,12,2])
        for name,turn in [("unknown",1),("spree-heights",0),("havel-gate",13)]:
            with self.assertRaises(ValueError):
                movie.recorded_orders(name,turn,folder)
        with TemporaryDirectory() as tmp, patch.object(movie,"REPO_ROOT",Path(tmp)):
            args=SimpleNamespace(work=Path(tmp)/"frames",resume=False,
                scenario="spree-heights",turn=2,start=0,end=60,fps=24,width=1280,
                height=720,quality="high",orders=plan)
            movie.checkpoint(args)
            args.resume=True
            movie.checkpoint(args)
            plan["missions"][0]["turns"].pop()
            with self.assertRaises(ValueError):
                movie.checkpoint(args)

    def test_partial_frames_are_rejected(self):
        with TemporaryDirectory() as tmp:
            path=Path(tmp)/"00004.jpg"
            self.assertFalse(movie.good_frame(path,64,32))
            Image.new("RGB",(64,32),"blue").save(path)
            self.assertTrue(movie.good_frame(path,64,32))
            self.assertFalse(movie.good_frame(path,64,64))
            path.write_bytes(path.read_bytes()[:40])
            self.assertFalse(movie.good_frame(path,64,32))


if __name__=="__main__":
    unittest.main()
