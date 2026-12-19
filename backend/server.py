from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, FileResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.staticfiles import StaticFiles

from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import redis.asyncio as redis_async
from redis.exceptions import RedisError
from pymongo.errors import PyMongoError
import bcrypt
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any, Tuple
from datetime import datetime, timezone, timedelta
from pathlib import Path
from cryptography.fernet import Fernet
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
import asyncio
import base64
import hashlib
import hmac
import jwt
import logging
import os
import json

import random
import re
import secrets
import string
import uuid

ROOT_DIR = Path(__file__).parent
FRONTEND_BUILD_DIR = ROOT_DIR.parent / "frontend" / "build"
load_dotenv(ROOT_DIR / ".env")

mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ.get("DB_NAME", "auction_portal")]

app = FastAPI(title="CampusBid Auction API", version="4.0")
api_router = APIRouter(prefix="/api")
security = HTTPBearer(auto_error=False)
JWT_SECRET = os.environ.get("JWT_SECRET", "campusbid-dev-secret-change-before-production")
JWT_ALG = os.environ.get("JWT_ALG", "RS256").upper()
ACCESS_TTL_MINUTES = int(os.environ.get("ACCESS_TOKEN_MINUTES", "15"))
REFRESH_TTL_DAYS = int(os.environ.get("REFRESH_TOKEN_DAYS", "30"))
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() == "true"
JWT_PRIVATE_KEY = os.environ.get("JWT_PRIVATE_KEY", "")
JWT_PUBLIC_KEY = os.environ.get("JWT_PUBLIC_KEY", "")

if JWT_ALG == "RS256":
    if not JWT_PRIVATE_KEY or not JWT_PUBLIC_KEY:
        generated_private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        JWT_PRIVATE_KEY = generated_private.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        ).decode()
        JWT_PUBLIC_KEY = generated_private.public_key().public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode()
    JWT_SIGN_KEY = JWT_PRIVATE_KEY
    JWT_VERIFY_KEY = JWT_PUBLIC_KEY
else:
    JWT_ALG = "HS256"
    JWT_SIGN_KEY = JWT_SECRET
    JWT_VERIFY_KEY = JWT_SECRET
FERNET_KEY = base64.urlsafe_b64encode(hashlib.sha256(JWT_SECRET.encode()).digest())
fernet = Fernet(FERNET_KEY)
LISTING_CACHE: Dict[str, Dict[str, Any]] = {}
LISTING_CACHE_TTL_SECONDS = 300

# ── Razorpay (test mode by default) ──
RAZORPAY_KEY_ID = os.environ.get("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.environ.get("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")
razorpay_client = None
if RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET:
    try:
        import razorpay  # type: ignore
        razorpay_client = razorpay.Client(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET))
    except Exception as exc:  # pragma: no cover
        logging.getLogger(__name__).warning("Razorpay client init failed: %s", exc)
        razorpay_client = None


AUCTION_LOCKS: Dict[str, asyncio.Lock] = {}
RATE_BUCKET: Dict[str, List[datetime]] = {}
RATE_LIMIT_PER_MIN = int(os.environ.get("RATE_LIMIT_PER_MIN", "100000"))
AUTH_RATE_LIMIT_PER_MIN = int(os.environ.get("AUTH_RATE_LIMIT_PER_MIN", "100000"))
REDIS_URL = os.environ.get("REDIS_URL", "redis://localhost:6379/0")
REDIS_LOCK_TTL_MS = 3000
REDIS_SCHEDULER_KEY = "campusbid:scheduler:zset"
SCHEDULER_POLL_SECONDS = float(os.environ.get("SCHEDULER_POLL_SECONDS", "0.5"))
SCHEDULER_BATCH_SIZE = int(os.environ.get("SCHEDULER_BATCH_SIZE", "50"))
redis_client: Optional[redis_async.Redis] = None
scheduler_task: Optional[asyncio.Task] = None


class RealtimeManager:
    """Native WebSocket room manager using plan_v4 Socket.IO-style room names."""

    def __init__(self):
        self.rooms: Dict[str, set[WebSocket]] = {}
        self.socket_rooms: Dict[WebSocket, set[str]] = {}
        self.socket_users: Dict[WebSocket, str] = {}

    async def connect(self, websocket: WebSocket, user_id: str):
        await websocket.accept()
        self.socket_rooms[websocket] = set()
        self.socket_users[websocket] = user_id
        await self.join(websocket, f"user:{user_id}")

    async def join(self, websocket: WebSocket, room: str):
        self.rooms.setdefault(room, set()).add(websocket)
        self.socket_rooms.setdefault(websocket, set()).add(room)

    async def leave(self, websocket: WebSocket, room: str):
        if room in self.rooms:
            self.rooms[room].discard(websocket)
            if not self.rooms[room]:
                self.rooms.pop(room, None)
        if websocket in self.socket_rooms:
            self.socket_rooms[websocket].discard(room)

    async def disconnect(self, websocket: WebSocket):
        for room in list(self.socket_rooms.get(websocket, set())):
            await self.leave(websocket, room)
        self.socket_rooms.pop(websocket, None)
        self.socket_users.pop(websocket, None)

    async def emit_room(self, room: str, payload: Dict[str, Any]):
        stale = []
        for websocket in list(self.rooms.get(room, set())):
            try:
                await websocket.send_json(serialize(payload))
            except Exception:
                stale.append(websocket)
        for websocket in stale:
            await self.disconnect(websocket)

    async def emit_user(self, user_id: str, payload: Dict[str, Any]):
        await self.emit_room(f"user:{user_id}", payload)

    async def emit_all(self, payload: Dict[str, Any]):
        stale = []
        for websocket in list(self.socket_rooms.keys()):
            try:
                await websocket.send_json(serialize(payload))
            except Exception:
                stale.append(websocket)
        for websocket in stale:
            await self.disconnect(websocket)


ws_manager = RealtimeManager()


logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(levelname)s - %(message)s")
logger = logging.getLogger("campusbid")

CATEGORIES = {"textbooks", "electronics", "services", "collectibles", "clothing", "furniture", "sports", "other"}
AUCTION_TYPES = {"forward", "reverse", "sealed_bid", "dutch"}
VISIBILITIES = {"public", "university", "private"}
ACTIVE_STATUSES = {"OPEN", "EXTENDED"}
TERMINAL_STATUSES = {"AWARDED", "FAILED", "CANCELLED", "ARCHIVED"}

SCHEDULED_JOB_TYPES = {"auction_open", "auction_close", "dutch_tick", "email_fallback"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def ensure_utc(dt: datetime) -> datetime:
    """Ensure datetime is timezone-aware (UTC)"""
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def redis_enabled() -> bool:
    return redis_client is not None


def epoch_seconds(dt: datetime) -> float:
    return ensure_utc(dt).timestamp()


def scheduler_member(job_type: str, payload_id: str) -> str:
    return f"{job_type}:{payload_id}"


def scheduler_data_key(member: str) -> str:
    return f"campusbid:scheduler:job:{member}"


async def schedule_job(job_type: str, payload_id: str, run_at: datetime, payload: Optional[Dict[str, Any]] = None):
    if job_type not in SCHEDULED_JOB_TYPES:
        raise ValueError(f"Unsupported scheduler job type: {job_type}")
    if not redis_enabled():
        return
    member = scheduler_member(job_type, payload_id)
    data = {"job_type": job_type, "payload_id": payload_id, "payload": payload or {}, "run_at": run_at.isoformat()}
    await redis_client.set(scheduler_data_key(member), json.dumps(serialize(data)))
    await redis_client.zadd(REDIS_SCHEDULER_KEY, {member: epoch_seconds(run_at)})


async def cancel_job(job_type: str, payload_id: str):
    if not redis_enabled():
        return
    member = scheduler_member(job_type, payload_id)
    await redis_client.zrem(REDIS_SCHEDULER_KEY, member)
    await redis_client.delete(scheduler_data_key(member))


async def clear_auction_schedule(auction_id: str):
    await cancel_job("auction_open", auction_id)
    await cancel_job("auction_close", auction_id)
    await cancel_job("dutch_tick", auction_id)


async def schedule_email_fallback_job():
    await schedule_job("email_fallback", "global", now_utc() + timedelta(seconds=30), {})


async def schedule_for_auction(auction: Dict[str, Any]):
    if not auction:
        return
    auction_id = auction.get("id")
    if not auction_id:
        return
    await clear_auction_schedule(auction_id)
    status = auction.get("status")
    if status == "PUBLISHED" and auction.get("start_time"):
        await schedule_job("auction_open", auction_id, ensure_utc(auction["start_time"]), {"auction_id": auction_id})
    if status in ["PUBLISHED", "OPEN", "EXTENDED"] and auction.get("end_time"):
        await schedule_job("auction_close", auction_id, ensure_utc(auction["end_time"]), {"auction_id": auction_id})
    if auction.get("auction_type") == "dutch" and status in ACTIVE_STATUSES:
        tick_at = auction.get("next_decrement_at")
        if not tick_at:
            interval = max(1, int(auction.get("decrement_interval_seconds") or 60))
            tick_at = now_utc() + timedelta(seconds=interval)
        await schedule_job("dutch_tick", auction_id, ensure_utc(tick_at), {"auction_id": auction_id})


async def bootstrap_scheduler_jobs():
    if not redis_enabled():
        return
    auctions = await db.auctions.find({"status": {"$in": ["PUBLISHED", "OPEN", "EXTENDED"]}}, {"_id": 0}).to_list(5000)
    for auction in auctions:
        await schedule_for_auction(auction)
    await schedule_email_fallback_job()


async def acquire_distributed_lock(lock_name: str, wait_ms: int = 500, lock_ttl_ms: int = REDIS_LOCK_TTL_MS) -> Optional[str]:
    if not redis_enabled():
        return None
    token = secrets.token_urlsafe(16)
    deadline = now_utc() + timedelta(milliseconds=wait_ms)
    redis_key = f"campusbid:lock:{lock_name}"
    while now_utc() <= deadline:
        acquired = await redis_client.set(redis_key, token, nx=True, px=lock_ttl_ms)
        if acquired:
            return token
        await asyncio.sleep(0.03)
    return None


async def release_distributed_lock(lock_name: str, token: str):
    if not redis_enabled():
        return
    redis_key = f"campusbid:lock:{lock_name}"
    script = """
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end
"""
    try:
        await redis_client.eval(script, 1, redis_key, token)
    except Exception:
        logger.exception("failed to release distributed lock for %s", lock_name)


async def acquire_auction_processing_lock(auction_id: str, wait_ms: int = 500) -> Dict[str, Any]:
    token = await acquire_distributed_lock(f"auction:{auction_id}", wait_ms=wait_ms)
    if token:
        return {"mode": "redis", "auction_id": auction_id, "token": token}
    if redis_enabled():
        raise HTTPException(status_code=503, detail="Please try again â€” another bid is being processed")
    lock = AUCTION_LOCKS.setdefault(auction_id, asyncio.Lock())
    if lock.locked():
        try:
            await asyncio.wait_for(lock.acquire(), timeout=wait_ms / 1000.0)
        except asyncio.TimeoutError:
            raise HTTPException(status_code=503, detail="Please try again â€” another bid is being processed")
    else:
        await lock.acquire()
    return {"mode": "local", "lock": lock}


async def release_auction_processing_lock(lock_handle: Dict[str, Any]):
    if lock_handle.get("mode") == "redis":
        await release_distributed_lock(f"auction:{lock_handle.get('auction_id')}", lock_handle.get("token"))
        return
    lock = lock_handle.get("lock")
    if lock and lock.locked():
        lock.release()


async def execute_scheduled_job(member: str, payload: Optional[Dict[str, Any]] = None):
    if ":" not in member:
        return
    job_type, payload_id = member.split(":", 1)
    if job_type not in SCHEDULED_JOB_TYPES:
        return
    payload = payload or {}
    if job_type == "auction_open":
        auction = await db.auctions.find_one({"id": payload_id}, {"_id": 0})
        if auction:
            await refresh_auction_state(auction)
            updated = await db.auctions.find_one({"id": payload_id}, {"_id": 0})
            if updated:
                await schedule_for_auction(updated)
    elif job_type == "auction_close":
        auction = await db.auctions.find_one({"id": payload_id}, {"_id": 0})
        if not auction:
            return
        if auction.get("status") in ["PUBLISHED", "OPEN", "EXTENDED"] and auction.get("end_time") and ensure_utc(auction["end_time"]) > now_utc():
            await schedule_job("auction_close", payload_id, ensure_utc(auction["end_time"]), {"auction_id": payload_id})
            return
        await close_auction(payload_id, actor_id="scheduler")
    elif job_type == "dutch_tick":
        auction = await db.auctions.find_one({"id": payload_id}, {"_id": 0})
        if not auction or auction.get("auction_type") != "dutch" or auction.get("status") not in ACTIVE_STATUSES:
            return
        await tick_dutch(auction)
        updated = await db.auctions.find_one({"id": payload_id}, {"_id": 0})
        if updated and updated.get("status") in ACTIVE_STATUSES:
            await schedule_for_auction(updated)
    elif job_type == "email_fallback":
        await process_email_fallbacks()
        await schedule_email_fallback_job()


async def scheduler_loop():
    while True:
        try:
            if not redis_enabled():
                await asyncio.sleep(1.0)
                continue
            due_members = await redis_client.zrangebyscore(
                REDIS_SCHEDULER_KEY,
                min=-1,
                max=epoch_seconds(now_utc()),
                start=0,
                num=SCHEDULER_BATCH_SIZE,
            )
            if not due_members:
                await asyncio.sleep(SCHEDULER_POLL_SECONDS)
                continue
            for raw_member in due_members:
                member = raw_member.decode() if isinstance(raw_member, bytes) else str(raw_member)
                run_lock_key = f"campusbid:scheduler:runlock:{member}"
                claimed = await redis_client.set(run_lock_key, secrets.token_urlsafe(8), nx=True, ex=20)
                if not claimed:
                    continue
                job_data_raw = None
                try:
                    job_data_raw = await redis_client.get(scheduler_data_key(member))
                    job_payload: Dict[str, Any] = {}
                    if job_data_raw:
                        try:
                            parsed = json.loads(job_data_raw)
                            job_payload = parsed.get("payload", {})
                        except Exception:
                            job_payload = {}
                    await redis_client.zrem(REDIS_SCHEDULER_KEY, member)
                    await redis_client.delete(scheduler_data_key(member))
                    await execute_scheduled_job(member, job_payload)
                except Exception:
                    logger.exception("scheduler job failed: %s", member)
                    await redis_client.zadd(REDIS_SCHEDULER_KEY, {member: epoch_seconds(now_utc() + timedelta(seconds=2))})
                    if job_data_raw:
                        await redis_client.set(scheduler_data_key(member), job_data_raw)
                finally:
                    await redis_client.delete(run_lock_key)
            await asyncio.sleep(0)
        except asyncio.CancelledError:
            break
        except Exception:
            logger.exception("scheduler loop failure")
            await asyncio.sleep(1.0)



def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))
    except Exception:
        return False


def new_id() -> str:
    return str(uuid.uuid4())


_DANGEROUS_TAG_RE = re.compile(
    r"<\s*(script|style|iframe|object|embed|noscript|svg)\b[^>]*>.*?<\s*/\s*\1\s*>",
    flags=re.IGNORECASE | re.DOTALL,
)
_OPEN_DANGEROUS_TAG_RE = re.compile(
    r"<\s*(script|style|iframe|object|embed|noscript|svg)\b[^>]*>.*",
    flags=re.IGNORECASE | re.DOTALL,
)


def strip_html(value: Any) -> Any:
    if not isinstance(value, str):
        return value
    # Drop dangerous tags WITH their inner content first, before the generic tag
    # stripper turns "<script>alert(1)</script>" into "alert(1)".
    cleaned = _DANGEROUS_TAG_RE.sub("", value)
    cleaned = _OPEN_DANGEROUS_TAG_RE.sub("", cleaned)
    cleaned = re.sub(r"<[^>]*>", "", cleaned)
    return cleaned.strip()


def clean_doc(data: Dict[str, Any]) -> Dict[str, Any]:
    return {k: strip_html(v) for k, v in data.items()}


def code() -> str:
    return "AUC-" + "".join(random.choice(string.ascii_uppercase + string.digits) for _ in range(4))


def serialize(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, list):
        return [serialize(v) for v in value]
    if isinstance(value, dict):
        return {k: serialize(v) for k, v in value.items() if k != "_id"}
    return value


def make_cursor(sort_value: Any, auction_id: str) -> str:
    raw = json.dumps({"sort_value": serialize(sort_value), "id": auction_id}, default=str).encode()
    return base64.urlsafe_b64encode(raw).decode()


def parse_cursor(cursor: str) -> Optional[Dict[str, Any]]:
    if not cursor:
        return None
    try:
        return json.loads(base64.urlsafe_b64decode(cursor.encode()).decode())
    except Exception:
        return None


def invalidate_listing_cache():
    LISTING_CACHE.clear()


def cache_get(key: str) -> Optional[Any]:
    row = LISTING_CACHE.get(key)
    if not row:
        return None
    if row["expires_at"] <= now_utc():
        LISTING_CACHE.pop(key, None)
        return None
    return row["value"]


def cache_set(key: str, value: Any):
    LISTING_CACHE[key] = {"value": value, "expires_at": now_utc() + timedelta(seconds=LISTING_CACHE_TTL_SECONDS)}


def sort_value_for(auction: Dict[str, Any], sort: str) -> Any:
    if sort == "newest":
        return auction.get("created_at") or now_utc()
    if sort in ["price_low", "price_high"]:
        # Sort sealed bids by their public (starting) price so the running high
        # bid amount can't be inferred from sort order.
        if auction.get("auction_type") == "sealed_bid" and auction.get("status") in ACTIVE_STATUSES:
            return float(auction.get("starting_price", 0))
        return float(auction.get("current_price", 0))
    if sort == "active":
        return int(auction.get("bid_count", 0) or 0)
    return auction.get("end_time") or now_utc() + timedelta(days=999)



