"""Test real media, HTTP payloads and cost gating without paid calls.
Run from the repo root with python tests/test_film_lab.py
"""

from pathlib import Path
import base64, sys, os, tempfile, unittest
from unittest.mock import patch
from fractions import Fraction

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from film_lab import render


class Lab(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.tmp.name)
        cls.source = cls.root / "source.mp4"
        render.run(
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=192x96:rate=24:duration=9",
            "-f",
            "lavfi",
            "-i",
            "anoisesrc=sample_rate=24000:duration=9:seed=17",
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            cls.source,
        )
        cls.ref = cls.root / "ref.png"
        render.run(
            "ffmpeg", "-loglevel", "error", "-i", cls.source, "-frames:v", "1", cls.ref
        )

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.output = self.root / (self._testMethodName + ".mp4")

    def test_wan_windows_and_local_fallback(self):
        batches = []

        def identity(frames, offset):
            batches.append((offset, len(frames)))
            return frames

        with patch.object(render.wan, "load", return_value=identity), patch.object(
            render,
            "capabilities",
            return_value={"wan": True, "local": False, "cloud": False},
        ):
            mode, note = render.finish(
                self.source, self.output, budget=300, cuts=[2, 5]
            )
            self.assertEqual(mode, "wan")
            self.assertIn("No render was submitted", note)
            self.assertEqual(batches, [(0, 49), (48, 73), (120, 49), (168, 49)])
            self.assertEqual(render.inspect(self.output), render.inspect(self.source))

    def test_shot_boundaries(self):
        self.assertEqual(
            list(render.windows(216, Fraction(24), [3, 5, 8])),
            [(0, 120, 140), (120, 216, 112)],
        )
        self.assertEqual(list(render.windows(12, Fraction(24))), [(0, 12, 56)])

    @patch.dict(os.environ, {"RUNWAYML_API_SECRET": "test-only"})
    @patch.object(
        render.Runway, "request", side_effect=AssertionError("Unexpected network call")
    )
    def test_paid_path_and_reference(self, request):
        jobs = []

        def service(body, result, progress):
            jobs.append(body)
            result.write_bytes(base64.b64decode(body["videoUri"].split(",")[1]))
            self.assertEqual(
                render.run(
                    "ffprobe",
                    "-v",
                    "error",
                    "-select_streams",
                    "a",
                    "-show_entries",
                    "stream=index",
                    "-of",
                    "csv=p=0",
                    result,
                ),
                b"",
            )
            progress(1)

        with patch.object(render.Runway, "balance", return_value=1000), patch.object(
            render.Runway, "generate", side_effect=service
        ), patch.object(
            render, "enhance", side_effect=AssertionError("Unexpected fallback")
        ):
            mode, _ = render.finish(
                self.source,
                self.output,
                budget=252,
                cuts=[3, 5, 8],
                reference=self.ref,
                second=6.5,
            )
        self.assertEqual(mode, "cloud")
        self.assertEqual(len(jobs), 2)
        self.assertNotIn("keyframes", jobs[0])
        self.assertEqual(jobs[1]["keyframes"][0]["seconds"], 1.5)
        self.assertTrue(
            jobs[1]["keyframes"][0]["uri"].startswith("data:image/jpeg;base64,")
        )
        self.assertEqual(render.inspect(self.output), render.inspect(self.source))

        def audio(path):
            return render.run(
                "ffmpeg",
                "-v",
                "error",
                "-i",
                path,
                "-map",
                "0:a",
                "-c",
                "copy",
                "-f",
                "hash",
                "-",
            )

        self.assertEqual(audio(self.source), audio(self.output))

    @patch.dict(os.environ, {"RUNWAYML_API_SECRET": "test-only"})
    def test_no_unapproved_calls(self):
        with patch.object(render, "enhance") as local, patch.object(
            render.Runway, "request"
        ) as api, patch.object(
            render, "capabilities", return_value={"local": True, "cloud": True}
        ):
            self.assertEqual(render.finish(self.source, self.output)[0], "local")
            api.assert_not_called()
            with self.assertRaises(ValueError):
                render.finish(self.source, self.output, budget=2)
            api.assert_not_called()
            api.return_value = {"creditBalance": 20}
            self.assertEqual(
                render.finish(self.source, self.output, budget=280)[0], "local"
            )
            api.assert_called_once_with("organization")
            api.reset_mock()
            api.side_effect = TimeoutError()
            self.assertEqual(
                render.finish(self.source, self.output, budget=280)[0], "local"
            )
            api.assert_called_once_with("organization")
            self.assertEqual(local.call_count, 3)

    @patch.dict(os.environ, {"RUNWAYML_API_SECRET": "test-only"})
    @patch.object(render, "capabilities", return_value={"cloud": True, "local": False})
    def test_no_paid_retries(self, flags):
        with patch.object(
            render.Runway,
            "request",
            side_effect=[{"creditBalance": 1000}, TimeoutError()],
        ) as api:
            mode, note = render.finish(self.source, self.output, budget=300)
            self.assertEqual(mode, "original")
            self.assertIn("charges", note)
            self.assertEqual(
                [c.args[0] for c in api.call_args_list],
                ["organization", "video_to_video"],
            )

    @unittest.skipUnless(render.capabilities()["local"], "OpenCV contrib not installed")
    def test_offline(self):
        small = self.root / "tiny.mp4"
        render.run(
            "ffmpeg",
            "-v",
            "error",
            "-i",
            self.source,
            "-t",
            "0.5",
            "-c:v",
            "libx264",
            small,
        )
        mode, _ = render.finish(small, self.output)
        self.assertEqual(mode, "local")
        self.assertEqual(render.inspect(self.output), (12, 24, 384, 192))


if __name__ == "__main__":
    unittest.main()
