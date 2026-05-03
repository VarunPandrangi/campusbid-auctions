"""
Seed CampusBid with a rich integration dataset.

Creates:
  - 1 university tenant (Mahindra University)
  - 10 student users
  - ~13 auctions covering all 4 formats (forward / reverse / sealed_bid / dutch)
    across multiple categories (textbooks, electronics, services, clothing,
    furniture, sports, collectibles)
  - Cross-bids and watchlist entries that populate every dashboard tab on
    /dashboard, /my-bids, /listings, /watchlist, and /notifications.

Re-runnable: each step is keyed by tenant domain / user email / auction title
and is skipped if it already exists. Safe to run multiple times.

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


# --------------------------------------------------------------------------- #
# Cast of characters                                                          #
# --------------------------------------------------------------------------- #
USERS: List[Dict[str, Any]] = [
    # — original five —
    {"name": "Varun",   "email": "se23ucse137@mahindrauniversity.edu.in"},
    {"name": "Joy",     "email": "se23uari169@mahindrauniversity.edu.in"},
    {"name": "Pranav",  "email": "se23uari025@mahindrauniversity.edu.in"},
    {"name": "Tharun",  "email": "se23uari137@mahindrauniversity.edu.in"},
    {"name": "Aarav",   "email": "se23uari200@mahindrauniversity.edu.in"},
    # — five additions for a richer cross-bid graph —
    {"name": "Aanya",   "email": "se23ucse211@mahindrauniversity.edu.in"},
    {"name": "Ishaan",  "email": "se23ucse048@mahindrauniversity.edu.in"},
    {"name": "Riya",    "email": "se23ucse082@mahindrauniversity.edu.in"},
    {"name": "Arjun",   "email": "se23ucse155@mahindrauniversity.edu.in"},
    {"name": "Diya",    "email": "se23ucse099@mahindrauniversity.edu.in"},
]


# Photo pool by category. Backend accepts http URLs or data:image/...;base64 URLs.
def _pic(seed: str) -> str:
    return f"https://picsum.photos/seed/{seed}/640/480"


PHOTO_POOL: Dict[str, List[str]] = {
    "textbooks":     [_pic("textbook-a"),     _pic("textbook-b")],
    "services":      [_pic("services-a"),     _pic("services-b")],
    "electronics":   [_pic("iphone-a"),       _pic("iphone-b")],
    "collectibles":  [_pic("jersey-a"),       _pic("jersey-b")],
    "clothing":      [_pic("clothing-a"),     _pic("clothing-b")],
    "furniture":     [_pic("furniture-a"),    _pic("furniture-b")],
    "sports":        [_pic("sports-a"),       _pic("sports-b")],
    "other":         [_pic("misc-a"),         _pic("misc-b")],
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
        elif "too many requests" in str(exc).lower() or "HTTP 429" in str(exc):
            print(f"  - Hit registration rate limit; waiting 65s and retrying for {user['name']}.")
            time.sleep(65)
            return register_or_login(user)
        else:
            raise
    return login(user["email"], PASSWORD)


def find_my_auction_by_title(token: str, title: str) -> Optional[Dict[str, Any]]:
    raw = get("/auctions/mine/list", token=token)
    listings = raw if isinstance(raw, list) else raw.get("auctions", [])
    for a in listings:
        if a.get("title") == title:
            return a
    return None


def create_and_open(token: str, owner_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    title = payload["title"]
    existing = find_my_auction_by_title(token, title)
    if existing:
        print(f"  - {owner_name}: '{title[:48]}...' already exists ({existing['code']}, status={existing['status']}). Skipping create.")
        if existing["status"] not in {"OPEN", "EXTENDED", "AWARDED", "FAILED", "ARCHIVED"}:
            try:
                opened = post(f"/auctions/{existing['id']}/open", token=token)
                print(f"    -> opened ({opened.get('code', existing['code'])} now {opened.get('status', 'OPEN')})")
                return opened
            except RuntimeError as exc:
                print(f"    -> open returned: {exc}")
        return existing
    auction = post("/auctions", payload, token=token)
    print(f"  - {owner_name} created '{auction['title'][:48]}...' ({auction['code']})")
    if auction["status"] != "OPEN":
        try:
            opened = post(f"/auctions/{auction['id']}/open", token=token)
            print(f"    -> opened ({opened.get('code', auction['code'])} now {opened.get('status', 'OPEN')})")
            return opened
        except RuntimeError as exc:
            print(f"    -> open returned: {exc}")
    return auction


def safe_bid(token: str, auction_id: str, body: Dict[str, Any], description: str) -> bool:
    try:
        post(f"/auctions/{auction_id}/bids", body, token=token)
        print(f"    -> {description}: OK")
        return True
    except RuntimeError as exc:
        msg = str(exc)
        first = msg.splitlines()[0]
        if (
            "already submitted" in msg
            or "cannot bid on your own" in msg
            or "must be higher" in msg
            or "must be lower" in msg
        ):
            print(f"    -> {description}: skipped ({first})")
            return False
        print(f"    -> {description}: FAILED — {first}")
        return False


def safe_watch(token: str, auction_id: str, who: str) -> None:
    try:
        post(f"/auctions/{auction_id}/watch", token=token)
        print(f"    -> {who} added to watchlist")
    except RuntimeError as exc:
        msg = str(exc).lower()
        if "already" in msg:
            print(f"    -> {who} already watching")
        elif "cannot watch your own" in msg:
            print(f"    -> {who}: skipped (own auction)")
        else:
            print(f"    -> watchlist add failed: {exc}")


# --------------------------------------------------------------------------- #
# Auction payload builders                                                    #
# --------------------------------------------------------------------------- #
def forward(*, title: str, description: str, category: str, condition: str = "good",
            starting_price: int, increment: int, reserve: Optional[int] = None,
            duration_minutes: int = 240) -> Dict[str, Any]:
    payload = {
        "title": title,
        "description": description,
        "category": category,
        "condition": condition,
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"]),
        "auction_type": "forward",
        "visibility": "public",
        "starting_price": starting_price,
        "increment_amount": increment,
        "duration_minutes": duration_minutes,
        "anti_snipe_window_minutes": 3,
        "anti_snipe_extension_minutes": 3,
        "max_extensions": 5,
    }
    if reserve is not None:
        payload["reserve_price"] = reserve
    return payload


def reverse(*, title: str, description: str, category: str, condition: str = "good",
            starting_price: int, decrement: int, duration_minutes: int = 240) -> Dict[str, Any]:
    return {
        "title": title,
        "description": description,
        "category": category,
        "condition": condition,
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"]),
        "auction_type": "reverse",
        "visibility": "public",
        "starting_price": starting_price,
        "ceiling_price": starting_price,
        "decrement_amount": decrement,
        "duration_minutes": duration_minutes,
        "anti_snipe_window_minutes": 3,
        "anti_snipe_extension_minutes": 3,
        "max_extensions": 5,
    }


def sealed(*, title: str, description: str, category: str, condition: str = "like_new",
           starting_price: int, duration_minutes: int = 360) -> Dict[str, Any]:
    return {
        "title": title,
        "description": description,
        "category": category,
        "condition": condition,
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"]),
        "auction_type": "sealed_bid",
        "visibility": "public",
        "starting_price": starting_price,
        "duration_minutes": duration_minutes,
    }


def dutch(*, title: str, description: str, category: str, condition: str = "good",
          starting_price: int, decrement: int, floor: int,
          interval_seconds: int = 60, duration_minutes: int = 360) -> Dict[str, Any]:
    return {
        "title": title,
        "description": description,
        "category": category,
        "condition": condition,
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"]),
        "auction_type": "dutch",
        "visibility": "public",
        "starting_price": starting_price,
        "decrement_amount": decrement,
        "floor_price": floor,
        "decrement_interval_seconds": interval_seconds,
        "duration_minutes": duration_minutes,
    }


# --------------------------------------------------------------------------- #
# Auction roster — owner -> list of auctions to create                        #
# --------------------------------------------------------------------------- #
def auction_roster() -> Dict[str, List[Dict[str, Any]]]:
    return {
        "Varun": [
            forward(
                title="Calculus: Early Transcendentals (Stewart, 8e) — Excellent",
                description="Lightly used, no annotations. Pickup near campus library.",
                category="textbooks", condition="like_new",
                starting_price=600, increment=50, reserve=800, duration_minutes=180,
            ),
            sealed(
                title="Sony WH-1000XM4 wireless headphones",
                description="Industry-leading noise cancellation. Original carry case included. Sealed bid: one shot per buyer.",
                category="electronics", condition="like_new",
                starting_price=12000, duration_minutes=360,
            ),
        ],
        "Joy": [
            reverse(
                title="Need a freelance editor for 20-page B.Tech project report",
                description="Looking for proofreading + grammar pass within 48 hours. Lowest bid wins.",
                category="services",
                starting_price=1500, decrement=50, duration_minutes=240,
            ),
            forward(
                title="North Face puffer jacket (Men's M, charcoal)",
                description="Worn 5–6 times. Warm, lightweight. Original tags lost.",
                category="clothing", condition="good",
                starting_price=2500, increment=100, reserve=3500, duration_minutes=240,
            ),
        ],
        "Pranav": [
            sealed(
                title="iPhone 12 (128GB, Blue) — barely used, with original box",
                description="Battery health 92%. No scratches. One-time bid per buyer (sealed).",
                category="electronics", condition="like_new",
                starting_price=28000, duration_minutes=360,
            ),
            dutch(
                title="Mid-century study desk + drawer (real wood)",
                description="Solid mango wood, hostel-friendly size. Price drops every minute until floor.",
                category="furniture", condition="good",
                starting_price=4500, decrement=100, floor=2200, interval_seconds=60, duration_minutes=360,
            ),
        ],
        "Tharun": [
            dutch(
                title="Vintage IPL signed jersey — collector's piece",
                description="Price drops automatically every minute until floor. First accept wins.",
                category="collectibles", condition="good",
                starting_price=5000, decrement=100, floor=2500, interval_seconds=60, duration_minutes=360,
            ),
            forward(
                title="Wilson tennis racket (Pro Staff 97, very good)",
                description="Strung 2 months ago. Includes a spare grip and travel cover.",
                category="sports", condition="like_new",
                starting_price=2800, increment=100, reserve=3500, duration_minutes=240,
            ),
        ],
        # Aarav stays as the primary cross-bidder.
        "Aanya": [
            forward(
                title="HC Verma Concepts of Physics — Vol 1 + Vol 2 (set)",
                description="JEE prep set. Some highlights in pencil. Both volumes included.",
                category="textbooks", condition="good",
                starting_price=400, increment=25, reserve=600, duration_minutes=240,
            ),
            sealed(
                title="Zara women's blazer (Size S, beige)",
                description="Worn for one event. Dry-cleaned. Sealed bid: highest valid offer wins.",
                category="clothing", condition="like_new",
                starting_price=1500, duration_minutes=360,
            ),
        ],
        "Ishaan": [
            reverse(
                title="Need help debugging a React Native app (urgent, 1 week)",
                description="Two screens have layout issues on Android. Pay-per-resolution. Lowest bid wins.",
                category="services",
                starting_price=3000, decrement=100, duration_minutes=240,
            ),
        ],
        "Riya": [
            forward(
                title="Yamaha FS100C acoustic guitar (with bag and capo)",
                description="Bought last year, lightly played. Strings are fresh.",
                category="other", condition="good",
                starting_price=4500, increment=200, reserve=6000, duration_minutes=240,
            ),
            dutch(
                title="Brand-new running shoes (Adidas Ultraboost, Size 9)",
                description="Box-fresh, never worn. Got the wrong size as a gift.",
                category="sports", condition="like_new",
                starting_price=8500, decrement=200, floor=5500, interval_seconds=60, duration_minutes=360,
            ),
        ],
        "Arjun": [
            sealed(
                title="Lenovo Legion 5 (Ryzen 5, 16GB, 512SSD, GTX 1650)",
                description="Used for 1 year of college projects. Battery still around 70%.",
                category="electronics", condition="good",
                starting_price=42000, duration_minutes=360,
            ),
        ],
        "Diya": [
            forward(
                title="Original Marvel comic bundle (Spider-Man, X-Men, 12 issues)",
                description="Single owner since release. Stored in plastic sleeves.",
                category="collectibles", condition="like_new",
                starting_price=3000, increment=150, reserve=4500, duration_minutes=240,
            ),
        ],
    }


# --------------------------------------------------------------------------- #
# Cross-bid choreography                                                      #
# --------------------------------------------------------------------------- #
def place_cross_bids(tokens: Dict[str, str], auctions: Dict[str, Dict[str, Any]]) -> None:
    """
    Map of created auctions → list of bids to place.
    The auction-key is the LOWER-CASE prefix of the title, just to keep the script
    readable. We resolve them via `auctions[<full title>]`.
    """

    def at(title_prefix: str) -> Optional[Dict[str, Any]]:
        for full_title, a in auctions.items():
            if full_title.lower().startswith(title_prefix.lower()):
                return a
        return None

    # Forward — Calculus (Varun)
    a = at("Calculus: Early Transcendentals")
    if a:
        print("  Forward — Calculus (Varun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 600, "proxy_amount": 900}, "Aarav ₹600 + proxy ₹900")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 800}, "Pranav ₹800 (triggers proxy)")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 1000}, "Joy ₹1000")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 1100}, "Aanya ₹1100")

    # Sealed — Sony WH-1000XM4 (Varun)
    a = at("Sony WH-1000XM4")
    if a:
        print("  Sealed — Sony XM4 (Varun):")
        safe_bid(tokens["Aarav"], a["id"], {"amount": 13500}, "Aarav sealed ₹13500")
        safe_bid(tokens["Riya"],  a["id"], {"amount": 14250}, "Riya sealed ₹14250")
        safe_bid(tokens["Diya"],  a["id"], {"amount": 12800}, "Diya sealed ₹12800")

    # Reverse — Editor (Joy)
    a = at("Need a freelance editor")
    if a:
        print("  Reverse — Editing (Joy):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 1300}, "Aarav offers ₹1300")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 1100}, "Tharun undercuts ₹1100")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 950},  "Varun undercuts ₹950")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 800},  "Ishaan undercuts ₹800")

    # Forward — Puffer jacket (Joy)
    a = at("North Face puffer")
    if a:
        print("  Forward — Puffer jacket (Joy):")
        safe_bid(tokens["Aarav"], a["id"], {"amount": 2500}, "Aarav ₹2500")
        safe_bid(tokens["Diya"],  a["id"], {"amount": 2700}, "Diya ₹2700")
        safe_bid(tokens["Riya"],  a["id"], {"amount": 2900, "proxy_amount": 3400}, "Riya ₹2900 + proxy ₹3400")

    # Sealed — iPhone 12 (Pranav)
    a = at("iPhone 12")
    if a:
        print("  Sealed — iPhone 12 (Pranav):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 30000}, "Aarav sealed ₹30000")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 32000}, "Joy sealed ₹32000")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 29500}, "Varun sealed ₹29500")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 31500}, "Aanya sealed ₹31500")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 29000}, "Arjun sealed ₹29000")

    # Dutch — Study desk (Pranav)  — leave open for someone to ACCEPT in the UI
    a = at("Mid-century study desk")
    if a:
        print("  Dutch — Study desk (Pranav):")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Ishaan"], a["id"], "Ishaan")

    # Dutch — Vintage IPL jersey (Tharun) — also kept ACCEPT-ready
    a = at("Vintage IPL signed jersey")
    if a:
        print("  Dutch — IPL jersey (Tharun):")
        safe_watch(tokens["Aarav"], a["id"], "Aarav")
        safe_watch(tokens["Joy"],   a["id"], "Joy")
        safe_watch(tokens["Diya"],  a["id"], "Diya")

    # Forward — Tennis racket (Tharun)
    a = at("Wilson tennis racket")
    if a:
        print("  Forward — Tennis racket (Tharun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 2800}, "Aarav ₹2800")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 3000}, "Arjun ₹3000")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 3200, "proxy_amount": 3500}, "Pranav ₹3200 + proxy ₹3500")

    # Forward — HC Verma set (Aanya)
    a = at("HC Verma Concepts")
    if a:
        print("  Forward — HC Verma (Aanya):")
        safe_bid(tokens["Aarav"], a["id"], {"amount": 400}, "Aarav ₹400")
        safe_bid(tokens["Joy"],   a["id"], {"amount": 450}, "Joy ₹450")
        safe_bid(tokens["Diya"],  a["id"], {"amount": 500}, "Diya ₹500")

    # Sealed — Zara blazer (Aanya)
    a = at("Zara women")
    if a:
        print("  Sealed — Zara blazer (Aanya):")
        safe_bid(tokens["Riya"], a["id"], {"amount": 1700}, "Riya sealed ₹1700")
        safe_bid(tokens["Diya"], a["id"], {"amount": 1850}, "Diya sealed ₹1850")
        safe_bid(tokens["Joy"],  a["id"], {"amount": 1600}, "Joy sealed ₹1600")

    # Reverse — React Native debugging (Ishaan)
    a = at("Need help debugging")
    if a:
        print("  Reverse — RN debug (Ishaan):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 2700}, "Varun offers ₹2700")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 2300}, "Pranav undercuts ₹2300")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 2000}, "Arjun undercuts ₹2000")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 1800}, "Aarav undercuts ₹1800")

    # Forward — Yamaha guitar (Riya)
    a = at("Yamaha FS100C")
    if a:
        print("  Forward — Yamaha guitar (Riya):")
        safe_bid(tokens["Aarav"], a["id"], {"amount": 4500}, "Aarav ₹4500")
        safe_bid(tokens["Joy"],   a["id"], {"amount": 4900}, "Joy ₹4900")
        safe_bid(tokens["Diya"],  a["id"], {"amount": 5400, "proxy_amount": 5900}, "Diya ₹5400 + proxy ₹5900")

    # Dutch — Ultraboost (Riya) — ACCEPT-ready
    a = at("Brand-new running shoes")
    if a:
        print("  Dutch — Ultraboost shoes (Riya):")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Tharun"], a["id"], "Tharun")
        safe_watch(tokens["Arjun"],  a["id"], "Arjun")

    # Sealed — Lenovo Legion (Arjun)
    a = at("Lenovo Legion")
    if a:
        print("  Sealed — Lenovo Legion (Arjun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 44000}, "Aarav sealed ₹44000")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 45500}, "Pranav sealed ₹45500")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 43000}, "Varun sealed ₹43000")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 46500}, "Ishaan sealed ₹46500")

    # Forward — Marvel comics (Diya)
    a = at("Original Marvel comic")
    if a:
        print("  Forward — Marvel comics (Diya):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 3000}, "Aarav ₹3000")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 3300}, "Tharun ₹3300")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 3600, "proxy_amount": 4200}, "Pranav ₹3600 + proxy ₹4200")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 3900}, "Arjun ₹3900 (triggers proxy)")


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

    print("\n[3/5] Registering + verifying users (10 total)...")
    tokens: Dict[str, str] = {}
    for u in USERS:
        tokens[u["name"]] = register_or_login(u)

    print("\n[4/5] Creating auctions for each seller (multiple formats)...")
    roster = auction_roster()
    auctions: Dict[str, Dict[str, Any]] = {}
    for owner, items in roster.items():
        if owner not in tokens:
            print(f"  - Skipping {owner}: no token (user not seeded).")
            continue
        print(f"  {owner}:")
        for payload in items:
            a = create_and_open(tokens[owner], owner, payload)
            auctions[a["title"]] = a

    # Brief pause so timers initialize cleanly.
    time.sleep(1)

    print("\n[5/5] Placing cross-bids and watchlist entries...")
    place_cross_bids(tokens, auctions)

    print("\n  Bonus watchlist entries for variety...")
    # Sprinkle a few extra watch entries so the watchlist tabs aren't sparse.
    misc_watch_targets = [
        ("Aarav",  "Sony WH-1000XM4"),
        ("Aanya",  "iPhone 12"),
        ("Ishaan", "Wilson tennis racket"),
        ("Riya",   "Original Marvel comic"),
        ("Diya",   "Need help debugging"),
        ("Joy",    "Lenovo Legion"),
    ]
    for who, title_prefix in misc_watch_targets:
        match = next(
            (a for full, a in auctions.items() if full.lower().startswith(title_prefix.lower())),
            None,
        )
        if match and who in tokens:
            safe_watch(tokens[who], match["id"], f"{who} ({title_prefix[:24]})")

    print("\n== DONE ==")
    print("Login at http://localhost:3000/login with any of these accounts (password: Password123!):")
    for u in USERS:
        print(f"  - {u['name']:<8} {u['email']}")
    print("\nAuction codes for quick lookup:")
    for title, a in auctions.items():
        print(f"  {a.get('auction_type', '?'):<10} {a.get('code'):<10} {title[:64]}")


if __name__ == "__main__":
    main()
