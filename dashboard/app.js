// Token Launch Radar — dashboard.
// Renders window.RadarData (rows, live, model, as_of) with no network.
// Filters, tabs, sorting, a detail view per protocol and a model
// sandbox that recomputes every implied value live. State lives in the
// URL hash, so a view is a link and screenshots are deterministic.

(function () {
  "use strict";
  var D = window.RadarData;
  if (!D || !D.rows) return;

  var MIN_TVL = 5_000_000;
  var DEFAULTS = { size_base: 1.0, growth_weight: 0.9, maturity_floor: 0.5, chain_bonus: 0.04 };
  var MODEL = {
    size_taper: 0.35,
    size_floor: 0.25,
    growth_floor: -75,
    growth_cap: 200,
    maturity_range: 0.5,
    maturity_tau_days: 450,
    chain_cap: 5,
    unknown_age_days: 365,
  };

  // The same formula the program's model uses, so the sandbox agrees
  // with board.json at the default settings.
  function implied(row, m) {
    var size = Math.max(MODEL.size_floor, m.size_base / (1 + MODEL.size_taper * Math.log10(row.tvl_usd / MIN_TVL)));
    var g = row.change_7d === null ? 0 : Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, row.change_7d));
    var growth = 1 + (g / 100) * m.growth_weight;
    var age = row.age_days === null ? MODEL.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + MODEL.maturity_range * (1 - Math.exp(-age / MODEL.maturity_tau_days));
    var chains = 1 + m.chain_bonus * Math.min(Math.max(row.chains - 1, 0), MODEL.chain_cap);
    return { value: Math.max(1, Math.round(row.tvl_usd * size * growth * maturity * chains)), size: size, growth: growth, maturity: maturity, chains: chains };
  }

  function money(n) {
    if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
    if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
    return "$" + n;
  }
  function moneyFull(n) { return "$" + n.toLocaleString("en-US"); }
  function pct(n) {
    if (n === null || n === undefined) return "—";
    return (n >= 0 ? "+" : "") + n.toFixed(1) + "%";
  }
  function ageText(days) {
    if (days === null || days === undefined) return "age unknown";
    if (days < 30) return days + " days";
    if (days < 365) return Math.round(days / 30) + " months";
    return (days / 365).toFixed(1) + " years";
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // ---- state ------------------------------------------------------------
  var state = { q: "", cat: "", chain: "", watch: false, minTvl: 0, tab: "pre", sort: "rank", dir: 1, detail: null };
  var sandbox = { size_base: 1.0, growth_weight: 0.9, maturity_floor: 0.5, chain_bonus: 0.04 };

  function readHash() {
    var h = new URLSearchParams(location.hash.slice(1));
    state.q = h.get("q") || "";
    state.cat = h.get("cat") || "";
    state.chain = h.get("chain") || "";
    state.watch = h.get("watch") === "1";
    state.minTvl = Number(h.get("min") || 0);
    state.tab = h.get("tab") === "live" ? "live" : "pre";
    state.sort = h.get("sort") || "rank";
    state.dir = h.get("dir") === "-1" ? -1 : 1;
    state.detail = h.get("p") || null;
  }
  function writeHash() {
    var h = new URLSearchParams();
    if (state.q) h.set("q", state.q);
    if (state.cat) h.set("cat", state.cat);
    if (state.chain) h.set("chain", state.chain);
    if (state.watch) h.set("watch", "1");
    if (state.minTvl !== 0) h.set("min", String(state.minTvl));
    if (state.tab !== "pre") h.set("tab", state.tab);
    if (state.sort !== "rank") h.set("sort", state.sort);
    if (state.dir === -1) h.set("dir", "-1");
    if (state.detail) h.set("p", state.detail);
    var s = h.toString();
    history.replaceState(null, "", s ? "#" + s : location.pathname + location.search);
  }

  // ---- elements ---------------------------------------------------------
  var $ = function (id) { return document.getElementById(id); };
  var qEl = $("q"), catEl = $("category"), chainEl = $("chain"), minEl = $("minTvl"),
      watchEl = $("watchOnly"), tabPre = $("tabPre"), tabLive = $("tabLive"),
      headRow = $("headRow"), body = $("body"), hint = $("hint"), foot = $("foot"),
      dlg = $("detail");

  // ---- facts ------------------------------------------------------------
  var watchCount = D.rows.filter(function (r) { return r.watchlist; }).length;
  var totalImplied = D.rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  $("asOf").textContent = D.as_of;
  $("facts").innerHTML =
    "<div class='fact'><b>" + D.rows.length + "</b><span>pre-token protocols ranked</span></div>" +
    "<div class='fact'><b>" + watchCount + "</b><span>of the watchlist's 40 covered</span></div>" +
    "<div class='fact'><b>" + money(D.rows[0].implied_value_usd) + "</b><span>top implied value · " + esc(D.rows[0].name) + "</span></div>" +
    "<div class='fact'><b>" + money(totalImplied) + "</b><span>implied value across the board</span></div>";

  // ---- filter options ---------------------------------------------------
  var cats = Array.from(new Set(D.rows.map(function (r) { return r.category; }))).sort();
  cats.forEach(function (c) {
    var o = document.createElement("option");
    o.value = c; o.textContent = c;
    catEl.appendChild(o);
  });
  // Chain filter: data.js carries a chain count per row, so the filter
  // works on count bands.
  [["1", "1 chain"], ["2-3", "2–3 chains"], ["4-9", "4–9 chains"], ["10+", "10+ chains"]].forEach(function (pair) {
    var o = document.createElement("option");
    o.value = pair[0]; o.textContent = pair[1];
    chainEl.appendChild(o);
  });
  function chainBand(n) {
    if (n <= 1) return "1";
    if (n <= 3) return "2-3";
    if (n <= 9) return "4-9";
    return "10+";
  }

  // ---- filtering + sorting ----------------------------------------------
  function sandboxActive() {
    return sandbox.size_base !== DEFAULTS.size_base || sandbox.growth_weight !== DEFAULTS.growth_weight ||
      sandbox.maturity_floor !== DEFAULTS.maturity_floor || sandbox.chain_bonus !== DEFAULTS.chain_bonus;
  }

  function currentRows() {
    var rows = D.rows.map(function (r) {
      var calc = implied(r, sandbox);
      return { row: r, value: calc.value, calc: calc };
    });
    if (sandboxActive()) {
      rows.sort(function (a, b) { return b.value - a.value || (a.row.slug < b.row.slug ? -1 : 1); });
      rows.forEach(function (x, i) { x.rank = i + 1; });
    } else {
      rows.forEach(function (x) { x.rank = x.row.rank; });
    }
    return rows;
  }

  function filteredPre() {
    var q = state.q.trim().toLowerCase();
    return currentRows().filter(function (x) {
      var r = x.row;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && chainBand(r.chains) !== state.chain) return false;
      if (state.watch && !r.watchlist) return false;
      if (r.tvl_usd < state.minTvl) return false;
      return true;
    });
  }

  function filteredLive() {
    var q = state.q.trim().toLowerCase();
    return D.live.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && chainBand(r.chains) !== state.chain) return false;
      if (r.tvl_usd < state.minTvl) return false;
      return true;
    });
  }

  var COLUMNS_PRE = [
    { key: "rank", label: "#", num: true },
    { key: "name", label: "Protocol", num: false },
    { key: "category", label: "Category", num: false },
    { key: "tvl", label: "TVL", num: true },
    { key: "change", label: "7d", num: true },
    { key: "chains", label: "Chains", num: true },
    { key: "value", label: "Implied value", num: true },
  ];
  var COLUMNS_LIVE = [
    { key: "rank", label: "#", num: true },
    { key: "name", label: "Protocol", num: false },
    { key: "category", label: "Category", num: false },
    { key: "tvl", label: "TVL", num: true },
    { key: "change", label: "7d", num: true },
    { key: "chains", label: "Chains", num: true },
    { key: "mcap", label: "Market cap", num: true },
  ];

  function sortValuePre(x, key) {
    var r = x.row;
    switch (key) {
      case "rank": return x.rank;
      case "name": return r.name.toLowerCase();
      case "category": return r.category.toLowerCase();
      case "tvl": return r.tvl_usd;
      case "change": return r.change_7d === null ? -Infinity : r.change_7d;
      case "chains": return r.chains;
      case "value": return x.value;
    }
    return 0;
  }
  function sortValueLive(r, key) {
    switch (key) {
      case "name": return r.name.toLowerCase();
      case "category": return r.category.toLowerCase();
      case "tvl": return r.tvl_usd;
      case "change": return r.change_7d === null ? -Infinity : r.change_7d;
      case "chains": return r.chains;
      case "mcap": return r.mcap_usd;
    }
    return 0;
  }

  function render() {
    var isLive = state.tab === "live";
    var cols = isLive ? COLUMNS_LIVE : COLUMNS_PRE;
    headRow.innerHTML = cols.map(function (c) {
      var arrow = state.sort === c.key ? (state.dir === 1 ? " ▲" : " ▼") : "";
      return "<th class='sortable" + (c.num ? " num" : "") + "' data-key='" + c.key + "'>" + c.label +
        (arrow ? "<span class='arrow'>" + arrow + "</span>" : "") + "</th>";
    }).join("");

    var html = "";
    if (isLive) {
      var live = filteredLive().slice();
      live.forEach(function (r, i) { r._rank = i + 1; });
      var key = state.sort === "rank" || state.sort === "value" ? "mcap" : state.sort;
      live.sort(function (a, b) {
        var av = sortValueLive(a, key), bv = sortValueLive(b, key);
        return (av < bv ? -1 : av > bv ? 1 : 0) * state.dir;
      });
      html = live.map(function (r) {
        return "<tr data-slug='" + esc(r.slug) + "' data-live='1'>" +
          "<td class='rank'>" + r._rank + "</td>" +
          "<td class='name'>" + esc(r.name) + "<small>" + esc(r.slug) + "</small></td>" +
          "<td class='cat'>" + esc(r.category) + "</td>" +
          "<td class='num'>" + money(r.tvl_usd) + "</td>" +
          "<td class='num " + (r.change_7d === null ? "flat" : r.change_7d >= 0 ? "up" : "down") + "'>" + pct(r.change_7d) + "</td>" +
          "<td class='num'>" + r.chains + "</td>" +
          "<td class='num value'>" + money(r.mcap_usd) + "</td></tr>";
      }).join("");
      hint.textContent = live.length + " of the largest protocols that already trade, by market cap. These are not on the pre-token board — their token is live.";
      foot.textContent = "Live view · top " + D.live.length + " by market cap · snapshot " + D.as_of + ".";
    } else {
      var rows = filteredPre();
      var sk = state.sort;
      rows.sort(function (a, b) {
        var av = sortValuePre(a, sk), bv = sortValuePre(b, sk);
        return (av < bv ? -1 : av > bv ? 1 : 0) * state.dir;
      });
      html = rows.map(function (x) {
        var r = x.row;
        var badge = r.watchlist ? "<span class='badge'>Watchlist</span>" : "";
        return "<tr data-slug='" + esc(r.slug) + "'>" +
          "<td class='rank'>" + x.rank + "</td>" +
          "<td class='name'>" + esc(r.name) + badge + "<small>" + esc(r.slug) + "</small></td>" +
          "<td class='cat'>" + esc(r.category) + "</td>" +
          "<td class='num'>" + money(r.tvl_usd) + "</td>" +
          "<td class='num " + (r.change_7d === null ? "flat" : r.change_7d >= 0 ? "up" : "down") + "'>" + pct(r.change_7d) + "</td>" +
          "<td class='num'>" + r.chains + "</td>" +
          "<td class='num value'>" + money(x.value) + "</td></tr>";
      }).join("");
      hint.textContent = rows.length + " pre-token protocols" +
        (sandboxActive() ? " · sandbox model active — values recomputed, ranks re-run" : "") +
        (state.watch ? " · watchlist only" : "") + ". Click a row for the model breakdown and farm plan.";
      foot.textContent = "Board · " + D.rows.length + " rows · model " + D.model + " · snapshot " + D.as_of +
        " · implied values are a model, not a price.";
    }
    body.innerHTML = html || "<tr><td colspan='7' style='color:var(--muted);padding:22px'>No protocols match these filters.</td></tr>";
    tabPre.setAttribute("aria-selected", state.tab === "pre" ? "true" : "false");
    tabLive.setAttribute("aria-selected", state.tab === "live" ? "true" : "false");
    $("countPre").textContent = "(" + D.rows.length + ")";
    $("countLive").textContent = "(" + D.live.length + ")";
  }

  // ---- detail -----------------------------------------------------------
  function openDetail(slug, isLive) {
    var r, x = null;
    if (isLive) {
      r = D.live.find(function (v) { return v.slug === slug; });
      if (!r) return;
      $("dName").textContent = r.name;
      $("dMeta").textContent = r.category + " · TVL " + money(r.tvl_usd) + " · " + r.chains + " chain" + (r.chains === 1 ? "" : "s") + " · already trading";
      $("dBody").innerHTML =
        "<h3>Why it is not on the board</h3>" +
        "<p>This protocol already trades. Its market cap is <b>" + moneyFull(r.mcap_usd) + "</b> against <b>" + money(r.tvl_usd) + "</b> of TVL — a market-cap-to-TVL ratio of <b>" + (r.mcap_usd / r.tvl_usd).toFixed(2) + "</b>. The board ranks protocols with no token on record; this one is shown here so the two sides can be compared.</p>" +
        "<h3>Snapshot facts</h3>" +
        "<p>Seven-day change <b>" + pct(r.change_7d) + "</b> · category <b>" + esc(r.category) + "</b> · snapshot <b>" + D.as_of + "</b>.</p>" +
        "<p>No farm plan: there is nothing to farm here — the token is already live.</p>";
    } else {
      var found = currentRows().find(function (v) { return v.row.slug === slug; });
      if (!found) return;
      x = found; r = x.row;
      var c = x.calc;
      $("dName").textContent = r.name;
      $("dMeta").textContent = "Rank #" + x.rank + " · " + r.category + " · TVL " + money(r.tvl_usd) + " · " + ageText(r.age_days) + " on record · " + r.chains + " chain" + (r.chains === 1 ? "" : "s") + (r.watchlist ? " · on the watchlist" : "");
      var drivers = [];
      if (c.size >= 0.9) drivers.push("a near-full size multiplier on a small TVL");
      else if (c.size <= 0.55) drivers.push("a tapered size multiplier on a very large TVL");
      if (c.growth >= 1.2) drivers.push("a strong seven-day run (" + pct(r.change_7d) + ")");
      else if (c.growth <= 0.85) drivers.push("a weak seven-day run (" + pct(r.change_7d) + ")");
      if (c.maturity >= 0.9) drivers.push("a long time on record with no token");
      else if (c.maturity <= 0.6) drivers.push("a short time on record");
      if (c.chains >= 1.12) drivers.push("reach across " + r.chains + " chains");
      var why = drivers.length ? drivers.join("; ") + "." : "a balance of size, growth, age and reach.";
      $("dBody").innerHTML =
        "<h3>Why this rank</h3>" +
        "<p>#" + x.rank + " of " + D.rows.length + " because of " + why + "</p>" +
        "<h3>Model breakdown</h3>" +
        "<div class='math'>" + moneyFull(r.tvl_usd) + " TVL\n" +
        "× " + c.size.toFixed(3) + " size (log taper, small protocols near 1.00, giants near 0.25)\n" +
        "× " + c.growth.toFixed(3) + " growth (" + pct(r.change_7d) + " in seven days, weight " + sandbox.growth_weight.toFixed(2) + ")\n" +
        "× " + c.maturity.toFixed(3) + " maturity (" + ageText(r.age_days) + " on record)\n" +
        "× " + c.chains.toFixed(3) + " chains (" + r.chains + " chain" + (r.chains === 1 ? "" : "s") + ")\n" +
        "= " + moneyFull(x.value) + " implied value</div>" +
        "<p>Implied value is a model, not a price. Nothing here is financial advice, and this protocol has not announced a token.</p>" +
        "<h3>Farm plan — seven steps</h3>" +
        "<ol class='farm'>" + r.farm_steps.map(function (s) { return "<li>" + esc(s) + "</li>"; }).join("") + "</ol>";
    }
    state.detail = slug;
    writeHash();
    if (!dlg.open) dlg.showModal();
  }

  function closeDetail() {
    state.detail = null;
    writeHash();
    if (dlg.open) dlg.close();
  }

  // ---- sandbox ----------------------------------------------------------
  var SLIDERS = [
    { key: "size_base", label: "Size base — what a $5M protocol launches at", min: 0.5, max: 1.2, step: 0.05 },
    { key: "growth_weight", label: "Growth weight — how much a hot week counts", min: 0, max: 1.5, step: 0.05 },
    { key: "maturity_floor", label: "Maturity floor — what a new protocol is worth", min: 0.3, max: 0.7, step: 0.05 },
    { key: "chain_bonus", label: "Chain bonus — per extra chain, up to five", min: 0, max: 0.08, step: 0.01 },
  ];
  var slidersEl = $("sliders");
  SLIDERS.forEach(function (s) {
    var div = document.createElement("div");
    div.className = "slider";
    div.innerHTML = "<label><span>" + s.label + "</span><output id='out-" + s.key + "'>" + sandbox[s.key].toFixed(2) + "</output></label>" +
      "<input type='range' id='sl-" + s.key + "' min='" + s.min + "' max='" + s.max + "' step='" + s.step + "' value='" + sandbox[s.key] + "'>";
    slidersEl.appendChild(div);
    div.querySelector("input").addEventListener("input", function (e) {
      sandbox[s.key] = Number(e.target.value);
      $( "out-" + s.key).textContent = sandbox[s.key].toFixed(2);
      updateSandboxNote();
      render();
    });
  });
  function updateSandboxNote() {
    $("sandboxNote").textContent = sandboxActive()
      ? "Sandbox active: size base " + sandbox.size_base.toFixed(2) + " · growth weight " + sandbox.growth_weight.toFixed(2) +
        " · maturity floor " + sandbox.maturity_floor.toFixed(2) + " · chain bonus " + sandbox.chain_bonus.toFixed(2) +
        " — the board above is recomputed with these settings. The shipped board.json keeps the defaults."
      : "Defaults: size base 1.00 · growth weight 0.90 · maturity floor 0.50 · chain bonus 0.04";
  }
  $("resetModel").addEventListener("click", function () {
    sandbox = { size_base: DEFAULTS.size_base, growth_weight: DEFAULTS.growth_weight, maturity_floor: DEFAULTS.maturity_floor, chain_bonus: DEFAULTS.chain_bonus };
    SLIDERS.forEach(function (s) {
      $("sl-" + s.key).value = sandbox[s.key];
      $("out-" + s.key).textContent = sandbox[s.key].toFixed(2);
    });
    updateSandboxNote();
    render();
  });

  // ---- events -----------------------------------------------------------
  qEl.addEventListener("input", function () { state.q = qEl.value; writeHash(); render(); });
  catEl.addEventListener("change", function () { state.cat = catEl.value; writeHash(); render(); });
  chainEl.addEventListener("change", function () { state.chain = chainEl.value; writeHash(); render(); });
  minEl.addEventListener("change", function () { state.minTvl = Number(minEl.value); writeHash(); render(); });
  watchEl.addEventListener("change", function () { state.watch = watchEl.checked; writeHash(); render(); });
  tabPre.addEventListener("click", function () { state.tab = "pre"; state.sort = "rank"; state.dir = 1; writeHash(); render(); });
  tabLive.addEventListener("click", function () { state.tab = "live"; state.sort = "rank"; state.dir = 1; writeHash(); render(); });
  headRow.addEventListener("click", function (e) {
    var th = e.target.closest("th");
    if (!th) return;
    var key = th.getAttribute("data-key");
    if (state.sort === key) state.dir = -state.dir;
    else { state.sort = key; state.dir = key === "name" || key === "category" ? 1 : -1; }
    writeHash();
    render();
  });
  body.addEventListener("click", function (e) {
    var tr = e.target.closest("tr[data-slug]");
    if (!tr) return;
    openDetail(tr.getAttribute("data-slug"), tr.getAttribute("data-live") === "1");
  });
  $("dClose").addEventListener("click", closeDetail);
  dlg.addEventListener("click", function (e) { if (e.target === dlg) closeDetail(); });
  dlg.addEventListener("close", function () { if (state.detail) { state.detail = null; writeHash(); } });
  window.addEventListener("hashchange", function () {
    readHash(); syncControls(); render();
    if (state.detail) { if (!dlg.open) openDetail(state.detail, state.tab === "live"); }
    else if (dlg.open) dlg.close();
  });

  function syncControls() {
    qEl.value = state.q;
    catEl.value = state.cat;
    chainEl.value = state.chain;
    minEl.value = String(state.minTvl);
    watchEl.checked = state.watch;
  }

  // ---- init -------------------------------------------------------------
  readHash();
  syncControls();
  updateSandboxNote();
  render();
  if (state.detail) {
    var isLiveDetail = state.tab === "live";
    openDetail(state.detail, isLiveDetail);
  }
})();
