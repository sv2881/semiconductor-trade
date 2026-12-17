(function () {
  const D = window.TRADE_DATA;
  const P = D.partners;
  const YEARS = D.meta.years;
  const PRODUCTS = D.meta.products;
  const REPORTERS = D.meta.reporters;
  const HUBS = new Set(["China, Hong Kong SAR", "Singapore"]);
  const PRODUCT_STYLE = {
    "854231": { color: "#1b6f8a", dash: null, short: "Processors" },
    "854232": { color: "#a23f6f", dash: "6 4", short: "Memory" },
  };
  const DEFAULTS = { product: "854231", year: 2024, measure: "share", sort: "hhi", economy: "USA", partner: null, trendMetric: "top3" };
  const state = { ...DEFAULTS };

  const tooltip = d3.select("#tooltip");
  const fmtPct = (v) => (v == null ? "n/a" : v < 0.1 && v > 0 ? "<0.1%" : `${v.toFixed(1)}%`);
  const fmtHhi = (v) => v == null ? "n/a" : d3.format(",.0f")(v);
  const fmtBillions = (v) => v == null ? "n/a" : `US$ ${(v / 1e9).toFixed(2)} billion`;
  const fmtUsd = (v) => {
    if (v == null) return "n/a";
    if (v >= 1e9) return `$${(v / 1e9).toFixed(1)}bn`;
    if (v >= 1e6) return `$${(v / 1e6).toFixed(0)}m`;
    return `$${(v / 1e3).toFixed(0)}k`;
  };
  const productName = (code) => PRODUCTS.find((p) => p.code === code).name;
  const shortName = (name) => P[D.reporterIds[name]].short;

  const flowCache = new Map();
  function slice(reporter, year, product) {
    const key = `${reporter}|${year}|${product}`;
    const s = D.slices[key];
    if (s && !flowCache.has(key)) flowCache.set(key, new Map(s.flows));
    return s ? { ...s, map: flowCache.get(key) } : null;
  }
  const available = (s) => s && s.status === "available";

  function showTip(event, html) {
    tooltip.html(html).style("opacity", 1);
    const box = tooltip.node().getBoundingClientRect();
    let x = event.clientX + 14, y = event.clientY + 14;
    if (x + box.width > window.innerWidth - 8) x = event.clientX - box.width - 14;
    if (y + box.height > window.innerHeight - 8) y = event.clientY - box.height - 14;
    x = Math.max(6, Math.min(x, window.innerWidth - box.width - 6));
    y = Math.max(6, Math.min(y, window.innerHeight - box.height - 6));
    tooltip.style("left", `${x}px`).style("top", `${y}px`);
  }
  const hideTip = () => tooltip.style("opacity", 0);

  // Each composite chart has one tab stop. Use displayed order, including after a sort.
  d3.selectAll("#heatmap, #network, #trend").each(function () {
    d3.select(this.parentNode).attr("tabindex", -1).attr("role", "group");
  });
  function navigate(marks, columns, preferred, tip, pinnedWidth = 0, slots = null) {
    const nodes = marks.nodes();
    if (!nodes.length) return;
    // Empty slots preserve year alignment when a trend has missing observations.
    const positions = slots ? slots.map(d => nodes.find(n => n.__data__ === d)) : nodes;
    const entry = nodes.includes(document.activeElement) ? document.activeElement
      : nodes.find(n => preferred(n.__data__)) || nodes[0];
    marks.attr("tabindex", function () { return this === entry ? 0 : -1; })
      .on("focus", function (event, d) {
        marks.attr("tabindex", -1);
        this.setAttribute("tabindex", "0");
        if (!this.matches(":focus-visible")) return;
        stopPlay();
        const scroller = this.closest(".chart-scroll");
        const box = this.getBoundingClientRect(), frame = scroller.getBoundingClientRect();
        if (box.left < frame.left + pinnedWidth + 3) scroller.scrollLeft += box.left - frame.left - pinnedWidth - 3;
        else if (box.right > frame.right - 3) scroller.scrollLeft += box.right - frame.right + 3;
        const b = this.getBoundingClientRect();
        showTip({clientX: b.right, clientY: b.bottom}, tip(d));
      })
      .on("blur", hideTip)
      .on("keydown", function (event) {
        if (event.key === "Escape") { hideTip(); return; }
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          d3.select(this).dispatch("click");
          return;
        }
        const i = positions.indexOf(this), start = i - i % columns;
        const end = Math.min(start + columns, positions.length) - 1;
        const row = positions.slice(start, end + 1).filter(Boolean);
        const next = {
          ArrowLeft: Math.max(start, i - 1), ArrowRight: Math.min(end, i + 1),
          ArrowUp: i - columns, ArrowDown: i + columns,
          Home: positions.indexOf(event.ctrlKey ? nodes[0] : row[0]),
          End: positions.indexOf(event.ctrlKey ? nodes.at(-1) : row.at(-1))
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        positions[next]?.focus();
      });
  }

  // WCAG relative luminance. Choose black or white by the larger contrast ratio.
  function textFill(background) {
    const {r, g, b} = d3.rgb(background);
    const linear = v => v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4;
    const l = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? "#000" : "#fff";
  }
  const motion = ms => window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;

  // ---------- Controls ----------
  function segmented(id, options, key) {
    d3.select(id).selectAll("button").data(options).join("button")
      .attr("type", "button").text((d) => d.label)
      .on("click", (_, d) => { state[key] = d.value; render(); });
  }
  segmented("#product", PRODUCTS.map((p) => ({ value: p.code, label: p.name })), "product");
  segmented("#measure", [{ value: "share", label: "Share of imports" }, { value: "value", label: "Value (USD)" }], "measure");
  d3.select("#economy").selectAll("option").data(REPORTERS).join("option")
    .attr("value", (d) => d).text((d) => shortName(d));
  d3.select("#economy").on("change", function () { state.economy = this.value; state.partner = null; render(); });
  d3.select("#sort").on("change", function () { state.sort = this.value; render(); });
  d3.select("#year").on("input", function () { stopPlay(); state.year = +this.value; render(); });
  d3.select("#context").on("change", render);
  d3.select("#cell-values").on("change", render);
  d3.select("#column-order").on("change", render);
  d3.select("#trend-metric").on("change", function () { state.trendMetric = this.value; render(); });
  d3.select("#reset").on("click", () => {
    stopPlay();
    Object.assign(state, DEFAULTS);
    d3.select("#column-order").property("value", "clustered");
    d3.selectAll("#context, #cell-values").property("checked", false);
    render();
  });

  let timer = null;
  function stopPlay() { if (timer) { clearInterval(timer); timer = null; d3.select("#play").html("&#9654;").attr("aria-label", "Play years"); } }
  d3.select("#play").on("click", () => {
    if (timer) return stopPlay();
    if (state.year === YEARS[YEARS.length - 1]) state.year = YEARS[0];
    d3.select("#play").html("&#10074;&#10074;").attr("aria-label", "Pause years");
    render();
    timer = setInterval(() => {
      if (state.year >= YEARS[YEARS.length - 1]) return stopPlay();
      state.year += 1;
      render();
    }, 1100);
  });

  // Fixed scales per product so that colors and bars are comparable across years.
  const scaleCache = {};
  function productScales(product) {
    if (scaleCache[product]) return scaleCache[product];
    let maxShare = 0, maxValue = 0, maxTotal = 0;
    const cols = D.columns[product];
    for (const r of REPORTERS) for (const y of YEARS) {
      const s = slice(r, y, product);
      if (!available(s)) continue;
      maxTotal = Math.max(maxTotal, s.total);
      for (const pid of cols) {
        const v = s.map.get(pid);
        if (v == null || pid === D.reporterIds[r]) continue;
        maxShare = Math.max(maxShare, (v / s.total) * 100);
        maxValue = Math.max(maxValue, v);
      }
    }
    const interp = (t) => d3.interpolateBlues(0.06 + 0.94 * t);
    scaleCache[product] = {
      share: d3.scaleSequential([0, Math.ceil(maxShare / 10) * 10], interp).clamp(true),
      value: d3.scaleSequentialSqrt([0, maxValue], interp).clamp(true),
      total: maxTotal,
    };
    return scaleCache[product];
  }

  // ---------- View 1: heatmap with aligned bars ----------
  function renderHeatmap() {
    const container = d3.select("#heatmap");
    const width = container.node().clientWidth;
    const cols = D[document.querySelector("#column-order").value][state.product];
    const columns = [...cols.map((pid) => ({ pid, label: P[pid].short })), { pid: "other", label: "All other" }];
    const scales = productScales(state.product);
    const color = scales[state.measure];

    const rows = REPORTERS.map((r) => {
      const s = slice(r, state.year, state.product);
      return { reporter: r, s, ok: available(s) };
    });
    const sorter = {
      hhi: (a, b) => (b.ok && b.s.hhi != null ? b.s.hhi : -1) - (a.ok && a.s.hhi != null ? a.s.hhi : -1),
      top3: (a, b) => (b.ok ? b.s.top3 : -1) - (a.ok ? a.s.top3 : -1),
      total: (a, b) => (b.ok ? b.s.total : -1) - (a.ok ? a.s.total : -1),
      name: (a, b) => shortName(a.reporter).localeCompare(shortName(b.reporter)),
    }[state.sort];
    rows.sort(sorter);

    const m = { top: 78, left: 118, right: 8 };
    const barW = 125, barGap = 18, rowH = 32;
    const gridW = width - m.left - m.right - 3 * barW - 3 * barGap;
    const otherGap = 8;
    const cellW = (gridW - otherGap) / columns.length;
    const height = m.top + rows.length * rowH + 4;
    const xCol = (i) => i * cellW + (i === columns.length - 1 ? otherGap : 0);
    const y = d3.scaleBand(rows.map((r) => r.reporter), [0, rows.length * rowH]).paddingInner(0.08);

    const svg = container.selectAll("svg.matrix").data([0]).join("svg").attr("class", "matrix")
      .attr("width", width).attr("height", height);
    const scroll = container.node().parentNode;
    d3.select(scroll.parentNode).selectAll("p.matrix-help").data([0]).join(
      enter => enter.insert("p", () => scroll).attr("class", "hint matrix-help").attr("id", "matrix-help")
    ).text((width > scroll.clientWidth ? "Scroll sideways for more partners and the three measures. " : "") +
      "Use arrow keys to explore cells and Enter to select an importer.");
    let defs = svg.select("defs");
    if (defs.empty()) {
      defs = svg.append("defs");
      const hatch = (id, stroke, bg) => {
        const p = defs.append("pattern").attr("id", id).attr("patternUnits", "userSpaceOnUse")
          .attr("width", 6).attr("height", 6).attr("patternTransform", "rotate(45)");
        p.append("rect").attr("width", 6).attr("height", 6).attr("fill", bg);
        p.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6).attr("stroke", stroke).attr("stroke-width", 2);
      };
      hatch("hatch-self", "#778796", "#e7edf2");
      hatch("hatch-missing", "#a6afb7", "#ffffff");
      defs.select("#hatch-missing").append("line")
        .attr("x2", 6).attr("stroke", "#a6afb7").attr("stroke-width", 2);
    }
    const g = svg.selectAll("g.root").data([0]).join("g").attr("class", "root").attr("transform", `translate(${m.left},${m.top})`);

    // Column labels, rotated
    g.selectAll("text.col-label").data(columns, (d) => d.pid).join("text")
      .attr("class", (d) => `col-label${d.pid === state.partner ? " highlight" : ""}`)
      .attr("transform", (d, i) => `translate(${xCol(i) + cellW / 2},-8) rotate(-35)`)
      .text((d) => d.label);

    // A separate sticky SVG keeps names aligned during horizontal scrolling.
    const names = container.selectAll("svg.row-names").data([0]).join("svg")
      .attr("class", "row-names").attr("width", m.left - 3).attr("height", height)
      .selectAll("g").data([0]).join("g").attr("transform", `translate(${m.left},${m.top})`);
    names.selectAll("text.row-label").data(rows, (d) => d.reporter).join("text")
      .attr("class", (d) => `row-label${d.reporter === state.economy ? " selected" : ""}`)
      .attr("x", -10).attr("text-anchor", "end").attr("dy", "0.35em")
      .on("click", (_, d) => { state.economy = d.reporter; state.partner = null; render(); })
      .transition().duration(motion(500))
      .attr("y", (d) => y(d.reporter) + y.bandwidth() / 2)
      .text((d) => shortName(d.reporter));

    // Cells
    const cells = [];
    for (const row of rows) {
      const selfId = D.reporterIds[row.reporter];
      let shown = 0;
      columns.forEach((c, i) => {
        let value = null, kind = "missing";
        if (row.ok) {
          if (c.pid === "other") {
            value = row.s.total - shown;
            kind = "other";
          } else {
            const v = row.s.map.get(c.pid);
            if (v != null) { value = v; shown += v; kind = c.pid === selfId ? "self" : "flow"; }
            else kind = "none";
          }
        }
        cells.push({ row, col: c, i, value, share: value != null ? (value / row.s.total) * 100 : null, kind });
      });
    }
    const metric = (d) => (state.measure === "share" ? d.share : d.value);
    const fill = (d) => {
      if (d.kind === "missing") return "url(#hatch-missing)";
      if (d.kind === "self") return "url(#hatch-self)";
      if (d.kind === "none") return "#ffffff";
      if (d.kind === "other") return "#e5e9ed";
      return color(metric(d));
    };
    const label = (d) => {
      if (d.kind !== "other" && !d3.select("#cell-values").property("checked") && d.row.reporter !== state.economy) return "";
      if (d.kind === "missing") return "";
      if (d.kind === "none") return "–";
      if (d.kind === "self") return "";
      if (state.measure === "share") return fmtPct(d.share);
      return d.value > 0 && d.value < 5e7 ? "<0.1" : (d.value / 1e9).toFixed(1);
    };
    const key = (d) => `${d.row.reporter}|${d.col.pid}`;
    const describe = d => {
      if (d.kind === "missing") return "Year unavailable";
      if (d.kind === "none") return "No returned flow";
      return (d.kind === "self" ? "Own re-imports, excluded from concentration measures. " : "") +
        `${fmtPct(d.share)}, ${fmtUsd(d.value)}`;
    };
    const grid = g.selectAll("g.cell-grid").data([0]).join("g").attr("class", "cell-grid")
      .attr("role", "grid").attr("aria-label", `${productName(state.product)}, ${state.year}, importers by partner`)
      .attr("aria-describedby", "matrix-help");
    const rowGroups = grid.selectAll("g").data(rows, d => d.reporter).join("g")
      .attr("role", "row").attr("aria-label", d => shortName(d.reporter));
    rowGroups.selectAll("rect.cell").data((_, i) => cells.slice(i * columns.length, (i + 1) * columns.length), key).join("rect")
      .attr("class", "cell").attr("role", "gridcell")
      .attr("aria-selected", d => d.row.reporter === state.economy)
      .attr("aria-label", d => `${shortName(d.row.reporter)}, ${d.col.label}, ${state.year}: ${describe(d)}. Select economy.`)
      .attr("x", (d) => xCol(d.i) + 1).attr("width", cellW - 2).attr("height", y.bandwidth())
      .on("mousemove", (event, d) => showTip(event, cellTip(d)))
      .on("mouseleave", hideTip)
      .on("click", (_, d) => {
        state.economy = d.row.reporter;
        state.partner = d.col.pid === "other" ? null : d.col.pid;
        render();
      })
      .attr("fill", fill)
      .transition().duration(motion(500))
      .attr("y", (d) => y(d.row.reporter));
    navigate(grid.selectAll("rect.cell"), columns.length,
      d => d.row.reporter === state.economy && d.i === Math.max(0, cols.indexOf(state.partner)), cellTip, m.left);

    g.selectAll("text.cell-text").data(cells, key).join("text")
      .attr("class", "cell-text").attr("text-anchor", "middle").attr("dy", "0.35em")
      .attr("x", (d) => xCol(d.i) + cellW / 2)
      .text(label).style("fill", (d) => d.kind === "flow" ? textFill(fill(d)) : "#354455")
      .transition().duration(motion(500))
      .attr("y", (d) => y(d.row.reporter) + y.bandwidth() / 2);

    // Highlight selected row and partner column
    const selRow = rows.find((r) => r.reporter === state.economy);
    g.selectAll("rect.row-highlight").data(selRow ? [selRow] : []).join("rect")
      .attr("class", "row-highlight").attr("x", -2).attr("width", gridW + 4).attr("height", y.bandwidth() + 2)
      .transition().duration(motion(500)).attr("y", (d) => y(d.reporter) - 1);
    const colIndex = columns.findIndex((c) => c.pid === state.partner);
    g.selectAll("rect.col-highlight").data(colIndex >= 0 ? [colIndex] : []).join("rect")
      .attr("class", "col-highlight").attr("x", (i) => xCol(i)).attr("y", -2)
      .attr("width", cellW).attr("height", rows.length * rowH);

    // Aligned bars: total imports and top-three share
    const bars = [
      { key: "total", title: "Imports (US$ bn)", x0: gridW + barGap,
        scale: d3.scaleLinear([0, scales.total], [0, barW - 50]), val: (r) => (r.ok ? r.s.total : null), fmt: (v) => (v / 1e9).toFixed(1), color: "#7b8794" },
      { key: "top3", title: "Top 3 (%)", x0: gridW + 2 * barGap + barW,
        scale: d3.scaleLinear([0, 100], [0, barW - 50]), val: (r) => (r.ok ? r.s.top3 : null), fmt: fmtPct, color: PRODUCT_STYLE[state.product].color },
      { key: "hhi", title: "HHI (0–10,000)", x0: gridW + 3 * barGap + 2 * barW,
        scale: d3.scaleLinear([0, 10000], [0, barW - 50]), val: (r) => (r.ok ? r.s.hhi : null), fmt: fmtHhi, color: "#52606d" },
    ];
    const barG = g.selectAll("g.bars").data(bars, (d) => d.key).join("g").attr("class", "bars").attr("transform", (d) => `translate(${d.x0},0)`);
    barG.selectAll("text.bar-title").data((d) => [d]).join("text").attr("class", "bar-title").attr("y", -10).text((d) => d.title);
    barG.selectAll("line.base").data((d) => [d]).join("line").attr("class", "base")
      .attr("y1", -2).attr("y2", rows.length * rowH).attr("stroke", "#d9dee3");
    barG.each(function (b) {
      const bg = d3.select(this);
      const data = rows.map((r) => ({ r, v: b.val(r) }));
      bg.selectAll("rect.bar").data(data, (d) => d.r.reporter).join("rect").attr("class", "bar")
        .attr("height", y.bandwidth() * 0.62).attr("fill", (d) => (d.r.reporter === state.economy ? "#d9730d" : b.color))
        .on("mousemove", (event, d) => showTip(event, rowTip(d.r)))
        .on("mouseleave", hideTip)
        .on("click", (_, d) => { state.economy = d.r.reporter; state.partner = null; render(); })
        .transition().duration(motion(500))
        .attr("y", (d) => y(d.r.reporter) + y.bandwidth() * 0.19)
        .attr("width", (d) => (d.v == null ? 0 : b.scale(d.v)));
      bg.selectAll("text.bar-label").data(data, (d) => d.r.reporter).join("text").attr("class", "bar-label").attr("dy", "0.35em")
        .text((d) => (d.v == null ? "no data" : b.fmt(d.v)))
        .transition().duration(motion(500))
        .attr("x", (d) => (d.v == null ? 4 : b.scale(d.v) + 4))
        .attr("y", (d) => y(d.r.reporter) + y.bandwidth() / 2);
    });

    renderLegend(color);
  }

  function cellTip(d) {
    const r = shortName(d.row.reporter);
    const yr = state.year;
    if (d.kind === "missing") return `<b>${r}</b>, ${yr}<br>No import data available in the retrieved dataset for this year.`;
    if (d.kind === "none") return `<b>${r}</b> &larr; ${P[d.col.pid].long}, ${yr}<br>No reported import flow.`;
    if (d.kind === "other") return `<b>${r}</b>, ${yr}<br>All partners outside the 12 columns: ${fmtPct(d.share)} (${fmtUsd(d.value)})`;
    const self = d.kind === "self" ? `<br><i>Re-imports: goods ${r} reported as coming from itself. Excluded from the top-three share.</i>` : "";
    const hub = HUBS.has(P[d.col.pid].name) ? `<br><i>Trading hub: this share may reflect transit or re-exports.</i>` : "";
    return `<b>${r}</b> imports from <b>${P[d.col.pid].long}</b>, ${yr}<br>${productName(state.product)}<br>` +
      `${fmtUsd(d.value)} &middot; ${fmtPct(d.share)} of ${r}'s imports${self}${hub}`;
  }

  function rowTip(row) {
    const r = shortName(row.reporter);
    if (!row.ok) return `<b>${r}</b>, ${state.year}<br>No import data available in the retrieved dataset for this year.`;
    return `<b>${r}</b>, ${state.year}, ${productName(state.product)}<br>Total imports: ${fmtUsd(row.s.total)}<br>` +
      `Top three: ${row.s.top3Partners.map((p) => P[p].short).join(", ")} (${fmtPct(row.s.top3)})<br>` +
      `HHI: ${fmtHhi(row.s.hhi)} across ${row.s.foreignCount} identified foreign partners.<br>HHI coverage: ${fmtPct(row.s.foreignCoverage)} of World imports.`;
  }

  function renderLegend(color) {
    const container = d3.select("#heatmap-legend");
    const width = container.node().clientWidth;
    const compact = width < 940, narrow = width < 480;
    const w = Math.min(260, width - 30);
    const svg = container.selectAll("svg").data([0]).join("svg").attr("width", width)
      .attr("height", narrow ? 122 : compact ? 80 : 56);
    const domain = color.domain();
    const gradId = "legend-grad";
    let grad = svg.select(`#${gradId}`);
    if (grad.empty()) grad = svg.append("defs").append("linearGradient").attr("id", gradId);
    grad.selectAll("stop").data(d3.range(0, 1.01, 0.1)).join("stop")
      .attr("offset", (t) => `${t * 100}%`)
      .attr("stop-color", (t) => color(state.measure === "share" ? domain[0] + t * (domain[1] - domain[0]) : (t * Math.sqrt(domain[1])) ** 2));
    const lg = svg.selectAll("g.lg").data([0]).join("g").attr("class", "lg").attr("transform", compact ? "translate(12,6)" : "translate(112,6)");
    lg.selectAll("text.lt").data([0]).join("text").attr("class", "lt bar-title").attr("y", 9)
      .text(state.measure === "share" ? "Partner share of the importer's total (%)" : "Partner value (US$ bn, square-root scale)");
    lg.selectAll("rect.ramp").data([0]).join("rect").attr("class", "ramp").attr("y", 14).attr("width", w).attr("height", 10).attr("fill", `url(#${gradId})`);
    const axisScale = state.measure === "share"
      ? d3.scaleLinear(domain, [0, w])
      : d3.scaleSqrt([0, domain[1] / 1e9], [0, w]);
    lg.selectAll("g.axis").data([0]).join("g").attr("class", "axis").attr("transform", "translate(0,24)")
      .call(d3.axisBottom(axisScale).ticks(5).tickSize(3).tickFormat(d3.format(".0f")))
      .call((a) => a.select(".domain").remove());
    const keys = [
      { fill: "#ffffff", label: "no returned flow" },
      { fill: "url(#hatch-self)", label: "own re-imports" },
      { fill: "url(#hatch-missing)", label: "year unavailable" },
    ];
    const kg = lg.selectAll("g.key").data(keys).join("g").attr("class", "key").attr("transform", (d, i) =>
      narrow ? `translate(0,${50 + i * 21})` : compact ? `translate(${i * 145},50)` : `translate(${w + 40 + i * 172},14)`);
    kg.selectAll("rect").data((d) => [d]).join("rect").attr("width", 18).attr("height", 12).attr("stroke", "#c3cad1").attr("fill", (d) => d.fill);
    kg.selectAll("text").data((d) => [d]).join("text").attr("class", "bar-label").attr("x", 24).attr("y", 10).text((d) => d.label);
  }

  // ---------- View 2: selected-economy network ----------
  function renderNetwork() {
    const container = d3.select("#network");
    const width = container.node().clientWidth;
    const compact = width < 500;
    const height = 330;
    const s = slice(state.economy, state.year, state.product);
    const name = shortName(state.economy);
    const svg = container.selectAll("svg").data([0]).join("svg").attr("width", width).attr("height", height);
    if (!available(s)) {
      d3.select("#insight").text(`${name}: ${productName(state.product).toLowerCase()} imports are unavailable for ${state.year} in the retrieved dataset. Missing data is not shown as zero.`);
      d3.select("#network-note").text("");
      svg.selectAll("g.net").remove();
      svg.selectAll("text.empty").data([0]).join("text").attr("class", "empty bar-title")
        .attr("x", width / 2).attr("y", height / 2).attr("text-anchor", "middle").text("Data unavailable for this year");
      return;
    }
    svg.selectAll("text.empty").remove();

    const selfId = D.reporterIds[state.economy];
    const foreign = s.flows.filter(([pid]) => pid !== selfId && P[pid].named).slice(0, 5)
      .map(([pid, v]) => ({ pid, value: v, share: (v / s.total) * 100, kind: "partner" }));
    const selfShare = s.selfShare || 0;
    const nodes = [...foreign];
    if (selfShare >= 0.5) nodes.push({ pid: selfId, value: (selfShare / 100) * s.total, share: selfShare, kind: "self" });
    const shownShare = d3.sum(nodes, (d) => d.share);
    const restCount = s.flows.length - nodes.length;

    const top3 = s.top3Partners.map((p) => P[p].short);
    d3.select("#insight").html(
      `In <b>${state.year}</b>, <b>${name}</b> imported <b>${fmtBillions(s.total)}</b> of ${productName(state.product).toLowerCase()}. ` +
      `<b>${fmtPct(s.top3)}</b> came from three partners: ${top3.join(", ")}.` +
      (selfShare >= 0.5 ? ` A further ${fmtPct(selfShare)} were re-imports from ${name} itself.` : ""));

    const tw = compact ? Math.max(76, name.length * 7 + 12) : Math.max(110, name.length * 9 + 24);
    const m = { left: compact ? 126 : 150, right: compact ? tw / 2 + 24 : 120, top: 26, bottom: 36 };
    const tx = width - m.right, ty = (height - m.bottom + m.top) / 2;
    const sx = m.left;
    const step = (height - m.top - m.bottom) / Math.max(nodes.length, 1);
    nodes.forEach((d, i) => { d.x = sx; d.y = m.top + step * (i + 0.5); });
    const widthScale = d3.scaleLinear([0, 100], [1.5, 36.5]);
    const arrowGap = 5;
    nodes.forEach((d) => { d.w = widthScale(d.share); });
    const stack = d3.sum(nodes, (d) => d.w + 8) - 8;
    let cursor = ty - stack / 2;
    nodes.forEach((d) => { d.endY = cursor + d.w / 2; cursor += d.w + 8; });
    const boxLeft = tx + 20 - tw / 2;
    const arrowLen = (d) => Math.max(9, d.w * 0.6);
    const endX = (d) => boxLeft - arrowGap - arrowLen(d);

    const g = svg.selectAll("g.net").data([0]).join("g").attr("class", "net");
    const linkPath = (d) => {
      const ex = endX(d), mx = (d.x + ex) / 2;
      return `M${d.x + 8},${d.y} C${mx},${d.y} ${mx},${d.endY} ${ex},${d.endY}`;
    };
    const arrowPath = (d) => {
      const ex = endX(d), half = d.w / 2 + 4;
      return `M${ex - 0.5},${d.endY - half} L${boxLeft - arrowGap},${d.endY} L${ex - 0.5},${d.endY + half} Z`;
    };
    const linkClass = (d) => `link${d.pid === state.partner ? " highlight" : ""}${d.kind === "self" ? " reimport" : ""}`;
    g.selectAll("path.link").data(nodes, (d) => d.pid).join("path")
      .attr("class", linkClass)
      .on("mousemove", (event, d) => showTip(event, netTip(d, s)))
      .on("mouseleave", hideTip)
      .on("click", (_, d) => { state.partner = state.partner === d.pid ? null : d.pid; render(); })
      .transition().duration(motion(500))
      .attr("d", linkPath).attr("stroke-width", (d) => d.w);
    g.selectAll("path.arrow").data(nodes, (d) => d.pid).join("path")
      .attr("class", "arrow")
      .attr("fill", (d) => (d.pid === state.partner ? "#d9730d" : "#6b7c8c"))
      .attr("fill-opacity", (d) => (d.pid === state.partner ? 0.95 : 0.7))
      .transition().duration(motion(500))
      .attr("d", arrowPath);

    const nodeG = g.selectAll("g.node").data(nodes, (d) => d.pid).join((enter) => {
      const e = enter.append("g").attr("class", "node").style("cursor", "pointer");
      e.append("circle").attr("r", 7);
      e.append("text").attr("class", "node-label").attr("x", -14).attr("text-anchor", "end").attr("dy", "-0.15em");
      e.append("text").attr("class", "node-share").attr("x", -14).attr("text-anchor", "end").attr("dy", "1.05em");
      e.append("text").attr("class", "hub-tag").attr("x", -14).attr("text-anchor", "end").attr("dy", "-1.5em");
      return e;
    });
    nodeG.attr("role", "button")
      .attr("aria-pressed", d => d.pid === state.partner)
      .attr("aria-label", d => `${P[d.pid].short}${d.kind === "self" ? " re-imports" : ""} to ${name}, ${state.year}, ${fmtPct(d.share)}, ${fmtUsd(d.value)}. Toggle partner highlight.`)
      .on("mousemove", (event, d) => showTip(event, netTip(d, s)))
      .on("mouseleave", hideTip)
      .on("click", (_, d) => { state.partner = state.partner === d.pid ? null : d.pid; render(); });
    navigate(nodeG, 1, d => d.pid === state.partner, d => netTip(d, s));
    nodeG.transition().duration(motion(500)).attr("transform", (d) => `translate(${d.x},${d.y})`);
    nodeG.select("circle").attr("fill", (d) => (d.pid === state.partner ? "#d9730d" : d.kind === "self" ? "#fff" : "#52606d"))
      .attr("stroke", "#52606d").attr("stroke-dasharray", (d) => (d.kind === "self" ? "2 2" : null));
    nodeG.select(".node-label").text((d) => (d.kind === "self" ? `${name} (re-imports)` : P[d.pid].short));
    nodeG.select(".node-share").text((d) => `${fmtPct(d.share)} · ${fmtUsd(d.value)}`);
    nodeG.select(".hub-tag").text((d) => (HUBS.has(P[d.pid].name) ? "trading hub" : ""));

    const target = g.selectAll("g.target").data([0]).join((enter) => {
      const e = enter.append("g").attr("class", "target");
      e.append("rect").attr("rx", 6);
      e.append("text").attr("class", "target-label").attr("text-anchor", "middle").attr("dy", "0.35em");
      e.append("text").attr("class", "bar-label").attr("text-anchor", "middle").attr("dy", "2.1em");
      return e;
    }).attr("transform", `translate(${tx + 20},${ty})`);
    target.select(".target-label").text(name);
    target.select(".bar-label").text(fmtUsd(s.total));
    const th = Math.max(56, stack + 16);
    target.select("rect").attr("x", -tw / 2).attr("y", -th / 2 + 4).attr("width", tw).attr("height", th)
      .attr("fill", "#fff8ec").attr("stroke", "#d9730d");

    g.selectAll("text.rest").remove();
    d3.select("#network-note").text(`Arrow width: share of ${name}'s World imports. ${restCount} other partner areas not drawn account for ${fmtPct(Math.max(0, 100 - shownShare))}. Use up/down to explore and Enter to highlight a partner.`);
  }

  function netTip(d, s) {
    const name = shortName(state.economy);
    if (d.kind === "self") return `<b>${name}</b> re-imports, ${state.year}<br>${fmtUsd(d.value)} (${fmtPct(d.share)})<br><i>Goods recorded as coming from ${name} itself. Not counted as a foreign partner.</i>`;
    const rank = s.top3Partners.indexOf(d.pid);
    const hub = HUBS.has(P[d.pid].name) ? `<br><i>Trading hub: this may reflect transit or re-exports, not production.</i>` : "";
    return `<b>${P[d.pid].long}</b> &rarr; <b>${name}</b>, ${state.year}<br>${fmtUsd(d.value)} &middot; ${fmtPct(d.share)} of imports` +
      (rank >= 0 ? `<br>Partner #${rank + 1} in the top three` : "") + hub;
  }

  // ---------- View 3: concentration trend ----------
  function renderTrend() {
    const container = d3.select("#trend");
    const width = container.node().clientWidth;
    const height = 410;
    const compact = width < 540;
    const m = { top: 28, right: compact ? 111 : 164, bottom: 38, left: compact ? 48 : 56 };
    const ticks = width - m.left - m.right < 335
      ? YEARS.filter((_, i) => i % 3 === 0 || i === YEARS.length - 1) : YEARS;
    const isHhi = state.trendMetric === "hhi";
    const format = isHhi ? fmtHhi : fmtPct;
    const x = d3.scaleLinear([YEARS[0], YEARS[YEARS.length - 1]], [m.left, width - m.right]);
    const y = d3.scaleLinear([0, isHhi ? 10000 : 100], [height - m.bottom, m.top]);
    const svg = container.selectAll("svg").data([0]).join("svg").attr("width", width).attr("height", height);

    svg.selectAll("g.x").data([0]).join("g").attr("class", "x axis").attr("transform", `translate(0,${height - m.bottom})`)
      .call(d3.axisBottom(x).tickValues(ticks).tickFormat(d3.format("d")).tickSizeOuter(0));
    svg.selectAll("g.y").data([0]).join("g").attr("class", "y axis").attr("transform", `translate(${m.left},0)`)
      .call(d3.axisLeft(y).ticks(5).tickFormat(format).tickSize(-(width - m.left - m.right)))
      .call((a) => a.selectAll(".tick line").attr("stroke", "#eef1f4"))
      .call((a) => a.select(".domain").remove());

    const series = (reporter, product) => YEARS.map((yr) => {
      const s = slice(reporter, yr, product);
      return { year: yr, v: available(s) ? s[state.trendMetric] : null, s, reporter, product };
    });
    const line = d3.line().defined((d) => d.v != null).x((d) => x(d.year)).y((d) => y(d.v));

    const showContext = d3.select("#context").property("checked");
    const context = showContext ? REPORTERS.filter((r) => r !== state.economy).map((r) => series(r, state.product)) : [];
    svg.selectAll("g.context").data([0]).join("g").attr("class", "context")
      .selectAll("path").data(context, (d) => d[0].reporter).join("path")
      .attr("class", "context-line")
      .on("mousemove", (event, d) => showTip(event, `<b>${shortName(d[0].reporter)}</b>, ${PRODUCT_STYLE[state.product].short.toLowerCase()}<br>Click to select this economy`))
      .on("mouseleave", hideTip)
      .on("click", (_, d) => { state.economy = d[0].reporter; state.partner = null; render(); })
      .transition().duration(motion(500)).attr("d", line);

    svg.selectAll("line.year-rule").data([state.year]).join("line").attr("class", "year-rule")
      .attr("y1", m.top).attr("y2", height - m.bottom)
      .transition().duration(motion(300)).attr("x1", (d) => x(d)).attr("x2", (d) => x(d));

    const main = PRODUCTS.map((p) => series(state.economy, p.code));
    const mg = svg.selectAll("g.main").data(main, (d) => d[0].product).join("g").attr("class", "main");
    mg.selectAll("path").data((d) => [d]).join("path")
      .attr("fill", "none")
      .attr("stroke", (d) => PRODUCT_STYLE[d[0].product].color)
      .attr("stroke-dasharray", (d) => PRODUCT_STYLE[d[0].product].dash)
      .attr("stroke-width", (d) => (d[0].product === state.product ? 3.2 : 2))
      .attr("opacity", (d) => (d[0].product === state.product ? 1 : 0.75))
      .transition().duration(motion(500)).attr("d", line);
    const pointTip = d =>
      `<b>${shortName(d.reporter)}</b>, ${d.year}, ${productName(d.product)}<br>Top-three share: ${fmtPct(d.s.top3)}<br>HHI: ${fmtHhi(d.s.hhi)}<br>HHI coverage: ${fmtPct(d.s.foreignCoverage)}<br>` +
      `${d.s.top3Partners.map((p) => P[p].short).join(", ")}<br>Total imports: ${fmtBillions(d.s.total)}`;
    mg.selectAll("circle").data((d) => d.filter((p) => p.v != null), (d) => d.year).join("circle")
      .attr("r", (d) => (d.year === state.year ? 5.5 : 3.2))
      .attr("fill", (d) => (d.year === state.year ? PRODUCT_STYLE[d.product].color : "#fff"))
      .attr("stroke", (d) => PRODUCT_STYLE[d.product].color).attr("stroke-width", 2)
      .style("cursor", "pointer")
      .attr("role", "button").attr("aria-pressed", d => d.year === state.year && d.product === state.product)
      .attr("aria-label", d => `${shortName(d.reporter)}, ${productName(d.product)}, ${d.year}. Top three ${fmtPct(d.s.top3)}, HHI ${fmtHhi(d.s.hhi)}, coverage ${fmtPct(d.s.foreignCoverage)}. Select product and year.`)
      .on("mousemove", (event, d) => showTip(event, pointTip(d)))
      .on("mouseleave", hideTip)
      .on("click", (_, d) => { stopPlay(); state.year = d.year; state.product = d.product; render(); })
      .transition().duration(motion(500)).attr("cx", (d) => x(d.year)).attr("cy", (d) => y(d.v));

    const points = svg.selectAll("g.main circle");
    const slots = main.flat();
    const selected = slots.filter(d => d.v != null && d.product === state.product);
    const nearest = d3.least(selected, d => Math.abs(d.year - state.year));
    navigate(points, YEARS.length, d => d === nearest, pointTip, 0, slots);

    // End labels share one ordered column; leaders preserve the true endpoint.
    const ends = [...main, ...context].map((sr) => {
      const last = [...sr].reverse().find((d) => d.v != null);
      return last ? { product: last.product, reporter: last.reporter, year: last.year,
        v: last.v, ly: y(last.v), main: last.reporter === state.economy } : null;
    }).filter(Boolean).sort((a, b) => a.ly - b.ly);
    ends.forEach((d, i) => { d.ly = Math.max(m.top + 6, d.ly, i ? ends[i - 1].ly + (ends[i - 1].main ? 34 : 20) : 0); });
    const lastEnd = ends[ends.length - 1];
    if (lastEnd) {
      lastEnd.ly = Math.min(lastEnd.ly, height - m.bottom - (lastEnd.main ? 18 : 2));
      for (let i = ends.length - 2; i >= 0; i--) ends[i].ly = Math.min(ends[i].ly, ends[i + 1].ly - (ends[i].main ? 34 : 20));
    }
    const labelX = width - m.right + (compact ? 10 : 18);
    svg.selectAll("path.label-leader").data(ends, (d) => `${d.reporter}|${d.product}`).join("path")
      .attr("class", "label-leader").attr("fill", "none").attr("stroke", (d) => d.main ? PRODUCT_STYLE[d.product].color : "#a4adb5")
      .attr("d", (d) => `M${x(d.year)},${y(d.v)}L${labelX - 5},${d.ly - 4}`);
    svg.selectAll("g.end-label").data(ends, (d) => `${d.reporter}|${d.product}`).join((enter) => {
      const e = enter.append("g").attr("class", "end-label");
      e.append("text").attr("class", "name").attr("font-size", 13);
      e.append("text").attr("class", "val").attr("font-size", 12).attr("dy", "1.2em");
      return e;
    }).attr("transform", (d) => `translate(${labelX},${d.ly})`)
      .attr("role", d => d.main ? null : "button")
      .attr("tabindex", d => d.main ? null : 0)
      .attr("aria-label", d => d.main ? null : `Select ${shortName(d.reporter)}, ${d.year}, ${format(d.v)}`)
      .on("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          d3.select(this).dispatch("click");
          svg.node().querySelector('g.main circle[tabindex="0"]')?.focus();
        }
      })
      .on("click", (_, d) => { state.economy = d.reporter; state.partner = null; render(); })
      .call((e) => e.select(".name").style("fill", (d) => d.main ? PRODUCT_STYLE[d.product].color : "#66727c")
        .attr("font-weight", (d) => d.main ? 700 : 400)
        .text((d) => d.main ? PRODUCT_STYLE[d.product].short : `${shortName(d.reporter)}${d.year !== 2024 ? ` (${d.year})` : ""}`))
      .call((e) => e.select(".val").style("fill", (d) => PRODUCT_STYLE[d.product].color).text((d) => d.main ? `${format(d.v)} · ${d.year}` : ""));

    svg.selectAll("text.trend-title").data([0]).join("text").attr("class", "trend-title bar-title")
      .attr("x", m.left).attr("y", m.top - 4)
      .text(`${shortName(state.economy)} · ${compact ? (isHhi ? "HHI" : "Top-three share") :
        (isHhi ? "HHI of identified foreign imports" : "Top-three share of World imports")}`);

    svg.selectAll("rect.click-catcher").data([0]).join("rect").attr("class", "click-catcher")
      .attr("x", m.left).attr("y", height - m.bottom).attr("width", width - m.left - m.right).attr("height", m.bottom)
      .attr("fill", "transparent").style("cursor", "pointer")
      .on("click", (event) => {
        stopPlay();
        state.year = Math.round(x.invert(d3.pointer(event)[0]));
        render();
      });
  }

  // ---------- Render ----------
  function render() {
    d3.selectAll("#product button").classed("active", (d) => d.value === state.product);
    d3.selectAll("#measure button").classed("active", (d) => d.value === state.measure);
    d3.selectAll(".segmented button").attr("aria-pressed", function () { return this.classList.contains("active") ? "true" : "false"; });
    d3.select("#year").property("value", state.year);
    d3.select("#year-label").text(state.year);
    d3.select("#economy").property("value", state.economy);
    d3.select("#sort").property("value", state.sort);
    d3.select("#trend-metric").property("value", state.trendMetric);
    const orderNames = {hhi: "HHI, highest first", top3: "top-three share, highest first", total: "total imports, highest first", name: "name, A to Z"};
    const colOrder = document.querySelector("#column-order").value === "clustered" ? "clustered by similar import shares" : "largest total value first";
    d3.select("#matrix-order").text(`Rows follow ${orderNames[state.sort]}. Partners are ${colOrder} across 2015–2024. The grey column combines remaining partners. ${state.measure === "value" ? "Values in US$ billions." : "Shares use World imports."}`);
    const selected = slice(state.economy, state.year, state.product);
    d3.select("#selection-summary").text(available(selected)
      ? `${shortName(state.economy)}, ${state.year}: ${fmtBillions(selected.total)} · Top-three share ${fmtPct(selected.top3)} · HHI ${fmtHhi(selected.hhi)} · HHI covers ${fmtPct(selected.foreignCoverage)} of World imports (${selected.foreignCount} foreign partners).`
      : `${shortName(state.economy)}, ${state.year}: data unavailable. Concentration measures are not zero.`);
    d3.select("#trend-description").text(`${shortName(state.economy)}: solid teal = processors; dashed magenta = memory. ${d3.select("#context").property("checked") ? `Grey, directly labeled lines = other economies, ${PRODUCT_STYLE[state.product].short.toLowerCase()} only. ` : ""}${state.trendMetric === "hhi" ? "HHI axis: 0–10,000, starting at zero. Identified foreign partners only." : "Top-three share axis: 0–100%, starting at zero. Denominator: World imports."} Use left/right for years, up/down for products and Enter to select.`);
    if (state.partner != null && !D.columns[state.product].includes(state.partner)) {
      const s = slice(state.economy, state.year, state.product);
      if (!s || !s.map.has(state.partner)) state.partner = null;
    }
    hideTip();
    renderHeatmap();
    renderNetwork();
    renderTrend();
    if (window.renderRanks) window.renderRanks(state, D, reporter => {
      state.economy = reporter;
      state.partner = null;
      render();
    });
  }

  let resizeTimer;
  window.addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
  render();
})();
