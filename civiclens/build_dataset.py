"""
Build a clean, balanced training folder for CivicLens.

Usage:
  python build_dataset.py OUT_FOLDER [--skip-dir=NAME] class=folder[:cap] ...

Examples:
  python build_dataset.py ml/data_v2 --skip-dir=potholes ^
      graffiti=C:/data/graffiti:600 other=C:/data/other other=C:/data/caltech:500

What it does:
  * searches sub-folders for images
  * --skip-dir=NAME : ignores any sub-folder called NAME (can be repeated)
  * removes Roboflow duplicates (files like Image_127_jpg.rf.<hash>.jpg are
    flipped/rotated copies of the same photo - only one is kept)
  * :cap picks that many random images from the source (same every run)
  * the same class can be given several times (sources are added together)
  * shrinks images (longest side 512) and saves them as .jpg
  * writes to a NEW folder, your old ml/data is never touched
"""
import re
import sys
import random
from pathlib import Path
from PIL import Image

EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
MAX_SIDE = 512


def collect(root, skip_dirs):
    root = Path(root)
    if not root.is_dir():
        sys.exit(f"Folder not found: {root}")
    files = []
    for p in sorted(root.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in EXTS:
            continue
        dirs = {d.lower() for d in p.relative_to(root).parts[:-1]}
        if dirs & skip_dirs:
            continue
        files.append(p)
    return files


def dedupe_roboflow(files):
    seen, out = set(), []
    for p in files:
        m = re.match(r"^(.*)\.rf\.[0-9a-fA-F]+$", p.stem)
        if m:
            if m.group(1) in seen:
                continue
            seen.add(m.group(1))
        out.append(p)
    return out


def parse_source(arg):
    cls, rest = arg.split("=", 1)
    cap = None
    m = re.search(r":(\d+)$", rest)      # ":600" at the end (drive-letter colon is safe)
    if m:
        cap, rest = int(m.group(1)), rest[: m.start()]
    return cls.strip(), rest.strip().strip('"'), cap


def main():
    args = sys.argv[1:]
    skip_dirs = {a.split("=", 1)[1].lower() for a in args if a.startswith("--skip-dir=")}
    args = [a for a in args if not a.startswith("--skip-dir=")]
    if len(args) < 2:
        print(__doc__)
        sys.exit(1)

    out = Path(args[0])
    if out.exists() and any(out.iterdir()):
        sys.exit(f"{out} already exists and is not empty. Pick a new name or delete it first.")

    random.seed(42)
    counts = {}
    for src in args[1:]:
        cls, folder, cap = parse_source(src)
        files = dedupe_roboflow(collect(folder, skip_dirs))
        found = len(files)
        if cap and found > cap:
            files = random.sample(files, cap)
        (out / cls).mkdir(parents=True, exist_ok=True)
        saved = 0
        for p in files:
            try:
                img = Image.open(p).convert("RGB")
                img.thumbnail((MAX_SIDE, MAX_SIDE))
                n = counts.get(cls, 0) + 1
                img.save(out / cls / f"{cls}_{n:05d}.jpg", quality=90)
                counts[cls] = n
                saved += 1
            except Exception as e:
                print("skip", p.name, e)
        print(f"{cls:<12} {folder}  found {found} (after dedupe) -> saved {saved}")

    print("\nFINAL COUNTS in", out)
    for k, v in sorted(counts.items()):
        print(f"  {k:<12}{v:>6}")


if __name__ == "__main__":
    main()
