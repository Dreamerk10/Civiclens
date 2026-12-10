"""Writes tiny SYNTHETIC images (coloured noise per class) to test the training pipeline end-to-end.
This does NOT produce a useful model — use real photos for that (see README)."""
import json
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw

out = Path(sys.argv[1] if len(sys.argv) > 1 else "ml/data_smoke")
labels = json.loads((Path(__file__).parent / "classes.json").read_text())["labels"]
rnd = random.Random(0)
for ci, label in enumerate(labels):
    d = out / label
    d.mkdir(parents=True, exist_ok=True)
    base = (40 + ci * 30, 200 - ci * 25, 90 + ci * 15)
    for i in range(24):
        img = Image.new("RGB", (160, 160), base)
        dr = ImageDraw.Draw(img)
        for _ in range(8):
            x, y, r = rnd.randint(0, 160), rnd.randint(0, 160), rnd.randint(8, 40)
            dr.ellipse((x - r, y - r, x + r, y + r), fill=tuple(min(255, b + rnd.randint(-40, 40)) for b in base))
        img.save(d / f"{i}.jpg")
print("wrote", out)