def public_user(user: Dict[str, Any]) -> Dict[str, Any]:
    if user.get("account_status") == "DELETED":
        return {"id": user.get("id"), "email": None, "display_name": "[Deleted User]", "profile_picture": "", "role": "deleted", "verified": False, "tenant_id": None, "university_name": None, "suspended": True, "completed_auctions": user.get("completed_auctions", 0), "account_status": "DELETED", "rating_avg": user.get("rating_avg", 0), "rating_count": user.get("rating_count", 0)}
    safe = {k: user.get(k) for k in ["id", "email", "display_name", "profile_picture", "role", "verified", "tenant_id", "university_name", "suspended", "completed_auctions", "account_status", "manual_affiliation_status"]}
    safe["rating_avg"] = user.get("rating_avg", 0)
    safe["rating_count"] = user.get("rating_count", 0)
    return serialize(safe)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def make_token(user: Dict[str, Any], minutes: int, token_type: str, jti: Optional[str] = None) -> str:
    payload = {"sub": user["id"], "email": user["email"], "role": user.get("role", "student"), "typ": token_type, "exp": now_utc() + timedelta(minutes=minutes)}
    if jti:
        payload["jti"] = jti
    return jwt.encode(payload, JWT_SIGN_KEY, algorithm=JWT_ALG)


async def get_current_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Dict[str, Any]:
    if not credentials:
        raise HTTPException(status_code=401, detail="Unauthorized")
    try:
        payload = jwt.decode(credentials.credentials, JWT_VERIFY_KEY, algorithms=[JWT_ALG])
    except Exception:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if payload.get("typ") not in [None, "access"]:
        raise HTTPException(status_code=401, detail="Unauthorized")
    user = await db.users.find_one({"id": payload.get("sub")}, {"_id": 0})
    if not user or user.get("account_status") in ["PENDING_DELETION", "DELETED"]:
        raise HTTPException(status_code=401, detail="Unauthorized")
    if user.get("suspended"):
        raise HTTPException(status_code=403, detail="Account suspended")
    return user


async def optional_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(security)) -> Optional[Dict[str, Any]]:
    if not credentials:
        return None
    try:
        return await get_current_user(credentials)
    except Exception:
        return None


def require_verified(user: Dict[str, Any]):
    if not user.get("verified"):
        raise HTTPException(status_code=403, detail="Please verify your email before bidding")


def require_admin(user: Dict[str, Any]):
    if user.get("role") != "platform_admin":
        raise HTTPException(status_code=403, detail="Platform admin role required")


def require_admin_or_uni(user: Dict[str, Any]):
    if user.get("role") not in ["platform_admin", "university_admin"]:
        raise HTTPException(status_code=403, detail="Admin role required")


async def rate_limit(request: Request, group: str = "default", limit: int = 80, window_seconds: int = 60):
    client_ip = request.headers.get("x-forwarded-for", "").split(",")[0].strip() or request.headers.get("x-real-ip") or request.client.host
    key = f"{client_ip}:{group}"
    threshold = now_utc() - timedelta(seconds=window_seconds)
    RATE_BUCKET[key] = [t for t in RATE_BUCKET.get(key, []) if t > threshold]
    if len(RATE_BUCKET[key]) >= limit:
        raise HTTPException(status_code=429, detail="Too many requests")
    RATE_BUCKET[key].append(now_utc())


@app.middleware("http")
async def api_rate_limit_middleware(request: Request, call_next):
    limit_value = str(RATE_LIMIT_PER_MIN)
    try:
        # Backward-compatible alias for plan paths that reference /api/v1/*
        if request.scope.get("path", "").startswith("/api/v1/"):
            request.scope["path"] = request.scope["path"].replace("/api/v1/", "/api/", 1)
        elif request.scope.get("path") == "/api/v1":
            request.scope["path"] = "/api"
        path_for_limits = request.scope.get("path", request.url.path)
        if path_for_limits.startswith("/api"):
            group = "auth" if "/auth/" in path_for_limits else "api"
            effective_limit = AUTH_RATE_LIMIT_PER_MIN if group == "auth" else RATE_LIMIT_PER_MIN
            await rate_limit(request, group, limit=effective_limit, window_seconds=60)
        response = await call_next(request)
    except HTTPException as exc:
        response = JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
    response.headers["X-RateLimit-Limit"] = limit_value
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return response



async def audit(action: str, actor_id: Optional[str], entity_type: str, entity_id: str, details: Optional[Dict[str, Any]] = None):
    await db.audit_log.insert_one({"id": new_id(), "action": action, "actor_id": actor_id, "entity_type": entity_type, "entity_id": entity_id, "details": details or {}, "timestamp": now_utc()})


async def notify(user_id: str, title: str, message: str, auction_id: Optional[str] = None, priority: str = "normal"):
    if not user_id:
        return
    high_priority_email = priority == "high" or title in ["You won an auction", "Auction failed", "Account suspended", "Password reset", "Email verification"]
    doc = {
        "id": new_id(),
        "user_id": user_id,
        "title": title,
        "message": message,
        "auction_id": auction_id,
        "priority": priority,
        "read": False,
        "created_at": now_utc(),
        "email_due_at": now_utc() + timedelta(minutes=5) if high_priority_email else None,
        "email_status": "pending" if high_priority_email else "not_required",
    }
    await db.notifications.insert_one(doc)
    await ws_manager.emit_user(user_id, {"type": "notification", "notification": doc, "unread_increment": 1})


async def process_email_fallbacks():
    due = await db.notifications.find({"email_status": "pending", "email_due_at": {"$lte": now_utc()}, "read": False}, {"_id": 0}).to_list(200)
    for notification in due:
        user = await db.users.find_one({"id": notification["user_id"]}, {"_id": 0, "email": 1})
        await db.email_outbox.insert_one({
            "id": new_id(),
            "to": user.get("email") if user else "[Deleted User]",
            "notification_id": notification["id"],
            "subject": notification["title"],
            "body": notification["message"],
            "status": "queued_internal_tbd_provider",
            "created_at": now_utc(),
        })
        await db.notifications.update_one({"id": notification["id"]}, {"$set": {"email_status": "queued", "email_queued_at": now_utc()}})
    await db.notifications.update_many({"email_status": "pending", "read": True}, {"$set": {"email_status": "cancelled_read_in_app"}})
    return len(due)


async def create_seed_data():
    if await db.users.count_documents({}) > 0:
        return
    tenant_a = {"id": new_id(), "name": "University A", "domain": "university-a.edu", "created_at": now_utc()}
    tenant_b = {"id": new_id(), "name": "University B", "domain": "university-b.edu", "created_at": now_utc()}
    await db.tenants.insert_many([tenant_a, tenant_b])
    accounts = [
        ("admin@auctionportal.test", "Platform Admin", "platform_admin", None, None, True),
        ("uniadmin1@university-a.edu", "University A Admin", "university_admin", tenant_a["id"], tenant_a["name"], True),
        ("uniadmin2@university-b.edu", "University B Admin", "university_admin", tenant_b["id"], tenant_b["name"], True),
        ("student1@university-a.edu", "Riya Seller", "student", tenant_a["id"], tenant_a["name"], True),
        ("student2@university-a.edu", "Aditya Bidder", "student", tenant_a["id"], tenant_a["name"], True),
        ("student3@university-b.edu", "Priya Bidder", "student", tenant_b["id"], tenant_b["name"], True),
        ("student4@university-b.edu", "Karan Services", "student", tenant_b["id"], tenant_b["name"], True),
        ("student5@gmail.com", "Unaffiliated Student", "student", None, None, True),
        ("student6@gmail.com", "Second Unaffiliated Student", "student", None, None, True),
        ("unverified@gmail.com", "Unverified Student", "unverified", None, None, False),
        ("suspended@university-a.edu", "Suspended Student", "student", tenant_a["id"], tenant_a["name"], True),
    ]
    docs = []
    for email, name, role, tenant_id, university, verified in accounts:
        docs.append({"id": new_id(), "email": email.lower(), "password_hash": hash_password("Password123!"), "display_name": name, "profile_picture": "", "role": role, "verified": verified, "verification_token": secrets.token_urlsafe(16), "reset_token": None, "tenant_id": tenant_id, "university_name": university, "suspended": email.startswith("suspended"), "completed_auctions": 0, "rating_avg": 0, "rating_count": 0, "account_status": "ACTIVE", "created_at": now_utc()})
    await db.users.insert_many(docs)
    await audit("SEED_TEST_ACCOUNTS", None, "system", "seed", {"accounts": [a[0] for a in accounts]})


async def ensure_indexes():
    await db.users.create_index("email", unique=True)
    await db.tenants.create_index("domain", unique=True)
    await db.auctions.create_index("id", unique=True)
    await db.auctions.create_index("code", unique=True)
    await db.auctions.create_index([("status", 1), ("end_time", 1)])
    await db.auctions.create_index([("tenant_id", 1), ("visibility", 1)])
    await db.bids.create_index([("auction_id", 1), ("bidder_id", 1)])
    await db.notifications.create_index([("user_id", 1), ("read", 1)])
    await db.reviews.create_index([("auction_id", 1), ("reviewer_id", 1), ("reviewee_id", 1)], unique=True)
    await db.reviews.create_index([("tenant_id", 1), ("flagged", 1)])
    await db.disputes.create_index([("auction_id", 1), ("reporter_id", 1)], unique=True)
    await db.disputes.create_index([("status", 1), ("tenant_id", 1), ("created_at", -1)])


async def expire_pending_invites(auction_id: str):
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0, "invitees": 1})
    if not auction:
        return
    expired_user_ids = [invite["user_id"] for invite in auction.get("invitees", []) if invite.get("status") == "Pending" and invite.get("user_id")]
    update_doc: Dict[str, Any] = {"$set": {"invitees.$[pending].status": "Expired", "invitees.$[pending].responded_at": now_utc()}}
    if expired_user_ids:
        update_doc["$pullAll"] = {"invited_user_ids": expired_user_ids}
    await db.auctions.update_one(
        {"id": auction_id},
        update_doc,
        array_filters=[{"pending.status": "Pending"}],
    )



async def process_due_account_deletions():
    cutoff = now_utc() - timedelta(days=30)
    due_users = await db.users.find({"account_status": "PENDING_DELETION", "deletion_requested_at": {"$lte": cutoff}}, {"_id": 0}).to_list(100)
    for target in due_users:
        placeholder_email = f"deleted-{target['id']}@deleted.local"
        await db.users.update_one(
            {"id": target["id"]},
            {"$set": {
                "email": placeholder_email,
                "display_name": "[Deleted User]",
                "password_hash": "",
                "profile_picture": "",
                "verified": False,
                "suspended": True,
                "tenant_id": None,
                "university_name": None,
                "account_status": "DELETED",
                "deleted_at": now_utc(),
            }, "$unset": {"reset_token": "", "verification_token": ""}},
        )
        await db.reviews.update_many({"reviewer_id": target["id"]}, {"$set": {"reviewer_display_name": "[Deleted User]", "reviewer_deleted": True}})
        await audit("ACCOUNT_HARD_DELETED", "system", "user", target["id"], {"placeholder_user_id": target["id"]})
    return len(due_users)


@app.on_event("startup")
async def startup():
    global redis_client, scheduler_task
    await ensure_indexes()
    if os.environ.get("SEED_DEMO_DATA", "false").lower() == "true":
        await create_seed_data()
    await process_due_account_deletions()
    await archive_due_auctions()
    await reconcile_auctions()
    await process_email_fallbacks()
    if razorpay_client is None:
        logger.warning(
            "Razorpay is NOT configured — payment endpoints will return 503. "
            "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env and restart."
        )
    else:
        logger.info("Razorpay initialized (key: %s...)", RAZORPAY_KEY_ID[:8])
    try:
        redis_client = redis_async.from_url(REDIS_URL, decode_responses=False)
        await redis_client.ping()
        await bootstrap_scheduler_jobs()
        scheduler_task = asyncio.create_task(scheduler_loop())
    except Exception:
        redis_client = None
        scheduler_task = None
        logger.warning("Redis unavailable; falling back to in-process locks and reconcile-based timing")


async def tenant_by_email(email: str) -> Optional[Dict[str, Any]]:
    domain = email.split("@")[-1].lower()
    return await db.tenants.find_one({"domain": domain}, {"_id": 0})


async def get_auction_or_404(auction_id: str, *, refresh: bool = True) -> Dict[str, Any]:
    auc = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auc:
        raise HTTPException(status_code=404, detail="Auction not found")
    if not refresh:
        return auc
    await refresh_auction_state(auc)
    auc = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    auc = await archive_auction_if_due(auc) or auc
    return auc


def can_access(auction: Dict[str, Any], user: Optional[Dict[str, Any]]) -> bool:
    if auction.get("visibility") == "public":
        return True
    if not user:
        return False
    if user["id"] == auction.get("seller_id") or user.get("role") == "platform_admin":
        return True
    if auction.get("visibility") == "university":
        return bool(user.get("tenant_id") and user.get("tenant_id") == auction.get("tenant_id"))
    if auction.get("visibility") == "private":
        return user["id"] in auction.get("joined_user_ids", []) or user["id"] in auction.get("invited_user_ids", [])
    return False


