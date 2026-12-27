"""Offline regression tests without an installed game or Blender package."""
import os
import shutil
from unittest.mock import patch
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools/cinematic"))
from time_mapping import plan_turn
from verify_cinematic import aligned_pose, wreck_transition, run_package_checks
from replay_io import ReplayPackage, shoe_poses
from video_qa import probe_video


class ReplayTests(unittest.TestCase):
    def test_shoe_travel_flex_and_reverse_seek(self):
        # One lap on a small loop. Opposite side travel simulates a pivot.
        track = dict(count=12, pitch=.5, rear=-.25, offset=1, road=[.5, 1.5],
                     path=[[0,0,0], [2,2,0], [3,2,1], [5,0,1], [6,0,0]])
        samples = np.zeros((4, 2, 3))
        samples[1, :, 0] = [.5, -.5]
        samples[2, :, 0] = [6, -6]
        samples[2, 0, 1:] = .08
        links = list(shoe_poses(track, samples, .25))
        self.assertEqual(len(links), 24)
        left, right = links[1][0], links[13][0]
        np.testing.assert_allclose(left[1]-left[0], [0,.125,0])
        np.testing.assert_allclose(right[1]-right[0], [0,-.125,0])
        np.testing.assert_allclose(left[2]-left[0], [0,0,.02])
        for loc, quat in links:
            np.testing.assert_allclose(loc[0], loc[-1])
            np.testing.assert_allclose(abs(quat[0] @ quat[-1]), 1.)
            np.testing.assert_allclose(np.linalg.norm(quat, axis=1), 1.)


    def test_early_or_late_wreck_is_not_a_transition(self):
        self.assertTrue(wreck_transition(0, 1))
        for pair in ((1, 1), (0, 0), (1, 0)):
            self.assertFalse(wreck_transition(*pair))

    def test_reject_wreck_and_traversed_turret(self):
        chassis = np.repeat(np.eye(4)[None], 3, axis=0)
        gun = chassis.copy()
        gun[1, :3, 1] = [1, 0, 0]
        self.assertEqual(aligned_pose(chassis, gun, np.array([1, 0, 0])), 2)
        with self.assertRaises(ValueError):
            aligned_pose(chassis, gun, np.array([1, 0, 1]))

    def test_movement_only_round_with_unexpected_ids(self):
        data = dict(scenario="havel-gate", orderPlan="havel-west-duel",
                    clipRound=3, difficulty="standard", steps=[], effects=[],
                    gameShots=[dict(kind="track", id=84, start=0, end=2, at=0, length=4)])
        for fps in (24, 30):
            plan = plan_turn(data, fps)
            self.assertEqual(plan["n_frames"], 24*fps)
            self.assertEqual(plan["shots"][0]["subject_unit"], 84)
            self.assertTrue((np.diff(plan["step_times_per_frame"]) > 0).all())

    def test_recorded_pacing_survives_export(self):
        shot = dict(kind="track", id=5, start=0, end=4, length=12, at=0,
                    knots=[[2, 1], [10, 2]])
        plan = plan_turn(dict(scenario="other", gameShots=[shot], steps=[], effects=[]), 24)
        self.assertEqual(plan["n_frames"], 288)
        self.assertAlmostEqual(plan["step_times_per_frame"][144], 1.5)

    def test_benchmark_event_seconds(self):
        steps = [dict(kind="move", start=5.4, index=i, event=dict(unitId=uid, simTime=10))
                 for i, uid in enumerate((5, 0, 3))]
        steps.append(dict(kind="strike", index=3, start=4., muzzleAt=.3, impact=.67,
                          path=[], event=dict(unitId=1, targetId=12, outcome="penetration")))
        data = dict(scenario="havel-gate", orderPlan="havel-west-duel", clipRound=3,
                    difficulty="standard", steps=steps, effects=[],
                    gameShots=[dict(kind="track", id=5, start=0, end=7, at=0, length=8)])
        for fps in (24, 30):
            plan = plan_turn(data, fps)
            self.assertEqual(len(plan["shots"]), 6)
            for frame, instant in ((289, 4.3), (369, 4.67)):
                index = round(frame*fps/24)
                self.assertAlmostEqual(plan["step_times_per_frame"][index], instant)

    @unittest.skipUnless(os.getenv("IFC_REPLAY"), "Set IFC_REPLAY to the authored Havel package")
    def test_package_regressions(self):
        folder = Path(os.environ["IFC_REPLAY"])
        pkg = ReplayPackage(folder)
        if "figures" in pkg.tracks:
            for unit in pkg.manifest["units"]:
                if not unit.get("hasSoldiers"):
                    continue
                index = list(pkg.tracks["unit_ids"]).index(unit["id"])
                states = pkg.tracks["figures"][:, index]
                self.assertTrue(np.isin(states, [0, 1, 2]).all())
                self.assertTrue(np.all((states != 0).sum(axis=1) == unit["baseStrength"]))
                self.assertTrue(np.all(states[pkg.tracks["wreck"][:, index] == 1] != 1))
        shot = pkg.manifest["shots"][4]
        impact = round(shot["impact_film_time"]*pkg.manifest["fps"])
        col = list(pkg.tracks["unit_ids"]).index(12)
        with patch("verify_cinematic.ReplayPackage", return_value=pkg):
            good = run_package_checks(folder)
            self.assertTrue(good["all_pass"])
            self.assertAlmostEqual(good["metrics"]["vehicle_dimensions"]["Panzer IV H"]
                                   ["measured_gun_forward_m"], 7.02, places=3)
            pkg.tracks["wreck"][impact-1, col] = 1
            bad = run_package_checks(folder, folder/"missing-film.mp4")
            self.assertFalse(bad["all_pass"])
            self.assertFalse(bad["checks"]["panzer12_wreck_transition_at_impact"])
            self.assertFalse(bad["checks"]["video_container_and_sync_checks_pass"])

    def test_missing_or_corrupt_video_overrides_stale_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bad.mp4"
            path.with_suffix(".video_report.json").write_text('{"pass":true}')
            self.assertFalse(probe_video(path, 24, 24)["pass"])
            path.write_bytes(b"not a movie")
            self.assertFalse(probe_video(path, 24, 24)["pass"])

    @unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "Needs FFmpeg")
    def test_decode_media_and_inspect_audio_timing(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.mp4"
            for length in (1, .5):
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i",
                                "testsrc2=s=128x72:r=24:d=1", "-f", "lavfi", "-i",
                                f"anullsrc=r=48000:cl=stereo:d={length}",
                                "-c:v", "libx264", "-c:a", "aac", str(path)], check=True)
                self.assertEqual(probe_video(path, 24, 24)["pass"], length == 1)
                self.assertFalse(probe_video(path, 30, 30)["pass"])
                self.assertFalse(probe_video(path, 23, 24)["pass"])


if __name__ == "__main__":
    unittest.main()
