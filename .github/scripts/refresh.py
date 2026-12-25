"""Builds schedule.json (busy slot numbers only) from the private calendar feed.
Never print event data or the feed address: these logs are public."""
import json, os, sys, urllib.request
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

Z = timezone(timedelta(hours=3))
SLOTS = [540, 630, 720, 810, 900, 990, 1080, 1170, 1260, 1350, 1440, 1530, 1620, 1710]

def when(params, value, default):
    if "T" not in value:
        return None  # all-day
    if value.endswith("Z"):
        return datetime.strptime(value, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc).astimezone(Z)
    tz = default
    for p in params:
        if p.upper().startswith("TZID="):
            tz = p[5:].strip('"')
    return datetime.strptime(value, "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(tz)).astimezone(Z)

def events(text, end):
    lines = text.replace("\r\n", "\n").replace("\n ", "").replace("\n\t", "").split("\n")
    default, cur, depth, raw = "Asia/Damascus", None, 0, []
    for line in lines:
        if line == "BEGIN:VEVENT":
            cur, depth = {"EXDATE": []}, 0
        elif line == "END:VEVENT":
            raw.append(cur); cur = None
        elif cur is not None and line.startswith("BEGIN:"):
            depth += 1
        elif cur is not None and line.startswith("END:"):
            depth -= 1
        elif ":" in line:
            head, value = line.split(":", 1)
            name, *params = head.split(";")
            if cur is None:
                if name == "X-WR-TIMEZONE":
                    default = value
            elif depth == 0:
                if name == "EXDATE":
                    cur["EXDATE"] += [when(params, v, default) for v in value.split(",")]
                else:
                    cur[name] = (params, value)
    moved = {(e["UID"][1], when(*e["RECURRENCE-ID"], default)) for e in raw if "RECURRENCE-ID" in e}
    out = []
    for e in raw:
        if e.get("STATUS", ([], ""))[1] == "CANCELLED" or "DTSTART" not in e or "DTEND" not in e:
            continue
        a, b = when(*e["DTSTART"], default), when(*e["DTEND"], default)
        if a is None or b is None:
            continue
        if "RRULE" not in e:
            out.append((a, b)); continue
        rule = dict(x.split("=", 1) for x in e["RRULE"][1].split(";"))
        step = {"DAILY": 1, "WEEKLY": 7}.get(rule["FREQ"])
        if not step or "," in rule.get("BYDAY", ""):
            raise ValueError("unsupported repeat rule")
        step = timedelta(days=step * int(rule.get("INTERVAL", 1)))
        stop, left = end, int(rule.get("COUNT", 100000))
        if "UNTIL" in rule:
            u = rule["UNTIL"]
            stop = min(end, when([], u, default) or datetime.strptime(u, "%Y%m%d").replace(tzinfo=Z) + timedelta(days=1))
        while a <= stop and left > 0:
            if a not in e["EXDATE"] and (e["UID"][1], a) not in moved:
                out.append((a, b))
            a, b, left = a + step, b + step, left - 1
    return out

def build(text, now, until):
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    d = today - timedelta(days=1) if now.hour < 5 else today
    ev = events(text, today + timedelta(days=16))
    if not any(b > d for a, b in ev):
        sys.exit("No upcoming bookings found; schedule left as it is.")
    days = {}
    while d.strftime("%Y-%m-%d") <= until and len(days) < 7:
        days[d.strftime("%Y-%m-%d")] = [
            i for i, m in enumerate(SLOTS)
            if any(a < d + timedelta(minutes=m + 90) and b > d + timedelta(minutes=m) for a, b in ev)]
        d += timedelta(days=1)
    return days

def main():
    url = os.environ.get("CALENDAR_ICS", "").strip()
    if not url:
        print("CALENDAR_ICS is not set yet; nothing to do."); return
    if not url.startswith("https://calendar.google.com/calendar/ical/"):
        sys.exit("CALENDAR_ICS is not a Google Calendar iCal address.")
    try:
        text = urllib.request.urlopen(url, timeout=40).read().decode("utf-8")
    except Exception as x:
        sys.exit("Could not read the calendar: " + type(x).__name__ + " " + str(getattr(x, "code", "")))
    now = datetime.now(Z)
    try:
        days = build(text, now, json.load(open("until.json"))["until"])
    except SystemExit:
        raise
    except Exception as x:
        sys.exit("Could not process the calendar: " + type(x).__name__)
    if not days:
        print("No days to show: until.json has passed."); return
    old = json.load(open("schedule.json"))
    age = now - datetime.fromisoformat(old["updated"])
    if old["days"] == days and age < timedelta(minutes=55):
        print("No change."); return
    json.dump({"updated": now.strftime("%Y-%m-%dT%H:%M+03:00"), "days": days}, open("schedule.json", "w"))
    print("Schedule refreshed.")

if __name__ == "__main__":
    main()
