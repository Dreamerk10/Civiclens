"""Train the CivicLens image classifier (transfer learning on MobileNetV3-Small).

Usage (from the project root):
    python -m ml.train --data ml/data --epochs 15
    python -m ml.train --data ml/data --epochs 15 --weights none   # offline / no ImageNet download

Dataset layout — one folder per class, folder names must match ml/classes.json:
    ml/data/pothole/*.jpg
    ml/data/garbage/*.jpg
    ...
Outputs (ml/artifacts/): model.pt (TorchScript), labels.json, metrics.json
"""
from __future__ import annotations

import argparse
import json
import random
import time
from pathlib import Path

import torch
from torch import nn
from torch.utils.data import DataLoader, Subset
from torchvision import datasets, models, transforms

ROOT = Path(__file__).resolve().parent
MEAN, STD = (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)


def build_model(num_classes: int, pretrained: bool) -> nn.Module:
    weights = models.MobileNet_V3_Small_Weights.IMAGENET1K_V1 if pretrained else None
    model = models.mobilenet_v3_small(weights=weights)
    in_features = model.classifier[-1].in_features
    model.classifier[-1] = nn.Linear(in_features, num_classes)
    return model


def make_splits(n: int, val_frac: float, seed: int) -> tuple[list[int], list[int]]:
    idx = list(range(n))
    random.Random(seed).shuffle(idx)
    cut = max(1, int(n * val_frac))
    return idx[cut:], idx[:cut]


def evaluate(model, loader, device, num_classes):
    model.eval()
    confusion = torch.zeros(num_classes, num_classes, dtype=torch.long)
    loss_sum, total = 0.0, 0
    crit = nn.CrossEntropyLoss()
    with torch.inference_mode():
        for x, y in loader:
            x, y = x.to(device), y.to(device)
            out = model(x)
            loss_sum += crit(out, y).item() * len(y)
            total += len(y)
            for t, p in zip(y.cpu(), out.argmax(1).cpu()):
                confusion[t, p] += 1
    acc = confusion.diag().sum().item() / max(total, 1)
    return loss_sum / max(total, 1), acc, confusion


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=ROOT / "data")
    ap.add_argument("--out", type=Path, default=ROOT / "artifacts")
    ap.add_argument("--epochs", type=int, default=15)
    ap.add_argument("--freeze-epochs", type=int, default=3, help="epochs training only the new head")
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--val-frac", type=float, default=0.2)
    ap.add_argument("--weights", choices=["imagenet", "none"], default="imagenet")
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--workers", type=int, default=2)
    args = ap.parse_args()

    torch.manual_seed(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.6, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.ColorJitter(0.25, 0.25, 0.25, 0.03),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])
    # Must mirror backend/app/services/classifier.py: resize short side to 256, center crop 224.
    val_tf = transforms.Compose([
        transforms.Resize(256),
        transforms.CenterCrop(224),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])

    full_train = datasets.ImageFolder(args.data, transform=train_tf)
    full_val = datasets.ImageFolder(args.data, transform=val_tf)
    labels = full_train.classes
    expected = json.loads((ROOT / "classes.json").read_text())["labels"]
    unknown = set(labels) - set(expected)
    if unknown:
        raise SystemExit(f"Folders not in classes.json: {sorted(unknown)}")
    missing = set(expected) - set(labels)
    if missing:
        print(f"WARNING: no images for classes {sorted(missing)} — the model will never predict them")

    # Stratified split so every class is in validation.
    by_class: dict[int, list[int]] = {}
    for i, (_, c) in enumerate(full_train.samples):
        by_class.setdefault(c, []).append(i)
    tr_idx, va_idx = [], []
    for c, idxs in by_class.items():
        t, v = make_splits(len(idxs), args.val_frac, args.seed + c)
        tr_idx += [idxs[i] for i in t]
        va_idx += [idxs[i] for i in v]

    train_loader = DataLoader(Subset(full_train, tr_idx), batch_size=args.batch_size, shuffle=True, num_workers=args.workers)
    val_loader = DataLoader(Subset(full_val, va_idx), batch_size=args.batch_size, num_workers=args.workers)
    print(f"{len(tr_idx)} train / {len(va_idx)} val images, classes: {labels}")

    counts = torch.tensor([len(by_class[c]) for c in range(len(labels))], dtype=torch.float)
    class_w = (counts.sum() / (len(labels) * counts)).to(device)  # counter class imbalance

    model = build_model(len(labels), pretrained=args.weights == "imagenet").to(device)
    crit = nn.CrossEntropyLoss(weight=class_w, label_smoothing=0.05)

    best_acc, best_state, history = -1.0, None, []
    for epoch in range(1, args.epochs + 1):
        frozen = epoch <= args.freeze_epochs
        for p in model.features.parameters():
            p.requires_grad = not frozen
        params = [p for p in model.parameters() if p.requires_grad]
        if epoch in (1, args.freeze_epochs + 1):
            opt = torch.optim.AdamW(params, lr=args.lr if frozen else args.lr / 10, weight_decay=1e-4)
            remaining = args.epochs - epoch + 1
            sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(remaining, 1))

        model.train()
        t0, run_loss, seen = time.time(), 0.0, 0
        for x, y in train_loader:
            x, y = x.to(device), y.to(device)
            opt.zero_grad()
            loss = crit(model(x), y)
            loss.backward()
            opt.step()
            run_loss += loss.item() * len(y)
            seen += len(y)
        sched.step()
        val_loss, val_acc, confusion = evaluate(model, val_loader, device, len(labels))
        history.append({"epoch": epoch, "train_loss": run_loss / seen, "val_loss": val_loss, "val_acc": val_acc})
        print(f"epoch {epoch:02d}/{args.epochs} {'(head)' if frozen else '(full)'} "
              f"train_loss={run_loss / seen:.3f} val_loss={val_loss:.3f} val_acc={val_acc:.3f} [{time.time() - t0:.0f}s]")
        if val_acc >= best_acc:
            best_acc, best_state, best_conf = val_acc, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}, confusion

    model.load_state_dict(best_state)
    model.eval().cpu()
    args.out.mkdir(parents=True, exist_ok=True)
    traced = torch.jit.trace(model, torch.randn(1, 3, 224, 224))
    traced.save(str(args.out / "model.pt"))
    (args.out / "labels.json").write_text(json.dumps({"labels": labels}, indent=2))
    per_class = {
        labels[i]: round(best_conf[i, i].item() / max(best_conf[i].sum().item(), 1), 3) for i in range(len(labels))
    }
    (args.out / "metrics.json").write_text(json.dumps({
        "best_val_acc": best_acc, "per_class_recall": per_class,
        "confusion_matrix": best_conf.tolist(), "labels": labels, "history": history,
        "train_images": len(tr_idx), "val_images": len(va_idx),
    }, indent=2))
    print(f"\nBest val acc {best_acc:.3f}. Per-class recall: {per_class}")
    print(f"Saved model to {args.out / 'model.pt'}")


if __name__ == "__main__":
    main()
