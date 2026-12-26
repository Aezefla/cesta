// Gráficos de la pantalla de gastos. El orden y el color de cada tipo son fijos: un tipo tiene siempre el mismo color.
'use strict';
const GROUPS = [
  ['Lácteos y huevos', ['Lácteos y huevos']], ['Pan y dulces', ['Pan y bollería', 'Dulces y snacks']], ['Bebidas', ['Bebidas']], ['Despensa', ['Despensa']],
  ['Preparados y congelados', ['Congelados', 'Platos preparados']], ['Fruta y verdura', ['Fruta y verdura']], ['Casa e higiene', ['Limpieza', 'Higiene', 'Bebé', 'Mascotas']],
  ['Carne y pescado', ['Carne y embutido', 'Pescado']], ['Otros', ['Otros']]
];
const GOF = Object.fromEntries(GROUPS.flatMap(([, cs], i) => cs.map(c => [c, i]))), GCOL = i => `var(--g${i})`;
const NOFOOD = [6, 8];                       // no cuentan como comida
let gm = 'dinero', gSel = -1;                // cómo se mide y qué tipo está tocado

function groupSums(tickets) {
  const v = GROUPS.map(() => 0);
  for (const t of tickets) for (const i of t.items) if (gm === 'dinero' || i.total > 0) v[GOF[i.cat] ?? 8] += gm === 'dinero' ? i.total : 1;
  return v.map(x => Math.max(0, x));
}
const gVal = v => gm === 'dinero' ? eur(v) : plural(Math.round(v), 'vez', 'veces');
const topFood = v => v.reduce((b, x, i) => !NOFOOD.includes(i) && x > (b < 0 ? 0 : v[b]) ? i : b, -1);
const pct = (a, b) => { const p = a / b * 100; return p > 0 && p < 1 ? '<1 %' : Math.round(p) + ' %'; };

function donut(tickets, title) {
  const v = groupSums(tickets), sum = v.reduce((a, b) => a + b, 0); if (!sum) return '';
  if (gSel >= 0 && !v[gSel]) gSel = -1;
  const R = 78, C = 2 * Math.PI * R, many = v.filter(Boolean).length > 1; let at = 0;
  const arcs = v.map((x, i) => { if (!x) return ''; const len = x / sum * C, g = many ? Math.min(2.5, len * .4) : 0, a = `<circle data-a="grp" data-v="${i}" r="${R}" cx="110" cy="110" fill="none" stroke="${GCOL(i)}" stroke-width="${gSel === i ? 42 : 34}" stroke-dasharray="${len - g} ${C - len + g}" stroke-dashoffset="${-at}" opacity="${gSel < 0 || gSel === i ? 1 : .3}"/>`; at += len; return a; }).join('');
  const top = topFood(v), order = v.map((x, i) => [i, x]).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  return `<div class="row sp hd"><h2>Qué tipo de comida compras más</h2></div>
  ${top >= 0 ? `<p>En ${title}, lo que más: <b>${GROUPS[top][0].toLowerCase()}</b>, ${pct(v[top], sum)} ${gm === 'dinero' ? 'del gasto' : 'de los productos'}.</p>` : ''}
  <div class="seg" style="margin:12px 0">${[['dinero', 'Por dinero'], ['veces', 'Por veces']].map(([k, t]) => `<button data-a="gm" data-v="${k}" aria-pressed="${gm === k}">${t}</button>`).join('')}</div>
  <div class="donut"><div class="ring"><svg viewBox="0 0 220 220" role="img" aria-label="Reparto por tipo: ${order.map(([i, x]) => GROUPS[i][0] + ' ' + pct(x, sum)).join(', ')}"><g transform="rotate(-90 110 110)">${arcs}</g></svg><div class="mid"><b>${gSel < 0 ? gVal(sum) : pct(v[gSel], sum)}</b><span>${gSel < 0 ? 'en total' : GROUPS[gSel][0]}</span></div></div>
  <div class="leg">${order.map(([i, x]) => `<button data-a="grp" data-v="${i}" aria-pressed="${gSel === i}" class="${gSel >= 0 && gSel !== i ? 'dim' : ''}"><i style="background:${GCOL(i)}"></i><span class="g">${GROUPS[i][0]}</span><span class="s">${pct(x, sum)}</span><b class="pr">${gm === 'dinero' ? eur(x) : Math.round(x)}</b></button>`).join('')}</div></div>`;
}

// Columnas por mes, partidas por tipo
function stacked(months, inP, per) {
  const old = gm; gm = 'dinero';
  const d = months.map(m => { const T = inP(m), v = groupSums(T), t = sumOf(T), s = v.reduce((a, b) => a + b, 0); if (t > s + .05) v[8] += t - s; return { m, v, t, s: Math.max(s, t) }; });
  gm = old; const mx = Math.max(...d.map(x => x.s), 1), used = GROUPS.map((_, i) => i).filter(i => d.some(x => x.v[i] > 0));
  return `<h2>Gasto por mes</h2><div class="cols st">${d.map(x => `<button data-a="goM" data-v="${x.m}" class="${x.m === per ? 'on' : ''}" aria-label="${fd(x.m + '-01', { month: 'long', year: 'numeric' })}: ${eur(x.t)}"><em>${x.t ? Math.round(gSel < 0 ? x.t : x.v[gSel]) + ' €' : ''}</em><span class="pile">${[...used].reverse().map(i => x.v[i] ? `<i style="height:${x.v[i] / mx * 150}px;background:${GCOL(i)};opacity:${gSel < 0 || gSel === i ? 1 : .2}"></i>` : '').join('')}</span>${fd(x.m + '-01', { month: 'short' }).slice(0, 3)}</button>`).join('')}</div>
  <div class="mini">${used.map(i => `<button data-a="grp" data-v="${i}" aria-pressed="${gSel === i}" class="${gSel >= 0 && gSel !== i ? 'dim' : ''}"><i style="background:${GCOL(i)}"></i>${GROUPS[i][0]}</button>`).join('')}</div><p class="s">Toca un tipo para ver cómo cambia, o un mes para abrirlo.</p>`;
}

