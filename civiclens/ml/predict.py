"""Quick CLI check: python -m ml.predict path/to/photo.jpg"""
import json
import sys
from pathlib import Path

import torch
from PIL import Image
from torchvision import transforms

ART = Path(__file__).resolve().parent / "artifacts"
tf = transforms.Compose([
    transforms.Resize(256), transforms.CenterCrop(224), transforms.ToTensor(),
    transforms.Normalize((0.485, 0.456, 0.406), (0.229, 0.224, 0.225)),
])

if __name__ == "__main__":
    labels = json.loads((ART / "labels.json").read_text())["labels"]
    model = torch.jit.load(str(ART / "model.pt")).eval()
    for path in sys.argv[1:]:
        x = tf(Image.open(path).convert("RGB")).unsqueeze(0)
        with torch.inference_mode():
            probs = torch.softmax(model(x), 1)[0]
        top = probs.argsort(descending=True)[:3]
        print(path, " | ".join(f"{labels[i]} {probs[i]:.1%}" for i in top))
