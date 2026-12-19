#!/usr/bin/env python3
"""Builds the ChangeProof demo MP4 from timeline.json: one intermediate clip per scene, then crossfades,
burned-in ASS captions, the narration track (audio/manifest.json from lib/narrate_v5.py; NARRATION=0 = silent,
captions only, same timing), faststart. Run directly with V=-v5 (see docs/video/README.md). Copied from the Scam Shield pipeline and adapted.

Footage folders hold frames.json ([{file, timestamp}], timestamp in seconds, any epoch) and the JPEG
frames it names; markers.json ({"markers": {name: seconds since the first frame}}) is optional.
"""
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import wave
from array import array

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'out')
V = os.environ.get('V', '')  # build variant suffix, e.g. V=-v4 -> timeline-v4.json, audio/manifest-v4.json, out/work-v4
WORK = os.path.join(OUT, 'work' + V)
W, H = 1920, 1080
# Footage box; must match cards/frame.html (box at 160,18 size 1600x900). Captions live in the band below it.
BOX_X, BOX_Y, BOX_W, BOX_H = 160, 18, 1600, 900
BG = '0x0B1E3D'
# Every source (RGB PNGs, full-range JPEG screencast frames) is converted to limited-range BT.709 once, on input.
COLOR_TAGS = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
TV709 = 'scale=out_range=tv:out_color_matrix=bt709:flags=lanczos,format=yuv420p'
# ASS colours are &HBBGGRR&. Light theme (white cards): navy text, blue accent. Dark (navy): white text, light-blue accent.
THEMES = {'light': {'style': 'Light', 'base': '&H3D1E0B&', 'accent': '&HDB6818&'},
          'dark': {'style': 'Dark', 'base': '&HFFFFFF&', 'accent': '&HFFB885&'}}
NARRATION = os.environ.get('NARRATION', '1') != '0'


def p(*parts):
    return os.path.join(ROOT, *parts)


def run(cmd, quiet=True):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.stderr.write(' '.join(cmd)[:3000] + '\n' + r.stderr[-4000:])
        raise SystemExit(f'ffmpeg failed ({r.returncode})')
    return r


# ---------------------------------------------------------------- footage

def resolve_source(scene):
    """Folder with frames.json for a footage scene, or None (=> placeholder stills).
    Env value (name in `source`): DIR or DIR@FROM-TO; else `default_source` when it holds a frames.json."""
    spec = None
    env = scene.get('source')
    if env and os.environ.get(env):
        spec = os.environ[env]
    elif scene.get('default_source') and os.path.isfile(p(scene['default_source'], 'frames.json')):
        spec = p(scene['default_source'])
    if not spec:
        return None, None
    trim = None
    m = re.match(r'^(.*)@([^@]+)-([^@-]+)$', spec)
    if m and not os.path.isdir(spec):
        spec, trim = m.group(1), [m.group(2), m.group(3)]
    if not os.path.isabs(spec):
        spec = p(spec)
    if not os.path.isfile(os.path.join(spec, 'frames.json')):
        raise SystemExit(f'{scene["id"]}: no frames.json in {spec}')
    return spec, trim


def load_footage(folder):
    doc = json.load(open(os.path.join(folder, 'frames.json')))
    frames = doc.get('frames', []) if isinstance(doc, dict) else doc
    frames = sorted(frames, key=lambda f: f['timestamp'])
    t0 = frames[0]['timestamp']
    markers = {}
    if isinstance(doc, dict) and isinstance(doc.get('marks'), list):
        # CI recorder format: [{name, timestamp (absolute)}] -> slug names, seconds since the first frame
        for m in doc['marks']:
            markers[re.sub(r'[^a-z0-9]+', '-', m['name'].lower()).strip('-')] = m['timestamp'] - t0
    mp = os.path.join(folder, 'markers.json')
    if os.path.isfile(mp):
        markers = json.load(open(mp)).get('markers', {})
    end = frames[-1]['timestamp'] - t0 + 1 / 30
    markers.setdefault('end', max(end, markers.get('end', 0)))
    return frames, t0, markers


def to_sec(v, markers):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    m = re.match(r'^@?([A-Za-z][\w-]*?)([+-][\d.]+)?$', str(v))
    if m and m.group(1) in markers:
        return markers[m.group(1)] + float(m.group(2) or 0)
    return float(v)


