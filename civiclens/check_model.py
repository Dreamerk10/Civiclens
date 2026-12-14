"""
CivicLens model checker (v2).

Commands:
  count  <folder>                 how many images in each class folder
  test   <folder> [options]       run the model on a folder-per-class test set and
                                  show what the APP would do with each photo
  clean  <folder> [options]       scan TRAINING folders, list images where the model
                                  strongly disagrees with the folder name (bad labels)

Options (for test and clean):
  --only=a,b      only look at these sub-folders, e.g. --only=caltech
  --limit=N       use at most N random images from each folder (faster)

A folder named "caltech" counts as the class "other" (it is a pile of ordinary,
non-civic photos). Add more names in ALIASES below if you like.

Needs:  pip install onnxruntime pillow numpy
"""
import sys
import json
import csv
import random
from pathlib import Path

EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
MIN_CONFIDENCE = 0.70   # same as backend/app/config.py
MIN_MARGIN = 0.25

MODEL_PATH = Path("backend/model/model.onnx")
LABELS_PATH = Path("backend/model/labels.json")

ALIASES = {"caltech": "other"}      # folder name -> real class


def true_label(folder_name):
    return ALIASES.get(folder_name, folder_name)


def list_images(folder):
    return sorted(p for p in Path(folder).rglob("*") if p.suffix.lower() in EXTS)


def pick(imgs, limit):
    if limit and len(imgs) > limit:
        return sorted(random.Random(0).sample(imgs, limit))
    return imgs


def class_folders(root, only=None):
    dirs = sorted(d for d in Path(root).iterdir() if d.is_dir())
    if only:
        dirs = [d for d in dirs if d.name in only]
    return dirs


def parse_opts(argv):
    only, limit = None, None
    for a in argv:
        if a.startswith("--only="):
            only = set(a.split("=", 1)[1].split(","))
        elif a.startswith("--limit="):
            limit = int(a.split("=", 1)[1])
    return only, limit


# ---------------------------------------------------------------- count
def cmd_count(root, only=None, limit=None):
    total = 0
    print(f"\n{'class':<15}{'images':>8}")
    print("-" * 23)
    for d in class_folders(root, only):
        n = len(list_images(d))
        total += n
        print(f"{d.name:<15}{n:>8}")
    print("-" * 23)
    print(f"{'TOTAL':<15}{total:>8}\n")


# ---------------------------------------------------------------- model
def load_model():
    import numpy as np
    import onnxruntime as ort

    if not MODEL_PATH.exists():
        sys.exit(f"Cannot find {MODEL_PATH}. Run this from your civiclens folder.")
    raw = json.loads(LABELS_PATH.read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        if "labels" in raw:
            raw = raw["labels"]
        elif "classes" in raw:
            raw = raw["classes"]
        else:
            raw = [raw[k] for k in sorted(raw, key=lambda x: int(x))]
    labels = list(raw)
    sess = ort.InferenceSession(str(MODEL_PATH), providers=["CPUExecutionProvider"])
    return sess, labels, np


def predict(sess, labels, np, path):
    from PIL import Image

    img = Image.open(path).convert("RGB")
    w, h = img.size
    scale = 256 / min(w, h)                       # short side -> 256
    img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))))
    w, h = img.size
    left, top = (w - 224) // 2, (h - 224) // 2    # centre crop 224
    img = img.crop((left, top, left + 224, top + 224))

    x = np.asarray(img, dtype=np.float32) / 255.0
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    x = ((x - mean) / std).transpose(2, 0, 1)[None]   # NCHW

    logits = sess.run(None, {sess.get_inputs()[0].name: x})[0][0]
    e = np.exp(logits - logits.max())
    probs = e / e.sum()
    order = np.argsort(-probs)
    top1, top2 = int(order[0]), int(order[1])
    return labels[top1], float(probs[top1]), labels[top2], float(probs[top2])


def routed_to(label, conf, conf2):
    """Same rules as backend/app/services/routing.py"""
    if label == "other" or conf < MIN_CONFIDENCE or (conf - conf2) < MIN_MARGIN:
        return "TRIAGE (AI not sure)"
    return label


