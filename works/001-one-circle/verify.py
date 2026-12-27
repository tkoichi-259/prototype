"""完成した mp4 を復号して、受け入れ条件を数値で確かめる。
使い方: python verify.py <mp4> src/timeline.json
"""
import json
import subprocess
import sys

import numpy as np
from scipy.signal import butter, sosfilt

mp4, T = sys.argv[1], json.load(open(sys.argv[2]))
SR, W, H = 48000, 320, 180


def ff(*args):
    return subprocess.run(["ffmpeg", "-v", "error", "-i", mp4, *args, "-"], capture_output=True, check=True).stdout


v = np.frombuffer(ff("-vf", f"scale={W}:{H}:flags=area", "-f", "rawvideo", "-pix_fmt", "rgb24"), "u1").reshape(-1, H, W, 3).astype(np.int16)
a = np.frombuffer(ff("-f", "f32le", "-ac", "2", "-ar", str(SR)), "<f4").reshape(-1, 2)
print(f"コマ数 {len(v)}  音 {len(a) / SR:.4f} 秒")

d = np.concatenate([[0], np.abs(np.diff(v, axis=0)).mean((1, 2, 3))])  # d[k] = コマ k-1 → k の変化
seam = np.abs(v[0] - v[-1])
print(f"最初と最後のコマの差: 平均 {seam.mean():.4f} / 最大 {seam.max()}（0〜255）")
step = np.abs(np.diff(a, axis=0)).max(1)
near = np.concatenate([step[:480], step[-480:]]).max()
print(f"音の継ぎ目の段差 {np.abs(a[0] - a[-1]).max():.5f}（前後 10ms の隣り合う標本の差の最大 {near:.5f}）")

# 前後のコマは似ているのに 1 コマだけ違う（ちらつき・欠け）
flick = [i for i in range(1, len(v) - 1) if min(d[i], d[i + 1]) > 2 and np.abs(v[i + 1] - v[i - 1]).mean() < 0.35 * min(d[i], d[i + 1])]
print("1 コマだけの乱れ:", flick or "なし")
dark = [i for i in range(len(v)) if v[i].max() < 60]
print("一面が暗いコマ:", dark or "なし")

# ---- 音の頭: どの出来事にも低い打音を置いてある。その雛形（sound.py の kick の胴鳴り）と前後 50ms で照合する ----
# 勢いの増え方で探すと、直前の打音の余韻や空気の音を頭と取り違える
band_ = butter(2, [55, 400], "band", fs=SR, output="sos")
low = sosfilt(band_, a.mean(1))
tk = np.arange(int(0.045 * SR)) / SR
kick = np.tanh(1.7 * np.sin(2 * np.pi * np.cumsum(46 + 95 * np.exp(-tk / 0.022) + 26 * np.exp(-tk / 0.09)) / SR) * np.exp(-tk / 0.2))
kick = sosfilt(band_, kick)


def audio_head(t):
    c, r = round(t * SR), round(0.05 * SR)
    return (c - r + int(np.argmax(np.correlate(low[c - r : c + r + len(kick)], kick, "valid")))) / SR


# ---- 映像の頭: 出来事の種類ごとに、形の変化そのものを測る ----
def start(f):
    """止まっていたものが動き出す: 変化量が直前を超えた最初のコマ"""
    base = max(d[f - 3 : f - 1].max(), 0.02)
    return next((k for k in range(f - 1, f + 4) if d[k] > 1.5 * base), None)


def reverse(f):
    """縮みが伸びに折り返す: 変化量が底を打った次のコマ"""
    return min(range(f - 5, f + 5), key=lambda k: d[k]) + 1


def kink(f):
    """動き続けているものが打たれる: 変化の仕方（2 階差）が跳ねた最初のコマ"""
    acc = {k: np.abs(v[k] - 2 * v[k - 1] + v[k - 2]).mean() for k in range(f - 3, f + 4)}
    base = max(acc[f - 3], acc[f - 2])
    return next((k for k in range(f - 1, f + 4) if acc[k] > 1.3 * base), None)


def land(f):
    """飛んできたものが着く: 次のコマで変化量が最も大きく落ちるコマ"""
    return max(range(f - 3, f + 4), key=lambda k: d[k] - d[k + 1])


def squash(f):
    """落ちてきた円がつぶれる: 縦長から横長へ変わった最初のコマ"""
    for k in range(f - 4, f + 5):
        ys, xs = np.where(v[k][..., 0] - v[k][..., 2] > 60)
        if len(ys) and np.ptp(xs) > np.ptp(ys):
            return k
    return None


def shrink(f):
    """全体が小さな円に戻る: 白でも朱でもない色（青・桃・墨の名残）が消えた最初のコマ"""
    ground, dot = v[-1][0, 0].astype(float), v[-1][50, 230].astype(float)
    axis = dot - ground

    def rest(k):
        q = v[k] - ground
        s = np.clip((q @ axis) / (axis @ axis), 0, 1)
        return (np.abs(q - s[..., None] * axis).max(-1) > 24).sum()

    # 円の縁は色差の間引きで必ず少し残るので、静止時の画素数を基準にする
    return next((k for k in range(f - 4, f + 5) if rest(k) <= rest(len(v) - 1) + 6), None)


checks = [("着地", T["impact"], squash), ("分割1", T["split1"], kink), ("分割2", T["split2"], start), ("扇", T["fan"], start)]
checks += [("回転1", T["wave1"], start), ("引き伸ばし", T["stretch"], reverse)]
checks += [(f"縞{i + 1}", t, start if i == 0 else kink) for i, t in enumerate(T["gather"])]
checks += [("集合1", T["hits"][0], start)] + [(f"集合{i + 2}", t, land) for i, t in enumerate(T["hits"][1:])]
checks += [("回し1", T["turn1"], start), ("回し2", T["turn2"], start), ("戻り", T["home"], shrink)]
print("出来事        時刻   映像の頭   音の頭   音-映像 (ms)")
gaps = []
for name, t, how in checks:
    f, ta = how(round(t * T["fps"])), audio_head(t)
    if f is None:
        print(f"{name}\t{t:7.3f}   検出できず {(ta - t) * 1000:8.1f}")
        gaps.append(float("inf"))
        continue
    tv = f / T["fps"]
    gaps.append(abs(ta - tv) * 1000)
    print(f"{name}\t{t:7.3f} {(tv - t) * 1000:9.1f} {(ta - t) * 1000:8.1f} {(ta - tv) * 1000:8.1f}")
print(f"最大のずれ {max(gaps):.1f} ms（1 コマ = {1000 / T['fps']:.1f} ms）")
