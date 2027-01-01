"""Run with python -m unittest discover -s tests. No live traffic."""
from datetime import date
import json
import re
import unittest
from decimal import Decimal
from scripts.render_homepage import ROOT, render


class Homepage(unittest.TestCase):
    def setUp(self):
        self.template = (ROOT / "index.html").read_text("utf-8")
        self.data = json.loads((ROOT / "data/settlements.json").read_text("utf-8"), parse_float=Decimal)
        self.rounds = self.data["rounds"]
        for race in self.rounds[1:]:
            race.update(xjack_nav=None, mil_nav=None, settled_on=None, post_url=None)
        self.perf = dict(nav_base=10, as_of="2026-12-31", series=[["2026-12-31", Decimal("8.6157")]])

    def build(self, today):
        html, updated = render(self.template, self.perf, self.data, date.fromisoformat(today))
        [schema] = re.findall(r'<script type="application/ld\+json">(.+?)</script>', html, re.S)
        graph = json.loads(schema)["@graph"]
        page, = [node for node in graph if node["@type"] == "WebPage"]
        self.assertEqual(page["dateModified"], updated)
        self.assertEqual(html.count("<h1"), 1)
        self.assertEqual(html.count(page["description"]), 4)
        for part in page.get("hasPart", []):
            self.assertIn('id="' + part["@id"].split("#")[1] + '"', html)
            self.assertIn(part["description"], html)
        return html, page

    def test_before_reveal(self):
        html, page = self.build("2026-12-31")
        self.assertNotIn("hasPart", page)
        self.assertNotIn("11.25%", html)
        self.assertNotIn("1694259159381968", html)

    def test_new_round(self):
        html, page = self.build("2027-01-01")
        self.assertIn("第 2 局雙方各自從 0% 起算", page["description"])
        self.assertIn("岳母 −11.25%，叉傑克 −13.84%。岳母以 2.60 個百分點勝出", html)
        self.assertIn("1694259159381968", html)
        self.assertNotIn("十年累計報酬率為", html)

    def test_member_bases_and_date(self):
        self.perf["as_of"] = "2027-01-04"
        self.perf["series"].append(["2027-01-04", Decimal("8.701857")])
        _, page = self.build("2027-01-04")
        self.assertIn("+1.00%", page["description"])
        self.assertEqual(page["dateModified"], "2027-01-04")
        self.rounds[1].update(xjack_nav=Decimal("8.701857"), mil_nav=Decimal("8.875475"))
        _, page = self.build("2027-07-01")
        self.assertEqual(page["hasPart"][0]["name"], "第 2 局叉傑克勝")
        self.assertIn("岳母 0.00%，叉傑克 +1.00%", page["hasPart"][0]["description"])
        self.assertNotIn("十年累計報酬率為", page["description"])

    def test_final_and_tie(self):
        for r in self.rounds[1:]:
            r.update(xjack_nav=Decimal("8.6157"), mil_nav=Decimal("8.875475"))
        _, early = self.build("2036-12-31")
        self.assertEqual(len(early["hasPart"]), 20)
        self.assertNotIn("十年累計報酬率為", early["description"])
        _, final = self.build("2037-01-01")
        self.assertEqual(len(final["hasPart"]), 21)
        self.assertIn("第 21 局平手", final["description"])
        self.assertIn("十年累計報酬率為岳母 −11.25%、叉傑克 −13.84%", final["description"])

    def test_invalid_source(self):
        self.rounds[0]["post_url"] = 'https://example.org/'
        with self.assertRaises(ValueError):
            self.build("2027-01-01")
