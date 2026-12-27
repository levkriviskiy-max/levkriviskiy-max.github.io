"""Сбор статистики для /admin/ и ленты /posts/. Запускается GitHub Action в репозитории сайта
(каждые 6 часов) из корня опубликованного сайта:  python .github/scripts/collect.py

Только реальные данные из публичных API площадок (без оценок и заглушек):
  Zenodo, Internet Archive, Figshare, OSF, Open Library, OpenAlex, Wikimedia, Bluesky, Mastodon, Telegram,
  посетители сайта — GoatCounter (если подключён).

История статистики хранится ЗАШИФРОВАННОЙ в data/stats/vault.json (AES-256-GCM):
  ключ данных K меняется при каждом запуске; K завёрнут мастер-ключом (секрет STATS_MASTER_KEY)
  и паролем каждого допущенного пользователя (секрет ADMIN_USERS = {"логин": "пароль"}, PBKDF2-SHA256).
  Удалённый из ADMIN_USERS пользователь теряет доступ со следующего запуска.
data/posts.json (лента постов для публичной страницы /posts/) остаётся открытой."""
import base64
import datetime as dt
import gzip
import hashlib
import html
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import quote

import requests
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ROOT = Path.cwd()
OUT = ROOT / "data" / "stats"
BSKY, MASTO_SERVER, MASTO_ID, TG = "levkrivickiy.bsky.social", "https://mastodon.social", "117423925027137722", "krivitsky_books"
FIELDS = ["zenodo_views", "zenodo_downloads", "archive_views", "figshare_views", "figshare_downloads",
          "zenodo_unique_views", "zenodo_unique_downloads", "osf_downloads", "openlibrary_readers", "citations"]
ITER = 600_000
WIKI_START = "20260801"
S = requests.Session()
S.headers["User-Agent"] = "krivitsky-site-stats/1.1 (+https://levkriviskiy-max.github.io)"


def get(url, **kw):
    err = None
    for i in range(4):
        try:
            r = S.get(url, timeout=60, **kw)
            if r.status_code == 429:
                time.sleep(30 * (i + 1)); continue
            r.raise_for_status()
            return r
        except requests.RequestException as e:
            err = e
            if getattr(e, "response", None) is not None and e.response.status_code == 404:
                break
            time.sleep(5 * (i + 1))
    raise err


# ---------- шифрование ----------
b64 = lambda b: base64.b64encode(b).decode()
ub64 = base64.b64decode


def seal(key, data):
    iv = os.urandom(12)
    return {"iv": b64(iv), "ct": b64(AESGCM(key).encrypt(iv, data, None))}


def unseal(key, box):
    return AESGCM(key).decrypt(ub64(box["iv"]), ub64(box["ct"]), None)


def kdf(password, salt):
    return PBKDF2HMAC(hashes.SHA256(), 32, salt, ITER).derive(password.encode("utf-8"))


def uid(uid_salt, login):
    return hashlib.sha256(uid_salt + login.strip().lower().encode("utf-8")).hexdigest()


def secrets_or_exit():
    m, u = os.environ.get("STATS_MASTER_KEY"), os.environ.get("ADMIN_USERS")
    if not m or not u:
        sys.exit("Нет секретов STATS_MASTER_KEY / ADMIN_USERS — открытую статистику не пишу.")
    master = ub64(m)
    users = json.loads(u)
    if len(master) != 32 or not users:
        sys.exit("STATS_MASTER_KEY должен быть 32 байта (base64), ADMIN_USERS — непустой JSON.")
    return master, users


def load_history(master):
    vf, legacy = OUT / "vault.json", OUT / "history.json"
    if vf.exists():
        v = json.loads(vf.read_text(encoding="utf-8"))
        key = unseal(master, v["master"])
        return json.loads(gzip.decompress(unseal(key, v["data"]))), ub64(v["uid_salt"])
    if legacy.exists():
        return json.loads(legacy.read_text(encoding="utf-8")), os.urandom(16)
    return {"days": {}}, os.urandom(16)


