# CivicLens — civic issue escalation app

Photo → in-house AI model classifies the problem → auto-routed to the responsible department → SLA timers escalate it up a 4-level ladder (Ward Officer → Department Head → Zonal Commissioner → Municipal Commissioner).

| Part | Stack |
|---|---|
| Mobile app (Android) | React + TypeScript + Vite, Tailwind v4, shadcn-style components, Framer Motion, Lucide, Recharts, **Capacitor** (native camera + GPS) |
| API | Python, FastAPI, SQLAlchemy 2, JWT auth, PostgreSQL (SQLite for quick demos) |
| AI | PyTorch MobileNetV3 transfer learning (`ml/`), served inside the API as TorchScript |

## Run the backend
    cd backend
    pip install -r requirements.txt        # add torch/torchvision for AI inference
    uvicorn app.main:app --host 0.0.0.0 --port 8000
Uses SQLite by default. For PostgreSQL set `DATABASE_URL=postgresql+psycopg://user:pass@host/db`, or run `docker compose up --build` from this folder.
First start seeds 7 departments, 7 categories and demo data. Demo logins (password `Demo@1234`): `demo@civiclens.app` (citizen), `roads@civiclens.app` (officer, also sani/water/elec/hort/enf/triage), `admin@civiclens.app`. **Set `SEED_DEMO_DATA=false` and a real `SECRET_KEY` outside demos.**
Tests: `cd backend && pytest`

## Train the AI model — required for automatic classification
See `ml/README.md`. Until `ml/artifacts/model.pt` exists the app is honest about it: the user picks the category and reports go through the triage desk.

## Run the app
Browser (dev): `cd frontend && npm install && npm run dev` (proxies to the API on :8000).

Android app:
    cd frontend
    cp .env.example .env     # set VITE_API_URL to your computer's LAN IP, e.g. http://192.168.1.10:8000
    npm run build && npx cap sync android
    npx cap open android     # Android Studio → Run on a device, or Build → Build APK
The phone and computer must be on the same network. You can also change the server address inside the app (Profile → Server) without rebuilding. Camera and location permissions are already declared.

## How escalation works
- Each department has an SLA (hours). `due_at` = created + SLA.
- A background job (every 60 s) escalates any unresolved report past its deadline one level; each higher level gets half the previous window.
- Citizens can also escalate manually (1 h cooldown); officials update status, add notes and re-route (this is how AI mistakes get corrected).
