# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**CampusBid** — a multi-tenant university auction platform. Students post items for auction; buyers bid in real time. Supports 4 auction types (forward, reverse, sealed_bid, dutch), Razorpay escrow payments, WebSocket live bidding, and admin moderation.

## Development Commands

### Backend (FastAPI)

```powershell
# Install dependencies
pip install -r backend/requirements.txt

# Run dev server (hot-reload)
uvicorn backend.server:app --host 127.0.0.1 --port 8001 --reload

# Run tests
cd backend && pytest

# Lint / format
black backend/
isort backend/
flake8 backend/
mypy backend/
```

### Frontend (React)

```powershell
cd frontend
npm install
npm start          # dev server on http://localhost:3000
npm run build      # production build
npm test           # test runner
```

### Full stack with Docker

```powershell
docker compose up --build
# MongoDB + Redis + FastAPI on http://127.0.0.1:8001
# Frontend must still be run separately with npm start
```

### Seed test data

```powershell
python scripts/seed_test_users.py   # creates test users and auctions
python backend/plan_v4_smoke.py     # end-to-end smoke test (login → bid → dispute → payment)
```

## Architecture

### Backend (`backend/server.py`)

Single-file FastAPI app (~2800 lines). All routes, models, and business logic live here.

- **Auth**: JWT (RS256, HS256 fallback) with httpOnly refresh tokens in cookies. `get_current_user` dependency used on protected routes.
- **Database**: MongoDB via `motor` (async). Collections: `users`, `auctions`, `bids`, `reviews`, `disputes`, `notifications`, `invites`, `watchlist`.
- **Caching / Locks**: Redis — distributed locks for bid placement (prevents race conditions), rate limiting, and the scheduler queue.
- **Scheduler**: Custom async job queue stored in Redis. Jobs handle auction open/close transitions, Dutch price decrements, and email fallbacks. Runs on startup via `asyncio.create_task`.
- **WebSockets**: `ConnectionManager` class with room-based pub/sub. Clients join rooms like `auction:{id}` and receive live bid/status events.
- **Payments**: Razorpay — creates orders, verifies signatures, releases escrow on dispute resolution.
- **Auction lifecycle**: `open → active → closed → settled`. Dutch auctions decrement price on a timer. Sealed-bid auctions reveal all bids at close.

API prefix: `/api`. WebSocket: `/api/v1/ws/{room}`.

### Frontend (`frontend/src/`)

React 18 + React Router v6 SPA.

- **`App.js`**: top-level router, wraps everything in `AuthProvider`.
- **`context/AuthContext.js`**: global auth state, JWT stored in httpOnly cookies (via backend), exposes `user`, `login`, `logout`, `refreshToken`.
- **`lib/api.js`**: Axios instance preconfigured with `baseURL = REACT_APP_BACKEND_URL`, `withCredentials: true`, and a response interceptor that auto-refreshes on 401.
- **`lib/payments.js`**: Razorpay checkout helper.
- **`pages/`**: one file per page — `Dashboard`, `Listings`, `AuctionDetail`, `CreateAuction`, `Admin`, `Profile`, `Notifications`, `Login`, `Register`, etc.
- **`components/`**: shared UI atoms (Button, Card, Badge, Dialog from Radix UI) plus feature components (BidHistory, CountdownTimer, AuctionCard, etc.).
- **Styling**: Tailwind CSS (CSS variable theming in `tailwind.config.js`) + `redesign.css` for global overrides.

### Key environment variables

**Backend** (`backend/.env`):
- `MONGODB_URL` — MongoDB connection string
- `REDIS_URL` — Redis connection string
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` — test-mode keys
- `JWT_SECRET` — HS256 fallback secret

**Frontend** (`frontend/.env`):
- `REACT_APP_BACKEND_URL` — e.g. `http://localhost:8001`
- `REACT_APP_RAZORPAY_KEY_ID` — must match backend key

## Important Patterns

- Bid placement acquires a Redis distributed lock (`auction_lock:{id}`) to prevent concurrent race conditions — always maintain this when modifying bid logic.
- Auction state transitions are driven by the Redis scheduler, not by request-time checks. If an auction appears stuck, check the scheduler task.
- The frontend Axios interceptor in `lib/api.js` handles token refresh transparently; page-level code should not manually handle 401s.
- Radix UI headless components in `components/` are styled via Tailwind classes passed as `className` — do not add inline styles.
