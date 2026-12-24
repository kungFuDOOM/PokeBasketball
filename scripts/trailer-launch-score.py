"""Original soundtrack for the 17.1 s launch trailer cuts (`--cut gen`): everything synthesized, nothing sampled.

Grid: one 4/4 bar per cut at 93.5 BPM, downbeats at 1.7 + k * 2.56667 s; the end card lands at 14.53 s.
Usage: python3 scripts/trailer-launch-score.py out.wav   (needs numpy and scipy)
"""
import sys
import wave
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

SR = 44100
DUR = 17.1
N = int(SR * DUR)
BAR = 2.56667
BEAT = BAR / 4
T0 = 1.7
END = T0 + 5 * BAR
rng = np.random.default_rng(7)
L = np.zeros(N)
R = np.zeros(N)
bus = np.zeros((2, N))  # chords, pumped by the kick
duck = np.ones(N)
sec = lambda t: int(round(t * SR))  # noqa: E731
midi = lambda m: 440.0 * 2 ** ((m - 69) / 12)  # noqa: E731


def flt(x, kind, f, order=2):
    return sosfilt(butter(order, f, btype=kind, fs=SR, output='sos'), x)


def add(sig, t, gain=1.0, pan=0.0, to=None):
    i = sec(t)
    if i >= N:
        return
    sig = sig[: N - i]
    a = (pan + 1) * np.pi / 4
    L_, R_ = to if to is not None else (L, R)
    L_[i:i + len(sig)] += sig * gain * np.cos(a)
    R_[i:i + len(sig)] += sig * gain * np.sin(a)


def env(n, a=0.005, d=0.1, s=0.7, r=0.05):
    ai, di, ri = max(sec(a), 1), max(sec(d), 1), max(sec(r), 1)
    hold = max(n - ai - di - ri, 0)
    e = np.concatenate([np.linspace(0, 1, ai), np.linspace(1, s, di), np.full(hold, s), np.linspace(s, 0, ri)])
    out = np.zeros(n)
    out[: min(n, len(e))] = e[:n]
    return out


def saw(f, dur, det=(0,), harm=30):
    t = np.arange(sec(dur)) / SR
    out = np.zeros_like(t)
    for c in det:
        ff = f * 2 ** (c / 1200)
        ph = rng.uniform(0, 2 * np.pi)
        for k in range(1, harm + 1):
            if ff * k > 14000:
                break
            out += np.sin(2 * np.pi * ff * k * t + ph * k) / k
    return out / (len(det) * 1.7)


def square(f, dur, duty=0.5):
    t = np.arange(sec(dur)) / SR
    return flt(np.where((t * f) % 1 < duty, 1.0, -1.0), 'low', 7000)


noise = lambda d: rng.standard_normal(sec(d))  # noqa: E731


def kick(dur=0.5, f0=52, gain=1.0):
    t = np.arange(sec(dur)) / SR
    body = np.sin(2 * np.pi * np.cumsum(f0 + 140 * np.exp(-t * 38)) / SR) * np.exp(-t * 3.2)
    click = flt(noise(0.012), 'high', 2000) * np.linspace(1, 0, sec(0.012)) * 0.4
    body[: len(click)] += click
    return np.tanh(body * 1.8) * 0.95 * gain


def clap():
    n = noise(0.35)
    e = np.zeros(len(n))
    for off in (0, 0.011, 0.022):
        i = sec(off)
        e[i:] += np.exp(-np.arange(len(n) - i) / SR * (60 if off < 0.02 else 14))
    c = flt(n * e, 'band', [900, 5200]) * 0.8
    snap = flt(noise(0.08), 'band', [180, 400]) * np.exp(-np.arange(sec(0.08)) / SR * 40) * 0.6
    c[: len(snap)] += snap
    return c


def hat(open_=False):
    d = 0.28 if open_ else 0.05
    n = flt(noise(d), 'high', 7500, 4)
    return n * np.exp(-np.arange(len(n)) / SR * (9 if open_ else 70)) * 0.35


def crash(dur=2.4):
    n = flt(noise(dur), 'high', 4000)
    return n * np.exp(-np.arange(len(n)) / SR * 1.6) * 0.38


def impact(dur=2.2):
    t = np.arange(sec(dur)) / SR
    boom = np.sin(2 * np.pi * np.cumsum(34 + 80 * np.exp(-t * 9)) / SR) * np.exp(-t * 1.6)
    return np.tanh((boom + flt(noise(dur), 'low', 1800) * np.exp(-t * 6) * 0.5) * 1.6)


def roll(t0, t1, d0=8, d1=32, gain=0.5):
    t = t0
    while t < t1 - 0.005:
        p = (t - t0) / (t1 - t0)
        s = flt(noise(0.12), 'band', [250, 6000]) * np.exp(-np.arange(sec(0.12)) / SR * 35)
        add(s, t, gain * (0.25 + 0.75 * p), rng.uniform(-0.15, 0.15))
        t += BAR / (d0 * (d1 / d0) ** p)


