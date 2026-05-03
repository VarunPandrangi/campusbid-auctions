"""
Seed 5 test users (4 sellers running each of the 4 auction formats + 1 dedicated bidder),
then place cross-bids so /my-bids, /listings, /watchlist, /dashboard all have content.

Re-runnable: skips work that's already done. Safe to run multiple times.

Run:
    python3 scripts/seed_test_users.py
"""

from __future__ import annotations

import json
import sys
import time
from typing import Any, Dict, List, Optional

import urllib.error
import urllib.request

API_BASE = "http://127.0.0.1:8001/api"
PASSWORD = "Password123!"

ADMIN_EMAIL = "admin@auctionportal.test"
ADMIN_PASSWORD = "Password123!"

TENANT_NAME = "Mahindra University"
TENANT_DOMAIN = "mahindrauniversity.edu.in"

# NOTE: Tharun's email originally given as "@mahindrauniversity.in" (without ".edu").
# Backend auto-affiliates by exact email-domain match against the tenant, so we use
# .edu.in here for all five so they all land in Mahindra University. If you actually
# need .in, register a second tenant with that domain.
USERS: List[Dict[str, Any]] = [
    {
        "name": "Varun",
        "email": "se23ucse137@mahindrauniversity.edu.in",
        "role": "seller_forward",
    },
    {
        "name": "Joy",
        "email": "se23uari169@mahindrauniversity.edu.in",
        "role": "seller_reverse",
    },
    {
        "name": "Pranav",
        "email": "se23uari025@mahindrauniversity.edu.in",
        "role": "seller_sealed",
    },
    {
        "name": "Tharun",
        "email": "se23uari137@mahindrauniversity.edu.in",
        "role": "seller_dutch",
    },
    {
        "name": "Aarav",
        "email": "se23uari200@mahindrauniversity.edu.in",
        "role": "bidder",
    },
]

# Two photos per auction (backend accepts http URLs or data:image/... URLs).
PHOTO_POOL = {
    "textbooks": [
        "https://picsum.photos/seed/textbook-a/640/480",
        "https://picsum.photos/seed/textbook-b/640/480",
    ],
    "services": [
        "https://picsum.photos/seed/services-a/640/480",
        "https://picsum.photos/seed/services-b/640/480",
    ],
    "electronics": [
        "https://picsum.photos/seed/iphone-a/640/480",
        "https://picsum.photos/seed/iphone-b/640/480",
    ],
    "collectibles": [
        "https://picsum.photos/seed/jersey-a/640/480",
        "https://picsum.photos/seed/jersey-b/640/480",
    ],
}


