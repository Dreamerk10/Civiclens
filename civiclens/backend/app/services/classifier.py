"""Inference wrapper around the in-house CivicLens image classifier.

Train with `python -m ml.train`; it writes backend/model/model.onnx + labels.json.
Inference uses onnxruntime (tiny, no PyTorch needed), so it fits on free hosting.

If the model files are missing we do NOT fake a prediction: we report `model_ready=False`,
return a flat distribution, and the API routes the report to the triage desk.
"""
from __future__ import annotations

import io
import json
import logging
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

import numpy as np
from PIL import Image

from ..config import get_settings

log = logging.getLogger("civiclens.classifier")

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32).reshape(1, 1, 3)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32).reshape(1, 1, 3)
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
        self._session = None
        self._labels: list[str] = []
        self._version = "untrained"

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
                import onnxruntime as ort

                self._labels = json.loads(labels_path.read_text())["labels"]
                self._session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
                self._version = f"civiclens-mnv3-{int(model_path.stat().st_mtime)}"
                log.info("Loaded model %s with %d classes", self._version, len(self._labels))
            except Exception:  # noqa: BLE001 — never crash the API on a bad artifact
                log.exception("Failed to load classifier; falling back to triage mode")
                self._session = None

    @property
    def ready(self) -> bool:
        self._load()
        return self._session is not None

    @property
    def labels(self) -> list[str]:
        self._load()
        return self._labels

    @staticmethod
    def _preprocess(image_bytes: bytes) -> np.ndarray:
        # Mirrors ml/train.py validation transform: resize short side to 256, center-crop 224, ImageNet normalise.
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        w, h = img.size
        scale = 256 / min(w, h)
        img = img.resize((max(IMG_SIZE, round(w * scale)), max(IMG_SIZE, round(h * scale))), Image.BILINEAR)
        w, h = img.size
        left, top = (w - IMG_SIZE) // 2, (h - IMG_SIZE) // 2
        img = img.crop((left, top, left + IMG_SIZE, top + IMG_SIZE))
        arr = (np.asarray(img, dtype=np.float32) / 255.0 - MEAN) / STD
        return arr.transpose(2, 0, 1)[None].astype(np.float32)

    def predict(self, image_bytes: bytes, fallback_keys: list[str]) -> ClassifierResult:
        self._load()
        if self._session is None:
            n = max(len(fallback_keys), 1)
            return ClassifierResult([Prediction(k, 1.0 / n) for k in fallback_keys], "untrained", False)
        logits = self._session.run(None, {"input": self._preprocess(image_bytes)})[0][0]
        e = np.exp(logits - logits.max())
        probs = (e / e.sum()).tolist()
        preds = sorted((Prediction(l, float(p)) for l, p in zip(self._labels, probs)), key=lambda p: p.confidence, reverse=True)
        return ClassifierResult(preds, self._version, True)


classifier = Classifier()
