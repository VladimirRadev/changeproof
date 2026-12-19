#!/usr/bin/env python3
"""v5 narration (19 Dec 2026, from narrate_v4.py): new Teamwork Graph (C8) scene from his clip 06 plus two clone
sentences; controls chunk 1 re-said by the clone ("seven controls decide the verdict"); rovo chunk 3 cut again from
the raw m4a so "first" is no longer clipped.
v4 narration: his REAL recorded clips cut into one WAV per caption chunk of timeline-v5.json, plus
his local voice clone (tools/video/say.sh: Chatterbox turbo, reference = his clip 02, 140 wpm, as clip 12 was made)
only for sentences he never recorded. Writes audio/v5-<scene>-<k>.wav (48 kHz mono, each at -20 LUFS) and
audio/manifest-v5.json for `V=-v5 lib/build.py`, and prints the real-voice share.

  ~/.venvs/voice/bin/python -I lib/narrate_v5.py            build
  ~/.venvs/voice/bin/python -I lib/narrate_v5.py words 01   Whisper word times of clip 01 (to choose cut points)
"""
import json
import os
import subprocess
import sys

import numpy as np
import pyloudnorm
import soundfile as sf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'audio')
CLIPS = os.path.join(ROOT, 'voice-vladimir', 'clips')
SAY = os.path.abspath(os.path.join(ROOT, '..', '..', 'tools', 'video', 'say.sh'))
SR = 48000

# (scene, chunk number from 1) -> (clip, from s, to s): cut in the pauses between his words (Whisper word times).
REAL = {
    ('hook', 1): ('01', 0.00, 7.05),
    ('problem', 1): ('01', 7.05, 13.32),
    ('problem', 2): ('01', 13.32, 18.56),
    ('problem', 3): ('01', 18.56, 23.04),
    ('title', 1): ('02', 0.00, 6.08),
    ('create', 1): ('03', 0.00, 7.82),
    ('create', 2): ('03', 7.82, 13.18),
    ('create', 3): ('03', 13.18, 16.49),
    ('release', 1): ('07', 0.00, 3.42),  # no pause before "In release 2.4": cut in the energy dip at 3.42 s
    ('issue', 1): ('04', 0.00, 6.07),
    ('issue', 2): ('04', 6.07, 9.12),
    ('issue', 3): ('04', 9.12, 14.30),
    ('controls', 2): ('05', 4.50, 10.90),
    ('controls', 3): ('05', 10.90, 15.33),
    ('controls', 4): ('05', 15.33, 23.40),
    ('seal', 1): ('08', 6.36, 9.88),
    ('export', 1): ('10', 0.00, None),
    ('rovo', 1): ('11', 0.00, 2.05),
    ('rovo', 2): ('11', 2.05, 8.20),
    ('twg', 1): ('06', 0.00, 4.94),
    ('twg', 2): ('06', 4.94, 11.06),
    ('mcp', 1): ('11', 8.35, 15.28),
    ('end', 1): ('13', 0.00, 3.86),
    ('end', 2): ('13', 3.86, 6.70),
}
# (scene, chunk) -> (from s, to s) in the raw recording: clip 11 ends at 210.29 s and clips 'first' (210.05-210.25).
# title 2, release 3 and seal 2 end where clips 02, 07 and 08 end, inside the last consonant ("fields", "audit",
# "time"): cut from the raw m4a up to the end of the decay instead (clip -> raw offsets 30.45, 137.83, 152.74 s).
RAW = {('rovo', 3): (206.08, 210.60), ('title', 2): (36.53, 44.72), ('release', 3): (147.01, 152.10),
       ('seal', 2): (162.62, 169.10)}
RAW_FILE = os.path.join(ROOT, 'voice-vladimir', 'vladimir-full-2026-12-17.m4a')
# (scene, chunk) -> clone WAV of v3 (9 Dec, same clone, ref clip 02), resampled to 48 kHz.
OLD_CLONE = {
    ('mcp', 2): 'clone-mcp-skill-1-d6538f06.wav',
    ('mcp', 3): 'clone-mcp-claude-1-65475bad.wav',
    ('mcp', 4): 'clone-mcp-claude-2-0800d2a5.wav',
}
# (scene, chunk) -> spoken text, read by the clone: sentences he has not recorded.
CLONE = {
    ('release', 2): 'In Sample two point four, three of twelve changes are audit-ready.',
    ('controls', 1): 'Seven controls decide the verdict on every change:',
    ('controls', 5): 'Plus one supplementary check.',
    ('twg', 3): 'Here, the author merged his own pull request without any other review, so C eight fails.',
    ('twg', 4): 'C eight is supplementary. Only C one to C seven decide the verdict.',
    ('differs', 1): 'Gate-style apps check prepared scenarios or rules against the fields as they are today.',
    ('differs', 2): 'ChangeProof rebuilds what actually happened from the Jira changelog, including changes made before it was installed.',
}


