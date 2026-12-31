(() => {
  "use strict";

  const SVGNS = "http://www.w3.org/2000/svg";
  const DAY = 86400000;
  const $ = (id) => document.getElementById(id);

  const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const isoDay = (t) => new Date(t).toISOString().slice(0, 10);
  const fmtDay = (s) => { const [y, m, d] = s.split("-").map(Number); return `${y}/${m}/${d}`; };
  const fmtMD = (s) => { const [, m, d] = s.split("-").map(Number); return `${m}/${d}`; };
  const nextDay = (s) => isoDay(parseDay(s) + DAY);
  const todayTPE = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const sign = (r) => (r > 0.00005 ? "+" : r < -0.00005 ? "−" : "");
  const percent = (r, dp) => (Math.abs(r * 100) + 1e-10).toFixed(dp);
  const pct = (r, dp = 2) => `${sign(r)}${percent(r, dp)}%`;
  const boardNum = (r) => `${sign(r)}${percent(r, 1)}`;
  const int = (n) => n.toLocaleString("en-US");
  const money = (n) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

  function el(tag, attrs = {}, text) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }
  function sv(tag, attrs = {}, text) {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
    if (text != null) e.textContent = text;
    return e;
  }

  // ---------- 資料整理 ----------
  // 加權指數：以起算日收盤為 0%，只留叉傑克也有資料的交易日，兩條線才對得齊
  function deriveIndex(csv, series) {
    const close = new Map();
    for (const line of csv.trim().split(/\r?\n/).slice(1)) {
      const [d, c] = line.split(",");
      if (d && c) close.set(d, Number(c));
    }
    const base = close.get(series[0].d);
    if (!base) return null;
    const pts = series.filter((p) => close.has(p.d))
      .map((p) => ({ d: p.d, t: p.t, close: close.get(p.d), r: close.get(p.d) / base - 1 }));
    return pts.length > 1 ? { base, pts, byDay: new Map(pts.map((p) => [p.d, p])) } : null;
  }

  function derive(x, s) {
    const base = s.nav_base;
    const series = x.series.map(([d, nav]) => ({ d, t: parseDay(d), nav, r: nav / base - 1 }));
    const latest = series[series.length - 1];

    let prevMe = base, prevMil = base;
    const rounds = s.rounds.map((r) => {
      const o = { ...r, settled: r.xjack_nav != null && r.mil_nav != null, meStart: prevMe, milStart: prevMil };
      if (o.settled) {
        o.meRet = r.xjack_nav / prevMe - 1;
        o.milRet = r.mil_nav / prevMil - 1;
        o.winner = o.meRet > o.milRet ? "me" : o.meRet < o.milRet ? "mil" : "tie";
        prevMe = r.xjack_nav;
        prevMil = r.mil_nav;
      }
      return o;
    });
    const settled = rounds.filter((r) => r.settled);
    const current = rounds.find((r) => !r.settled) || null;

    let phase = "done", meLive = null;
    if (current) {
      const pts = series.filter((p) => p.d > current.start && p.d <= current.end);
      if (pts.length) meLive = pts[pts.length - 1].nav / current.meStart - 1;
      phase = Date.now() >= Date.parse(current.end + "T13:30:00+08:00") ? "settling"
        : todayTPE() > current.start || pts.length ? "live" : "pre";
    }
    return { base, series, latest, rounds, settled, current, phase, meLive };
  }

  // ---------- 比數板 ----------
  function renderBoard(st) {
    const { rounds, current, phase, meLive, settled, base } = st;
    const table = $("linescore");
    const thead = el("thead");
    const nowYear = todayTPE().slice(0, 4);

    // 年份列：同一年的局合併成一格
    const yr = el("tr", { class: "years" });
    yr.append(el("th", { scope: "col" }));
    const groups = [];
    for (const r of rounds) {
      const y = r.end.slice(0, 4);
      if (groups.length && groups[groups.length - 1].y === y) groups[groups.length - 1].n += 1;
      else groups.push({ y, n: 1 });
    }
    for (const g of groups) {
      yr.append(el("th", { scope: "colgroup", colspan: g.n, class: g.y === nowYear ? "this-year" : null }, g.y));
    }
    yr.append(el("th", { class: "sum", colspan: 2 }));

    const hr = el("tr", { class: "rounds" });
    hr.append(el("th", { scope: "col" }, ""));
    for (const r of rounds) {
      const label = `第 ${r.n} 局：${fmtDay(nextDay(r.start))}～${fmtDay(r.end)}`;
      const isCur = current && r.n === current.n;
      hr.append(el("th", { scope: "col", title: label, "aria-label": label, class: isCur ? "is-current" : null }, String(r.n)));
    }
    hr.append(el("th", { scope: "col", class: "sum first-sum" }, "勝"));
    hr.append(el("th", { scope: "col", class: "sum", title: "截至上次結算" }, "累計"));
    thead.append(yr, hr);

    const wins = { me: settled.filter((r) => r.winner === "me").length, mil: settled.filter((r) => r.winner === "mil").length };
    const last = settled[settled.length - 1];
    const tbody = el("tbody");
    const rows = [
      { key: "mil", name: "岳母", tag: "波段操作派", ret: "milRet", nav: "mil_nav" },
      { key: "me", name: "叉傑克", tag: "大盤市值仔", ret: "meRet", nav: "xjack_nav" },
    ];
    let lit = 0;
    const litAttrs = (cls) => ({ class: `${cls || ""} lit`.trim(), style: `--i:${lit++}` });
    for (const row of rows) {
      const tr = el("tr", { class: `row-${row.key}` });
      const th = el("th", { scope: "row" }, row.name);
      th.append(el("small", {}, row.tag));
      tr.append(th);
      for (const r of rounds) {
        let td;
        if (r.settled) {
          const v = r[row.ret];
          const cls = r.winner === "tie" ? null : r.winner === row.key ? "win" : "lose";
          td = el("td", { ...litAttrs(cls), "aria-label": `第 ${r.n} 局 ${row.name} ${pct(v, 1)}${r.winner === row.key ? "，勝" : ""}` }, boardNum(v));
        } else if (current && r.n === current.n && phase !== "pre") {
          td = row.key === "me"
            ? el("td", { ...litAttrs("live"), "aria-label": `第 ${r.n} 局 叉傑克 ${meLive == null ? "待收盤" : "目前 " + pct(meLive, 1)}` }, meLive == null ? "—" : boardNum(meLive))
            : el("td", { ...litAttrs("hidden-val"), "aria-label": `第 ${r.n} 局 岳母 結算時揭曉` }, "?");
        } else if (current && r.n === current.n) {
          td = el("td", { class: "pregame", "aria-label": `第 ${r.n} 局 即將開打` }, "開打");
        } else {
          td = el("td", { class: "off", "aria-label": `第 ${r.n} 局 尚未開始` });
        }
        tr.append(td);
      }
      tr.append(el("td", { ...litAttrs("sum first-sum"), "aria-label": `${row.name} 勝場 ${wins[row.key]}` }, String(wins[row.key])));
      if (last) {
        const cum = last[row.nav] / base - 1;
        tr.append(el("td", { ...litAttrs("sum"), "aria-label": `${row.name} 累計 ${pct(cum, 1)}` }, boardNum(cum)));
      } else {
        tr.append(el("td", { class: "sum dash", "aria-label": `${row.name} 累計 尚無結算` }, "—"));
      }
      tbody.append(tr);
    }
    table.querySelectorAll("thead, tbody").forEach((n) => n.remove());
    table.append(thead, tbody);

    const status = $("board-status");
    status.replaceChildren();
    const foot = $("board-foot");
    if (!current) {
      status.textContent = "十年之約完賽";
      foot.textContent = "數字是每局報酬率（%）。";
      return;
    }
    const dot = el("span", { class: "dot", "aria-hidden": "true" });
    const label = phase === "pre" ? `第 ${current.n} 局 ${fmtMD(nextDay(current.start))} 開打`
      : phase === "live" ? `第 ${current.n} 局進行中` : `第 ${current.n} 局結算中`;
    status.append(dot, document.createTextNode(label));
    foot.textContent = settled.length || phase !== "pre"
      ? "數字是每局報酬率（%）。「?」是岳母的成績，結算時才揭曉。"
      : "數字是每局報酬率（%）。每局結算後，贏的那格會亮起來。";

    const cur = table.querySelector("tr.rounds th.is-current");
    const scroller = $("board-scroll");
    // 本局在可視範圍外才捲，而且讓本局靠右、前面比完的局留在畫面上
    if (cur && scroller.scrollWidth > scroller.clientWidth) {
      const overflow = cur.offsetLeft + cur.offsetWidth + 24 - scroller.clientWidth;
      if (overflow > 0) scroller.scrollLeft = overflow;
    }
  }

  // ---------- 倒數 ----------
  function renderCountdown(st) {
    const { current, phase } = st;
    if (!current) return;
    const today = todayTPE();
    const settling = phase === "settling";
    const target = settling ? current.reveal : current.end;
    const days = Math.max(0, Math.round((parseDay(target) - parseDay(today)) / DAY));
    $("cd-label").textContent = settling ? `第 ${current.n} 局比完了，揭曉倒數` : `第 ${current.n} 局結算倒數`;
    $("cd-days").textContent = String(days);
    $("cd-sub").textContent = settling
      ? `正在跟岳母對帳，${fmtDay(current.reveal)} 公開結果`
      : `${fmtDay(current.end)} 收盤結算，${fmtDay(current.reveal)} 公開結果`;
    $("countdown").hidden = false;
  }

  // ---------- 對戰卡 ----------
  function deltaSpan(r) {
    const cls = r > 0.00005 ? "up" : r < -0.00005 ? "down" : null;
    const arrow = r > 0.00005 ? "▲ " : r < -0.00005 ? "▼ " : "";
    return el("span", { class: cls }, `${arrow}${pct(r)}`);
  }

  function setFigure(node, nav, base) {
    node.replaceChildren(document.createTextNode((nav / base * 100).toFixed(2)), el("small", {}, "萬"));
  }

  function renderCorners(st, x) {
    const { latest, series, base, settled, current } = st;
    setFigure($("me-figure"), latest.nav, base);
    const meSub = $("me-sub");
    meSub.replaceChildren(document.createTextNode("累計 "), deltaSpan(latest.r));
    if (series.length === 1) {
      const fees = x.initial_buys.reduce((s, b) => s + b.fee, 0);
      meSub.append(document.createTextNode(`，買進手續費 ${int(fees)} 元`));
    } else {
      meSub.append(document.createTextNode(`，截至 ${fmtMD(latest.d)} 收盤`));
    }

    const last = settled[settled.length - 1];
    const milSub = $("mil-sub");
    if (last) {
      setFigure($("mil-figure"), last.mil_nav, base);
      milSub.replaceChildren(document.createTextNode("累計 "), deltaSpan(last.mil_nav / base - 1),
        document.createTextNode(`，第 ${last.n} 局結算`));
    } else {
      // 還沒結算過：顯示起點 100 萬（她是既有帳戶，起點沒有買進手續費）
      setFigure($("mil-figure"), base, base);
      milSub.replaceChildren(document.createTextNode(
        `${fmtMD(st.series[0].d)} 起點，每局結算才更新${current ? `，第一次 ${fmtDay(current.reveal)}` : ""}`));
    }
  }

  // ---------- 走勢圖 ----------
  function niceStep(span, count) {
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  }

  function xTicks(t0, t1) {
    const out = [];
    const d0 = new Date(t0);
    const spanDays = (t1 - t0) / DAY;
    if (spanDays <= 400) {
      // 每月 1 日一格；跨半年以上改成隔月，1 月標年份
      const every = spanDays > 200 ? 2 : 1;
      let y = d0.getUTCFullYear(), m = d0.getUTCMonth() + 1;
      if (m === 12) { m = 0; y += 1; }
      for (;;) {
        const t = Date.UTC(y, m, 1);
        if (t > t1) break;
        const month = m + 1;
        if (every === 1 || month % 2 === 1) out.push({ t, label: month === 1 ? `${y}/1` : `${month}月` });
        m += 1;
        if (m === 12) { m = 0; y += 1; }
      }
    } else {
      const every = spanDays > 2200 ? 2 : 1;
      for (let y = d0.getUTCFullYear() + 1; ; y += every) {
        const t = Date.UTC(y, 0, 1);
        if (t > t1) break;
        out.push({ t, label: String(y) });
      }
    }
    return out;
  }

  let chartState = null;

  function renderChart(st) {
    const box = $("chart");
    const W = box.clientWidth, H = box.clientHeight;
    if (!W || !H) return;
    const { series, settled, current, base, phase } = st;
    const narrow = W < 520;
    const M = { top: 26, right: narrow ? 14 : 24, bottom: 28, left: 46 };
    const pw = W - M.left - M.right, ph = H - M.top - M.bottom;

    const start = series[0];
    const milPts = [{ t: start.t, d: start.d, r: 0 }].concat(
      settled.map((r) => ({ t: parseDay(r.settled_on || r.end), d: r.settled_on || r.end, r: r.mil_nav / base - 1 })));

    const t0 = start.t;
    const t1 = Math.max(series[series.length - 1].t, current ? parseDay(current.end) : 0, milPts[milPts.length - 1].t);
    const idxPts = st.idx ? st.idx.pts : [];
    const vals = series.map((p) => p.r).concat(milPts.map((p) => p.r), idxPts.map((p) => p.r), [0]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const minHalf = 0.02;
    if (hi - lo < minHalf * 2) { const mid = (hi + lo) / 2; lo = Math.min(lo, mid - minHalf); hi = Math.max(hi, mid + minHalf); }
    const step = niceStep(hi - lo, narrow ? 4 : 5);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;

    const X = (t) => M.left + (t - t0) / (t1 - t0) * pw;
    const Y = (r) => M.top + (hi - r) / (hi - lo) * ph;

    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "累計報酬走勢圖" });
    const grid = sv("g", { class: "grid" });
    const dp = step < 0.01 ? 1 : 0;
    for (let v = lo; v <= hi + step / 2; v += step) {
      const y = Y(v);
      if (Math.abs(v) > step / 1000) grid.append(sv("line", { x1: M.left, x2: W - M.right, y1: y, y2: y }));
      const label = Math.abs(v) < step / 1000 ? "0%" : `${v > 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(dp)}%`;
      svg.append(sv("text", { class: "tick", x: M.left - 8, y: y + 4, "text-anchor": "end" }, label));
    }
    svg.prepend(grid);
    svg.append(sv("line", { class: "zero", x1: M.left, x2: W - M.right, y1: Y(0), y2: Y(0) }));

    for (const tk of xTicks(t0, t1)) {
      const x = X(tk.t);
      if (x < M.left + 16 || x > W - M.right - 8) continue;
      svg.append(sv("text", { class: "tick", x, y: H - 8, "text-anchor": "middle" }, tk.label));
    }
    svg.append(sv("text", { class: "tick", x: M.left, y: H - 8, "text-anchor": "start" }, fmtMD(start.d)));

    // 本局結算日
    if (current && phase !== "done") {
      const xr = X(parseDay(current.end));
      svg.append(sv("line", { class: "round-mark", x1: xr, x2: xr, y1: M.top - 6, y2: M.top + ph }));
      svg.append(sv("text", { class: "round-label", x: xr - 16, y: M.top - 12, "text-anchor": "end" }, `第 ${current.n} 局 ${fmtMD(current.end)} 結算`));
      const g = sv("g", { transform: `translate(${xr},${M.top - 16})` });
      g.append(sv("circle", { class: "reveal", r: 9 }));
      g.append(sv("text", { class: "reveal-q", y: 5, "text-anchor": "middle" }, "?"));
      svg.append(g);
    }

    // 岳母：只有結算點，虛線相連
    if (milPts.length > 1) {
      svg.append(sv("path", { class: "line-mil", d: milPts.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.r).toFixed(1)}`).join("") }));
    }
    // 加權指數：比較用，壓在叉傑克底下
    if (idxPts.length > 1) {
      svg.append(sv("path", { class: "line-idx", d: idxPts.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.r).toFixed(1)}`).join("") }));
      const ie = idxPts[idxPts.length - 1];
      svg.append(sv("circle", { class: "dot dot-idx", cx: X(ie.t), cy: Y(ie.r), r: 4 }));
    }
    // 叉傑克：每日
    if (series.length > 1) {
      svg.append(sv("path", { class: "line-me", d: series.map((p, i) => `${i ? "L" : "M"}${X(p.t).toFixed(1)},${Y(p.r).toFixed(1)}`).join("") }));
    }
    for (const p of milPts) svg.append(sv("circle", { class: "dot dot-mil", cx: X(p.t), cy: Y(p.r), r: 5 }));
    const end = series[series.length - 1];
    svg.append(sv("circle", { class: "dot dot-me", cx: X(end.t), cy: Y(end.r), r: 5 }));

    // 端點標籤
    const labels = [];
    if (series.length > 1) labels.push({ x: X(end.t), y: Y(end.r), name: "叉傑克", v: pct(end.r) });
    if (milPts.length > 1) { const m = milPts[milPts.length - 1]; labels.push({ x: X(m.t), y: Y(m.r), name: "岳母", v: pct(m.r) }); }
    if (idxPts.length > 1) { const ie = idxPts[idxPts.length - 1]; labels.push({ x: X(ie.t), y: Y(ie.r), name: "加權指數", v: pct(ie.r), cls: "end-label idx-label" }); }
    // 標籤文字基線先放在點的上方，太近就往下推開
    const byY = labels.map((L) => ({ L, ty: L.y - 10 })).sort((a, b) => a.ty - b.ty);
    for (let i = 1; i < byY.length; i++) {
      if (byY[i].ty - byY[i - 1].ty < 22) byY[i].ty = byY[i - 1].ty + 22;
    }
    for (const o of byY) o.L.dy = o.ty - o.L.y;
    for (const L of labels) {
      const right = L.x > W - M.right - 150;
      const t = sv("text", { class: L.cls || "end-label", x: L.x + (right ? -10 : 10), y: L.y + (L.dy ?? -10), "text-anchor": right ? "end" : "start" });
      t.append(sv("tspan", {}, `${L.name} `), sv("tspan", { class: "end-label-sub" }, L.v));
      svg.append(t);
    }

    if (series.length === 1) {
      svg.append(sv("text", { class: "empty", x: M.left + pw / 2, y: M.top + ph / 2 - 16, "text-anchor": "middle" },
        `${fmtMD(nextDay(start.d))} 開打，每個交易日收盤後畫一格`));
    }

    // 互動：十字線＋提示
    const xh = sv("line", { class: "xhair", y1: M.top, y2: M.top + ph, visibility: "hidden" });
    const hl = sv("circle", { class: "dot dot-me", r: 5, visibility: "hidden" });
    const hlIdx = sv("circle", { class: "dot dot-idx", r: 4, visibility: "hidden" });
    const hit = sv("rect", { class: "hit", x: M.left, y: M.top, width: pw, height: ph, tabindex: 0,
      "aria-label": "走勢圖互動區，可用左右鍵逐日查看" });
    svg.append(xh, hlIdx, hl, hit);

    box.replaceChildren(svg);
    chartState = { st, series, milPts, X, Y, xh, hl, hlIdx, hit, svg, idx: series.length - 1 };
    bindChart();
  }

  function nearestIndex(series, t) {
    let lo = 0, hi = series.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (series[mid].t < t) lo = mid; else hi = mid; }
    return Math.abs(series[lo].t - t) <= Math.abs(series[hi].t - t) ? lo : hi;
  }

  function showAt(idx, clientX, clientY) {
    const cs = chartState;
    const p = cs.series[idx];
    cs.idx = idx;
    const x = cs.X(p.t), y = cs.Y(p.r);
    cs.xh.setAttribute("x1", x); cs.xh.setAttribute("x2", x); cs.xh.setAttribute("visibility", "visible");
    cs.hl.setAttribute("cx", x); cs.hl.setAttribute("cy", y); cs.hl.setAttribute("visibility", "visible");

    const tip = $("tip");
    tip.replaceChildren();
    tip.append(el("div", { class: "t-date" }, fmtDay(p.d)));
    const row = (color, value, name, detail) => {
      const r = el("div", { class: "t-row" });
      const k = el("span", { class: "t-key" }); k.style.background = color;
      r.append(k, el("b", {}, value), el("span", {}, name));
      if (detail) r.append(el("span", { class: "t-detail" }, detail));
      return r;
    };
    const css = getComputedStyle(document.documentElement);
    const asset = cs.st.capital ? `資產 ${int(Math.round(cs.st.capital * p.nav / cs.st.base))} 元` : null;
    tip.append(row(css.getPropertyValue("--me"), pct(p.r), "叉傑克", asset));
    const m = cs.milPts.find((q) => q.d === p.d);
    if (m) tip.append(row(css.getPropertyValue("--mil"), pct(m.r), "岳母"));
    const ip = cs.st.idx && cs.st.idx.byDay.get(p.d);
    if (ip) {
      tip.append(row(css.getPropertyValue("--idx"), pct(ip.r), "加權指數", `${ip.close.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 點`));
      cs.hlIdx.setAttribute("cx", x); cs.hlIdx.setAttribute("cy", cs.Y(ip.r)); cs.hlIdx.setAttribute("visibility", "visible");
    } else {
      cs.hlIdx.setAttribute("visibility", "hidden");
    }
    tip.hidden = false;

    if (clientX == null) {
      const r = cs.svg.getBoundingClientRect();
      const vb = cs.svg.viewBox.baseVal;
      clientX = r.left + x * r.width / vb.width;
      clientY = r.top + y * r.height / vb.height;
    }
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = clientX + 14, top = clientY - th - 12;
    if (left + tw > window.innerWidth - 8) left = clientX - tw - 14;
    if (top < 8) top = clientY + 16;
    tip.style.left = `${Math.max(8, left)}px`;
    tip.style.top = `${top}px`;
  }

  function hideTip() {
    if (!chartState) return;
    chartState.xh.setAttribute("visibility", "hidden");
    chartState.hl.setAttribute("visibility", "hidden");
    chartState.hlIdx.setAttribute("visibility", "hidden");
    $("tip").hidden = true;
  }

  function bindChart() {
    const cs = chartState;
    if (cs.series.length < 2) return;
    const toIdx = (ev) => {
      const r = cs.svg.getBoundingClientRect();
      const vb = cs.svg.viewBox.baseVal;
      const x = (ev.clientX - r.left) * vb.width / r.width;
      const t0 = cs.series[0].t;
      const tEnd = cs.series[cs.series.length - 1].t;
      const tx = t0 + (x - cs.X(t0)) / (cs.X(tEnd) - cs.X(t0)) * (tEnd - t0);
      return nearestIndex(cs.series, tx);
    };
    cs.hit.addEventListener("pointermove", (ev) => showAt(toIdx(ev), ev.clientX, ev.clientY));
    cs.hit.addEventListener("pointerdown", (ev) => showAt(toIdx(ev), ev.clientX, ev.clientY));
    cs.hit.addEventListener("pointerleave", hideTip);
    cs.hit.addEventListener("blur", hideTip);
    cs.hit.addEventListener("focus", () => showAt(cs.idx));
    cs.hit.addEventListener("keydown", (ev) => {
      const n = cs.series.length;
      const moves = { ArrowLeft: -1, ArrowRight: 1, Home: -n, End: n };
      if (!(ev.key in moves)) return;
      ev.preventDefault();
      showAt(Math.min(n - 1, Math.max(0, cs.idx + moves[ev.key])));
    });
  }

  // ---------- 持股 ----------
  function renderHoldings(x) {
    const tbody = $("holdings").querySelector("tbody");
    tbody.replaceChildren();
    for (const h of x.holdings) {
      const buy = x.initial_buys.find((b) => b.code === h.code);
      const tr = el("tr");
      const name = el("td", {}, h.code);
      name.append(el("small", {}, `${h.name} ${Math.round(h.weight * 100)}%`));
      tr.append(name,
        el("td", { class: "num" }, h.base_close.toFixed(2)),
        el("td", { class: "num" }, int(h.shares)),
        el("td", { class: "num" }, int(buy.fee)));
      tbody.append(tr);
    }
    $("cash-note").textContent = `零頭現金 ${int(x.cash)} 元（買不滿一股的部分，不計利息）。`;

    const rebs = $("rebs");
    rebs.replaceChildren();
    if (!x.rebalances.length) {
      rebs.append(el("li", { class: "empty" }, `第一次再平衡在 ${x.rebalance.from_year} 年第一個交易日。`));
    }
    for (const r of x.rebalances) {
      const parts = r.trades.map((t) => t.side === "sell"
        ? `賣 ${t.code} ${int(t.shares)} 股（手續費 ${t.fee} 元、證交稅 ${t.tax} 元）`
        : `買 ${t.code} ${int(t.shares)} 股（手續費 ${t.fee} 元）`);
      rebs.append(el("li", {}, `${fmtDay(r.date)}：${parts.length ? parts.join("，") : "比例剛好，不用調"}`));
    }

    const list = $("divs");
    list.replaceChildren();
    if (!x.dividends.length) {
      list.append(el("li", { class: "empty" }, "還沒有配息紀錄。"));
      return;
    }
    for (const d of x.dividends) {
      const bought = d.bought ? `用當天收盤 ${d.close} 元買回 ${int(d.bought)} 股（手續費 ${d.fee} 元）` : "不夠買一股，先留著當現金";
      list.append(el("li", {}, `${fmtDay(d.ex_date)} ${d.code} 每股配 ${d.per_share} 元，共 ${money(d.received)} 元，${bought}`));
    }
  }

  // ---------- 瀏覽人次 ----------
  // 正式網址才計數；同一個分頁工作階段只算一次，重新整理不重複 +1
  const COUNTER_URL = "https://bet-api.xjack.tw/views";
  async function renderViews() {
    if (location.hostname !== "bet.xjack.tw") return; // 本機預覽不接計數器（只收正式網址）
    let counted = false;
    try { counted = sessionStorage.getItem("bet-viewed") === "1"; } catch (e) { /* 無痕或封鎖儲存時照常顯示 */ }
    const post = !counted;
    try {
      const r = await fetch(COUNTER_URL, { method: post ? "POST" : "GET", cache: "no-store" });
      if (!r.ok) return;
      const { views } = await r.json();
      if (post) try { sessionStorage.setItem("bet-viewed", "1"); } catch (e) { /* 同上 */ }
      const node = $("views");
      node.replaceChildren(document.createTextNode("瀏覽 "), el("b", {}, int(views)), document.createTextNode(" 人次"));
      node.hidden = false;
    } catch (e) {
      // 計數器掛了就不顯示，不影響主畫面
    }
  }

  // ---------- 場邊押注 ----------
  // 正式網址接 bet-api；本機預覽接 wrangler dev（127.0.0.1:8787）
  const BET_URL = location.hostname === "bet.xjack.tw" ? "https://bet-api.xjack.tw/bets"
    : /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "http://127.0.0.1:8787/bets" : null;
  const SIDE_NAME = { mil: "岳母", me: "叉傑克" };
  const WEEK = "日一二三四五六";

  // 裝置記住自己的隨機編號和押過哪邊；無痕或封鎖儲存時只記在這一頁
  const mem = {};
  const store = {
    get(k) { try { const v = localStorage.getItem(k); if (v != null) return v; } catch (e) { /* 改用記憶體 */ } return mem[k] ?? null; },
    set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch (e) { /* 同上 */ } },
  };
  function betToken() {
    const t = store.get("bet-token");
    if (t && /^[A-Za-z0-9-]{16,64}$/.test(t)) return t;
    const fresh = crypto.randomUUID ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    store.set("bet-token", fresh);
    return fresh;
  }
  function myPicks() {
    try {
      const picks = JSON.parse(store.get("bet-picks"));
      return Object.fromEntries(Object.entries(picks).filter(([n, p]) =>
        /^([1-9]|1[0-9]|20)$/.test(n) && ["mil", "me"].includes(p?.side) && typeof p.at === "string"));
    } catch (e) { return {}; }
  }
  function savePick(round, side) {
    const p = myPicks();
    p[round] = { side, at: todayTPE() };
    store.set("bet-picks", JSON.stringify(p));
  }

  const tpe = (ms) => new Date(ms + 8 * 3600000);
  function closeLabel(ms) {
    const d = tpe(ms);
    return `${d.getUTCMonth() + 1}/${d.getUTCDate()}（${WEEK[d.getUTCDay()]}）${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  }

  // 使用已載入的選手照
  function face(side) {
    const img = document.querySelector(`.pick-${side} .portrait`).cloneNode(true);
    img.className = "face";
    img.querySelector("img").alt = "";
    return img;
  }

  let betSt = null, betData = null, pending = null, busy = false, shareText = "";
  const SHARE_URL = "https://bet.xjack.tw/";

  async function copyShare() {
    let ok = false;
    try {
      await navigator.clipboard.writeText(shareText);
      ok = true;
    } catch (e) {
      // 舊瀏覽器或沒有剪貼簿權限：退回選取後複製
      const ta = el("textarea", { readonly: "", style: "position:fixed;top:0;left:0;opacity:0" });
      ta.value = shareText;
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand("copy"); } catch (e2) { ok = false; }
      ta.remove();
    }
    const btn = $("share-copy");
    $("pick-msg").textContent = ok
      ? "複製好了，貼到 LINE 群組或臉書給朋友吧！"
      : `沒辦法自動複製，請手動複製這段：${shareText.replace("\n", " ")}`;
    if (ok) {
      btn.textContent = "已複製！";
      setTimeout(() => { btn.textContent = "複製邀請"; }, 2000);
    }
  }

  // 戰報只讀已公開的結算資料，與開放押注的局次分開。
  function renderReport(st, data) {
    const last = st.settled[st.settled.length - 1];
    const box = $("recap");
    box.replaceChildren();
    if (!last) {
      $("report-title").textContent = "首局戰報";
      box.append(el("p", {}, st.phase === "settling" ? "第一局已封盤，等岳母和我對完帳就公布。" : "第一局比三個月，看看誰先拿下一勝。"));
      return;
    }
    const won = side => st.settled.filter(r => r.winner === side).length;
    $("report-title").textContent = `總比數　岳母 ${won("mil")}：${won("me")} 叉傑克`;
    for (const r of [...st.settled].reverse()) {
      const t = data?.rounds.find(v => v.n === r.n);
      const gap = percent(r.milRet - r.meRet, 2);
      const p = el("p");
      p.append(el("b", {}, `第 ${r.n} 局 · ${fmtDay(r.settled_on || r.end)}　`),
        el("span", { class: "nb" }, `岳母 ${pct(r.milRet)}，`),
        el("span", { class: "nb" }, `叉傑克 ${pct(r.meRet)}。`),
        el("span", { class: "result" }, r.winner === "tie" ? "平手。" : `${SIDE_NAME[r.winner]}以 ${gap} 個百分點勝出。`));
      if (t && t.mil + t.me && r.winner !== "tie") {
        p.append(el("span", { class: "nb" }, ` ${int(t.mil + t.me)} 人裡有 ${int(t[r.winner])} 人猜中。`));
      }
      if (r.post_url && /^https:\/\/(www\.)?facebook\.com\//.test(r.post_url)) {
        p.append(el("a", { href: r.post_url, rel: "noopener" }, "看結算文"));
      }
      box.append(p);
    }
  }

  function invitation(open, mine, picks, rounds, totals) {
    const last = rounds.get(open.round - 1);
    if (mine) return `你壓了${SIDE_NAME[mine.side]}。${fmtMD(rounds.get(open.round).reveal)} 回來對答案！`;
    if (!last) return "岳母和我比投資，誰的報酬率高？";
    const t = totals.find(v => v.n === last.n);
    if (!last.settled) return `第 ${last.n} 局已封盤，${fmtMD(last.reveal)} 揭曉。這半年誰的報酬率高？`;
    if (last.winner === "tie") return "上局打成平手。這半年，誰的報酬率高？";
    const prev = picks[last.n];
    if (prev) return prev.side === last.winner
      ? `上局你猜對了！這次還壓${SIDE_NAME[prev.side]}嗎？`
      : `上局你挺${prev.side === "me" ? "我" : "岳母"}，這次要換邊嗎？`;
    if (last.n === 1 && t) {
      const rival = last.winner === "mil" ? "me" : "mil";
      if (t[rival]) {
        const who = side => side === "me" ? "我" : SIDE_NAME.mil;
        return `第一局，${int(t[rival])} 人挺${who(rival)}，${who(last.winner)}贏了。這半年${who(rival)}能扳平嗎？`;
      }
    }
    return `上局${SIDE_NAME[last.winner]}贏了。這半年，誰的報酬率高？`;
  }

  async function saveTicket() {
    const round = betData.open?.round;
    const pick = myPicks()[round];
    if (!pick) return;
    const src = $("ticket").querySelector("img");
    try {
      await src.decode();
      const canvas = el("canvas", { width: 1080, height: 650 });
      const ctx = canvas.getContext("2d");
      const team = pick.side === "mil" ? "#be3513" : "#123fb0";
      ctx.fillStyle = "#fff9e9";
      ctx.fillRect(0, 0, 1080, 650);
      ctx.fillStyle = team;
      ctx.fillRect(0, 0, 1080, 504);
      ctx.save();
      ctx.fillStyle = "#ffffff23";
      for (let y = 6; y < 504; y += 16) {
        for (let x = 600; x < 1080; x += 16) {
          ctx.beginPath();
          ctx.arc(x, y, (x - 600) / 100, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.transform(1, 0, -0.24, 1, 0, 0);
      ctx.fillRect(716, 0, 78, 504);
      ctx.fillRect(804, 0, 16, 504);
      ctx.restore();
      ctx.fillStyle = "white";
      ctx.font = "bold 43px sans-serif";
      ctx.fillText("跟岳母的十年之約", 58, 96);
      ctx.font = "900 52px sans-serif";
      ctx.fillStyle = "#ffe277";
      ctx.fillText(`第 ${round} 局`, 58, 227);
      ctx.fillStyle = "white";
      ctx.font = "900 103px sans-serif";
      ctx.fillText(`我壓${SIDE_NAME[pick.side]}`, 52, 368, 540);
      ctx.font = "bold 38px sans-serif";
      ctx.fillStyle = "#ffe277";
      ctx.fillText("你呢？這一局換你選邊！", 58, 450);
      const w = 460 * src.naturalWidth / src.naturalHeight;
      ctx.drawImage(src, 1070 - w, 44, w, 460);
      ctx.fillStyle = "#101c32";
      ctx.font = "bold 40px sans-serif";
      ctx.fillText(`${fmtDay(betSt.rounds.find(r => r.n === round).reveal)} 開獎`, 58, 594);
      ctx.fillText("bet.xjack.tw", 765, 594);
      const a = el("a", { download: `ten-year-bet-${round}.png`, href: canvas.toDataURL() });
      a.click();
    } catch {
      $("pick-msg").textContent = "無法儲存圖片，可以直接截圖保留票根。";
    }
  }

  function renderBets(justPlaced) {
    const st = betSt, data = betData;
    const byN = new Map(st.rounds.map((r) => [r.n, r]));
    const open = data.open;
    const picks = myPicks();
    const mine = open ? picks[open.round] : null;
    // 頁面開著跨過封盤時間，清除尚未確認的選擇，再向伺服器核對局次。
    clearTimeout(closeTimer);
    if (open) scheduleCloseCheck(open);

    renderReport(st, data);
    document.querySelector(".arena").classList.toggle("locked", !open || !!mine);
    if (open) {
      const r = byN.get(open.round);
      $("pick-title").replaceChildren(el("b", {}, `第 ${open.round} 局`), mine ? "，我的票根" : "，你壓誰贏？");
      $("hook").textContent = invitation(open, mine, picks, byN, data.rounds);
      $("pick-sub").textContent = `${closeLabel(Date.parse(open.closes_at))} 截止 · ${fmtMD(r.reveal)} 揭曉`;
    } else {
      $("pick-title").textContent = "十年押注結束";
      $("hook").textContent = "感謝一起猜了這十年！";
      $("pick-sub").textContent = "20 局都已封盤。";
    }

    // 還沒押：顯示按鈕；押過：換成下注單
    const btns = $("pick-btns");
    btns.setAttribute("aria-label", mine || !open ? "對戰選手" : "預測本局報酬率較高的一方");
    for (const b of btns.querySelectorAll(".pick-btn")) {
      b.disabled = !open || !!mine;
      b.setAttribute("aria-pressed", String(b.dataset.side === pending));
    }
    const ticket = $("ticket");
    ticket.hidden = !mine;
    if (mine) {
      ticket.className = `ticket t-${mine.side}${justPlaced ? " just" : ""}`;
      const body = el("div", { class: "ticket-body" });
      body.append(el("p", { class: "ticket-title" }, `十年之約 · 第 ${open.round} 局`),
        el("p", { class: "ticket-pick" }, `我壓${SIDE_NAME[mine.side]}`));
      const meta = el("p", { class: "ticket-meta" });
      meta.append(el("span", {}, `${fmtMD(mine.at)} 下注`), el("span", {}, `${fmtMD(byN.get(open.round).reveal)} 開獎`));
      body.append(meta, el("small", {}, "bet.xjack.tw"));
      const stamp = el("div", { class: "ticket-stamp", "aria-hidden": "true" });
      stamp.append(document.createTextNode("買定"), el("br"), document.createTextNode("離手"));
      ticket.replaceChildren(face(mine.side), body, stamp);
    }

    // 押完才出現分享：LINE（官方網頁分享，手機電腦都能用）、臉書、複製邀請
    $("back-to-pick").textContent = mine ? "看我的票根" : open ? `回到第 ${open.round} 局選邊` : "回到對戰海報";
    $("share").hidden = !mine;
    if (mine) {
      const previous = byN.get(open.round - 1);
      const story = previous?.settled && previous.winner !== "tie"
        ? (mine.side === previous.winner ? "連勝" : "扳回一城") : "";
      const text = `叉傑克跟岳母比投資，第 ${open.round} 局我壓${SIDE_NAME[mine.side]}${story}。你壓誰？${fmtMD(byN.get(open.round).reveal)} 回來對答案！`;
      const url = encodeURIComponent(SHARE_URL);
      $("share-line").href = `https://social-plugins.line.me/lineit/share?url=${url}&text=${encodeURIComponent(text)}`;
      $("share-fb").href = `https://www.facebook.com/sharer/sharer.php?u=${url}`;
      shareText = `${text}\n${SHARE_URL}`;
    }

    // 人氣條：這一局兩邊各幾個人
    const tug = $("tug");
    tug.hidden = !open;
    if (open) {
      const t = data.rounds.find((r) => r.n === open.round) || { mil: 0, me: 0 };
      const total = t.mil + t.me;
      const milPct = total ? Math.round(t.mil / total * 100) : 0;
      $("tug-mil-pct").textContent = String(milPct);
      $("tug-me-pct").textContent = String(100 - milPct);
      $("tug-mil").style.width = `${total ? t.mil / total * 100 : 0}%`;
      $("tug-bar").classList.toggle("split", t.mil > 0 && t.me > 0);
      $("tug-bar").setAttribute("aria-label", `目前壓岳母 ${t.mil} 人，壓叉傑克 ${t.me} 人`);
      $("tug-mil-n").textContent = `${int(t.mil)} 人`;
      $("tug-me-n").textContent = `${int(t.me)} 人`;
      $("crowd").textContent = total ? `第 ${open.round} 局已有 ${int(total)} 人選邊` : "這一局還沒人選邊，第一票給誰？";
      const showSplit = t.mil > 0 && t.me > 0;
      tug.querySelector(".tug-head").hidden = !showSplit;
      $("tug-bar").hidden = !showSplit;
      tug.querySelector(".tug-foot").hidden = !showSplit;
      if (total && !showSplit) {
        $("crowd").replaceChildren(el("span", { class: "t-mil" }, `岳母 ${int(t.mil)} 票`),
          "　／　", el("span", { class: "t-me" }, `叉傑克 ${int(t.me)} 票`));
      }
    }

    // 歷屆紀錄：新的在上面
    const tbody = $("bet-log").querySelector("tbody");
    tbody.replaceChildren();
    let hits = 0, played = 0;
    for (const t of [...data.rounds].reverse()) {
      const r = byN.get(t.n);
      const pick = picks[t.n];
      const total = t.mil + t.me;
      const tr = el("tr");
      tr.append(el("td", {}, `第 ${t.n} 局`));
      for (const side of ["mil", "me"]) {
        const td = el("td", { class: "num" }, `${int(t[side])} 人`);
        if (pick && pick.side === side) td.append(el("span", { class: "you-tag", title: "你壓這邊" }, "你"));
        tr.append(td);
      }
      const res = el("td", { class: "res" });
      if (r && r.settled) {
        if (r.winner === "tie") res.append(el("b", {}, "平手"));
        else {
          res.append(el("b", { class: `res-${r.winner}` }, `${SIDE_NAME[r.winner]}勝`));
          if (total) res.append(el("small", {}, `${Math.round(t[r.winner] / total * 100)}% 押中`));
        }
        if (pick) { played += 1; if (pick.side === r.winner) hits += 1; }
      } else if (open && t.n === open.round) {
        res.append(el("b", { class: "res-live" }, "下注中"));
      } else {
        res.append(el("b", { class: "res-wait" }, "等開獎"));
        if (r) res.append(el("small", {}, `${fmtMD(r.reveal)} 公布`));
      }
      tr.append(res);
      tbody.append(tr);
    }
    const rec = $("my-record");
    rec.hidden = !played;
    rec.textContent = played ? `你的戰績：押中 ${hits} 局，共押 ${played} 局` : "";
  }

  function choose(side) {
    if (busy || !betData?.open) return;
    if (myPicks()[betData.open.round]) {
      cancelPick();
      renderBets(false);
      return;
    }
    pending = side;
    for (const b of document.querySelectorAll(".pick-btn")) b.setAttribute("aria-pressed", String(b.dataset.side === side));
    $("confirm-q").textContent = `第 ${betData.open.round} 局壓${SIDE_NAME[side]}？送出後不能更改。`;
    const yes = $("confirm-yes");
    yes.textContent = `確定壓${SIDE_NAME[side]}`;
    yes.className = `btn-go go-${side}`;
    $("pick-confirm").hidden = false;
    $("pick-msg").textContent = "";
    yes.focus({ preventScroll: true });
    $("pick-confirm").scrollIntoView({ block: "nearest" });
  }

  function cancelPick() {
    pending = null;
    for (const b of document.querySelectorAll(".pick-btn")) b.setAttribute("aria-pressed", "false");
    $("pick-confirm").hidden = true;
  }

  async function confirmPick() {
    if (!pending || busy || !betData || !betData.open) return;
    busy = true;
    const yes = $("confirm-yes");
    yes.disabled = true;
    $("confirm-no").disabled = true;
    for (const b of document.querySelectorAll(".pick-btn")) b.disabled = true;
    const msg = $("pick-msg");
    msg.textContent = "送出中…";
    const round = betData.open.round, side = pending;
    let placed = false;
    try {
      // 不帶 Content-Type（純文字）就不用多一趟 CORS 預檢
      const r = await fetch(BET_URL, { method: "POST", body: JSON.stringify({ round, side, token: betToken() }), cache: "no-store" });
      const res = await r.json().catch(() => ({}));
      if (r.ok && (res.status === "ok" || res.status === "already") && ["me", "mil"].includes(res.side) && Array.isArray(res.rounds)) {
        savePick(round, res.side);
        betData = { open: res.open, rounds: res.rounds };
        placed = true;
        msg.textContent = res.status === "already" && res.side !== side
          ? `這支手機這局已經壓過${SIDE_NAME[res.side]}了，買定離手不能改喔。`
          : "下注成功！開獎那天回來看你有沒有押中。";
      } else if (res.status === "closed") {
        betData = { open: res.open, rounds: res.rounds };
        msg.textContent = "這局已截止，沒有送出這一票。";
      } else if (res.status === "limit") {
        msg.textContent = "這個網路已達本局的押注上限。";
      } else {
        msg.textContent = "沒送出去，請再按一次。";
      }
    } catch (e) {
      msg.textContent = "還沒收到確認，請再按一次。同一張票不會重複計算。";
    }
    busy = false;
    yes.disabled = false;
    $("confirm-no").disabled = false;
    if (placed || !betData.open || betData.open.round !== round) cancelPick();
    renderBets(placed);
    if (placed && !$("ticket").hidden) $("ticket").focus();
  }

  let closeTimer, refreshing = false;
  function scheduleCloseCheck(open) {
    const delay = Date.parse(open.closes_at) - Date.now();
    if (!Number.isFinite(delay)) return;
    closeTimer = setTimeout(() => {
      if (Date.now() < Date.parse(open.closes_at)) scheduleCloseCheck(open);
      else refreshAtClose();
    }, Math.max(500, Math.min(delay + 500, 2147480000)));
  }

  async function refreshAtClose() {
    if (busy || refreshing || !betData?.open || Date.now() < Date.parse(betData.open.closes_at)) return;
    refreshing = true;
    clearTimeout(closeTimer);
    cancelPick();
    for (const b of document.querySelectorAll(".pick-btn")) b.disabled = true;
    $("pick-msg").textContent = "已到截止時間，正在確認下一局…";
    try {
      const r = await fetch(BET_URL, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const data = await r.json();
      if (data.open?.round === betData.open.round) throw new Error("Waiting for close");
      betData = data;
      renderBets(false);
      $("pick-msg").textContent = "上一局已封盤，未送出的選擇不會帶到下一局。";
    } catch {
      $("pick-msg").textContent = "請重新整理頁面，查看最新開放局次。";
    } finally { refreshing = false; }
  }

  async function initBets(st) {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshAtClose();
    });
    betSt = st;
    for (const b of document.querySelectorAll(".pick-btn")) b.addEventListener("click", () => choose(b.dataset.side));
    $("confirm-yes").addEventListener("click", confirmPick);
    $("confirm-no").addEventListener("click", () => {
      const side = pending;
      cancelPick();
      document.querySelector(`.pick-${side} .pick-btn`)?.focus();
    });
    $("save-ticket").addEventListener("click", saveTicket);
    $("share-copy").addEventListener("click", copyShare);
    const offline = () => {
      $("pick-sub").replaceChildren("暫時連不上押注區。");
      const retry = el("button", { type: "button" }, "重新載入");
      retry.addEventListener("click", () => location.reload());
      $("pick-sub").append(retry);
    };
    if (!BET_URL) return offline();
    try {
      const r = await fetch(BET_URL, { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      betData = await r.json();
      renderBets(false);
    } catch (e) {
      offline();
    }
  }

  // ---------- 啟動 ----------
  async function main() {
    renderViews();
    try {
      const opts = { cache: "no-cache" };
      const [x, s] = await Promise.all([
        fetch("data/xjack.json", opts).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
        fetch("data/settlements.json", opts).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }),
      ]);
      const st = derive(x, s);
      st.capital = x.capital;
      renderBoard(st);
      renderCorners(st, x);
      renderCountdown(st);
      renderReport(st);
      initBets(st);
      // 加權指數只是比較線，抓不到就不畫，不影響其他區塊
      st.idx = await fetch("data/taiex.csv", opts)
        .then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); })
        .then((txt) => deriveIndex(txt, st.series))
        .catch((err) => { console.warn("加權指數載入失敗", err); return null; });
      renderHoldings(x);
      $("updated").textContent = `最後更新：${fmtDay(x.as_of)} 收盤。`;
      renderChart(st);
      let raf = 0;
      new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { hideTip(); renderChart(st); }); }).observe($("chart"));
    } catch (err) {
      $("board-status").textContent = $("pick-sub").textContent = "資料載入失敗，請重新整理頁面。";
      console.error(err);
    }
  }

  main();
})();
