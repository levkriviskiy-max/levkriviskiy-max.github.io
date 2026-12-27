"""Сбор статистики для /admin/ и ленты /posts/. Запускается GitHub Action в репозитории сайта
(каждые 6 часов) из корня опубликованного сайта:  python .github/scripts/collect.py
Пишет data/stats/history.json (снимок за каждый день: накопительные счётчики) и data/posts.json.
Только публичные API, без ключей."""
import datetime as dt
import html
import json
import re
import time
from pathlib import Path

import requests

ROOT = Path.cwd()
OUT = ROOT / "data" / "stats"
BSKY, MASTO_SERVER, MASTO_ID, TG = "levkrivickiy.bsky.social", "https://mastodon.social", "117423925027137722", "krivitsky_books"
S = requests.Session()
S.headers["User-Agent"] = "krivitsky-site-stats/1.0 (+https://levkriviskiy-max.github.io)"


def get(url, **kw):
    for i in range(4):
        try:
            r = S.get(url, timeout=60, **kw)
            if r.status_code == 429:
                time.sleep(30 * (i + 1)); continue
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            err = e
            time.sleep(5 * (i + 1))
    raise err


def books():
    js = (ROOT / "data" / "books.js").read_text(encoding="utf-8")
    return json.loads(js.split("=", 1)[1].rstrip().rstrip(";"))["books"]


def book_stats(bs):
    """id -> [zenodo_views, zenodo_downloads, archive_views, figshare_views, figshare_downloads]"""
    out = {b["id"]: [None] * 5 for b in bs}
    for b in bs:
        doi = b["links"].get("zenodo", "")
        if m := re.search(r"zenodo\.(\d+)$", doi):
            try:
                st = get(f"https://zenodo.org/api/records/{m.group(1)}").json().get("stats", {})
                out[b["id"]][0:2] = [st.get("views"), st.get("downloads")]
            except Exception as e:
                print("zenodo", b["id"], e)
            time.sleep(1.1)
        if m := re.search(r"figshare\.com/articles/.*/(\d+)", b["links"].get("figshare", "")):
            try:
                out[b["id"]][3] = get(f"https://stats.figshare.com/total/views/article/{m.group(1)}").json()["totals"]
                out[b["id"]][4] = get(f"https://stats.figshare.com/total/downloads/article/{m.group(1)}").json()["totals"]
            except Exception as e:
                print("figshare", b["id"], e)
    ia = {b["links"]["archive"].rsplit("/", 1)[1]: b["id"] for b in bs if b["links"].get("archive")}
    ids = list(ia)
    for i in range(0, len(ids), 15):
        try:
            for ident, v in get("https://be-api.us.archive.org/views/v1/short/" + ",".join(ids[i:i + 15])).json().items():
                out[ia[ident]][2] = v.get("all_time")
        except Exception as e:
            print("archive", e)
    return out


def tg_page():
    return get(f"https://t.me/s/{TG}").text


