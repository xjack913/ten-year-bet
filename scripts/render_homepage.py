"""Render the public race summary into the homepage before Pages deployment."""

import json
import re
from html import escape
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


URL = "https://bet.xjack.tw/"
NAME = "跟岳母的十年之約"
# 只有實質內容變更時才更新這個日期。行情和賽果另由資料決定。
CONTENT_DATE = "2027-01-01"


def published_rounds(settlements, today):
    me = mil = Decimal(settlements["nav_base"])
    for race in settlements["rounds"]:
        if (race["xjack_nav"] is None or race["mil_nav"] is None
                or today < date.fromisoformat(race["reveal"])):
            break
        new_me, new_mil = Decimal(str(race["xjack_nav"])), Decimal(str(race["mil_nav"]))
        # 先交叉相乘比原始淨值，不能拿四捨五入後的百分比判勝負。
        delta = new_mil * me - new_me * mil
        winner = "岳母" if delta > 0 else "叉傑克" if delta < 0 else None
        n = int(race["n"])
        day = race["settled_on"] or race["end"]
        text = f"岳母 {return_text(new_mil, mil)}，叉傑克 {return_text(new_me, me)}。"
        gap = (abs(delta) * 100 / (me * mil)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        text += f"{winner}以 {gap:.2f} 個百分點勝出。" if winner else "平手。"
        label = f"第 {n} 局{winner + '勝' if winner else '平手'}"
        link = race.get("post_url")
        if link and not re.fullmatch(r"https://(?:www\.)?facebook\.com/[A-Za-z0-9._/?=&%-]+", link):
            raise ValueError("結算文必須是 Facebook 公開連結")
        source = f'<a href="{escape(link, quote=True)}" rel="noopener">看結算文</a>' if link else ""
        yield {
            "id": f"round-{n}", "label": label, "text": text, "date": race["reveal"],
            "html": f'<p id="round-{n}"><b>第 {n} 局 · {date_text(day)}</b>{text}{source}</p>',
        }
        me, mil = new_me, new_mil


def replace_once(html, marker, value):
    if html.count(marker) != 1:
        raise ValueError(f"首頁需有唯一標記 {marker}")
    return html.replace(marker, value)


def render(html, performance, settlements, today):
    summary = race_summary(performance, settlements, today)
    results = list(published_rounds(settlements, today))
    lastmod = max([min(CONTENT_DATE, today.isoformat()), performance["as_of"]] + [r["date"] for r in results])
    date.fromisoformat(lastmod)
    last = results[-1] if results else None
    title, = re.findall(r"<title>([^<]+)</title>", html)
    description = "岳母選股做波段，叉傑克用 0050 和 009826 試算。"
    if last:
        description += last["label"] + "。"
    description += re.sub(r"<[^>]*>", "", summary)
    if len(results) < len(settlements["rounds"]):
        description += "每局獨立比較報酬率，免費猜勝負。"
    image = URL + "assets/duel-share.jpg"
    person = {"@type": "Person", "@id": "https://xjack.tw/#xjack", "name": "叉傑克 XJack",
              "url": "https://xjack.tw/", "sameAs": ["https://www.facebook.com/rqxjack"]}
    site = {"@type": "WebSite", "@id": URL+"#website", "url": URL, "name": NAME,
            "inLanguage": "zh-Hant-TW", "publisher": {"@id": person["@id"]}}
    page = {"@type": "WebPage", "@id": URL+"#webpage", "url": URL, "name": title,
            "inLanguage": "zh-Hant-TW", "isPartOf": {"@id": site["@id"]},
            "author": {"@id": person["@id"]}, "description": description,
            "dateModified": lastmod, "datePublished": "2026-09-30",
            "primaryImageOfPage": {"@type": "ImageObject", "url": image, "width": 1200, "height": 630},
            "hasPart": [{"@type": "WebPageElement", "@id": URL+"#"+r["id"],
                         "name": r["label"], "description": r["text"], "datePublished": r["date"]}
                        for r in reversed(results)]}
    if not results:
        del page["hasPart"]
    schema = json.dumps({"@context": "https://schema.org", "@graph": [site, person, page]},
                        ensure_ascii=False, indent=2).replace("<", "\\u003c")
    html = replace_once(html, "<!-- 賽事結構化資料 -->",
                        f'<script type="application/ld+json">\n{schema}\n</script>')
    html = replace_once(html, SUMMARY_MARKER, f'<p class="race-summary"><strong>最新賽況</strong>　{summary}</p>')
    html = replace_once(html, "<!-- 已公布戰報 -->", "".join(r["html"] for r in reversed(results)))
    html = replace_once(html, "<!-- 收盤日期 -->", f'行情更新至 {date_text(performance["as_of"])} 收盤。')
    html = replace_once(html, "<!-- 內容日期 -->", f'2026/9/30 開始記錄，內容更新於 {date_text(lastmod)}。')
    for key in ['name="description"', 'property="og:description"', 'name="twitter:description"']:
        marker = f'<meta {key} content="'
        if html.count(marker) != 1:
            raise ValueError(f"找不到唯一的 {key}")
        start = html.index(marker) + len(marker)
        html = html[:start] + escape(description, quote=True) + html[html.index('"', start):]
    return html, lastmod


def main():
    performance = json.loads((ROOT / "data/xjack.json").read_text(encoding="utf-8"), parse_float=Decimal)
    settlements = json.loads((ROOT / "data/settlements.json").read_text(encoding="utf-8"), parse_float=Decimal)
    index = ROOT / "index.html"
    today = datetime.now(timezone(timedelta(hours=8))).date()
    html, modified = render(index.read_text(encoding="utf-8"), performance, settlements, today)
    sitemap = ROOT / "sitemap.xml"
    loc = f"<loc>{URL}</loc>"
    xml = replace_once(sitemap.read_text(encoding="utf-8"), loc, loc + f"\n    <lastmod>{modified}</lastmod>")
    index.write_text(html, encoding="utf-8", newline="\n")
    sitemap.write_text(xml, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
