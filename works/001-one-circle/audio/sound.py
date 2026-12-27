"""「ひとつの円」の音。src/events.mjs（映像と同じ式から出した時刻）だけを見て合成する。

全編を長さ T の輪として扱い、余韻は末尾から先頭へ回り込ませる。だからループの継ぎ目が無い。
使い方: python sound.py <出力 wav>（Node.js も要る）
"""
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt

WORK = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(WORK.parents[1] / "shared/audio"))
from synth import SR, limit_loop, loudness, note, write_wav24  # noqa: E402

data = json.loads(subprocess.run(["node", str(WORK / "src/events.mjs")], capture_output=True, check=True).stdout)
N = round(data["duration"] * SR)
BEAT = data["beat"]
rng = np.random.default_rng(1960)

dry = np.zeros((N, 2))  # 直接音
send = np.zeros((N, 2))  # 残響へ送る音
pad_bus = np.zeros((N, 2))  # 和音。キックで沈ませる
kicks = []


def ev(kind):
    return [e for e in data["events"] if e["type"] == kind]


def one(kind):
    return ev(kind)[0]


def put(sig, t, gain=1.0, pan=0.0, wet=0.25, bus=None):
    """pan は -1..1。左右差は音量と 0.3ms までの時間差で作る"""
    pan = max(-0.85, min(0.85, pan))
    if sig.ndim == 1:
        a = (pan + 1) * np.pi / 4
        d = int(abs(pan) * 0.0003 * SR)
        left = np.concatenate([np.zeros(d if pan > 0 else 0), sig, np.zeros(0 if pan > 0 else d)])
        right = np.concatenate([np.zeros(0 if pan > 0 else d), sig, np.zeros(d if pan > 0 else 0)])
        sig = np.stack([left * np.cos(a), right * np.sin(a)], 1) * 1.2
    idx = (round(t * SR) + np.arange(len(sig))) % N
    np.add.at(dry if bus is None else bus, idx, sig * gain)
    if wet:
        np.add.at(send, idx, sig * gain * wet)


def tt(sec):
    return np.arange(int(sec * SR)) / SR


def edge(x, a=0.001, r=0.02):
    n, m = max(1, int(a * SR)), int(r * SR)
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m) ** 2
    return x


def band(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, min(hi, SR * 0.45)], "band", fs=SR, output="sos"), x)


# ---- 楽器 ----
def kick(depth=1.0, length=0.7):
    t = tt(length)
    f = 46 + 95 * np.exp(-t / 0.022) + 26 * np.exp(-t / 0.09)
    x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (0.17 * depth + 0.03))
    x = np.tanh(1.7 * x) * 0.75
    skin = band(rng.standard_normal(len(t)), 900, 3200) * np.exp(-t / 0.004) * 0.35
    return edge(x + skin, 0.0006)


def wood(f, hard=0.5, length=1.1):
    """マリンバ寄りの木の音。板の倍音比 1 : 3.98 : 10.2 と共鳴管の濁り"""
    t = tt(length)
    d = 0.30 * (440 / f) ** 0.45
    x = np.sin(2 * np.pi * f * t) * np.exp(-t / d)
    x += 0.10 * np.sin(2 * np.pi * f * 1.003 * t + 0.6) * np.exp(-t / (d * 1.5))
    x += (0.16 + 0.24 * hard) * np.sin(2 * np.pi * f * 3.98 * t + 0.3) * np.exp(-t / (d * 0.20))
    if f * 10.2 < 16000:
        x += 0.16 * hard * np.sin(2 * np.pi * f * 10.2 * t) * np.exp(-t / (d * 0.06))
    mallet = band(rng.standard_normal(len(t)), 500, 2600 + 3500 * hard) * np.exp(-t / 0.0035)
    return edge(x + (0.14 + 0.32 * hard) * mallet, 0.0006)


