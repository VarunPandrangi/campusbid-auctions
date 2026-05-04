"""
Seed CampusBid with a rich integration dataset.

Creates:
  - 1 university tenant (Mahindra University)
  - 15 student users
  - 30 auctions covering all 4 formats (forward / reverse / sealed_bid / dutch)
    across all categories (textbooks, electronics, services, clothing,
    furniture, sports, collectibles, other)
  - Dense cross-bids, proxy bids, watchlist entries, and outbid scenarios
    that populate every dashboard tab on /dashboard, /my-bids, /listings,
    /watchlist, and /notifications.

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
    # — core five —
    {"name": "Varun",   "email": "se23ucse137@mahindrauniversity.edu.in"},
    {"name": "Joy",     "email": "se23uari169@mahindrauniversity.edu.in"},
    {"name": "Pranav",  "email": "se23uari025@mahindrauniversity.edu.in"},
    {"name": "Tharun",  "email": "se23uari137@mahindrauniversity.edu.in"},
    {"name": "Aarav",   "email": "se23uari200@mahindrauniversity.edu.in"},
    # — second wave —
    {"name": "Aanya",   "email": "se23ucse211@mahindrauniversity.edu.in"},
    {"name": "Ishaan",  "email": "se23ucse048@mahindrauniversity.edu.in"},
    {"name": "Riya",    "email": "se23ucse082@mahindrauniversity.edu.in"},
    {"name": "Arjun",   "email": "se23ucse155@mahindrauniversity.edu.in"},
    {"name": "Diya",    "email": "se23ucse099@mahindrauniversity.edu.in"},
    # — third wave (new) —
    {"name": "Mihir",   "email": "se23ucse301@mahindrauniversity.edu.in"},
    {"name": "Sneha",   "email": "se23ucse302@mahindrauniversity.edu.in"},
    {"name": "Rohan",   "email": "se23ucse303@mahindrauniversity.edu.in"},
    {"name": "Priya",   "email": "se23ucse304@mahindrauniversity.edu.in"},
    {"name": "Karan",   "email": "se23ucse305@mahindrauniversity.edu.in"},
]


# --------------------------------------------------------------------------- #
# Photo pool by category                                                      #
# --------------------------------------------------------------------------- #
def _pic(seed: str) -> str:
    return f"https://picsum.photos/seed/{seed}/640/480"


PHOTO_POOL: Dict[str, List[str]] = {
    "textbooks":    [_pic("textbook-a"),  _pic("textbook-b"),  _pic("textbook-c")],
    "services":     [_pic("services-a"),  _pic("services-b"),  _pic("services-c")],
    "electronics":  [_pic("iphone-a"),    _pic("iphone-b"),    _pic("laptop-c")],
    "collectibles": [_pic("jersey-a"),    _pic("jersey-b"),    _pic("collect-c")],
    "clothing":     [_pic("clothing-a"),  _pic("clothing-b"),  _pic("clothing-c")],
    "furniture":    [_pic("furniture-a"), _pic("furniture-b"), _pic("furniture-c")],
    "sports":       [_pic("sports-a"),    _pic("sports-b"),    _pic("sports-c")],
    "other":        [_pic("misc-a"),      _pic("misc-b"),      _pic("misc-c")],
}

ITEM_PHOTOS: Dict[str, str] = {
    "Calculus: Early Transcendentals (Stewart, 8e) — Excellent": "https://i.ebayimg.com/images/g/F4gAAOSwyHNf9lcL/s-l400.jpg",
    "Sony WH-1000XM4 wireless headphones": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcSkqXQJqPM8SCzxwnDJX1Ol143Lb-qu5U9exg&s",
    "Mechanical keyboard — Keychron K2 (Brown switches)": "https://keychron.in/wp-content/uploads/2021/04/Keychron-K2-hot-swappable-wireless-mechanical-keyboard-for-Mac-Windows-iOS-Gateron-switch-blue-with-type-C-RGB-white-backlight-aluminum-frame_1800x1800.jpg",
    "Need a freelance editor for 20-page B.Tech project report": "https://images.template.net/49510/freelance-project-report-template-5wb5d.jpg",
    "North Face puffer jacket (Men's M, charcoal)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRBfdj-w99xwHFntW-IYGyRWDF2E8dfoBAL1g&s",
    "IKEA Kallax 4x4 shelf unit (white, barely used)": "https://www.ikea.com/in/en/images/products/kallax-shelving-unit-with-4-drawers-white__1435807_pe983945_s5.jpg?f=s",
    "iPhone 12 (128GB, Blue) — barely used, with original box": "https://i.ytimg.com/vi/YH_DCqAmtxQ/maxresdefault.jpg",
    "Mid-century study desk + drawer (real wood)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcS1wD2ZXh0XCcAnMd5w2MjaDG8uvYCwU4DIAA&s",
    "Data Structures & Algorithms — CLRS 3rd Edition": "https://richardssoftware.blob.core.windows.net/images/clrs.png",
    "Vintage IPL signed jersey — collector's piece": "https://topcricketstore.com/cdn/shop/files/rn-image_picker_lib_temp_c35316e8-d703-44ac-9877-e206a786dfeb.jpg?v=1740249971",
    "Wilson tennis racket (Pro Staff 97, very good)": "https://scssports.in/cdn/shop/files/2_76eb8f35-bfe0-4fb8-b7c1-dc23b1cd34fc.jpg?v=1768829238&width=1200",
    "iPad Air 4th Gen (64GB, Space Grey) with Smart Folio": "https://istore.co.na/cdn/shop/products/iPadAir_4thGen_SpaceGrey_2048x.png?v=1661417650",
    "HC Verma Concepts of Physics — Vol 1 + Vol 2 (set)": "https://5.imimg.com/data5/SELLER/Default/2024/4/410570332/HV/IP/AI/133456484/concept-of-physics-by-h-c-verma-part-1-and-2.jpg",
    "Zara women's blazer (Size S, beige)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRA4MN0ysRFUVr6P0iVUf9YuydqFBQ1fdrgUA&s",
    "Need a photographer for farewell event (3 hours, campus)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRbmvNrYJPA8z_M1Yo_2y69dxqMC1BIJ8EZcg&s",
    "Need help debugging a React Native app (urgent, 1 week)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQ71DjFJym2EAqKr1ZNwOLCYueq8Q3uFwXlZw&s",
    "Logitech MX Master 3 mouse (barely used)": "https://images.fonearena.com/blog/wp-content/uploads/2021/02/logitech-mxmaster3-fonearena_4.jpg",
    "Yamaha FS100C acoustic guitar (with bag and capo)": "https://rukmini1.flixcart.com/image/1500/1500/xif0q/acoustic-guitar/d/c/3/fs100c-yamaha-original-imahfdmsbxvcqjhy.jpeg?q=70",
    "Brand-new running shoes (Adidas Ultraboost, Size 9)": "https://5.imimg.com/data5/IOS/Default/2022/6/XY/FK/CF/135032960/product-jpeg.png",
    "Fjällräven Kånken backpack (Navy, 16L)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcST_qLxEfS4CwUyjBj8CGljXoFogqIL9kmZYg&s",
    "Lenovo Legion 5 (Ryzen 5, 16GB, 512SSD, GTX 1650)": "https://m.media-amazon.com/images/I/61nw-qe2JyL.jpg",
    "Badminton set — Yonex rackets x2 + shuttlecocks": "https://rukminim2.flixcart.com/image/300/300/k1118cw0/kit/4/9/y/two-badminton-racquets-and-2-pieces-shuttlecock-black-zr-100-original-imafkztagg6htzdy.jpeg",
    "Original Marvel comic bundle (Spider-Man, X-Men, 12 issues)": "https://images-fe.ssl-images-amazon.com/images/I/914zPHzusjL._AC_UL495_SR435,495_.jpg",
    "Canon EOS M50 mirrorless camera (body only)": "https://x.imastudent.com/content/0016848_canon-eos-m6-mark-ii-mirrorless-digital-camera-body-only_360.jpeg",
    "Engineering Mathematics by B.S. Grewal (44th Edition)": "https://i0.wp.com/2ndbuys.com/wp-content/uploads/2022/12/Higher-Engineering-Mathematics-44th-Edition-by-BS-Grewal-2-more.jpg?resize=300%2C300&ssl=1",
    "Foldable study table with cup holder (hostel size)": "https://m.media-amazon.com/images/I/41EbxurQIDL._AC_UF894,1000_QL80_.jpg",
    "H&M women's winter coat (Size M, camel)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcR5qwrwu8N1c7d9AZ5iuFDEtgUoHIcrOy3Isw&s",
    "Looking for a web designer to build my portfolio (static site)": "https://archive.smashing.media/assets/344dbf88-fdf9-42bb-adb4-46f01eedd629/5ef35a42-cb39-4854-9b4c-b0d4a1b26687/designing-coding-portfolio-mini.jpg",
    "OnePlus Nord CE 2 (128GB, Gray Mirror)": "https://m.media-amazon.com/images/I/51LLrop8UgL.jpg",
    "Cricket bat — SG Sunny Tonny + thigh pad": "https://m.media-amazon.com/images/I/61Ze5ybavQS.jpg",
    "Ukulele — Mahalo MR1 (Soprano) with gig bag": "https://www.bajaao.com/cdn/shop/files/mahalo-soprano-ukuleles-mahalo-mr1-rainbow-series-soprano-ukulele-with-bag-29225280209075.jpg?v=1686188382&width=1000",
    "Fossil Gen 5 smartwatch (44mm, smoke stainless)": "https://images-static.nykaa.com/media/catalog/product/a/b/abf3f04ftw4024-1.jpg?tr=w-500",
    "Signed Rohit Sharma bat — framed display piece": "https://www.firmastella.com/wp-content/uploads/admin-ajax-4.jpeg",
    "Need a Python tutor for 4 sessions (data structures focus)": "https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcTrvjzGCdS5xOUexa9MFkswFZvw08Awfp8LrQ&s",
}


def apply_item_photos(items: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    for item in items:
        title = item.get("title")
        photo = ITEM_PHOTOS.get(title)
        if photo:
            item["photos"] = [photo]
    return items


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
        print(f"  - {owner_name}: '{title[:48]}...' already exists ({existing['code']}, status={existing['status']}). Skipping.")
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


def safe_bid(token: str, auction_id: str, body: Dict[str, Any], description: str, pause: float = 0.3) -> bool:
    time.sleep(pause)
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
        if "429" in msg or "too many" in msg.lower():
            print(f"    -> {description}: rate limited, waiting 20s...")
            time.sleep(20)
            return safe_bid(token, auction_id, body, description, pause)
        print(f"    -> {description}: FAILED — {first}")
        return False


def safe_watch(token: str, auction_id: str, who: str) -> None:
    time.sleep(0.2)
    try:
        post(f"/auctions/{auction_id}/watch", token=token)
        print(f"    -> {who} added to watchlist")
    except RuntimeError as exc:
        msg = str(exc).lower()
        if "already" in msg:
            print(f"    -> {who} already watching")
        elif "cannot watch your own" in msg:
            print(f"    -> {who}: skipped (own auction)")
        elif "429" in msg or "too many" in msg:
            print(f"    -> {who}: rate limited, waiting 15s...")
            time.sleep(15)
            safe_watch(token, auction_id, who)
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
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"])[:2],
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
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"])[:2],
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
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"])[:2],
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
        "photos": PHOTO_POOL.get(category, PHOTO_POOL["other"])[:2],
        "auction_type": "dutch",
        "visibility": "public",
        "starting_price": starting_price,
        "decrement_amount": decrement,
        "floor_price": floor,
        "decrement_interval_seconds": interval_seconds,
        "duration_minutes": duration_minutes,
    }


# --------------------------------------------------------------------------- #
# Auction roster — 30 auctions across all categories and formats              #
# --------------------------------------------------------------------------- #
def auction_roster() -> Dict[str, List[Dict[str, Any]]]:
    return {

        # ── VARUN ──────────────────────────────────────────────────────────── #
        "Varun": apply_item_photos([
            forward(
                title="Calculus: Early Transcendentals (Stewart, 8e) — Excellent",
                description="Lightly used, no annotations. Pickup near campus library.",
                category="textbooks", condition="like_new",
                starting_price=600, increment=50, reserve=800, duration_minutes=180,
            ),
            sealed(
                title="Sony WH-1000XM4 wireless headphones",
                description="Industry-leading noise cancellation. Original carry case included. Sealed bid — one shot per buyer.",
                category="electronics", condition="like_new",
                starting_price=12000, duration_minutes=360,
            ),
            forward(
                title="Mechanical keyboard — Keychron K2 (Brown switches)",
                description="Used for 6 months. No keycap wear. USB-C cable included.",
                category="electronics", condition="good",
                starting_price=3500, increment=150, reserve=5000, duration_minutes=300,
            ),
        ]),

        # ── JOY ────────────────────────────────────────────────────────────── #
        "Joy": apply_item_photos([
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
            dutch(
                title="IKEA Kallax 4x4 shelf unit (white, barely used)",
                description="Assembled once, never moved. Fits 13cm vinyl records. Self-pickup only.",
                category="furniture", condition="good",
                starting_price=3500, decrement=100, floor=1800, interval_seconds=60, duration_minutes=360,
            ),
        ]),

        # ── PRANAV ─────────────────────────────────────────────────────────── #
        "Pranav": apply_item_photos([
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
            forward(
                title="Data Structures & Algorithms — CLRS 3rd Edition",
                description="Spine intact, no writing. Essential for placements.",
                category="textbooks", condition="good",
                starting_price=800, increment=50, reserve=1200, duration_minutes=240,
            ),
        ]),

        # ── THARUN ─────────────────────────────────────────────────────────── #
        "Tharun": apply_item_photos([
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
            sealed(
                title="iPad Air 4th Gen (64GB, Space Grey) with Smart Folio",
                description="Bought last semester. Battery health 95%. Apple Pencil not included.",
                category="electronics", condition="like_new",
                starting_price=35000, duration_minutes=360,
            ),
        ]),

        # ── AANYA ──────────────────────────────────────────────────────────── #
        "Aanya": apply_item_photos([
            forward(
                title="HC Verma Concepts of Physics — Vol 1 + Vol 2 (set)",
                description="JEE prep set. Some highlights in pencil. Both volumes included.",
                category="textbooks", condition="good",
                starting_price=400, increment=25, reserve=600, duration_minutes=240,
            ),
            sealed(
                title="Zara women's blazer (Size S, beige)",
                description="Worn for one event. Dry-cleaned. Sealed bid — highest valid offer wins.",
                category="clothing", condition="like_new",
                starting_price=1500, duration_minutes=360,
            ),
            reverse(
                title="Need a photographer for farewell event (3 hours, campus)",
                description="Looking for someone with a DSLR. Edited photos delivered within 5 days. Lowest bid wins.",
                category="services",
                starting_price=2500, decrement=100, duration_minutes=300,
            ),
        ]),

        # ── ISHAAN ─────────────────────────────────────────────────────────── #
        "Ishaan": apply_item_photos([
            reverse(
                title="Need help debugging a React Native app (urgent, 1 week)",
                description="Two screens have layout issues on Android. Pay-per-resolution. Lowest bid wins.",
                category="services",
                starting_price=3000, decrement=100, duration_minutes=240,
            ),
            forward(
                title="Logitech MX Master 3 mouse (barely used)",
                description="Works perfectly. MicroUSB charging cable included. No scratches.",
                category="electronics", condition="like_new",
                starting_price=4000, increment=200, reserve=5500, duration_minutes=240,
            ),
        ]),

        # ── RIYA ───────────────────────────────────────────────────────────── #
        "Riya": apply_item_photos([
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
            forward(
                title="Fjällräven Kånken backpack (Navy, 16L)",
                description="Used for one semester. No stains or tears. Laptop sleeve fits 13 inch.",
                category="clothing", condition="good",
                starting_price=2800, increment=100, reserve=4000, duration_minutes=240,
            ),
        ]),

        # ── ARJUN ──────────────────────────────────────────────────────────── #
        "Arjun": apply_item_photos([
            sealed(
                title="Lenovo Legion 5 (Ryzen 5, 16GB, 512SSD, GTX 1650)",
                description="Used for 1 year of college projects. Battery still around 70%.",
                category="electronics", condition="good",
                starting_price=42000, duration_minutes=360,
            ),
            forward(
                title="Badminton set — Yonex rackets x2 + shuttlecocks",
                description="Both rackets strung and ready. Comes with carry bag.",
                category="sports", condition="good",
                starting_price=1200, increment=50, reserve=1800, duration_minutes=180,
            ),
        ]),

        # ── DIYA ───────────────────────────────────────────────────────────── #
        "Diya": apply_item_photos([
            forward(
                title="Original Marvel comic bundle (Spider-Man, X-Men, 12 issues)",
                description="Single owner since release. Stored in plastic sleeves.",
                category="collectibles", condition="like_new",
                starting_price=3000, increment=150, reserve=4500, duration_minutes=240,
            ),
            sealed(
                title="Canon EOS M50 mirrorless camera (body only)",
                description="200 shutter actuations. Comes with original box and charger. No lens included.",
                category="electronics", condition="like_new",
                starting_price=28000, duration_minutes=360,
            ),
        ]),

        # ── MIHIR ──────────────────────────────────────────────────────────── #
        "Mihir": apply_item_photos([
            forward(
                title="Engineering Mathematics by B.S. Grewal (44th Edition)",
                description="Clean copy, no annotations. Must-have for first years.",
                category="textbooks", condition="good",
                starting_price=300, increment=25, reserve=500, duration_minutes=200,
            ),
            dutch(
                title="Foldable study table with cup holder (hostel size)",
                description="Bought at the start of year. Minor scuffs on surface. Price drops every minute.",
                category="furniture", condition="good",
                starting_price=1800, decrement=50, floor=800, interval_seconds=60, duration_minutes=300,
            ),
        ]),

        # ── SNEHA ──────────────────────────────────────────────────────────── #
        "Sneha": apply_item_photos([
            forward(
                title="H&M women's winter coat (Size M, camel)",
                description="Wore it twice. Dry-cleaned and stored. Buttons all intact.",
                category="clothing", condition="like_new",
                starting_price=1800, increment=100, reserve=2800, duration_minutes=240,
            ),
            reverse(
                title="Looking for a web designer to build my portfolio (static site)",
                description="5 pages, minimal design, GitHub Pages deployment. Lowest bid wins.",
                category="services",
                starting_price=4000, decrement=200, duration_minutes=300,
            ),
        ]),

        # ── ROHAN ──────────────────────────────────────────────────────────── #
        "Rohan": apply_item_photos([
            sealed(
                title="OnePlus Nord CE 2 (128GB, Gray Mirror)",
                description="9 months old. Screen has no cracks. Original charger included.",
                category="electronics", condition="good",
                starting_price=14000, duration_minutes=360,
            ),
            forward(
                title="Cricket bat — SG Sunny Tonny + thigh pad",
                description="Used for one season. Good for net practice. Grip replaced last month.",
                category="sports", condition="good",
                starting_price=1500, increment=100, reserve=2200, duration_minutes=240,
            ),
        ]),

        # ── PRIYA ──────────────────────────────────────────────────────────── #
        "Priya": apply_item_photos([
            forward(
                title="Ukulele — Mahalo MR1 (Soprano) with gig bag",
                description="Played occasionally. Good for beginners. Tuner included.",
                category="other", condition="good",
                starting_price=1200, increment=50, reserve=1800, duration_minutes=200,
            ),
            sealed(
                title="Fossil Gen 5 smartwatch (44mm, smoke stainless)",
                description="Scratches on bezel only. Battery holds 18 hours. Charger included.",
                category="electronics", condition="good",
                starting_price=8000, duration_minutes=360,
            ),
        ]),

        # ── KARAN ──────────────────────────────────────────────────────────── #
        "Karan": apply_item_photos([
            dutch(
                title="Signed Rohit Sharma bat — framed display piece",
                description="Authenticity certificate included. Not for playing. Price drops every minute.",
                category="collectibles", condition="like_new",
                starting_price=8000, decrement=200, floor=4000, interval_seconds=60, duration_minutes=360,
            ),
            reverse(
                title="Need a Python tutor for 4 sessions (data structures focus)",
                description="Beginner-friendly. Online via Google Meet. Lowest hourly rate wins.",
                category="services",
                starting_price=800, decrement=25, duration_minutes=240,
            ),
        ]),
    }


# --------------------------------------------------------------------------- #
# Cross-bid choreography — dense, realistic simulation                        #
# --------------------------------------------------------------------------- #
def place_cross_bids(tokens: Dict[str, str], auctions: Dict[str, Dict[str, Any]]) -> None:

    def at(title_prefix: str) -> Optional[Dict[str, Any]]:
        for full_title, a in auctions.items():
            if full_title.lower().startswith(title_prefix.lower()):
                return a
        return None

    # ── Forward: Calculus (Varun) — proxy battle ─────────────────────────── #
    a = at("Calculus: Early Transcendentals")
    if a:
        print("  Forward — Calculus (Varun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 600, "proxy_amount": 900}, "Aarav ₹600 + proxy ₹900")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 800},  "Pranav ₹800 triggers proxy")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 1000}, "Joy ₹1000 outbids proxy")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 1100}, "Aanya ₹1100")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 1200}, "Mihir ₹1200")

    # ── Sealed: Sony XM4 (Varun) ─────────────────────────────────────────── #
    a = at("Sony WH-1000XM4")
    if a:
        print("  Sealed — Sony XM4 (Varun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 13500}, "Aarav ₹13500")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 14250}, "Riya ₹14250")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 12800}, "Diya ₹12800")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 14000}, "Rohan ₹14000")

    # ── Forward: Keychron K2 (Varun) ─────────────────────────────────────── #
    a = at("Mechanical keyboard")
    if a:
        print("  Forward — Keychron K2 (Varun):")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 3500}, "Ishaan ₹3500")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 3800}, "Karan ₹3800")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 4100, "proxy_amount": 4800}, "Mihir ₹4100 + proxy ₹4800")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 4500}, "Rohan ₹4500 triggers proxy")

    # ── Reverse: Editor (Joy) ─────────────────────────────────────────────── #
    a = at("Need a freelance editor")
    if a:
        print("  Reverse — Editing (Joy):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 1300}, "Aarav ₹1300")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 1100}, "Tharun undercuts ₹1100")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 950},  "Varun undercuts ₹950")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 800},  "Ishaan undercuts ₹800")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 750},  "Sneha undercuts ₹750")

    # ── Forward: Puffer jacket (Joy) ─────────────────────────────────────── #
    a = at("North Face puffer")
    if a:
        print("  Forward — Puffer jacket (Joy):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 2500}, "Aarav ₹2500")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 2700}, "Diya ₹2700")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 2900, "proxy_amount": 3400}, "Riya ₹2900 + proxy ₹3400")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 3100}, "Priya ₹3100 triggers proxy")

    # ── Dutch: IKEA shelf (Joy) — watchlist only ──────────────────────────── #
    a = at("IKEA Kallax")
    if a:
        print("  Dutch — IKEA shelf (Joy):")
        safe_watch(tokens["Mihir"],  a["id"], "Mihir")
        safe_watch(tokens["Sneha"],  a["id"], "Sneha")
        safe_watch(tokens["Pranav"], a["id"], "Pranav")

    # ── Sealed: iPhone 12 (Pranav) ───────────────────────────────────────── #
    a = at("iPhone 12")
    if a:
        print("  Sealed — iPhone 12 (Pranav):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 30000}, "Aarav ₹30000")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 32000}, "Joy ₹32000")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 29500}, "Varun ₹29500")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 31500}, "Aanya ₹31500")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 29000}, "Arjun ₹29000")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 33000}, "Karan ₹33000 — top sealed")

    # ── Dutch: Study desk (Pranav) ────────────────────────────────────────── #
    a = at("Mid-century study desk")
    if a:
        print("  Dutch — Study desk (Pranav):")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Ishaan"], a["id"], "Ishaan")
        safe_watch(tokens["Rohan"],  a["id"], "Rohan")

    # ── Forward: CLRS textbook (Pranav) ──────────────────────────────────── #
    a = at("Data Structures & Algorithms")
    if a:
        print("  Forward — CLRS (Pranav):")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 800},  "Mihir ₹800")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 900},  "Karan ₹900")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 1000, "proxy_amount": 1300}, "Sneha ₹1000 + proxy ₹1300")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 1150}, "Rohan ₹1150 triggers proxy")

    # ── Dutch: IPL jersey (Tharun) ────────────────────────────────────────── #
    a = at("Vintage IPL signed jersey")
    if a:
        print("  Dutch — IPL jersey (Tharun):")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Joy"],    a["id"], "Joy")
        safe_watch(tokens["Diya"],   a["id"], "Diya")
        safe_watch(tokens["Karan"],  a["id"], "Karan")

    # ── Forward: Tennis racket (Tharun) ──────────────────────────────────── #
    a = at("Wilson tennis racket")
    if a:
        print("  Forward — Tennis racket (Tharun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 2800}, "Aarav ₹2800")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 3000}, "Arjun ₹3000")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 3200, "proxy_amount": 3500}, "Pranav ₹3200 + proxy ₹3500")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 3400}, "Rohan ₹3400 triggers proxy")

    # ── Sealed: iPad Air (Tharun) ─────────────────────────────────────────── #
    a = at("iPad Air 4th Gen")
    if a:
        print("  Sealed — iPad Air (Tharun):")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 36000}, "Riya ₹36000")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 37500}, "Sneha ₹37500")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 35500}, "Priya ₹35500")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 38000}, "Joy ₹38000 — top sealed")

    # ── Forward: HC Verma (Aanya) ─────────────────────────────────────────── #
    a = at("HC Verma Concepts")
    if a:
        print("  Forward — HC Verma (Aanya):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 400}, "Aarav ₹400")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 450}, "Joy ₹450")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 500}, "Diya ₹500")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 550}, "Mihir ₹550")

    # ── Sealed: Zara blazer (Aanya) ───────────────────────────────────────── #
    a = at("Zara women")
    if a:
        print("  Sealed — Zara blazer (Aanya):")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 1700}, "Riya ₹1700")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 1850}, "Diya ₹1850")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 1600}, "Joy ₹1600")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 2000}, "Sneha ₹2000 — top")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 1950}, "Priya ₹1950")

    # ── Reverse: Photographer (Aanya) ─────────────────────────────────────── #
    a = at("Need a photographer")
    if a:
        print("  Reverse — Photographer (Aanya):")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 2200}, "Rohan ₹2200")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 1800}, "Karan undercuts ₹1800")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 1500}, "Mihir undercuts ₹1500")

    # ── Reverse: React Native (Ishaan) ───────────────────────────────────── #
    a = at("Need help debugging")
    if a:
        print("  Reverse — RN debug (Ishaan):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 2700}, "Varun ₹2700")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 2300}, "Pranav undercuts ₹2300")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 2000}, "Arjun undercuts ₹2000")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 1800}, "Aarav undercuts ₹1800")

    # ── Forward: Logitech MX Master (Ishaan) ─────────────────────────────── #
    a = at("Logitech MX Master")
    if a:
        print("  Forward — MX Master (Ishaan):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 4000}, "Varun ₹4000")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 4400}, "Tharun ₹4400")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 4800, "proxy_amount": 5400}, "Karan ₹4800 + proxy ₹5400")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 5000}, "Arjun ₹5000 triggers proxy")

    # ── Forward: Yamaha guitar (Riya) ─────────────────────────────────────── #
    a = at("Yamaha FS100C")
    if a:
        print("  Forward — Yamaha guitar (Riya):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 4500}, "Aarav ₹4500")
        safe_bid(tokens["Joy"],    a["id"], {"amount": 4900}, "Joy ₹4900")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 5400, "proxy_amount": 5900}, "Diya ₹5400 + proxy ₹5900")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 5700}, "Priya ₹5700 triggers proxy")

    # ── Dutch: Ultraboost (Riya) ──────────────────────────────────────────── #
    a = at("Brand-new running shoes")
    if a:
        print("  Dutch — Ultraboost (Riya):")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Tharun"], a["id"], "Tharun")
        safe_watch(tokens["Arjun"],  a["id"], "Arjun")
        safe_watch(tokens["Karan"],  a["id"], "Karan")

    # ── Forward: Fjallraven backpack (Riya) ──────────────────────────────── #
    a = at("Fjällräven")
    if a:
        print("  Forward — Kånken backpack (Riya):")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 2800}, "Mihir ₹2800")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 3000}, "Sneha ₹3000")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 3200, "proxy_amount": 3800}, "Priya ₹3200 + proxy ₹3800")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 3500}, "Aanya ₹3500 triggers proxy")

    # ── Sealed: Lenovo Legion (Arjun) ─────────────────────────────────────── #
    a = at("Lenovo Legion")
    if a:
        print("  Sealed — Lenovo Legion (Arjun):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 44000}, "Aarav ₹44000")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 45500}, "Pranav ₹45500")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 43000}, "Varun ₹43000")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 46500}, "Ishaan ₹46500 — top")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 44500}, "Rohan ₹44500")

    # ── Forward: Badminton set (Arjun) ───────────────────────────────────── #
    a = at("Badminton set")
    if a:
        print("  Forward — Badminton set (Arjun):")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 1200}, "Tharun ₹1200")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 1350}, "Rohan ₹1350")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 1500}, "Karan ₹1500")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 1700}, "Mihir ₹1700")

    # ── Forward: Marvel comics (Diya) ─────────────────────────────────────── #
    a = at("Original Marvel comic")
    if a:
        print("  Forward — Marvel comics (Diya):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 3000}, "Aarav ₹3000")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 3300}, "Tharun ₹3300")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 3600, "proxy_amount": 4200}, "Pranav ₹3600 + proxy ₹4200")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 3900}, "Arjun ₹3900 triggers proxy")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 4300}, "Karan ₹4300 beats proxy")

    # ── Sealed: Canon M50 (Diya) ──────────────────────────────────────────── #
    a = at("Canon EOS M50")
    if a:
        print("  Sealed — Canon M50 (Diya):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 29000}, "Varun ₹29000")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 30500}, "Riya ₹30500")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 31000}, "Pranav ₹31000 — top")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 28500}, "Sneha ₹28500")

    # ── Forward: Grewal Maths (Mihir) ─────────────────────────────────────── #
    a = at("Engineering Mathematics")
    if a:
        print("  Forward — Grewal Maths (Mihir):")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 300}, "Aarav ₹300")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 350}, "Rohan ₹350")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 400}, "Karan ₹400")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 450}, "Priya ₹450")

    # ── Dutch: Foldable table (Mihir) ─────────────────────────────────────── #
    a = at("Foldable study table")
    if a:
        print("  Dutch — Foldable table (Mihir):")
        safe_watch(tokens["Sneha"],  a["id"], "Sneha")
        safe_watch(tokens["Priya"],  a["id"], "Priya")
        safe_watch(tokens["Aanya"],  a["id"], "Aanya")

    # ── Forward: H&M coat (Sneha) ─────────────────────────────────────────── #
    a = at("H&M women's winter coat")
    if a:
        print("  Forward — H&M coat (Sneha):")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 1800}, "Riya ₹1800")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 2000}, "Diya ₹2000")
        safe_bid(tokens["Priya"],  a["id"], {"amount": 2200, "proxy_amount": 2700}, "Priya ₹2200 + proxy ₹2700")
        safe_bid(tokens["Aanya"],  a["id"], {"amount": 2500}, "Aanya ₹2500 triggers proxy")

    # ── Reverse: Web designer (Sneha) ─────────────────────────────────────── #
    a = at("Looking for a web designer")
    if a:
        print("  Reverse — Web designer (Sneha):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 3600}, "Varun ₹3600")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 3000}, "Ishaan undercuts ₹3000")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 2400}, "Arjun undercuts ₹2400")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 2000}, "Pranav undercuts ₹2000")

    # ── Sealed: OnePlus Nord (Rohan) ──────────────────────────────────────── #
    a = at("OnePlus Nord")
    if a:
        print("  Sealed — OnePlus Nord (Rohan):")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 14500}, "Mihir ₹14500")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 15200}, "Karan ₹15200")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 14000}, "Tharun ₹14000")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 15800}, "Aarav ₹15800 — top")

    # ── Forward: Cricket bat (Rohan) ──────────────────────────────────────── #
    a = at("Cricket bat")
    if a:
        print("  Forward — Cricket bat (Rohan):")
        safe_bid(tokens["Tharun"], a["id"], {"amount": 1500}, "Tharun ₹1500")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 1700}, "Arjun ₹1700")
        safe_bid(tokens["Karan"],  a["id"], {"amount": 1900, "proxy_amount": 2200}, "Karan ₹1900 + proxy ₹2200")
        safe_bid(tokens["Aarav"],  a["id"], {"amount": 2100}, "Aarav ₹2100 triggers proxy")

    # ── Forward: Ukulele (Priya) ──────────────────────────────────────────── #
    a = at("Ukulele")
    if a:
        print("  Forward — Ukulele (Priya):")
        safe_bid(tokens["Sneha"],  a["id"], {"amount": 1200}, "Sneha ₹1200")
        safe_bid(tokens["Diya"],   a["id"], {"amount": 1300}, "Diya ₹1300")
        safe_bid(tokens["Riya"],   a["id"], {"amount": 1450}, "Riya ₹1450")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 1600}, "Mihir ₹1600")

    # ── Sealed: Fossil watch (Priya) ──────────────────────────────────────── #
    a = at("Fossil Gen 5")
    if a:
        print("  Sealed — Fossil watch (Priya):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 8500},  "Varun ₹8500")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 9000},  "Ishaan ₹9000")
        safe_bid(tokens["Rohan"],  a["id"], {"amount": 9500},  "Rohan ₹9500")
        safe_bid(tokens["Arjun"],  a["id"], {"amount": 10000}, "Arjun ₹10000 — top")

    # ── Dutch: Rohit bat (Karan) ──────────────────────────────────────────── #
    a = at("Signed Rohit Sharma bat")
    if a:
        print("  Dutch — Rohit bat (Karan):")
        safe_watch(tokens["Tharun"], a["id"], "Tharun")
        safe_watch(tokens["Aarav"],  a["id"], "Aarav")
        safe_watch(tokens["Arjun"],  a["id"], "Arjun")
        safe_watch(tokens["Diya"],   a["id"], "Diya")

    # ── Reverse: Python tutor (Karan) ─────────────────────────────────────── #
    a = at("Need a Python tutor")
    if a:
        print("  Reverse — Python tutor (Karan):")
        safe_bid(tokens["Varun"],  a["id"], {"amount": 700}, "Varun ₹700")
        safe_bid(tokens["Pranav"], a["id"], {"amount": 600}, "Pranav undercuts ₹600")
        safe_bid(tokens["Ishaan"], a["id"], {"amount": 500}, "Ishaan undercuts ₹500")
        safe_bid(tokens["Mihir"],  a["id"], {"amount": 450}, "Mihir undercuts ₹450")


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

    print("\n[3/5] Registering + verifying users (15 total)...")
    tokens: Dict[str, str] = {}
    for u in USERS:
        tokens[u["name"]] = register_or_login(u)

    print("\n[4/5] Creating auctions for each seller (30 auctions, all formats)...")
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

    time.sleep(1)

    print("\n[5/5] Placing cross-bids and watchlist entries (dense simulation)...")
    place_cross_bids(tokens, auctions)

    print("\n  Bonus watchlist entries...")
    misc_watch_targets = [
        ("Aarav",  "Sony WH-1000XM4"),
        ("Aanya",  "iPhone 12"),
        ("Ishaan", "Wilson tennis racket"),
        ("Riya",   "Original Marvel comic"),
        ("Diya",   "Need help debugging"),
        ("Joy",    "Lenovo Legion"),
        ("Karan",  "Yamaha FS100C"),
        ("Priya",  "Calculus: Early Transcendentals"),
        ("Sneha",  "Canon EOS M50"),
        ("Rohan",  "HC Verma Concepts"),
        ("Mihir",  "iPad Air 4th Gen"),
    ]
    for who, title_prefix in misc_watch_targets:
        match = next(
            (a for full, a in auctions.items() if full.lower().startswith(title_prefix.lower())),
            None,
        )
        if match and who in tokens:
            safe_watch(tokens[who], match["id"], f"{who} ({title_prefix[:28]})")

    print("\n== DONE ==")
    print("Login at http://localhost:3000/login with any of these accounts (password: Password123!):")
    for u in USERS:
        print(f"  - {u['name']:<8} {u['email']}")
    print("\nAuction codes for quick lookup:")
    for title, a in auctions.items():
        print(f"  {a.get('auction_type', '?'):<12} {a.get('code'):<12} {title[:60]}")


if __name__ == "__main__":
    main()