DISSOLVE = 0.35  # seconds of cross-dissolve where a sparse take jumps to its next frame, and at every cut


def segments_of(trim, markers):
    """trim = [from, to] or [[from, to, speed?], ...] -> [(a, b, speed)] in seconds of the recording."""
    segs = trim if trim and isinstance(trim[0], (list, tuple)) else [trim or [0, 'end']]
    out = []
    for sg in segs:
        a = to_sec(sg[0], markers)
        b = min(to_sec(sg[1], markers), markers['end'])
        if out and a < out[-1][1]:
            a = out[-1][1]  # a cut whose wait was shorter than the kept lead-in: no frame twice
        if b > a:
            out.append((a, b, float(sg[2]) if len(sg) > 2 else 1.0))
    return out


def write_ffconcat(folder, frames, t0, segs, path):
    """Frames shown inside the segments, each held until the next one (segment speed applied).
    A frame held for long ends with a DISSOLVE-second cross-dissolve into the next one (blended frames)."""
    rel = [(f['timestamp'] - t0, os.path.join(folder, f['file'])) for f in frames]
    shown = []  # (file, seconds on screen)
    for a, b, sp in segs:
        start = 0
        for i, (t, _) in enumerate(rel):
            if t <= a:
                start = i
        seq = [x for x in rel[start:] if x[0] < b]
        for i, (t, f) in enumerate(seq):
            t_from = max(t, a)
            t_to = seq[i + 1][0] if i + 1 < len(seq) else b
            shown.append((f, max(t_to - t_from, 0.001) / sp))
    # Where the take jumps after a long hold (sparse frames, or a cut), dissolve: write a few blended frames.
    # Dense, real-time parts stay frame-exact (no ghosting while scrolling or typing).
    blend_dir = path + '.blend'
    os.makedirs(blend_dir, exist_ok=True)
    lines = ['ffconcat version 1.0']
    steps = 9
    for i, (f, d) in enumerate(shown):
        nxt = shown[i + 1][0] if i + 1 < len(shown) else None
        if nxt and nxt != f and d > DISSOLVE * 2.5:
            lines += [f"file '{f}'", f'duration {d - DISSOLVE:.6f}']
            a_img = b_img = None
            for k in range(1, steps + 1):
                out = os.path.join(blend_dir, f'{os.path.splitext(os.path.basename(f))[0]}-{os.path.splitext(os.path.basename(nxt))[0]}-{k}.jpg')
                if not os.path.isfile(out):
                    if a_img is None:
                        a_img = Image.open(f).convert('RGB')
                        b_img = Image.open(nxt).convert('RGB').resize(a_img.size)
                    Image.blend(a_img, b_img, k / (steps + 1)).save(out, quality=95)
                lines += [f"file '{out}'", f'duration {DISSOLVE / steps:.6f}']
        else:
            lines += [f"file '{f}'", f'duration {d:.6f}']
    lines.append(f"file '{shown[-1][0]}'")  # the concat demuxer ignores the last duration otherwise
    open(path, 'w').write('\n'.join(lines) + '\n')
    return sum(d for _, d in shown)


def footage_info(scene):
    """Segments, markers and played length (speed 1) of a scene's footage, or None when it has none yet."""
    folder, trim = resolve_source(scene)
    if not folder:
        return None
    frames, t0, markers = load_footage(folder)
    segs = segments_of(trim or scene.get('trim'), markers)
    return {'segs': segs, 'speed': 1.0, 'markers': markers, 'length': sum((b - a) / sp for a, b, sp in segs)}


def footage_chain(scene, folder, trim_override, dur, label, idx_in):
    """Returns (inputs, filter, out_label, mapping) for a footage stream of length `dur`."""
    frames, t0, markers = load_footage(folder)
    segs = segments_of(trim_override or scene.get('trim'), markers)
    lst = os.path.join(WORK, f'{scene["id"]}-{label}.ffconcat')
    length = write_ffconcat(folder, frames, t0, segs, lst)
    ratio = length / dur
    # Fit the take into the slot: speed up when it is longer, otherwise play at 1x and hold the last frame
    # (never slow down, so narration markers computed with speed 1 stay exact).
    speed = ratio if ratio > 1.0 else 1.0
    hold = max(0.0, dur - length / speed) + 1
    crop = scene.get('crop')
    cr = f'crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]},' if crop else ''
    f = (f'[{idx_in}:v]{cr}setpts=(PTS-STARTPTS)/{speed:.5f},fps=30,'
         f'tpad=stop_mode=clone:stop_duration={hold:.3f},'
         f'trim=duration={dur:.3f},setpts=PTS-STARTPTS,{TV709},setsar=1[{label}]')
    mapping = {'segs': segs, 'speed': speed, 'markers': markers}
    desc = ' + '.join(f'{a:.2f}-{b:.2f}' + (f'@{sp:g}x' if sp != 1 else '') for a, b, sp in segs)
    print(f'    {scene["id"]}/{label}: {os.path.relpath(folder, ROOT)} {desc} ({length:.1f}s) -> {dur:.1f}s, speed {speed:.2f}')
    return ['-f', 'concat', '-safe', '0', '-i', lst], [f], label, mapping