def words(clip):
    from transformers import pipeline
    asr = pipeline('automatic-speech-recognition', model='openai/whisper-base.en', device='cpu')
    wav, sr = sf.read(os.path.join(CLIPS, f'{clip}.wav'))
    import librosa
    out = asr({'raw': librosa.resample(wav, orig_sr=sr, target_sr=16000), 'sampling_rate': 16000}, return_timestamps='word')
    print(' '.join(f"{c['text'].strip()}[{c['timestamp'][0]:.2f}-{c['timestamp'][1]:.2f}]" for c in out['chunks']))


def level(wav, meter=pyloudnorm.Meter(SR)):
    lufs = meter.integrated_loudness(wav)
    return pyloudnorm.normalize.loudness(wav, lufs, -20.0) if np.isfinite(lufs) else wav


def load48(path, a=None, b=None, pre=''):
    cut = (['-ss', f'{a:.3f}'] if a else []) + (['-to', f'{b:.3f}'] if b else [])
    cmd = ['ffmpeg', '-v', 'error'] + cut + ['-i', path, '-ac', '1', '-ar', str(SR), '-af',
           pre + 'aresample,afade=t=in:d=0.015,areverse,afade=t=in:d=0.03,areverse', '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, capture_output=True, check=True).stdout, dtype=np.float32).astype(np.float64)


def onset(wav):
    """Seconds of leading silence: start of the first 30 ms with every 20 ms window above -40 dBFS."""
    hop, win = int(0.005 * SR), int(0.02 * SR)
    db = 20 * np.log10(np.array([np.sqrt(np.mean(wav[i:i + win] ** 2)) for i in range(0, len(wav) - win, hop)]) + 1e-9)
    loud = db > -40
    return next((i * 0.005 for i in range(len(db) - 6) if loud[i:i + 6].all()), 0.0)


def main():
    if sys.argv[1:2] == ['words']:
        return [words(c) for c in sys.argv[2:]]
    tl = json.load(open(os.path.join(ROOT, 'timeline-v5.json')))
    clone = {}
    if CLONE:
        keys = sorted(CLONE)
        script = os.path.join(AUDIO, 'v5-clone.txt')
        open(script, 'w').write('\n\n'.join(CLONE[k] for k in keys) + '\n')
        out = os.path.join(AUDIO, 'v5-clone.wav')
        subprocess.run([SAY, script, os.path.join(CLIPS, '02.wav'), out], check=True,
                       env={**os.environ, 'ENGINE': 'turbo', 'TARGET_WPM': '140'})
        meta = json.load(open(out[:-4] + '.json'))
        for k, para in zip(keys, range(1, len(keys) + 1)):
            part = [s for s in meta['sentences'] if s['para'] == para]
            clone[k] = (out, part[0]['start'], part[-1]['end'], [s.get('cer') for s in part])
    manifest, real_s, clone_s = {}, 0.0, 0.0
    for s in tl['scenes']:
        for n, c in enumerate(s.get('narration', []), 1):
            key = (s['id'], n)
            if key in REAL:
                clip, a, b = REAL[key]
                wav, kind = load48(os.path.join(CLIPS, f'{clip}.wav'), a, b), f'real {clip}'
            elif key in RAW:
                a, b = RAW[key]
                wav, kind = load48(RAW_FILE, a, b, 'highpass=f=80,afftdn=nf=-30,'), 'real raw m4a'
            elif key in OLD_CLONE:
                wav, kind = load48(os.path.join(AUDIO, OLD_CLONE[key])), 'clone v3'
            elif key in clone:
                path, a, b, cer = clone[key]
                wav, kind = load48(path, a, b), f'clone cer={cer}'
            else:
                raise SystemExit(f'no audio for {key}: {c["text"]}')
            wav = level(wav)
            name = f'v5-{s["id"]}-{n}.wav'
            sf.write(os.path.join(AUDIO, name), np.clip(wav, -1, 1), SR, subtype='PCM_16')
            dur = round(len(wav) / SR, 3)
            real_s += dur if kind.startswith('real') else 0
            clone_s += dur if not kind.startswith('real') else 0
            manifest.setdefault(s['id'], []).append({'file': f'audio/{name}', 'say': c['text'].replace('*', ''), 'lead': 0.0, 'dur': dur,
                                                   'onset': round(onset(wav), 3)})
            print(f'  {name:22s} {dur:5.2f} s  {kind}')
    json.dump({'voice': 'real clips 17 Dec + clone (turbo, ref clip 02)', 'scenes': manifest},
              open(os.path.join(AUDIO, 'manifest-v5.json'), 'w'), indent=1, ensure_ascii=False)
    tot = real_s + clone_s
    print(f'REAL {real_s:.1f} s, CLONE {clone_s:.1f} s, real share {100 * real_s / tot:.1f} %')


if __name__ == '__main__':
    main()
