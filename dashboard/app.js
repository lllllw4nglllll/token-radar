// Token Launch Radar — the page's behaviour. Reads window.RADAR from ../data.js, renders the board,
// the detail drawer, the filters and the model sandbox. Static and offline: no fetch, no import, no network.
(function () {
  'use strict';

  var R = window.RADAR;
  if (!R || !Array.isArray(R.rows)) return;

  var M = R.model;
  var DAY = 86400000;

  // ---------------------------------------------------------------- formatting

  function usd(n) {
    if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + Math.round(n);
  }
  function whole(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(n) { return (n >= 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days < 60) return days + ' days';
    if (days < 730) return Math.round(days / 30) + ' months';
    return (days / 365).toFixed(1) + ' years';
  }

  // ---------------------------------------------------------------- the sandbox state

  // The model's own defaults; the sliders move away from them and back.
  var sandbox = { growth: M.growth_weight, peerFloor: M.likelihood_floor, premium: 1 };

  // Re-price one row with the sandbox's weights, the model's formula otherwise unchanged.
  function price(row) {
    var growthPct = clamp((row.change_7d === null ? 0 : row.change_7d * 100), M.growth_floor, M.growth_cap);
    var growthMult = 1 + (growthPct / 100) * sandbox.growth;
    var likelihood = sandbox.peerFloor + (1 - sandbox.peerFloor) * row.peer;
    var premium = clamp(row.premium * sandbox.premium, M.premium_floor, M.premium_cap);
    var maturity = row.maturity;
    return Math.max(1, Math.round(row.tvl_usd * premium * likelihood * growthMult * maturity));
  }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  // ---------------------------------------------------------------- filters

  var filters = { category: '', minTvl: 0, sort: 'rank', search: '' };

  function visibleRows() {
    var q = filters.search.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (filters.category !== '' && r.category !== filters.category) return false;
      if (r.tvl_usd < filters.minTvl) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var by = {
      rank: function (a, b) { return a.rank - b.rank; },
      implied: function (a, b) { return price(b) - price(a) || a.rank - b.rank; },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      peer: function (a, b) { return b.peer - a.peer; },
      age: function (a, b) { return (b.age_days === null ? -1 : b.age_days) - (a.age_days === null ? -1 : a.age_days); },
    }[filters.sort];
    return rows.sort(by);
  }

  // ---------------------------------------------------------------- header and constants

  var byId = function (id) { return document.getElementById(id); };

  function renderHeader() {
    byId('subtitle').textContent =
      R.rows.length + ' pre-token protocols ranked · snapshot ' + R.as_of +
      ' · floor ' + usd(R.floor_usd) + ' · model ' + M.version;
    byId('model-version').textContent = M.version;
    byId('c-premium').textContent = '[' + M.premium_floor + ', ' + M.premium_cap + ']';
    byId('c-premdef').textContent = String(M.premium_default);
    byId('c-like').textContent = M.likelihood_floor + ' + ' + M.likelihood_range + ' × peer';
    byId('c-growth').textContent = '[' + M.growth_floor + '%, ' + M.growth_cap + '%]';
    byId('c-mature').textContent = String(M.maturity_floor);

    var cats = {};
    R.rows.forEach(function (r) { cats[r.category || 'Uncategorized'] = (cats[r.category || 'Uncategorized'] || 0) + 1; });
    var top = Object.keys(cats).map(function (k) { return { name: k, n: cats[k] }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 6);
    var total = R.rows.length;
    var bar = byId('mix-bar');
    var legend = byId('mix-legend');
    top.forEach(function (c, i) {
      var hue = 268 - i * 34; // purple → blue → green
      var color = 'hsl(' + hue + ' 70% ' + (58 - i * 3) + '%)';
      var seg = document.createElement('span');
      seg.style.width = (c.n / total * 100) + '%';
      seg.style.background = color;
      seg.title = c.name + ' · ' + c.n;
      bar.appendChild(seg);
      var item = document.createElement('span');
      item.innerHTML = '<i style="background:' + color + '"></i>' + esc(c.name) + ' (' + c.n + ')';
      legend.appendChild(item);
    });
  }

  function renderCategoryOptions() {
    var seen = {};
    var sel = byId('f-category');
    R.rows.forEach(function (r) { var c = r.category || 'Uncategorized'; if (!seen[c]) { seen[c] = 1; } });
    Object.keys(seen).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      sel.appendChild(o);
    });
  }

  // ---------------------------------------------------------------- the board

  var maxImplied = 1;
  R.rows.forEach(function (r) { if (price(r) > maxImplied) maxImplied = price(r); });

  function changeCell(v) {
    if (v === null) return '<span class="change flat">—</span>';
    var cls = v > 0.001 ? 'up' : v < -0.001 ? 'down' : 'flat';
    return '<span class="change ' + cls + '">' + pct(v * 100) + '</span>';
  }

  function renderTable() {
    var rows = visibleRows();
    var body = byId('rows');
    body.innerHTML = rows.map(function (r) {
      var priced = price(r);
      var width = Math.max(2, Math.sqrt(priced / maxImplied) * 100);
      var cat = r.category || 'Uncategorized';
      var list = r.chains || [];
      var chains = list.length ? list.slice(0, 3).join(', ') + (list.length > 3 ? ' +' + (list.length - 3) : '') : '—';
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num rank-cell">' + r.rank + '</td>' +
        '<td class="proto">' + esc(r.name) +
          '<span class="badge ' + (r.watchlist ? 'watch' : 'early') + '">' + (r.watchlist ? 'WATCHLIST' : 'EARLY') + '</span>' +
          '<span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td><span class="cat-chip">' + esc(cat) + '</span><span class="chains-mini">' + esc(chains) + '</span></td>' +
        '<td class="num tvl">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + changeCell(r.change_7d) + '</td>' +
        '<td class="num implied"><span class="val">' + whole(priced) + '</span>' +
          '<span class="bar" style="width:' + width.toFixed(1) + '%"></span></td>' +
        '<td class="num peer-pct">' + Math.round(r.peer * 100) + '%</td>' +
        '<td class="num prem">' + r.premium.toFixed(2) + '×</td>' +
        '</tr>';
    }).join('');
    byId('count').textContent = rows.length + ' of ' + R.rows.length + ' protocols';
    byId('empty').hidden = rows.length !== 0;
    markActive();
  }

  function markActive() {
    var slug = currentHash().slug;
    Array.prototype.forEach.call(byId('rows').children, function (tr) {
      tr.classList.toggle('active', tr.getAttribute('data-slug') === slug);
    });
  }

  function rowBySlug(slug) {
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === slug) return R.rows[i];
    return null;
  }

  // ---------------------------------------------------------------- the drawer

  function openDrawer(slug) {
    var r = rowBySlug(slug);
    if (!r) { closeDrawer(); return; }
    byId('d-name').textContent = r.name;
    byId('d-slug').textContent = r.slug;
    byId('d-rank').textContent = '#' + r.rank;
    byId('d-implied').textContent = whole(price(r));
    byId('d-tvl').textContent = usd(r.tvl_usd);
    byId('d-peer').textContent = Math.round(r.peer * 100) + '% tokenized';
    byId('d-premium').textContent = r.premium.toFixed(2) + '×';
    byId('d-likelihood').textContent = r.likelihood.toFixed(2);
    byId('d-age').textContent = ageText(r.age_days);
    byId('d-change').textContent = r.change_7d === null ? 'unreported' : pct(r.change_7d * 100);
    byId('d-category').textContent = r.category || 'Uncategorized';
    byId('d-chains').textContent = r.chains.join(' · ');
    byId('d-flag').textContent = r.watchlist
      ? 'On the snapshot watchlist: records no token and is not a wrapped or staked product of one that trades.'
      : 'Below the watchlist floor — an early protocol the radar ranks on its own record. A record of no token is not proof there is none.';
    byId('d-steps').innerHTML = r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    byId('drawer').classList.add('open');
    byId('drawer').setAttribute('aria-hidden', 'false');
    markActive();
  }

  function closeDrawer() {
    byId('drawer').classList.remove('open');
    byId('drawer').setAttribute('aria-hidden', 'true');
    markActive();
  }

  // ---------------------------------------------------------------- hash routing

  // #/<slug> opens a detail; #filter=<category> applies that filter (for screenshots).
  function currentHash() {
    var h = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    if (h.indexOf('filter=') === 0) return { filter: h.slice(7) };
    if (h.charAt(0) === '/') return { slug: h.slice(1) };
    return {};
  }

  function applyHash() {
    var h = currentHash();
    if (h.filter !== undefined) {
      filters.category = h.filter;
      byId('f-category').value = h.filter;
      closeDrawer();
      renderTable();
    } else if (h.slug) {
      openDrawer(h.slug);
    } else {
      closeDrawer();
    }
  }

  // ---------------------------------------------------------------- sandbox wiring

  function sandboxLive() {
    return sandbox.growth !== M.growth_weight || sandbox.peerFloor !== M.likelihood_floor || sandbox.premium !== 1;
  }

  function renderSandbox() {
    byId('o-growth').textContent = sandbox.growth.toFixed(2);
    byId('o-peer').textContent = sandbox.peerFloor.toFixed(2);
    byId('o-premium').textContent = sandbox.premium.toFixed(2) + '×';
    byId('s-growth').value = sandbox.growth;
    byId('s-peer').value = sandbox.peerFloor;
    byId('s-premium').value = sandbox.premium;
    var note = byId('sandbox-note');
    if (sandboxLive()) {
      note.textContent = 'Re-priced with growth weight ' + sandbox.growth.toFixed(2) +
        ', peer floor ' + sandbox.peerFloor.toFixed(2) + ', premium factor ' + sandbox.premium.toFixed(2) + '.';
      note.classList.add('live');
    } else {
      note.textContent = 'Sliders at the model\'s own defaults.';
      note.classList.remove('live');
    }
  }

  function repriceBoard() {
    maxImplied = 1;
    R.rows.forEach(function (r) { if (price(r) > maxImplied) maxImplied = price(r); });
    renderSandbox();
    renderTable();
    var h = currentHash();
    if (h.slug && rowBySlug(h.slug)) openDrawer(h.slug);
  }

  // ---------------------------------------------------------------- events

  byId('f-category').addEventListener('change', function (e) { filters.category = e.target.value; renderTable(); });
  byId('f-tvl').addEventListener('change', function (e) { filters.minTvl = Number(e.target.value) || 0; renderTable(); });
  byId('f-sort').addEventListener('change', function (e) { filters.sort = e.target.value; renderTable(); });
  byId('f-search').addEventListener('input', function (e) { filters.search = e.target.value; renderTable(); });

  byId('rows').addEventListener('click', function (e) {
    var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
    if (tr) window.location.hash = '/' + tr.getAttribute('data-slug');
  });
  byId('drawer-close').addEventListener('click', function () { window.location.hash = ''; });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') window.location.hash = ''; });

  ['s-growth', 's-peer', 's-premium'].forEach(function (id) {
    byId(id).addEventListener('input', function (e) {
      sandbox[id.slice(2)] = Number(e.target.value);
      repriceBoard();
    });
  });
  byId('s-reset').addEventListener('click', function () {
    sandbox = { growth: M.growth_weight, peerFloor: M.likelihood_floor, premium: 1 };
    repriceBoard();
  });

  window.addEventListener('hashchange', applyHash);

  // ---------------------------------------------------------------- go

  renderHeader();
  renderCategoryOptions();
  renderSandbox();
  applyHash();
  renderTable();
})();