def save_history(hist, master, users, uid_salt):
    key = os.urandom(32)
    vault = {"v": 1, "kdf": {"alg": "PBKDF2-SHA256", "iter": ITER}, "uid_salt": b64(uid_salt),
             "updated": hist["updated"],
             "data": seal(key, gzip.compress(json.dumps(hist, ensure_ascii=False, separators=(",", ":")).encode())),
             "master": seal(master, key), "users": {}}
    for login, pw in users.items():
        salt = os.urandom(16)
        vault["users"][uid(uid_salt, login)] = {"salt": b64(salt), **seal(kdf(pw, salt), key)}
    (OUT / "vault.json").write_text(json.dumps(vault, separators=(",", ":")), encoding="utf-8")
    (OUT / "history.json").unlink(missing_ok=True)


# ---------- книги ----------
def books():
    js = (ROOT / "data" / "books.js").read_text(encoding="utf-8")
    return json.loads(js.split("=", 1)[1].rstrip().rstrip(";"))["books"]


def sources():
    f = ROOT / "data" / "sources.json"
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def osf_name(book_id):
    """krivitsky_<slug>[_vNN]_<lang>  ->  <lang>-<slug>[-vNN] (имя файла в проекте OSF без расширения: .pdf или .docx)"""
    m = re.match(r"krivitsky_(.+?)(?:_(v\d+))?_([a-z]{2})$", book_id)
    return f"{m.group(3)}-{m.group(1)}" + (f"-{m.group(2)}" if m.group(2) else "") if m else None


def book_stats(bs, src):
    out = {b["id"]: [None] * len(FIELDS) for b in bs}
    dois = {}
    for b in bs:
        row = out[b["id"]]
        if m := re.search(r"10\.5281/zenodo\.(\d+)$", b["links"].get("zenodo", "")):
            dois[m.group(0).lower()] = b["id"]
            try:
                rec = get(f"https://zenodo.org/api/records/{m.group(1)}").json()
                st = rec.get("stats", {})
                if rec.get("conceptdoi"):            # OpenAlex индексирует обычно общий (concept) DOI
                    dois[rec["conceptdoi"].lower()] = b["id"]
                row[0], row[1] = st.get("views"), st.get("downloads")
                row[5], row[6] = st.get("unique_views"), st.get("unique_downloads")
            except Exception as e:
                print("zenodo", b["id"], e)
            time.sleep(1.1)
        if m := re.search(r"figshare\.com/articles/.*/(\d+)", b["links"].get("figshare", "")):
            try:
                row[3] = get(f"https://stats.figshare.com/total/views/article/{m.group(1)}").json()["totals"]
                row[4] = get(f"https://stats.figshare.com/total/downloads/article/{m.group(1)}").json()["totals"]
            except Exception as e:
                print("figshare", b["id"], e)
    # Internet Archive
    ia = {b["links"]["archive"].rsplit("/", 1)[1]: b["id"] for b in bs if b["links"].get("archive")}
    ids = list(ia)
    for i in range(0, len(ids), 15):
        try:
            for ident, v in get("https://be-api.us.archive.org/views/v1/short/" + ",".join(ids[i:i + 15])).json().items():
                out[ia[ident]][2] = v.get("all_time")
        except Exception as e:
            print("archive", e)
    # OSF: счётчик скачиваний каждого файла
    nodes = {}
    for b in bs:
        if m := re.search(r"osf\.io/([a-z0-9]+)", b["links"].get("osf", "")):
            nodes.setdefault(m.group(1), []).append(b["id"])
    for node, bids in nodes.items():
        try:
            url, files = f"https://api.osf.io/v2/nodes/{node}/files/osfstorage/?page[size]=100", {}
            while url:
                j = get(url).json()
                for f in j["data"]:
                    files[f["attributes"]["name"].rsplit(".", 1)[0]] = (f["attributes"].get("extra") or {}).get("downloads")
                url = j["links"].get("next")
            for bid in bids:
                if (n := osf_name(bid)) in files:
                    out[bid][7] = files[n]
        except Exception as e:
            print("osf", node, e)
    # Open Library: сколько читателей добавили книгу на полки (хочу прочитать / читаю / прочитал)
    for bid, edition in (src.get("openlibrary") or {}).items():
        if bid not in out:
            continue
        try:
            work = get(f"https://openlibrary.org{edition}.json").json()["works"][0]["key"]
            c = get(f"https://openlibrary.org{work}/bookshelves.json").json()["counts"]
            out[bid][8] = sum(c.get(k, 0) for k in ("want_to_read", "currently_reading", "already_read"))
        except Exception as e:
            print("openlibrary", bid, e)
    # OpenAlex: цитирования по DOI Zenodo
    dl = list(dois)
    for i in range(0, len(dl), 40):
        try:
            res = get("https://api.openalex.org/works", params={
                "filter": "doi:" + "|".join(dl[i:i + 40]), "select": "doi,cited_by_count", "per-page": 50}).json()
            for w in res.get("results", []):
                d = (w.get("doi") or "").lower().removeprefix("https://doi.org/")
                if d in dois:
                    out[dois[d]][9] = w.get("cited_by_count")
        except Exception as e:
            print("openalex", e)
    return out


