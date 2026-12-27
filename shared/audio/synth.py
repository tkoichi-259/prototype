"""コードだけで音を作るための共通部品。音声の素材は使わない。

配列は (標本数, 2) のステレオで、48 kHz を前提にする。乱数は必ず種を固定する。
作品側では次のように読み込む:

    sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "shared/audio"))
    from synth import SR, note, loudness
"""
import wave

import numpy as np
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, lfilter, resample_poly, sosfilt

SR = 48000


def note(name):
    """音名（"A4"・"F#3"）を周波数にする。A4 = 440 Hz"""
    k = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[name[0]]
    if "#" in name:
        k += 1
    return 440 * 2 ** ((k + 12 * (int(name[-1]) + 1) - 69) / 12)


def seconds(length):
    """length 秒ぶんの時刻の列"""
    return np.arange(int(length * SR)) / SR


def pan(x, position):
    """モノラルを左右に振る。position は -1（左）〜 1（右）"""
    a = (np.asarray(position) + 1) * np.pi / 4
    return np.stack([x * np.cos(a), x * np.sin(a)], 1)


def band_noise(rng, length, low, high):
    """帯域を絞った左右別の雑音。大きさは揃える"""
    x = rng.standard_normal((int(length * SR), 2))
    x = sosfilt(butter(2, [low, high], "band", fs=SR, output="sos"), x, axis=0)
    return x / np.sqrt(np.mean(x**2))


def loudness(x):
    """BS.1770 の統合ラウドネス（K 特性 + 2 段ゲート）"""
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=0)
    y = lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=0)
    hop = int(0.1 * SR)
    p = np.array([(y[i : i + 4 * hop] ** 2).mean(0).sum() for i in range(0, len(y) - 4 * hop, hop)])
    level = -0.691 + 10 * np.log10(p + 1e-12)
    keep = level > -70
    gate = -0.691 + 10 * np.log10(p[keep].mean()) - 10
    return -0.691 + 10 * np.log10(p[keep & (level > gate)].mean())


def limit_loop(x, ceiling):
    """4 倍に上げて測った山を、先読み 3ms で滑らかに下げる。末尾と先頭がつながるループ音源用"""
    up = np.abs(resample_poly(np.concatenate([x[-SR:], x, x[:SR]]), 4, 1, axis=0)[4 * SR : -4 * SR])
    peak = up.max(1).reshape(-1, 4).max(1)
    need = np.minimum(1, ceiling / np.maximum(peak, 1e-9))
    w = int(0.006 * SR) | 1
    hold = -maximum_filter1d(-need, w, mode="wrap")
    return x * uniform_filter1d(hold, w, mode="wrap")[:, None]


def master(x, target_lufs=-16.0, ceiling_db=-1.6):
    """音量を目標に揃え、山を抑える"""
    ceiling = 10 ** (ceiling_db / 20)
    for _ in range(6):
        x = limit_loop(x * 10 ** ((target_lufs - loudness(x)) / 20), ceiling)
    return x


def write_wav24(path, x):
    """24 bit の WAV を書く"""
    pcm = np.round(np.clip(x, -1, 1) * 8388607).astype("<i4")
    raw = pcm.reshape(-1, 1).view("u1").reshape(-1, 4)[:, :3].tobytes()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(3)
        w.setframerate(SR)
        w.writeframes(raw)
