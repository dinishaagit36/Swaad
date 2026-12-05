/* Tiny dependency-free SVG charts for the BI dashboard (line/area, horizontal bars, donut). */
(() => {
  const esc = (s) => Swaad.esc(s);
  const PAL = ['#00897b', '#f5b700', '#e57373', '#5c6bc0', '#26a69a', '#8d6e63', '#ffb74d'];
  const nice = (max) => { const p = Math.pow(10, Math.floor(Math.log10(max || 1))); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; };
  const short = (n) => (n >= 1e5 ? (n / 1e5).toFixed(1).replace(/\.0$/, '') + 'L' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : String(Math.round(n)));

  // line chart with area fill. series: [{name,color,values}], labels: x labels
  function line(el, { labels, series, fmt = (n) => n }) {
    const W = 640, H = 240, m = { l: 44, r: 12, t: 12, b: 28 };
    const max = nice(Math.max(1, ...series.flatMap((s) => s.values))), iw = W - m.l - m.r, ih = H - m.t - m.b;
    const x = (i) => m.l + (labels.length > 1 ? (i / (labels.length - 1)) * iw : iw / 2), y = (v) => m.t + ih - (v / max) * ih;
    let g = '';
    for (let i = 0; i <= 4; i++) { const v = (max / 4) * i; g += `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`; }
    const every = Math.ceil(labels.length / 7);
    labels.forEach((l, i) => { if (i % every === 0 || i === labels.length - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l.slice(5))}</text>`; });
    const paths = series.map((s, si) => {
      const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`), d = 'M' + pts.join('L'), len = Math.round(iw * 2.4);
      const dots = s.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="9" fill="transparent"><title>${esc(labels[i])}: ${esc(s.name)} ${esc(fmt(v))}</title></circle>`).join('');
      return `${si === 0 ? `<path class="area" d="${d}L${x(labels.length - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="${s.color}" opacity=".13"/>` : ''}<path class="stroke" style="--len:${len}" d="${d}" fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>${dots}`;
    }).join('');
    el.innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart">${g}${paths}</svg><div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
  }

  // horizontal bars. items: [{label, value, sub}]
  function bars(el, items, { fmt = (n) => n, color = PAL[0] } = {}) {
    if (!items.length) { el.innerHTML = '<div class="empty">No data in this period</div>'; return; }
    const max = Math.max(...items.map((i) => i.value)) || 1;
    el.innerHTML = '<div class="bars">' + items.map((i, k) => `<div style="margin:9px 0"><div style="display:flex;justify-content:space-between;font-size:.84rem;gap:10px"><span>${esc(i.label)}</span><b>${esc(fmt(i.value))}</b></div>
      <div style="background:var(--mint-100);border-radius:6px;height:10px;overflow:hidden"><div class="bar" style="width:${(i.value / max) * 100}%;height:100%;background:${i.color || color};border-radius:6px;animation-delay:${k * 70}ms"></div></div>${i.sub ? `<small class="muted">${esc(i.sub)}</small>` : ''}</div>`).join('') + '</div>';
  }

  // donut. items: [{label,value}]
  function donut(el, items, { fmt = (n) => n, center = '' } = {}) {
    const total = items.reduce((s, i) => s + i.value, 0);
    if (!total) { el.innerHTML = '<div class="empty">No data in this period</div>'; return; }
    const R = 62, C = 2 * Math.PI * R; let off = 0;
    const segs = items.map((i, k) => { const len = (i.value / total) * C, s = `<circle r="${R}" cx="80" cy="80" fill="none" stroke="${PAL[k % PAL.length]}" stroke-width="26" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 80 80)"><title>${esc(i.label)}: ${esc(fmt(i.value))} (${Math.round((i.value / total) * 100)}%)</title></circle>`; off += len; return s; }).join('');
    el.innerHTML = `<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap"><svg viewBox="0 0 160 160" width="160" height="160" role="img" aria-label="Donut chart">${segs}<text x="80" y="76" text-anchor="middle" style="font:700 15px var(--sans);fill:var(--ink)">${esc(center)}</text><text x="80" y="94" text-anchor="middle">total</text></svg>
      <div class="legend" style="flex-direction:column;gap:6px">${items.map((i, k) => `<span><i style="background:${PAL[k % PAL.length]}"></i>${esc(i.label)} <b>${Math.round((i.value / total) * 100)}%</b></span>`).join('')}</div></div>`;
  }
  window.Charts = { line, bars, donut, PAL };
})();
