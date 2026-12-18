# CampusBid

[Workflow overview](#workflow-overview) · [Quick check](#quick-check)

CampusBid is a university auction prototype. Students can list items or services, follow auctions and bid live. University and platform administrators manage affiliations, listings and disputes.

![CampusBid landing page](docs/screenshots/campus-auctions.jpg)

## What you can try

- Run a forward, reverse, sealed-bid or Dutch auction.
- Share a private listing by invite, code or link.
- Track bids, watchlists and notifications from the student dashboard.
- Review listings and manage disputes from the administrator workspace.

React provides the interface. FastAPI serves REST and WebSocket endpoints, with MongoDB for application data and Redis for auction scheduling and shared locks.

## Run the local demo

Start Docker Desktop or another Docker Compose runtime, then run from the repository root.

```sh
docker compose up --build --wait
```

Open [the app](http://localhost:8001/), [the API health response](http://localhost:8001/api/), [dependency readiness](http://localhost:8001/api/ready), or [interactive API docs](http://localhost:8001/docs).

Compose builds the frontend from source, serves it from FastAPI and binds the app to the local machine. It loads sample accounts into a fresh demo database. Sign in as `student1@university-a.edu` or `student2@university-a.edu` with the demo password `Password123!`. Open the app in separate browser profiles to try one session as the seller and another as the bidder.

![Sign in to the local campus auction demo.](docs/screenshots/student-sign-in.jpg)

## Develop locally

Use Python 3.12, Node.js 22, and local MongoDB and Redis instances. Copy [backend/.env.example](backend/.env.example) to `backend/.env`. For a disposable local database, set `SEED_DEMO_DATA=true` to load sample accounts.

```sh
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.server:app --host 127.0.0.1 --port 8001 --reload
```

In a second terminal, copy [frontend/.env.example](frontend/.env.example) to `frontend/.env` and run:

```sh
cd frontend
npm ci
npm start
```

The development UI opens on port 3000. Use `npm run build` in `frontend/` to make a static bundle that FastAPI can serve directly. For a same-origin build, leave `REACT_APP_BACKEND_URL` empty.

## Optional services

- Razorpay sandbox checkout requires a test key ID and secret. Webhook processing requires its own signing secret. Set these locally using `backend/.env` or Compose's root `.env`.
- Email fallbacks are queued internally for a provider integration. The local flow uses demo accounts for testing without email delivery.
- Use a local demo database with these example settings. Set your own signing keys and keep demo seeding disabled for other environments.

## Repository map

| Path | Purpose |
| --- | --- |
| [backend/server.py](backend/server.py) | API routes, database operations, auction rules and scheduled jobs |
| [frontend/src](frontend/src) | Student and administrative screens |
| [scripts/seed_test_users.py](scripts/seed_test_users.py) | Optional scenario data for the local demo |
| [plan_v4.md](plan_v4.md) | Original project specification |

## Follow a campus auction

```mermaid
flowchart LR
  A["Student lists an item"] --> B["CampusBid publishes the auction"]
  B --> C["Bidder joins and submits an offer"]
  C --> D["Redis schedules the close"]
  D --> E["FastAPI records the outcome in MongoDB"]
  E --> F["Participants see the result"]
```

In the demo, one student can list a used textbook and another can place a competing offer. The auction scheduler handles the closing state independently of either browser session.

## Workflow overview

![Campus auction lifecycle](docs/workflow.svg)

1. Create a draft.
2. Publish the auction.
3. Bid as a student.
4. Close and award.

## Quick check

1. Start the local demo.
2. Sign in as the seller.
3. Create and publish a forward auction.
4. Sign in as a second student.
5. Submit a bid.
6. Close the auction as the seller.

**Expected result.** The auction changes from draft to open. The closed auction shows the winning bid.

**If the check fails.** If sign-in fails on a fresh database, check whether the demo accounts were seeded. Check API readiness before you retry.
