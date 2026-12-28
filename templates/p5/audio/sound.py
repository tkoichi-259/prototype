"""音の合成。使い方: python sound.py <出力 wav>"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "shared/audio"))
from synth import SR, band_noise, master, note, pan, seconds, write_wav24  # noqa: E402

LENGTH = 8.0  # index.html の data-duration と揃える
rng = np.random.default_rng(1)

mix = band_noise(rng, LENGTH, 120, 900) * 0.02
for i, name in enumerate(["D4", "A4", "E5", "F#5"]):
    t = seconds(2.0)
    tone = np.sin(2 * np.pi * note(name) * t) * np.exp(-t / 0.6) * np.minimum(t / 0.004, 1)
    start = int(i * 2 * SR)
    mix[start : start + len(t)] += pan(tone * np.minimum((2.0 - t) / 0.05, 1), (i % 2 - 0.5) * 0.8) * 0.3

write_wav24(sys.argv[1], master(mix))
