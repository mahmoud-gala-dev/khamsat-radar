#!/usr/bin/env python3
"""سحب طلبات مجتمع خمسات مرة واحدة في اليوم وتحديث data.json و feed.json.

- طلب HTTP واحد بس في كل تشغيل (الصفحة الأولى من /community/requests).
- بيحتفظ بالطلبات القديمة في أرشيف، ويعمل دمج بالـ id، فالصفحة بتعرض
  الطلبات الحالية + اللي ظهرت في آخر ٣٠ يوم.
- مفيش نصوص طلبات ومفيش أسماء أصحاب: العنوان، الرابط، وقت النشر،
  آخر تفاعل، وعدد التعليقات بس.
- لو خمسات ردت بحماية أو صفحة مش مفهومة، السكربت بيخرج بكود 2
  ومش بيكتب أي حاجة، فآخر نسخة شغالة بتفضل زي ما هي.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from html import unescape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_PATH = os.path.join(ROOT, "data.json")
FEED_PATH = os.path.join(ROOT, "feed.json")

SOURCE = "https://khamsat.com/community/requests"
UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
)
RETENTION_DAYS = 30
MAX_ITEMS = 400

STOPWORDS = set(
    """
    في من على عن الى إلى مع او أو ثم لكن ان أن إن لا ما هو هي هم كان كانت يكون
    هذا هذه ذلك تلك التي الذي الذين اللي كل بعض عند عندي لدي لدى بعد قبل بين حتى
    عندنا لنا لي له لها لهم عليه عليها فيه فيها منه منها اليه إليه نفس جدا ايضا
    أيضًا كمان برضو بس ممكن عايز عاوز محتاج مطلوب اريد أريد عايزة محتاجة ابحث
    ابحث عن يرجى من فضلك لو سمحت اذا إذا كان لو عشان علشان لان لأن حابب حابه
    وياريت ياريت ويا ريت كمان كذلك خلال حسب دون بدون غير سوى حول ضد نحو منذ
    والله بس كذلك هنا هناك الان الآن جديد جديدة حديث حديثة سريع بسرعة
    the and for with from this that you your are was were will can
    """.split()
)

AR_DIACRITICS = re.compile(r"[\u0617-\u061A\u064B-\u0652\u0670\u06D6-\u06ED]")
TOKEN_RE = re.compile(r"[A-Za-z0-9][A-Za-z0-9+.#-]*|[\u0600-\u06FF]{2,}")


def fetch(url: str):
    """ترجع (نص الصفحة، كود الحالة، نوع المحتوى)."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "ar,en;q=0.8",
            "Cache-Control": "no-cache",
        },
    )
    with urllib.request.urlopen(req, timeout=45) as res:
        charset = res.headers.get_content_charset() or "utf-8"
        body = res.read().decode(charset, "replace")
        return body, res.status, res.headers.get("content-type", "")


def fetch_with_browser(url: str) -> str:
    """فتح الصفحة بمتصفح حقيقي (نفس اللي بيحصل لما حد يفتحها من جهازه).

    خمسات بتحمي الصفحات العامة بحماية AWS WAF، والطلب العادي بياخد صفحة
    تحدي 202 من غير محتوى. المتصفح بيعدّي التحدي طبيعي وبيجيب الصفحة.
    """
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        context = browser.new_context(locale="ar-EG", user_agent=UA, viewport={"width": 1280, "height": 900})
        page = context.new_page()
        page.goto(url, wait_until="domcontentloaded", timeout=90000)
        try:
            page.wait_for_selector("#topics .row-item", timeout=60000)
        except Exception:
            page.wait_for_timeout(5000)
        html = page.content()
        browser.close()
    return html


def clean_text(value: str) -> str:
    return re.sub(r"\s+", " ", unescape(value or "")).strip()


