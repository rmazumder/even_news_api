#!/usr/bin/env python3
"""Fetch popular Slickdeals via RSS and POST each as a news item to the deployed Worker.

Usage:
    WORKER_URL='https://<your-worker>.workers.dev' \
    API_KEY='<your-key>' \
    python3 scripts/import_slickdeals.py
"""

import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
import base64
import io
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html.parser import HTMLParser

try:
    from PIL import Image, ImageOps  # Pillow — only needed for thumbnail rendering
    HAVE_PIL = True
except ImportError:
    HAVE_PIL = False

FEED_URL = "https://slickdeals.net/newsearch.php?mode=popdeals&searcharea=deals&searchin=first&rss=1"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
      "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15")
SOURCE = "Slickdeals"
DEFAULT_CATEGORY = "deals"
BATCH_SIZE = 100  # API max

# Even G2 thumbnail target: a 144x144 square fits the image-container box
# (max 288w x 144h) without cropping the square Slickdeals thumbs. The display
# is 4-bit greyscale (16 shades), packed 2 pixels per byte, then base64-encoded.
THUMB_SIZE = 144
GRAY_LEVELS = 16


class _Stripper(HTMLParser):
    def __init__(self):
        super().__init__()
        self._parts = []
    def handle_data(self, data):
        self._parts.append(data)
    def text(self):
        return re.sub(r"\s+", " ", "".join(self._parts)).strip()


def strip_html(s: str) -> str:
    if not s:
        return ""
    p = _Stripper()
    p.feed(s)
    return p.text()