def block(f, length=0.3):
    """乾いた木片。歯車の歯のように使う"""
    t = tt(length)
    x = sum(a * np.sin(2 * np.pi * f * r * t + p) * np.exp(-t / d) for r, a, d, p in [(1, 1, 0.032, 0), (1.72, 0.5, 0.018, 1), (2.93, 0.3, 0.010, 2)])
    return edge(x + 0.5 * band(rng.standard_normal(len(t)), 1200, 5500) * np.exp(-t / 0.0025), 0.0005)


def metal(f, length=4.0, bright=0.5):
    """薄い金属棒。わずかにずれた対を重ね、うなりを作る"""
    t = tt(length)
    x = np.zeros(len(t))
    for r, a, d in [(1, 1, 1.5), (2.756, 0.45 * bright + 0.1, 0.8), (5.404, 0.30 * bright, 0.35), (8.933, 0.16 * bright, 0.14)]:
        if f * r < 17000:
            for k, dt in ((0.6, 1.0), (0.4, 1.0011)):
                x += k * a * np.sin(2 * np.pi * f * r * dt * t) * np.exp(-t / d)
    return edge(x, 0.0012, 0.3)


def pluck(f, length=1.6, bright=0.5):
    """低い弦。倍音ほど早く消える"""
    t = tt(length)
    x = np.zeros(len(t))
    for n in range(1, 13):
        a = np.sin(np.pi * n * 0.21) / n ** (1.35 - 0.4 * bright)
        x += a * np.sin(2 * np.pi * f * n * np.sqrt(1 + 0.0002 * n * n) * t) * np.exp(-t * (1.5 + 0.9 * n))
    return edge(np.tanh(1.2 * x) * 0.7, 0.0015)


def pad(names, length, attack, release, bright=0.4, trem=None):
    """柔らかい和音。声ごとに少しずれた 3 本を左右に散らす"""
    t = tt(length)
    out = np.zeros((len(t), 2))
    for i, nm in enumerate(names):
        f = note(nm)
        for v, det in enumerate((-0.0016, 0.0, 0.0019)):
            wob = 1 + 0.0009 * np.sin(2 * np.pi * (0.23 + 0.07 * v + 0.05 * i) * t + v * 2 + i)
            ph = 2 * np.pi * np.cumsum(f * (1 + det) * wob) / SR + rng.uniform(0, 6.28)
            x = np.zeros(len(t))
            for n in range(1, 8):
                if f * n < 6000:
                    breathe = 1 + 0.35 * np.sin(2 * np.pi * 0.31 * t + n + i)
                    x += np.sin(n * ph) / n ** (2.3 - bright) * (breathe if n > 1 else 1)
            p = (v - 1) * 0.6 + (i % 2 - 0.5) * 0.3
            out[:, 0] += x * np.cos((p + 1) * np.pi / 4)
            out[:, 1] += x * np.sin((p + 1) * np.pi / 4)
    env = np.minimum(1, t / attack) ** 1.4 * np.clip((length - t) / release, 0, 1) ** 1.6
    if trem is not None:
        env = env * trem(t)
    return out * env[:, None] / (3 * len(names) ** 0.6)


def air(length, f0, f1, shape, q=1.1, curve=1.0):
    """空気の音。中心周波数が動く帯域雑音（状態変数フィルタ）を左右別の雑音で作る"""
    n = int(length * SR)
    p = np.arange(n) / n
    f = f0 * (f1 / f0) ** (p ** curve)
    g = np.tan(np.pi * np.minimum(f, 15000) / SR)
    k = 1 / q
    a1 = 1 / (1 + g * (g + k))
    out = np.zeros((n, 2))
    for c in range(2):
        x = rng.standard_normal(n)
        s1 = s2 = 0.0
        y = np.empty(n)
        for i in range(n):
            v3 = x[i] - s2
            v1 = a1[i] * s1 + a1[i] * g[i] * v3
            v2 = s2 + g[i] * v1
            s1, s2 = 2 * v1 - s1, 2 * v2 - s2
            y[i] = v1
        out[:, c] = y
    mid = out.mean(1, keepdims=True)
    return (0.6 * mid + 0.55 * out) * shape(p)[:, None]