def keywords_of(title: str, limit: int = 8):
    """كلمات دلالية من العنوان: من غير تشكيل ولا كلمات وصل، وبأصل الكلمة."""
    text = AR_DIACRITICS.sub("", title or "")
    out, seen = [], set()
    for raw in TOKEN_RE.findall(text):
        token = raw.strip(".-#")
        if len(token) < 3:
            continue
        low = token.lower()
        if low in STOPWORDS or low in seen:
            continue
        # كلمات عربية طويلة بتبدأ بـ"ال" بنشيلها عشان البحث يطابق
        if low.startswith("ال") and len(low) > 4 and low[2:] not in STOPWORDS:
            low = low[2:]
            token = token[2:]
        if low in seen or low in STOPWORDS or len(low) < 3:
            continue
        seen.add(low)
        out.append(token)
        if len(out) >= limit:
            break
    return out


AR_COUNT_WORDS = {"عرض واحد": 1, "عرضين": 2, "عرضان": 2, "ثلاثة عروض": 3, "أربعة عروض": 4}


def proposals_of(block: str):
    """عدد العروض المقدّمة على الطلب زي ما خمسات بتعرضه.

    خمسات بتكتب الرقم في <b class="num">4</b> عروض، ولو الرقم 1 أو 2 بتكتبه
    بالحروف (عرض واحد / عرضان) من غير رقم.
    """
    m = re.search(r'<b class="num">(\d+)</b>\s*عروض', block)
    if m:
        return int(m.group(1))
    for word, value in AR_COUNT_WORDS.items():
        if word in block:
            return value
    m = re.search(r'<b class="num">(\d+)</b>', block)
    if m:
        return int(m.group(1))
    return None


def parse(html: str):
    """ترجع (items, complete). complete=False لو الصفحة مش شكل قائمة الطلبات.

    شكل الصفحة بيتغيّر من وقت للتاني: الـ id كان topic- وبقى request-، والتاريخ
    بقى <time> واحد بدل اتنين، والتصنيف بقى في رابط /requests?category=.
    عشان كده الـ regex مرن، والتصنيف بناخده من خمسات نفسها مش بنخمّنه.
    """
    blocks = re.split(r'<li class="row-item"', html)[1:]
    items = []
    for block in blocks:
        block = block.split("</li>", 1)[0]
        m_id = re.search(r'id="(?:topic|request)-(\d+)"', block)
        m_title = re.search(
            r'topic-title"[^>]*>\s*<a href="([^"]+)"[^>]*>(.*?)</a>', block, re.S
        )
        if not (m_id and m_title):
            continue
        href = unescape(m_title.group(1))
        title = clean_text(re.sub(r"<[^>]+>", " ", m_title.group(2)))
        times = re.findall(r'<time datetime="([^"]+)"', block)
        m_cat = re.search(
            r'href="/requests\?category=([a-z0-9-]+)"[^>]*>\s*([^<]+?)\s*</a>', block
        )
        count = proposals_of(block)
        item = {
            "id": m_id.group(1),
            "title": title,
            "url": href if href.startswith("http") else "https://khamsat.com" + href,
            "posted_at": times[0] if times else None,
            "last_activity_at": times[1] if len(times) > 1 else (times[0] if times else None),
            "keywords": keywords_of(title),
            "comments": count,
            "proposals": count,
            "cat_slug": m_cat.group(1) if m_cat else None,
            "cat_name": clean_text(m_cat.group(2)) if m_cat else None,
        }
        items.append(item)
    return items, len(items) >= 5


