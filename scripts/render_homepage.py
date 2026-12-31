"""Render the public race summary into the homepage before Pages deployment."""

import json
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMMARY_MARKER = "<!-- 最新賽況 -->"


def date_text(iso_date):
    day = date.fromisoformat(iso_date)
    return f'<time datetime="{day.isoformat()}">{day.year}/{day.month}/{day.day}</time>'


def return_text(nav, base):
    percentage = ((Decimal(str(nav)) / Decimal(str(base)) - 1) * 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if percentage == 0:
        return "0.00%"
    sign = "+" if percentage > 0 else "−"
    return f"{sign}{abs(percentage):.2f}%"


def race_summary(performance, settlements, today=None):
    base = Decimal(settlements["nav_base"])
    as_of, _ = performance["series"][-1]
    if as_of != performance["as_of"] or base != performance["nav_base"]:
        raise ValueError("績效日期或起始淨值不一致")

    today = today or datetime.now(timezone(timedelta(hours=8))).date()
    me_start = base
    summary = []
    for race in settlements["rounds"]:
        n = int(race["n"])
        if (race["xjack_nav"] is None or race["mil_nav"] is None
                or today < date.fromisoformat(race["reveal"])):
            # 封盤後等待公布期間，避免把下一局的收盤資料算入本局。
            points = [(d, v) for d, v in performance["series"] if race["start"] <= d <= race["end"]]
            if n > 1 and (not points or points[-1][0] == race["start"]):
                summary.append(f"第 {n} 局雙方各自從 0% 起算。")
            elif points:
                day, nav = points[-1]
                summary.append(f"第 {n} 局截至 {date_text(day)} 收盤，叉傑克本局報酬率為 {return_text(nav, me_start)}。")
            summary.append(f"第 {n} 局於 {date_text(race['end'])} 結算，{date_text(race['reveal'])} 公布。")
            break
        me_start = race["xjack_nav"]
    else:
        if len(settlements["rounds"]) == 21 and n == 21:
            summary.append(f"十年累計報酬率為岳母 {return_text(race['mil_nav'], base)}、叉傑克 {return_text(me_start, base)}。")
    return "".join(summary)


def main():
    performance = json.loads((ROOT / "data/xjack.json").read_text(encoding="utf-8"), parse_float=Decimal)
    settlements = json.loads((ROOT / "data/settlements.json").read_text(encoding="utf-8"), parse_float=Decimal)
    index = ROOT / "index.html"
    html = index.read_text(encoding="utf-8")
    if html.count(SUMMARY_MARKER) != 1:
        raise ValueError("首頁必須有且只有一個最新賽況標記")

    summary = race_summary(performance, settlements)
    index.write_text(
        html.replace(SUMMARY_MARKER, f'<p class="race-summary"><strong>最新賽況</strong>　{summary}</p>'),
        encoding="utf-8",
        newline="\n",
    )


if __name__ == "__main__":
    main()