def do_kick(t, gain=1.0, depth=1.0, wet=0.05):
    put(kick(depth), t, gain, 0, wet)
    kicks.append((t, gain))


# ---- 1. 落下と着地 ----
e = one("lift")
put(air(0.42, 500, 1500, lambda p: np.sin(np.pi * p) ** 2), e["t"], 0.10, e["pan"], 0.5)
e = one("fall")
put(air(e["end"] - e["t"], 2600, 260, lambda p: p**2.6, 1.6), e["t"], 0.42, 0, 0.25)
e = one("impact")
do_kick(e["t"], 1.15, 1.7, 0.16)
put(wood(note("D3"), 0.8, 1.4), e["t"], 0.55, e["pan"], 0.45)
put(air(0.7, 420, 90, lambda p: (1 - p) ** 3, 0.8), e["t"], 0.5, 0, 0.3)
e = one("curl")
put(pad(["D3", "A3", "E4", "F#4"], 3.1, 0.55, 1.9, 0.45), e["t"], 0.40, 0, 0.45, pad_bus)
put(air(e["end"] - e["t"] + 0.25, 180, 900, lambda p: np.sin(np.pi * p**1.4) ** 2, 1.0), e["t"], 0.22, 0, 0.4)

# ---- 2. 分割と升目 ----
for e, (a, b) in zip(ev("split"), (("A4", "D3"), ("E5", "A2"))):
    put(block(1150 + 260 * e["n"]), e["t"], 0.42, e["pan"], 0.3)
    put(wood(note(a), 0.75), e["t"], 0.50, e["pan"], 0.35)
    put(pluck(note(b), 1.2, 0.3), e["t"], 0.42, 0, 0.15)
    do_kick(e["t"], 0.6, 0.6)


def run(kind, scale, gain, hard, gap=0.03, rows=None, inst=wood):
    """升目の出来事を、同じ時刻ごとに 1 音にまとめて旋律にする"""
    groups = {}
    for x in ev(kind):
        if rows is None or x["j"] in rows:
            groups.setdefault(round(x["t"], 3), []).append(x)
    last, k = -1.0, 0
    for t in sorted(groups):
        if t - last < gap:
            continue
        g = groups[t]
        pan = float(np.mean([x["pan"] for x in g])) if len(g) < 3 else 0.7 * (-1) ** k
        fade = 1 / (1 + 0.05 * k)
        put(inst(note(scale[k % len(scale)]), hard), g[0]["t"], gain * fade, pan * 0.8, 0.38)
        last, k = t, k + 1


UP = ["D4", "F#4", "A4", "B4", "D5", "E5", "F#5", "A5", "B5", "D6", "E6", "F#6"]
do_kick(one("fan")["t"], 0.75, 0.8)
run("fan", UP, 0.40, 0.45)
put(pad(["B2", "F#3", "A3", "D4"], 2.7, 0.35, 1.2, 0.35), one("fan")["t"], 0.34, 0, 0.4, pad_bus)
do_kick(one("wave1")["t"], 0.8, 0.8)
put(pluck(note("B1"), 1.4, 0.4), one("wave1")["t"], 0.5, 0, 0.1)
run("wave1", ["B4", "F#5", "D5", "A5", "E5", "B5", "F#5", "D6", "A5", "E6"], 0.40, 0.55)
w2 = min(x["t"] for x in ev("wave2"))
do_kick(w2, 0.8, 0.8)
put(pluck(note("G1"), 1.4, 0.4), w2, 0.55, 0, 0.1)
put(pad(["G2", "D3", "B3", "F#4"], 2.3, 0.3, 0.7, 0.4), w2, 0.36, 0, 0.4, pad_bus)
run("wave2", ["D6", "B5", "A5", "F#5", "E5", "D5", "B4", "A4", "F#4", "D4"], 0.42, 0.55, rows=(-1,))
w3 = min(x["t"] for x in ev("wave3"))
for x in ev("wave3"):
    if x["j"] == 0:
        put(block(820 + 90 * (3 - x["i"])), x["t"], 0.24, x["pan"], 0.3)
