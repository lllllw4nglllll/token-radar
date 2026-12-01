const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const fmt$ = (n) => {
  if (n >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + n;
};
const fmtN = (n) => n.toLocaleString('en-US');
const MODEL = R.model;

$('sub').textContent = R.rows.length + ' pre-token protocols ranked · snapshot ' + R.as_of + ' · floor $' + fmtN(R.floor_usd) + ' · model ' + R.model_version;
$('modelBox').innerHTML =
  '<b>implied = tvl × premium × likelihood × growth × maturity</b><br>' +
  'premium ' + MODEL.premium_floor + '–' + MODEL.premium_cap + ' (median mcap/tvl of live peers)<br>' +
  'likelihood ' + MODEL.peer_floor + ' + ' + MODEL.peer_span + ' × peer tokenized<br>' +
  'growth ±' + MODEL.growth_cap + '% × ' + MODEL.growth_weight + ' · maturity ' + MODEL.maturity_floor + '–' + (MODEL.maturity_floor + MODEL.maturity_range) + '<br>' +
  '<span>watchlist ' + R.watchlist_size + ' · early rows ' + R.early_size + ' · live set ' + R.live_size + '</span>';

const mix = {};
for (const r of R.rows) {
  const k = r.category || '(uncategorised)';
  mix[k] = (mix[k] || 0) + 1;
}
const mixTop = Object.entries(mix).sort((a, b) => b[1] - a[1]).slice(0, 10);
const maxMix = mixTop[0][1];
$('mix').innerHTML = mixTop.map(([k, v]) =>
  '<span class="bar"><i style="height:' + Math.round(34 * v / maxMix) + 'px" title="' + k + '"></i><span>' + k.slice(0, 12) + '</span></span>'
).join('');

const cats = [...new Set(R.rows.map((r) => r.category || '(uncategorised)'))].sort();
for (const c of cats) $('cat').insertAdjacentHTML('beforeend', '<option>' + c + '</option>');

function route() {
  const h = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (!h) { $('detail').hidden = true; mark(null); return; }
  if (h.startsWith('filter=')) { $('cat').value = h.slice(7); apply(); return; }
  if (R.rows.some((r) => r.slug === h)) open(h);
}

function apply() {
  const cat = $('cat').value;
  const min = Number($('min').value);
  const q = $('q').value.trim().toLowerCase();
  const by = $('sort').value;
  let rows = R.rows.filter((r) =>
    (!cat || (r.category || '(uncategorised)') === cat) &&
    r.tvl_usd >= min &&
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)));
  if (by === 'implied') rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd);
  else if (by === 'tvl') rows.sort((a, b) => b.tvl_usd - a.tvl_usd);
  else if (by === 'peer') rows.sort((a, b) => b.peer - a.peer);
  else if (by === 'age') rows.sort((a, b) => (a.age_days ?? 9e6) - (b.age_days ?? 9e6));
  else rows.sort((a, b) => a.rank - b.rank);
  const maxImp = Math.max(...R.rows.map((r) => r.implied_value_usd));
  $('body').innerHTML = rows.map((r) => {
    const ch = (r.chains || []).slice(0, 3).map((c) => '<span class="chip">' + c + '</span>').join(' ');
    return '<tr data-slug="' + r.slug + '">' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td class="name">' + r.name + '<em>' + r.slug + '</em></td>' +
      '<td class="cat">' + (r.category || '—') + '<br>' + ch + '</td>' +
      '<td class="num">' + fmt$(r.tvl_usd) + '</td>' +
      '<td class="num">' + (r.change_7d === null ? '—' : (r.change_7d > 0 ? '+' : '') + (r.change_7d * 100).toFixed(1) + '%') + '</td>' +
      '<td class="num imp">' + fmt$(r.implied_value_usd) + '<i class="mini" style="width:' + Math.max(2, Math.round(46 * r.implied_value_usd / maxImp)) + 'px"></i></td>' +
      '<td class="num">' + (r.peer * 100).toFixed(0) + '%</td>' +
      '<td class="num">' + r.premium.toFixed(2) + '×</td>' +
      '</tr>';
  }).join('');
  $('count').textContent = rows.length + ' of ' + R.rows.length + ' rows';
}

function mark(slug) {
  for (const tr of document.querySelectorAll('#body tr')) tr.classList.toggle('on', tr.dataset.slug === slug);
}

function open(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  if (!r) return;
  const age = r.age_days === null ? 'not recorded' : r.age_days + ' days';
  $('detailBody').innerHTML =
    '<h3>' + r.name + '</h3><div class="slug">' + r.slug + ' · rank ' + r.rank + '</div>' +
    '<div class="kv">' +
    '<div><b>' + fmt$(r.implied_value_usd) + '</b><small>implied launch value</small></div>' +
    '<div><b>' + fmt$(r.tvl_usd) + '</b><small>TVL, snapshot</small></div>' +
    '<div><b>' + (r.peer * 100).toFixed(1) + '%</b><small>peers in this category already tokenized</small></div>' +
    '<div><b>' + r.premium.toFixed(2) + '×</b><small>category launch premium</small></div>' +
    '<div><b>' + r.likelihood.toFixed(2) + '</b><small>launch likelihood</small></div>' +
    '<div><b>' + age + '</b><small>on DefiLlama since</small></div>' +
    '</div>' +
    '<h4>Category</h4><p class="hint">' + (r.category || 'none recorded') + ' · chains: ' + ((r.chains || []).join(', ') || 'not recorded') + '</p>' +
    '<h4>How to farm it</h4><ol class="steps">' + r.farm_steps.map((s) => '<li>' + s + '</li>').join('') + '</ol>' +
    '<p class="note">Implied value is this entry\'s own claim, not a price make.fun makes. A protocol that records no token may still have one the snapshot does not carry.</p>';
  $('detail').hidden = false;
  mark(slug);
  history.replaceState(null, '', '#/' + r.slug);
}

$('close').addEventListener('click', () => { $('detail').hidden = true; history.replaceState(null, '', ''); mark(null); });
document.querySelector('#body').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-slug]');
  if (tr) open(tr.dataset.slug);
});
for (const id of ['cat', 'min', 'sort', 'q']) $(id).addEventListener('input', apply);

function sandbox() {
  const gw = Number($('gw').value) / 100;
  const pf = Number($('pf').value) / 100;
  const pmf = Number($('pmf').value) / 100;
  $('gwv').textContent = gw.toFixed(2);
  $('pfv').textContent = pf.toFixed(2);
  $('pmfv').textContent = pmf.toFixed(2) + '×';
  const recalc = new Map();
  for (const r of R.rows) {
    const g = 1 + (Math.max(-60, Math.min(120, (r.change_7d === null ? 0 : r.change_7d * 100))) / 100) * gw;
    const a = r.age_days ?? MODEL.unknown_age_days;
    const m = 0.5 + Math.min(a, 1095) / 1095 * 0.5;
    const prem = Math.max(MODEL.premium_floor, Math.min(MODEL.premium_cap, r.premium * pmf));
    const lik = pf + (1 - pf) * r.peer;
    recalc.set(r.slug, Math.max(1, Math.round(r.tvl_usd * prem * lik * g * m)));
  }
  for (const tr of document.querySelectorAll('#body tr')) {
    const cell = tr.querySelector('td.imp');
    if (cell && recalc.has(tr.dataset.slug)) cell.firstChild.nodeValue = fmt$(recalc.get(tr.dataset.slug));
  }
}
for (const id of ['gw', 'pf', 'pmf']) $(id).addEventListener('input', sandbox);

window.addEventListener('hashchange', route);
route();
apply();
sandbox();
