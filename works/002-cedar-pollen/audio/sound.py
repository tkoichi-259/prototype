"""音の合成。使い方: python sound.py <出力 wav>

素材は使わず、帯域ごとに分けた雑音と正弦波だけで組む。乱数は固定シードなので毎回同じ音になる。
"""
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, resample_poly, sosfilt, sosfiltfilt

SR = 48000
LENGTH = 40.0
N = int(SR * LENGTH)
T = np.arange(N) / SR
RNG = np.random.default_rng(303)
TARGET_LUFS = -16.0
CEILING_DB = -2.0  # AAC にすると山が少し伸びるため、-1 dBTP より余裕を取る


def curve(*points):
    """(秒, 値) を滑らかにつなぐ音量の曲線。"""
    x, y = np.array(points, float).T
    i = np.clip(np.searchsorted(x, T, side="right") - 1, 0, len(x) - 2)
    p = np.clip((T - x[i]) / (x[i + 1] - x[i]), 0, 1)
    return y[i] + (y[i + 1] - y[i]) * p * p * (3 - 2 * p)


def slow(rate, low, high):
    """ゆっくり揺れる 0〜1 の乱れを low〜high に写す。"""
    knots = RNG.random(int(LENGTH * rate) + 4)
    x = T * rate
    i = x.astype(int)
    f = x - i
    f = f * f * (3 - 2 * f)
    return low + (high - low) * (knots[i] * (1 - f) + knots[i + 1] * f)


def noise(low, high, width=1.0):
    """帯域を絞った左右の雑音。width 1 で左右が無関係、0 で中央。音の大きさは揃える。"""
    mid, left, right = RNG.standard_normal((3, N))
    x = np.stack([mid * (1 - width) + left * width, mid * (1 - width) + right * width])
    x = sosfilt(butter(2, [low, high], "bandpass", fs=SR, output="sos"), x)
    return x / np.sqrt(np.mean(x**2))


def pan(x, position):
    a = (np.asarray(position) + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)]) * np.sqrt(2)


def grains(rate, low, high, decay, spread=1.0):
    """短い減衰音を多数ばらまく。rate は 1 秒あたりの個数の曲線。"""
    out = np.zeros((2, N + SR))
    chance = np.cumsum(rate) / SR
    count = int(chance[-1])
    starts = np.searchsorted(chance, np.sort(RNG.random(count)) * chance[-1])
    for start in starts:
        d = decay * RNG.uniform(0.5, 1.6)
        t = np.arange(int(SR * min(d * 6, 0.9))) / SR
        f = low * (high / low) ** RNG.random()
        tone = np.sin(2 * np.pi * f * t) * np.exp(-t / d) * np.minimum(t / 0.0015, 1)
        out[:, start : start + len(t)] += pan(tone, RNG.uniform(-spread, spread)) * RNG.uniform(0.15, 1) ** 2
    return out[:, :N]


def pad(notes, detune=0.0025):
    """重ねた正弦波の和音。倍音ごとにゆっくり明滅させ、電子音の平板さを避ける。"""
    out = np.zeros((2, N))
    for k, f in enumerate(notes):
        for harmonic, gain in ((1, 1.0), (2, 0.32), (3, 0.12), (4, 0.05)):
            for side in (-1, 1):
                freq = f * harmonic * (1 + side * detune * RNG.uniform(0.5, 1))
                voice = np.sin(2 * np.pi * freq * T + RNG.uniform(0, 6.28)) * slow(0.35, 0.35, 1)
                out += pan(voice, side * (0.25 + 0.12 * k)) * gain / (1 + 0.25 * k)
    return out / np.sqrt(np.mean(out**2))


def reverb(x, seconds, bright):
    n = int(SR * seconds)
    t = np.arange(n) / SR
    ir = RNG.standard_normal((2, n)) * np.exp(-6.9 * t / seconds) * np.minimum(t / 0.03, 1)
    ir = sosfilt(butter(1, [120, bright], "bandpass", fs=SR, output="sos"), ir)
    ir /= np.sqrt(np.sum(ir**2, axis=1, keepdims=True))
    return fftconvolve(x, ir, axes=1)[:, :N]