do_kick(w3, 0.55, 0.5)

# ---- 引き伸ばし → 縞 ----
e = one("stretch")
do_kick(e["t"], 0.95, 1.2)
t = tt(0.75)
glide = note("A1") * 2 ** (2.0 * np.clip(t / 0.5, 0, 1) ** 2)
zip_ = sum(np.sin(n * 2 * np.pi * np.cumsum(glide) / SR + n) / n**1.3 * np.exp(-t * 0.8 * n) for n in range(1, 9))
put(edge(np.tanh(zip_) * np.clip(1 - t / 0.75, 0, 1) ** 1.3, 0.003), e["t"], 0.34, e["pan"], 0.35)
put(air(0.6, 300, 5200, lambda p: np.sin(np.pi * p**0.8) ** 1.5, 1.2), e["t"], 0.32, 0, 0.35)

for e, nm, bell in zip(ev("gather"), ("D2", "D2", "B1"), ("D5", "A5", "F#5")):
    do_kick(e["t"], 1.0, 1.0)
    put(pluck(note(nm), 1.3, 0.6), e["t"], 0.60, 0, 0.12)
    put(metal(note(bell), 2.6, 0.35), e["t"], 0.13, -0.3 + 0.3 * e["n"], 0.6)
    put(block(900 + 200 * e["n"]), e["t"], 0.22, 0.3, 0.3)
g0 = ev("gather")[0]["t"]
sway = [e["t"] for e in ev("sway")]
wind = one("wind")


def pulse(t):
    # 縞の押し出しと同じ拍でふくらむ
    return 0.62 + 0.38 * np.cos(2 * np.pi * (t / BEAT - 0.18)) ** 2


put(pad(["D3", "A3", "E4", "F#4"], 1.6, 0.12, 0.6, 0.6, pulse), g0, 0.36, 0, 0.35, pad_bus)
put(pad(["B2", "F#3", "D4", "E4", "A4"], 1.7, 0.2, 0.6, 0.7, pulse), g0 + 2 * BEAT, 0.40, 0, 0.35, pad_bus)
put(pad(["G2", "D3", "A3", "B3", "F#4"], 1.7, 0.2, 0.6, 0.7, pulse), g0 + 4 * BEAT, 0.42, 0, 0.35, pad_bus)
for e, nm in zip(ev("sway"), ("B1", "G1", "G1")):
    do_kick(e["t"], 0.9, 0.9)
    put(pluck(note(nm), 1.3, 0.5), e["t"], 0.55, 0, 0.1)
    put(air(0.75, 700, 260, lambda p: p**0.3 * (1 - p) ** 2, 1.3), e["t"], 0.20, e["pan"], 0.4)
for i, (off, nm) in enumerate([(0.75, "F#5"), (1.5, "A5"), (2.25, "E5"), (2.75, "B5"), (3.5, "D6"), (4.25, "B5"), (4.75, "A5"), (5.5, "F#5")]):
    put(wood(note(nm), 0.35), ev("gather")[1]["t"] + off * BEAT, 0.24, 0.6 * (-1) ** i, 0.5)

# ---- 巻き取りと突き抜け ----
do_kick(wind["t"], 0.8, 0.9)
span = wind["end"] - wind["t"]
seq = ["D4", "A4", "E5", "F#4", "B4", "F#5", "A4", "D5", "A5", "B4", "E5", "B5", "D5", "F#5", "D6"]
for k, nm in enumerate(seq):
    p = k / len(seq)
    put(wood(note(nm), 0.4 + 0.3 * p), wind["t"] + span * p**0.8, 0.22 + 0.12 * p, 0.75 * np.sin(k * 1.3), 0.45)