# --------------------------------------------------------------------------- #
# Tiny HTTP client — no third-party deps                                      #
# --------------------------------------------------------------------------- #
def _request(method: str, path: str, *, token: Optional[str] = None, body: Any = None) -> Any:
    url = f"{API_BASE}{path}"
    data = None
    headers = {"Accept": "application/json"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8") or "{}"
            return json.loads(raw)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            payload = json.loads(raw)
        except Exception:
            payload = {"detail": raw}
        raise RuntimeError(f"{method} {path} -> HTTP {exc.code}: {payload}") from None
    except urllib.error.URLError as exc:
        raise RuntimeError(f"{method} {path} -> network error: {exc.reason}") from None


def post(path: str, body: Any = None, token: Optional[str] = None) -> Any:
    return _request("POST", path, token=token, body=body or {})


def get(path: str, token: Optional[str] = None) -> Any:
    return _request("GET", path, token=token)


# --------------------------------------------------------------------------- #
# High-level helpers                                                          #
# --------------------------------------------------------------------------- #
def login(email: str, password: str) -> str:
    return post("/auth/login", {"email": email, "password": password})["access_token"]


def ensure_tenant(admin_token: str) -> Dict[str, Any]:
    raw = get("/tenants")
    tenants = raw if isinstance(raw, list) else raw.get("tenants", [])
    for t in tenants:
        if t.get("domain") == TENANT_DOMAIN:
            print(f"  - Tenant '{t['name']}' already exists ({TENANT_DOMAIN}).")
            return t
    try:
        created = post("/admin/tenants", {"name": TENANT_NAME, "domain": TENANT_DOMAIN}, token=admin_token)
        print(f"  - Created tenant '{TENANT_NAME}' ({TENANT_DOMAIN}).")
        return created
    except RuntimeError as exc:
        # If a different tenant already owns this domain, just continue.
        print(f"  - Tenant create returned: {exc}")
        return {"domain": TENANT_DOMAIN}


def register_or_login(user: Dict[str, Any]) -> str:
    """Register the user (auto-affiliates via email domain). If already registered, just log in."""
    try:
        resp = post(
            "/auth/register",
            {"display_name": user["name"], "email": user["email"], "password": PASSWORD},
        )
        token = resp.get("verification_token")
        if token:
            post("/auth/verify", {"token": token})
            print(f"  - Registered + verified {user['name']} <{user['email']}>")
        else:
            print(f"  - Registered {user['name']} (no verification token returned)")
    except RuntimeError as exc:
        if "already registered" in str(exc).lower():
            print(f"  - {user['name']} already registered; logging in.")
        else:
            raise
    return login(user["email"], PASSWORD)


def already_has_auction(token: str) -> Optional[Dict[str, Any]]:
    raw = get("/auctions/mine/list", token=token)
    listings = raw if isinstance(raw, list) else raw.get("auctions", [])
    if listings:
        return listings[0]
    return None


def create_and_open(token: str, name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    existing = already_has_auction(token)
    if existing:
        print(f"  - {name} already has an auction ({existing['code']}, status={existing['status']}). Skipping create.")
        return existing
    auction = post("/auctions", payload, token=token)
    print(f"  - {name} created auction '{auction['title']}' ({auction['code']})")
    if auction["status"] != "OPEN":
        opened = post(f"/auctions/{auction['id']}/open", token=token)
        print(f"    -> opened ({opened.get('code', auction['code'])} now {opened.get('status', 'OPEN')})")
        return opened
    return auction


def safe_bid(token: str, auction_id: str, body: Dict[str, Any], description: str) -> bool:
    try:
        post(f"/auctions/{auction_id}/bids", body, token=token)
        print(f"    -> {description}: OK")
        return True
    except RuntimeError as exc:
        msg = str(exc)
        if "already submitted" in msg or "cannot bid on your own" in msg:
            print(f"    -> {description}: skipped ({msg.splitlines()[0]})")
            return False
        print(f"    -> {description}: FAILED — {msg}")
        return False


def safe_watch(token: str, auction_id: str, who: str) -> None:
    try:
        post(f"/auctions/{auction_id}/watch", token=token)
        print(f"    -> {who} added to watchlist")
    except RuntimeError as exc:
        if "already" in str(exc).lower():
            print(f"    -> {who} already watching")
        else:
            print(f"    -> watchlist add failed: {exc}")


# --------------------------------------------------------------------------- #
# Auction payload builders                                                    #
# --------------------------------------------------------------------------- #
def forward_payload() -> Dict[str, Any]:
    return {
        "title": "Calculus: Early Transcendentals (Stewart, 8e) — Excellent",
        "description": "Lightly used, no annotations. Pickup near campus library.",
        "category": "textbooks",
        "condition": "like_new",
        "photos": PHOTO_POOL["textbooks"],
        "auction_type": "forward",
        "visibility": "public",
        "starting_price": 600,
        "increment_amount": 50,
        "reserve_price": 800,
        "duration_minutes": 180,
        "anti_snipe_window_minutes": 3,
        "anti_snipe_extension_minutes": 3,
        "max_extensions": 5,
    }


def reverse_payload() -> Dict[str, Any]:
    return {
        "title": "Need a freelance editor for 20-page B.Tech project report",
        "description": "Looking for proofreading + grammar pass within 48 hours. Lowest bid wins.",
        "category": "services",
        "condition": "good",
        "photos": PHOTO_POOL["services"],
        "auction_type": "reverse",
        "visibility": "public",
        "starting_price": 1500,
        "ceiling_price": 1500,
        "decrement_amount": 50,
        "duration_minutes": 240,
        "anti_snipe_window_minutes": 3,
        "anti_snipe_extension_minutes": 3,
        "max_extensions": 5,
    }


def sealed_payload() -> Dict[str, Any]:
    return {
        "title": "iPhone 12 (128GB, Blue) — barely used, with original box",
        "description": "Battery health 92%. No scratches. One-time bid per buyer (sealed).",
        "category": "electronics",
        "condition": "like_new",
        "photos": PHOTO_POOL["electronics"],
        "auction_type": "sealed_bid",
        "visibility": "public",
        "starting_price": 28000,
        "duration_minutes": 240,
    }


def dutch_payload() -> Dict[str, Any]:
    return {
        "title": "Vintage IPL signed jersey — collector's piece",
        "description": "Price drops automatically every minute until floor. First accept wins.",
        "category": "collectibles",
        "condition": "good",
        "photos": PHOTO_POOL["collectibles"],
        "auction_type": "dutch",
        "visibility": "public",
        "starting_price": 5000,
        "decrement_amount": 100,
        "floor_price": 2500,
        "decrement_interval_seconds": 60,
        "duration_minutes": 240,
    }


# --------------------------------------------------------------------------- #
# Main                                                                        #
# --------------------------------------------------------------------------- #
def main() -> None:
    print("== CampusBid integration seed ==")
    print(f"API_BASE = {API_BASE}")

    print("\n[1/5] Logging in as platform admin...")
    try:
        admin_token = login(ADMIN_EMAIL, ADMIN_PASSWORD)
    except RuntimeError as exc:
        print(f"FATAL: Could not log in as platform admin ({ADMIN_EMAIL}). Make sure the backend is running.\n{exc}")
        sys.exit(1)

    print("\n[2/5] Ensuring Mahindra University tenant exists...")
    ensure_tenant(admin_token)

    print("\n[3/5] Registering + verifying users...")
    tokens: Dict[str, str] = {}
    for u in USERS:
        tokens[u["name"]] = register_or_login(u)

    print("\n[4/5] Creating one auction per seller (forward / reverse / sealed / dutch)...")
    print("  Varun (forward):")
    forward = create_and_open(tokens["Varun"], "Varun", forward_payload())
    print("  Joy (reverse):")
    reverse = create_and_open(tokens["Joy"], "Joy", reverse_payload())
    print("  Pranav (sealed):")
    sealed = create_and_open(tokens["Pranav"], "Pranav", sealed_payload())
    print("  Tharun (dutch):")
    dutch = create_and_open(tokens["Tharun"], "Tharun", dutch_payload())

    # Brief pause so timers initialize cleanly.
    time.sleep(1)

    print("\n[5/5] Placing cross-bids so dashboards have data...")

    print("  Forward auction (Varun's textbook):")
    # Aarav opens with starting price + uses proxy bidding.
    safe_bid(
        tokens["Aarav"],
        forward["id"],
        {"amount": 600, "proxy_amount": 900},
        "Aarav bids ₹600 with proxy ceiling ₹900",
    )
    # Pranav jumps in manually higher → triggers Aarav's proxy.
    safe_bid(
        tokens["Pranav"],
        forward["id"],
        {"amount": 800},
        "Pranav bids ₹800 (should trigger Aarav's proxy)",
    )
    # Joy adds another bid to enrich activity feed.
    safe_bid(
        tokens["Joy"],
        forward["id"],
        {"amount": 1000},
        "Joy bids ₹1000",
    )

    print("  Reverse auction (Joy's editing service):")
    safe_bid(
        tokens["Aarav"],
        reverse["id"],
        {"amount": 1300},
        "Aarav offers ₹1300 (under ceiling ₹1500)",
    )
    safe_bid(
        tokens["Tharun"],
        reverse["id"],
        {"amount": 1100},
        "Tharun undercuts to ₹1100",
    )
    safe_bid(
        tokens["Varun"],
        reverse["id"],
        {"amount": 950},
        "Varun undercuts to ₹950",
    )

    print("  Sealed-bid auction (Pranav's iPhone):")
    safe_bid(
        tokens["Aarav"],
        sealed["id"],
        {"amount": 30000},
        "Aarav sealed bid ₹30000",
    )
    safe_bid(
        tokens["Joy"],
        sealed["id"],
        {"amount": 32000},
        "Joy sealed bid ₹32000",
    )
    safe_bid(
        tokens["Varun"],
        sealed["id"],
        {"amount": 29500},
        "Varun sealed bid ₹29500",
    )

    print("  Dutch auction (Tharun's jersey) — no bids; ready for someone to ACCEPT in UI:")
    safe_watch(tokens["Aarav"], dutch["id"], "Aarav")
    safe_watch(tokens["Joy"], dutch["id"], "Joy")

    print("\n  Bonus: extra watchlist entries for variety...")
    safe_watch(tokens["Aarav"], reverse["id"], "Aarav (reverse)")
    safe_watch(tokens["Pranav"], forward["id"], "Pranav (forward)")

    print("\n== DONE ==")
    print("Login at http://localhost:3000/login with any of these accounts (password: Password123!):")
    for u in USERS:
        print(f"  - {u['name']:<8} {u['email']}")
    print("\nAuction codes for quick lookup:")
    print(f"  Forward (Varun)   : {forward.get('code')} — {forward.get('id')}")
    print(f"  Reverse (Joy)     : {reverse.get('code')} — {reverse.get('id')}")
    print(f"  Sealed  (Pranav)  : {sealed.get('code')} — {sealed.get('id')}")
    print(f"  Dutch   (Tharun)  : {dutch.get('code')} — {dutch.get('id')}")


if __name__ == "__main__":
    main()
