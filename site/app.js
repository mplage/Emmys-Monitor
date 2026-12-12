(function () {
'use strict';
const $ = id => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const DAY = 864e5;

// ---------- helpers ----------
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const k in props || {}) {
    const v = props[k];
    if (v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter(k => k != null));
  return n;
}
function svg(tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
};
const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const num = (v, dp) => v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
const isoMs = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const dayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const stampFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
const plain = t => String(t).replace(/^~/, '');

function level(v, i) {
  if (v == null) return 'n/a';
  const s = num(v, i.dp);
  return i.unit === 'yield' ? s + '%' : i.unit === 'bp' ? s + ' bp' : s;
}
function change(v, unit) {
  if (v == null) return { t: 'n/a', c: 'na' };
  const rate = unit === 'yield' || unit === 'bp';
  const dp = rate ? 0 : 2;
  let r = +v.toFixed(dp); if (r === 0) r = 0;
  const sign = r > 0 ? '+' : r < 0 ? '−' : '';
  const t = sign + num(Math.abs(r), dp) + (unit === 'price' ? '%' : rate ? ' bp' : '');
  const arrow = r > 0 ? '▲' : r < 0 ? '▼' : '';
  // A rise in yields, spreads or VIX is not simply good or bad, so those stay neutral.
  const c = unit === 'price' ? (r > 0 ? 'up' : r < 0 ? 'down' : '') : '';
  return { t, c, arrow };
}
function refreshed(node, iso, extra) {
  const d = new Date(plain(iso));
  const h = (Date.now() - d) / 36e5;
  node.replaceChildren('Last updated ' + stampFmt.format(d) + '. ' + (extra || ''));
  if (h > 72) node.append(' ', el('span', { class: 'warn', text: 'Data is ' + Math.floor(h / 24) + ' days old' }));
}

// ---------- tabs ----------
const TABS = ['markets', 'headlines', 'careers'];
function showTab(name, focus) {
  TABS.forEach(t => {
    const on = t === name, b = $('tab-' + t);
    $('panel-' + t).hidden = !on;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
    if (on && !focus) window.scrollTo(0, 0);
  });
  if (name === 'markets') drawCurve();
}
function route() {
  const [tab, id] = location.hash.slice(1).split('/');
  showTab(TABS.includes(tab) ? tab : 'markets');
  if (tab === 'markets' && id && byId[id] && byId[id].last != null) openChart(id);
  else if ($('chart').open) $('chart').close();
}
TABS.forEach((t, i) => {
  $('tab-' + t).addEventListener('click', () => { location.hash = t; });
  $('tab-' + t).addEventListener('keydown', e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TABS[(i + step + TABS.length) % TABS.length];
    location.hash = next;
    showTab(next, true);
  });
});

// ---------- markets ----------
const M = window.MARKETS, byId = {};
if (M) M.groups.forEach(g => g.items.forEach(i => { i.group = g.name; byId[i.id] = i; }));

