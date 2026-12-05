"""Assembles PNG frames into an optimised GIF. usage: make_gif.py <frames_dir> <out.gif> [width]"""
import sys
from pathlib import Path

from PIL import Image

frames_dir, out = Path(sys.argv[1]), Path(sys.argv[2])
width = int(sys.argv[3]) if len(sys.argv) > 3 else 960

frames = []
for p in sorted(frames_dir.glob("*.png")):
    im = Image.open(p).convert("RGB")
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    frames.append(im.quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))

durations = [110] * len(frames)
durations[-1] = 2500  # hold the final frame
frames[0].save(out, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
print(f"{out}: {len(frames)} frames, {out.stat().st_size / 1024:.0f} KB")