def hide_private_fields(auction: Dict[str, Any], user: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    auction = serialize(auction)
    is_admin = bool(user and user.get("role") == "platform_admin")
    is_seller = bool(user and (user.get("id") == auction.get("seller_id") or is_admin))
    is_winner = bool(user and user.get("id") == auction.get("winner_id"))
    auction.pop("share_token", None) if not is_seller else None
    auction.pop("reserve_price", None) if not is_seller else None
    auction.pop("reserve_floor", None) if not is_seller else None
    if not is_seller:
        auction.pop("invitees", None)
        auction.pop("invited_user_ids", None)
        auction.pop("joined_user_ids", None)
        # Don't leak the watcher list. Replace with a per-viewer boolean so the FE
        # can still show the "Add to Watchlist" / "Remove from Watchlist" toggle.
        watchers = auction.pop("watchers", []) or []
        auction["is_watching"] = bool(user) and user.get("id") in watchers
    if not is_seller and not is_winner:
        auction.pop("payment_status", None)
    auction["reserve_status"] = "Met" if auction.get("reserve_met") else "Not Yet Met"
    if auction.get("auction_type") == "sealed_bid" and auction.get("status") in ACTIVE_STATUSES and not is_seller:
        auction["bid_count"] = None
        auction.pop("reserve_status", None)
        # Sealed bid: don't leak the running high while bidding is open. Show the
        # starting price as the public price so list/sort don't expose info either.
        auction["current_price"] = auction.get("starting_price")
    if is_seller and auction.get("status") == "FAILED":
        if auction.get("failure_reason") == "RESERVE_NOT_MET" and auction.get("winning_amount") is not None and auction.get("reserve_price") is not None:
            auction["reserve_gap"] = round(float(auction["reserve_price"]) - float(auction["winning_amount"]), 2)
        if auction.get("failure_reason") == "RESERVE_FLOOR_NOT_MET" and auction.get("winning_amount") is not None and auction.get("reserve_floor") is not None:
            auction["reserve_gap"] = round(float(auction["winning_amount"]) - float(auction["reserve_floor"]), 2)
    return auction


def auction_archive_at(auction: Dict[str, Any]) -> Optional[datetime]:
    if auction.get("status") not in {"AWARDED", "FAILED", "CANCELLED"}:
        return None
    if auction.get("review_lock_at"):
        return ensure_utc(auction["review_lock_at"])
    if auction.get("closed_at"):
        return ensure_utc(auction["closed_at"]) + timedelta(days=30)
    return None


async def archive_auction_if_due(auction: Optional[Dict[str, Any]], actor_id: str = "system") -> Optional[Dict[str, Any]]:
    if not auction or auction.get("status") == "ARCHIVED":
        return auction
    archive_at = auction_archive_at(auction)
    if not archive_at or archive_at > now_utc():
        return auction
    updates = {"status": "ARCHIVED", "archived_at": now_utc(), "updated_at": now_utc()}
    await db.auctions.update_one({"id": auction["id"], "status": {"$ne": "ARCHIVED"}}, {"$set": updates})
    await audit("AUCTION_ARCHIVED", actor_id, "auction", auction["id"], updates)
    return await db.auctions.find_one({"id": auction["id"]}, {"_id": 0})


async def archive_due_auctions(limit: int = 200) -> int:
    due = await db.auctions.find(
        {
            "status": {"$in": ["AWARDED", "FAILED", "CANCELLED"]},
            "$or": [
                {"review_lock_at": {"$lte": now_utc()}},
                {"review_lock_at": {"$exists": False}, "closed_at": {"$lte": now_utc() - timedelta(days=30)}},
            ],
        },
        {"_id": 0},
    ).to_list(limit)
    count = 0
    for auction in due:
        updated = await archive_auction_if_due(auction)
        if updated and updated.get("status") == "ARCHIVED":
            count += 1
    return count


def review_public_view(review: Dict[str, Any]) -> Dict[str, Any]:
    output = serialize(review)
    for field in ["tenant_id", "reviewee_id", "flagged", "flagged_by", "flagged_at", "removed", "removed_at", "removed_by", "remove_reason"]:
        output.pop(field, None)
    output["transaction_label"] = f"Transaction in {review.get('category', 'other')}"
    return output


async def active_bids_for_auction(auction_id: str) -> List[Dict[str, Any]]:
    bids = await db.bids.find({"auction_id": auction_id}, {"_id": 0}).to_list(10000)
    if not bids:
        return []
    bidder_ids = list({b["bidder_id"] for b in bids})
    active_users = await db.users.find(
        {"id": {"$in": bidder_ids}, "suspended": {"$ne": True}, "account_status": {"$nin": ["PENDING_DELETION", "DELETED"]}},
        {"_id": 0, "id": 1},
    ).to_list(10000)
    allowed = {u["id"] for u in active_users}
    return [b for b in bids if b.get("bidder_id") in allowed]


async def current_leader_bid(auction: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    bids = await active_bids_for_auction(auction["id"])
    if not bids:
        return None
    if auction.get("auction_type") == "reverse":
        ranked = sorted(bids, key=lambda b: (float(b["amount"]), b["timestamp"]))
    else:
        ranked = sorted(bids, key=lambda b: (-float(b["amount"]), b["timestamp"]))
    return ranked[0]


async def recompute_ranking_after_user_suspension(suspended_user_id: str):
    auctions = await db.auctions.find(
        {"status": {"$in": ["OPEN", "EXTENDED"]}},
        {"_id": 0},
    ).to_list(1000)
    for auction in auctions:
        had_bid = await db.bids.find_one({"auction_id": auction["id"], "bidder_id": suspended_user_id}, {"_id": 0, "id": 1})
        if not had_bid:
            continue
        leader = await current_leader_bid(auction)
        if leader:
            new_price = float(leader["amount"])
            new_leader = leader.get("bidder_id")
        else:
            if auction.get("auction_type") == "reverse":
                new_price = float(auction.get("ceiling_price") or auction.get("starting_price", 1))
            else:
                new_price = float(auction.get("starting_price", 1))
            new_leader = None
        await db.auctions.update_one({"id": auction["id"]}, {"$set": {"current_price": new_price, "updated_at": now_utc()}})
        await ws_manager.emit_room(
            f"auction:{auction['id']}",
            {"type": "ranking_update", "auction_id": auction["id"], "newPrice": new_price, "leader_changed": True},
        )
        await audit("RANKING_RECOMPUTED_AFTER_SUSPENSION", "system", "auction", auction["id"], {"suspended_user_id": suspended_user_id, "new_leader_id": new_leader, "new_price": new_price})


async def refresh_auction_state(auction: Dict[str, Any]):
    now = now_utc()
    updates: Dict[str, Any] = {}
    if auction.get("status") == "PUBLISHED" and auction.get("start_time") and ensure_utc(auction["start_time"]) <= now:
        # Plan §7.11: Check 5-active-auction limit before auto-opening
        active_count = await db.auctions.count_documents({"seller_id": auction["seller_id"], "status": {"$in": ["OPEN", "EXTENDED"]}})
        if active_count >= 5:
            # Cannot auto-open; leave as PUBLISHED and notify seller
            await notify(auction["seller_id"], "Auction not opened", f"{auction['title']} could not open automatically because you already have 5 active auctions. Close or complete one first.", auction["id"])
            return
        updates["status"] = "OPEN"
        updates["opened_at"] = now_utc()
        await notify(auction["seller_id"], "Auction opened", f"{auction['title']} is now accepting bids", auction["id"])
        for user_id in auction.get("watchers", []):
            await notify(user_id, "Watchlisted auction opened", f"{auction['title']} is now open", auction["id"])
    current_status = updates.get("status", auction.get("status"))
    if current_status in ACTIVE_STATUSES:
        if auction.get("auction_type") == "dutch":
            await tick_dutch(auction)
            auction = await db.auctions.find_one({"id": auction["id"]}, {"_id": 0}) or auction
        if auction.get("end_time") and ensure_utc(auction["end_time"]) <= now_utc():
            await close_auction(auction["id"], actor_id="system")
            return
        if auction.get("end_time") and ensure_utc(auction["end_time"]) - now_utc() <= timedelta(minutes=15) and not auction.get("closing_soon_sent"):
            updates["closing_soon_sent"] = True
            for user_id in auction.get("watchers", []):
                await notify(user_id, "Auction closing soon", f"{auction['title']} closes in under 15 minutes", auction["id"])
    if updates:
        updates["updated_at"] = now_utc()
        await db.auctions.update_one({"id": auction["id"]}, {"$set": updates})
        invalidate_listing_cache()
        updated_auction = await db.auctions.find_one({"id": auction["id"]}, {"_id": 0})
        if updated_auction:
            await schedule_for_auction(updated_auction)
        if updates.get("status") == "OPEN":
            await expire_pending_invites(auction["id"])
            await ws_manager.emit_room(f"auction:{auction['id']}", {"type": "auction_opened", "auction_id": auction["id"], "status": "OPEN"})
        await audit("AUCTION_STATE_REFRESH", "system", "auction", auction["id"], updates)


async def reconcile_auctions():
    async for auction in db.auctions.find({"status": {"$in": ["PUBLISHED", "OPEN", "EXTENDED"]}}, {"_id": 0}):
        await refresh_auction_state(auction)


async def tick_dutch(auction: Dict[str, Any]):
    if auction.get("status") not in ACTIVE_STATUSES:
        return
    start = auction.get("opened_at") or auction.get("start_time") or auction.get("created_at")
    if not start:
        return
    interval = max(1, int(auction.get("decrement_interval_seconds") or 60))
    elapsed = max(0, int((now_utc() - ensure_utc(start)).total_seconds()))
    ticks = elapsed // interval
    price = max(float(auction.get("floor_price", 1)), float(auction.get("starting_price", 0)) - ticks * float(auction.get("decrement_amount", 1)))
    updates = {"current_price": price, "next_decrement_at": ensure_utc(start) + timedelta(seconds=(ticks + 1) * interval), "updated_at": now_utc()}
    if price <= float(auction.get("floor_price", 1)):
        # Plan: Dutch fails when floor reached with no acceptance.
        updates.update({"status": "FAILED", "closed_at": now_utc(), "failure_reason": "FLOOR_REACHED"})
        await notify(auction.get("seller_id"), "Auction failed", f"{auction['title']} reached its floor with no acceptance", auction["id"], "high")
        for watcher in auction.get("watchers", []):
            await notify(watcher, "Dutch auction failed", f"{auction['title']} reached its floor with no acceptance", auction["id"])
    await db.auctions.update_one({"id": auction["id"], "status": {"$in": list(ACTIVE_STATUSES)}}, {"$set": updates})
    invalidate_listing_cache()
    await ws_manager.emit_room(f"auction:{auction['id']}", {"type": "dutch_price_update", "auction_id": auction["id"], "currentPrice": price, "nextDecrementAt": updates.get("next_decrement_at"), "status": updates.get("status", auction.get("status"))})


async def close_auction(auction_id: str, actor_id: Optional[str] = None) -> Dict[str, Any]:
    # The winner must include any bid that finished before we acquired this lock.
    handle = await acquire_auction_processing_lock(auction_id)
    try:
        return await _close_auction_locked(auction_id, actor_id)
    finally:
        await release_auction_processing_lock(handle)


async def _close_auction_locked(auction_id: str, actor_id: Optional[str]) -> Dict[str, Any]:
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction:
        return auction
    if auction.get("status") in TERMINAL_STATUSES:
        await clear_auction_schedule(auction_id)
        return auction
    if actor_id in {"scheduler", "system"}:
        # A bid may have extended the auction while an earlier timer was waiting.
        if not auction.get("end_time") or ensure_utc(auction["end_time"]) > now_utc():
            return auction
    if auction.get("status") == "DRAFT":
        raise HTTPException(status_code=409, detail="Publish the auction before closing it")
    if auction.get("status") in ACTIVE_STATUSES or auction.get("status") == "PUBLISHED":
        await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "CLOSED", "closed_at": now_utc(), "updated_at": now_utc()}})
        await audit("AUCTION_CLOSED", actor_id, "auction", auction_id, {"status": "CLOSED"})
        auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0}) or auction
    bids = await active_bids_for_auction(auction_id)
    bids.sort(key=lambda b: b["timestamp"])
    status = "FAILED"
    winner_id = None
    amount = None
    reason = "NO_BIDS"
    if auction.get("auction_type") in ["forward", "sealed_bid"] and bids:
        ranked = sorted(bids, key=lambda b: (-float(b["amount"]), b["timestamp"]))
        winning = ranked[0]
        amount = float(winning["amount"])
        reserve = auction.get("reserve_price")
        if reserve is not None and amount < float(reserve):
            reason = "RESERVE_NOT_MET"
        else:
            status, winner_id, reason = "AWARDED", winning["bidder_id"], None
    elif auction.get("auction_type") == "reverse" and bids:
        ranked = sorted(bids, key=lambda b: (float(b["amount"]), b["timestamp"]))
        winning = ranked[0]
        amount = float(winning["amount"])
        floor = auction.get("reserve_floor")
        if floor is not None and amount < float(floor):
            reason = "RESERVE_FLOOR_NOT_MET"
        else:
            status, winner_id, reason = "AWARDED", winning["bidder_id"], None
    elif auction.get("auction_type") == "dutch":
        reason = auction.get("failure_reason", "NO_ACCEPTANCE")

    updates = {"status": status, "closed_at": now_utc(), "updated_at": now_utc(), "winner_id": winner_id, "winning_amount": amount, "failure_reason": reason, "review_unlock_at": now_utc() + timedelta(hours=1), "review_lock_at": now_utc() + timedelta(days=30), "reserve_met": status == "AWARDED", "payment_status": "UNPAID" if status == "AWARDED" else None}
    await db.auctions.update_one({"id": auction_id}, {"$set": updates})
    invalidate_listing_cache()
    await audit("AUCTION_AWARDED" if status == "AWARDED" else "AUCTION_FAILED", actor_id, "auction", auction_id, updates)
    if status == "AWARDED":
        await notify(auction["seller_id"], "Auction awarded", f"{auction['title']} awarded at ₹{amount:g}", auction_id, "high")
        if auction.get("auction_type") == "sealed_bid":
            bidders: Dict[str, float] = {}
            for bid in bids:
                bidders[bid["bidder_id"]] = float(bid["amount"])
            for bidder_id, bidder_amount in bidders.items():
                if bidder_id == winner_id:
                    await notify(bidder_id, "Sealed bid result", f"You won with a bid of ₹{amount:g}", auction_id, "high")
                else:
                    await notify(
                        bidder_id,
                        "Sealed bid result",
                        f"The auction closed. Winning bid: ₹{amount:g}. Your bid: ₹{bidder_amount:g}.",
                        auction_id,
                        "high",
                    )
        else:
            await notify(winner_id, "You won an auction", f"You won {auction['title']} with ₹{amount:g}", auction_id, "high")
        await db.users.update_one({"id": winner_id}, {"$inc": {"completed_auctions": 1}})
        await db.users.update_one({"id": auction["seller_id"]}, {"$inc": {"completed_auctions": 1}})
    else:
        await notify(auction["seller_id"], "Auction failed", f"{auction['title']} failed: {reason}", auction_id, "high")
    for watcher in auction.get("watchers", []):
        await notify(watcher, "Auction closed", f"{auction['title']} closed with status {status}", auction_id)
    if status == "FAILED" and reason in ["RESERVE_NOT_MET", "RESERVE_FLOOR_NOT_MET"]:
        bidder_ids = await db.bids.distinct("bidder_id", {"auction_id": auction_id})
        for bidder_id in bidder_ids:
            await notify(
                bidder_id,
                "Auction failed",
                "This auction failed to meet the seller's reserve price.",
                auction_id,
                "high",
            )
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_closed", "auction_id": auction_id, "status": status, "winner_id": winner_id, "winning_amount": amount})
    await clear_auction_schedule(auction_id)
    return await db.auctions.find_one({"id": auction_id}, {"_id": 0})


class RegisterIn(BaseModel):
    email: str
    password: str
    display_name: str
    university_id: Optional[str] = None


class LoginIn(BaseModel):
    email: str
    password: str


class TokenIn(BaseModel):
    token: str


class ResetRequest(BaseModel):
    email: str


class ResetConfirm(BaseModel):
    token: str
    password: str

    def validate_password(self):
        if len(self.password) < 8:
            raise HTTPException(status_code=400, detail="Password must be at least 8 characters")


class TenantIn(BaseModel):
    name: str
    domain: str


class AuctionIn(BaseModel, allow_inf_nan=False):
    title: str
    description: str = ""
    category: str = "other"
    condition: str = "good"
    photos: List[str] = Field(default_factory=list)
    auction_type: str = "forward"
    visibility: str = "public"
    starting_price: float = 1
    current_price: Optional[float] = None
    increment_amount: float = 1
    reserve_price: Optional[float] = None
    ceiling_price: Optional[float] = None
    decrement_amount: float = 1
    reserve_floor: Optional[float] = None
    floor_price: Optional[float] = None
    decrement_interval_seconds: int = 60
    start_time: Optional[datetime] = None
    duration_minutes: int = 60
    anti_snipe_window_minutes: int = 3
    anti_snipe_extension_minutes: int = 3
    max_extensions: int = 10


class BidIn(BaseModel, allow_inf_nan=False):
    amount: Optional[float] = None
    proxy_amount: Optional[float] = None


class InviteIn(BaseModel):
    invitee: str


class ReviewIn(BaseModel):
    auction_id: str
    reviewee_id: str
    rating: int
    comment: str = ""


class DisputeIn(BaseModel):
    category: str = "non_completion"
    details: str = ""


class DisputeResolveIn(BaseModel):
    status: str
    resolution: str = ""


@api_router.get("/ready", include_in_schema=False)
async def readiness():
    """Check the datastore and scheduler before routing auction traffic."""
    try:
        await asyncio.wait_for(client.admin.command("ping"), timeout=2)
    except (TimeoutError, PyMongoError):
        return JSONResponse({"status": "unavailable", "dependency": "mongo"}, status_code=503)

    redis = redis_client
    if redis is None or scheduler_task is None or scheduler_task.done():
        return JSONResponse({"status": "unavailable", "dependency": "scheduler"}, status_code=503)
    try:
        await asyncio.wait_for(redis.ping(), timeout=2)
    except (TimeoutError, RedisError):
        return JSONResponse({"status": "unavailable", "dependency": "redis"}, status_code=503)
    return {"status": "ready"}


@api_router.get("/")
async def root():
    return {"message": "CampusBid API is running", "plan": "Online Auction System for Students v4.0"}


@api_router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = ""):
    try:
        payload = jwt.decode(token, JWT_VERIFY_KEY, algorithms=[JWT_ALG])
        if payload.get("typ") not in [None, "access"]:
            await websocket.close(code=4401)
            return
        user = await db.users.find_one({"id": payload.get("sub")}, {"_id": 0})
        if not user or user.get("suspended") or user.get("account_status") == "PENDING_DELETION":
            await websocket.close(code=4401)
            return
    except Exception:
        await websocket.close(code=4401)
        return

    await ws_manager.connect(websocket, user["id"])
    await websocket.send_json({"type": "connected", "room": f"user:{user['id']}", "timestamp": now_utc().isoformat()})
    try:
        while True:
            data = await websocket.receive_json()
            event_type = data.get("type")
            if event_type == "join_auction":
                auction_id = data.get("auction_id")
                auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
                if auction and can_access(auction, user):
                    await ws_manager.join(websocket, f"auction:{auction_id}")
                    await websocket.send_json({"type": "joined_auction", "room": f"auction:{auction_id}", "auction_id": auction_id})
                else:
                    await websocket.send_json({"type": "error", "message": "You do not have access to this auction"})
            elif event_type == "leave_auction":
                auction_id = data.get("auction_id")
                await ws_manager.leave(websocket, f"auction:{auction_id}")
                await websocket.send_json({"type": "left_auction", "auction_id": auction_id})
            elif event_type == "ping":
                await websocket.send_json({"type": "pong", "timestamp": now_utc().isoformat()})
    except WebSocketDisconnect:
        await ws_manager.disconnect(websocket)
    except Exception as exc:
        logger.warning("websocket disconnected after error: %s", exc)
        await ws_manager.disconnect(websocket)



@app.websocket("/api/v1/ws")
async def websocket_v1_alias(websocket: WebSocket, token: str = ""):
    await websocket_endpoint(websocket, token)


@api_router.post("/auth/register")
async def register(data: RegisterIn, request: Request):
    await rate_limit(request, "auth", AUTH_RATE_LIMIT_PER_MIN)
    if len(data.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    if len(data.display_name.strip()) < 2:
        raise HTTPException(status_code=400, detail="Display name must be at least 2 characters")
    email = data.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    tenant = await tenant_by_email(email)
    if data.university_id and not tenant:
        # Honor university_id only if the email's domain matches the tenant. Otherwise users
        # could self-affiliate to any university by passing its id with a generic @gmail address.
        candidate = await db.tenants.find_one({"id": data.university_id}, {"_id": 0})
        if candidate:
            email_domain = email.split("@")[-1] if "@" in email else ""
            if email_domain and email_domain == (candidate.get("domain") or "").lower():
                tenant = candidate
    token = secrets.token_urlsafe(24)
    user = {"id": new_id(), "email": email, "password_hash": hash_password(data.password), "display_name": strip_html(data.display_name), "profile_picture": "", "role": "student", "verified": False, "verification_token": token, "reset_token": None, "tenant_id": tenant.get("id") if tenant else None, "university_name": tenant.get("name") if tenant else None, "suspended": False, "completed_auctions": 0, "rating_avg": 0, "rating_count": 0, "account_status": "ACTIVE", "created_at": now_utc()}
    await db.users.insert_one(user)
    await audit("USER_REGISTERED", user["id"], "user", user["id"], {"auto_affiliated": bool(tenant)})
    return {"user": public_user(user), "verification_token": token, "message": "Verification token generated for email verification flow"}


@api_router.post("/auth/verify")
async def verify_email(data: TokenIn):
    user = await db.users.find_one({"verification_token": data.token}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=400, detail="Invalid verification token")
    await db.users.update_one({"id": user["id"]}, {"$set": {"verified": True, "role": "student" if user.get("role") == "unverified" else user.get("role", "student")}, "$unset": {"verification_token": ""}})
    await audit("EMAIL_VERIFIED", user["id"], "user", user["id"])
    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return {"user": public_user(updated), "message": "Email verified"}


@api_router.post("/auth/login")
async def login(data: LoginIn, response: Response, request: Request):
    await rate_limit(request, "auth", AUTH_RATE_LIMIT_PER_MIN)
    user = await db.users.find_one({"email": data.email.lower().strip()}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=401, detail="no account")
    if not verify_password(data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    if user.get("account_status") == "PENDING_DELETION":
        raise HTTPException(status_code=403, detail="Account pending deletion")
    access = make_token(user, ACCESS_TTL_MINUTES, "access")
    refresh_jti = new_id()
    refresh_minutes = REFRESH_TTL_DAYS * 24 * 60
    refresh = make_token(user, refresh_minutes, "refresh", refresh_jti)
    await db.users.update_one({"id": user["id"]}, {"$set": {"refresh_token_hash": hash_token(refresh), "refresh_token_jti": refresh_jti, "refresh_token_issued_at": now_utc()}})
    response.set_cookie("refresh_token", refresh, httponly=True, samesite="lax", secure=COOKIE_SECURE, max_age=60 * 60 * 24 * REFRESH_TTL_DAYS, path="/")
    await audit("USER_LOGGED_IN", user["id"], "user", user["id"])
    return {"access_token": access, "expires_in_minutes": ACCESS_TTL_MINUTES, "user": public_user(user)}


@api_router.post("/auth/refresh")
async def refresh_session(request: Request, response: Response):
    refresh_token = request.cookies.get("refresh_token")
    if not refresh_token:
        raise HTTPException(status_code=401, detail="Missing refresh token")
    try:
        payload = jwt.decode(refresh_token, JWT_VERIFY_KEY, algorithms=[JWT_ALG])
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    if payload.get("typ") != "refresh":
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    user = await db.users.find_one({"id": payload.get("sub")}, {"_id": 0})
    if not user or user.get("suspended") or user.get("account_status") in ["PENDING_DELETION", "DELETED"]:
        raise HTTPException(status_code=401, detail="Refresh denied")
    stored_hash = user.get("refresh_token_hash")
    stored_jti = user.get("refresh_token_jti")
    if not stored_hash or stored_hash != hash_token(refresh_token) or stored_jti != payload.get("jti"):
        raise HTTPException(status_code=401, detail="Refresh denied")
    access = make_token(user, ACCESS_TTL_MINUTES, "access")
    new_refresh_jti = new_id()
    refresh_minutes = REFRESH_TTL_DAYS * 24 * 60
    new_refresh = make_token(user, refresh_minutes, "refresh", new_refresh_jti)
    await db.users.update_one({"id": user["id"]}, {"$set": {"refresh_token_hash": hash_token(new_refresh), "refresh_token_jti": new_refresh_jti, "refresh_token_issued_at": now_utc()}})
    response.set_cookie("refresh_token", new_refresh, httponly=True, samesite="lax", secure=COOKIE_SECURE, max_age=60 * 60 * 24 * REFRESH_TTL_DAYS, path="/")
    await audit("USER_TOKEN_REFRESHED", user["id"], "user", user["id"])
    return {"access_token": access, "expires_in_minutes": ACCESS_TTL_MINUTES, "user": public_user(user)}


@api_router.post("/auth/logout")
async def logout(response: Response, user: Dict[str, Any] = Depends(get_current_user)):
    await db.users.update_one({"id": user["id"]}, {"$unset": {"refresh_token_hash": "", "refresh_token_jti": "", "refresh_token_issued_at": ""}})
    response.delete_cookie("refresh_token", path="/")
    await audit("USER_LOGGED_OUT", user["id"], "user", user["id"])
    return {"message": "Logged out"}


@api_router.post("/auth/password-reset/request")
async def reset_request(data: ResetRequest):
    user = await db.users.find_one({"email": data.email.lower().strip()}, {"_id": 0})
    if not user:
        return {"message": "If the email exists, a reset token was generated"}
    token = secrets.token_urlsafe(24)
    await db.users.update_one({"id": user["id"]}, {"$set": {"reset_token": token, "reset_requested_at": now_utc()}})
    await notify(user["id"], "Password reset", "A password reset token was generated for your account", None, "high")
    return {"message": "If the email exists, a reset token was generated", "reset_token": token}


@api_router.post("/auth/password-reset/confirm")
async def reset_confirm(data: ResetConfirm):
    if len(data.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    user = await db.users.find_one({"reset_token": data.token}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=400, detail="Invalid reset token")
    # Plan: password reset tokens must expire — enforce 1 hour window
    reset_requested = user.get("reset_requested_at")
    if reset_requested and (now_utc() - ensure_utc(reset_requested)) > timedelta(hours=1):
        await db.users.update_one({"id": user["id"]}, {"$unset": {"reset_token": "", "reset_requested_at": ""}})
        raise HTTPException(status_code=400, detail="Reset token has expired. Please request a new one.")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(data.password)}, "$unset": {"reset_token": "", "reset_requested_at": ""}})
    await audit("PASSWORD_RESET", user["id"], "user", user["id"])
    return {"message": "Password reset complete"}


