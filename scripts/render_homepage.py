"""Render the public race summary into the homepage before Pages deployment."""

import json
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SUMMARY_MARKER = "<!-- 最新賽況 -->"


def date_text(iso_date):
    day = date.fromisoformat(iso_date)
    return f'<time datetime="{day.isoformat()}">{day.year}/{day.month}/{day.day}</time>'


def return_text(nav, base):
    percentage = ((nav / base - 1) * 100).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    if percentage == 0:
        return "0.00%"
    sign = "+" if percentage > 0 else "−"
    return f"{sign}{abs(percentage):.2f}%"


def race_summary(performance, settlements):
    base = Decimal(settlements["nav_base"])
    as_of, latest_nav = performance["series"][-1]
    if as_of != performance["as_of"] or base != performance["nav_base"]:
        raise ValueError("績效日期或起始淨值不一致")

    settled = [
        race for race in settlements["rounds"]
        if race["xjack_nav"] is not None and race["mil_nav"] is not None
    ]
    pending = next((race for race in settlements["rounds"] if race not in settled), None)

    summary = [
        f"截至 {date_text(as_of)} 收盤，叉傑克試算帳本的累計報酬為 {return_text(latest_nav, base)}。"
    ]
    if settled:
        last = settled[-1]
        settled_on = last["settled_on"] or last["end"]
        summary.append(
            f"岳母截至第 {int(last['n'])} 局（{date_text(settled_on)}）"
            f"的累計報酬為 {return_text(last['mil_nav'], base)}。"
        )
    else:
        summary.append("岳母的成績在首局結算後公布。")

    if pending:
        summary.append(
            f"第 {int(pending['n'])} 局預定於 {date_text(pending['end'])} 結算，"
            f"{date_text(pending['reveal'])} 公布。"
        )
    else:
        summary.append(f"全 {len(settled)} 局已結算。")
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
