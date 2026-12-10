# CivicLens classifier

Fine-tunes MobileNetV3-Small (ImageNet weights) on your civic-issue photos and exports TorchScript.

## 1. Collect data
One folder per class under `ml/data/` (names from `classes.json`):
`pothole garbage water_leak streetlight fallen_tree graffiti other`
Aim for 300+ photos per class, taken like a citizen would (phone, varied light/angle). `other` should hold clean streets, people, indoor shots, selfies — it lets the model say "not a civic issue".
Good sources: public Kaggle/Roboflow datasets for potholes, garbage, fallen trees, graffiti and broken streetlights; plus photos your team takes around campus. Check each dataset's licence.

## 2. Train (from the project root)
    pip install -r ml/requirements.txt
    python -m ml.train --data ml/data --epochs 15
Writes `ml/artifacts/model.pt`, `labels.json`, `metrics.json` (per-class recall + confusion matrix — put these in your report).

## 3. Try it
    python -m ml.predict some_photo.jpg
Restart the API; `GET /api/health` should show `"model_ready": true`.

Reports below `MIN_CONFIDENCE` (default 0.55) or classed `other` go to the Citizen Services triage desk instead of a department.