def steps_chain(steps, dur, idx0, label, size=None):
    """Still images crossfaded into each other. Returns (inputs, filter)."""
    inputs, f = [], []
    for k, s in enumerate(steps):
        length = dur - s['at'] + 0.2
        inputs += ['-loop', '1', '-framerate', '30', '-t', f'{length:.3f}', '-i', p(s['img'])]
        sc = f'scale={size[0]}:{size[1]}:flags=lanczos,' if size else ''
        f.append(f'[{idx0 + k}:v]{sc}fps=30,{TV709},setsar=1[s{label}{k}]')
    prev = f's{label}0'
    for k in range(1, len(steps)):
        s = steps[k]
        d = 0.034 if s.get('cut') else 0.6
        out = f'x{label}{k}'
        f.append(f'[{prev}][s{label}{k}]xfade=transition=fade:duration={d}:offset={s["at"]:.3f}[{out}]')
        prev = out
    f.append(f'[{prev}]trim=duration={dur:.3f},setpts=PTS-STARTPTS[{label}]')
    return inputs, f


def window_wrap(content_label, frame_png, idx_frame, idx_mask, out_label, dur):
    return [
        f'[{content_label}]scale={BOX_W}:{BOX_H}:force_original_aspect_ratio=decrease:flags=lanczos,'
        f'pad={BOX_W}:{BOX_H}:(ow-iw)/2:(oh-ih)/2:color={BG},format=yuva420p[cw]',
        f'[{idx_mask}:v]format=gray,scale={BOX_W}:{BOX_H}[mk]',
        '[cw][mk]alphamerge[cm]',
        f'[{idx_frame}:v]fps=30,{TV709}[bgw]',
        f'[bgw][cm]overlay={BOX_X}:{BOX_Y}:shortest=1,trim=duration={dur:.3f},format=yuv420p[{out_label}]',
    ]


# ---------------------------------------------------------------- scenes