put(pad(["A2", "E3", "B3", "D4", "E4"], 2.6, 0.5, 0.18, 0.75), wind["t"], 0.40, 0, 0.35, pad_bus)
e = one("dive")
D = e["end"] - e["t"]
do_kick(e["t"], 1.0, 1.2)
put(air(D, 160, 6500, lambda p: p**2.4 * np.clip((1 - p) / 0.012, 0, 1), 0.9, 1.5), e["t"], 0.75, 0, 0.12)
t = tt(D)
f = note("A1") * 2 ** (2 * (t / D) ** 2.2)
rise = sum(np.sin(n * 2 * np.pi * np.cumsum(f) / SR) / n**1.5 for n in range(1, 7)) * (t / D) ** 1.8
put(edge(np.tanh(rise) * 0.8, 0.01, 0.012), e["t"], 0.30, 0, 0.1)
for x in ev("pass"):
    put(air(0.22, 1600, 240, lambda p: p**0.25 * (1 - p) ** 2.2, 1.2), x["t"], 0.55, x["pan"], 0.2)
    put(block(300 + 55 * (8 - x["n"])), x["t"], 0.34, x["pan"], 0.2)

# ---- 5. 間 ----
e = one("void")
t = tt(1.5)
sub = np.sin(2 * np.pi * np.cumsum(38 + 24 * np.exp(-t / 0.12)) / SR) * np.exp(-t / 0.34)
put(edge(sub, 0.002, 0.3), e["t"], 0.75, 0, 0.35)
e = one("crescent")
put(metal(note("E6"), 4.0, 0.25), e["t"] - 0.3, 0.085, e["pan"], 1.3)
e = one("wax")
W = e["end"] - e["t"]
put(air(W, 400, 3800, lambda p: p**2.8 * np.clip((1 - p) / 0.02, 0, 1), 1.0), e["t"], 0.30, 0, 0.3)
put(metal(note("A5"), 2.0, 0.4)[: int(W * SR)][::-1] * np.linspace(0, 1, int(W * SR)) ** 1.5, e["t"], 0.16, e["pan"], 0.5)

# ---- 6. 山場と戻り ----
stack = [("D5", "D2"), ("A5", "A1"), ("E5", "B1"), ("F#5", "G1"), ("B5", "D2")]
for e, (hi, lo) in zip(ev("hit"), stack):
    n = e["n"]
    last = n == 4
    do_kick(e["t"], 1.25 if last else 0.95 + 0.04 * n, 1.6 if last else 0.9, 0.1)
    put(metal(note(hi), 3.5, 0.55), e["t"], 0.17, -0.5 + 0.25 * n, 0.55)
    put(wood(note(hi) / 2, 0.85), e["t"], 0.42, 0.4 - 0.2 * n, 0.35)
    put(pluck(note(lo), 1.6, 0.7), e["t"], 0.62, 0, 0.12)
    if n:
        put(air(0.34, 300, 2600, lambda p: p**3 * np.clip((1 - p) / 0.02, 0, 1), 1.0), e["t"] - 0.34, 0.34, (-1) ** n * 0.5, 0.2)
h0, h4 = ev("hit")[0]["t"], ev("hit")[4]["t"]
put(pad(["D3", "A3", "E4"], 1.5, 0.05, 0.4, 0.6), h0, 0.34, 0, 0.3, pad_bus)
put(pad(["D3", "A3", "D4", "E4", "F#4", "B4"], 1.5, 0.04, 0.6, 0.9), h4, 0.46, 0, 0.35, pad_bus)
turns = {0: [], 1: []}
for x in ev("turn"):
    turns[x["n"]].append(x)
for n, chord, lo in ((0, ["G2", "D3", "B3", "F#4", "A4"], "G1"), (1, ["D3", "A3", "D4", "F#4", "A4", "E5"], "D2")):
    first = min(x["t"] for x in turns[n])
    do_kick(first, 1.05, 1.1)
    put(pluck(note(lo), 1.8, 0.6), first, 0.6, 0, 0.12)
    put(pad(chord, 1.0 if n == 0 else 1.75, 0.05, 0.45 if n == 0 else 0.7, 0.85), first, 0.44, 0, 0.35, pad_bus)
    for x in turns[n]:
        put(block(620 + 170 * x["k"]), x["t"], 0.42, x["pan"], 0.25)
        put(wood(note(["D4", "A4", "D5", "F#5", "A5"][x["k"]]), 0.6), x["t"], 0.28, x["pan"], 0.35)