def to_iso(pub_date: str | None) -> str:
    if pub_date:
        try:
            dt = parsedate_to_datetime(pub_date)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except (TypeError, ValueError):
            pass
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fetch_feed() -> bytes:
    req = urllib.request.Request(FEED_URL, headers={"User-Agent": UA, "Accept": "application/rss+xml,*/*"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


IMG_SRC_RE = re.compile(r'<img\b[^>]*?\bsrc="([^"]+)"', re.IGNORECASE)


def extract_thumb_src(encoded_html: str) -> str | None:
    """Pull the first <img src> out of the content:encoded HTML (the deal thumbnail)."""
    m = IMG_SRC_RE.search(encoded_html or "")
    if not m:
        return None
    url = m.group(1).strip()
    return url if url.startswith(("http://", "https://")) else None


def fetch_image(url: str) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/*"})
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.read()
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, OSError):
        return None


def pack_gray4(levels: list[int], width: int, height: int) -> bytes:
    """Pack greyscale levels (0-15) into 2 pixels per byte: high nibble = left pixel."""
    out = bytearray()
    for y in range(height):
        base = y * width
        for x in range(0, width, 2):
            hi = levels[base + x] & 0x0F
            lo = (levels[base + x + 1] & 0x0F) if x + 1 < width else 0
            out.append((hi << 4) | lo)
    return bytes(out)


def render_thumbnail(image_bytes: bytes) -> str | None:
    """Resize -> autocontrast -> Floyd-Steinberg dither to 16 greys -> pack -> base64."""
    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("L")
    except OSError:
        return None
    img = ImageOps.autocontrast(img)
    # Center-crop+scale to the square target so non-square sources aren't distorted.
    img = ImageOps.fit(img, (THUMB_SIZE, THUMB_SIZE), Image.LANCZOS)

    w, h = img.size
    buf = [float(p) for p in img.tobytes()]  # 0..255, row-major (mode 'L')
    levels = [0] * (w * h)
    for y in range(h):
        for x in range(w):
            i = y * w + x
            old = buf[i]
            lvl = max(0, min(GRAY_LEVELS - 1, int(round(old / 255 * (GRAY_LEVELS - 1)))))
            levels[i] = lvl
            err = old - lvl * 255 / (GRAY_LEVELS - 1)  # quantization error
            if x + 1 < w:
                buf[i + 1] += err * 7 / 16
            if y + 1 < h:
                if x > 0:
                    buf[i + w - 1] += err * 3 / 16
                buf[i + w] += err * 5 / 16
                if x + 1 < w:
                    buf[i + w + 1] += err * 1 / 16

    return base64.b64encode(pack_gray4(levels, w, h)).decode("ascii")


CONTENT_NS = "{http://purl.org/rss/1.0/modules/content/}encoded"


def parse_items(xml_bytes: bytes) -> list[dict]:
    root = ET.fromstring(xml_bytes)
    channel = root.find("channel")
    if channel is None:
        return []
    items = []
    for item in channel.findall("item"):
        def text(tag: str) -> str:
            el = item.find(tag)
            return (el.text or "") if el is not None else ""

        title = text("title").strip()[:500]
        link = text("link").strip()
        if not title or not link.startswith(("http://", "https://")):
            continue

        description = strip_html(text("description"))
        encoded_el = item.find(CONTENT_NS)
        encoded_raw = (encoded_el.text or "") if encoded_el is not None else ""
        encoded = strip_html(encoded_raw)
        encoded = re.sub(r"^Thumb Score:\s*[+-]?\d+\s*", "", encoded).strip()

        if description and encoded and encoded != description:
            body = f"{description}\n\n{encoded}"
        else:
            body = encoded or description or title
        body = body[:50_000]

        category = (text("category").strip().lower() or DEFAULT_CATEGORY)[:50]
        published_at = to_iso(text("pubDate"))

        items.append({
            "title": title,
            "body": body,
            "url": link,
            "source": SOURCE,
            "category": category,
            "published_at": published_at,
            # Transient: the deal thumbnail URL, rendered to a packed thumbnail in
            # enrich_thumbnails() and dropped before the item is POSTed.
            "_thumb_src": extract_thumb_src(encoded_raw),
        })
    return items


def enrich_thumbnails(items: list[dict]) -> None:
    """Render each item's thumbnail in place: pop the transient _thumb_src, and on
    success add a base64 'thumbnail'. Failures (no image, fetch/decode error) just
    leave the item without a thumbnail — the field is optional in the API."""
    rendered = 0
    for it in items:
        src = it.pop("_thumb_src", None)
        if not src or not HAVE_PIL:
            continue
        raw = fetch_image(src)
        if raw is None:
            continue
        thumb = render_thumbnail(raw)
        if thumb:
            it["thumbnail"] = thumb
            rendered += 1
    if not HAVE_PIL:
        print("Pillow not installed (`pip install Pillow`) — skipping thumbnails.", file=sys.stderr)
    else:
        print(f"Rendered {rendered} of {len(items)} thumbnails.", file=sys.stderr)


def post_batch(worker_url: str, api_key: str, batch: list[dict]) -> dict:
    payload = json.dumps(batch).encode("utf-8")
    req = urllib.request.Request(
        worker_url.rstrip("/") + "/news",
        method="POST",
        headers={"X-API-Key": api_key, "Content-Type": "application/json"},
        data=payload,
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise SystemExit(f"POST {worker_url}/news failed: HTTP {e.code}\n{body}")


def main() -> int:
    worker_url = os.environ.get("WORKER_URL")
    api_key = os.environ.get("API_KEY")
    if not worker_url or not api_key:
        print("Set WORKER_URL and API_KEY environment variables.", file=sys.stderr)
        return 2

    print(f"Fetching {FEED_URL} ...", file=sys.stderr)
    xml_bytes = fetch_feed()
    items = parse_items(xml_bytes)
    print(f"Parsed {len(items)} deal items.", file=sys.stderr)
    if not items:
        return 0

    enrich_thumbnails(items)

    total_created = 0
    for i in range(0, len(items), BATCH_SIZE):
        batch = items[i:i + BATCH_SIZE]
        result = post_batch(worker_url, api_key, batch)
        created = result.get("created", 0)
        total_created += created
        print(f"  batch {i//BATCH_SIZE + 1}: created {created} (ids: {result.get('ids', [])[:3]}...)",
              file=sys.stderr)

    print(f"Done. Created {total_created} of {len(items)} items.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