def sub(m, dur, glide=None):
    t = np.arange(sec(dur)) / SR
    f = np.full(len(t), midi(m)) if glide is None else midi(m) + (midi(glide) - midi(m)) * np.exp(-t * 18)
    return np.tanh(np.sin(2 * np.pi * np.cumsum(f) / SR) * 2.2) * 0.8 * env(len(t), 0.004, 0.2, 0.75, 0.06)


def supersaw(notes, dur):
    return flt(sum(saw(midi(m), dur, (-14, -5, 6, 15)) for m in notes), 'low', 5200) * env(sec(dur), 0.01, 0.25, 0.55, 0.08)


def lead(m, dur):
    s = square(midi(m), dur, 0.25) * 0.5 + square(midi(m + 12), dur, 0.5) * 0.12
    t = np.arange(len(s)) / SR
    return s * (1 + 0.004 * np.sin(2 * np.pi * 5.5 * t) * np.clip((t - 0.12) * 4, 0, 1)) * env(len(s), 0.003, 0.08, 0.7, 0.04)


def horn(dur):
    t = np.arange(sec(dur)) / SR
    sig = sum(2 * ((np.cumsum(midi(m) * 2 ** (c / 1200) * (1 - 0.03 * np.exp(-t * 25))) / SR) % 1) - 1 for m in (70, 74, 77) for c in (-18, 0, 17))
    return np.tanh(flt(sig, 'band', [500, 3500]) * 0.6) * env(len(t), 0.01, 0.05, 0.9, 0.06) * 0.22


def crowd(dur, s=1.0):
    n = noise(dur) + 0.6 * flt(noise(dur), 'low', 600)
    t = np.arange(sec(dur)) / SR
    return flt(n, 'band', [300, 3200]) * (1 + 0.25 * np.sin(2 * np.pi * 0.9 * t + 1)) * 0.12 * s


def riser(dur):
    t = np.arange(sec(dur)) / SR
    p = t / dur
    tone = (2 * ((np.cumsum(180 * 12 ** p) / SR) % 1) - 1) * 0.15
    n = noise(dur)
    out = np.zeros(len(n))
    blk = 2048
    for i in range(0, len(n), blk):
        c = 400 * 30 ** (i / len(n))
        seg = flt(n[max(0, i - blk):i + blk], 'band', [c, min(c * 2.2, 18000)])
        out[i:i + blk] = seg[min(i, blk):min(i, blk) + len(out[i:i + blk])]
    return (out * 0.35 + tone) * p ** 2.2


def hit(t, big=1.0, horns=True):
    add(impact(), t, 0.55 * big)
    add(crash(), t, 0.9 * big, 0.2)
    if horns:
        add(horn(0.22), t + 0.02, 1.0, -0.1)
        add(horn(0.12), t + 0.32, 0.9, 0.1)
        add(horn(0.55), t + 0.5, 1.0)


# ---- intro (0-1.7): dark pad, riser, snare roll, then the drop
pad = sum(saw(midi(m), 1.62, (-9, 0, 9), harm=20) for m in (53, 56, 60))
pad = flt(pad, 'low', 1400) * env(len(pad), 0.6, 0.2, 0.8, 0.15) * 0.35
add(pad, 0, 1, -0.2)
add(pad, 0, 1, 0.2)
add(riser(1.62), 0, 0.9)
roll(0.45, 1.62, 8, 48, 0.45)
add(impact(1.4) * 0.5, 0, 0.6)
hit(T0)
add(crowd(1.5, 1.4) * np.exp(-np.arange(sec(1.5)) / SR * 1.5), T0, 1.0)
# ---- five bars of beat under the clips
PROG = [(41, [65, 68, 72]), (37, [65, 68, 73]), (39, [67, 70, 75]), (36, [64, 67, 72]), (41, [65, 68, 72])]
step = BAR / 16
for bi, (root, notes) in enumerate(PROG):
    tb = T0 + bi * BAR
    kp = 'K.....K...K..K..' if bi % 2 == 0 else 'K..K..K...K.K...'
    for s in range(16):
        t = tb + s * step
        if kp[s] == 'K':
            add(kick(), t, 0.5)
            i, n = sec(t), sec(0.22)
            if i < N:
                n = min(n, N - i)
                duck[i:i + n] = np.minimum(duck[i:i + n], 0.35 + 0.65 * np.linspace(0, 1, n) ** 0.6)
        if s in (4, 12):
            add(clap(), t, 1.0, 0.05)
            add(clap(), t + 0.012, 0.25, -0.3)
        if not (bi == 4 and s >= 8):
            add(hat(), t, 0.55 if s % 2 == 0 else 0.35, 0.35)
    for k in range(6):
        add(hat(), tb + 3 * BEAT + k * BEAT / 6, 0.3 + 0.05 * k, -0.35)
    add(hat(True), tb + 2 * BEAT + 2 * step, 0.4, 0.4)
    prev = PROG[bi - 1][0] if bi else root + 12
    add(sub(root, BEAT * 1.4, glide=prev), tb, 0.42)
    add(sub(root, BEAT * 0.9), tb + 6 * step, 0.35)
    add(sub(root + (12 if bi % 2 else 7), BEAT), tb + 10 * step, 0.3)
    add(sub(root, BEAT * 0.8), tb + 13 * step, 0.3)
    ch = supersaw(notes, BAR * 0.98)
    add(ch, tb, 0.5, -0.45, to=bus)
    add(ch, tb + 0.009, 0.5, 0.45, to=bus)