def loudness(x):
    """ITU-R BS.1770 の統合ラウドネス。"""
    # 48 kHz 用の K 特性の係数（規格の表）
    y = sosfilt([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, 0.73248077421585],
                 [1, -2, 1, 1, -1.99004745483398, 0.99007225036621]], x)
    power = np.concatenate([[0], np.cumsum(np.sum(y**2, axis=0))])
    starts = np.arange(0, N - int(0.4 * SR) + 1, int(0.1 * SR))
    blocks = (power[starts + int(0.4 * SR)] - power[starts]) / (0.4 * SR)
    level = -0.691 + 10 * np.log10(blocks + 1e-12)
    blocks, level = blocks[level > -70], level[level > -70]
    gate = -0.691 + 10 * np.log10(blocks.mean()) - 10
    return -0.691 + 10 * np.log10(blocks[level > gate].mean())


def true_peak(x):
    return np.max(np.abs(resample_poly(x, 4, 1, axis=1)))


def limit(x, ceiling):
    """先読みで山だけを抑える。歪ませずに音量を揃える。"""
    peak = np.max(np.abs(resample_poly(x, 4, 1, axis=1)).reshape(2, N, 4), axis=(0, 2))
    need = np.minimum(1, ceiling / np.maximum(peak, 1e-9))
    hop = 48
    coarse = need[: N // hop * hop].reshape(-1, hop).min(axis=1)
    held = np.min(np.stack([np.roll(coarse, k) for k in range(-6, 7)]), axis=0)
    smooth = np.convolve(np.pad(held, 6, mode="edge"), np.hanning(15)[1:-1] / np.hanning(15).sum(), "valid")
    return x * np.interp(np.arange(N), (np.arange(len(smooth)) + 0.5) * hop, smooth)


def main(path):
    # 映像の風と同じ形。7 秒の突風で立ち上がり、ミクロの 10 秒は外の音が遠のく
    gust = curve((0, 0.05), (5.6, 0.08), (7.0, 0.35), (8.3, 1.0), (9.8, 0.66), (11.4, 0.95), (13.5, 0.62), (15.4, 0.55), (16.6, 0.06), (40, 0))
    outside = curve((0, 1), (15.0, 1), (16.6, 0.10), (25.0, 0.10), (26.8, 1), (40, 1))
    micro = curve((0, 0), (14.6, 0), (16.8, 1), (24.6, 1), (26.6, 0), (40, 0))
    vista = curve((0, 0), (25.0, 0), (27.6, 1), (33.5, 0.9), (36.5, 0.38), (40, 0.12))

    dry = np.zeros((2, N))
    wet = np.zeros((2, N))

    # 早朝の空気
    dry += noise(90, 700, 0.8) * outside * slow(0.5, 0.5, 1) * 0.022
    dry += noise(2500, 9000) * outside * slow(0.8, 0.3, 1) * curve((0, 1), (7, 1), (16, 0.6), (40, 0.5)) * 0.006

    # 突風。低いうなり・胴・風切りの 3 層。高い層ほど強風のときだけ出す
    dry += noise(35, 130, 0.35) * gust**1.2 * slow(1.6, 0.55, 1) * 0.095
    dry += noise(140, 520, 0.7) * gust**1.4 * slow(2.2, 0.45, 1) * 0.115
    dry += noise(600, 2200, 0.9) * gust**2.0 * slow(3.0, 0.3, 1) * 0.048
    for center, sway in ((330, 0.9), (470, 1.3), (690, 1.7)):
        whistle = noise(center * 0.93, center * 1.07, 0.3) * gust**2.5 * slow(sway, 0.0, 1) ** 2 * 0.045
        dry += whistle
        wet += whistle * 0.6

    # 針葉のざわめき。細かく波打つ高い雑音と、枝先の触れ合う粒
    rustle = gust**1.1 * slow(7, 0.35, 1) * slow(1.7, 0.5, 1)
    dry += noise(3000, 8500) * rustle * 0.085
    dry += noise(1400, 3600) * rustle * 0.058
    ticks = grains(6 + 260 * gust, 2200, 7500, 0.004)
    dry += ticks * curve((0, 0.35), (6, 0.4), (8, 1), (15, 0.9), (16.4, 0), (40, 0)) * 0.05

    # 花粉がこぼれる・広がるきらめき
    dust = grains(curve((0, 0), (3, 0), (5, 5), (8, 60), (14, 55), (16.5, 0), (40, 0)), 4200, 10500, 0.03)
    dry += dust * 0.013
    wet += dust * 0.05

    # 潜り込む瞬間の沈み込みと、抜ける瞬間のせり上がり
    fall = np.exp(np.log(120) + (np.log(38) - np.log(120)) * np.clip((T - 15.1) / 1.6, 0, 1))
    drop = np.sin(2 * np.pi * np.cumsum(fall) / SR) * curve((0, 0), (15.0, 0), (15.9, 1), (17.0, 0.5), (19.0, 0), (40, 0))
    dry += pan(drop, 0) * 0.20
    wet += noise(200, 1500) * curve((0, 0), (24.0, 0), (26.0, 1), (27.4, 0), (40, 0)) ** 2 * 0.09

    # ミクロの空間。水中のような低いうねりと、ときどき光る鈴
    dry += pad([55.0, 82.41, 110.0], 0.004) * micro * 0.060
    dry += noise(45, 160, 0.6) * micro * slow(0.6, 0.35, 1) * 0.045
    halo = pad([220.0, 329.63, 493.88]) * micro * 0.028
    dry += halo
    wet += halo * 2
    bells = np.zeros((2, N + 6 * SR))
    for start in np.sort(RNG.uniform(16.6, 25.4, 26)):
        f = RNG.choice([880.0, 987.77, 1318.51, 1479.98, 1975.53, 2637.02])
        t = np.arange(int(4.5 * SR)) / SR
        tone = sum(g * np.sin(2 * np.pi * f * m * t) * np.exp(-t / d) for m, g, d in ((1, 1, 0.9), (2.01, 0.3, 0.5), (3.02, 0.12, 0.25)))
        i = int(start * SR)
        bells[:, i : i + len(t)] += pan(tone * np.minimum(t / 0.02, 1), RNG.uniform(-0.8, 0.8)) * RNG.uniform(0.3, 1)
    dry += bells[:, :N] * 0.007
    wet += bells[:, :N] * 0.030
    glitter = grains(28 * micro, 5000, 11000, 0.05)
    wet += glitter * 0.04

    # 山を渡る風と和音（ニ長調の開いた響き）。最後は根音へ静かに落ち着く
    swell = vista * slow(0.4, 0.6, 1)
    dry += noise(60, 260, 0.6) * swell * 0.085
    dry += noise(260, 1100, 0.9) * swell * slow(0.7, 0.35, 1) * 0.048
    dry += noise(1800, 6000) * swell * slow(0.9, 0.2, 1) * 0.018
    first = pad([73.42, 146.83, 220.0, 329.63, 369.99]) * curve((0, 0), (25.2, 0), (28.4, 1), (30.6, 1), (32.4, 0), (40, 0))
    second = pad([98.0, 146.83, 246.94, 293.66, 440.0]) * curve((0, 0), (30.2, 0), (32.2, 1), (34.4, 0.9), (36.2, 0), (40, 0))
    last = pad([73.42, 146.83, 220.0, 369.99, 587.33]) * curve((0, 0), (34.0, 0), (36.0, 0.72), (37.8, 0.5), (40, 0))
    chords = (first + second + last) * 0.050
    dry += chords
    wet += chords * 1.1
    wet += grains(curve((0, 0), (34.5, 0), (36.5, 16), (39, 8), (40, 0)), 3500, 9500, 0.06) * 0.03

    mix = dry + reverb(wet, 3.6, 7000) * 0.55
    mix = sosfiltfilt(butter(2, 28, "highpass", fs=SR, output="sos"), mix, axis=1)
    mix *= curve((0, 0), (0.6, 1), (37.6, 1), (39.95, 0), (40, 0))

    ceiling = 10 ** (CEILING_DB / 20)
    for _ in range(4):  # 山を抑えると音量も少し下がるため、数回で目標へ寄せる
        mix = limit(mix * 10 ** ((TARGET_LUFS - loudness(mix)) / 20), ceiling)
    dither = (RNG.random((2, N)) - RNG.random((2, N))) / 32768
    wavfile.write(path, SR, np.round(np.clip(mix + dither, -1, 1) * 32767).astype(np.int16).T)

    print(f"{loudness(mix):.2f} LUFS / {20 * np.log10(true_peak(mix)):.2f} dBTP")
    for a, b in ((0, 5), (7, 15), (17, 25), (27, 34), (36, 39)):
        part = mix[:, a * SR : b * SR]
        spectrum = np.sum(np.abs(np.fft.rfft(part, axis=1)) ** 2, axis=0)
        freq = np.fft.rfftfreq(part.shape[1], 1 / SR)
        share = [spectrum[(freq >= l) & (freq < h)].sum() / spectrum.sum() * 100 for l, h in ((0, 150), (150, 1000), (1000, 4000), (4000, 24000))]
        print(f"{a:2d}-{b:2d}s  {10 * np.log10(np.mean(part**2)):6.1f} dB  <150 {share[0]:.0f}%  -1k {share[1]:.0f}%  -4k {share[2]:.1f}%  4k- {share[3]:.1f}%")


main(sys.argv[1])