@api_router.get("/auth/me")
async def me(user: Dict[str, Any] = Depends(get_current_user)):
    unread = await db.notifications.count_documents({"user_id": user["id"], "read": False})
    output = public_user(user)
    output["unread_notifications"] = unread
    return output


@api_router.put("/users/me")
async def update_me(data: Dict[str, Any], user: Dict[str, Any] = Depends(get_current_user)):
    update = clean_doc({k: v for k, v in data.items() if k in ["display_name", "profile_picture"]})
    await db.users.update_one({"id": user["id"]}, {"$set": update})
    await audit("PROFILE_UPDATED", user["id"], "user", user["id"], update)
    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0})
    return public_user(updated)


@api_router.delete("/users/me")
async def delete_me(user: Dict[str, Any] = Depends(get_current_user)):
    active = await db.auctions.count_documents({"seller_id": user["id"], "status": {"$in": ["OPEN", "EXTENDED"]}})
    if active:
        raise HTTPException(status_code=400, detail="You must close or cancel all active auctions before deleting your account")
    await db.users.update_one({"id": user["id"]}, {"$set": {"account_status": "PENDING_DELETION", "deletion_requested_at": now_utc()}})
    await audit("ACCOUNT_DELETION_REQUESTED", user["id"], "user", user["id"])
    return {"message": "Account marked PENDING_DELETION with a 30-day grace period"}


@api_router.post("/users/affiliation/request")
async def affiliation_request(data: Dict[str, Any], user: Dict[str, Any] = Depends(get_current_user)):
    tenant_id = data.get("tenant_id")
    tenant = await db.tenants.find_one({"id": tenant_id}, {"_id": 0})
    if not tenant:
        raise HTTPException(status_code=404, detail="University not found")
    await db.users.update_one({"id": user["id"]}, {"$set": {"manual_affiliation_tenant_id": tenant_id, "manual_affiliation_status": "PENDING"}})
    await audit("AFFILIATION_REQUESTED", user["id"], "tenant", tenant_id)
    return {"message": "Manual affiliation request submitted"}


