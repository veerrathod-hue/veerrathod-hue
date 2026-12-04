from __future__ import annotations

from datetime import date, timedelta
from html.parser import HTMLParser
from pathlib import Path
import re
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
USERNAME = "veerrathod-hue"


class CalendarParser(HTMLParser):
    """Read the public contribution-day attributes from GitHub's profile HTML."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.days: dict[date, int] = {}

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {key: value or "" for key, value in attrs}
        classes = values.get("class", "")
        raw_date = values.get("data-date", "")
        if not raw_date or ("ContributionCalendar-day" not in classes and "data-level" not in values):
            return
        try:
            day = date.fromisoformat(raw_date)
            level = max(0, min(4, int(values.get("data-level", "0"))))
        except (ValueError, TypeError):
            return
        self.days[day] = level


def fetch_calendar() -> dict[date, int]:
    url = f"https://github.com/users/{USERNAME}/contributions"
    request = urllib.request.Request(url, headers={"User-Agent": "profile-readme-art/1.0"})
    with urllib.request.urlopen(request, timeout=30) as response:
        page = response.read().decode("utf-8", errors="replace")
    parser = CalendarParser()
    parser.feed(page)
    if len(parser.days) < 300:
        raise RuntimeError(f"Expected a full public contribution calendar; found {len(parser.days)} days.")
    return parser.days


def render_calendar(days: dict[date, int]) -> str:
    first, last = min(days), max(days)
    first_sunday = first - timedelta(days=(first.weekday() + 1) % 7)
    last_saturday = last + timedelta(days=6 - ((last.weekday() + 1) % 7))
    weeks = (last_saturday - first_sunday).days // 7 + 1
    x0, grid_y, step, size = 100, 145, 18, 13
    palette = ["#e5e5e2", "#cbd5ff", "#9eb3ff", "#6f8aff", "#3159ff"]
    cells: list[str] = []

    cursor = first_sunday
    while cursor <= last_saturday:
        offset = (cursor - first_sunday).days
        column, row = offset // 7, offset % 7
        level = days.get(cursor, 0)
        x, y = x0 + column * step, grid_y + row * 22
        delay = min(column * 0.012, 0.65)
        cells.append(
            f'<rect class="day" x="{x}" y="{y}" width="{size}" height="{size}" rx="3" '
            f'fill="{palette[level]}" style="animation-delay:{delay:.3f}s"><title>GitHub activity on {cursor.isoformat()}</title></rect>'
        )
        cursor += timedelta(days=1)

    month_labels: list[str] = []
    month_cursor = first.replace(day=1)
    while month_cursor <= last:
        offset = (month_cursor - first_sunday).days
        column = max(0, offset // 7)
        month_labels.append(
            f'<text x="{x0 + column * step}" y="321" fill="#777982" font-family="Consolas,monospace" '
            f'font-size="13">{month_cursor.strftime("%b")}</text>'
        )
        if month_cursor.month == 12:
            month_cursor = date(month_cursor.year + 1, 1, 1)
        else:
            month_cursor = date(month_cursor.year, month_cursor.month + 1, 1)

    legend = "".join(
        f'<rect x="{914 + i * 20}" y="343" width="14" height="14" rx="3" fill="{color}"/>'
        for i, color in enumerate(palette)
    )
    weekday_labels = "".join(
        f'<text x="65" y="{grid_y + row * 22 + 11}" text-anchor="end" fill="#777982" '
        f'font-family="Consolas,monospace" font-size="12">{label}</text>'
        for row, label in ((1, "Mon"), (3, "Wed"), (5, "Fri"))
    )
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="380" viewBox="0 0 1200 380" role="img" aria-labelledby="title desc">
<title id="title">Veer's GitHub contributions</title><desc id="desc">Contribution calendar rendered from the public GitHub profile for {USERNAME}.</desc>
<style>@keyframes pop{{0%{{opacity:0;transform:scale(.35)}}65%{{opacity:1;transform:scale(1.12)}}100%{{opacity:1;transform:scale(1)}}}}.day{{opacity:0;transform-box:fill-box;transform-origin:center;animation:pop .34s cubic-bezier(.2,.8,.2,1) both}}@media(prefers-reduced-motion:reduce){{.day{{opacity:1;animation:none;transform:none}}}}</style>
<rect width="1200" height="380" fill="#20262c"/><rect x="40" y="8" width="1120" height="364" rx="20" fill="#f3f3f1"/>
<text x="92" y="76" fill="#151515" font-family="Georgia,serif" font-size="48">Every day,</text><text x="332" y="76" fill="#3159ff" font-family="Georgia,serif" font-size="48" font-style="italic">in blue</text>
<text x="1098" y="66" text-anchor="end" fill="#777982" font-family="Consolas,monospace" font-size="14" letter-spacing="2">REFRESHED DAILY</text>
{weekday_labels}{''.join(month_labels)}{''.join(cells)}{legend}
<text x="894" y="355" text-anchor="end" fill="#777982" font-family="Consolas,monospace" font-size="13">less</text><text x="1030" y="355" fill="#777982" font-family="Consolas,monospace" font-size="13">more</text>
</svg>'''


def update_readme() -> None:
    readme = ROOT / "README.md"
    content = readme.read_text(encoding="utf-8-sig")
    start, end = "<!-- contribution-chart:start -->", "<!-- contribution-chart:end -->"
    pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), re.DOTALL)
    replacement = f'''{start}
<p align="center"><a href="https://github.com/{USERNAME}"><img src="./assets/heatmap.svg?v={date.today().isoformat()}" width="100%" alt="{USERNAME}'s animated GitHub contribution calendar" /></a></p>
{end}'''
    updated, count = pattern.subn(replacement, content, count=1)
    if count != 1:
        raise RuntimeError("README contribution chart markers were not found exactly once.")
    readme.write_text(updated, encoding="utf-8")


def main() -> None:
    days = fetch_calendar()
    (ROOT / "assets" / "heatmap.svg").write_text(render_calendar(days), encoding="utf-8")
    update_readme()


if __name__ == "__main__":
    main()
