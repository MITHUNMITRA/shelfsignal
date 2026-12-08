"""Count windows: every store counts three times a day, in its own local time.

    Morning    7-9 AM
    Afternoon  4-6 PM
    Night      8-10 PM

A count belongs to the window it was SUBMITTED in. A count submitted outside
every window is still saved, but it doesn't cover a shift. A window that has
closed with no count in it is a MISSED count.
"""

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from app.models import CountDay, CountForm, CountSchedule, ShiftSlot, ShiftWindow

# key, label, opens, closes (store local time)
SHIFTS = [
    ("morning", "Morning", time(7), time(9)),
    ("afternoon", "Afternoon", time(16), time(18)),
    ("night", "Night", time(20), time(22)),
]
WINDOWS = [ShiftWindow(key="morning", label="Morning", window="7–9 AM"),
           ShiftWindow(key="afternoon", label="Afternoon", window="4–6 PM"),
           ShiftWindow(key="night", label="Night", window="8–10 PM")]


def as_utc(moment: datetime) -> datetime:
    """Databases like SQLite hand back times without a zone; we always save UTC."""
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def local(moment: datetime, tz: str) -> datetime:
    return as_utc(moment).astimezone(ZoneInfo(tz))


def shift_at(moment: datetime, tz: str) -> str | None:
    """Which window a moment falls in, in the store's local time. None = outside every window."""
    clock = local(moment, tz).time()
    for key, _label, opens, closes in SHIFTS:
        if opens <= clock < closes:
            return key
    return None


def window_bounds(day: date, key: str, tz: str) -> tuple[datetime, datetime]:
    _k, _l, opens, closes = next(s for s in SHIFTS if s[0] == key)
    zone = ZoneInfo(tz)
    return datetime.combine(day, opens, tzinfo=zone), datetime.combine(day, closes, tzinfo=zone)


def schedule(forms: list[CountForm], tz: str, days: int, now: datetime | None = None) -> CountSchedule:
    """Day by day, which windows were counted, missed, open now, or still to come."""
    now_local = local(now or datetime.now(timezone.utc), tz)
    by_day: dict[date, list[CountForm]] = {}
    for f in forms:
        by_day.setdefault(local(f.created_at, tz).date(), []).append(f)

    result = []
    for back in range(days):
        day = now_local.date() - timedelta(days=back)
        todays = sorted(by_day.get(day, []), key=lambda f: as_utc(f.created_at))
        slots = []
        for key, _label, _opens, _closes in SHIFTS:
            done = [f for f in todays if f.shift == key]
            opens, closes = window_bounds(day, key, tz)
            if done:
                status = "done"
            elif now_local >= closes:
                status = "missed"
            elif now_local >= opens:
                status = "open"
            else:
                status = "upcoming"
            slots.append(ShiftSlot(
                shift=key, status=status, form_ids=[f.id for f in done],
                counted_by=[f.counted_by for f in done], submitted_at=[as_utc(f.created_at) for f in done],
            ))
        result.append(CountDay(day=day, slots=slots, outside_ids=[f.id for f in todays if f.shift is None]))

    return CountSchedule(
        time_zone=tz, now_local=now_local, current_shift=shift_at(now_local, tz),
        windows=WINDOWS, days=result,
    )
