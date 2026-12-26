"""Read the weekly schedule, merge it into the encrypted history and save docs/data.enc.json.
Public logs: print counts only, never names."""
import base64, csv, gzip, json, os, re, sys, unicodedata, urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from bs4 import BeautifulSoup
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

TZ = ZoneInfo("Asia/Jerusalem")
OUT = Path(__file__).resolve().parent.parent / "docs" / "data.enc.json"
ASK = Path(__file__).resolve().parent.parent / "link.enc.json"
ITER = 600_000
WEEKDAY = {"א": 6, "ב": 0, "ג": 1, "ד": 2, "ה": 3, "ו": 4}
SUBJECTS = {"אנגלית", "מתמטיקה", "חינוך", "פיננסי", "לשון", "היסטוריה", "אזרחות", "ספרות", "מדעים",
            "תנך", 'תנ"ך', "גאוגרפיה", "גיאוגרפיה", "ערבית", "עברית", "ספורט", 'חנ"ג', "אמנות", "מוזיקה",
            "תאטרון", "תיאטרון", "מחול", "פיזיקה", "כימיה", "ביולוגיה", "מחשבים"}
b64, unb64 = lambda b: base64.b64encode(b).decode(), base64.b64decode


class ReadError(Exception):
    pass


def clean(s):
    s = re.sub(r"[\u200e\u200f\u202a-\u202e]", "", s.replace("\xa0", " "))
    s = re.sub(r"[׳’`]", "'", re.sub(r"[–—־]", "-", s)).replace("״", '"')
    return re.sub(r"\s+", " ", s).strip()


def has_word(text, name):
    return re.search(r"(?<![\w'\"])" + re.escape(name) + r"(?![\w'\"])", text) is not None


def read_table(html, today):
    """-> {date: {row title: [lines]}}"""
    for table in BeautifulSoup(html, "html.parser").find_all("table"):
        grid = []
        for tr in table.find_all("tr"):
            row = []
            for td in tr.find_all(["td", "th"], recursive=False):
                for br in td.find_all("br"):
                    br.replace_with("\n")
                ps = td.find_all(["p", "li"]) or [td]
                lines = [clean(x) for p in ps for x in p.get_text().split("\n")]
                row += [[x for x in lines if x]] * int(td.get("colspan") or 1)
            grid.append(row)
        if not grid:
            continue
        cols = {}
        for i, cell in enumerate(grid[0]):
            m = re.search(r"יום ([א-ו])'?\s*(\d{1,2})[./](\d{1,2})", " ".join(cell))
            if not m:
                continue
            options = []
            for y in (today.year - 1, today.year, today.year + 1):
                try:
                    options.append(date(y, int(m[3]), int(m[2])))
                except ValueError:
                    pass
            if not options:
                raise ReadError("תאריך לא תקין בגאנט")
            d = min(options, key=lambda x: abs((x - today).days))
            if d.weekday() != WEEKDAY[m[1]]:
                raise ReadError("תאריך בגאנט לא מתאים ליום בשבוע")
            cols[i] = d
        if len(cols) < 3:
            continue
        out = {d: {} for d in cols.values()}
        for row in grid[1:]:
            title = " ".join(row[0]) if row else ""
            for i, d in cols.items():
                out[d].setdefault(title, []).extend(row[i] if i < len(row) else [])
        if not any("מילוי" in t for x in out.values() for t in x):
            raise ReadError("שורת מילויי המקום לא נמצאה")
        return out
    raise ReadError("טבלת הגאנט לא נמצאה")


def parse_line(line):
    m = re.search(r"שע\S*\s*(\d+(?:\s*\+\s*\d+|-\d+)*)", line)
    if not m:
        return None
    spec = re.sub(r"\s", "", m[1])
    hours = []
    for part in spec.split("+"):
        ends = [int(x) for x in part.split("-")]
        hours += range(ends[0], ends[-1] + 1)
    rest = line[: m.start()] + " " + line[m.end():]
    cls, group = "", None
    c = re.search(r"(?<![\w])([זחטי])'?\s?(\d{1,2})(?!\d)", rest)
    if c:
        cls = c[1] + c[2]
    else:
        c = re.search(r"הקבצ\S*\s+([זחטי])(?!\w)", rest)
        group = bool(c)
        c = c or re.search(r"(?:שכבת|כיתות|כיתה)\s+([זחטי])'?(?!\w)", rest) or re.search(r"(?<!\w)([זחטי])'?(?!\w)", rest)
        cls = (c[1] + " הקבצה" if group else c[1]) if c else ""
    if re.search(r"בוטל|מתבטל|ביטול|הביתה", rest):
        kind, sub = "cancel", ""
    elif re.search(r"פצל|מתאחד|איחוד|מאוחד|מצטרפ", rest):
        kind, sub = "split", ""
    else:
        tail = rest[c.end():] if c else rest
        words = [w for w in re.sub(r"[-:.,()]", " ", tail).split() if w not in SUBJECTS]
        sub = " ".join(words)
        kind = "sub" if sub else "open"
    return [{"cls": cls, "hour": h, "kind": kind, "sub": sub} for h in hours if 0 <= h <= 14]