def wiki_daily(src):
    """Просмотры страниц Wikimedia по дням (официальный Pageviews API, только люди, без ботов)."""
    end = dt.date.today().strftime("%Y%m%d")
    res = {}
    pages = [(site, t) for site, ts in (src.get("wikimedia") or {}).items() for t in ts]
    pages += [("www.wikidata.org", q) for q in src.get("wikidata") or []]
    for site, title in pages:
        art = quote(title.replace(" ", "_"), safe="")
        try:
            r = S.get(f"https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/{site}/all-access/user/"
                      f"{art}/daily/{WIKI_START}/{end}", timeout=60)
            if r.status_code == 404:          # просмотров ещё не было
                continue
            r.raise_for_status()
            day = res.setdefault(site, {})
            for it in r.json()["items"]:
                d = f"{it['timestamp'][:4]}-{it['timestamp'][4:6]}-{it['timestamp'][6:8]}"
                day[d] = day.get(d, 0) + it["views"]
        except Exception as e:
            print("wikimedia", site, title, e)
        time.sleep(0.05)
    return res


# ---------- соцсети ----------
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
        page = get(f"https://t.me/s/{TG}").text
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
    master, users = secrets_or_exit()
    OUT.mkdir(parents=True, exist_ok=True)
    hist, uid_salt = load_history(master)
    bs, src = books(), sources()
    stats = book_stats(bs, src)
    posts, social = posts_and_social()
    now = dt.datetime.now(dt.timezone.utc)
    today = now.date().isoformat()
    old_fields = hist.get("fields") or FIELDS[:5]
    if old_fields != FIELDS:                      # старые снимки: дополнить пустыми полями
        for d in hist["days"].values():
            d["books"] = {k: [dict(zip(old_fields, v)).get(f) for f in FIELDS] for k, v in d["books"].items()}
    hist["fields"] = FIELDS
    hist["days"][today] = {"books": stats, "social": social,
                           "post_views": {p["url"]: p.get("views") if p["src"] == "telegram" else p.get("likes")
                                          for p in posts}}
    if v := visits():
        hist["days"][today]["visits"] = v
    hist["wiki_daily"] = wiki_daily(src)
    hist["updated"] = now.isoformat(timespec="minutes")
    save_history(hist, master, users, uid_salt)
    (ROOT / "data" / "posts.json").write_text(json.dumps({"updated": hist["updated"], "posts": posts},
                                                         ensure_ascii=False, indent=1), encoding="utf-8")
    filled = {f: sum(1 for r in stats.values() if r[i] is not None) for i, f in enumerate(FIELDS)}
    print(f"books {len(stats)}, posts {len(posts)}, social {social}, users {len(users)}")
    print("заполнено по полям:", filled)
    print("wikimedia:", {k: sum(v.values()) for k, v in hist["wiki_daily"].items()})


if __name__ == "__main__":
    main()
