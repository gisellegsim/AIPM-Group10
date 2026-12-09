"""Rules applied by the code, not by the model: tier, amount, minimum payout, claim deadline.

The model only reads facts from the passenger's message (delay, price, date).
Everything that is a calculation or a fixed rule is done here.
"""
import calendar
import re
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

MIN_PAYOUT = Decimal("5.00")  # team decision: exactly CHF 5.00 is paid, below is not
DEADLINE_DAYS = {"national": 30, "international": 90}  # days after the journey


def rate_for_delay(minutes):
    """Compensation in percent of the ticket price: 50 from 120 min, 25 from 60 min."""
    if minutes >= 120:
        return 50
    if minutes >= 60:
        return 25
    return 0


def parse_date(value):
    try:
        return date.fromisoformat(value) if value else None
    except ValueError:
        return None


# ---------- "two months ago": the date is worked out by the code, not by the model ----------

NUMBER_WORDS = {
    "a": 1, "an": 1, "one": 1, "un": 1, "une": 1, "ein": 1, "eine": 1, "einer": 1, "einem": 1, "una": 1,
    "two": 2, "deux": 2, "zwei": 2, "due": 2, "three": 3, "trois": 3, "drei": 3, "tre": 3,
    "four": 4, "quatre": 4, "vier": 4, "quattro": 4, "five": 5, "cinq": 5, "fünf": 5, "cinque": 5,
    "six": 6, "sechs": 6, "sei": 6, "seven": 7, "sept": 7, "sieben": 7, "sette": 7,
    "eight": 8, "huit": 8, "acht": 8, "otto": 8, "nine": 9, "neuf": 9, "neun": 9, "nove": 9,
    "ten": 10, "dix": 10, "zehn": 10, "dieci": 10, "eleven": 11, "onze": 11, "twelve": 12, "douze": 12,
}
_NUMBER = r"(\d+|" + "|".join(sorted(NUMBER_WORDS, key=len, reverse=True)) + r")"
_UNIT = (r"(days?|jours?|tage?n?|giorn[oi]|weeks?|semaines?|wochen?|settiman[ae]|"
         r"months?|mois|monate?n?|mes[ei]|years?|ans?|années?|annees?|jahre?n?|anni|anno)")
_AGO = [
    re.compile(rf"\b(?:il y a|vor)\s+{_NUMBER}\s+{_UNIT}\b", re.I),
    re.compile(rf"\b{_NUMBER}\s+{_UNIT}\s+(?:ago|fa)\b", re.I),
]
_YESTERDAY = re.compile(r"\b(yesterday|hier|gestern|ieri)\b", re.I)


def _months_back(today, months):
    year, month = today.year, today.month - months
    while month <= 0:
        month += 12
        year -= 1
    return date(year, month, min(today.day, calendar.monthrange(year, month)[1]))


def relative_date(text, today):
    """The date meant by "two months ago", "il y a 6 semaines", "yesterday"... or None."""
    for pattern in _AGO:
        match = pattern.search(text)
        if not match:
            continue
        number = match.group(1).lower()
        n = int(number) if number.isdigit() else NUMBER_WORDS[number]
        unit = match.group(2).lower()
        if unit.startswith(("day", "jour", "tag", "giorn")):
            return today - timedelta(days=n)
        if unit.startswith(("week", "semaine", "woche", "settiman")):
            return today - timedelta(days=7 * n)
        if unit.startswith(("month", "mois", "monat", "mes")):
            return _months_back(today, n)
        return _months_back(today, 12 * n)
    if _YESTERDAY.search(text):
        return today - timedelta(days=1)
    return None


NOT_ELIGIBLE_REASONS = (
    "below_minimum", "deadline", "transport_mode", "journey_not_made",
    "ticket_after_delay", "delay_too_short", "other",
)


def payable_amount(data):
    """The amount to pay for a single ticket, or None when it cannot be computed.
    Rounded to 2 decimals (half up). It can be under the minimum payout."""
    delay, price = data.get("delay_minutes"), data.get("ticket_price_chf")
    if delay is None or price is None or delay < 60 or data.get("ticket_kind") == "travelcard":
        return None
    return (Decimal(str(price)) * rate_for_delay(delay) / 100).quantize(Decimal("0.01"), ROUND_HALF_UP)


def assess(data, today, international=False):
    """Turn the model's facts (the ---DATA--- block) into the figures shown to the passenger.

    Returns {"status", "reason", "percent", "amount", "deadline", "travel_date"} where
      status: eligible | not_eligible | unclear | need_info
      reason: why, when it is not the model's own conclusion (see the checks below)
      amount: CHF as a float, or None
    """
    travel_date = parse_date(data.get("travel_date")) or today  # "today" when the date is missing
    days = DEADLINE_DAYS["international" if international else "national"]
    deadline = travel_date + timedelta(days=days)
    result = {
        "status": "unclear",
        "reason": None,
        "percent": None,
        "amount": None,
        "deadline": None,
        "travel_date": travel_date.isoformat(),
    }

    outcome = data.get("outcome")
    reason = data.get("not_eligible_reason")
    if outcome == "not_eligible" and reason == "below_minimum":
        amount = payable_amount(data)
        if amount is not None and amount >= MIN_PAYOUT:
            outcome = "eligible"  # the model refused for the minimum but the amount reaches it
    if outcome == "not_eligible":
        result["status"] = "not_eligible"
        result["reason"] = reason if reason in NOT_ELIGIBLE_REASONS else None
        return result
    if outcome != "eligible":
        return result  # unclear: the documents do not settle it

    delay, price = data.get("delay_minutes"), data.get("ticket_price_chf")
    if delay is None:
        return {**result, "status": "need_info", "reason": "missing_delay"}
    if delay < 60:
        return {**result, "status": "not_eligible", "reason": "delay_too_short"}
    if deadline < today:
        return {**result, "status": "not_eligible", "reason": "deadline_passed", "deadline": deadline.isoformat()}

    result.update(status="eligible", deadline=deadline.isoformat())
    if data.get("ticket_kind") == "travelcard":
        result["reason"] = "travelcard"  # daily value of the pass: not computable here
        return result
    if price is None:
        return {**result, "status": "need_info", "reason": "missing_price"}

    percent = rate_for_delay(delay)
    amount = (Decimal(str(price)) * percent / 100).quantize(Decimal("0.01"), ROUND_HALF_UP)
    if amount < MIN_PAYOUT:
        return {**result, "status": "not_eligible", "reason": "below_minimum", "percent": percent}
    result.update(percent=percent, amount=float(amount))
    return result
