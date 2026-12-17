// Compare the same importer within one year and product using unrounded shares.
(function () {
  const byId = id => document.getElementById(id);
  const select = byId("rank-reporter");
  const table = byId("ranks").querySelector("table");
  byId("reset").addEventListener("click", () => { byId("ranks").open = false; });

  window.renderRanks = function (state, data, selectEconomy) {
    const name = r => data.partners[data.reporterIds[r]].short;
    if (!select.options.length) {
      for (const r of data.meta.reporters) select.add(new Option(name(r), r));
    }
    select.value = state.economy;
    select.onchange = () => selectEconomy(select.value);
    const rows = [];
    for (const r of data.meta.reporters) {
      const s = data.slices[[r, state.year, state.product].join("|")];
      if (s?.status !== "available" || s.hhi == null || !s.foreignCoverage) continue;
      rows.push({r, world:s.top3, foreign:100 * s.top3 / s.foreignCoverage,
                 hhi:s.hhi, coverage:s.foreignCoverage});
    }
    const product = data.meta.products.find(p => p.code === state.product).name;
    byId("rank-group").textContent = product + " · " + state.year + " · " + rows.length +
      " reporting economies · 1 = most concentrated";
    const s = rows.find(x => x.r === state.economy);
    table.hidden = !s;
    if (!s) {
      byId("rank-preview").textContent = name(state.economy) + " · unavailable";
      byId("rank-change").textContent = "No rank for this year.";
      byId("rank-explanation").textContent = "Choose another importer or year. Missing observations are excluded from every ranking.";
      return;
    }
    const rank = key => 1 + rows.filter(x => x[key] > s[key]).length;
    const world = rank("world"), foreign = rank("foreign"), hhi = rank("hhi");
    byId("rank-preview").textContent = name(s.r) + " · Top three (World) #" + world + " · HHI #" + hhi;
    const body = table.tBodies[0];
    body.replaceChildren();
    for (const [metric, value, position] of [
      ["Top three / World", s.world.toFixed(2) + "%", world],
      ["Top three / identified foreign", s.foreign.toFixed(2) + "%", foreign],
      ["HHI (identified foreign partners)", Math.round(s.hhi).toLocaleString("en-US"), hhi]
    ]) {
      const row = body.insertRow();
      const header = document.createElement("th");
      header.scope = "row";
      header.textContent = metric;
      row.append(header);
      row.insertCell().textContent = value;
      row.insertCell().textContent = "#" + position;
    }
    byId("rank-change").textContent = name(s.r) + (world === foreign ?
      " stays at #" + world : " moves from #" + world + " to #" + foreign) + " when the denominator changes.";
    byId("rank-explanation").textContent = "The same three partners account for " + s.world.toFixed(2) +
      "% of total imports and " + s.foreign.toFixed(2) + "% of identified foreign imports. The latter cover " +
      s.coverage.toFixed(2) + "% of the total after excluding own and unspecified trade. HHI uses all identified foreign partners. Ranks use unrounded values.";
  };
})();