HOOK = [(0, 0, 77, .75), (0, .75, 75, .25), (0, 1, 72, .5), (0, 1.5, 75, .5), (0, 2, 77, 1), (0, 3.25, 80, .75),
        (1, 0, 80, .75), (1, .75, 77, .25), (1, 1, 73, .5), (1, 1.5, 77, .5), (1, 2, 80, 1.5), (1, 3.5, 82, .5),
        (2, 0, 82, .75), (2, .75, 80, .25), (2, 1, 79, .5), (2, 1.5, 75, .5), (2, 2, 79, .75), (2, 2.75, 82, .25), (2, 3, 84, 1),
        (3, 0, 84, .75), (3, .75, 83, .25), (3, 1, 79, .5), (3, 1.5, 76, .5), (3, 2, 79, .5), (3, 2.5, 83, .5), (3, 3, 84, .5), (3, 3.5, 86, .5),
        (4, 0, 89, 1), (4, 1, 87, .5), (4, 1.5, 84, .5), (4, 2, 89, .5), (4, 2.5, 91, .5)]
for b, off, m, beats in HOOK:
    t = T0 + b * BAR + off * BEAT
    add(lead(m, beats * BEAT * 0.92), t, 0.42, -0.1)
    add(lead(m, beats * BEAT * 0.92), t + BEAT * 0.75, 0.12, 0.6)
# ---- hits on the cuts
for t in (T0 + BAR, T0 + 3 * BAR):
    add(crash(1.6), t, 0.55, -0.3)
add(impact(1.6), T0 + 2 * BAR, 0.45)
add(crash(), T0 + 2 * BAR, 0.8, -0.2)
add(crowd(1.6, 1.6) * np.exp(-np.arange(sec(1.6)) / SR * 1.2), T0 + 2 * BAR + 0.05, 1.0)
for t in (8.5, 13.633):
    for k in range(4):
        add(kick(0.18, f0=60), t - BEAT / 2 + k * BEAT / 8, 0.35 + 0.1 * k)
    add(crash(1.2), t, 0.5, 0.3)
add(horn(0.15), 13.633, 0.9, -0.1)
add(horn(0.5), 13.853, 0.9, 0.1)
roll(END - BAR / 2, END - 0.02, 8, 48, 0.5)
add(riser(BAR / 2) * 0.8, END - BAR / 2, 1.0)
# ---- end card
hit(END, big=1.1, horns=False)
add(kick(1.2, f0=44), END, 0.6)
add(horn(0.6), END + 0.03, 1.1)
fin = sum(saw(midi(m), 2.5, (-14, -5, 6, 15)) for m in (53, 60, 65, 68, 72, 77))
fin = flt(fin, 'low', 4200) * env(len(fin), 0.005, 0.4, 0.45, 1.6) * 0.45
add(fin, END, 1, -0.3)
add(fin, END + 0.011, 1, 0.3)
add(sub(41, 2.0) * np.exp(-np.arange(sec(2.0)) / SR * 1.3), END, 0.45)
add(lead(89, BEAT * 1.5), END, 0.35)
add(crowd(2.5, 1.8) * np.exp(-np.arange(sec(2.5)) / SR * 1.1), END, 1.0)
# ---- mix: pumped chords, a shared reverb, low cut, fade, soft saturation
bus *= duck
L += bus[0]
R += bus[1]
ir = sec(1.6)
dec = np.exp(-np.arange(ir) / SR * 3.4)
irL = flt(rng.standard_normal(ir), 'high', 300) * dec
irR = flt(rng.standard_normal(ir), 'high', 300) * dec
irL /= np.sqrt((irL ** 2).sum())
irR /= np.sqrt((irR ** 2).sum())
send = flt((L + R) / 2, 'high', 250)
L = flt(L + fftconvolve(send, irL)[:N] * 0.22, 'high', 35, 4)
R = flt(R + fftconvolve(send, irR)[:N] * 0.22, 'high', 35, 4)
fade = np.ones(N)
fade[-sec(0.8):] = np.linspace(1, 0, sec(0.8)) ** 1.5
L *= fade
R *= fade
pk = max(np.abs(L).max(), np.abs(R).max())
L = np.tanh(L / pk * 1.4) / np.tanh(1.4)
R = np.tanh(R / pk * 1.4) / np.tanh(1.4)
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.stack([L, R], 1) * 0.9 * 32767).astype(np.int16).tobytes())
print('wrote', sys.argv[1])