def render_scene(i, scene, fps):
    dur = scene['dur']
    out = os.path.join(WORK, f'{i:02d}-{scene["id"]}.mp4')
    inputs, f = [], []
    info = {'placeholder': False, 'mapping': None}
    typ = scene['type']
    if typ == 'card':
        ins, ff = steps_chain(scene['steps'], dur, 0, 'c')
        inputs += ins
        f += ff
        last = 'c'
        z = scene.get('zoom')
        if z:
            n = int(round(dur * fps))
            # Slow zoom with sub-pixel precision (perspective resamples; zoompan would step in whole pixels).
            zz = f'(1+{z}*on/{n})'
            hw, hh = f'W/(2*{zz})', f'H/(2*{zz})'
            f.append(f"[c]format=yuv444p,perspective=x0='W/2-{hw}':y0='H/2-{hh}':x1='W/2+{hw}':y1='H/2-{hh}'"
                     f":x2='W/2-{hw}':y2='H/2+{hh}':x3='W/2+{hw}':y3='H/2+{hh}':interpolation=cubic:eval=frame,format=yuv420p[z]")
            last = 'z'
        final = last
    elif typ in ('window', 'split'):
        folder, trim = resolve_source(scene)
        if typ == 'window':
            if folder:
                ins, ff, lab, mapping = footage_chain(scene, folder, trim, dur, 'v', 0)
                info['mapping'] = mapping
            else:
                ins, ff = steps_chain(scene['placeholder'], dur, 0, 'v', size=(BOX_W, BOX_H))
                info['placeholder'] = True
                print(f'    {scene["id"]}: PLACEHOLDER (no capture/<scene>/frames.json yet)')
            inputs += ins
            f += ff
            content = 'v'
        else:
            ins_l, ff_l = steps_chain(scene['left'], dur, 0, 'l', size=(966, 900))
            n_left = len(scene['left'])
            ins_r, ff_r, lab, mapping = footage_chain(scene, folder, trim, dur, 'r', n_left)
            info['mapping'] = mapping
            inputs += ins_l + ins_r
            f += ff_l + ff_r
            f.append('[r]scale=400:900:flags=lanczos,setsar=1[r2]')
            f.append('[l][r2]hstack=inputs=2[v]')
            content = 'v'
        n_in = len([x for x in inputs if x == '-i'])
        inputs += ['-loop', '1', '-framerate', '30', '-t', f'{dur + 0.2:.3f}', '-i', p(scene.get('frame', 'cards/png/frame.png'))]
        inputs += ['-loop', '1', '-framerate', '30', '-t', f'{dur + 0.2:.3f}', '-i', p('cards/png/frame-mask.png')]
        f += window_wrap(content, None, n_in, n_in + 1, 'w', dur)
        final = 'w'
        if info['placeholder'] and not scene.get('still'):  # still = a real screenshot, no 'placeholder' overlay
            inputs += ['-loop', '1', '-framerate', '30', '-t', f'{dur + 0.2:.3f}', '-i', p('cards/png/placeholder.png')]
            f.append(f'[{n_in + 2}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p[ph]')
            f.append(f'[w][ph]overlay=0:0:shortest=1,format=yuv420p[wp]')
            final = 'wp'
    else:
        raise SystemExit('unknown scene type ' + typ)
    frames = int(round(dur * fps))
    # Re-use the clip when the filter graph and every input file are unchanged.
    key_src = json.dumps([inputs, f, frames]) + ''.join(
        f'{x}:{os.path.getmtime(x)}' for x in inputs if os.path.isfile(x) and not x.endswith('.ffconcat'))
    for x in inputs:
        if x.endswith('.ffconcat'):
            key_src += open(x).read()
    key = hashlib.sha1(key_src.encode()).hexdigest()
    keyfile = out + '.key'
    if os.path.isfile(out) and os.path.isfile(keyfile) and open(keyfile).read() == key:
        print('    (unchanged, cached)')
        return out, info
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', *inputs, '-filter_complex', ';'.join(f), '-map', f'[{final}]',
           '-frames:v', str(frames), '-r', str(fps), '-c:v', 'libx264', '-preset', 'medium', '-crf', '14',
           '-pix_fmt', 'yuv420p', *COLOR_TAGS, out]
    run(cmd)
    open(keyfile, 'w').write(key)
    return out, info


# ---------------------------------------------------------------- narration and captions

def load_manifest():
    path = p('audio', f'manifest{V}.json')
    return json.load(open(path)) if os.path.isfile(path) else None


def narration_plan(scene, tl, manifest, info=None):
    """Chunk timings inside a scene: [{start, dur, lead, file, text}], and the end of the last chunk.
    Durations come from the rendered WAVs (also in captions-only mode, so the pacing is identical)."""
    chunks = scene.get('narration', [])
    items = (manifest or {}).get('scenes', {}).get(scene['id'], [])
    if chunks and len(items) != len(chunks):
        raise SystemExit(f'{scene["id"]}: narration changed, run lib/narrate_v5.py first')
    t = scene.get('voice_at', tl.get('voice_at', 0.6))
    gap = tl.get('chunk_gap', 0.32)
    out = []
    for k, c in enumerate(chunks):
        it = items[k]
        at = c.get('at')
        if isinstance(at, (int, float)):
            t = max(t, float(at))
        elif at and info and info.get('mapping'):
            t = max(t, caption_time(at, scene, info))
        out.append({'start': t, 'dur': it['dur'], 'lead': it.get('lead', 0.0), 'onset': it.get('onset', 0.0),
                    'file': it['file'], 'text': c['text']})
        t += it['dur'] + gap
    return out, (out[-1]['start'] + out[-1]['dur']) if out else 0.0


def resolve_steps(scene, plan):
    for key in ('steps', 'placeholder', 'left'):
        for st in scene.get(key, []):
            if isinstance(st.get('at'), str) and st['at'].startswith('#'):
                k = int(st['at'][1:]) - 1
                st['at'] = max(0.0, round(plan[k]['start'] - 0.15, 3))