def parse_day(rows, known):
    pick = lambda word: [x for t, ls in rows.items() if word in t for x in ls]
    blocks, unread = [], 0
    for line in pick("מילוי"):
        m = re.match(r"החלפ\S*\s+([^:(]+?)\s*(?:\([^)]*\))?\s*:\s*(.*)$", line)
        if m:
            blocks.append([m[1].strip(" -"), []])
            line = m[2]
            if not line or line.startswith("("):
                continue
        if not blocks:
            continue
        blocks[-1][1].append(line)
    names = set(known) | {b[0] for b in blocks}

    def full(name, text=""):
        m = re.fullmatch(r"(.+) (\S)'?", name)
        if m:
            hits = {n for n in names if n.startswith(m[1] + " " + m[2]) and len(n) > len(name)}
            if len(hits) == 1:
                return hits.pop()
        if name not in known:
            hits = [n for n in known if n.startswith(name + " (") and n[len(name) + 2:-1] in text]
            if len(hits) == 1:
                return hits[0]
            subject = next((s for s in SUBJECTS if s in text.split()), "")
            if subject and " " not in name and any(n.startswith(name + " ") for n in names):
                return f"{name} ({subject})"
        return name

    lessons, order = [], []
    for name, lines in blocks:
        who = full(name, " ".join(lines))
        order.append(who)
        for line in lines:
            got = parse_line(line)
            if got is None:
                unread += bool(re.search(r"\d", line))
                continue
            lessons += [{"absent": who, **x, "sub": full(x["sub"]) if x["sub"] else ""} for x in got]
    for a in lessons:
        if a["kind"] == "sub" and any(b["absent"] == a["sub"] and b["sub"] == a["absent"] and b["cls"] == a["cls"]
                                      for b in lessons):
            a["swap"] = True
    for a in lessons:
        if a.pop("swap", None):
            a["kind"] = "swap"

    duty = " \n ".join(pick("מבחנים") + pick("יציאות"))
    people = {}
    for who in order:
        mine = [x for x in lessons if x["absent"] == who]
        if not re.search(r"[א-ת]", who):
            kind = "program"
        elif mine and all(x["kind"] == "swap" for x in mine):
            kind = "swap"
        elif has_word(duty, who):
            kind = "activity"
        else:
            kind = "absent"
        people[who] = kind
    for line in pick("הודעות"):
        m = re.search(r"^(.*?)\s*לא (?:נמצא|נוכח)", line)
        if not m:
            continue
        part = re.split(r"היום|מחר|:|-", m[1])[-1]
        for n in re.split(r"\s*,\s*|\s+ו(?=[א-ת]{2})", part):
            n = full(n.strip(" -"))
            if n and len(n.split()) <= 3 and n not in people:
                people[n] = "activity" if has_word(duty, n) else "absent"
    return {"people": [{"name": n, "type": t} for n, t in people.items()], "lessons": lessons}, unread


def next_school_day(d):
    d += timedelta(days=1)
    while d.weekday() in (4, 5):
        d += timedelta(days=1)
    return d


def merge(state, table, now):
    today, days = now.date(), {d["date"]: d for d in state["days"]}
    known = {p["name"] for d in days.values() for p in d["people"]} | {l["sub"] for d in days.values() for l in d["lessons"] if l["sub"]}
    changed, notes = 0, []
    for d in sorted(table):
        if d > today and not ((now.hour >= 19 or today.weekday() in (4, 5)) and d == next_school_day(today)):
            continue
        day, unread = parse_day(table[d], known)
        key = d.isoformat()
        if unread:
            notes.append(f"{unread} שורות לא פוענחו ב־{d.day}.{d.month}")
        if not day["lessons"] and not day["people"]:
            closed = re.search(r"חופש|אין לימודים|(?<!\w)חג(?!\w)", " ".join(x for t, ls in table[d].items() if "הודעות" in t for x in ls))
            if d > today or closed or unread:
                continue  # not published yet, or no school; otherwise a day with nobody missing
        old = days.get(key)
        if old and d <= today and len(day["lessons"]) * 2 < len(old["lessons"]):
            notes.append(f"יום {d.day}.{d.month} נשאר כפי שהיה, כי רוב השיעורים נעלמו מהגאנט")
            continue
        new = {"date": key, **day}
        if new != old:
            days[key], changed = new, changed + 1
        known |= {p["name"] for p in day["people"]} | {l["sub"] for l in day["lessons"] if l["sub"]}
    state["days"] = [days[k] for k in sorted(days)]
    return changed, notes


