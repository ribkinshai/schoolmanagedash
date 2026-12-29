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
SUBJECTS = {"מנהיגות", "תיאטרון", "תאטרון", "של\"ח", "שלח", "כישורי", "חיים", "גרמנית", "צרפתית", "רוסית", "אנגלית", "מתמטיקה", "חינוך", "פיננסי", "לשון", "היסטוריה", "אזרחות", "ספרות", "מדעים",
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
        grid, held = [], {}
        for tr in table.find_all("tr"):
            row = []

            def fill():
                while held.get(len(row), 0):
                    held[len(row)] -= 1
                    row.append([])

            fill()
            for td in tr.find_all(["td", "th"], recursive=False):
                for br in td.find_all("br"):
                    br.replace_with("\n")
                ps = td.find_all(["p", "li"]) or [td]
                lines = [clean(x) for p in ps for x in p.get_text().split("\n")]
                for _ in range(int(td.get("colspan") or 1)):
                    held[len(row)] = int(td.get("rowspan") or 1) - 1
                    row.append([x for x in lines if x])
                fill()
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


READER = 4  # raise it when lines are read differently: the stored weeks are then read again
BELLS = [(1, 500, 545), (2, 545, 590), (3, 610, 655), (4, 655, 700), (5, 715, 760), (6, 760, 805), (7, 810, 850), (8, 850, 890), (9, 895, 935)]
GRADE = "[זחטי]"
FILLER = {"כיתה", "כיתות", "שכבת", "שכבה", "קבוצת", "קבוצות", "קבוצה", "הקבצת", "הקבצה", "הקבצות", "שתי", "דיבייט", "מגמת", "מגמה", "של", "עם"}


def person(text):
    words = [w for w in re.sub(r"[-:.,;]", " ", text).split() if w not in SUBJECTS and w not in FILLER and not re.search(r"\d", w)]
    return " ".join(words)


def parse_line(line):
    line = re.sub(r"\([^)]*\)?", " ", line)
    line = re.sub(r"(?<!\w)ב(?:כיתה|חדר)(?!\w).*$", " ", line)  # where the class sits, not which class
    clock = re.search(r"(\d{1,2}):(\d{2})(?:\s*-\s*(\d{1,2}):(\d{2}))?", line)
    if clock:
        a = int(clock[1]) * 60 + int(clock[2])
        b = int(clock[3]) * 60 + int(clock[4]) if clock[3] else a + 10
        hours = [min(BELLS, key=lambda x: abs((x[1] + x[2]) / 2 - (a + b) / 2))[0]]
        rest = re.sub(r"שע\S*\s*$", "", line[: clock.start()]) + " " + line[clock.end():]
    else:
        m = re.search(r"שע\S*\s*(\d+(?:\s*\+\s*\d+|\s?-\s?\d+(?!\d*'))*)", line)
        if not m:
            return None
        hours = []
        for part in re.sub(r"\s", "", m[1]).split("+"):
            ends = [int(x) for x in part.split("-")]
            hours += range(min(ends), max(ends) + 1)
        rest = line[: m.start()] + " " + line[m.end():]
    c = re.search(rf"(?<!\w)({GRADE})'?\s?(\d{{1,2}})((?:\s*\+\s*{GRADE}?'?\s?\d{{1,2}})*)(?!\d)", rest)
    if c:
        cls = c[1] + c[2]
        for g, n in re.findall(rf"\+\s*({GRADE}?)'?\s?(\d{{1,2}})", c[3]):
            cls += "+" + (g if g != c[1] else "") + n
    else:
        c = re.search(rf"הקבצ\S*\s+({GRADE})'?(?!\w)", rest)
        group = bool(c)
        c = c or re.search(rf"(?:שכבת|כיתות|כיתה)\s+({GRADE})'?(?!\w)", rest) or re.search(rf"(?<!\w)({GRADE})'?(?!\w)", rest)
        cls = (c[1] + " הקבצה" if group else c[1]) if c else ""
    # A lesson of a whole grade: the schedule names only the subject or track, not the classes.
    subject = ""
    if not re.search(r"\d", cls):
        track = re.search(r"(?:מגמת|מגמה)\s+([^\s-]+)", rest)
        words = [w for w in re.sub(r"[-:.,;]", " ", rest).split() if w in SUBJECTS and w != "בחירה"]
        subject = f"מגמת {track[1]}" if track else " ".join(dict.fromkeys(words)) or ("דיבייט" if "דיבייט" in rest else "")
    also = []
    if re.search(r"בוטל|מתבטל|ביטול|הביתה|משתחרר|משוחרר", rest):
        kind, sub = "cancel", ""
    elif re.search(r"פצל|מתאחד|איחוד|מאוחד|מצטרפ|מתפזר", rest):
        kind, sub = "split", ""
    elif re.search(r"משימה|מטלה|מקוון|מתוקשב|א-?סינכרוני|עבודה עצמית", rest):
        kind, sub = "cancel", ""
    else:
        tail = rest[c.end():] if c else rest
        parts = [x for x in tail.split("-") if person(x)]
        names = [person(x) for x in re.split(r"\+|/|,", parts[-1] if parts else "")]
        names = [x for x in names if x]
        if not names and c:  # the name comes before the class
            names = [x for x in [person(rest[: c.start()])] if x]
        sub, also = (names[0], names[1:]) if names else ("", [])
        kind = "sub" if sub else "open"
    return [{"cls": cls, "hour": h, "kind": kind, "sub": sub, **({"also": also} if also else {}), **({"subj": subject} if subject else {})} for h in hours if 0 <= h <= 14]


def parse_day(rows, known, lost=None):
    pick = lambda word: [x for t, ls in rows.items() if word in t for x in ls]
    blocks, unread = [], 0
    for line in pick("מילוי"):
        if re.match(r"(?:החלפות|שיבוצים).*(?:שיבוצ|שעות|פעילות)", line):
            break  # a general plan for an activity, not replacements
        m = re.match(r"החלפ\S*\s+([^:(]+?)\s*(?:\([^)]*\))?\s*:\s*(.*)$", line) or re.match(r"החלפ\S*\s+([^:(\d]+?)()$", line)
        if m:
            blocks.append([re.split(r"\s+(?:מיפוי|כיתה|שכבת|שעה|שעות|מבחן)(?!\w)", m[1])[0].strip(" -."), []])
            line = m[2]
            if not line or line.startswith("("):
                continue
        if not blocks:
            continue
        blocks[-1][1].append(line)
    names = set(known) | {b[0] for b in blocks}
    heard = lambda n: n in names or any(x.startswith(n + " ") for x in names)

    def full(name, text=""):
        name = name.strip(" .")
        if name.startswith("ל") and len(name) > 3 and name not in known and heard(name[1:]):
            name = name[1:]
        m = re.fullmatch(r"(.+) (\S)'?", name)
        if m:
            hits = {n for n in names if n.startswith(m[1] + " " + m[2]) and len(n) > len(name)}
            if len(hits) == 1:
                return hits.pop()
        if name not in known:
            hits = [n for n in known if n.startswith(name + " (") and n[len(name) + 2:-1] in text]
            if len(hits) == 1:
                return hits[0]
            subject = next((s for s in SUBJECTS if s in re.sub(r"[-]", " ", text).split()), "")
            if subject and " " not in name and len({n for n in names if n.startswith(name + " ")}) > 1:
                return f"{name} ({subject})"
        return name

    lessons, order = [], []
    for name, lines in blocks:
        who = full(name, " ".join(lines))
        if who not in order:
            order.append(who)
        for line in lines:
            got = parse_line(line)
            if got is None:
                if re.search(r"\d", re.sub(r"\([^)]*\)?", "", line)):
                    unread += 1
                    if lost is not None:
                        lost.append(line)
                continue
            for x in got:
                x = {"absent": who, **x, "sub": full(x["sub"]) if x["sub"] else ""}
                if x.get("also"):
                    x["also"] = [full(n) for n in x["also"]]
                lessons.append(x)
    for a in lessons:
        if a["kind"] == "sub" and any(b["absent"] == a["sub"] and b["sub"] == a["absent"] and b["cls"] == a["cls"]
                                      for b in lessons):
            a["swap"] = True
        if a["kind"] == "sub" and a["sub"] == a["absent"]:
            a["swap"] = True  # the teacher only moved the lesson
    for a in lessons:
        if a.pop("swap", None):
            a["kind"] = "swap"

    duty = " \n ".join(pick("מבחנים") + pick("יציאות"))
    people = {}
    for who in order:
        mine = [x for x in lessons if x["absent"] == who]
        if not re.search(r"[א-ת]", who) or who in SUBJECTS:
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


def every_name(days):
    return {p["name"] for d in days for p in d["people"]} | {n for d in days for l in d["lessons"] for n in [l["sub"], *l.get("also", [])] if n}


def tidy_names(days):
    """One spelling for each person: A first name and a full name are the same unless two people share the first name."""
    names, first, fix = every_name(days), {}, {}
    for n in names:
        a, _, b = n.partition(" ")
        if b and not b.startswith("("):
            first.setdefault(a, set()).add(b)
    for a, last in first.items():
        one = max(last, key=len)
        if all(one.startswith(x) for x in last):
            keep = a if a in names else f"{a} {one}"
            fix.update({f"{a} {x}": keep for x in last})
        else:
            for x in last:
                longer = [y for y in last if y != x and y.startswith(x)]
                if len(x) <= 2 and len(longer) == 1:
                    fix[f"{a} {x}"] = f"{a} {longer[0]}"
    helped = {n for d in days for l in d["lessons"] for n in [l["sub"], *l.get("also", [])]}
    for n in names:  # written with "to" before the name
        if n.startswith("ל") and len(n) > 3 and n not in helped and n[1:] in names:
            fix[n] = fix.get(n[1:], n[1:])
    ok = lambda n: fix.get(n, n)
    for d in days:
        seen = {}
        for p in d["people"]:
            n = ok(p["name"])
            if n not in seen or p["type"] == "absent":
                seen[n] = p["type"]
        d["people"] = [{"name": n, "type": t} for n, t in seen.items()]
        for l in d["lessons"]:
            l["absent"], l["sub"] = ok(l["absent"]), ok(l["sub"])
            if l.get("also"):
                l["also"] = [ok(n) for n in l["also"]]


def next_school_day(d):
    d += timedelta(days=1)
    while d.weekday() in (4, 5):
        d += timedelta(days=1)
    return d


LEFT = "מורה שעזבה"


def by_timetable(state, days):
    """The same names as in the timetable. A first name that fits several teachers is settled by the lessons that were missed."""
    alias, plan = state.get("alias", {}), state.get("timetable", [])
    teachers = {x["t"] for x in plan}
    ok = lambda n: alias.get(n, n) or LEFT  # an empty name marks a teacher who left the school
    for d in days:
        wd = (date.fromisoformat(d["date"]).weekday() + 1) % 7
        fix = {}
        for p in d["people"]:
            n = p["name"]
            first = re.sub(r"\s*\(.*$", "", n)
            same = [t for t in teachers if t.startswith(first + " ")]
            if n in alias or n in teachers or len(same) < 2:
                continue
            mine = {(l["hour"], l["cls"][:1]) for l in d["lessons"] if l["absent"] == n}
            score = sorted(((len({(x["h"], x["c"][0]) for x in plan if x["t"] == t and x["d"] == wd} & mine), t) for t in same), reverse=True)
            if score[0][0] > score[1][0]:
                fix[n] = score[0][1]
        seen = {}
        for p in d["people"]:
            n = fix.get(p["name"], ok(p["name"]))
            if n not in seen or p["type"] == "absent":
                seen[n] = p["type"]
        seen.pop(LEFT, None)
        d["people"] = [{"name": n, "type": t} for n, t in seen.items()]
        for l in d["lessons"]:
            l["absent"], l["sub"] = fix.get(l["absent"], ok(l["absent"])), ok(l["sub"]) if l["sub"] else ""
            if l.get("also"):
                l["also"] = [ok(n) for n in l["also"]]


def not_in_class(rows):
    """Lessons that did not take place anyway: a class on a trip, or a whole grade in an exam."""
    pick = lambda word: [x for t, ls in rows.items() if word in t for x in ls]
    out = []
    for line in pick("יציאות"):
        if not re.search(r"יום שדה|טיול", line):
            continue
        found = re.findall(rf"(?<!\w)({GRADE})'?\s?(\d)(?!\d)", line)
        whole = re.search(rf"(?:שכבת\s+|\s)({GRADE})'?\s*$", line)
        out += [{"c": a + b} for a, b in found] or ([{"c": whole[1]}] if whole else [])
    tests = pick("מבחנים")
    for i, line in enumerate(tests):
        g = re.search(rf"שכבת\s+({GRADE})'?(?!\w)", line)
        if "מבחן" not in line or not g:
            continue
        for x in [line] + tests[i + 1:i + 4]:
            if x is not line and "מבחן" in x:
                break
            m = re.search(r"שעות\s*(\d)\s*[+-]\s*(\d)", x)
            if m:
                a, b = sorted((int(m[1]), int(m[2])))
                out.append({"c": g[1], "h": list(range(a, b + 1))})
                break
    return out


def merge(state, table, now, lost=None):
    today, days = now.date(), {d["date"]: d for d in state["days"]}
    known = every_name(days.values()) | {x["t"] for x in state.get("timetable", [])}
    changed, notes = 0, []
    for d in sorted(table):
        if d > today and not ((now.hour >= 19 or today.weekday() in (4, 5)) and d == next_school_day(today)):
            continue
        day, unread = parse_day(table[d], known, lost)
        key = d.isoformat()
        if unread:
            notes.append(f"{unread} שורות לא פוענחו ב־{d.day}.{d.month}")
        if not day["lessons"] and not day["people"]:
            closed = re.search(r"חופש|שבתון|אין לימודים|(?<!\w)חג(?!\w)", " ".join(x for t, ls in table[d].items() if "הודעות" in t for x in ls))
            if d > today or closed or unread or d.weekday() in (4, 5):
                continue  # not published yet, or no school; otherwise a day with nobody missing
        old = days.get(key)
        if old and d <= today and len(day["lessons"]) * 2 < len(old["lessons"]):
            notes.append(f"יום {d.day}.{d.month} נשאר כפי שהיה, כי רוב השיעורים נעלמו מהגאנט")
            continue
        away = not_in_class(table[d])
        new = {"date": key, **day, **({"away": away} if away else {})}
        if new != old:
            days[key], changed = new, changed + 1
        known |= every_name([new])
    state["days"] = [days[k] for k in sorted(days)]
    tidy_names(state["days"])
    by_timetable(state, state["days"])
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
    rows, alias = [], {}
    for i, r in enumerate(csv.reader(text.splitlines()), 1):
        r = [clean(x) for x in r]
        if not any(r) or r[0] == "מורה":
            continue
        if r[0] == "=" and len(r) == 3:  # two spellings of one person: =,as written,name to show
            alias[r[1]] = r[2]
            continue
        if len(r) != 5 or r[2].strip("'") not in "אבגדהו" or not r[3].isdigit():
            sys.exit(f"TIMETABLE: line {i} is not in the expected form.")
        rows.append({"t": r[0], "s": r[1], "d": "אבגדהו".index(r[2].strip("'")), "h": int(r[3]), "c": r[4].replace("'", "").replace(" ", "")})
    return rows, alias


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


def take_new_links(state, ask, now):
    """Links sent from the site. A past week is added to the history; the current or a coming week is read from now on."""
    today, items, lost, tables = now.date(), [], [], []
    # The update button sends no link: the current document is simply read again.
    for url in dict.fromkeys(ask.get("urls") or ([] if ask.get("refresh") else [ask.get("url")])):
        doc = doc_id(url)
        try:
            if not doc:
                raise ReadError("זה לא קישור למסמך של גוגל")
            table = fetch(doc, today)
            tables.append((min(table), doc, table))
        except ReadError as e:
            items.append({"ok": False, "note": str(e), "end": (doc or "")[-6:]})
    tables.sort(key=lambda x: x[0])
    for start, doc, table in tables:
        end = max(table)
        state.setdefault("docs", {})[start.isoformat()] = doc
        if end < today:
            _, notes = merge(state, table, now, lost)
            items.append({"ok": True, "past": True, "from": start.isoformat(), "to": end.isoformat()})
        else:
            state["links"] = [doc] + [x for x in state["links"] if x != doc][:1]
            state["week"] = end.isoformat()
            items.append({"ok": True, "from": start.isoformat(), "to": end.isoformat()})
    state["link"] = {"ref": ask["ref"], "items": items, "lost": lost[:60]}
    print(f"Links: {sum(x['ok'] for x in items)} read, {sum(not x['ok'] for x in items)} refused. Lines not understood: {len(lost)}.")


def read_again(state, ask, now):
    """After a change in how lines are read: every week already loaded is read once more from its own document."""
    ids = [*state.get("docs", {}).values(), *map(doc_id, (ask or {}).get("urls", [])), *state.get("links", [])[1:]]
    good, bad = [], 0
    for doc in dict.fromkeys(x for x in ids if x):
        try:
            table = fetch(doc, now.date())
            good.append((min(table), doc, table))
        except ReadError:
            bad += 1
    for start, doc, table in sorted(good, key=lambda x: x[0]):
        merge(state, table, now)
        state.setdefault("docs", {})[start.isoformat()] = doc
    state["tries"] = state.get("tries", 0) + 1
    if not bad or state["tries"] >= 3:
        state["reader"] = READER
        state.pop("tries")
    print(f"Weeks read again: {len(good)}. Not opened: {bad}.")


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
        state["timetable"], state["alias"] = read_timetable(timetable)
        print("Timetable lines:", len(state["timetable"]))
    if secret and secret != state.get("secret"):
        state["links"] = [secret] + [x for x in state.get("links", []) if x != secret][:1]
        state["secret"] = secret
    ask = asked(password)
    fresh = bool(ask) and ask.get("ref") != state.get("link", {}).get("ref")
    if not state.get("links") and not fresh:
        sys.exit("GANTT_URL is missing or is not a Google document link.")
    ok = state["sync"].get("okAt")
    if os.environ.get("FORCE") != "yes" and not relock and not fresh and state.get("reader") == READER and ok and datetime.fromisoformat(ok) >= slot_start(now):
        print("Nothing due.")
        return
    if fresh:
        state.setdefault("links", [])
        take_new_links(state, ask, now)
    if state.get("reader") != READER:
        read_again(state, ask, now)
    by_timetable(state, state["days"])
    before = json.loads(json.dumps(state["days"]))
    stamp, failed = now.isoformat(timespec="seconds"), False
    try:
        if not state["links"]:
            raise ReadError("עוד לא נטען קישור לגאנט")
        table = fetch(state["links"][0], today)
        state["week"] = max(table).isoformat()
        # A new week can be loaded before the current one ends: today then still comes from the previous document.
        if today.weekday() not in (4, 5) and today not in table and len(state["links"]) > 1:
            try:
                table = {**fetch(state["links"][1], today), **table}
            except ReadError:
                pass
        state.setdefault("docs", {})[min(table).isoformat()] = state["links"][0]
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
