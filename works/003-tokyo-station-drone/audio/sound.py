"""音の合成。使い方: python sound.py <出力 wav>（node も使う）

風切り音と新幹線の通過音は、映像と同じ飛行の記録（telemetry.mjs）から作る。
曲は 100 BPM。1 小節 2.4 秒で、小節の頭が場面の変わり目（4.2 / 9.0 / 13.8 / 18.6 / 23.4 秒）に重なる。
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import butter, fftconvolve, sosfilt, sosfiltfilt

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "shared/audio"))
from synth import SR, band_noise, loudness, master, note, pan, seconds, write_wav24  # noqa: E402

LENGTH = 26.0  # index.html の data-duration と揃える
N = int(LENGTH * SR)
T = np.arange(N) / SR
BEAT = 0.6
DROP = 13.8
rng = np.random.default_rng(1914)


def curve(*points):
    """(秒, 値) を滑らかにつなぐ"""
    x, y = np.array(points, float).T
    i = np.clip(np.searchsorted(x, T, side="right") - 1, 0, len(x) - 2)
    p = np.clip((T - x[i]) / (x[i + 1] - x[i]), 0, 1)
    return y[i] + (y[i + 1] - y[i]) * p * p * (3 - 2 * p)


def slow(rate, low, high):
    """ゆっくりした乱れ"""
    knots = rng.random(int(LENGTH * rate) + 4)
    x = T * rate
    i = x.astype(int)
    f = (x - i) ** 2 * (3 - 2 * (x - i))
    return low + (high - low) * (knots[i] * (1 - f) + knots[i + 1] * f)


def put(bus, start, x):
    """start 秒に足す。端からはみ出すぶんは切る"""
    i = int(round(start * SR))
    a, b = max(i, 0), min(i + len(x), N)
    if b > a:
        bus[a:b] += x[a - i : b - i]


def reverb(x, length, bright):
    t = seconds(length)
    ir = rng.standard_normal((len(t), 2)) * (np.exp(-6.9 * t / length) * np.minimum(t / 0.02, 1))[:, None]
    ir = sosfilt(butter(1, [160, bright], "band", fs=SR, output="sos"), ir, axis=0)
    return fftconvolve(x, ir / np.sqrt((ir**2).sum(0)), axes=0)[:N]


def tone(freq, length, partials, attack, decay, release=0.03):
    """倍音ごとに減り方の違う、弾いた音"""
    t = seconds(length)
    y = sum(g * np.sin(2 * np.pi * freq * k * t) * np.exp(-t * k**0.7 / decay) for k, g in partials)
    return y * np.minimum(t / attack, 1) * np.minimum((length - t) / release, 1)


def wind(log):
    """速さで厚み、傾きで左右、降下で低いうなりが増す。細い帯域を使うと虫の羽音のように鳴るので避ける"""
    speed, fall, roll, height = log[:, 0], np.maximum(-log[:, 1], 0), log[:, 2], log[:, 3]
    v = np.clip(speed / 130, 0, 1.25)
    turn = np.clip(np.abs(roll) / 0.42, 0, 1)
    out = band_noise(rng, LENGTH, 45, 190) * (v**1.3 * 0.55 + np.clip(fall / 110, 0, 1) * 0.5)[:, None] * slow(1.8, 0.7, 1)[:, None]
    out += band_noise(rng, LENGTH, 190, 700) * (v**1.6 * (0.42 + 0.25 * turn) * slow(2.6, 0.6, 1))[:, None]
    out += band_noise(rng, LENGTH, 700, 2600) * (v**2.2 * (0.13 + 0.10 * turn) * slow(3.4, 0.5, 1))[:, None]
    # 地面や壁に近いと、返ってくる音で少し明るくなる
    out += band_noise(rng, LENGTH, 1600, 5200) * (v**1.5 * 0.05 * np.exp(-height / 12))[:, None]
    lean = np.clip(roll / 0.42, -1, 1) * 0.35
    return out * np.stack([1 - lean, 1 + lean], 1)


def shinkansen(passed, distance, length):
    """車体のうちカメラに最も近い点からの距離で大きさを決める。進行方向の右側を抜けていく"""
    along = np.maximum(np.maximum(-passed, passed - length), 0)
    near = 1 / (1 + (np.hypot(along, distance) / 13) ** 2)
    inside = gaussian_filter1d(((passed > 0) & (passed < length)).astype(float), 0.02 * SR)
    body = band_noise(rng, LENGTH, 60, 320) * 0.75 + band_noise(rng, LENGTH, 320, 1400) * 0.42 + band_noise(rng, LENGTH, 1400, 5200) * 0.12
    # 車両の継ぎ目ごとの、わずかな脈
    joint = 1 + 0.35 * np.exp(-(((passed % 25) - 12.5) ** 2) / 8) * inside
    out = body * (near * joint)[:, None]
    for edge, size in ((0, 1.0), (length, 0.55)):
        at = np.argmax(passed > edge) / SR
        t = seconds(0.7)
        out_boom = np.sin(2 * np.pi * (34 * t + 26 * 0.09 * (1 - np.exp(-t / 0.09)))) * np.exp(-t / 0.16) * np.minimum(t / 0.012, 1)
        put(out, at - 0.02, pan(out_boom, 0.2) * size * 0.9)
    side = np.clip(passed / 60, -1, 1)
    return out * np.stack([0.62 + 0.18 * side, 1.12 - 0.05 * side], 1), np.argmax(passed > 0) / SR


BARS = [
    (-0.6, ["D3", "A3", "C4", "E4", "F4"], "D2"),
    (1.8, ["D3", "A3", "C4", "E4", "F4"], "D2"),
    (4.2, ["A#2", "F3", "A3", "C4", "D4"], "A#1"),
    (6.6, ["C3", "G3", "A#3", "D4", "E4"], "C2"),
    (9.0, ["G2", "F3", "A#3", "D4", "A4"], "G1"),
    (11.4, ["A2", "E3", "G3", "D4", "E4"], "A1"),
    (13.8, ["D3", "A3", "C4", "E4", "F4"], "D2"),
    (16.2, ["A#2", "F3", "A3", "C4", "D4"], "A#1"),
    (18.6, ["F2", "E3", "A3", "C4", "G4"], "F1"),
    (21.0, ["C3", "G3", "A3", "D4", "E4"], "C2"),
    (23.4, ["F2", "C3", "A3", "E4", "G4"], "F1"),
]


def pads():
    out = np.zeros((N, 2))
    bright = curve((0, 0.25), (4.2, 0.35), (13.5, 1.0), (18.6, 0.9), (23.4, 0.45), (26, 0.2))
    for start, names, _ in BARS:
        length = 2.4 + 1.1 + (2 if start > 23 else 0)
        t = seconds(length)
        a = max(int(round((start - 0.25) * SR)), 0)
        glow = bright[np.minimum(a + np.arange(len(t)), N - 1)]
        env = np.sin(np.clip(t / 0.6, 0, 1) * np.pi / 2) ** 2 * np.sin(np.clip((length - t) / 1.1, 0, 1) * np.pi / 2) ** 2
        chord = np.zeros((len(t), 2))
        for k, name in enumerate(names):
            for side in (-1, 1):
                f = note(name) * (1 + side * 0.0022 * rng.uniform(0.6, 1))
                y = sum(np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6.28)) / h**1.25 * (1 if h == 1 else glow ** (0.35 * h)) for h in range(1, 8))
                chord += pan(y, side * (0.3 + 0.12 * k)) / (1 + 0.12 * k)
        put(out, start - 0.25, chord * env[:, None])
    return out / 9


def pulse():
    """16 分の分散和音。左右へ返る残響で広げる"""
    out = np.zeros((N, 2))
    level = curve((0, 0), (1.2, 0.0), (4.2, 0.35), (9, 0.6), (13.2, 1.0), (13.8, 1.0), (21, 0.8), (23.4, 0.35), (25.2, 0))
    order = [0, 2, 4, 3, 1, 3, 4, 2]
    for start, names, _ in BARS:
        for i in range(16):
            at = start + i * BEAT / 4
            if not 0 <= at < 25:
                continue
            f = note(names[order[i % 8]]) * 2
            x = tone(f, 0.55, ((1, 1), (2, 0.34), (3, 0.12), (4, 0.05)), 0.004, 0.13)
            accent = (1.0 if i % 4 == 0 else 0.55) * level[int(at * SR)]
            for echo in range(4):
                put(out, at + echo * BEAT * 0.75, pan(x, (-1) ** (i + echo) * 0.55) * accent * 0.42**echo)
    return out


def rhythm():
    drums, bass = np.zeros((N, 2)), np.zeros((N, 2))
    duck = np.ones(N)
    t = seconds(0.42)
    kick = np.sin(2 * np.pi * (47 * t + 75 * 0.035 * (1 - np.exp(-t / 0.035)))) * np.exp(-t / 0.13) * np.minimum(t / 0.002, 1)
    for i in range(int(round((23.4 - DROP) / BEAT))):
        at = DROP + i * BEAT
        size = 1 if at < 21 else 1 - (at - 21) / 3.2
        put(drums, at, pan(kick, 0) * 0.95 * size)
        a = int(at * SR)
        w = min(int(0.42 * SR), N - a)
        duck[a : a + w] = np.minimum(duck[a : a + w], 1 - 0.55 * size * np.exp(-np.arange(w) / SR / 0.13))
        if i % 2:  # 2・4 拍目の柔らかい手拍子
            s = seconds(0.22)
            put(drums, at, band_noise(rng, 0.22, 900, 4200) * (np.exp(-s / 0.05) * np.minimum(s / 0.002, 1))[:, None] * 0.13 * size)
        for k in range(4):
            s = seconds(0.07)
            put(drums, at + k * BEAT / 4, band_noise(rng, 0.07, 6500, 12000) * np.exp(-s / (0.030 if k == 2 else 0.013))[:, None] * (0.050 if k == 2 else 0.024) * size)
    for start, _, root in BARS:
        f = note(root)
        if start < 4:
            continue
        steps = 8 if DROP <= start < 21 else 2
        for i in range(steps):
            length = 2.4 / steps
            x = tone(f * (2 if steps == 8 and i % 4 == 3 else 1), length + 0.05, ((1, 1), (2, 0.40), (3, 0.16)), 0.012, 0.9 if steps == 2 else 0.24, 0.06)
            put(bass, start + i * length, pan(x, 0) * (0.42 if start < DROP else 0.55 if start < 23 else 0.32))
    return drums, bass, duck


def rises():
    """落ちる直前のせり上がりと、落ちた瞬間の一撃"""
    out = np.zeros((N, 2))
    up = curve((0, 0), (10.2, 0), (13.55, 1), (13.75, 0), (26, 0)) ** 2
    for low, high, delay in ((300, 900, 0.0), (900, 2600, 0.35), (2600, 6000, 0.6)):
        out += band_noise(rng, LENGTH, low, high) * (np.clip((up - delay) / (1 - delay), 0, 1) * (0.16 if low < 2000 else 0.07))[:, None]
    t = seconds(2.2)
    boom = np.sin(2 * np.pi * np.cumsum(33 + 50 * np.exp(-t / 0.22)) / SR) * np.exp(-t / 0.6) * np.minimum(t / 0.004, 1)
    put(out, DROP, pan(boom, 0) * 0.85)
    # 大きな建物の脇を抜ける瞬間の、風の膨らみ
    for at, size, side in ((3.75, 0.5, 0.2), (7.2, 0.45, -0.7), (9.6, 0.5, -0.6), (15.0, 0.75, 0.7), (16.45, 0.5, -0.3), (19.45, 0.55, -0.7)):
        swell = np.exp(-(((T - at) / np.where(T < at, 0.30, 0.42)) ** 2)) * size
        out += band_noise(rng, LENGTH, 160, 1500) * swell[:, None] * 0.26 * np.sqrt(2) * np.array([1 - side, 1 + side]) / 2
    return out


def bells():
    out = np.zeros((N, 2))
    for at, name, side in ((0.6, "A5", -0.4), (2.4, "E5", 0.4), (18.6, "C6", 0.3), (19.8, "A5", -0.3), (21.0, "G5", 0.4), (22.2, "E5", -0.4), (23.4, "C6", 0.0), (24.0, "G5", 0.4), (24.6, "E5", -0.4)):
        put(out, at, pan(tone(note(name), 3.0, ((1, 1), (2.0, 0.25), (3.01, 0.08)), 0.008, 0.9), side))
    return out


def main(path):
    done = subprocess.run(["node", str(Path(__file__).with_name("telemetry.mjs"))], capture_output=True, text=True)
    if done.returncode:
        raise SystemExit(f"飛行の記録を取り出せない:\n{done.stderr}")
    data = json.loads(done.stdout)
    rows = np.array(data["rows"])
    log = np.stack([np.interp(T, np.arange(len(rows)) / data["rate"], c) for c in rows.T], 1)

    train, at = shinkansen(log[:, 4], log[:, 5], data["length"])
    drums, bass, duck = rhythm()
    pump = duck[:, None]
    music = pads() * pump * curve((0, 0.35), (4.2, 0.5), (13.5, 0.75), (13.8, 0.9), (23.4, 0.9), (26, 0.5))[:, None] * 0.62
    arps = pulse() * pump * 0.17
    chime = bells() * 0.09
    air = wind(log) * 0.17
    dry = music + arps + chime + bass * pump * 0.42 + drums * 0.42 + air + train * 0.34 + rises() * 0.9
    wet = music * 0.5 + arps * 0.9 + chime * 1.6 + drums * 0.05 + train * 0.12
    mix = dry + reverb(wet, 2.8, 6500) * 0.5
    mix = sosfiltfilt(butter(2, 30, "highpass", fs=SR, output="sos"), mix, axis=0)
    mix *= curve((0, 0), (0.35, 1), (24.2, 1), (25.9, 0), (26, 0))[:, None]
    mix = master(mix, target_lufs=-16.0, ceiling_db=-2.0)
    write_wav24(path, mix)
    print(f"{loudness(mix):.2f} LUFS / 新幹線の先頭が並ぶのは {at:.2f} 秒")


if __name__ == "__main__":
    main(sys.argv[1])
