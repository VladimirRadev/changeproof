#!/usr/bin/env python3
"""v5: copy capture/v3-rovo-v4 (Rovo take recorded on the dev site) to capture/v5-rovo-nodev with the "Dev" tab badge
painted over in the page background colour. The take has two fixed framings (badge A in frames 1-245, fading out from 231, badge B from
frame 231) joined by a 10-frame crossfade, measured by template matching; during the crossfade both badges show. Run: ~/.venvs/voice/bin/python -I lib/paint_dev_badge.py"""
import os, shutil
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S, D = os.path.join(ROOT, 'capture', 'v3-rovo-v4'), os.path.join(ROOT, 'capture', 'v5-rovo-nodev')
A, B = (949, 132, 983, 156), (670, 188, 719, 222)  # badge box in each framing (1600x900 frames)
os.makedirs(os.path.join(D, 'frames'), exist_ok=True)
shutil.copy(os.path.join(S, 'frames.json'), D)
for i in range(1, 832):
    im = Image.open(os.path.join(S, 'frames', f'f{i:05d}.jpg')).convert('RGB')
    pad = 2 if 231 <= i <= 245 else 0
    for r in [A] * (i <= 245) + [B] * (i >= 231):
        ImageDraw.Draw(im).rectangle((r[0] - pad, r[1] - pad, r[2] + pad, r[3] + pad), fill=im.getpixel((r[0] - pad - 3, r[1] - pad - 2)))
    im.save(os.path.join(D, 'frames', f'f{i:05d}.jpg'), quality=92)