def derive(password, salt, iterations):
    return PBKDF2HMAC(hashes.SHA256(), 32, salt, iterations).derive(password.encode())


def news(before, after, today):
    """What changed for today and later, only in days that had been read before."""
    old, out = {d["date"]: d for d in before}, []
    for d in after:
        o = old.get(d["date"])
        if not o or d["date"] < today.isoformat():
            continue
        gone = lambda x: {p["name"] for p in x["people"] if p["type"] == "absent"}
        kinds = lambda x: {(l["absent"], l["cls"], l["hour"]): l["kind"] for l in x["lessons"]}
        a, b = kinds(o), kinds(d)
        item = {"date": d["date"], "absent": len(gone(d) - gone(o)), "back": len(gone(o) - gone(d)),
                "cancel": sum(k == "cancel" and a.get(x) != "cancel" for x, k in b.items()),
                "open": sum(k == "open" and a.get(x) != "open" for x, k in b.items()),
                "solved": sum(k in ("sub", "split") and a.get(x) in ("cancel", "open") for x, k in b.items())}
        if any(v for k, v in item.items() if k != "date"):
            out.append(item)
    return out


def tidy(password):
    """Drop what a paste adds unseen: spaces and line breaks at the ends, direction marks. login.js does the same."""
    return unicodedata.normalize("NFC", re.sub(r"[\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\r\n]", "", password).strip())


def load(password, typed=None):
    """-> state, salt, whether the stored file was locked with the untidied password"""
    if not OUT.exists():
        return {"days": [], "sync": {}}, os.urandom(16), False
    box = json.loads(OUT.read_text())
    if os.environ.get("RESET_DATA") == "yes":
        return {"days": [], "sync": {}}, os.urandom(16), False
    salt = unb64(box["salt"])
    for pw in dict.fromkeys([password, typed or password]):
        try:
            raw = AESGCM(derive(pw, salt, box["iter"])).decrypt(unb64(box["iv"]), unb64(box["data"]), None)
            return json.loads(raw), salt, pw != password
        except InvalidTag:
            pass
    sys.exit("Cannot open the stored data: SITE_PASSWORD differs from the one it was saved with. Run again with reset = yes.")


def save(state, password, salt):
    iv = os.urandom(12)
    raw = json.dumps(state, ensure_ascii=False, separators=(",", ":")).encode()
    data = AESGCM(derive(password, salt, ITER)).encrypt(iv, raw, None)
    OUT.write_text(json.dumps({"v": 1, "iter": ITER, "salt": b64(salt), "iv": b64(iv), "data": b64(data)}))


def read_timetable(text):
    """Lines of: teacher,subject,day (א-ה),hour,class. A long table may be sent as gz: + base64."""
    text = text.strip()
    if text.startswith("gz:"):
        text = gzip.decompress(unb64(text[3:])).decode()
    rows = []
    for i, r in enumerate(csv.reader(text.splitlines()), 1):
        r = [clean(x) for x in r]
        if not any(r) or r[0] == "מורה":
            continue
        if len(r) != 5 or r[2].strip("'") not in "אבגדהו" or not r[3].isdigit():
            sys.exit(f"TIMETABLE: line {i} is not in the expected form.")
        rows.append({"t": r[0], "s": r[1], "d": "אבגדהו".index(r[2].strip("'")), "h": int(r[3]), "c": r[4].replace("'", "").replace(" ", "")})
    return rows


def slot_start(now):
    """The latest planned reading time that has passed (Sun-Thu 8, 14, 20; Fri 14; Sat 21)."""
    for back in range(8):
        d = now.date() - timedelta(days=back)
        hours = [21] if d.weekday() == 5 else [14] if d.weekday() == 4 else [20, 14, 8]
        for h in hours:
            t = datetime(d.year, d.month, d.day, h, tzinfo=TZ)
            if t <= now:
                return t