@api_router.get("/users/{user_id}/public")
async def get_public_profile(user_id: str, review_cursor: str = "", listing_cursor: str = ""):
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0, "verification_token": 0, "reset_token": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    reviews_all = await db.reviews.find({"reviewee_id": user_id, "removed": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).to_list(500)
    review_start = 0
    parsed_review = parse_cursor(review_cursor)
    if parsed_review:
        review_start = next((idx + 1 for idx, r in enumerate(reviews_all) if r.get("id") == parsed_review.get("id")), 0)
    review_page = reviews_all[review_start: review_start + 20]
    review_next = make_cursor(review_page[-1].get("created_at"), review_page[-1]["id"]) if len(review_page) == 20 else None

    listings_all = await db.auctions.find({"seller_id": user_id, "status": {"$in": ["PUBLISHED", "OPEN", "EXTENDED"]}}, {"_id": 0}).sort("created_at", -1).to_list(500)
    listing_start = 0
    parsed_listing = parse_cursor(listing_cursor)
    if parsed_listing:
        listing_start = next((idx + 1 for idx, a in enumerate(listings_all) if a.get("id") == parsed_listing.get("id")), 0)
    listing_page = listings_all[listing_start: listing_start + 20]
    listing_next = make_cursor(listing_page[-1].get("created_at"), listing_page[-1]["id"]) if len(listing_page) == 20 else None

    seller_history = await db.auctions.find({"seller_id": user_id, "status": {"$in": ["AWARDED", "FAILED", "CANCELLED", "ARCHIVED"]}}, {"_id": 0, "id": 1, "title": 1, "category": 1, "status": 1, "closed_at": 1, "winning_amount": 1}).sort("closed_at", -1).to_list(20)
    buyer_history_raw = await db.auctions.find({"winner_id": user_id, "status": {"$in": ["AWARDED", "ARCHIVED"]}}, {"_id": 0, "id": 1, "category": 1, "status": 1, "closed_at": 1}).sort("closed_at", -1).to_list(20)
    buyer_history = [{**row, "title": f"Transaction in {row.get('category', 'other')}", "role": "winner"} for row in buyer_history_raw]
    return {
        "user": public_user(user),
        "reviews": [review_public_view(r) for r in review_page],
        "reviews_next_cursor": review_next,
        "active_listings": serialize([hide_private_fields(a) for a in listing_page]),
        "active_listings_next_cursor": listing_next,
        "seller_history": serialize(seller_history),
        "buyer_history": serialize(buyer_history),
        "no_reviews_message": "No reviews yet" if not reviews_all else None,
        "trust_note": f"This user has completed {user.get('completed_auctions', 0)} auctions",
    }


@api_router.get("/users/me/history")
async def my_history(user: Dict[str, Any] = Depends(get_current_user)):
    my_bids_rows = await db.bids.find({"bidder_id": user["id"]}, {"_id": 0}).sort("timestamp", -1).to_list(1000)
    auction_ids = list({b["auction_id"] for b in my_bids_rows})
    auctions_by_id = {a["id"]: a for a in await db.auctions.find({"id": {"$in": auction_ids}}, {"_id": 0}).to_list(1000)}
    bid_history = []
    for bid in my_bids_rows[:200]:
        auction = auctions_by_id.get(bid["auction_id"], {})
        bid_history.append({"bid": serialize(bid), "auction": hide_private_fields(auction, user) if auction else None, "result": "won" if auction.get("winner_id") == user["id"] else ("lost" if auction.get("status") in ["AWARDED", "FAILED", "CANCELLED", "ARCHIVED"] else "active")})
    won = [hide_private_fields(a, user) for a in await db.auctions.find({"winner_id": user["id"], "status": {"$in": ["AWARDED", "ARCHIVED"]}}, {"_id": 0}).sort("closed_at", -1).to_list(100)]
    selling = [hide_private_fields(a, user) for a in await db.auctions.find({"seller_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)]
    reviews_given = await db.reviews.find({"reviewer_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    reviews_received = await db.reviews.find({"reviewee_id": user["id"], "removed": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return serialize({"bid_history": bid_history, "won": won, "selling": selling, "reviews_given": [review_public_view(r) for r in reviews_given], "reviews_received": [review_public_view(r) for r in reviews_received]})


@api_router.get("/tenants")
async def list_tenants():
    tenants = await db.tenants.find({}, {"_id": 0}).sort("name", 1).to_list(1000)
    return serialize(tenants)


@api_router.post("/admin/tenants")
async def create_tenant(data: TenantIn, user: Dict[str, Any] = Depends(get_current_user)):
    require_admin(user)
    doc = {"id": new_id(), "name": strip_html(data.name), "domain": data.domain.lower().strip(), "created_by": user["id"], "created_at": now_utc()}
    try:
        await db.tenants.insert_one(doc)
    except Exception:
        raise HTTPException(status_code=400, detail="University domain already exists")
    await audit("TENANT_CREATED", user["id"], "tenant", doc["id"], doc)
    return serialize(doc)


@api_router.get("/admin/tenants")
async def admin_tenants(user: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(user)
    if user.get("role") == "university_admin":
        items = await db.tenants.find({"id": user.get("tenant_id")}, {"_id": 0}).to_list(10)
    else:
        items = await db.tenants.find({}, {"_id": 0}).to_list(1000)
    return serialize(items)


def validate_auction_input(data: AuctionIn):
    if data.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail="Invalid category")
    if data.auction_type not in AUCTION_TYPES:
        raise HTTPException(status_code=400, detail="Invalid auction format")
    if data.visibility not in VISIBILITIES:
        raise HTTPException(status_code=400, detail="Invalid visibility")
    if data.duration_minutes < 1 or data.duration_minutes > 60 * 24 * 7:
        raise HTTPException(status_code=400, detail="Duration must be between 1 minute and 7 days")
    if data.increment_amount < 1 or data.decrement_amount < 1:
        raise HTTPException(status_code=400, detail="Increment/decrement must be at least ₹1")
    if data.auction_type == "dutch" and (not data.floor_price or data.floor_price < 1 or data.floor_price >= data.starting_price):
        raise HTTPException(status_code=400, detail="Dutch floor must be at least ₹1 and strictly less than starting price")
    if data.starting_price < 1:
        raise HTTPException(status_code=400, detail="Starting price must be at least ₹1")
    if data.auction_type == "reverse" and data.ceiling_price is not None and data.ceiling_price < 1:
        raise HTTPException(status_code=400, detail="Ceiling price must be at least ₹1")
    if data.reserve_price is not None and data.reserve_price < 1:
        raise HTTPException(status_code=400, detail="Reserve price must be at least ₹1")
    if data.reserve_floor is not None and data.reserve_floor < 1:
        raise HTTPException(status_code=400, detail="Reserve floor must be at least ₹1")
    # Accept image data URLs, PDF data URLs, and any http(s) URL (e.g. Uploadcare CDN).
    # The 7 MB inline cap only matters for data URLs — hosted URLs reference the asset
    # by reference, so the request body stays small regardless of file size.
    for p in data.photos:
        if p.startswith("http://") or p.startswith("https://"):
            continue
        if p.startswith("data:image/") or p.startswith("data:application/pdf"):
            if len(p) > 7_000_000:
                raise HTTPException(status_code=400, detail="Inline attachments must be 5 MB or less; please upload via the file picker")
            continue
        raise HTTPException(status_code=400, detail="Attachments must be image/PDF data URLs or hosted URLs")


@api_router.post("/auctions")
async def create_auction(data: AuctionIn, user: Dict[str, Any] = Depends(get_current_user)):
    require_verified(user)
    validate_auction_input(data)
    start = data.start_time or (now_utc() + timedelta(minutes=1))
    current = data.current_price if data.current_price is not None else (data.ceiling_price if data.auction_type == "reverse" and data.ceiling_price else data.starting_price)
    auc_code = code()
    while await db.auctions.find_one({"code": auc_code}):
        auc_code = code()
    doc = clean_doc(data.model_dump())
    doc.update({"id": new_id(), "seller_id": user["id"], "seller_name": user.get("display_name"), "tenant_id": user.get("tenant_id"), "university_name": user.get("university_name"), "status": "DRAFT", "code": auc_code, "share_token": secrets.token_urlsafe(16), "start_time": start, "end_time": start + timedelta(minutes=data.duration_minutes), "current_price": float(current), "bid_count": 0, "watchers": [], "joined_user_ids": [], "invited_user_ids": [], "invitees": [], "extension_count": 0, "reserve_met": False, "created_at": now_utc(), "updated_at": now_utc(), "closing_soon_sent": False})
    if doc["auction_type"] == "dutch":
        doc["next_decrement_at"] = start + timedelta(seconds=max(1, data.decrement_interval_seconds))
    # Plan §5.4: Dutch duration warning — if decrement schedule doesn't reach floor within duration
    dutch_warning = None
    if data.auction_type == "dutch" and data.floor_price and data.decrement_amount:
        ticks_to_floor = (data.starting_price - data.floor_price) / data.decrement_amount
        time_to_floor_minutes = (ticks_to_floor * data.decrement_interval_seconds) / 60
        if time_to_floor_minutes > data.duration_minutes:
            dutch_warning = f"At this rate, the price will reach the floor in {time_to_floor_minutes:.0f} minutes — your auction duration covers {data.duration_minutes} minutes."
    await db.auctions.insert_one(doc)
    await audit("AUCTION_CREATED", user["id"], "auction", doc["id"], {"status": "DRAFT", "format": doc["auction_type"]})
    result = hide_private_fields(doc, user)
    if dutch_warning:
        result["dutch_price_schedule_warning"] = dutch_warning
    return result


@api_router.get("/auctions")
async def list_auctions(keyword: str = "", category: str = "", format: str = "", status: str = "", min_price: Optional[float] = None, max_price: Optional[float] = None, university: str = "", closing_soon: bool = False, sort: str = "ending", limit: int = 20, cursor: str = "", fresh: bool = False, user: Optional[Dict[str, Any]] = Depends(optional_user)):
    await archive_due_auctions()
    await reconcile_auctions()
    page_size = max(1, min(limit, 20))
    cache_key = json.dumps({"keyword": keyword, "category": category, "format": format, "status": status, "min_price": min_price, "max_price": max_price, "university": university, "closing_soon": closing_soon, "sort": sort, "limit": page_size, "cursor": cursor, "fresh": fresh, "user": user.get("id") if user else None, "tenant": user.get("tenant_id") if user else None, "role": user.get("role") if user else None}, default=str, sort_keys=True)
    if not fresh:
        cached = cache_get(cache_key)
        if cached is not None:
            return cached
    query: Dict[str, Any] = {"status": {"$nin": ["DRAFT", "ARCHIVED"]}}
    if category:
        query["category"] = category
    if format:
        # Accept comma-separated formats so the FE can multi-select without losing
        # pagination correctness from client-side filtering.
        formats = [f.strip() for f in format.split(",") if f.strip()]
        if len(formats) == 1:
            query["auction_type"] = formats[0]
        elif len(formats) > 1:
            query["auction_type"] = {"$in": formats}
    if status:
        status_map = {"published": "PUBLISHED", "open": {"$in": ["OPEN", "EXTENDED"]}, "closed": {"$in": ["AWARDED", "FAILED", "CANCELLED"]}}
        query["status"] = status_map.get(status, status.upper())
    if university:
        query["tenant_id"] = university
    if closing_soon:
        # Plan §6.8: closing_soon means active auctions closing in next 2 hours.
        # AND with any explicit status filter rather than overwriting it.
        query["end_time"] = {"$lte": now_utc() + timedelta(hours=2), "$gte": now_utc()}
        active_filter = {"$in": ["OPEN", "EXTENDED"]}
        if "status" in query:
            existing = query.pop("status")
            query["$and"] = query.get("$and", []) + [{"status": existing}, {"status": active_filter}]
        else:
            query["status"] = active_filter
    if keyword:
        query["$or"] = [{"title": {"$regex": re.escape(keyword), "$options": "i"}}, {"description": {"$regex": re.escape(keyword), "$options": "i"}}, {"category": {"$regex": re.escape(keyword), "$options": "i"}}]
    candidates = await db.auctions.find(query, {"_id": 0}).to_list(1000)
    visible = [a for a in candidates if a.get("visibility") != "private" and can_access(a, user)]
    # Price filter is applied in-memory so we can honor format-specific semantics:
    # sealed_bid auctions filter on starting_price (their public price) while the
    # auction is still open; everything else uses current_price.
    if min_price is not None or max_price is not None:
        def public_price_for_filter(a: Dict[str, Any]) -> float:
            if a.get("auction_type") == "sealed_bid" and a.get("status") in ACTIVE_STATUSES:
                return float(a.get("starting_price", 0))
            return float(a.get("current_price", a.get("starting_price", 0)) or 0)
        def in_range(a: Dict[str, Any]) -> bool:
            p = public_price_for_filter(a)
            if min_price is not None and p < min_price:
                return False
            if max_price is not None and p > max_price:
                return False
            return True
        visible = [a for a in visible if in_range(a)]
    reverse = sort in ["newest", "price_high", "active"]
    visible.sort(key=lambda a: (sort_value_for(a, sort), a.get("id")), reverse=reverse)
    parsed_cursor = parse_cursor(cursor)
    if parsed_cursor:
        start_index = next((idx + 1 for idx, a in enumerate(visible) if a.get("id") == parsed_cursor.get("id")), 0)
        visible = visible[start_index:]
    page = visible[:page_size]
    next_cursor = make_cursor(sort_value_for(page[-1], sort), page[-1]["id"]) if len(page) == page_size and len(visible) > page_size else None
    result = {"items": [hide_private_fields(a, user) for a in page], "cursor": next_cursor, "next_cursor": next_cursor, "page_size": page_size, "new_available": False, "cache_ttl_seconds": LISTING_CACHE_TTL_SECONDS}
    if not fresh:
        cache_set(cache_key, result)
    return result


@api_router.get("/auctions/mine/list")
async def list_my_auctions(user: Dict[str, Any] = Depends(get_current_user)):
    await reconcile_auctions()
    auctions = await db.auctions.find({"seller_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return serialize([hide_private_fields(a, user) for a in auctions])



@api_router.get("/auctions/{auction_id}")
async def get_auction(auction_id: str, user: Optional[Dict[str, Any]] = Depends(optional_user)):
    auction = await get_auction_or_404(auction_id)
    if not can_access(auction, user):
        raise HTTPException(status_code=403, detail="You do not have access to this auction")
    mine = []
    signal = None
    if user:
        mine = await db.bids.find({"auction_id": auction_id, "bidder_id": user["id"]}, {"_id": 0}).sort("timestamp", -1).to_list(100)
        signal = await rank_signal(auction_id, user["id"])
    return {"auction": hide_private_fields(auction, user), "my_bids": serialize(mine), "rank_signal": signal}


@api_router.patch("/auctions/{auction_id}")
async def update_auction(auction_id: str, data: Dict[str, Any], user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"]:
        raise HTTPException(status_code=403, detail="Only the seller can edit this auction")
    if auction["status"] in ["AWARDED", "FAILED", "CANCELLED"]:
        raise HTTPException(status_code=400, detail="Closed auctions cannot be edited")
    allowed = ["description", "photos"] if auction["status"] in ACTIVE_STATUSES else ["title", "description", "photos", "condition", "visibility", "start_time", "duration_minutes", "reserve_price"]
    update = clean_doc({k: v for k, v in data.items() if k in allowed})
    if "visibility" in update:
        old_visibility = auction.get("visibility")
        new_visibility = update.get("visibility")
        if new_visibility not in VISIBILITIES:
            raise HTTPException(status_code=400, detail="Invalid visibility")
        if auction["status"] not in ["DRAFT", "PUBLISHED"]:
            raise HTTPException(status_code=400, detail="Visibility can only be changed before the auction is OPEN")
        # Plan §4.4: seller can change visibility from Private → Public or University-Restricted
        # before OPEN. No other transitions are allowed.
        if new_visibility != old_visibility:
            allowed_transition = (old_visibility == "private" and new_visibility in ["public", "university"])
            if not allowed_transition:
                raise HTTPException(status_code=400, detail="Only Private -> Public or Private -> University visibility changes are allowed before OPEN")
    if "start_time" in update:
        start_time = update.get("start_time")
        if isinstance(start_time, str):
            try:
                start_time = datetime.fromisoformat(start_time.replace("Z", "+00:00"))
            except Exception:
                raise HTTPException(status_code=400, detail="Invalid start_time format")
        if start_time:
            update["start_time"] = ensure_utc(start_time)
    if "duration_minutes" in update and int(update["duration_minutes"]) < 1:
        raise HTTPException(status_code=400, detail="Duration must be at least 1 minute")
    if "start_time" in update or "duration_minutes" in update:
        recalculated_start = update.get("start_time") or auction.get("start_time") or now_utc()
        recalculated_duration = int(update.get("duration_minutes", auction.get("duration_minutes", 60)))
        update["end_time"] = ensure_utc(recalculated_start) + timedelta(minutes=recalculated_duration)
    update["updated_at"] = now_utc()
    await db.auctions.update_one({"id": auction_id}, {"$set": update})
    updated_auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if updated_auction:
        await schedule_for_auction(updated_auction)
    await audit("AUCTION_UPDATED", user["id"], "auction", auction_id, update)
    recipients = set(auction.get("watchers", []))
    if auction.get("status") == "PUBLISHED":
        recipients.update(auction.get("invited_user_ids", []))
        recipients.update(auction.get("joined_user_ids", []))
    for recipient_id in recipients:
        await notify(recipient_id, "Auction details updated", f"The seller updated details for {auction['title']}", auction_id)
    return hide_private_fields(await get_auction_or_404(auction_id), user)


@api_router.post("/auctions/{auction_id}/publish")
async def publish_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"]:
        raise HTTPException(status_code=403, detail="Only the seller can publish this auction")
    if auction["status"] != "DRAFT":
        raise HTTPException(status_code=400, detail="Only DRAFT auctions can be published")
    status = "OPEN" if ensure_utc(auction["start_time"]) <= now_utc() else "PUBLISHED"
    if status == "OPEN" and await db.auctions.count_documents({"seller_id": user["id"], "status": {"$in": ["OPEN", "EXTENDED"]}}) >= 5:
        raise HTTPException(status_code=400, detail="A seller cannot have more than 5 active auctions simultaneously")
    update = {"status": status, "updated_at": now_utc()}
    if status == "OPEN":
        update["opened_at"] = now_utc()
    await db.auctions.update_one({"id": auction_id}, {"$set": update})
    if status == "OPEN":
        await expire_pending_invites(auction_id)
    await schedule_for_auction(await db.auctions.find_one({"id": auction_id}, {"_id": 0}))
    await audit("AUCTION_PUBLISHED", user["id"], "auction", auction_id, {"status": status})
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_opened" if status == "OPEN" else "auction_published", "auction_id": auction_id, "status": status})
    await ws_manager.emit_all({"type": "new_auctions_available", "auction_id": auction_id, "status": status, "visibility": auction.get("visibility")})
    return hide_private_fields(await get_auction_or_404(auction_id), user)


@api_router.post("/auctions/{auction_id}/open")
async def open_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"] and user.get("role") != "platform_admin":
        raise HTTPException(status_code=403, detail="Only seller or platform admin can open")
    if auction["status"] not in ["DRAFT", "PUBLISHED"]:
        raise HTTPException(status_code=400, detail="Auction cannot be opened from its current state")
    if await db.auctions.count_documents({"seller_id": auction["seller_id"], "status": {"$in": ["OPEN", "EXTENDED"]}}) >= 5:
        raise HTTPException(status_code=400, detail="A seller cannot have more than 5 active auctions simultaneously")
    await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "OPEN", "start_time": now_utc(), "opened_at": now_utc(), "end_time": now_utc() + timedelta(minutes=int(auction.get("duration_minutes", 60))), "updated_at": now_utc()}})
    await schedule_for_auction(await db.auctions.find_one({"id": auction_id}, {"_id": 0}))
    await expire_pending_invites(auction_id)
    await audit("AUCTION_OPENED", user["id"], "auction", auction_id)
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_opened", "auction_id": auction_id, "status": "OPEN"})
    await ws_manager.emit_all({"type": "new_auctions_available", "auction_id": auction_id, "status": "OPEN", "visibility": auction.get("visibility")})
    return hide_private_fields(await get_auction_or_404(auction_id), user)


@api_router.post("/auctions/{auction_id}/close")
async def close_auction_endpoint(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"] and user.get("role") != "platform_admin":
        raise HTTPException(status_code=403, detail="Only seller or platform admin can close")
    return hide_private_fields(await close_auction(auction_id, user["id"]), user)


@api_router.post("/auctions/{auction_id}/cancel")
async def cancel_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"]:
        raise HTTPException(status_code=403, detail="Only the seller can cancel this auction")
    # Plan §6.5: Once OPEN, seller cannot cancel. Only DRAFT/PUBLISHED (pre-OPEN) can be cancelled.
    if auction["status"] not in ["DRAFT", "PUBLISHED"]:
        raise HTTPException(status_code=400, detail="You cannot cancel an auction once it is OPEN")
    watchers = list(set(auction.get("watchers", [])))
    await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "CANCELLED", "updated_at": now_utc(), "closed_at": now_utc(), "watchers": []}})
    await clear_auction_schedule(auction_id)
    await audit("AUCTION_CANCELLED", user["id"], "auction", auction_id)
    for watcher in watchers:
        await notify(watcher, "Watchlisted auction cancelled", f"An auction on your watchlist has been cancelled by the seller: {auction['title']}", auction_id)
    await db.watchlist.delete_many({"auction_id": auction_id})
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_closed", "auction_id": auction_id, "status": "CANCELLED"})
    return {"message": "Auction cancelled"}


async def access_for_bid(auction: Dict[str, Any], user: Dict[str, Any]):
    require_verified(user)
    if not can_access(auction, user):
        raise HTTPException(status_code=403, detail="You do not have access to this auction")
    if auction.get("status") not in ACTIVE_STATUSES or (
        auction.get("end_time") and ensure_utc(auction["end_time"]) <= now_utc()
    ):
        raise HTTPException(status_code=400, detail="This auction is not currently accepting bids")
    if user["id"] == auction.get("seller_id"):
        raise HTTPException(status_code=400, detail="You cannot bid on your own auction")


def encrypt_amount(amount: float) -> str:
    return fernet.encrypt(str(float(amount)).encode()).decode()


def decrypt_amount(token: str) -> float:
    return float(fernet.decrypt(token.encode()).decode())


async def rank_signal(auction_id: str, user_id: str) -> Optional[Dict[str, Any]]:
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction or auction.get("auction_type") == "sealed_bid":
        return None
    bids = await active_bids_for_auction(auction_id)
    if not bids:
        return None

    best_by_user: Dict[str, Dict[str, Any]] = {}
    is_reverse = auction.get("auction_type") == "reverse"
    for bid in bids:
        bidder_id = bid.get("bidder_id")
        if not bidder_id:
            continue
        amount = float(bid.get("amount", 0))
        ts = bid.get("timestamp") or now_utc()
        current = best_by_user.get(bidder_id)
        if not current:
            best_by_user[bidder_id] = {"amount": amount, "timestamp": ts}
            continue
        if is_reverse:
            if amount < float(current["amount"]) or (amount == float(current["amount"]) and ts < current["timestamp"]):
                best_by_user[bidder_id] = {"amount": amount, "timestamp": ts}
        else:
            if amount > float(current["amount"]) or (amount == float(current["amount"]) and ts < current["timestamp"]):
                best_by_user[bidder_id] = {"amount": amount, "timestamp": ts}

    if user_id not in best_by_user:
        return None

    if is_reverse:
        ranked = sorted(best_by_user.items(), key=lambda item: (float(item[1]["amount"]), item[1]["timestamp"]))
    else:
        ranked = sorted(best_by_user.items(), key=lambda item: (-float(item[1]["amount"]), item[1]["timestamp"]))

    position = next((idx + 1 for idx, (bidder_id, _info) in enumerate(ranked) if bidder_id == user_id), None)
    leader_id, leader_info = ranked[0]
    leader_amount = float(leader_info["amount"])
    user_amount = float(best_by_user[user_id]["amount"])

    signal = "green"
    if leader_id != user_id:
        if is_reverse:
            gap = user_amount - leader_amount
            signal = "yellow" if gap <= float(auction.get("decrement_amount", 1)) else "red"
        else:
            gap = leader_amount - user_amount
            signal = "yellow" if gap <= float(auction.get("increment_amount", 1)) else "red"

    return {"position": position, "total": len(ranked), "signal": signal}


def leader_bidder_id(auction: Dict[str, Any], bids: List[Dict[str, Any]]) -> Optional[str]:
    if not bids:
        return None
    if auction.get("auction_type") == "reverse":
        ranked = sorted(bids, key=lambda b: (float(b["amount"]), b["timestamp"]))
    else:
        ranked = sorted(bids, key=lambda b: (-float(b["amount"]), b["timestamp"]))
    return ranked[0].get("bidder_id")


async def record_bid(auction: Dict[str, Any], user_id: str, amount: float, source: str = "manual") -> Dict[str, Any]:
    previous_price = float(auction.get("current_price", auction.get("starting_price", 0)))
    bid = {"id": new_id(), "auction_id": auction["id"], "bidder_id": user_id, "amount": float(amount), "timestamp": now_utc(), "source": source}
    await db.bids.insert_one(bid)
    await db.auctions.update_one({"id": auction["id"]}, {"$set": {"current_price": float(amount), "updated_at": now_utc()}, "$inc": {"bid_count": 1}})
    invalidate_listing_cache()
    latest_auction = await db.auctions.find_one({"id": auction["id"]}, {"_id": 0, "bid_count": 1, "end_time": 1})
    remaining_seconds = None
    if latest_auction and latest_auction.get("end_time"):
        remaining_seconds = max(0, int((ensure_utc(latest_auction["end_time"]) - now_utc()).total_seconds()))
    await audit("BID_PLACED", user_id, "auction", auction["id"], {"bid_id": bid["id"], "amount": amount, "source": source})
    # Plan §6.2: No bidder identity, no bid count in room events.
    # Plan §5.3: Sealed bid — no competitive information broadcast during auction.
    if auction.get("auction_type") != "sealed_bid":
        await ws_manager.emit_room(
            f"auction:{auction['id']}",
            {
                "type": "new_high_bid",
                "auction_id": auction["id"],
                "newPrice": float(amount),
                "previousPrice": previous_price,
                "timestamp": bid["timestamp"],
                "source": source,
            },
        )
    await ws_manager.emit_user(user_id, {"type": "bid_accepted", "auction_id": auction["id"], "bidId": bid["id"], "amount": float(amount), "timestamp": bid["timestamp"], "source": source})
    # Plan §5.3/§6.6: For sealed bids, seller should not see amount or bid count during auction.
    if auction.get("auction_type") == "sealed_bid":
        await ws_manager.emit_user(
            auction["seller_id"],
            {
                "type": "bid_on_your_auction",
                "auction_id": auction["id"],
                "newPrice": None,
                "bidCount": None,
                "timeRemaining": remaining_seconds,
                "timestamp": bid["timestamp"],
            },
        )
    else:
        await ws_manager.emit_user(
            auction["seller_id"],
            {
                "type": "bid_on_your_auction",
                "auction_id": auction["id"],
                "newPrice": float(amount),
                "bidCount": (latest_auction or {}).get("bid_count"),
                "timeRemaining": remaining_seconds,
                "timestamp": bid["timestamp"],
            },
        )
    return bid


async def check_anti_snipe(auction: Dict[str, Any]):
    if auction.get("auction_type") not in ["forward", "reverse"]:
        return False
    current_ext = auction.get("extension_count", 0)
    max_ext = auction.get("max_extensions", 10)
    if current_ext >= max_ext:
        # Plan §6.4: When max extensions reached, notify users and skip
        await ws_manager.emit_room(
            f"auction:{auction['id']}",
            {"type": "max_extensions_reached", "auction_id": auction["id"], "message": f"This auction has reached its maximum number of extensions and will close at the current end time regardless of new bids."},
        )
        return False
    end = auction.get("end_time")
    if end and now_utc() > ensure_utc(end) - timedelta(minutes=auction.get("anti_snipe_window_minutes", 3)):
        new_ext_count = current_ext + 1
        new_end = ensure_utc(end) + timedelta(minutes=auction.get("anti_snipe_extension_minutes", 3))
        await db.auctions.update_one({"id": auction["id"]}, {"$set": {"end_time": new_end, "status": "EXTENDED", "updated_at": now_utc()}, "$inc": {"extension_count": 1}})
        await schedule_job("auction_close", auction["id"], new_end, {"auction_id": auction["id"]})
        await audit("AUCTION_EXTENDED", "system", "auction", auction["id"], {"new_end_time": new_end.isoformat(), "extension_number": new_ext_count})
        await ws_manager.emit_room(
            f"auction:{auction['id']}",
            {"type": "auction_extended", "auction_id": auction["id"], "newEndTime": new_end, "extensionNumber": new_ext_count, "maxExtensions": max_ext},
        )
        for watcher in auction.get("watchers", []):
            await notify(watcher, "Auction extended", f"{auction['title']} was extended due to a late bid. New close time: {new_end.isoformat()}", auction["id"])
        # Plan §6.4: If this was the last extension, notify all users
        if new_ext_count >= max_ext:
            await ws_manager.emit_room(
                f"auction:{auction['id']}",
                {"type": "max_extensions_reached", "auction_id": auction["id"], "message": f"This auction has reached its maximum number of extensions and will close at {new_end.isoformat()} regardless of new bids.", "finalEndTime": new_end},
            )
        return True
    return False


async def resolve_proxy(auction_id: str, triggering_user: str):
    # eBay-style proxy resolution. Each round:
    #   1. Look up the current leader (whoever holds current_price).
    #   2. Among active proxies *not* owned by the leader, pick the one with the
    #      highest cap (forward) / lowest floor (reverse).
    #   3. Have that proxy bid only the minimum needed to lead — i.e. one step
    #      past either the current price or the second-best proxy's cap/floor,
    #      whichever is higher/lower. Capped by the proxy's own limit.
    #   4. If the best proxy can't even outbid the leader by one step, all
    #      remaining proxies are exhausted.
    # Loops until no proxy can challenge, with a safety bound.
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction or auction.get("auction_type") not in ["forward", "reverse"]:
        return
    forward = auction["auction_type"] == "forward"
    step = float(auction.get("increment_amount", 1)) if forward else float(auction.get("decrement_amount", 1))
    notified_outbid: set = set()

    for _ in range(20):
        auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
        if not auction:
            return
        current = float(auction.get("current_price", auction.get("starting_price", 0)))

        last_bid = await db.bids.find_one(
            {"auction_id": auction_id}, {"_id": 0}, sort=[("timestamp", -1)]
        )
        leader_id = last_bid["bidder_id"] if last_bid else None

        proxies = await db.proxy_bids.find(
            {"auction_id": auction_id, "active": True, "bidder_id": {"$ne": leader_id}},
            {"_id": 0},
        ).to_list(100)

        valid: List[Tuple[Dict[str, Any], float]] = []
        for proxy in proxies:
            bidder = await db.users.find_one(
                {"id": proxy["bidder_id"], "suspended": {"$ne": True}}, {"_id": 0}
            )
            if not bidder:
                continue
            valid.append((proxy, decrypt_amount(proxy["encrypted_amount"])))
        if not valid:
            break

        valid.sort(key=lambda x: x[1], reverse=forward)
        best_proxy, best_limit = valid[0]
        runner_up = valid[1][1] if len(valid) >= 2 else None

        if forward:
            required = current + step
            if runner_up is not None:
                required = max(required, runner_up + step)
            can_lead = best_limit >= required
        else:
            required = current - step
            if runner_up is not None:
                required = min(required, runner_up - step)
            can_lead = required >= 1 and best_limit <= required

        if not can_lead:
            for proxy, limit in valid:
                await db.proxy_bids.update_one(
                    {"id": proxy["id"]},
                    {"$set": {"active": False, "exhausted_at": now_utc()}},
                )
                if forward:
                    await notify(
                        proxy["bidder_id"], "Proxy exhausted",
                        f"Your proxy bid has been exceeded on {auction['title']}. Current price is {current:g}.",
                        auction_id,
                    )
                    await audit("PROXY_EXHAUSTED", proxy["bidder_id"], "auction", auction_id, {"direction": "forward", "limit": limit})
                else:
                    await notify(
                        proxy["bidder_id"], "Reverse proxy exhausted",
                        f"Your reverse proxy floor has been reached on {auction['title']}. Current price is {current:g}.",
                        auction_id,
                    )
                    await audit("PROXY_EXHAUSTED", proxy["bidder_id"], "auction", auction_id, {"direction": "reverse", "limit": limit})
            break

        target = min(best_limit, required) if forward else max(best_limit, required)
        await record_bid(auction, best_proxy["bidder_id"], target, "proxy")

        if leader_id and leader_id != best_proxy["bidder_id"] and leader_id not in notified_outbid:
            notified_outbid.add(leader_id)
            prev_last = await db.bids.find_one(
                {"auction_id": auction_id, "bidder_id": leader_id},
                {"_id": 0},
                sort=[("timestamp", -1)],
            )
            if forward:
                title = "You have been outbid"
                body = f"A proxy bid raised {auction['title']} to ₹{target:g}"
            else:
                title = "You have been undercut"
                body = f"A reverse proxy bid moved {auction['title']} to ₹{target:g}"
            await notify(leader_id, title, body, auction_id)
            await ws_manager.emit_user(
                leader_id,
                {
                    "type": "outbid",
                    "auction_id": auction_id,
                    "newPrice": target,
                    "yourLastBid": float(prev_last["amount"]) if prev_last else None,
                },
            )


@api_router.post("/auctions/{auction_id}/bids", status_code=201)
async def place_bid(auction_id: str, data: BidIn, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    await access_for_bid(auction, user)
    if auction["auction_type"] == "dutch":
        raise HTTPException(status_code=400, detail="Dutch auctions use accept, not amount bidding")
    lock_handle = await acquire_auction_processing_lock(auction_id, wait_ms=500)
    try:
        auction = await get_auction_or_404(auction_id, refresh=False)
        await access_for_bid(auction, user)
        pre_bids = await db.bids.find({"auction_id": auction_id}, {"_id": 0}).to_list(10000)
        previous_leader = leader_bidder_id(auction, pre_bids)
        amount = data.amount
        if amount is None or amount < 1:
            raise HTTPException(status_code=400, detail="Bid amount must be at least ₹1")
        amount = float(amount)
        if auction["auction_type"] == "forward":
            # Plan §5.1: First bid must be >= starting_price. Subsequent bids >= current_price + increment.
            bid_count = int(auction.get("bid_count", 0))
            if bid_count == 0:
                minimum = float(auction.get("starting_price", 0))
            else:
                minimum = float(auction.get("current_price", auction.get("starting_price", 0))) + float(auction.get("increment_amount", 1))
            if amount < minimum:
                raise HTTPException(status_code=400, detail=f"Bid must be at least ₹{minimum:g}")
            if data.proxy_amount is not None:
                if data.proxy_amount < amount + float(auction.get("increment_amount", 1)):
                    raise HTTPException(status_code=400, detail="Proxy max must be at least your bid plus one increment")
                await upsert_proxy(auction_id, user["id"], data.proxy_amount, "forward")
        elif auction["auction_type"] == "reverse":
            if amount < 1:
                raise HTTPException(status_code=400, detail="Bid amount must be at least ₹1")
            # Plan §5.2: First bid must be <= ceiling_price. Subsequent bids <= current_price - decrement.
            bid_count = int(auction.get("bid_count", 0))
            if bid_count == 0:
                maximum = float(auction.get("ceiling_price", auction.get("current_price", 0)))
            else:
                maximum = float(auction.get("current_price", auction.get("ceiling_price", 0))) - float(auction.get("decrement_amount", 1))
            if amount > maximum:
                raise HTTPException(status_code=400, detail=f"Bid must be at most ₹{maximum:g}")
            if data.proxy_amount is not None:
                if data.proxy_amount < 1:
                    raise HTTPException(status_code=400, detail="Reverse proxy floor must be at least ₹1")
                if data.proxy_amount > amount - float(auction.get("decrement_amount", 1)):
                    raise HTTPException(status_code=400, detail="Reverse proxy floor must be at least one decrement below your bid")
                await upsert_proxy(auction_id, user["id"], data.proxy_amount, "reverse")
        elif auction["auction_type"] == "sealed_bid":
            # Plan §5.3: Sealed bids accepted only during OPEN status (not EXTENDED)
            if auction.get("status") != "OPEN":
                raise HTTPException(status_code=400, detail="Sealed bid auctions only accept bids during OPEN status")
            existing = await db.bids.find_one({"auction_id": auction_id, "bidder_id": user["id"]})
            if existing:
                raise HTTPException(status_code=400, detail="You have already submitted a bid for this auction")
            if amount < float(auction.get("starting_price", 0)):
                raise HTTPException(status_code=400, detail=f"Bid must be at least ₹{auction.get('starting_price', 0):g}")
        bid = await record_bid(auction, user["id"], amount)
        if previous_leader and previous_leader != user["id"]:
            previous_leader_last = await db.bids.find_one({"auction_id": auction_id, "bidder_id": previous_leader}, {"_id": 0}, sort=[("timestamp", -1)])
            await notify(previous_leader, "You have been outbid", f"You are no longer leading on {auction['title']}", auction_id)
            await ws_manager.emit_user(
                previous_leader,
                {
                    "type": "outbid",
                    "auction_id": auction_id,
                    "newPrice": amount,
                    "yourLastBid": float(previous_leader_last["amount"]) if previous_leader_last else None,
                },
            )
        await check_anti_snipe(auction)
        await resolve_proxy(auction_id, user["id"])
        latest = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
        signal = await rank_signal(auction_id, user["id"])
        if auction["auction_type"] != "sealed_bid":
            await ws_manager.emit_user(user["id"], {"type": "rank_signal", "auction_id": auction_id, "signal": signal})
        await notify(user["id"], "Bid accepted", f"Bid of ₹{amount:g} placed successfully", auction_id)
        seller = await db.users.find_one({"id": auction["seller_id"]}, {"_id": 0})
        if seller:
            await notify(seller["id"], "Bid on your auction", f"A bid was placed on {auction['title']}", auction_id)
        return {"message": f"Bid of ₹{amount:g} placed successfully", "bid": serialize(bid), "auction": hide_private_fields(latest, user), "rank_signal": signal}
    finally:
        await release_auction_processing_lock(lock_handle)


async def upsert_proxy(auction_id: str, bidder_id: str, amount: float, direction: str):
    existing = await db.proxy_bids.find_one({"auction_id": auction_id, "bidder_id": bidder_id, "active": True}, {"_id": 0})
    if existing:
        old = decrypt_amount(existing["encrypted_amount"])
        if direction == "forward" and amount < old:
            raise HTTPException(status_code=400, detail="Proxy max can only be increased")
        if direction == "reverse" and amount > old:
            raise HTTPException(status_code=400, detail="Reverse proxy floor can only be lowered")
        await db.proxy_bids.update_one({"id": existing["id"]}, {"$set": {"encrypted_amount": encrypt_amount(amount), "updated_at": now_utc()}})
    else:
        await db.proxy_bids.insert_one({"id": new_id(), "auction_id": auction_id, "bidder_id": bidder_id, "encrypted_amount": encrypt_amount(amount), "direction": direction, "active": True, "created_at": now_utc()})
    await audit("PROXY_BID_SET", bidder_id, "auction", auction_id, {"direction": direction})


@api_router.post("/auctions/{auction_id}/dutch/accept")
async def accept_dutch(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    await access_for_bid(auction, user)
    if auction["auction_type"] != "dutch":
        raise HTTPException(status_code=400, detail="Only Dutch auctions can be accepted")
    lock_handle = await acquire_auction_processing_lock(auction_id, wait_ms=500)
    try:
        auction = await get_auction_or_404(auction_id, refresh=False)
        await access_for_bid(auction, user)
        price = float(auction.get("current_price", auction.get("starting_price", 0)))
        bid = await record_bid(auction, user["id"], price, "dutch_accept")
        await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "CLOSED", "closed_at": now_utc(), "updated_at": now_utc()}})
        await audit("AUCTION_CLOSED", user["id"], "auction", auction_id, {"status": "CLOSED", "reason": "DUTCH_ACCEPT"})
        await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "AWARDED", "winner_id": user["id"], "winning_amount": price, "closed_at": now_utc(), "review_unlock_at": now_utc() + timedelta(hours=1), "review_lock_at": now_utc() + timedelta(days=30), "reserve_met": True, "payment_status": "UNPAID"}})
        await audit("DUTCH_ACCEPTED", user["id"], "auction", auction_id, {"price": price})
        await notify(auction["seller_id"], "Dutch auction accepted", f"{auction['title']} accepted at ₹{price:g}", auction_id, "high")
        await notify(user["id"], "You won a Dutch auction", f"Accepted at server price ₹{price:g}", auction_id, "high")
        await ws_manager.emit_room(f"auction:{auction_id}", {"type": "dutch_accepted", "auction_id": auction_id, "finalPrice": price, "status": "AWARDED"})
        await clear_auction_schedule(auction_id)
        return {"message": f"Accepted at ₹{price:g}", "bid": serialize(bid), "auction": hide_private_fields(await get_auction_or_404(auction_id), user)}
    finally:
        await release_auction_processing_lock(lock_handle)