function spark(values) {
  const w = 84, h = 22, s = svg('svg', { width: w, height: h, class: 'spark', 'aria-hidden': 'true' });
  if (!values || values.length < 2) return s;
  const lo = Math.min(...values), hi = Math.max(...values), r = hi - lo || 1;
  const x = i => 3 + i / (values.length - 1) * (w - 8), y = v => h - 4 - (v - lo) / r * (h - 8);
  s.append(svg('path', { d: 'M' + values.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('L'), fill: 'none', stroke: 'var(--ink2)', 'stroke-width': 1.25, 'stroke-linejoin': 'round' }));
  s.append(svg('circle', { cx: x(values.length - 1), cy: y(values[values.length - 1]), r: 2.5, fill: 'var(--s1)' }));
  return s;
}
function changeCell(v, unit, label) {
  const c = change(v, unit);
  const td = el('td', { class: c.c, 'data-l': label, role: 'cell' });
  if (c.arrow) td.append(el('span', { 'aria-hidden': 'true', text: c.arrow + ' ' }));
  td.append(c.t);
  return td;
}
function row(i) {
  const live = i.last != null;
  const notes = [];
  if (i.note) notes.push(i.note);
  if (i.active) notes.push('later contract quoted at ' + num(i.active.price, i.dp));
  if (!live) notes.push(/key/i.test(i.reason || '') ? 'source not connected' : 'source unavailable');
  const name = el('td', { class: 'name', role: 'cell' },
    live ? el('button', { type: 'button', text: i.name, 'aria-label': i.name + ', open chart' }) : el('span', { text: i.name }),
    i.stale && live ? el('span', { class: 'warn', text: 'Stale', title: 'Last updated ' + stampFmt.format(new Date(plain(i.updated))) }) : null,
    notes.length ? el('small', { text: notes.join(', ') }) : null);
  const tr = el('tr', { class: live ? 'live' : '', role: 'row' }, name,
    el('td', { class: 'last', role: 'cell', text: level(i.last, i) }),
    changeCell(i.d1, i.unit, 'Day'), changeCell(i.d5, i.unit, '5D'), changeCell(i.d30, i.unit, '30D'), changeCell(i.d90, i.unit, '90D'),
    el('td', { class: 'sp', role: 'cell' }, spark(i.spark)),
    el('td', { class: 'date', role: 'cell', text: i.asOf ? dayFmt.format(isoMs(i.asOf)) : '' }));
  if (live) tr.addEventListener('click', () => { location.hash = 'markets/' + i.id; });
  return tr;
}
function renderMarkets() {
  if (!M) { $('markets-meta').textContent = 'Market data has not been generated yet. Run update.ps1.'; return; }
  refreshed($('markets-meta'), M.generated, 'Delayed or end of day. Select any row for its chart.');
  const cols = [el('div', { class: 'col' }), el('div', { class: 'col' })];
  M.groups.forEach((g, n) => {
    const body = el('tbody', { role: 'rowgroup' });
    let sub = null;
    g.items.forEach(i => {
      if (i.sub && i.sub !== sub) { body.append(el('tr', { class: 'subhead' }, el('td', { colspan: 8, text: i.sub }))); sub = i.sub; }
      body.append(row(i));
    });
    const head = ['', 'Last', 'Day', '5D', '30D', '90D', '90-day trend', 'As of'].map((h, k) => el('th', { scope: 'col', text: h || 'Instrument', role: 'columnheader' }));
    const table = el('table', { class: 'mkt', role: 'table', 'aria-label': g.name }, el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...head)), body);
    cols[n === 0 || n === 2 ? 0 : 1].append(el('div', { class: 'card' }, el('h2', { text: g.name }), table));
  });
  $('groups').replaceChildren(...cols);
}

// ---------- chart drawing ----------
function ticks(lo, hi, n) {
  const span = hi - lo || 1, raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toFixed(10));
  return { out, dp: Math.max(0, Math.min(5, -Math.floor(Math.log10(step) + 1e-9) + (/25/.test(String(step)) && step < 10 && step !== 25 ? 1 : 0))) };
}
function timeTicks(a, b, width) {
  const days = (b - a) / DAY, want = Math.max(3, Math.floor(width / 95)), out = [];
  if (days <= 45) {
    const step = Math.max(1, Math.ceil(days / want / 7)) * 7;
    const d = new Date(a); d.setUTCDate(d.getUTCDate() + (8 - d.getUTCDay()) % 7);
    for (let t = +d; t <= b; t += step * DAY) out.push([t, dayFmt.format(t)]);
  } else {
    const months = days / 30.4, step = [1, 2, 3, 6, 12].find(s => months / s <= want + 0.5) || 12;
    const d = new Date(a); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1);
    while (d.getUTCMonth() % step) d.setUTCMonth(d.getUTCMonth() + 1);
    const f = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    for (; +d <= b; d.setUTCMonth(d.getUTCMonth() + step)) out.push([+d, f.format(d)]);
  }
  return out;
}
function tooltip(host) {
  const t = el('div', { class: 'tip', hidden: '' });
  host.append(t);
  return {
    show(x, y, title, rows) {
      t.replaceChildren(el('div', { class: 'd', text: title }), ...rows.map(r => {
        const key = el('i'); key.style.background = r.color;
        return el('div', {}, key, el('b', { text: r.value }), el('span', { text: r.name }));
      }));
      t.hidden = false;
      const w = t.offsetWidth, W = host.clientWidth;
      t.style.left = Math.max(0, x + 14 + w > W ? x - w - 14 : x + 14) + 'px';
      t.style.top = Math.max(0, y) + 'px';
    },
    hide() { t.hidden = true; }
  };
}

