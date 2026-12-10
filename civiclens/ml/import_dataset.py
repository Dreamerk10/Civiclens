"""Copy photos from downloaded datasets into ml/data/<class>/ (resizing them to save space).

Example (Windows paths work too):
    python -m ml.import_dataset pothole="C:/Downloads/potholes/train" garbage="C:/Downloads/garbage/images" other="C:/Downloads/street_clean"

Each argument is  class=folder  (folder is searched recursively for .jpg/.jpeg/.png/.webp).
You can repeat a class to merge several sources:  pothole=dirA pothole=dirB
"""
import sys
from pathlib import Path

from PIL import Image

CLASSES = ["pothole", "garbage", "water_leak", "streetlight", "fallen_tree", "graffiti", "other"]
EXTS = {".jpg", ".jpeg", ".png", ".webp"}
OUT = Path(__file__).resolve().parent / "data"


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    counts: dict[str, int] = {}
    for arg in sys.argv[1:]:
        cls, _, folder = arg.partition("=")
        if cls not in CLASSES or not folder:
            raise SystemExit(f"Bad argument {arg!r}. Class must be one of {CLASSES}")
        dest = OUT / cls
        dest.mkdir(parents=True, exist_ok=True)
        start = len(list(dest.glob("*.jpg")))
        n = 0
        for f in sorted(Path(folder).rglob("*")):
            if f.suffix.lower() not in EXTS:
                continue
            try:
                img = Image.open(f).convert("RGB")
                img.thumbnail((512, 512))
                img.save(dest / f"{start + n:05d}.jpg", "JPEG", quality=88)
                n += 1
            except Exception as e:  # noqa: BLE001
                print("skip", f.name, e)
        counts[cls] = counts.get(cls, 0) + n
        print(f"{cls}: +{n} images from {folder}")
    print("\nTotals in ml/data:")
    for c in CLASSES:
        print(f"  {c:12s} {len(list((OUT / c).glob('*.jpg'))) if (OUT / c).exists() else 0}")


if __name__ == "__main__":
    main()