def doc_id(link):
    m = re.search(r"/(?:document|file)/(?:u/\d+/)?d/([\w-]{20,})", link or "")
    return m and m[1]


def fetch(doc, today):
    req = urllib.request.Request(f"https://docs.google.com/document/d/{doc}/export?format=html", headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            html = r.read().decode("utf-8", "replace")
    except Exception:
        raise ReadError("המסמך לא נפתח. צריך לאפשר צפייה לכל מי שיש לו קישור") from None
    return read_table(html, today)


def asked(password):
    """The link sent from the site: {"url", "ref"}, locked with the site password."""
    if not ASK.exists():
        return None
    try:
        box = json.loads(ASK.read_text())
        key = derive(password, unb64(box["salt"]), box["iter"])
        return json.loads(AESGCM(key).decrypt(unb64(box["iv"]), unb64(box["data"]), None))
    except Exception:
        print("The link sent from the site cannot be opened; it is ignored.")
        return None


def take_new_link(state, ask, today):
    """Adopt a link sent from the site only if it opens and is not a past week."""
    try:
        doc = doc_id(ask.get("url"))
        if not doc:
            raise ReadError("זה לא קישור למסמך של גוגל")
        table = fetch(doc, today)
        if max(table) < today:
            raise ReadError("הקישור מוביל לשבוע שכבר עבר")
        state["links"] = [doc] + [x for x in state["links"] if x != doc][:1]
        state["link"] = {"ref": ask["ref"], "ok": True, "from": min(table).isoformat(), "to": max(table).isoformat()}
        print("New link: accepted.")
    except ReadError as e:
        state["link"] = {"ref": ask["ref"], "ok": False, "note": str(e)}
        print("New link: refused.")


def main():
    typed, secret = os.environ.get("SITE_PASSWORD", ""), doc_id(os.environ.get("GANTT_URL", ""))
    password = tidy(typed)
    if len(password) < 12:
        sys.exit("SITE_PASSWORD is missing or shorter than 12 characters.")
    now = datetime.now(TZ)
    today = now.date()
    state, salt, relock = load(password, typed)
    timetable = os.environ.get("TIMETABLE", "")
    if timetable.strip():
        state["timetable"] = read_timetable(timetable)
        print("Timetable lines:", len(state["timetable"]))
    if secret and secret != state.get("secret"):
        state["links"] = [secret] + [x for x in state.get("links", []) if x != secret][:1]
        state["secret"] = secret
    ask = asked(password)
    fresh = bool(ask) and ask.get("ref") != state.get("link", {}).get("ref")
    if not state.get("links") and not fresh:
        sys.exit("GANTT_URL is missing or is not a Google document link.")
    ok = state["sync"].get("okAt")
    if os.environ.get("FORCE") != "yes" and not relock and not fresh and ok and datetime.fromisoformat(ok) >= slot_start(now):
        print("Nothing due.")
        return
    if fresh:
        state.setdefault("links", [])
        take_new_link(state, ask, today)
    stamp, failed = now.isoformat(timespec="seconds"), False
    try:
        if not state["links"]:
            raise ReadError("עוד לא נטען קישור לגאנט")
        table = fetch(state["links"][0], today)
        # A new week can be loaded before the current one ends: today then still comes from the previous document.
        if today.weekday() not in (4, 5) and today not in table and len(state["links"]) > 1:
            try:
                table = {**fetch(state["links"][1], today), **table}
            except ReadError:
                pass
        before = json.loads(json.dumps(state["days"]))
        changed, notes = merge(state, table, now)
        state["news"] = {"since": ok, "at": stamp, "items": news(before, state["days"], today)}
        state["sync"] = {"okAt": stamp, "triedAt": stamp, "status": "ok", "note": "; ".join(notes)}
        if today.weekday() not in (4, 5) and max(table) < today:
            raise ReadError("הגאנט שבקישור עדיין מציג שבוע קודם")
        print(f"Read ok. Days changed: {changed}. Notes: {len(notes)}. Days stored: {len(state['days'])}.")
    except Exception as e:
        failed = True
        note = str(e) if isinstance(e, ReadError) else "הגאנט לא נקרא"
        state["sync"] = {**state["sync"], "okAt": ok, "triedAt": stamp, "status": "failed", "note": note}
        print("Read failed:", type(e).__name__)
    save(state, password, salt)
    if failed and os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write("failed=yes\n")


if __name__ == "__main__":
    main()