// El tipo de comida ganador de cada mes
function champions(months, inP) {
  const r = months.map(m => { const v = groupSums(inP(m)), i = topFood(v), s = v.reduce((a, b) => a + b, 0); return i < 0 ? null : { m, i, p: v[i] / s, x: v[i] }; }).filter(Boolean).reverse();
  if (r.length < 2) return '';
  return `<h2>Lo que más compraste cada mes</h2>${r.map(x => `<button class="champ" data-a="goM" data-v="${x.m}"><span class="mo">${cap(fd(x.m + '-01', { month: 'long' }))}</span><span class="g"><span class="row sp"><b>${GROUPS[x.i][0]}</b><span class="s">${pct(x.p, 1)} · ${gVal(x.x)}</span></span><u><i style="width:${x.p * 100}%;background:${GCOL(x.i)}"></i></u></span></button>`).join('')}`;
}

// Gasto acumulado día a día frente al mes anterior
function pace(per, inP, now) {
  const W = Math.min(innerWidth, 820) - 32, H = 210, L = 4, B = 26, top = 26, prev = shift(per, -1), days = m => new Date(+m.slice(0, 4), +m.slice(5), 0).getDate(), n = Math.max(days(per), days(prev));
  const acc = (m, last) => { const v = [0]; for (let d = 1; d <= last; d++) v[d] = v[d - 1]; for (const t of inP(m)) for (let d = +t.date.slice(8); d <= last; d++) v[d] += t.total; return v; };
  const a = acc(per, now.startsWith(per) ? +now.slice(8) : days(per)), p = inP(prev).length ? acc(prev, days(prev)) : null, most = Math.max(...a, ...(p || [0])), bud = S.budget <= most * 1.5 ? S.budget : 0;   // un límite muy lejano aplastaría las líneas
  if (!inP(per).length) return '';
  const mx = Math.max(most, bud, 1) * 1.04, X = d => L + d / n * (W - L * 2), Y = v => top + (1 - v / mx) * (H - top - B);
  const path = v => v.map((y, d) => d ? `H${X(d).toFixed(1)}V${Y(y).toFixed(1)}` : `M${X(0)} ${Y(0)}`).join('');
  const e = a.length - 1, ex = X(e), ey = Y(a[e]), right = ex > W * .6, name = m => fd(m + '-01', { month: 'long' });
  return `<h2>Cómo va el mes</h2><div class="mini key"><span><i style="background:var(--red)"></i>${cap(name(per))}</span>${p ? `<span><i style="background:var(--bar)"></i>${cap(name(prev))}, ${eur(p[p.length - 1])} en total</span>` : ''}${bud ? `<span><i class="dash"></i>Límite, ${eur(bud)}</span>` : ''}</div>
  <svg width="${W}" height="${H}" class="pace" role="img" aria-label="Gasto acumulado: ${eur(a[e])} el día ${e}${p ? `, frente a ${eur(p[Math.min(e, p.length - 1)])} el mismo día del mes anterior` : ''}"><path d="M${L} ${Y(0)}H${W - L}" stroke="var(--line)"/>
  ${bud ? `<path d="M${L} ${Y(bud)}H${W - L}" stroke="var(--soft)" stroke-dasharray="5 5" stroke-width="1.5"/>` : ''}${p ? `<path d="${path(p)}" fill="none" stroke="var(--bar)" stroke-width="2.5"/>` : ''}<path d="${path(a)}" fill="none" stroke="var(--red)" stroke-width="3"/><circle cx="${ex}" cy="${ey}" r="6" fill="var(--red)" stroke="var(--bg)" stroke-width="2.5"/>
  <text x="${right ? ex - 11 : ex + 11}" y="${right ? ey - 10 : ey + 18}" text-anchor="${right ? 'end' : 'start'}" fill="var(--ink)" stroke="var(--bg)" stroke-width="5" paint-order="stroke" font-size="16" font-weight="700">${eur(a[e])}</text>
  ${[1, 10, 20, days(per)].map((d, i) => `<text x="${X(d)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}" fill="var(--soft)" font-size="13">${i ? d : 'día 1'}</text>`).join('')}</svg>`;
}

function weekdays(T) {
  if (T.length < 3) return ''; const v = Array(7).fill(0), n = Array(7).fill(0);
  for (const t of T) { const d = (day(t.date).getDay() + 6) % 7; v[d] += t.total; n[d]++; }
  const mx = Math.max(...v), names = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'], k = v.indexOf(mx);
  return `<h2>Qué día gastas más</h2><p>El <b>${names[k]}</b>: ${eur(v[k])} en ${plural(n[k], 'compra', 'compras')}.</p><div class="cols wd">${v.map((x, i) => `<div class="${i === k ? 'on' : ''}" aria-label="${names[i]}: ${eur(x)}"><em>${x ? Math.round(x) + ' €' : ''}</em><i style="height:${x / mx * 100}px"></i>${names[i].slice(0, 3)}</div>`).join('')}</div>`;
}
