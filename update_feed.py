#!/usr/bin/env python3
"""يحدّث feed.json من صفحة طلبات مجتمع خمسات العامة.

- بيقرأ صفحة واحدة فقط (https://khamsat.com/community/requests) كل تشغيل.
- ما بيستخدمش /ajax/ ولا /search* (ممنوعة في robots.txt) وما بيسجّلش دخول ولا بينشر أي حاجة.
- التفاصيل الكاملة (نص الطلب وعدد التعليقات) بتيجي من data.json اللي بيتجمع بالمتصفح،
  لأن صفحات الطلبات محمية بـ AWS WAF وبتحتاج متصفح حقيقي.

ملاحظة: خمسات بتحمي صفحاتها بـ AWS WAF. سيرفرات GitHub Actions أحيانًا بتتحجب.
في الحالة دي السكربت بيخرج بنجاح بدون تغيير، والصفحة بتفضل شغالة على آخر مزامنة.
"""
import json
import re
import html
import datetime
import sys
import time
import urllib.request
import urllib.error

LIST_URL = "https://khamsat.com/community/requests"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "ar,en-US;q=0.8,en;q=0.6",
    "Referer": "https://khamsat.com/",
    "Upgrade-Insecure-Requests": "1",
}

ROW = re.compile(r'<tr id="forum_post-(\d+)" class="forum_post">(.*?)</tr>', re.S)
TITLE = re.compile(r'<h3 class="details-head"><a class="ajaxbtn" href="([^"]+)">(.*?)</a></h3>', re.S)
AUTHOR = re.compile(r'<li>\s*<a class="user" href="(/user/[^"]+)"><i class="fa fa-fw fa-user"></i>\s*(.*?)</a>', re.S)
STAMP = re.compile(r'title="(\d{2}/\d{2}/\d{4} \d{2}:\d{2}:\d{2} GMT)"')


def fetch(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def iso(stamp):
    try:
        return datetime.datetime.strptime(stamp, "%d/%m/%Y %H:%M:%S GMT").replace(
            tzinfo=datetime.timezone.utc
        ).isoformat()
    except ValueError:
        return None


def strip_tags(s):
    return html.unescape(re.sub(r"<[^>]+>", "", s)).strip()


def parse(page):
    items = []
    for pid, block in ROW.findall(page):
        t = TITLE.search(block)
        a = AUTHOR.search(block)
        stamps = STAMP.findall(block)
        if not t:
            continue
        items.append({
            "id": pid,
            "title": strip_tags(t.group(2)),
            "url": "https://khamsat.com" + html.unescape(t.group(1)),
            "author": strip_tags(a.group(2)) if a else "",
            "author_url": "https://khamsat.com" + a.group(1) if a else "",
            "posted_at": iso(stamps[0]) if stamps else None,
            "last_activity_at": iso(stamps[1]) if len(stamps) > 1 else (iso(stamps[0]) if stamps else None),
        })
    return items


def main():
    page = None
    for attempt in range(1, 4):
        try:
            page = fetch(LIST_URL)
            break
        except urllib.error.HTTPError as e:
            print(f"attempt {attempt}: HTTP {e.code}", file=sys.stderr)
        except Exception as e:  # noqa: BLE001
            print(f"attempt {attempt}: {e}", file=sys.stderr)
        time.sleep(5 * attempt)

    if not page:
        print("تعذر قراءة الصفحة (غالبًا حجب AWS WAF لسيرفرات GitHub). لا تغيير في feed.json.")
        return 0

    items = parse(page)
    if not items:
        print("لم يتم استخراج أي طلب من الصفحة. لا تغيير في feed.json.")
        return 0

    feed = {
        "generated_at": datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat(),
        "source": LIST_URL,
        "count": len(items),
        "items": items,
    }
    with open("feed.json", "w", encoding="utf-8") as f:
        json.dump(feed, f, ensure_ascii=False, indent=1)
    print(f"feed.json: {len(items)} items")
    return 0


if __name__ == "__main__":
    sys.exit(main())
