import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools" / "cinematic"))
from capture_godot import watch


class Watchdog(unittest.TestCase):
    def test_capture_outcomes(self):
        with TemporaryDirectory() as tmp:
            src = Path(tmp) / "source.png"
            Image.new("RGB", (4, 3)).save(src)
            def run(label, script, size=(4,3), idle=4):
                dest = src.with_name(label + ".png")
                cmd = [sys.executable, "-c", "import shutil,sys,time;" + script, src, dest]
                return watch(cmd, [dest], size, idle, .1, .02)["status"]
            copy = "shutil.copyfile(*sys.argv[1:]);"
            self.assertEqual(run("good",copy), "ok")
            self.assertEqual(run("wrong",copy,(5,3)), "incomplete")
            self.assertEqual(run("broken","open(sys.argv[2],'wb').write(b'bad')"), "incomplete")
            self.assertEqual(run("crash",copy+"sys.exit(1)"), "engine_error")
            self.assertEqual(run("exit",copy+"time.sleep(15)"), "shutdown_timeout")
            self.assertEqual(run("idle","time.sleep(15)",idle=.2), "render_timeout")
            with self.assertRaises(ValueError):
                run("good",copy)


if __name__ == "__main__":
    unittest.main()