# ---------------------------------------------------------------- test
def cmd_test(root, only=None, limit=None):
    sess, labels, np = load_model()
    wrong_rows = []
    stats = {}
    for d in class_folders(root, only):
        true = true_label(d.name)
        imgs = pick(list_images(d), limit)
        s = {"n": 0, "top1": 0, "dept": 0, "triage": 0, "wrong": 0}
        print(f"testing {d.name} ({len(imgs)} images, true class = {true})...")
        for i, p in enumerate(imgs, 1):
            try:
                l1, c1, l2, c2 = predict(sess, labels, np, p)
            except Exception as e:
                print("skip", p.name, e)
                continue
            s["n"] += 1
            s["top1"] += int(l1 == true)
            route = routed_to(l1, c1, c2)
            if route.startswith("TRIAGE"):
                s["triage"] += 1
            elif route == true:
                s["dept"] += 1
            else:
                s["wrong"] += 1
                wrong_rows.append((true, l1, round(c1, 3), str(p)))
            if i % 1000 == 0:
                print(f"   ...{i}/{len(imgs)}")
        stats[d.name] = (true, s)

    print("\nWHAT THE APP WOULD DO (uses the 0.70 / 0.25 rules)")
    print(f"{'folder':<14}{'photos':>7}{'right dept':>12}{'triage':>8}{'WRONG dept':>12}{'wrong %':>9}")
    for name, (true, s) in stats.items():
        n = s["n"] or 1
        bad = 100.0 * s["wrong"] / n
        flag = "   <-- fix this" if bad > 5 else ""
        print(f"{name:<14}{s['n']:>7}{s['dept']:>12}{s['triage']:>8}{s['wrong']:>12}{bad:>8.1f}%{flag}")
    print("\n'right dept'  = app sends the report to the correct department (best)")
    print("'triage'      = app says 'AI not sure' and the user picks (safe)")
    print("'WRONG dept'  = app confidently sends it to the wrong department (the real problem)")
    print("For folders that are really 'other' (like caltech), triage is the CORRECT result.")

    print("\nTOP-1 RECALL (model's first guess only, ignores the thresholds)")
    for name, (true, s) in stats.items():
        r = s["top1"] / s["n"] if s["n"] else 0
        print(f"  {name:<14}{r:>6.2f}")

    pairs = {}
    for true, said, _, _ in wrong_rows:
        pairs[(true, said)] = pairs.get((true, said), 0) + 1
    if pairs:
        print("\nWRONG-DEPARTMENT MIX-UPS (true -> model said : count)")
        for (t, s_), n in sorted(pairs.items(), key=lambda kv: -kv[1]):
            print(f"  {t} -> {s_} : {n}")

    out = Path("test_wrong.csv")
    wrong_rows.sort(key=lambda r: -r[2])
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["true_class", "model_says", "confidence", "file"])
        w.writerows(wrong_rows)
    print(f"\nAll wrong-department photos saved to {out} (most confident first).")
    print("Open the first 10-20 of them - they show exactly what the model gets wrong.")


# ---------------------------------------------------------------- clean
def cmd_clean(root, only=None, limit=None, min_conf=0.85):
    sess, labels, np = load_model()
    rows = []
    for d in class_folders(root, only):
        true = true_label(d.name)
        imgs = pick(list_images(d), limit)
        print(f"checking {d.name} ({len(imgs)} images)...")
        for p in imgs:
            try:
                l1, c1, _, _ = predict(sess, labels, np, p)
            except Exception:
                continue
            if l1 != true and c1 >= min_conf:
                rows.append((d.name, l1, round(c1, 3), str(p)))

    rows.sort(key=lambda r: -r[2])
    out = Path("suspicious_images.csv")
    with out.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["folder_label", "model_says", "confidence", "file"])
        w.writerows(rows)

    print(f"\nFound {len(rows)} suspicious images (saved to {out}).")
    by_folder = {}
    for r in rows:
        by_folder[r[0]] = by_folder.get(r[0], 0) + 1
    for k, n in sorted(by_folder.items(), key=lambda kv: -kv[1]):
        print(f"  {k}: {n}")
    print("\nOpen some of them. If the folder label is wrong, delete the image.")
    print("Do NOT delete blindly - the model can also be the one that is wrong.")


# ---------------------------------------------------------------- main
if __name__ == "__main__":
    if len(sys.argv) < 3 or sys.argv[1] not in ("count", "test", "clean"):
        print(__doc__)
        sys.exit(1)
    cmd, folder = sys.argv[1], sys.argv[2]
    only, limit = parse_opts(sys.argv[3:])
    {"count": cmd_count, "test": cmd_test, "clean": cmd_clean}[cmd](folder, only, limit)