def posts_and_social():
    posts, social = [], {}
    try:
        p = get("https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile", params={"actor": BSKY}).json()
        social["bluesky"] = p.get("followersCount")
        feed = get("https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed",
                   params={"actor": BSKY, "limit": 40, "filter": "posts_no_replies"}).json()["feed"]
        for it in feed:
            po = it["post"]
            if po["author"]["handle"] != BSKY:
                continue
            emb = po.get("embed", {})
            img = (emb.get("images") or [{}])[0].get("thumb") if emb else None
            posts.append({"src": "bluesky", "date": po["record"].get("createdAt"), "text": po["record"].get("text", ""),
                          "url": f"https://bsky.app/profile/{BSKY}/post/{po['uri'].rsplit('/', 1)[1]}", "img": img,
                          "likes": po.get("likeCount", 0), "reposts": po.get("repostCount", 0)})
    except Exception as e:
        print("bluesky", e)
    try:
        social["mastodon"] = get(f"{MASTO_SERVER}/api/v1/accounts/{MASTO_ID}").json().get("followers_count")
        for st in get(f"{MASTO_SERVER}/api/v1/accounts/{MASTO_ID}/statuses",
                      params={"limit": 40, "exclude_replies": "true", "exclude_reblogs": "true"}).json():
            text = html.unescape(re.sub(r"<br\s*/?>|</p><p>", "\n", st["content"]))
            img = (st.get("media_attachments") or [{}])[0].get("preview_url")
            posts.append({"src": "mastodon", "date": st["created_at"], "text": re.sub(r"<[^>]+>", "", text),
                          "url": st["url"], "img": img, "likes": st.get("favourites_count", 0),
                          "reposts": st.get("reblogs_count", 0)})
    except Exception as e:
        print("mastodon", e)
    try:
        page = tg_page()
        if m := re.search(r'tgme_channel_info_counter"><span class="counter_value">([^<]+)</span> <span class="counter_type">subscriber', page):
            social["telegram"] = parse_num(m.group(1))
        for blk in page.split('class="tgme_widget_message_wrap')[1:]:
            pid = re.search(r'data-post="([^"]+)"', blk)
            date = re.search(r'datetime="([^"]+)"', blk)
            if not pid or not date:
                continue
            txt = re.search(r'tgme_widget_message_text[^>]*>(.*?)</div>', blk, re.S)
            text = html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<br\s*/?>", "\n", txt.group(1)))) if txt else ""
            views = re.search(r'tgme_widget_message_views">([^<]+)', blk)
            img = re.search(r"background-image:url\('([^']+)'\)", blk)
            posts.append({"src": "telegram", "date": date.group(1), "text": text, "url": f"https://t.me/{pid.group(1)}",
                          "img": img.group(1) if img else None, "views": parse_num(views.group(1)) if views else None})
    except Exception as e:
        print("telegram", e)
    posts.sort(key=lambda p: p["date"] or "", reverse=True)
    return posts, social


def parse_num(s):
    s = s.strip().replace(",", ".").upper()
    mult = 1000 if s.endswith("K") else 1_000_000 if s.endswith("M") else 1
    return int(float(s.rstrip("KM")) * mult)


def visits():
    """Посетители сайта из GoatCounter (если подключён: GOATCOUNTER_CODE и GOATCOUNTER_TOKEN)."""
    import os
    code, tok = os.environ.get("GOATCOUNTER_CODE"), os.environ.get("GOATCOUNTER_TOKEN")
    if not code or not tok:
        return None
    api = f"https://{code}.goatcounter.com/api/v0"
    h = {"Authorization": f"Bearer {tok}"}
    now = dt.datetime.now(dt.timezone.utc)

    def total(days):
        start = (now - dt.timedelta(days=days)).strftime("%Y-%m-%dT00:00:00Z") if days else "2026-01-01T00:00:00Z"
        return get(f"{api}/stats/total", headers=h, params={"start": start}).json().get("total")
    try:
        res = {"today": get(f"{api}/stats/total", headers=h,
                            params={"start": now.strftime("%Y-%m-%dT00:00:00Z")}).json().get("total"),
               "week": total(7), "month": total(30), "total": total(None)}
        hits = get(f"{api}/stats/hits", headers=h,
                   params={"start": (now - dt.timedelta(days=30)).strftime("%Y-%m-%dT00:00:00Z"), "limit": 25}).json()
        res["pages"] = [[x.get("path"), x.get("count")] for x in hits.get("hits", [])]
        return res
    except Exception as e:
        print("goatcounter", e)
        return None


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    hist_f = OUT / "history.json"
    hist = json.loads(hist_f.read_text(encoding="utf-8")) if hist_f.exists() else {"days": {}}
    bs = books()
    stats = book_stats(bs)
    posts, social = posts_and_social()
    now = dt.datetime.now(dt.timezone.utc)
    hist["fields"] = ["zenodo_views", "zenodo_downloads", "archive_views", "figshare_views", "figshare_downloads"]
    hist["days"][now.date().isoformat()] = {"books": stats, "social": social,
                                             "post_views": {p["url"]: p.get("views") or p.get("likes")
                                                            for p in posts}}
    if v := visits():
        hist["days"][now.date().isoformat()]["visits"] = v
    hist["updated"] = now.isoformat(timespec="minutes")
    hist_f.write_text(json.dumps(hist, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (ROOT / "data" / "posts.json").write_text(json.dumps({"updated": hist["updated"], "posts": posts},
                                                         ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"books {len(stats)}, posts {len(posts)}, social {social}")


if __name__ == "__main__":
    main()
