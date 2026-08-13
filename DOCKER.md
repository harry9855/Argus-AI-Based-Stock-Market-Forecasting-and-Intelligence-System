# Running ARGUS with Docker

Complete guide from a machine with nothing installed to a working app.

**Time:** ~15 min setup, then 10-20 min for the first build.
**Disk:** ~4 GB.

---

## Step 1 — Install Docker Desktop

1. Download: **https://www.docker.com/products/docker-desktop/**
2. Run the installer, accept the defaults, restart when asked.
3. **Start Docker Desktop** and wait until the whale icon in the system tray
   stops animating. Nothing works until it does.

If the installer complains about WSL 2, open PowerShell **as Administrator**:

```powershell
wsl --install
```

Restart, start Docker Desktop again.

Verify:

```powershell
docker --version
docker compose version
```

Both should print a version. If `docker` is not recognised, Docker Desktop is
not running — start it and reopen your terminal.

---

## Step 2 — Create your configuration

Open PowerShell in `D:\argus_project\argus_v2` (the folder containing
`docker-compose.yml`):

```powershell
cd D:\argus_project\argus_v2
```

**Easy path** — run the setup script, which generates secure secrets for you:

```powershell
.\docker-setup.ps1
```

If Windows blocks the script:

```powershell
powershell -ExecutionPolicy Bypass -File .\docker-setup.ps1
```

**Manual path** — copy the template and edit it:

```powershell
copy .env.example .env
notepad .env
```

You must set two values:

| Variable | What to put |
|---|---|
| `POSTGRES_PASSWORD` | Any long random string |
| `JWT_SECRET_KEY` | A genuinely random 48+ character string |

Generate the JWT key (Python installed):

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Or in PowerShell without Python:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 60 | % {[char]$_})
```

> The backend **refuses to start** if `JWT_SECRET_KEY` is left as the
> placeholder. That is deliberate — a known signing key lets anyone forge a
> login for any account.

---

## Step 3 — Build and start

```powershell
docker compose up --build
```

The first build downloads base images and compiles Python packages — **10 to 20
minutes** is normal. Later starts take seconds.

You are ready when the log shows:

```
argus-postgres  | database system is ready to accept connections
argus-backend   | INFO:     Uvicorn running on http://0.0.0.0:8000
argus-frontend  | ✓ Ready in ...
```

| Service | URL |
|---|---|
| App | http://localhost:3000 |
| API docs | http://localhost:8000/docs |
| Health | http://localhost:8000/health |

---

## Step 4 — Create your account

1. Open **http://localhost:3000**
2. You will see a sign-in screen (Docker enables authentication by default).
3. Click **Create account** and register.

**The first account you create becomes the administrator.** Only that account
can trigger model retraining or read the audit log.

Once your accounts exist, close registration by setting `ALLOW_REGISTRATION=false`
in `.env` and running `docker compose up -d`.

---

## Step 5 — Prepare models (recommended)

Fresh install has no trained models, so the first prediction for each symbol
takes 30-60 seconds. Pre-train them:

```powershell
docker compose exec backend python scripts/prepare_demo.py --symbols RELIANCE,TCS,INFY,HDFCBANK,ITC --horizons 1M,3M
```

Takes 20-30 minutes. Leave it running. Verify:

```powershell
docker compose exec backend python scripts/prepare_demo.py --check
```

---

## Daily use

```powershell
docker compose up -d            # start in background
docker compose logs -f          # watch logs (Ctrl+C stops watching, not the app)
docker compose logs -f backend  # one service only
docker compose ps               # what is running
docker compose stop             # stop, keep data
docker compose down             # stop and remove containers, keep data
docker compose up --build       # rebuild after changing code
```

**Deletes all data — accounts, portfolios, trained models:**

```powershell
docker compose down -v
```

---

## The chatbot (optional)

Ollama runs on **your machine**, not in a container — it is a multi-gigabyte
model server that belongs where it can use your GPU.

1. Install from **https://ollama.com/download**
2. Pull the models:

```powershell
ollama pull qwen2.5:3b
ollama pull nomic-embed-text
```

3. Leave Ollama running. The compose file already points the backend at
   `host.docker.internal:11434`.

Without Ollama every other page works normally; the chatbot falls back to
deterministic summaries rather than failing.

---

## Troubleshooting

**"docker: command not found" / "Cannot connect to the Docker daemon"**
Docker Desktop is not running. Start it, wait for the whale to settle, reopen
your terminal.

**"JWT_SECRET_KEY must be set in .env"**
Compose could not find `.env`, or the key is still the placeholder. Confirm
`.env` sits in the **same folder** as `docker-compose.yml`:

```powershell
cd D:\argus_project\argus_v2
dir .env
```

**Port 3000 or 8000 already in use**
Something else is using it. Either stop it, or edit the `ports:` lines in
`docker-compose.yml` (e.g. `"3001:3000"`) and set `NEXT_PUBLIC_API_URL` to match.

**Backend restarts in a loop**

```powershell
docker compose logs backend --tail 50
```

Usually a bad `DATABASE_URL` or a missing `JWT_SECRET_KEY`.

**Frontend build fails**
Build just the frontend to see the error clearly:

```powershell
docker compose build frontend --progress=plain
```

Fallback — run the frontend outside Docker while keeping the rest containerised:

```powershell
docker compose up -d postgres redis backend
cd argus_v2
npm install
npm run dev
```

**Predictions are slow**
Expected on first request per symbol — a model is being trained. Run
`prepare_demo.py` (Step 5). Results cache for 6 hours.

**A stock returns "NO_MODEL"**
Not a bug. ARGUS declines to predict when a symbol cannot produce a balanced
bullish/bearish training set at its fixed label threshold. The panel explains
which condition failed.

**Dashboard cards are empty**
Also not a bug. Global markets, sector performance and the portfolio growth
chart have no backend yet. Fabricated placeholder values were removed
deliberately — an honest gap beats a convincing invention.

**"429 Too Many Requests"**
Rate limiting is working: 10/min on auth, 20/min on predictions. Adjust in
`.env` if needed.

**Out of disk space**

```powershell
docker system prune -a
```

---

## What I could not verify

I could not complete a full production Next.js build in my sandbox — the
environment kills long-running processes before it finishes. So:

- **Backend image:** every Python module compiles, all 341 tests pass, and
  `alembic upgrade head` was verified against a fresh database.
- **Frontend image:** `tsc --noEmit` passes cleanly, and ESLint is set not to
  block the build. But the full `next build` inside Docker is untested.

If the frontend image fails, use the fallback above (backend in Docker,
frontend via `npm run dev`) and send me the error — it will almost certainly be
a small fix.

---

## Files involved

```
argus_v2/
├── docker-compose.yml            four services: postgres, redis, backend, frontend
├── .env                          your secrets (created by you, never committed)
├── .env.example                  template
├── docker-setup.ps1              generates .env with secure secrets
├── argus_backend/
│   ├── Dockerfile                multi-stage Python image, runs as non-root
│   ├── .dockerignore
│   ├── requirements.txt          what goes in the image
│   └── requirements-optional.txt heavyweight extras, NOT in the image
└── argus_v2/
    ├── Dockerfile                multi-stage Next.js image, runs as non-root
    └── .dockerignore
```

**What is deliberately not in the image:** TensorFlow, PyTorch, transformers and
chromadb — roughly 3-4 GB combined. Every one is optional at its import site, so
ARGUS runs fully without them and reports the reduced capability. Predictions,
backtesting, SHAP, options analytics and authentication all work as normal.
Install locally from `requirements-optional.txt` if you want FinBERT sentiment
or the RAG vector store.
