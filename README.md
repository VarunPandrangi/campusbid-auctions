# CampusBid (Runnable Setup)

This repo currently contains:
- `backend/` FastAPI API
- `frontend/build/` prebuilt React app (served by FastAPI)

## Prerequisites

- Python 3.14+
- MongoDB running locally on `mongodb://localhost:27017`
- Redis running locally on `redis://localhost:6379`

## Run the full project

From the repository root:

```powershell
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.server:app --host 127.0.0.1 --port 8001
```

Then open:
- App UI: `http://127.0.0.1:8001/`
- API docs: `http://127.0.0.1:8001/docs`

## Run with Docker Compose

From the repository root:

```powershell
docker compose up --build
```

Then open:
- App UI: `http://127.0.0.1:8001/`
- API docs: `http://127.0.0.1:8001/docs`

## Run the verified smoke suite

With the stack running:

```powershell
python backend/plan_v4_smoke.py
```

This exercises:
- login + 15-minute access-token TTL
- private invite accept/expiry rules
- bid/award/dispute workflow
- review flag/remove moderation flow
- university-admin auction moderation scope
- archive lifecycle and join-code expiry

## Key plan-v4 additions in this implementation

- Refresh-token flow with httpOnly cookie:
  - `POST /api/auth/refresh`
  - `POST /api/auth/logout`
- JWT signing supports RS256 by default (with generated fallback keys if not provided via env).
- API path compatibility for `/api/v1/*` routes (plus websocket alias `/api/v1/ws`).
- Private share-link join flow:
  - `POST /api/auctions/join/link/{share_token}`
  - `GET /api/auctions/{auction_id}/share-link`
- Invite lifecycle hardening for private auctions only and pre-open states.
- Watchlist cleanup on seller/admin cancellation.
- Review unlock timing aligned to 1 hour after award.
- Redis-backed distributed auction locks for bid/accept concurrency.
- Redis-backed durable scheduler for auction open/close, Dutch ticks, and email fallback processing.

## Notes

- Frontend source files and `package.json` are not present in this snapshot; only the built frontend bundle is included.
- The backend is configured to serve that bundle directly, including SPA route fallback.
- UI redesign is applied in `frontend/build/static/css/redesign.css` and wired from `frontend/build/index.html`.