// ---------- history chart ----------
const RANGES = { '1M': 1, '3M': 3, '6M': 6, 'YTD': 'ytd', '1Y': 12, '5Y': 60 };
const chart = { slots: [], range: '1Y', table: false, opener: null, model: null };
const loading = {};
function history(id) {
  if (window.HIST && window.HIST[id]) return Promise.resolve(parse(id));
  return loading[id] = loading[id] || new Promise((ok, no) => {
    const s = el('script', { src: 'data/hist/' + encodeURIComponent(id) + '.js' });
    s.onload = () => ok(parse(id));
    s.onerror = () => { delete loading[id]; no(new Error('History unavailable')); };
    document.head.append(s);
  });
}
const parsed = {};
function parse(id) {
  if (!parsed[id]) {
    const h = window.HIST[id];
    parsed[id] = h.d.map((d, i) => [Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100), h.v[i]]);
  }
  return parsed[id];
}
function openChart(id) {
  const same = $('chart').open && chart.slots[0] === id;
  if (same) return;
  chart.slots = [id]; chart.table = false;
  if (!$('chart').open) { chart.opener = document.activeElement; $('chart').showModal(); }
  drawChart();
}
$('chart').addEventListener('close', () => {
  if (location.hash.startsWith('#markets/')) history_replace('#markets');
  if (chart.opener && chart.opener.focus) chart.opener.focus();
});
function history_replace(h) { window.history.replaceState(null, '', h); }
$('chart-close').addEventListener('click', () => $('chart').close());
$('chart').addEventListener('click', e => { if (e.target === $('chart')) $('chart').close(); });
Object.keys(RANGES).forEach(r => $('ranges').append(el('button', { type: 'button', text: r, 'data-r': r, onclick: () => { chart.range = r; drawChart(); } })));
$('compare').addEventListener('change', e => {
  const id = e.target.value;
  if (!id) return;
  // Reuse the first free slot so the remaining lines keep their colors.
  const free = [1, 2, 3].find(n => !chart.slots[n]);
  if (free) chart.slots[free] = id;
  drawChart();
});
$('chart-table').addEventListener('click', () => { chart.table = !chart.table; drawChart(); });