def load_json(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def iso(dt):
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def merge(previous, fresh, now_dt):
    """دمج بالـ id: الطلبات الحالية بتتحدّث، والقديمة بتفضل في الأرشيف."""
    now = iso(now_dt)
    archive = {}
    for item in (previous or {}).get("items", []):
        if not item.get("id"):
            continue
        archive[item["id"]] = dict(item)

    fresh_ids = set()
    added = 0
    for item in fresh:
        fresh_ids.add(item["id"])
        old = archive.get(item["id"], {})
        merged = dict(old)
        merged.update(item)
        merged["first_seen_at"] = old.get("first_seen_at") or now
        merged["last_seen_at"] = now
        merged["listed"] = True
        if not old:
            added += 1
        archive[item["id"]] = merged

    for item_id, item in archive.items():
        if item_id not in fresh_ids:
            item["listed"] = False

    cutoff = now_dt - timedelta(days=RETENTION_DAYS)
    kept = []
    for item in archive.values():
        seen = item.get("last_seen_at") or item.get("posted_at")
        try:
            seen_dt = datetime.fromisoformat(str(seen).replace("Z", "+00:00"))
        except ValueError:
            seen_dt = now_dt
        if seen_dt.tzinfo is None:
            seen_dt = seen_dt.replace(tzinfo=timezone.utc)
        if seen_dt >= cutoff:
            kept.append(item)

    def sort_key(item):
        return item.get("posted_at") or ""

    kept.sort(key=sort_key, reverse=True)
    return kept[:MAX_ITEMS], added, len(fresh_ids)


def main():
    from_file = None
    use_browser = "--browser" in sys.argv
    if len(sys.argv) > 2 and sys.argv[1] == "--from-file":
        from_file = sys.argv[2]

    now_dt = datetime.now(timezone.utc)
    now = iso(now_dt)

    status = ctype = None
    if from_file:
        html = open(from_file, encoding="utf-8").read()
    else:
        html = ""
        if use_browser:
            try:
                html = fetch_with_browser(SOURCE)
            except Exception as exc:  # noqa: BLE001 - نطبع السبب ونوقف
                print(f"تعذّر فتح الصفحة بالمتصفح: {exc}", file=sys.stderr)
                return 2
        if not html:
            last_error = None
            for attempt in (1, 2):
                try:
                    html, status, ctype = fetch(SOURCE)
                    break
                except urllib.error.HTTPError as exc:
                    status = exc.code
                    last_error = exc
                except (urllib.error.URLError, OSError) as exc:
                    last_error = exc
                if attempt == 1:
                    time.sleep(30)
        if not html:
            print(f"تعذّر الوصول لخمسات: {last_error}", file=sys.stderr)
            return 2

    fresh, complete = parse(html)
    if not complete:
        m_title = re.search(r"<title[^>]*>(.*?)</title>", html, re.S)
        topic_ids = html.count('id="topic-')
        request_ids = html.count('id="request-')
        page_title = m_title.group(1).strip()[:80] if m_title else ""
        print(
            "الصفحة رجعت بشكل مش متوقع (حماية أو تغيير في الصفحة). "
            "مفيش كتابة، وآخر نسخة شغالة زي ما هي.\n"
            f"status={status} type={ctype} len={len(html)} "
            f"row_item={'row-item' in html} parsed={len(fresh)} "
            f"id_topic={topic_ids} id_request={request_ids} title={page_title!r}",
            file=sys.stderr,
        )
        return 2

    previous = load_json(DATA_PATH)
    items, added, listed = merge(previous, fresh, now_dt)

    note = (
        "عناوين وروابط وأوقات وتصنيف وعدد عروض فقط. نصوص الطلبات وأسماء أصحابها "
        "مش منشورة هنا."
    )
    data = {
        "synced_at": now,
        "source": SOURCE,
        "note": note,
        "schedule": "تحديث تلقائي مرة واحدة في اليوم",
        "count": len(items),
        "listed_count": listed,
        "new_this_pull": added,
        "items": items,
    }

    feed = {
        "generated_at": now,
        "source": SOURCE,
        "count": len(items),
        "items": [
            {
                "id": it["id"],
                "title": it["title"],
                "url": it["url"],
                "posted_at": it.get("posted_at"),
                "last_activity_at": it.get("last_activity_at"),
                "comments": it.get("comments"),
                "proposals": it.get("proposals", it.get("comments")),
                "cat_slug": it.get("cat_slug"),
                "cat_name": it.get("cat_name"),
                "listed": it.get("listed", False),
            }
            for it in items
        ],
    }

    with open(DATA_PATH, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    with open(FEED_PATH, "w", encoding="utf-8") as fh:
        json.dump(feed, fh, ensure_ascii=False, indent=1)
        fh.write("\n")

    print(
        f"ok: {listed} طلب في الصفحة، {added} جديد، "
        f"{len(items)} في الأرشيف بعد الدمج"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
