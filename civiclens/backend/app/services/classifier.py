"""Inference wrapper around the in-house CivicLens image classifier.

The model is trained with `python -m ml.train` and exported as TorchScript to
ml/artifacts/model.pt (+ labels.json). If those artifacts (or torch itself) are
missing we do NOT fake a prediction: we report `model_ready=False`, return a flat
distribution, and the API routes the report to the triage desk so a human decides.
"""
from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from PIL import Image

from ..config import get_settings

log = logging.getLogger("civiclens.classifier")

IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)
IMG_SIZE = 224


@dataclass
class Prediction:
    key: str
    confidence: float


@dataclass
class ClassifierResult:
    predictions: list[Prediction]  # sorted, best first
    model_name: str
    model_ready: bool


class Classifier:
    def __init__(self) -> None:
        self._lock = Lock()
        self._loaded = False
        self._model = None
        self._labels: list[str] = []
        self._torch = None
        self._version = "untrained"

    # ----- loading -----
    def _load(self) -> None:
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            self._loaded = True
            s = get_settings()
            model_path, labels_path = Path(s.model_path), Path(s.labels_path)
            if not (model_path.exists() and labels_path.exists()):
                log.warning("No trained model at %s — AI classification disabled", model_path)
                return
            try:
                import torch

                self._torch = torch
                self._labels = json.loads(labels_path.read_text())["labels"]
                self._model = torch.jit.load(str(model_path), map_location="cpu").eval()
                self._version = f"civiclens-mnv3-{int(model_path.stat().st_mtime)}"
                log.info("Loaded model %s with %d classes", self._version, len(self._labels))
            except Exception:  # noqa: BLE001 — never crash the API on a bad artifact
                log.exception("Failed to load classifier; falling back to triage mode")
                self._model = None

    @property
    def ready(self) -> bool:
        self._load()
        return self._model is not None

    @property
    def labels(self) -> list[str]:
        self._load()
        return self._labels

    # ----- inference -----
    def _preprocess(self, image_bytes: bytes):
        torch = self._torch
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        scale = 256 / min(w, h)
        img = img.resize((max(IMG_SIZE, round(w * scale)), max(IMG_SIZE, round(h * scale))), Image.BILINEAR)
        w, h = img.size
        left, top = (w - IMG_SIZE) // 2, (h - IMG_SIZE) // 2
        img = img.crop((left, top, left + IMG_SIZE, top + IMG_SIZE))
        tensor = torch.frombuffer(bytearray(img.tobytes()), dtype=torch.uint8)
        tensor = tensor.view(IMG_SIZE, IMG_SIZE, 3).permute(2, 0, 1).float() / 255.0
        mean = torch.tensor(IMAGENET_MEAN).view(3, 1, 1)
        std = torch.tensor(IMAGENET_STD).view(3, 1, 1)
        return ((tensor - mean) / std).unsqueeze(0)

    def predict(self, image_bytes: bytes, fallback_keys: list[str]) -> ClassifierResult:
        self._load()
        if self._model is None:
            n = max(len(fallback_keys), 1)
            return ClassifierResult(
                predictions=[Prediction(k, 1.0 / n) for k in fallback_keys],
                model_name="untrained",
                model_ready=False,
            )
        torch = self._torch
        with torch.inference_mode():
            logits = self._model(self._preprocess(image_bytes))
            probs = torch.softmax(logits, dim=1)[0].tolist()
        preds = sorted(
            (Prediction(label, float(p)) for label, p in zip(self._labels, probs)),
            key=lambda p: p.confidence,
            reverse=True,
        )
        return ClassifierResult(predictions=preds, model_name=self._version, model_ready=True)


classifier = Classifier()