const PANELS = { price: '', yield: 'Yield, %', bp: 'Spread, bp', points: 'Index points' };
async function drawChart() {
  const main = byId[chart.slots[0]], host = $('plot');
  $('chart-title').textContent = main.name;
  const d = k => change(main[k], main.unit).t;
  $('chart-sub').textContent = level(main.last, main) + ' on ' + dateFmt.format(isoMs(main.asOf)) + '. Day ' + d('d1') + ', 5D ' + d('d5') + ', 30D ' + d('d30') + ', 90D ' + d('d90') + '.';
  document.querySelectorAll('#ranges button').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === chart.range));
  $('chart-table').setAttribute('aria-pressed', chart.table);

  const used = chart.slots.filter(Boolean), sel = $('compare');
  sel.disabled = used.length >= 4;
  sel.replaceChildren(el('option', { value: '', text: used.length >= 4 ? 'Four shown (maximum)' : 'Add instrument' }));
  M.groups.forEach(g => {
    const og = el('optgroup', { label: g.name });
    g.items.filter(i => i.last != null && !used.includes(i.id)).forEach(i => og.append(el('option', { value: i.id, text: i.name })));
    sel.append(og);
  });

  const token = chart.token = {};
  let series;
  try {
    series = await Promise.all(chart.slots.map((id, slot) => id ? history(id).then(pts => ({ i: byId[id], slot, pts })) : null));
  } catch (e) { if (chart.token === token) host.replaceChildren(el('p', { class: 'empty', text: 'This history could not be loaded. Refresh the page to try again.' })); return; }
  if (chart.token !== token) return;
  series = series.filter(Boolean);

  const end = Math.max(...series.map(s => s.pts[s.pts.length - 1][0]));
  const r = RANGES[chart.range], sd = new Date(end);
  if (r === 'ytd') sd.setTime(Date.UTC(sd.getUTCFullYear() - 1, 11, 31));
  else {
    const day = sd.getUTCDate(); sd.setUTCDate(1); sd.setUTCMonth(sd.getUTCMonth() - r);
    sd.setUTCDate(Math.min(day, new Date(Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth() + 1, 0)).getUTCDate()));
  }
  const start = +sd;
  const prices = series.filter(s => s.i.unit === 'price').length;
  series.forEach(s => {
    s.vis = s.pts.filter(p => p[0] >= start);
    s.rebase = s.i.unit === 'price' && prices > 1;
    const base = s.vis.length ? s.vis[0][1] : 1;
    s.plot = s.vis.map(p => [p[0], s.rebase ? p[1] / base * 100 : p[1]]);
    s.color = css('--s' + (s.slot + 1));
  });
  series = series.filter(s => s.vis.length > 1);
  const dates = [...new Set(series.flatMap(s => s.vis.map(p => p[0])))].sort((a, b) => a - b);
  chart.model = { series, dates, start, end };

  const legend = $('legend');
  legend.replaceChildren();
  if (series.length > 1) series.forEach(s => {
    const key = el('i'); key.style.background = s.color;
    legend.append(el('span', {}, key, s.i.name, s.slot ? el('button', { type: 'button', text: 'Remove', 'aria-label': 'Remove ' + s.i.name, onclick: () => { chart.slots[s.slot] = null; drawChart(); } }) : null));
  });
  if (chart.table) return drawTable(host);
  drawPanels(host);
}
function drawTable(host) {
  const { series, dates } = chart.model;
  const maps = series.map(s => new Map(s.vis));
  const body = el('tbody');
  dates.slice().reverse().forEach(t => body.append(el('tr', {}, el('td', { text: dateFmt.format(t) }), ...series.map((s, k) => el('td', { text: maps[k].has(t) ? level(maps[k].get(t), s.i) : '' })))));
  host.replaceChildren(el('div', { class: 'scroll', tabindex: 0 }, el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Date' }), ...series.map(s => el('th', { text: s.i.name })))), body)));
}
function drawPanels(host) {
  const { series, dates, start, end } = chart.model;
  host.replaceChildren();
  const W = Math.max(300, host.clientWidth), L = 54, R = 64;
  const units = Object.keys(PANELS).filter(u => series.some(s => s.i.unit === u));
  const ph = units.length === 1 ? Math.min(340, Math.max(220, window.innerHeight - 330)) : 190, gap = 34, H = units.length * (ph + gap) + 6;
  const ink2 = css('--ink2'), line = css('--line'), axis = css('--axis'), card = css('--card'), ink = css('--ink');
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', tabindex: 0, 'font-family': 'system-ui, "Segoe UI", sans-serif', 'font-size': 12,
    'aria-label': series.map(s => s.i.name).join(', ') + ', ' + dateFmt.format(start) + ' to ' + dateFmt.format(end) + '. Use the arrow keys to read values.' });
  const x = t => L + (t - start) / (end - start) * (W - L - R);
  const xt = timeTicks(start, end, W - L - R);
  units.forEach((u, n) => {
    const mine = series.filter(s => s.i.unit === u), top = n * (ph + gap) + 18, bot = top + ph - 18;
    const all = mine.flatMap(s => s.plot.map(p => p[1]));
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || Math.abs(hi) || 1) * 0.06; lo -= pad; hi += pad;
    const y = v => bot - (v - lo) / (hi - lo) * (bot - top);
    const rebased = mine.some(s => s.rebase);
    const title = u === 'price' ? (rebased ? 'Rebased, start of range = 100' : 'Level') : PANELS[u];
    root.append(svg('text', { x: 0, y: top - 7, fill: ink2 }, title));
    const tk = ticks(lo, hi, 5);
    tk.out.forEach(v => {
      root.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: line, 'stroke-width': 1 }));
      root.append(svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', fill: ink2 }, num(v, tk.dp)));
    });
    root.append(svg('line', { x1: L, x2: W - R, y1: bot, y2: bot, stroke: axis }));
    xt.forEach(([t, s]) => { if (x(t) < W - R - 10 && x(t) > L + 10) root.append(svg('text', { x: x(t), y: bot + 16, 'text-anchor': 'middle', fill: ink2 }, s)); });
    const ends = [];
    mine.forEach(s => {
      root.append(svg('path', { d: 'M' + s.plot.map(p => x(p[0]).toFixed(1) + ',' + y(p[1]).toFixed(1)).join('L'), fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      const p = s.plot[s.plot.length - 1];
      root.append(svg('circle', { cx: x(p[0]), cy: y(p[1]), r: 4, fill: s.color, stroke: card, 'stroke-width': 2 }));
      ends.push([y(p[1]), num(p[1], s.rebase ? 1 : s.i.dp)]);
      s.y = y;
    });
    // Label line ends only where they do not collide. The legend and tooltip cover the rest.
    ends.sort((a, b) => a[0] - b[0]).forEach((e, k) => { if (!k || e[0] - ends[k - 1][0] > 14) root.append(svg('text', { x: W - R + 8, y: e[0] + 4, fill: ink, 'font-weight': 600 }, e[1])); });
  });
  const cross = svg('line', { y1: 10, y2: H - gap, stroke: ink2, 'stroke-width': 1, visibility: 'hidden', class: 'x' });
  const dots = series.map(s => svg('circle', { r: 4.5, fill: s.color, stroke: card, 'stroke-width': 2, visibility: 'hidden', class: 'x' }));
  root.append(cross, ...dots);
  host.append(root);
  const tip = tooltip(host);
  let at = dates.length - 1;
  function show(k) {
    at = Math.max(0, Math.min(dates.length - 1, k));
    const t = dates[at];
    cross.setAttribute('x1', x(t)); cross.setAttribute('x2', x(t)); cross.setAttribute('visibility', 'visible');
    const rows = [];
    series.forEach((s, j) => {
      let q = -1;
      for (let a = 0, b = s.vis.length - 1; a <= b;) { const m = (a + b) >> 1; if (s.vis[m][0] <= t) { q = m; a = m + 1; } else b = m - 1; }
      dots[j].setAttribute('visibility', q < 0 ? 'hidden' : 'visible');
      if (q < 0) return;
      dots[j].setAttribute('cx', x(s.vis[q][0])); dots[j].setAttribute('cy', s.y(s.plot[q][1]));
      rows.push({ color: s.color, value: level(s.vis[q][1], s.i) + (s.rebase ? ' (' + num(s.plot[q][1], 1) + ')' : ''), name: series.length > 1 ? s.i.name : '' });
    });
    tip.show(x(t) * host.clientWidth / W, 8, dateFmt.format(t), rows);
  }
  function hide() { tip.hide(); cross.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); }
  root.addEventListener('pointermove', e => {
    const b = root.getBoundingClientRect(), t = start + ((e.clientX - b.left) * W / b.width - L) / (W - L - R) * (end - start);
    let best = 0; dates.forEach((v, k) => { if (Math.abs(v - t) < Math.abs(dates[best] - t)) best = k; });
    show(best);
  });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('blur', hide);
  root.addEventListener('keydown', e => {
    const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (s) { e.preventDefault(); show(at + s); } else if (e.key === 'Home') show(0); else if (e.key === 'End') show(dates.length - 1);
  });
}
function save(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const fileName = ext => chart.model.series.map(s => s.i.id).join('-') + '_' + chart.range + '_' + new Date(chart.model.end).toISOString().slice(0, 10) + '.' + ext;
$('chart-csv').addEventListener('click', () => {
  const { series, dates } = chart.model, maps = series.map(s => new Map(s.vis));
  const unit = { yield: ' (%)', bp: ' (bp)' };
  const q = s => '"' + s.replace(/"/g, '""') + '"';
  const lines = [['Date', ...series.map(s => q(s.i.name + (unit[s.i.unit] || '')))].join(',')];
  dates.forEach(t => lines.push([new Date(t).toISOString().slice(0, 10), ...maps.map(m => m.has(t) ? m.get(t) : '')].join(',')));
  save(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/csv' }), fileName('csv'));
});
$('chart-png').addEventListener('click', async () => {
  if (chart.table) { chart.table = false; await drawChart(); }
  const src = $('plot').querySelector('svg'), W = +src.getAttribute('width'), H = +src.getAttribute('height'), top = 58;
  const copy = src.cloneNode(true);
  copy.querySelectorAll('.x').forEach(n => n.remove());
  const out = svg('svg', { xmlns: NS, width: W + 40, height: H + top + 30, 'font-family': 'system-ui, "Segoe UI", sans-serif' });
  out.append(svg('rect', { width: '100%', height: '100%', fill: css('--card') }));
  out.append(svg('text', { x: 20, y: 28, 'font-size': 17, 'font-weight': 650, fill: css('--ink') }, chart.model.series.map(s => s.i.name).join(' vs ').slice(0, 110)));
  if (chart.model.series.length > 1) {
    let lx = 20;
    chart.model.series.forEach(s => {
      out.append(svg('rect', { x: lx, y: 41, width: 16, height: 3, rx: 1.5, fill: s.color }));
      out.append(svg('text', { x: lx + 22, y: 46, 'font-size': 12, fill: css('--ink') }, s.i.name));
      lx += 40 + s.i.name.length * 6.6;
    });
  }
  copy.setAttribute('x', 20); copy.setAttribute('y', top);
  out.append(copy);
  const names = { yahoo: 'Yahoo Finance', treasury: 'US Treasury', fred: 'FRED' };
  out.append(svg('text', { x: 20, y: H + top + 18, 'font-size': 11, fill: css('--ink2') }, 'Source: ' + [...new Set(chart.model.series.map(s => names[s.i.source]))].join(', ') + '. To ' + dateFmt.format(chart.model.end) + '.'));
  const img = new Image();
  img.onload = () => {
    const c = el('canvas', { width: (W + 40) * 2, height: (H + top + 30) * 2 }), g = c.getContext('2d');
    g.scale(2, 2); g.drawImage(img, 0, 0);
    c.toBlob(b => save(b, fileName('png')), 'image/png');
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(out));
});

// ---------- yield curve ----------
let curveTable = false;
$('curve-toggle').addEventListener('click', () => { curveTable = !curveTable; drawCurve(); });
function drawCurve() {
  const host = $('curve'), C = M && M.curve;
  $('curve-card').hidden = !C;
  if (!C || $('panel-markets').hidden) return;
  $('curve-toggle').textContent = curveTable ? 'Show chart' : 'Show table';
  $('curve-toggle').setAttribute('aria-pressed', curveTable);
  const names = C.tenors.map(t => t.replace(' Mo', 'M').replace(' Yr', 'Y'));
  const label = l => l.label + ' (' + dateFmt.format(isoMs(l.date)) + ')';
  host.replaceChildren();
  if (curveTable) {
    const t = el('table', {}, el('thead', {}, el('tr', {}, el('th', { text: 'Maturity' }), ...C.lines.map(l => el('th', { text: label(l) })))),
      el('tbody', {}, ...names.map((n, k) => el('tr', {}, el('td', { text: n }), ...C.lines.map(l => el('td', { text: l.values[k] == null ? 'n/a' : num(l.values[k], 2) + '%' }))))));
    const box = el('div', {}, t); box.style.overflowX = 'auto'; host.append(box);
    return;
  }
  const colors = ['--s1', '--s2', '--s3'].map(css);
  const legend = el('div', { class: 'legend' }, ...C.lines.map((l, k) => { const i = el('i'); i.style.background = colors[k]; return el('span', {}, i, label(l)); }), C.stale ? el('span', { class: 'warn', text: 'Stale' }) : null);
  host.append(legend);
  const W = Math.max(300, host.clientWidth - 28), H = 250, L = 44, R = 20, top = 12, bot = H - 24;
  const all = C.lines.flatMap(l => l.values.filter(v => v != null));
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.08 || 0.1; lo -= pad; hi += pad;
  const x = k => L + 14 + k / (names.length - 1) * (W - L - R - 14), y = v => bot - (v - lo) / (hi - lo) * (bot - top);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', tabindex: 0, 'font-size': 12, 'aria-label': 'Treasury yields by maturity for three dates. Use the arrow keys to read values, or show the table.' });
  const tk = ticks(lo, hi, 5);
  tk.out.forEach(v => {
    root.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: css('--line') }));
    root.append(svg('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', fill: css('--ink2') }, num(v, tk.dp) + '%'));
  });
  root.append(svg('line', { x1: L, x2: W - R, y1: bot, y2: bot, stroke: css('--axis') }));
  names.forEach((n, k) => root.append(svg('text', { x: x(k), y: bot + 17, 'text-anchor': 'middle', fill: css('--ink2') }, n)));
  C.lines.map((l, k) => [l, k]).reverse().forEach(([l, k]) => {
    const pts = l.values.map((v, j) => v == null ? null : [x(j), y(v)]).filter(Boolean);
    root.append(svg('path', { d: 'M' + pts.map(p => p.map(n => n.toFixed(1)).join(',')).join('L'), fill: 'none', stroke: colors[k], 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    if (k === 0) pts.forEach(p => root.append(svg('circle', { cx: p[0], cy: p[1], r: 4, fill: colors[0], stroke: css('--card'), 'stroke-width': 2 })));
  });
  const cross = svg('line', { y1: top, y2: bot, stroke: css('--ink2'), visibility: 'hidden' });
  root.append(cross); host.append(root);
  const tip = tooltip(host); let at = names.length - 1;
  const show = k => {
    at = Math.max(0, Math.min(names.length - 1, k));
    cross.setAttribute('x1', x(at)); cross.setAttribute('x2', x(at)); cross.setAttribute('visibility', 'visible');
    tip.show(14 + x(at), 40, names[at] + ' Treasury', C.lines.map((l, j) => ({ color: colors[j], value: l.values[at] == null ? 'n/a' : num(l.values[at], 2) + '%', name: l.label })));
  };
  const hide = () => { tip.hide(); cross.setAttribute('visibility', 'hidden'); };
  root.addEventListener('pointermove', e => { const b = root.getBoundingClientRect(); show(Math.round(((e.clientX - b.left) * W / b.width - L - 14) / (W - L - R - 14) * (names.length - 1))); });
  root.addEventListener('pointerleave', hide); root.addEventListener('blur', hide);
  root.addEventListener('keydown', e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); show(at + s); } });
}