@api_router.get("/auctions/{auction_id}/bids/mine")
async def my_bids(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    bids = await db.bids.find({"auction_id": auction_id, "bidder_id": user["id"]}, {"_id": 0}).sort("timestamp", -1).to_list(100)
    return serialize(bids)


@api_router.get("/auctions/{auction_id}/seller/bids")
async def seller_bids(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"] and user.get("role") != "platform_admin":
        raise HTTPException(status_code=403, detail="Seller view required")
    bids = await db.bids.find({"auction_id": auction_id}, {"_id": 0, "bidder_id": 0}).sort("timestamp", -1).to_list(200)
    return serialize(bids)


@api_router.post("/auctions/join/{join_code}")
async def join_by_code(join_code: str, user: Dict[str, Any] = Depends(get_current_user)):
    require_verified(user)
    auction = await db.auctions.find_one({"code": join_code.upper()}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Auction code not found")
    auction = await archive_auction_if_due(auction) or auction
    if auction.get("status") == "CANCELLED":
        raise HTTPException(status_code=400, detail="This auction code has expired")
    if auction.get("status") == "ARCHIVED":
        raise HTTPException(status_code=400, detail="This auction code has expired")
    await db.auctions.update_one({"id": auction["id"]}, {"$addToSet": {"joined_user_ids": user["id"]}})
    await notify(auction["seller_id"], "Private auction joined", f"{user['display_name']} joined by code", auction["id"])
    await audit("AUCTION_JOINED_BY_CODE", user["id"], "auction", auction["id"])
    return {"message": "Access granted", "auction_id": auction["id"]}


@api_router.post("/auctions/join/link/{share_token}")
async def join_by_share_link(share_token: str, user: Dict[str, Any] = Depends(get_current_user)):
    require_verified(user)
    auction = await db.auctions.find_one({"share_token": share_token}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Private auction link not found")
    auction = await archive_auction_if_due(auction) or auction
    if auction.get("status") == "CANCELLED":
        raise HTTPException(status_code=400, detail="This private auction link has expired")
    if auction.get("status") == "ARCHIVED":
        raise HTTPException(status_code=400, detail="This private auction link has expired")
    await db.auctions.update_one({"id": auction["id"]}, {"$addToSet": {"joined_user_ids": user["id"]}})
    await notify(auction["seller_id"], "Private auction joined", f"{user['display_name']} joined by share link", auction["id"])
    await audit("AUCTION_JOINED_BY_LINK", user["id"], "auction", auction["id"])
    return {"message": "Access granted", "auction_id": auction["id"]}


@api_router.get("/auctions/{auction_id}/share-link")
async def get_share_link(auction_id: str, request: Request, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"] and user.get("role") != "platform_admin":
        raise HTTPException(status_code=403, detail="Only seller or platform admin can view share link")
    token = auction.get("share_token")
    if not token:
        raise HTTPException(status_code=404, detail="Share link unavailable")
    base_url = os.environ.get("APP_BASE_URL", str(request.base_url).rstrip("/"))
    return {"share_token": token, "share_path": f"/join/{token}", "share_api_path": f"/api/auctions/join/link/{token}", "share_url": f"{base_url}/join/{token}"}


@api_router.post("/auctions/{auction_id}/invites")
async def invite_user(auction_id: str, data: InviteIn, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"]:
        raise HTTPException(status_code=403, detail="Only seller can invite")
    if auction.get("visibility") != "private":
        raise HTTPException(status_code=400, detail="Invites are only available for private auctions")
    if auction.get("status") not in ["DRAFT", "PUBLISHED"]:
        raise HTTPException(status_code=400, detail="Invites cannot be sent once OPEN")
    invitee_value = data.invitee.strip()
    invitee = await db.users.find_one({"$or": [{"email": invitee_value.lower()}, {"display_name": {"$regex": f"^{re.escape(invitee_value)}$", "$options": "i"}}]}, {"_id": 0})
    if any(
        (invitee and existing.get("user_id") == invitee.get("id")) or existing.get("invitee", "").lower() == invitee_value.lower()
        for existing in auction.get("invitees", [])
        if existing.get("status") in ["Pending", "Accepted"]
    ):
        raise HTTPException(status_code=400, detail="This user already has an active invite for the auction")
    invite = {"id": new_id(), "invitee": invitee_value, "user_id": invitee.get("id") if invitee else None, "status": "Pending", "created_at": now_utc()}
    update: Dict[str, Any] = {"$push": {"invitees": invite}}
    if invite.get("user_id"):
        update["$addToSet"] = {"invited_user_ids": invite["user_id"]}
    await db.auctions.update_one({"id": auction_id}, update)
    if invite.get("user_id"):
        await notify(invite["user_id"], "Private auction invite", f"You were invited to {auction['title']}", auction_id)
        await ws_manager.emit_user(invite["user_id"], {"type": "auction_invite", "auction_id": auction_id, "invite": invite})
    await audit("AUCTION_INVITE_SENT", user["id"], "auction", auction_id, {"invitee": invitee_value})
    return serialize(invite)


@api_router.get("/invites")
async def list_invites(user: Dict[str, Any] = Depends(get_current_user)):
    auctions = await db.auctions.find({"invitees.user_id": user["id"], "status": {"$nin": ["CANCELLED", "AWARDED", "FAILED", "ARCHIVED"]}}, {"_id": 0}).to_list(200)
    output = []
    for auction in auctions:
        for invite in auction.get("invitees", []):
            if invite.get("user_id") == user["id"]:
                output.append({"invite": serialize(invite), "auction": hide_private_fields(auction, user)})
    return output


@api_router.post("/auctions/{auction_id}/invites/{invite_id}/accept")
async def accept_invite(auction_id: str, invite_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    invite = next((i for i in auction.get("invitees", []) if i.get("id") == invite_id and i.get("user_id") == user["id"]), None)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if invite.get("status") != "Pending":
        raise HTTPException(status_code=400, detail="This invite is no longer pending")
    if auction.get("status") not in ["DRAFT", "PUBLISHED"]:
        raise HTTPException(status_code=400, detail="This invite has expired because bidding has started or the auction has closed")
    await db.auctions.update_one({"id": auction_id, "invitees.id": invite_id}, {"$set": {"invitees.$.status": "Accepted", "invitees.$.responded_at": now_utc()}, "$addToSet": {"joined_user_ids": user["id"], "invited_user_ids": user["id"]}})
    await notify(auction["seller_id"], "Invite accepted", f"{user['display_name']} accepted the private auction invite", auction_id)
    await audit("AUCTION_INVITE_ACCEPTED", user["id"], "auction", auction_id, {"invite_id": invite_id})
    return {"message": "Invite accepted", "auction_id": auction_id}


@api_router.post("/auctions/{auction_id}/invites/{invite_id}/decline")
async def decline_invite(auction_id: str, invite_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    invite = next((i for i in auction.get("invitees", []) if i.get("id") == invite_id and i.get("user_id") == user["id"]), None)
    if not invite:
        raise HTTPException(status_code=404, detail="Invite not found")
    if invite.get("status") != "Pending":
        raise HTTPException(status_code=400, detail="This invite is no longer pending")
    await db.auctions.update_one({"id": auction_id, "invitees.id": invite_id}, {"$set": {"invitees.$.status": "Declined", "invitees.$.responded_at": now_utc()}, "$pull": {"invited_user_ids": user["id"], "joined_user_ids": user["id"]}})
    await notify(auction["seller_id"], "Invite declined", f"{user['display_name']} declined the private auction invite", auction_id)
    await audit("AUCTION_INVITE_DECLINED", user["id"], "auction", auction_id, {"invite_id": invite_id})
    return {"message": "Invite declined"}


@api_router.post("/auctions/{auction_id}/watch")
async def watch_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if not can_access(auction, user):
        raise HTTPException(status_code=403, detail="You do not have access to this auction")
    if user["id"] == auction.get("seller_id"):
        raise HTTPException(status_code=400, detail="You cannot watch your own auction")
    await db.auctions.update_one({"id": auction_id}, {"$addToSet": {"watchers": user["id"]}})
    await db.watchlist.update_one({"user_id": user["id"], "auction_id": auction_id}, {"$set": {"user_id": user["id"], "auction_id": auction_id, "created_at": now_utc()}}, upsert=True)
    return {"message": "Added to watchlist"}


@api_router.delete("/auctions/{auction_id}/watch")
async def unwatch_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    await db.auctions.update_one({"id": auction_id}, {"$pull": {"watchers": user["id"]}})
    await db.watchlist.delete_one({"user_id": user["id"], "auction_id": auction_id})
    return {"message": "Removed from watchlist"}


@api_router.get("/watchlist")
async def get_watchlist(user: Dict[str, Any] = Depends(get_current_user)):
    rows = await db.watchlist.find({"user_id": user["id"]}, {"_id": 0}).to_list(100)
    ids = [r["auction_id"] for r in rows]
    auctions = await db.auctions.find({"id": {"$in": ids}}, {"_id": 0}).to_list(100)
    return serialize([hide_private_fields(a, user) for a in auctions])


@api_router.post("/auctions/{auction_id}/relist")
async def relist_auction(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if user["id"] != auction["seller_id"]:
        raise HTTPException(status_code=403, detail="Only seller can relist")
    # Plan §7.9: Allow re-list from FAILED (and also CANCELLED for seller convenience)
    if auction["status"] not in ["FAILED", "CANCELLED"]:
        raise HTTPException(status_code=400, detail="Only FAILED or CANCELLED auctions can be re-listed")
    clone = {k: auction.get(k) for k in ["title", "description", "category", "condition", "photos", "auction_type", "visibility", "starting_price", "increment_amount", "reserve_price", "ceiling_price", "decrement_amount", "reserve_floor", "floor_price", "decrement_interval_seconds", "duration_minutes", "anti_snipe_window_minutes", "anti_snipe_extension_minutes", "max_extensions"]}
    model = AuctionIn(**{k: v for k, v in clone.items() if v is not None})
    return await create_auction(model, user)


@api_router.get("/notifications")
async def notifications(user: Dict[str, Any] = Depends(get_current_user)):
    items = await db.notifications.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(200)
    unread = sum(1 for i in items if not i.get("read"))
    return {"items": serialize(items), "unread": unread}


@api_router.post("/notifications/{notification_id}/read")
async def mark_notification(notification_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    await db.notifications.update_one({"id": notification_id, "user_id": user["id"]}, {"$set": {"read": True}})
    return {"message": "Notification marked read"}


@api_router.post("/notifications/read-all")
async def mark_all_notifications(user: Dict[str, Any] = Depends(get_current_user)):
    await db.notifications.update_many({"user_id": user["id"]}, {"$set": {"read": True}})
    return {"message": "All notifications marked read"}


@api_router.post("/reviews")
async def create_review(data: ReviewIn, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(data.auction_id)
    if auction.get("status") != "AWARDED":
        raise HTTPException(status_code=400, detail="Reviews are only available after an auction is awarded")
    if now_utc() < ensure_utc(auction.get("review_unlock_at", now_utc())):
        raise HTTPException(status_code=400, detail="Reviews unlock 1 hour after the auction is awarded")
    if now_utc() > ensure_utc(auction.get("review_lock_at", now_utc() + timedelta(days=1))):
        raise HTTPException(status_code=400, detail="Review window has closed")
    allowed = (user["id"] == auction.get("winner_id") and data.reviewee_id == auction.get("seller_id")) or (user["id"] == auction.get("seller_id") and data.reviewee_id == auction.get("winner_id"))
    if not allowed:
        raise HTTPException(status_code=403, detail="Only the winner can review the seller and only the seller can review the winner")
    if data.rating < 1 or data.rating > 5:
        raise HTTPException(status_code=400, detail="Rating must be 1â€“5 stars")
    if await db.reviews.find_one({"auction_id": data.auction_id, "reviewer_id": user["id"], "reviewee_id": data.reviewee_id}):
        raise HTTPException(status_code=400, detail="Review already submitted")
    review = {
        "id": new_id(),
        "auction_id": data.auction_id,
        "tenant_id": auction.get("tenant_id"),
        "reviewer_id": user["id"],
        "reviewee_id": data.reviewee_id,
        "reviewer_display_name": user.get("display_name"),
        "rating": data.rating,
        "comment": strip_html(data.comment)[:500],
        "category": auction.get("category"),
        "flagged": False,
        "removed": False,
        "created_at": now_utc(),
    }
    await db.reviews.insert_one(review)
    reviews = await db.reviews.find({"reviewee_id": data.reviewee_id, "removed": {"$ne": True}}, {"_id": 0}).to_list(10000)
    avg = sum(r["rating"] for r in reviews) / len(reviews)
    await db.users.update_one({"id": data.reviewee_id}, {"$set": {"rating_avg": round(avg, 1), "rating_count": len(reviews)}})
    await audit("REVIEW_SUBMITTED", user["id"], "review", review["id"], {"tenant_id": auction.get("tenant_id"), "auction_id": data.auction_id})
    return serialize(review)


@api_router.post("/reviews/{review_id}/flag")
async def flag_review(review_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    await db.reviews.update_one({"id": review_id}, {"$set": {"flagged": True, "flagged_by": user["id"], "flagged_at": now_utc()}})
    review = await db.reviews.find_one({"id": review_id}, {"_id": 0, "tenant_id": 1, "auction_id": 1})
    await audit("REVIEW_FLAGGED", user["id"], "review", review_id, {"tenant_id": (review or {}).get("tenant_id"), "auction_id": (review or {}).get("auction_id")})
    return {"message": "Review flagged for moderation"}


async def filter_reviews_for_admin_scope(rows: List[Dict[str, Any]], admin: Dict[str, Any]) -> List[Dict[str, Any]]:
    if admin.get("role") != "university_admin":
        return rows
    allowed_tenant = admin.get("tenant_id")
    if not allowed_tenant:
        return []
    auction_ids = [row.get("auction_id") for row in rows if row.get("auction_id")]
    auctions = await db.auctions.find({"id": {"$in": auction_ids}}, {"_id": 0, "id": 1, "tenant_id": 1}).to_list(max(len(auction_ids), 1))
    auction_tenants = {auction["id"]: auction.get("tenant_id") for auction in auctions}
    return [row for row in rows if row.get("tenant_id") == allowed_tenant or auction_tenants.get(row.get("auction_id")) == allowed_tenant]


async def filter_audit_rows_for_admin_scope(rows: List[Dict[str, Any]], admin: Dict[str, Any]) -> List[Dict[str, Any]]:
    if admin.get("role") != "university_admin":
        return rows
    allowed_tenant = admin.get("tenant_id")
    if not allowed_tenant:
        return []
    auction_cache: Dict[str, Optional[Dict[str, Any]]] = {}
    user_cache: Dict[str, Optional[Dict[str, Any]]] = {}
    review_cache: Dict[str, Optional[Dict[str, Any]]] = {}

    async def get_auction_cached(auction_id: Optional[str]) -> Optional[Dict[str, Any]]:
        if not auction_id:
            return None
        if auction_id not in auction_cache:
            auction_cache[auction_id] = await db.auctions.find_one({"id": auction_id}, {"_id": 0, "tenant_id": 1})
        return auction_cache[auction_id]

    async def get_user_cached(user_id: Optional[str]) -> Optional[Dict[str, Any]]:
        if not user_id:
            return None
        if user_id not in user_cache:
            user_cache[user_id] = await db.users.find_one({"id": user_id}, {"_id": 0, "tenant_id": 1})
        return user_cache[user_id]

    async def get_review_cached(review_id: Optional[str]) -> Optional[Dict[str, Any]]:
        if not review_id:
            return None
        if review_id not in review_cache:
            review_cache[review_id] = await db.reviews.find_one({"id": review_id}, {"_id": 0, "tenant_id": 1, "auction_id": 1})
        return review_cache[review_id]

    filtered = []
    for row in rows:
        details = row.get("details", {}) or {}
        if details.get("tenant_id") == allowed_tenant:
            filtered.append(row)
            continue
        entity_type = row.get("entity_type")
        entity_id = row.get("entity_id")
        include = False
        if entity_type == "tenant":
            include = entity_id == allowed_tenant
        elif entity_type == "auction":
            auction = await get_auction_cached(entity_id)
            include = bool(auction and auction.get("tenant_id") == allowed_tenant)
        elif entity_type == "user":
            scoped_user = await get_user_cached(entity_id)
            include = bool(scoped_user and scoped_user.get("tenant_id") == allowed_tenant)
        elif entity_type == "review":
            review = await get_review_cached(entity_id)
            if review and review.get("tenant_id") == allowed_tenant:
                include = True
            elif review:
                auction = await get_auction_cached(review.get("auction_id"))
                include = bool(auction and auction.get("tenant_id") == allowed_tenant)
        elif entity_type == "dispute":
            dispute = await db.disputes.find_one({"id": entity_id}, {"_id": 0, "tenant_id": 1})
            include = bool(dispute and dispute.get("tenant_id") == allowed_tenant)
        if not include:
            actor = await get_user_cached(row.get("actor_id"))
            include = bool(actor and actor.get("tenant_id") == allowed_tenant)
        if include:
            filtered.append(row)
    return filtered


@api_router.post("/auctions/{auction_id}/disputes")
async def create_dispute(auction_id: str, data: DisputeIn, user: Dict[str, Any] = Depends(get_current_user)):
    auction = await get_auction_or_404(auction_id)
    if auction.get("status") not in ["AWARDED", "ARCHIVED"]:
        raise HTTPException(status_code=400, detail="Disputes can only be submitted after an auction is awarded")
    if user["id"] not in [auction.get("seller_id"), auction.get("winner_id")]:
        raise HTTPException(status_code=403, detail="Only the seller or winner can submit a dispute for this auction")
    if now_utc() > ensure_utc(auction.get("review_lock_at", now_utc() + timedelta(days=1))):
        raise HTTPException(status_code=400, detail="The 30-day dispute window has closed")
    dispute = {
        "id": new_id(),
        "auction_id": auction_id,
        "tenant_id": auction.get("tenant_id"),
        "reporter_id": user["id"],
        "seller_id": auction.get("seller_id"),
        "winner_id": auction.get("winner_id"),
        "category": strip_html(data.category or "non_completion")[:80],
        "details": strip_html(data.details)[:1000],
        "status": "OPEN",
        "created_at": now_utc(),
    }
    try:
        await db.disputes.insert_one(dispute)
    except Exception:
        raise HTTPException(status_code=400, detail="You have already submitted a dispute for this auction")
    platform_admins = await db.users.find({"role": "platform_admin", "suspended": {"$ne": True}}, {"_id": 0, "id": 1}).to_list(50)
    for admin_row in platform_admins:
        await notify(admin_row["id"], "New dispute report", f"A dispute was submitted for {auction['title']}", auction_id, "high")
    counterpart_id = auction.get("winner_id") if user["id"] == auction.get("seller_id") else auction.get("seller_id")
    await notify(counterpart_id, "Dispute reported", f"A dispute was opened on {auction['title']}. Platform Admin will review it.", auction_id, "high")
    await audit("DISPUTE_REPORTED", user["id"], "dispute", dispute["id"], {"auction_id": auction_id, "tenant_id": auction.get("tenant_id"), "category": dispute["category"]})
    return serialize(dispute)


@api_router.get("/users/me/disputes")
async def my_disputes(user: Dict[str, Any] = Depends(get_current_user)):
    rows = await db.disputes.find({"$or": [{"reporter_id": user["id"]}, {"seller_id": user["id"]}, {"winner_id": user["id"]}]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return serialize(rows)


@api_router.get("/admin/disputes")
async def admin_disputes(user: Dict[str, Any] = Depends(get_current_user)):
    require_admin(user)
    rows = await db.disputes.find({}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return serialize(rows)


@api_router.post("/admin/disputes/{dispute_id}/resolve")
async def resolve_dispute(dispute_id: str, data: DisputeResolveIn, admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin(admin)
    dispute = await db.disputes.find_one({"id": dispute_id}, {"_id": 0})
    if not dispute:
        raise HTTPException(status_code=404, detail="Dispute not found")
    new_status = strip_html(data.status).upper()
    if new_status not in ["RESOLVED", "DISMISSED", "ACTION_TAKEN"]:
        raise HTTPException(status_code=400, detail="Resolution status must be RESOLVED, DISMISSED, or ACTION_TAKEN")
    resolution = strip_html(data.resolution)[:1000]
    updates = {"status": new_status, "resolution": resolution, "resolved_at": now_utc(), "resolved_by": admin["id"]}
    await db.disputes.update_one({"id": dispute_id}, {"$set": updates})
    for user_id in {dispute.get("reporter_id"), dispute.get("seller_id"), dispute.get("winner_id")}:
        await notify(user_id, "Dispute resolved", resolution or f"Dispute status updated to {new_status}", dispute.get("auction_id"), "high")
    await audit("DISPUTE_RESOLVED", admin["id"], "dispute", dispute_id, {"tenant_id": dispute.get("tenant_id"), "status": new_status})
    return {"message": "Dispute resolved"}


@api_router.get("/admin/users")
async def admin_users(user: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(user)
    query = {} if user.get("role") == "platform_admin" else {"tenant_id": user.get("tenant_id")}
    rows = await db.users.find(query, {"_id": 0, "password_hash": 0, "verification_token": 0, "reset_token": 0}).sort("created_at", -1).to_list(1000)
    return serialize(rows)


@api_router.get("/admin/auctions")
async def admin_auctions(status: str = "", seller_id: str = "", category: str = "", user: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(user)
    await archive_due_auctions()
    query: Dict[str, Any] = {}
    if user.get("role") == "university_admin":
        query["tenant_id"] = user.get("tenant_id")
    if status:
        query["status"] = status.upper()
    if seller_id:
        query["seller_id"] = seller_id
    if category:
        query["category"] = category
    rows = await db.auctions.find(query, {"_id": 0}).sort("created_at", -1).to_list(500)
    return serialize([hide_private_fields(row, user) for row in rows])


@api_router.post("/admin/auctions/{auction_id}/remove")
async def remove_auction_by_moderation(auction_id: str, data: Dict[str, Any], admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(admin)
    auction = await get_auction_or_404(auction_id)
    if admin.get("role") == "university_admin" and auction.get("tenant_id") != admin.get("tenant_id"):
        raise HTTPException(status_code=403, detail="University admins can only moderate auctions in their university")
    if auction.get("status") in ["AWARDED", "FAILED", "CANCELLED", "ARCHIVED"]:
        raise HTTPException(status_code=400, detail="Only active or scheduled auctions can be removed by moderation")
    reason = strip_html(data.get("reason", "Removed by moderation"))[:500]
    watchers = list(set(auction.get("watchers", [])))
    await db.auctions.update_one(
        {"id": auction_id},
        {"$set": {"status": "CANCELLED", "moderation_remove_reason": reason, "closed_at": now_utc(), "updated_at": now_utc(), "watchers": []}},
    )
    await clear_auction_schedule(auction_id)
    bidder_ids = await db.bids.distinct("bidder_id", {"auction_id": auction_id})
    await notify(auction.get("seller_id"), "Auction removed by moderation", reason, auction_id, "high")
    for bidder_id in bidder_ids:
        await notify(bidder_id, "Auction removed by moderation", f"This auction was removed by moderation: {reason}", auction_id, "high")
    for watcher in watchers:
        await notify(watcher, "Watchlisted auction removed", f"A watchlisted auction was removed by moderation: {auction['title']}", auction_id)
    await db.watchlist.delete_many({"auction_id": auction_id})
    await audit("AUCTION_REMOVED_BY_MODERATION", admin["id"], "auction", auction_id, {"reason": reason, "tenant_id": auction.get("tenant_id")})
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_closed", "auction_id": auction_id, "status": "CANCELLED"})
    return {"message": "Auction removed by moderation"}


@api_router.patch("/admin/users/{user_id}/suspend")
async def suspend_user(user_id: str, data: Dict[str, Any], admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(admin)
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if admin.get("role") == "university_admin" and target.get("tenant_id") != admin.get("tenant_id"):
        raise HTTPException(status_code=403, detail="University admins can only suspend users in their university")
    open_seller = await db.auctions.count_documents({"seller_id": user_id, "status": {"$in": ["OPEN", "EXTENDED"]}})
    if admin.get("role") == "university_admin" and open_seller:
        raise HTTPException(status_code=400, detail="University Admins cannot suspend sellers with active open auctions â€” escalate to Platform Admin")
    if admin.get("role") == "platform_admin" and open_seller and bool(data.get("suspended", True)):
        open_action = (data.get("open_auction_action") or "").strip().lower()
        if open_action not in ["cancel", "allow_complete"]:
            raise HTTPException(status_code=400, detail="Platform Admin must choose open_auction_action: cancel or allow_complete when suspending a seller with OPEN/EXTENDED auctions")
    suspend = bool(data.get("suspended", True))
    await db.users.update_one({"id": user_id}, {"$set": {"suspended": suspend, "suspension_reason": strip_html(data.get("reason", "")), "suspended_at": now_utc() if suspend else None}})
    if suspend:
        await recompute_ranking_after_user_suspension(user_id)
        await db.proxy_bids.update_many({"bidder_id": user_id}, {"$set": {"active": False, "cancelled_reason": "USER_SUSPENDED"}})
        draft_ids = await db.auctions.find({"seller_id": user_id, "status": {"$in": ["DRAFT", "PUBLISHED"]}}, {"_id": 0, "id": 1}).to_list(1000)
        await db.auctions.update_many({"seller_id": user_id, "status": {"$in": ["DRAFT", "PUBLISHED"]}}, {"$set": {"status": "CANCELLED", "failure_reason": "SELLER_SUSPENDED"}})
        for a in draft_ids:
            await clear_auction_schedule(a["id"])
            await audit("AUCTION_CANCELLED_SELLER_SUSPENDED", admin["id"], "auction", a["id"])
        if open_seller and admin.get("role") == "platform_admin" and (data.get("open_auction_action") or "").strip().lower() == "cancel":
            open_ids = await db.auctions.find({"seller_id": user_id, "status": {"$in": ["OPEN", "EXTENDED"]}}, {"_id": 0, "id": 1}).to_list(1000)
            for row in open_ids:
                await force_cancel(row["id"], {"reason": f"Seller suspended: {strip_html(data.get('reason', 'Platform moderation action'))}"}, admin)
    await audit("USER_SUSPENDED" if suspend else "USER_UNSUSPENDED", admin["id"], "user", user_id, {"reason": data.get("reason")})
    await notify(user_id, "Account suspended" if suspend else "Account restored", data.get("reason", "Admin action"), None, "high")
    return {"message": "User suspension updated"}


@api_router.post("/admin/auctions/{auction_id}/force-cancel")
async def force_cancel(auction_id: str, data: Dict[str, Any], admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin(admin)
    auction = await get_auction_or_404(auction_id)
    reason = strip_html(data.get("reason", "Platform administration cancellation"))
    watchers = list(set(auction.get("watchers", [])))
    await db.auctions.update_one({"id": auction_id}, {"$set": {"status": "CANCELLED", "force_cancel_reason": reason, "closed_at": now_utc(), "watchers": []}})
    await clear_auction_schedule(auction_id)
    await notify(auction["seller_id"], "Auction force-cancelled", reason, auction_id, "high")
    bidders = await db.bids.distinct("bidder_id", {"auction_id": auction_id})
    for bidder in bidders:
        await notify(bidder, "Auction force-cancelled", "This auction was cancelled by platform administration. Any bids placed have been voided.", auction_id, "high")
    for watcher in watchers:
        await notify(watcher, "Watchlisted auction cancelled", f"An auction on your watchlist was cancelled by platform administration: {auction['title']}", auction_id)
    await db.watchlist.delete_many({"auction_id": auction_id})
    await audit("AUCTION_FORCE_CANCELLED", admin["id"], "auction", auction_id, {"reason": reason})
    await ws_manager.emit_room(f"auction:{auction_id}", {"type": "auction_closed", "auction_id": auction_id, "status": "CANCELLED"})
    return {"message": "Auction force-cancelled"}


@api_router.get("/admin/audit")
async def audit_log(
    entity_type: str = "",
    action: str = "",
    actor_id: str = "",
    date_from: str = "",
    date_to: str = "",
    user: Dict[str, Any] = Depends(get_current_user),
):
    require_admin_or_uni(user)
    query = {}
    if entity_type:
        query["entity_type"] = entity_type
    if action:
        query["action"] = {"$regex": re.escape(action), "$options": "i"}
    if actor_id:
        query["actor_id"] = actor_id
    if date_from or date_to:
        timestamp_filter: Dict[str, Any] = {}
        if date_from:
            try:
                timestamp_filter["$gte"] = ensure_utc(datetime.fromisoformat(date_from.replace("Z", "+00:00")))
            except Exception:
                raise HTTPException(status_code=400, detail="Invalid date_from format")
        if date_to:
            try:
                timestamp_filter["$lte"] = ensure_utc(datetime.fromisoformat(date_to.replace("Z", "+00:00")))
            except Exception:
                raise HTTPException(status_code=400, detail="Invalid date_to format")
        query["timestamp"] = timestamp_filter
    rows = await db.audit_log.find(query, {"_id": 0}).sort("timestamp", -1).to_list(500)
    rows = await filter_audit_rows_for_admin_scope(rows, user)
    return serialize(rows)


@api_router.get("/admin/reports")
async def reports(user: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(user)
    auction_query = {} if user.get("role") == "platform_admin" else {"tenant_id": user.get("tenant_id")}
    user_query = {"account_status": {"$nin": ["PENDING_DELETION", "DELETED"]}, "suspended": {"$ne": True}}
    if user.get("role") == "university_admin":
        user_query["tenant_id"] = user.get("tenant_id")
    auctions = await db.auctions.find(auction_query, {"_id": 0}).to_list(10000)
    users_count = await db.users.count_documents(user_query)
    bids_count = await db.bids.count_documents({"auction_id": {"$in": [a["id"] for a in auctions]}}) if auctions else 0
    formats: Dict[str, int] = {}
    total_value = 0
    awarded = 0
    for a in auctions:
        formats[a.get("auction_type", "unknown")] = formats.get(a.get("auction_type", "unknown"), 0) + 1
        if a.get("status") == "AWARDED":
            awarded += 1
            total_value += float(a.get("winning_amount") or 0)
    return {"auctions_created": len(auctions), "bids_placed": bids_count, "active_users": users_count, "format_breakdown": formats, "average_auction_value": round(total_value / awarded, 2) if awarded else 0}


@api_router.get("/admin/reviews/flagged")
async def flagged_reviews(user: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(user)
    rows = await db.reviews.find({"flagged": True, "removed": {"$ne": True}}, {"_id": 0}).to_list(200)
    rows = await filter_reviews_for_admin_scope(rows, user)
    return [review_public_view(row) for row in rows]


@api_router.post("/admin/reviews/{review_id}/remove")
async def remove_review(review_id: str, data: Dict[str, Any], admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin(admin)
    review = await db.reviews.find_one({"id": review_id}, {"_id": 0})
    if not review:
        raise HTTPException(status_code=404, detail="Review not found")
    await db.reviews.update_one({"id": review_id}, {"$set": {"removed": True, "remove_reason": strip_html(data.get("reason", "Policy violation")), "removed_at": now_utc(), "removed_by": admin["id"]}})
    remaining = await db.reviews.find({"reviewee_id": review["reviewee_id"], "removed": {"$ne": True}}, {"_id": 0}).to_list(10000)
    if remaining:
        avg = sum(r["rating"] for r in remaining) / len(remaining)
        await db.users.update_one({"id": review["reviewee_id"]}, {"$set": {"rating_avg": round(avg, 1), "rating_count": len(remaining)}})
    else:
        await db.users.update_one({"id": review["reviewee_id"]}, {"$set": {"rating_avg": 0, "rating_count": 0}})
    await notify(review["reviewer_id"], "Review removed", data.get("reason", "Your review was removed by platform administration"), None, "high")
    await audit("REVIEW_REMOVED", admin["id"], "review", review_id, {"reason": data.get("reason"), "tenant_id": review.get("tenant_id"), "auction_id": review.get("auction_id")})
    return {"message": "Review removed"}


@api_router.post("/admin/affiliations/{user_id}/approve")
async def approve_affiliation(user_id: str, admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(admin)
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target or not target.get("manual_affiliation_tenant_id"):
        raise HTTPException(status_code=404, detail="Pending affiliation not found")
    tenant = await db.tenants.find_one({"id": target["manual_affiliation_tenant_id"]}, {"_id": 0})
    if admin.get("role") == "university_admin" and admin.get("tenant_id") != tenant.get("id"):
        raise HTTPException(status_code=403, detail="Cannot approve outside your university")
    await db.users.update_one({"id": user_id}, {"$set": {"tenant_id": tenant["id"], "university_name": tenant["name"], "manual_affiliation_status": "APPROVED"}})
    await audit("AFFILIATION_APPROVED", admin["id"], "user", user_id)
    return {"message": "Affiliation approved"}


@api_router.post("/admin/affiliations/{user_id}/reject")
async def reject_affiliation(user_id: str, data: Dict[str, Any] = {}, admin: Dict[str, Any] = Depends(get_current_user)):
    require_admin_or_uni(admin)
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target or not target.get("manual_affiliation_tenant_id"):
        raise HTTPException(status_code=404, detail="Pending affiliation not found")
    tenant = await db.tenants.find_one({"id": target["manual_affiliation_tenant_id"]}, {"_id": 0})
    if admin.get("role") == "university_admin" and admin.get("tenant_id") != (tenant or {}).get("id"):
        raise HTTPException(status_code=403, detail="Cannot reject outside your university")
    reason = strip_html(data.get("reason", "Affiliation rejected")) if isinstance(data, dict) else "Affiliation rejected"
    await db.users.update_one({"id": user_id}, {"$set": {"manual_affiliation_status": "REJECTED"}, "$unset": {"manual_affiliation_tenant_id": ""}})
    await notify(user_id, "Affiliation rejected", reason, None)
    await audit("AFFILIATION_REJECTED", admin["id"], "user", user_id, {"reason": reason})
    return {"message": "Affiliation rejected"}


@api_router.get("/notifications/unread-count")
async def unread_notification_count(user: Dict[str, Any] = Depends(get_current_user)):
    """Plan §6.9/US39: Lightweight endpoint for unread notification badge count."""
    count = await db.notifications.count_documents({"user_id": user["id"], "read": False})
    return {"unread": count}


# ──────────────────────────────────────────────────────────────────────────
# Payments (Razorpay, platform-escrow model)
#
# Flow: winner clicks Pay Now → backend creates a Razorpay Order →
# Razorpay Checkout (frontend) collects money → frontend posts back signed
# verification payload → auction.payment_status flips to PAID. A webhook
# also flips the same field independently in case the user closes the tab.
# Admin manually releases funds after the review window.
# ──────────────────────────────────────────────────────────────────────────


class PaymentVerifyIn(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str


def _ensure_razorpay_configured():
    if razorpay_client is None:
        raise HTTPException(status_code=503, detail="Payment gateway is not configured on the server")


@api_router.post("/auctions/{auction_id}/payment/order")
async def create_payment_order(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    """Winner-only: create a Razorpay Order for the winning_amount."""
    _ensure_razorpay_configured()
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.get("status") != "AWARDED":
        raise HTTPException(status_code=400, detail="Auction is not awarded yet")
    if auction.get("winner_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Only the winner can pay for this auction")
    if auction.get("payment_status") in ("PAID", "RELEASED"):
        raise HTTPException(status_code=400, detail="This auction is already paid")
    amount = auction.get("winning_amount")
    if amount is None or float(amount) <= 0:
        raise HTTPException(status_code=400, detail="Winning amount missing — cannot start payment")
    amount_paise = int(round(float(amount) * 100))

    rzp_order = razorpay_client.order.create({
        "amount": amount_paise,
        "currency": "INR",
        "receipt": f"auc_{auction_id[:24]}",
        "notes": {
            "auction_id": auction_id,
            "winner_id": user["id"],
            "seller_id": auction.get("seller_id", ""),
            "auction_title": (auction.get("title") or "")[:200],
        },
    })

    payment_doc = {
        "id": str(uuid.uuid4()),
        "auction_id": auction_id,
        "tenant_id": auction.get("tenant_id"),
        "payer_id": user["id"],
        "seller_id": auction.get("seller_id"),
        "amount": float(amount),
        "currency": "INR",
        "razorpay_order_id": rzp_order["id"],
        "razorpay_payment_id": None,
        "status": "INITIATED",
        "created_at": now_utc(),
        "paid_at": None,
        "released_at": None,
    }
    await db.payments.insert_one(payment_doc)
    await db.auctions.update_one(
        {"id": auction_id},
        {"$set": {"payment_status": "PAYMENT_INITIATED", "updated_at": now_utc()}},
    )
    await audit("PAYMENT_INITIATED", user["id"], "auction", auction_id, {
        "razorpay_order_id": rzp_order["id"], "amount": float(amount),
    })

    return {
        "razorpay_order_id": rzp_order["id"],
        "amount": amount_paise,
        "currency": "INR",
        "key_id": RAZORPAY_KEY_ID,
        "auction_title": auction.get("title"),
    }


@api_router.post("/auctions/{auction_id}/payment/verify")
async def verify_payment(auction_id: str, data: PaymentVerifyIn, user: Dict[str, Any] = Depends(get_current_user)):
    """Frontend calls this from Razorpay Checkout's success handler."""
    _ensure_razorpay_configured()
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.get("winner_id") != user["id"]:
        raise HTTPException(status_code=403, detail="Only the winner can verify this payment")

    payment = await db.payments.find_one({"razorpay_order_id": data.razorpay_order_id, "auction_id": auction_id}, {"_id": 0})
    if not payment:
        raise HTTPException(status_code=404, detail="Payment record not found")

    try:
        razorpay_client.utility.verify_payment_signature({
            "razorpay_order_id": data.razorpay_order_id,
            "razorpay_payment_id": data.razorpay_payment_id,
            "razorpay_signature": data.razorpay_signature,
        })
    except Exception:
        await db.payments.update_one(
            {"id": payment["id"]},
            {"$set": {"status": "FAILED", "failure_reason": "BAD_SIGNATURE"}},
        )
        raise HTTPException(status_code=400, detail="Invalid payment signature")

    await db.payments.update_one(
        {"id": payment["id"]},
        {"$set": {
            "razorpay_payment_id": data.razorpay_payment_id,
            "razorpay_signature": data.razorpay_signature,
            "status": "CAPTURED",
            "paid_at": now_utc(),
        }},
    )
    if auction.get("payment_status") not in ("PAID", "RELEASED"):
        await db.auctions.update_one(
            {"id": auction_id},
            {"$set": {"payment_status": "PAID", "paid_at": now_utc(), "updated_at": now_utc()}},
        )
        await notify(
            auction.get("seller_id"),
            "Payment received",
            f"The buyer paid ₹{float(auction.get('winning_amount') or 0):g} for {auction.get('title','this auction')}. Funds release after the review window.",
            auction_id, "high",
        )
        await notify(
            user["id"],
            "Payment confirmed",
            f"You paid ₹{float(auction.get('winning_amount') or 0):g} for {auction.get('title','this auction')}.",
            auction_id, "normal",
        )
    await audit("PAYMENT_CAPTURED", user["id"], "auction", auction_id, {
        "razorpay_payment_id": data.razorpay_payment_id, "amount": float(payment.get("amount") or 0),
    })
    return {"ok": True, "payment_status": "PAID"}


@api_router.post("/payments/webhook")
async def razorpay_webhook(request: Request):
    """Authoritative state-change source. Configure URL in Razorpay dashboard."""
    if not RAZORPAY_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="Payment webhook not configured")

    body = await request.body()
    signature = request.headers.get("x-razorpay-signature", "")
    expected = hmac.new(
        RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        body,
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise HTTPException(status_code=400, detail="Bad webhook signature")

    try:
        event = json.loads(body or b"{}")
    except json.JSONDecodeError:
        raise HTTPException(status_code=400, detail="Invalid webhook payload")

    event_type = event.get("event")
    payment_entity = (((event.get("payload") or {}).get("payment") or {}).get("entity") or {})
    rp_order_id = payment_entity.get("order_id")
    if not rp_order_id:
        return {"ok": True, "ignored": True}

    payment = await db.payments.find_one({"razorpay_order_id": rp_order_id}, {"_id": 0})
    if not payment:
        return {"ok": True, "ignored": "unknown_order"}

    if event_type in ("payment.captured", "order.paid") and payment.get("status") != "CAPTURED":
        await db.payments.update_one(
            {"id": payment["id"]},
            {"$set": {
                "razorpay_payment_id": payment_entity.get("id") or payment.get("razorpay_payment_id"),
                "status": "CAPTURED",
                "paid_at": now_utc(),
            }},
        )
        await db.auctions.update_one(
            {"id": payment["auction_id"], "payment_status": {"$nin": ["PAID", "RELEASED"]}},
            {"$set": {"payment_status": "PAID", "paid_at": now_utc(), "updated_at": now_utc()}},
        )
        await audit("PAYMENT_WEBHOOK_CAPTURED", None, "auction", payment["auction_id"], {
            "razorpay_order_id": rp_order_id, "event": event_type,
        })
    elif event_type == "payment.failed":
        await db.payments.update_one(
            {"id": payment["id"]},
            {"$set": {
                "status": "FAILED",
                "failure_reason": payment_entity.get("error_description") or "FAILED",
            }},
        )
        # Revert auction payment_status to UNPAID so the buyer can retry.
        await db.auctions.update_one(
            {"id": payment["auction_id"], "payment_status": "PAYMENT_INITIATED"},
            {"$set": {"payment_status": "UNPAID", "updated_at": now_utc()}},
        )
        await audit("PAYMENT_WEBHOOK_FAILED", None, "auction", payment["auction_id"], {
            "razorpay_order_id": rp_order_id,
        })
    return {"ok": True}


@api_router.get("/auctions/{auction_id}/payments")
async def list_auction_payments(auction_id: str, user: Dict[str, Any] = Depends(get_current_user)):
    """Buyer / seller / admin can read payment attempts for an auction."""
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    is_admin = user.get("role") in ("platform_admin", "university_admin")
    if not is_admin and user["id"] not in (auction.get("winner_id"), auction.get("seller_id")):
        raise HTTPException(status_code=403, detail="Not allowed")
    rows = await db.payments.find({"auction_id": auction_id}, {"_id": 0}).sort("created_at", -1).to_list(50)
    return serialize(rows)


@api_router.get("/admin/payments/awaiting-release")
async def admin_payments_awaiting_release(admin: Dict[str, Any] = Depends(get_current_user)):
    """Admin queue: auctions that are PAID but funds not yet released to seller."""
    require_admin(admin)
    rows = await db.auctions.find(
        {"payment_status": "PAID"},
        {"_id": 0, "id": 1, "title": 1, "winner_id": 1, "seller_id": 1, "winning_amount": 1, "tenant_id": 1, "paid_at": 1, "review_unlock_at": 1, "review_lock_at": 1},
    ).sort("paid_at", 1).to_list(200)
    return serialize(rows)


@api_router.post("/admin/auctions/{auction_id}/release-funds")
async def admin_release_funds(auction_id: str, admin: Dict[str, Any] = Depends(get_current_user)):
    """Mark escrowed funds as released to the seller (after manual UPI/IMPS payout)."""
    require_admin(admin)
    auction = await db.auctions.find_one({"id": auction_id}, {"_id": 0})
    if not auction:
        raise HTTPException(status_code=404, detail="Auction not found")
    if auction.get("payment_status") != "PAID":
        raise HTTPException(status_code=400, detail="Auction is not in PAID state")
    await db.auctions.update_one(
        {"id": auction_id},
        {"$set": {"payment_status": "RELEASED", "released_at": now_utc(), "updated_at": now_utc()}},
    )
    await db.payments.update_many(
        {"auction_id": auction_id, "status": "CAPTURED"},
        {"$set": {"released_at": now_utc(), "released_by": admin["id"]}},
    )
    if auction.get("seller_id"):
        await notify(
            auction["seller_id"],
            "Funds released",
            f"₹{float(auction.get('winning_amount') or 0):g} for {auction.get('title','your auction')} has been released.",
            auction_id, "high",
        )
    await audit("FUNDS_RELEASED", admin["id"], "auction", auction_id, {
        "amount": float(auction.get("winning_amount") or 0),
    })
    return {"message": "Funds marked as released"}


app.add_middleware(CORSMiddleware, allow_credentials=True, allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","), allow_methods=["*"], allow_headers=["*"])
app.include_router(api_router)

if (FRONTEND_BUILD_DIR / "static").exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_BUILD_DIR / "static")), name="static")


@app.get("/{full_path:path}", include_in_schema=False)
async def serve_frontend(full_path: str):
    if not FRONTEND_BUILD_DIR.exists():
        raise HTTPException(status_code=404, detail="Not Found")
    requested = (FRONTEND_BUILD_DIR / full_path).resolve()
    if not requested.is_relative_to(FRONTEND_BUILD_DIR.resolve()):
        raise HTTPException(status_code=404, detail="Not Found")
    if full_path and requested.is_file():
        return FileResponse(requested)
    index_file = FRONTEND_BUILD_DIR / "index.html"
    if index_file.exists():
        return FileResponse(index_file)
    raise HTTPException(status_code=404, detail="Not Found")


@app.on_event("shutdown")
async def shutdown_db_client():
    global scheduler_task
    if scheduler_task:
        scheduler_task.cancel()
        try:
            await scheduler_task
        except Exception:
            pass
    if redis_client is not None:
        try:
            await redis_client.aclose()
        except Exception:
            pass
    client.close()
