import unittest
from server import normalize_xgid, parse_hint_output


class TestGnubgServer(unittest.TestCase):
    def test_normalize_xgid(self):
        bare = "-b----E-C---eE---c-e----B-:0:0:1:65:0:0:0:5:10"
        self.assertEqual(normalize_xgid(bare), f"XGID={bare}")
        self.assertEqual(normalize_xgid(f"XGID={bare}"), f"XGID={bare}")
        self.assertIsNone(normalize_xgid("XGID=bad; rm -rf /"))
        self.assertIsNone(normalize_xgid(""))

    def test_parse_checker_plays(self):
        sample = """
    1. Cubeful 2-ply    24/13                        Eq.: +0.184
       0.542 0.161 0.008 - 0.458 0.112 0.004
    2. Cubeful 2-ply    24/18 13/8                   Eq.: +0.102 (-0.082)
       0.528 0.144 0.007 - 0.472 0.121 0.005
"""
        parsed = parse_hint_output(sample, has_dice=True)
        self.assertEqual(parsed["kind"], "play")
        self.assertEqual(len(parsed["plays"]), 2)
        self.assertEqual(parsed["plays"][0]["notation"], "24/13")
        self.assertAlmostEqual(parsed["plays"][0]["equity"], 0.184)
        self.assertAlmostEqual(parsed["plays"][0]["chances"]["win"], 0.542)
        self.assertEqual(parsed["plays"][1]["notation"], "24/18 13/8")
        self.assertAlmostEqual(parsed["plays"][1]["diff"], -0.082)

    def test_parse_cube_decision(self):
        sample = """
Cube analysis
2-ply cubeless equity +0.520
  0.654 0.241 0.014 - 0.346 0.072 0.003
Cubeful equities:
1. Double, take         +0.642
2. No double            +0.581 (-0.061)
3. Double, pass         +1.000 (+0.358)
Proper cube action: Double, take
"""
        parsed = parse_hint_output(sample, has_dice=False)
        self.assertEqual(parsed["kind"], "cube")
        self.assertEqual(parsed["action"], "Double, take")
        self.assertEqual(len(parsed["rows"]), 3)
        self.assertEqual(parsed["rows"][0]["label"], "Double, take")
        self.assertAlmostEqual(parsed["rows"][1]["diff"], -0.061)
        self.assertAlmostEqual(parsed["chances"]["win"], 0.654)


if __name__ == "__main__":
    unittest.main()