// ---------- headlines ----------
const N = window.HEADLINES, shown = {};
function renderNews() {
  if (!N) { $('headlines-meta').textContent = 'Headlines have not been generated yet. Run update.ps1.'; return; }
  refreshed($('headlines-meta'), N.generated);
  N.feeds.forEach(f => {
    const age = f.newest ? (Date.now() - new Date(plain(f.newest))) / DAY : Infinity;
    if (f.stale || age > 3) $('headlines-meta').append(' ', el('span', { class: 'warn', text: f.source + ' ' + f.topic + (f.stale ? ' feed not updated' : ' feed has nothing newer than 3 days') }));
  });
  const q = $('h-search').value.trim().toLowerCase(), topic = $('h-topic').value, split = $('h-view').value === 'split';
  const items = N.items.filter(i => (!topic || [].concat(i.topics).includes(topic)) && (!q || i.title.toLowerCase().includes(q)));
  const names = { WSJ: 'The Wall Street Journal', FT: 'Financial Times' };
  const list = (key, title, rows) => {
    const max = shown[key] || 30;
    const ul = el('ul', { class: 'news' }, ...rows.slice(0, max).map(i => el('li', {},
      el('a', { href: i.url, target: '_blank', rel: 'noopener noreferrer', text: i.title }),
      el('small', { text: (split ? '' : i.source + ', ') + stampFmt.format(new Date(plain(i.time))) + ', ' + [].concat(i.topics).join(' and ') }))));
    return el('div', { class: 'card' }, el('h2', { text: title + ' (' + rows.length + ')' }), rows.length ? ul : el('p', { class: 'empty', text: 'No headlines match these filters.' }),
      rows.length > max ? el('button', { type: 'button', class: 'more', text: 'Show more', onclick: () => { shown[key] = max + 30; renderNews(); } }) : null);
  };
  $('news').replaceChildren(el('div', { class: 'newscols' + (split ? ' two' : '') }, ...(split
    ? ['WSJ', 'FT'].map(s => list(s, names[s], items.filter(i => i.source === s)))
    : [list('all', 'WSJ and FT, newest first', items)])));
}
['h-search', 'h-topic', 'h-view'].forEach(id => $(id).addEventListener('input', renderNews));