e = one("inhale")
put(air(e["end"] - e["t"], 900, 2400, lambda p: np.sin(np.pi * p / 2) ** 2 * np.clip((1 - p) / 0.05, 0, 1)), e["t"], 0.16, 0, 0.3)
e = one("collapse")
D = e["end"] - e["t"]
put(air(D, 5200, 420, lambda p: np.minimum(1, p / 0.12) * (0.35 + 0.65 * p**1.5) * np.clip((1 - p) / 0.02, 0, 1), 1.0), e["t"], 0.55, 0, 0.18)
for k, nm in enumerate(["A5", "F#5", "E5", "D5", "B4", "A4", "F#4", "D4"]):
    put(wood(note(nm), 0.4), e["t"] + D * (k / 8) ** 0.75, 0.24, 0.5 * (-1) ** k, 0.35)
e = one("home")
do_kick(e["t"], 0.6, 0.6)
put(wood(note("D5"), 0.6, 1.4), e["t"], 0.55, e["pan"], 0.6)
put(metal(note("D6"), 3.5, 0.3), e["t"], 0.09, e["pan"], 1.0)
put(pad(["D3", "A3", "F#4"], 2.6, 0.25, 2.2, 0.3), e["t"], 0.22, 0, 0.5, pad_bus)

# ---- まとめ ----
# 和音はキックの瞬間だけ沈む
duck = np.ones(N)
t = tt(0.45)
for at, g in kicks:
    idx = (round(at * SR) + np.arange(len(t))) % N
    duck[idx] *= 1 - min(0.6, 0.5 * g) * np.exp(-t / 0.11) * np.minimum(1, t / 0.004)
mix = dry + pad_bus * duck[:, None]


def reverb_ir(sec=2.6):
    """木の床の中くらいの部屋。高い音ほど早く消える。初期反射は左右で違う時刻"""
    t = tt(sec)
    ir = np.zeros((len(t), 2))
    for c in range(2):
        n = rng.standard_normal(len(t))
        for lo, hi, rt, a in ((120, 500, 1.7, 0.9), (500, 2000, 1.5, 1.0), (2000, 5500, 0.9, 0.7), (5500, 12000, 0.45, 0.4)):
            ir[:, c] += a * band(n, lo, hi) * np.exp(-6.9 * t / rt)
        ir[:, c] *= np.clip((t - 0.012) / 0.03, 0, 1)
        for d, a in zip(((0.011, 0.019, 0.031), (0.013, 0.023, 0.029))[c], (9, 6, 5)):
            ir[int(d * SR), c] += a
    return ir / np.sqrt((ir**2).sum(0))


ir = np.zeros((N, 2))
r = reverb_ir()
ir[: len(r)] = r
wet = np.fft.irfft(np.fft.rfft(send, axis=0) * np.fft.rfft(ir, axis=0), N, axis=0)  # 輪の畳み込み
mix = mix + 0.85 * wet


def circular(fn, x, pad_n=SR):
    return fn(np.concatenate([x[-pad_n:], x, x[:pad_n]]))[pad_n:-pad_n]


hp = butter(2, 28, "high", fs=SR, output="sos")
mix = circular(lambda x: sosfiltfilt(hp, x, axis=0), mix)


TARGET, CEIL = -16.0, 10 ** (-1.6 / 20)
gain = 10 ** ((TARGET - loudness(mix)) / 20)
for _ in range(6):
    out = limit_loop(mix * gain, CEIL)
    gain *= 10 ** ((TARGET - loudness(out)) / 20)
out = limit_loop(mix * gain, CEIL)
write_wav24(sys.argv[1], out)
print(f"{N / SR:.3f} 秒 {loudness(out):.2f} LUFS / 山 {20 * np.log10(np.abs(out).max()):.2f} dBFS / 継ぎ目の段差 {np.abs(out[0] - out[-1]).max():.5f} / リミッター最大 {20 * np.log10(np.abs(mix * gain).max() / np.abs(out).max()):.1f} dB")