def ass_time(t):
    t = max(0.0, t)
    h = int(t // 3600)
    m = int(t % 3600 // 60)
    s = t % 60
    return f'{h}:{m:02d}:{s:05.2f}'


def ass_text(text, theme):
    text = text.replace('{', '(').replace('}', ')')
    th = THEMES[theme]
    return re.sub(r'\*([^*]+)\*', lambda m: '{\\c' + th['accent'] + '}' + m.group(1) + '{\\c' + th['base'] + '}', text)


def caption_time(v, scene, info):
    if isinstance(v, (int, float)):
        return float(v)
    mp = info.get('mapping')
    if not mp:
        return None
    t = to_sec(v.lstrip('@'), mp['markers'])
    acc = 0.0
    for a, b, sp in mp['segs']:
        if t <= b:
            return (acc + max(0.0, t - a) / sp) / mp['speed']
        acc += (b - a) / sp
    return acc / mp['speed']


def scene_theme(scene):
    return scene.get('theme', 'dark') if scene['type'] == 'card' else 'dark'


def write_ass(timeline, starts, plans, path):
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Dark,SS Inter SemiBold,43,&H00FFFFFF,&H00FFFFFF,&H003D1E0B,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,190,190,50,1
Style: Light,SS Inter SemiBold,43,&H003D1E0B,&H003D1E0B,&H00FFFFFF,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,190,190,50,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev = []
    for scene, start, plan in zip(timeline['scenes'], starts, plans):
        theme = scene_theme(scene)
        for k, c in enumerate(plan):
            a = start + c['start'] + c['onset'] - 0.05  # 50 ms before the voice, not before the WAV's leading silence
            b = start + c['start'] + c['dur'] + 0.35
            if k + 1 < len(plan):
                b = min(b, start + plan[k + 1]['start'] - 0.06)
            b = min(b, start + scene['dur'] - 0.08)
            ev.append(f'Dialogue: 0,{ass_time(a)},{ass_time(b)},{THEMES[theme]["style"]},,0,0,0,,{{\\blur1.2\\fad(140,140)}}{ass_text(c["text"], theme)}')
    open(path, 'w').write(head + '\n'.join(ev) + '\n')
    return len(ev)


def write_narration(starts, plans, total, path):
    """Mixes every chunk WAV (16-bit mono, one sample rate) at its time into one track."""
    rate = None
    buf = None
    for start, plan in zip(starts, plans):
        for c in plan:
            with wave.open(p(c['file'])) as w:
                if rate is None:
                    rate = w.getframerate()
                    buf = array('i', [0]) * int((total + 1) * rate)
                if w.getframerate() != rate or w.getnchannels() != 1 or w.getsampwidth() != 2:
                    raise SystemExit(f'{c["file"]}: expected 16-bit mono {rate} Hz')
                data = array('h', w.readframes(w.getnframes()))
            a = int(c['lead'] * rate)
            n = int((c['dur'] + 0.12) * rate)
            seg = data[a:a + n]
            off = int((start + c['start']) * rate)
            for i, v in enumerate(seg):
                if off + i < len(buf):
                    buf[off + i] += v
    if buf is None:
        return False
    out = array('h', (max(-32768, min(32767, v)) for v in buf))
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(out.tobytes())
    return True


# ---------------------------------------------------------------- main

def main():
    timeline = json.load(open(p(f'timeline{V}.json')))
    fps, fade = timeline['fps'], timeline['fade']
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(os.path.join(OUT, 'review' + V), exist_ok=True)
    manifest = load_manifest()
    scenes = timeline['scenes']
    if os.environ.get('FROM_SCENE'):  # build only the tail from this scene on (v2: spliced onto the v1 head by splice.sh)
        scenes = timeline['scenes'] = scenes[[s['id'] for s in scenes].index(os.environ['FROM_SCENE']):]
    for s in scenes:
        fi = footage_info(s) if s['type'] == 'window' else None
        plan, end = narration_plan(s, timeline, manifest, {'mapping': fi} if fi else None)
        resolve_steps(s, plan)
        if s['dur'] == 'auto':
            s['dur'] = round(max(3.0, end + s.get('tail', timeline.get('tail', 0.9)), fi['length'] if fi else 0), 2)
    clips, infos, plans = [], [], []
    for i, s in enumerate(scenes):
        print(f'  scene {i + 1}/{len(scenes)} {s["id"]} ({s["dur"]} s)')
        c, info = render_scene(i, s, fps)
        plan, end = narration_plan(s, timeline, manifest, info)
        if end > s['dur'] - 0.3:
            print(f'    WARNING {s["id"]}: narration ends at {end:.2f} s, scene is {s["dur"]} s: raise dur to >= {end + 0.6:.1f}')
        clips.append(c)
        infos.append(info)
        plans.append(plan)
    starts, t = [], 0.0
    for s in scenes:
        starts.append(t)
        t += s['dur'] - fade
    total = t + fade
    ass = os.path.join(WORK, 'captions.ass')
    n = write_ass(timeline, starts, plans, ass)
    placeholders = [s['id'] for s, inf in zip(scenes, infos) if inf['placeholder']]
    base = 'changeproof-demo' + ('-draft' if placeholders else '') + ('' if NARRATION else '-captions-only')
    name = os.environ.get('OUT_NAME') or base + '.mp4'
    final = os.path.join(OUT, name)

    nar = os.path.join(WORK, 'narration.wav')
    has_voice = NARRATION and write_narration(starts, plans, total, nar)
    inputs, f = [], []
    for c in clips:
        inputs += ['-i', c]
    prev = '0:v'
    for k in range(1, len(clips)):
        off = starts[k]
        out = f'j{k}'
        f.append(f'[{prev}][{k}:v]xfade=transition=fade:duration={fade}:offset={off:.3f}[{out}]')
        prev = out
    fonts = p('fonts', 'ttf')
    esc = lambda s: s.replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
    f.append(f"[{prev}]subtitles=filename='{esc(ass)}':fontsdir='{esc(fonts)}',format=yuv420p[vout]")
    if has_voice:
        inputs += ['-i', nar]
        # Two-pass level: measure the integrated loudness, then a fixed gain to -16 LUFS and a peak limiter.
        r = subprocess.run(['ffmpeg', '-hide_banner', '-i', nar, '-af', 'highpass=f=70,ebur128', '-f', 'null', '-'],
                           capture_output=True, text=True)
        lufs = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r.stderr)[-1])
        gain = -19.0 - lufs  # mono measured; the stereo copy (both channels) reads 3 dB louder -> -16 LUFS
        print(f'  narration {lufs:.1f} LUFS -> gain {gain:+.1f} dB')
        f.append(f'[{len(clips)}:a]aresample=48000,highpass=f=70,volume={gain:.2f}dB,'
                 'alimiter=limit=0.84:level=disabled,pan=stereo|c0=c0|c1=c0[aout]')
        amap = '[aout]'
    else:
        inputs += ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
        amap = f'{len(clips)}:a'
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', *inputs,
           '-filter_complex', ';'.join(f), '-map', '[vout]', '-map', amap,
           '-t', f'{total:.3f}', '-r', str(fps), '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-profile:v', 'high',
           '-pix_fmt', 'yuv420p', *COLOR_TAGS, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', final]
    print(f'  joining {len(clips)} scenes, {n} captions, narration {"on" if has_voice else "off"}, {total:.1f} s')
    run(cmd)

    # one review still per scene, taken when the scene has settled
    rv = os.path.join(OUT, 'review' + V)
    for old in (os.listdir(rv) if not V else []):  # variants overwrite their stills in place
        os.remove(os.path.join(rv, old))
    for i, (s, st) in enumerate(zip(scenes, starts)):
        ts = st + s['dur'] * 0.72
        run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{ts:.3f}', '-i', final, '-frames:v', '1',
             os.path.join(rv, f'{i + 1:02d}-{s["id"]}.png')])
    dur = run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', final]).stdout.strip()
    json.dump([{'id': s['id'], 'start': round(st, 2), 'dur': s['dur']} for s, st in zip(scenes, starts)],
              open(os.path.join(OUT, f'scene-times{V}.json'), 'w'), indent=1)
    print(f'OUTPUT {final}')
    print(f'DURATION {float(dur):.3f} s ({int(float(dur) // 60)}:{float(dur) % 60:06.3f})')
    print('PLACEHOLDERS ' + (', '.join(placeholders) if placeholders else 'none'))
    if float(dur) > 299:
        raise SystemExit('too long: Codegeist videos must be under 5 minutes')
    if float(dur) > 215:
        print('NOTE longer than the 3:35 target')


if __name__ == '__main__':
    main()