// ---------- careers ----------
const J = window.CAREERS, marks = store.get('md-marks', {});
const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
if (J) J.entries.forEach(j => {
  j.key = j.firm + '|' + j.title;
  j.left = j.deadline ? Math.round((isoMs(j.deadline) - today()) / DAY) : null;
  if (j.left != null && j.left < 0) j.status = 'Closed';
  j.places = j.locations.map(l => l.includes(',') ? l.split(', ').pop() : l);
});
function fill(id, label, values) { $(id).replaceChildren(el('option', { value: '', text: label }), ...[...new Set(values)].sort().map(v => el('option', { value: v, text: v }))); }
function job(j) {
  const m = marks[j.key] || {};
  const toggle = (k, on, off) => {
    const b = el('button', { type: 'button', text: m[k] ? on : off, 'aria-pressed': !!m[k], 'aria-label': (m[k] ? on : off) + ': ' + j.firm + ' ' + j.title });
    b.addEventListener('click', () => {
      marks[j.key] = Object.assign({}, marks[j.key], { [k]: !m[k] }); store.set('md-marks', marks);
      renderJobs();
      const again = [...document.querySelectorAll('.job')].find(n => n.dataset.key === j.key);
      if (again) again.querySelectorAll('.act button')[k === 'saved' ? 0 : 1].focus();
    });
    return b;
  };
  const line = (t, v) => el('div', {}, el('dt', { text: t }), el('dd', { text: v }));
  const due = j.left == null ? null : j.left < 0 ? 'Posting ended ' + dateFmt.format(isoMs(j.deadline)) : 'Posting ends ' + dateFmt.format(isoMs(j.deadline));
  const old = (today() - isoMs(j.verified)) / DAY > 30;
  const li = el('li', { class: 'job' },
    el('div', {}, el('div', { class: 'firm', text: j.firm }),
      el('h3', {}, el('a', { href: j.url, target: '_blank', rel: 'noopener noreferrer', text: j.title })),
      el('div', { class: 'tags' }, j.rotational ? el('span', { class: 'badge', text: 'Rotational' }) : null, j.rotational ? null : el('span', { class: 'kind', text: j.kind }), el('span', { text: j.area }), el('span', { text: '· ' + j.firmType }))),
    el('dl', {}, line('Structure', j.structure), line('Eligibility', j.eligibility), line('Location', j.locations.length ? j.locations.join('; ') : 'Not stated')),
    el('div', { class: 'state' },
      el('div', {}, el('span', { class: 'st ' + j.status.toLowerCase().replace(/ /g, '-'), text: j.status === 'Unknown' ? 'Status not stated' : j.status }),
        j.left != null && j.left >= 0 && j.left <= 14 ? el('span', { class: 'warn', text: j.left === 0 ? 'Ends today' : j.left === 1 ? '1 day left' : j.left + ' days left' }) : null),
      due ? el('span', { text: due }) : null, el('span', { class: 'sub', text: j.window }),
      old ? el('span', { class: 'warn', text: 'Recheck: last verified ' + dateFmt.format(isoMs(j.verified)) }) : el('span', { class: 'sub', text: 'Verified ' + dateFmt.format(isoMs(j.verified)) })),
    el('div', { class: 'act' }, toggle('saved', 'Saved', 'Save'), toggle('applied', 'Applied', 'Mark applied')));
  const st = li.querySelector('.st'); if (st.nextSibling) st.after(' ');
  li.dataset.key = j.key;
  return li;
}
function renderJobs() {
  if (!J) { $('careers-meta').textContent = 'Career data has not been generated yet. Run update.ps1.'; return; }
  const v = id => $(id).value, q = v('c-search').trim().toLowerCase();
  const rank = { 'Open': 0, 'Opening soon': 1, 'Unknown': 2, 'Closed': 3 };
  const rows = J.entries.filter(j => {
    const m = marks[j.key] || {};
    return (!v('c-type') || j.firmType === v('c-type')) && (!v('c-area') || j.area === v('c-area')) && (!v('c-loc') || j.places.includes(v('c-loc')))
      && (!v('c-status') || j.status === v('c-status')) && (!v('c-mine') || m[v('c-mine')]) && (!$('c-rot').checked || j.rotational)
      && (!q || [j.firm, j.title, j.area, j.structure, j.eligibility, j.locations.join(' ')].join(' ').toLowerCase().includes(q));
  }).sort((a, b) => v('c-sort') === 'firm' ? a.firm.localeCompare(b.firm) || a.title.localeCompare(b.title)
    : rank[a.status] - rank[b.status] || (a.deadline || '9999').localeCompare(b.deadline || '9999') || a.firm.localeCompare(b.firm));
  const rot = rows.filter(j => j.rotational), other = rows.filter(j => !j.rotational);
  const block = (cls, title, sub, list) => el('div', { class: 'jobs ' + cls }, el('h2', { text: title + ' (' + list.length + ')' }), el('p', { class: 'sub', text: sub }),
    list.length ? el('ul', { class: 'joblist' }, ...list.map(job)) : el('p', { class: 'empty', text: 'Nothing matches these filters.' }));
  $('jobs').replaceChildren(
    block('rot', 'Rotational programs', 'Structured programs that move you through several teams before a permanent role.', rot),
    ...($('c-rot').checked ? [] : [block('', 'Other entry-level roles', 'Analyst programs, full-time openings, and internships whose postings mention full-time conversion.', other)]));
}
if (J) {
  fill('c-type', 'All firm types', J.entries.map(j => j.firmType)); fill('c-area', 'All areas', J.entries.map(j => j.area));
  fill('c-loc', 'All US locations', J.entries.flatMap(j => j.places)); fill('c-status', 'Any status', J.entries.map(j => j.status));
  const open = J.entries.filter(j => j.status === 'Open').length, newest = J.entries.map(j => j.verified).sort().pop();
  $('careers-meta').textContent = 'Last updated ' + dateFmt.format(isoMs(newest)) + '. ' + J.entries.length + ' programs and roles, ' + open + ' with an open posting.';
  ['c-search', 'c-type', 'c-area', 'c-loc', 'c-status', 'c-mine', 'c-sort', 'c-rot'].forEach(id => $(id).addEventListener('input', renderJobs));
}

// ---------- theme, resize, start ----------
const themes = ['auto', 'light', 'dark'];
let theme = document.documentElement.dataset.theme || 'auto';
function setTheme(t) {
  theme = t;
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { t === 'auto' ? localStorage.removeItem('md-theme') : localStorage.setItem('md-theme', t); } catch (e) { /* private mode */ }
  $('theme').textContent = 'Theme: ' + t;
  redraw();
}
function redraw() { drawCurve(); if ($('chart').open && chart.model) drawChart(); }
$('theme').addEventListener('click', () => setTheme(themes[(themes.indexOf(theme) + 1) % 3]));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redraw);
let timer; window.addEventListener('resize', () => { clearTimeout(timer); timer = setTimeout(redraw, 120); });

renderMarkets(); renderNews(); renderJobs();
$('theme').textContent = 'Theme: ' + theme;
window.addEventListener('hashchange', route);
route();
})();
