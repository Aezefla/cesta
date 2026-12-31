'use strict';
const { norm, num, r2, joinPages, parse } = Ticket;
const $ = (q, e = document) => e.querySelector(q), $$ = (q, e = document) => [...e.querySelectorAll(q)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = n => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' }).format(n || 0);
const dec = (n, d = 2) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d, useGrouping: false }).format(n || 0);
const amt = n => (n || 0).toFixed(2).replace('.', ',');
const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date()), day = s => new Date(s + 'T12:00:00'), gap = (a, b) => Math.round((day(b) - day(a)) / 864e5);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fd = (s, o = { day: 'numeric', month: 'short' }) => day(s).toLocaleDateString('es-ES', o);
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n, a, b) => `${n} ${n === 1 ? a : b}`;

// ---- Puente con el iPhone (en un navegador normal usa localStorage) ----
const nat = window.webkit?.messageHandlers?.app;
const call = (cmd, args = {}) => nat ? nat.postMessage({ cmd, ...args }) : Promise.reject(new Error('Solo disponible en el iPhone'));

const CATS = ['Fruta y verdura', 'Carne y embutido', 'Pescado', 'Lácteos y huevos', 'Pan y bollería', 'Despensa', 'Congelados', 'Platos preparados', 'Bebidas', 'Dulces y snacks', 'Limpieza', 'Higiene', 'Bebé', 'Mascotas', 'Otros'];
const KW = [   // gana la primera que coincide: de lo más concreto a lo más general
  ['Mascotas', 'perro gato pienso arena mascota'], ['Bebé', 'panal potito bebe'],
  ['Limpieza', 'detergente lejia lavavajilla suavizante friegasuelo limpia estropajo bayeta fregona papel cocina servilleta basura aluminio film quitagrasa amoniaco'],
  ['Higiene', 'champu gel ducha dentifrico dental dientes cepillo desodorante higienico jabon compresa tampon maquinilla afeitar solar corporal panuelo colonia'],
  ['Congelados', 'congelad helado croqueta hielo ultracong'], ['Platos preparados', 'pizza gazpacho salmorejo hummus lasana sandwich ensaladilla tortilla'],
  ['Dulces y snacks', 'chocolate galleta caramelo chicle aperitivo snack nacho palomita bombon turron polvoron mazapan golosina chips pipas cacahuete miel mermelada'],
  ['Bebidas', 'agua cerveza vino refresco cola zumo cava fanta aquarius tonica bebida sidra vermut ginebra horchata infusion'],
  ['Lácteos y huevos', 'leche yogur queso huevo mantequilla nata kefir cuajada natilla flan margarina mozzarella batido'],
  ['Pescado', 'salmon merluza gamba bacalao dorada lubina calamar mejillon sepia langostino pescado surimi boqueron'],
  ['Carne y embutido', 'pollo ternera cerdo jamon chorizo salchich pavo lomo hamburguesa carne bacon fuet mortadela costilla solomillo pechuga picada longaniza morcilla'],
  ['Pan y bollería', 'pan barra bolleria croissant magdalena bizcocho donut tostada chapata baguette bimbo ensaimada roscon'],
  ['Fruta y verdura', 'tomate patata cebolla ajo lechuga manzana platano banana pera naranja mandarina limon fresa uva melon sandia zanahoria calabacin pimiento pepino brocoli espinaca champinon aguacate kiwi pina mango berenjena ensalada fruta verdura coliflor puerro judia rucula canonigo perejil apio'],
  ['Despensa', 'arroz pasta macarron espagueti fideo aceite sal azucar harina atun lenteja garbanzo alubia tomate frito caldo sopa vinagre mayonesa ketchup especia cereal avena cafe te cacao conserva aceituna salsa pimenton nuez almendra maiz']
];
const stem = w => w.replace(/s$/, '').replace(/e$/, ''), toks = s => norm(s).split(' ').filter(w => w.length > 1 && !/^(de|del|la|el|los|las|con|en|kg|ud|uds|para|al)$/.test(w)).map(stem);
function guess(name) {
  const n = norm(name), known = products().get(n); if (known) return known.cat;
  if (/tomate frito/.test(n)) return 'Despensa'; if (/patatas? frita/.test(n)) return 'Dulces y snacks'; if (/papel hig/.test(n)) return 'Higiene';
  const ws = toks(name);
  for (const [c, k] of KW) { const ks = k.split(' ').map(stem); if (ws.some(w => ks.some(x => w === x || x.length > 4 && w.startsWith(x)))) return c; }
  return 'Otros';
}

// ---- Datos ----
const blank = () => ({ v: 1, tickets: [], list: [], alias: {}, budget: 0, tpl: [] });
let S = blank(), real = null, tab = 'lista', per = today().slice(0, 7), mode = 'mes', catSel = '', q = '', ready = false, cache = null, D = null, shop = false, info = {}, memo = new Map(), priceMemo = new Map();
const checkState = o => { if (!o || !Array.isArray(o.tickets) || !Array.isArray(o.list)) throw new Error('formato'); return { ...blank(), ...o }; };
let saving = Promise.resolve(), saveT;
function save(only) {   // only: solo ha cambiado la lista, los cálculos de los tickets siguen valiendo
  if (!only) cache = null; if (real) return;
  clearTimeout(saveT); saveT = setTimeout(flush, 150);
}
function flush() {
  clearTimeout(saveT); if (real || !ready) return saving;
  const data = JSON.stringify(S);
  saving = saving.then(() => nat ? call('save', { data }) : localStorage.setItem('cesta', data)).catch(e => toast('No se ha podido guardar: ' + (e.message || e)));
  return saving;
}
addEventListener('pagehide', flush); document.addEventListener('visibilitychange', () => document.hidden && flush());

function products() {
  if (cache) return cache; const m = new Map(); memo.clear(); priceMemo.clear();
  for (const t of [...S.tickets].sort((a, b) => a.date.localeCompare(b.date))) for (const i of t.items) {
    if (i.total <= 0) continue; const k = norm(i.name); if (!k) continue;
    const p = m.get(k) || { key: k, name: i.name, buys: [] }; p.name = i.name; p.cat = i.cat;
    p.buys.push({ date: t.date, store: t.store, qty: i.qty || 1, unit: i.unit, total: i.total, off: i.off || 0, deal: i.deal, id: t.id, n: t.items.indexOf(i) }); m.set(k, p);
  }
  for (const p of m.values()) { p.t = toks(p.name); Prices.annotate(p.buys); }
  return cache = m;
}
function match(name) {
  const ps = products(), k = norm(name); if (ps.has(k)) return ps.get(k);
  if (!memo.has(k)) memo.set(k, search(name)); return memo.get(k);
}
function search(name) {
  const w = toks(name); if (!w.length) return null; let best = null;
  for (const p of products().values()) { if (w.every(x => p.t.includes(x)) && (!best || p.buys.length > best.buys.length)) best = p; }
  return best;
}
const lastPrices = p => { if (!priceMemo.has(p.key)) priceMemo.set(p.key, Prices.byStore(p.buys, today())); return priceMemo.get(p.key); };
function estimate(l) {
  const p = match(l.name); if (!p) return null; const last = p.buys[p.buys.length - 1], c = lastPrices(p);
  const cost = last.unit === l.unit ? last.reg * l.qty : p.buys.reduce((s, b) => s + b.reg * b.qty, 0) / p.buys.length, o = Prices.bestOffer(p.buys, today());
  return { cost, offer: o && o.unit === last.unit ? o : null, best: c.length > 1 && c[0].unit === c[1].unit && c[c.length - 1].price > c[0].price * 1.02 ? c[0].store : '' };
}
// Lo que costaría la lista en cada tienda, contando solo lo que has comprado en todas ellas
function whereCheaper() {
  const L = S.list.filter(l => !l.done).map(l => { const p = match(l.name); return p && { l, c: lastPrices(p).filter(x => x.unit === l.unit) }; }).filter(x => x && x.c.length);
  if (L.length < 3) return null; const st = new Map(); for (const x of L) for (const c of x.c) st.set(c.store, (st.get(c.store) || 0) + 1);
  const ok = [...st].filter(x => x[1] >= L.length * .6).map(x => x[0]); if (ok.length < 2) return null;
  const com = L.filter(x => ok.every(s => x.c.some(c => c.store === s))); if (com.length < 3) return null;
  return { n: com.length, rows: ok.map(s => [s, com.reduce((a, x) => a + x.c.find(c => c.store === s).price * x.l.qty, 0)]).sort((a, b) => a[1] - b[1]) };
}
// Cuánto han subido los mismos productos en la misma tienda
function basketRise() {
  let w = 0, a = 0, days = 0, n = 0;
  for (const p of products().values()) { const r = Prices.longRise(p.buys, today()); if (r) { w += r.w; a += r.w * r.r; days += r.days * r.w; n++; } }
  return n >= 5 ? { pct: a / w * 100, months: Math.round(days / w / 30), n } : null;
}
function missing() {
  const out = [];
  for (const p of products().values()) {
    const ds = [...new Set(p.buys.map(b => b.date))]; if (ds.length < 3) continue;
    const g = ds.slice(1).map((d, i) => gap(ds[i], d)).sort((a, b) => a - b), med = Math.max(2, g[g.length >> 1]), r = gap(ds[ds.length - 1], today()) / med;
    if (r >= .85 && r < 5 && !S.list.some(l => match(l.name) === p)) out.push([r, p]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 10).map(x => x[1]);
}

// ---- Avisos ----
let undoFn, toastT;
function toast(msg, undo) { undoFn = undo; $('#toast').innerHTML = `<span>${esc(msg)}</span>${undo ? '<button class="lk" data-a="undo">Deshacer</button>' : ''}`; const o = $('#toast'); o.hidePopover(); o.showPopover(); clearTimeout(toastT); toastT = setTimeout(() => $('#toast').hidePopover(), undo ? 6000 : 3500); }
function mutate(msg, fn, only) { const old = JSON.stringify(S), was = real; fn(); save(only); draw(); toast(msg, () => { if (was !== real) return; S = JSON.parse(old); save(); draw(); }); }

// ---- Pantallas ----
const I = { lista: '<path d="M4 8h18l-2 14H6zM9 8l3-6M17 8l-3-6"/>', tickets: '<path d="M6 2h14v22l-3.5-2-3.5 2-3.5-2L6 24zM10 8h6M10 13h6"/>', gasto: '<path d="M4 23V13h5v10zM11 23V4h5v19zM18 23V9h5v14z"/>', mas: '<path d="M4 6h18M4 13h18M4 20h18"/>' };
const CAM = '<path d="M3 8V3h5M18 3h5v5M23 18v5h-5M8 23H3v-5M7 13h12"/>';
const soon = () => info.expires && gap(today(), info.expires) <= 2;
const demoBar = () => (soon() && !real ? `<button class="demo" data-a="tab" data-v="mas"><span>La app caduca ${gap(today(), info.expires) <= 0 ? 'hoy' : 'el ' + fd(info.expires, { weekday: 'long' })}</span><span class="lk">Ver qué hacer</span></button>` : '') + (real ? '<div class="demo"><span>Datos de ejemplo</span><button class="lk" data-a="demoOff">Salir</button></div>' : '');
const demoBtn = () => real ? '' : '<p><button class="lk" data-a="demo">Verla con datos de ejemplo</button></p>';
const scanBtns = (c = '') => `<div class="row"><button class="btn g ${c}" data-a="scan"><svg class="ic" viewBox="0 0 26 26">${CAM}</svg>Escanear</button><button class="btn o" data-a="pick">Fotos</button><button class="btn o" data-a="file">PDF</button></div>`;

let listsFor;
function draw() {
  const act = document.activeElement?.id, val = document.activeElement?.value, mt = $('#main').scrollTop;
  if ($('#nav').dataset.t !== tab) $('#nav').innerHTML = [['lista', 'Lista'], ['tickets', 'Tickets'], ['scan'], ['gasto', 'Gastos'], ['mas', 'Más']].map(([k, t]) => k === 'scan' ? `<button class="cam" data-a="scan" aria-label="Escanear ticket"><i><svg viewBox="0 0 26 26">${CAM}</svg></i></button>` : `<button data-a="tab" data-v="${k}" ${tab === k ? 'aria-current="page"' : ''}><svg viewBox="0 0 26 26">${I[k]}</svg>${t}</button>`).join('');
  $('#nav').dataset.t = tab;
  if (listsFor !== products()) { listsFor = products();
  $('#stores').innerHTML = [...new Set(S.tickets.map(t => t.store))].map(s => `<option value="${esc(s)}">`).join('');
  $('#prods').innerHTML = [...products().values()].map(p => `<option value="${esc(p.name)}">`).join(''); }
  $('#main').innerHTML = { lista: vList, tickets: vTickets, gasto: vStats, mas: vMore }[tab]();
  if (act && $('#main #' + act)) { const e = $('#' + act); e.value = val; e.focus(); }
  $('#main').scrollTop = mt;
}

function vList() {
  const todo = S.list.filter(l => !l.done), done = S.list.filter(l => l.done), est = S.list.map(l => [l, estimate(l)]), em = new Map(est);
  const sum = est.reduce((s, [, e]) => s + (e?.cost || 0), 0), unk = est.filter(([, e]) => !e).length;
  const line = l => { const e = em.get(l); return `<div class="li ${l.done ? 'done' : ''}"><button class="ck" data-a="check" data-id="${l.id}" role="checkbox" aria-checked="${!!l.done}" aria-label="${esc(l.name)}"><i></i></button><button class="g" data-a="editL" data-id="${l.id}"><b>${esc(l.name)}</b><span class="s">${[l.qty !== 1 || l.unit !== 'ud' ? dec(l.qty, 3) + ' ' + l.unit : '', l.note, e?.best && 'más barato en ' + e.best, e?.offer && `oferta vista en ${e.offer.store}: ${eur(e.offer.price)}`].filter(Boolean).map(esc).join(' · ')}</span></button>${e ? `<span class="pr">${eur(e.cost)}</span>` : ''}</div>`; };
  const cats = CATS.filter(c => todo.some(l => l.cat === c)), inCart = done.reduce((a, l) => a + (em.get(l)?.cost || 0), 0);
  const carro = done.length ? `<div class="row sp" style="margin-top:22px"><h2 style="margin:0">En el carro</h2><button class="lk" data-a="clearL">Quitar comprados</button></div>${done.map(line).join('')}` : '';
  const items = cats.map(c => `<h3 class="cat">${c}</h3>${todo.filter(l => l.cat === c).map(line).join('')}`).join('');
  if (shop) return `<header class="band stick"><div class="wrap"><div class="row sp"><h1>${sum ? `En el carro, ${done.length} de ${S.list.length}` : 'En el carro'}</h1><button class="btn" data-a="endShop">Terminar</button></div><div class="big">${sum ? eur(inCart) : done.length + ' de ' + S.list.length}</div><div class="bud"><i style="width:${S.list.length ? done.length / S.list.length * 100 : 0}%"></i></div><p>${todo.length ? `${todo.length === 1 ? 'Falta' : 'Faltan'} ${plural(todo.length, 'cosa', 'cosas')}${sum > inCart ? ', unos ' + eur(sum - inCart) + ' más' : ''}` : 'Lo tienes todo'}</p></div></header>${demoBar()}<div class="wrap shop">${items}${carro}<div style="height:30px"></div></div>`;
  const sug = missing(), usual = sug.length ? [] : [...products().values()].filter(p => p.buys.length > 2 && !S.list.some(l => match(l.name) === p)).sort((a, b) => b.buys.length - a.buys.length).slice(0, 10), wc = whereCheaper();
  const chips = (t, a) => a.length ? `<h2>${t}</h2><div class="chips">${a.map(p => `<button data-a="addP" data-k="${esc(p.key)}">+ ${esc(p.name)}</button>`).join('')}</div>` : '';
  return `<header class="band"><div class="wrap"><div class="row sp"><h1>Lista de la compra</h1>${S.list.length ? '<button class="lk" data-a="shareL">Enviar</button>' : ''}</div>
  <div class="big">${S.list.length ? (sum ? '≈ ' + eur(sum) : plural(todo.length, 'cosa', 'cosas')) : 'Vacía'}</div>
  <p>${S.list.length ? (sum ? (unk ? `Según tus últimos tickets; ${unk === 1 ? 'falta' : 'faltan'} ${plural(unk, 'precio', 'precios')}` : 'Según el precio normal, sin contar ofertas') : 'Los precios aparecen cuando escanees tickets') : 'Escribe o dicta lo que necesitas, separado por comas'}</p>
  <form class="row" id="fadd" style="margin-top:12px"><input id="add" placeholder="2 leche, pan, 1 kg patatas" aria-label="Añadir a la lista" autocomplete="off" enterkeyhint="done" list="prods"><button class="btn">Añadir</button></form></div></header>${demoBar()}
  <div class="wrap">${todo.length ? '<button class="btn y w" style="margin-top:16px" data-a="startShop">Empezar a comprar</button>' : ''}${chips('Te puede faltar', sug)}${chips('Lo que sueles comprar', usual)}
  ${S.list.length ? '' : S.tickets.length ? '<div class="empty"><h2>Nada que comprar</h2><p>Al guardar un ticket, lo que hayas comprado se quita solo de esta lista.</p></div>' : `<h2>Cómo funciona</h2><ol class="how"><li><b>Haz la lista</b>Escribe arriba «leche, pan, 6 huevos». Se ordena por secciones.</li><li><b>Escanea el ticket</b>Al volver, pulsa el botón amarillo de abajo y revisa lo que ha leído.</li><li><b>Mira tus gastos</b>Verás en qué se va el dinero, qué ha subido y dónde es más barato.</li></ol>${demoBtn()}`}
  ${items}${carro}
  ${wc ? `<h2>Dónde sale más barata</h2>${wc.rows.map(([s, v], i) => `<div class="li"><span class="g"><b>${esc(s)}</b></span><span class="pr ${i ? '' : 'dn'}">${eur(v)}</span></div>`).join('')}<p class="s" style="margin-top:8px">Contando los ${wc.n} productos de la lista que has comprado en todas.</p>` : ''}
  ${S.tpl.length || S.list.length ? `<h2>Listas guardadas</h2>${S.tpl.map(t => `<div class="li"><button class="g" data-a="useT" data-id="${t.id}"><b>${esc(t.name)}</b><span class="s">${plural(t.items.length, 'cosa', 'cosas')} · toca para añadirla</span></button><button class="x ck" data-a="delTpl" data-id="${t.id}" aria-label="Borrar ${esc(t.name)}">×</button></div>`).join('')}${S.list.length ? '<button class="lk" data-a="saveTpl">Guardar esta lista para repetirla</button>' : ''}` : ''}<div style="height:30px"></div></div>`;
}

function vTickets() {
  const m = today().slice(0, 7), nq = norm(q), all = [...S.tickets].sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at);
  const f = nq ? all.filter(t => norm(t.store).includes(nq) || t.items.some(i => norm(i.name).includes(nq))) : all;
  let last = '';
  const rows = f.slice(0, 300).map(t => { const k = t.date.slice(0, 7), h = k !== last ? `<h2 class="row sp"><span>${cap(fd(k + '-01', { month: 'long', year: 'numeric' }))}</span>${nq ? '' : `<span class="pr">${eur(sumOf(all.filter(x => x.date.startsWith(k))))}</span>`}</h2>` : ''; last = k;
    const hit = nq ? t.items.filter(i => norm(i.name).includes(nq)) : [];
    return h + `<button class="li" data-a="openT" data-id="${t.id}"><span class="g"><b>${esc(t.store)}</b><span class="s">${fd(t.date, { weekday: 'short', day: 'numeric' })} · ${hit.length ? hit.map(i => esc(i.name) + ' ' + eur(i.total)).join(', ') : plural(t.items.length, 'producto', 'productos')}</span></span><span class="pr">${eur(t.total)}</span></button>`; }).join('');
  return `<header class="band"><div class="wrap"><div class="row sp"><h1>Tickets</h1><button class="lk" data-a="manual">Añadir a mano</button></div><div class="big">${eur(sumOf(all.filter(t => t.date.startsWith(m))))}</div><p style="margin-bottom:14px">gastados en ${fd(m + '-01', { month: 'long' })}</p>${scanBtns()}</div></header>${demoBar()}
  <div class="wrap">${all.length ? `<input id="q" type="search" value="${esc(q)}" placeholder="Buscar producto o tienda" aria-label="Buscar" style="margin-top:16px">${rows || '<div class="empty"><p>Ningún ticket coincide con la búsqueda.</p></div>'}` : `<div class="empty"><h2>Aún no hay tickets</h2><p>Estira el ticket sobre una mesa y escanéalo. Si es largo, haz varias páginas de arriba abajo.</p>${demoBtn()}</div>`}
  <div style="height:36px"></div></div>`;
}
function vMore() {
  const d = info.expires, n = d ? gap(today(), d) : 0, row = (a, t, x) => `<button class="li" data-a="${a}"><span class="g"><b>${t}</b><span class="s">${x}</span></span></button>`;
  return `<header class="band"><div class="wrap"><h1>Más</h1><div class="big">${plural(S.tickets.length, 'ticket', 'tickets')}</div><p>${S.tickets.length === 1 ? 'guardado' : 'guardados'} solo en este dispositivo</p></div></header>${demoBar()}<div class="wrap">
  ${d ? `<h2>Caducidad de la app</h2><p>${n <= 0 ? 'Caduca hoy.' : `Funciona hasta el ${fd(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${n === 1 ? 'mañana' : 'dentro de ' + n + ' días'}.`} Antes de esa fecha, vuelve a instalar Cesta.ipa desde el ordenador <b>sin borrar la app</b> y no perderás nada.</p>${info.notify ? '<p class="s" style="margin-top:8px">Te avisaré el día antes.</p>' : '<p style="margin-top:12px"><button class="btn o" data-a="remind">Avisarme el día antes</button></p>'}` : ''}
  <h2>Añadir tickets</h2>${row('manual', 'Escribir un ticket a mano', 'Si lo has perdido o no se lee')}${row('file', 'Abrir un ticket en PDF', 'Los tickets digitales que te llegan al correo o a la app de la tienda')}
  ${S.tickets.some(t => t.photos?.length && !t.items.some(i => i.off)) ? row('reread', 'Buscar ofertas en tickets ya guardados', 'Vuelve a leer sus fotos para recuperar los descuentos') : ''}
  <h2>Tus datos</h2>${row('budget', 'Límite mensual', S.budget ? eur(S.budget) + ' al mes' : 'Sin límite')}${row('csv', 'Exportar a Excel', 'Todos los productos en un archivo CSV')}${row('backup', 'Guardar copia de seguridad', S.copy ? 'Última: ' + fd(S.copy, { day: 'numeric', month: 'long' }) : 'Aún no has hecho ninguna; las fotos no se incluyen')}${row('restore', 'Recuperar una copia', 'Sustituye lo que hay ahora')}
  <h2>Trucos</h2><p>Mantén pulsado el icono de Cesta para escanear sin abrir la app antes. También puedes compartir un PDF desde Correo o Archivos y elegir Cesta. Para dictar la lista, usa el micrófono del teclado.</p><p class="s" style="margin:26px 0 36px">Cesta 1.3.1</p></div>`;
}
const sumOf = a => r2(a.reduce((s, t) => s + t.total, 0));
const shift = (p, n) => { if (p.length === 4) return String(+p + n); const d = new Date(+p.slice(0, 4), +p.slice(5) - 1 + n, 1); return iso(d).slice(0, 7); };

function vStats() {
  const now = today(), inP = p => S.tickets.filter(t => t.date.startsWith(p)), T = inP(per), tot = sumOf(T), prev = shift(per, -1), cur = now.startsWith(per);
  let P = inP(prev); if (cur) P = P.filter(t => per.length === 7 ? +t.date.slice(8) <= +now.slice(8) : t.date.slice(5) <= now.slice(5));
  const pt = sumOf(P), dif = tot - pt, title = mode === 'mes' ? cap(fd(per + '-01', { month: 'long', year: 'numeric' })) : per;
  const head = `<header class="band"><div class="wrap"><div class="row sp"><h1>Gastos</h1><div class="seg" style="width:150px">${['mes', 'año'].map(x => `<button data-a="mode" data-v="${x}" aria-pressed="${mode === x}">${cap(x)}</button>`).join('')}</div></div>
  <div class="row sp" style="margin:8px 0 4px"><button class="ar" data-a="per" data-v="-1" aria-label="Anterior">‹</button><b>${title}</b><button class="ar" data-a="per" data-v="1" aria-label="Siguiente" ${cur ? 'disabled' : ''}>›</button></div>
  <div class="big">${eur(tot)}</div><p>${pt ? `${eur(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que ${mode === 'mes' ? 'en ' + fd(prev + '-01', { month: 'long' }) : 'en ' + prev}${cur ? ' a estas alturas' : ''}` : 'Sin datos del periodo anterior para comparar'}</p>
  ${mode === 'mes' ? (S.budget ? `<div class="bud ${tot > S.budget ? 'over' : ''}"><i style="width:${Math.min(100, tot / S.budget * 100)}%"></i></div><div class="row sp"><span>${tot > S.budget ? 'Te has pasado ' + eur(tot - S.budget) : 'Quedan ' + eur(S.budget - tot)}</span><button class="lk" data-a="budget">Límite ${eur(S.budget)}</button></div>` : '<button class="lk" data-a="budget">Poner un límite mensual</button>') : ''}</div></header>${demoBar()}`;
  const rise = basketRise(), dd = +now.slice(8), dim = new Date(+now.slice(0, 4), +now.slice(5, 7), 0).getDate(), proj = mode === 'mes' && cur && dd >= 7 && dd < dim - 1 && tot ? tot / dd * dim : 0;
  if (!S.tickets.length) return head + `<div class="wrap"><div class="empty"><h2>Sin tickets no hay cuentas</h2><p>Escanea el primero y aquí verás en qué se va el dinero.</p>${scanBtns('y')}${demoBtn()}</div></div>`;

  const months = mode === 'año' ? Array.from({ length: 12 }, (_, i) => per + '-' + pad(i + 1)) : Array.from({ length: 9 }, (_, i) => shift(now.slice(0, 7) < shift(per, 4) ? now.slice(0, 7) : shift(per, 4), i - 8));
  const its = T.flatMap(t => t.items.map(i => ({ ...i, store: t.store }))), by = (a, f) => { const m = new Map(); for (const i of a) m.set(f(i), (m.get(f(i)) || 0) + i.total); return [...m].sort((x, y) => y[1] - x[1]); };
  const cats = by(its, i => i.cat).filter(c => c[1] > 0), ct = cats.reduce((s, c) => s + c[1], 0) || 1;
  if (!cats.some(c => c[0] === catSel)) catSel = '';
  const st = [...new Set(T.map(t => t.store))].map(s => { const a = T.filter(t => t.store === s); return [s, sumOf(a), a.length]; }).sort((a, b) => b[1] - a[1]);
  const top = by(its.filter(i => i.total > 0 && (!catSel || i.cat === catSel)), i => norm(i.name)).slice(0, 12), sel = products();
  const chg = [...sel.values()].map(p => ({ p, ...Prices.change(p.buys) })).filter(x => x.l && gap(x.l.date, now) < 120 && Math.abs(x.pct) >= 1 && Math.abs(x.l.reg - x.b.reg) >= .01).map(x => ({ ...x, d: x.pct }));
  const moves = chg.filter(x => x.sure).sort((a, b) => b.d - a.d), unsure = chg.filter(x => !x.sure && x.d > 0).sort((a, b) => a.d - b.d).slice(0, 5);
  const back = [...sel.values()].filter(p => { const l = p.buys[p.buys.length - 1], b = p.buys[p.buys.length - 2]; return b && !l.offer && b.offer && b.store === l.store && l.date.startsWith(per); }).length;
  // Ofertas: descuentos de cada producto y descuentos sueltos del ticket (cupones)
  const deals = [...sel.values()].flatMap(p => p.buys.filter(b => b.offer && b.date.startsWith(per) && b.reg > b.price).map(b => ({ p, b, save: (b.reg - b.price) * b.qty }))).sort((a, b) => b.save - a.save);
  const coupons = its.filter(i => i.total < 0).reduce((a, i) => a - i.total, 0), saved = deals.reduce((a, d) => a + d.save, 0) + coupons;
  const cmp = [...sel.values()].map(p => { const c = lastPrices(p), u = c.filter(x => x.unit === c[0]?.unit); return u.length > 1 && u[u.length - 1].price > u[0].price * 1.01 && u[u.length - 1].price < u[0].price * 2 ? { p, a: u[0], z: u[u.length - 1] } : null; }).filter(Boolean).sort((x, y) => y.z.price / y.a.price - x.z.price / x.a.price).slice(0, 10);
  const mvRow = x => `<button class="li" data-a="prod" data-k="${esc(x.p.key)}"><span class="g"><b>${esc(x.p.name)}</b><span class="s">${eur(x.b.reg)} → ${eur(x.l.reg)}${x.l.unit === 'ud' ? '' : '/' + x.l.unit} · ${esc(x.l.store)}</span></span><span class="pr ${x.d > 0 ? 'up' : 'dn'}">${x.d > 0 ? '▲' : '▼'} ${dec(Math.abs(x.d), Math.abs(x.d) < 10 ? 1 : 0)} %</span></button>`;
  const ups = moves.filter(x => x.d > 0).slice(0, 6), dns = moves.filter(x => x.d < 0).reverse().slice(0, 4);
  return head + `<div class="wrap"><div class="kp"><div><b>${T.length}</b><span class="s">compras</span></div><div><b>${eur(T.length ? tot / T.length : 0)}</b><span class="s">por compra</span></div><div><b>${its.filter(i => i.total > 0).length}</b><span class="s">productos</span></div></div>
  ${proj || rise ? `<div class="note">${[proj && `A este ritmo acabarás el mes en unos <b>${eur(proj)}</b>.`, rise && (Math.abs(rise.pct) < .5 ? `Los mismos productos te cuestan igual que hace ${plural(rise.months, 'mes', 'meses')}.` : `Los mismos productos te cuestan un <b>${dec(Math.abs(rise.pct), 1)} % ${rise.pct > 0 ? 'más' : 'menos'}</b> que hace ${plural(rise.months, 'mes', 'meses')} (${rise.n} comparados).`)].filter(Boolean).join(' ')}</div>` : ''}
  ${T.length ? donut(T, mode === 'mes' ? fd(per + '-01', { month: 'long' }) : per) : ''}${mode === 'mes' ? pace(per, inP, now) : ''}
  ${stacked(months, inP, per)}${champions(months, inP)}
  ${T.length ? `${saved > 0 ? `<h2>Ofertas aprovechadas</h2><div class="save"><b>${eur(saved)}</b><span>ahorrados en ${mode === 'mes' ? fd(per + '-01', { month: 'long' }) : per}, un ${dec(saved / (tot + saved) * 100, 1)} % de lo que habrías pagado${coupons ? `. ${eur(coupons)} son cupones del ticket` : ''}</span></div>${deals.slice(0, 8).map(({ p, b, save }) => `<button class="li" data-a="prod" data-k="${esc(p.key)}"><span class="g"><b>${esc(p.name)}</b><span class="s">${eur(b.price)} en vez de ${eur(b.reg)}${b.unit === 'ud' ? '' : '/' + b.unit} · ${esc(b.store)}${b.guess ? ' · parece oferta' : ''}</span></span><span class="pr dn">−${eur(save)}</span></button>`).join('')}` : ''}<h2>Detalle por categoría</h2>${cats.map(([c, v]) => `<button class="hb ${c === catSel ? 'on' : ''}" data-a="cat" data-v="${esc(c)}" aria-pressed="${c === catSel}"><span class="row sp"><span>${esc(c)} <span class="s">${Math.round(v / ct * 100)} %</span></span><span class="pr">${eur(v)}</span></span><u><i style="width:${v / cats[0][1] * 100}%"></i></u></button>`).join('')}
  <h2>${catSel ? 'Lo que más gastas en ' + esc(catSel.toLowerCase()) : 'Productos en los que más gastas'}</h2>${top.map(([k, v]) => { const p = sel.get(k), n = its.filter(i => norm(i.name) === k).length; return `<button class="li" data-a="prod" data-k="${esc(k)}"><span class="g"><b>${esc(p.name)}</b><span class="s">${plural(n, 'vez', 'veces')}</span></span><span class="pr">${eur(v)}</span></button>`; }).join('')}
  <h2>Dónde compras</h2>${st.map(([s, v, n]) => `<div class="hb"><span class="row sp"><span>${esc(s)} <span class="s">${plural(n, 'compra', 'compras')} · ${eur(v / n)} de media</span></span><span class="pr">${eur(v)}</span></span><u><i style="width:${v / st[0][1] * 100}%"></i></u></div>`).join('')}${weekdays(T)}` : `<div class="empty"><p>No hay tickets en ${title.toLowerCase()}.</p></div>`}
  ${ups.length || dns.length ? `<h2>Cambios de precio</h2><p>Comparo siempre el precio normal: comprar algo en oferta y luego a su precio no cuenta como subida.${back ? ` Este periodo ${back === 1 ? 'ha pasado con 1 producto' : `ha pasado con ${back} productos`}.` : ''}</p>` : ''}${ups.length ? `<h3 class="cat">Han subido</h3>${ups.map(mvRow).join('')}` : ''}${dns.length ? `<h3 class="cat">Han bajado</h3>${dns.map(mvRow).join('')}` : ''}${unsure.length ? `<h2>Subidas sin confirmar</h2><p>Suben mucho de golpe. Quizá antes estaban de oferta o cambió el tamaño, así que no las cuento. Toca una para marcar la compra que era oferta.</p>${unsure.map(x => `<button class="li" data-a="prod" data-k="${esc(x.p.key)}"><span class="g"><b>${esc(x.p.name)}</b><span class="s">${esc(x.l.store)}</span></span><span class="s">${eur(x.b.reg)} → ${eur(x.l.reg)}</span></button>`).join('')}` : ''}
  ${cmp.length ? `<h2>Más barato en otra tienda</h2>${cmp.map(({ p, a, z }) => `<button class="li" data-a="prod" data-k="${esc(p.key)}"><span class="g"><b>${esc(p.name)}</b><span class="s">${esc(a.store)} ${eur(a.price)} · ${esc(z.store)} ${eur(z.price)}</span></span><span class="pr dn">−${eur(z.price - a.price)}</span></button>`).join('')}` : ''}<div style="height:36px"></div></div>`;
}

// ---- Ventanas ----
const dlg = $('#dlg');
function sheet(title, body, foot = '', close = 'Cerrar') { dlg.innerHTML = `<header><button class="lk" data-a="close">${close}</button><h1>${title}</h1><span style="width:52px"></span></header><section><div class="wrap">${body}</div></section>${foot ? `<footer>${foot}</footer>` : ''}`; if (!dlg.open) dlg.showModal(); bar(); }
// Hora y batería en blanco solo cuando el fondo de arriba es oscuro
const bar = () => call('bar', { light: dlg.open && matchMedia('(prefers-color-scheme:dark)').matches }).catch(() => {});
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', bar);
const opts = (a, v) => a.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');

const itSum = (i, hint) => `${dec(i.qty, 3)} ${i.unit} · ${esc(i.cat)}${i.off > 0 ? `<em>Original ${eur(i.total + i.off)}, descuento −${eur(i.off)}</em>` : i.total < 0 ? '<em>Descuento del ticket</em>' : i.deal ? '<em>En oferta</em>' : hint ? `<em class="q">Sueles pagarlo a ${hint}. ¿Era oferta?</em>` : ''}`;
const usual = i => { if (i.off > 0 || i.deal != null || i.total <= 0) return ''; const p = products().get(norm(i.name)), b = p && [...p.buys].reverse().find(x => x.known && x.unit === i.unit && (!D?.store || x.store === D.store) && x.id !== D?.id); return b && i.total / i.qty < b.reg * .9 ? eur(b.reg) + (i.unit === 'ud' ? '' : '/' + i.unit) : ''; };
const itRow = (i, open) => `<div class="it ${open ? 'open' : ''}" data-raw="${esc(i.raw || '')}" data-deal="${i.deal ?? ''}"><input class="nm" value="${esc(i.name)}" placeholder="Producto" aria-label="Producto" list="prods" autocomplete="off"><input class="n tt" value="${i.total ? amt(i.total) : ''}" placeholder="0,00" inputmode="${i.total < 0 ? 'text' : 'decimal'}" aria-label="Importe"><button class="more" data-a="more"><span>${itSum(i, usual(i))}</span><span class="lk">Cambiar</span></button><div class="l2"><input class="qy" value="${dec(i.qty, 3)}" inputmode="decimal" aria-label="Cantidad"><select class="un" aria-label="Unidad">${opts(['ud', 'kg', 'l'], i.unit)}</select><select class="ct" aria-label="Categoría">${opts(CATS, i.cat)}</select><button class="x" data-a="delI" aria-label="Quitar producto">×</button>${i.total < 0 ? '' : `<div class="ofl"><button class="tag ${i.off > 0 || i.deal ? 'on' : ''}" data-a="isOff" aria-pressed="${!!(i.off > 0 || i.deal)}">Con descuento</button><label>Precio original<input class="od" value="${i.off ? amt(i.total + i.off) : ''}" placeholder="0,00" inputmode="decimal"></label></div>`}</div></div>`;
function editor(d) {
  D = d;
  sheet(d.isNew ? 'Revisa el ticket' : 'Ticket', `${d.warn ? `<div class="note bad">${esc(d.warn)}</div>` : ''}
  <label>Tienda<input id="eS" value="${esc(d.store)}" list="stores" autocomplete="off"></label><div class="f2"><label>Fecha<input id="eD" type="date" value="${d.date}" max="${today()}"></label><label>Total pagado<input id="eT" inputmode="decimal" value="${d.total ? amt(d.total) : ''}"></label></div>
  <div id="eN"></div><h2>Productos</h2><div id="eI">${d.items.map(i => itRow(i, !i.name)).join('')}</div><button class="lk" data-a="addI">Añadir producto</button>
  ${d.photos?.length ? `<h2>Foto</h2><div class="row" style="flex-wrap:wrap">${d.photos.map((p, i) => `<button class="btn o" data-a="photo" data-v="${esc(p)}">Ver ${d.photos.length > 1 ? 'página ' + (i + 1) : 'ticket'}</button>`).join('')}</div>` : ''}
  ${d.isNew ? '' : '<p style="margin-top:28px"><button class="lk up" data-a="delT">Borrar ticket</button></p>'}`, '<button class="btn y w" data-a="saveT">Guardar ticket</button>', 'Cancelar');
  checkSum();
}
const readRow = r => {
  const i = { raw: r.dataset.raw, name: $('.nm', r).value.trim(), qty: num($('.qy', r).value) || 1, unit: $('.un', r).value, total: r2(num($('.tt', r).value) || 0), cat: $('.ct', r).value }, on = !!$('.ofl .on', r), off = r2((num($('.od', r)?.value) || 0) - i.total);
  if (on && i.total > 0 && off > 0) i.off = off; else if (on) i.deal = true; else if (r.dataset.deal === 'false') i.deal = false;
  return i;
};
const readItems = () => $$('#eI .it').map(readRow).filter(i => i.name && i.total);
const sumRow = r => { const i = readRow(r); $('.more span', r).innerHTML = itSum(i, usual(i)); };
function checkSum() {
  const its = readItems(), sv = its.reduce((a, i) => a + (i.total < 0 ? -i.total : i.off || 0), 0), s = r2(its.reduce((a, i) => a + i.total, 0)), t = num($('#eT').value) || 0, ok = Math.abs(s - t) < .015;
  $('#eN').innerHTML = `<div class="note ${ok ? '' : 'bad'}">${ok ? `Los productos suman ${eur(s)}, igual que el total.` : `Los productos suman ${eur(s)}${t ? ` y el total es ${eur(t)}: ${s < t ? 'faltan' : 'sobran'} ${eur(Math.abs(t - s))}. Revisa los importes.` : '.'} <button class="lk" data-a="useSum">Usar la suma como total</button>`}${sv > 0 ? `<br><b>Precio original ${eur(s + sv)}, descuentos −${eur(sv)}.</b>` : ''}</div>`;
}
async function saveTicket() {
  const items = readItems(), store = $('#eS').value.trim(), date = $('#eD').value, total = r2(num($('#eT').value) || items.reduce((a, i) => a + i.total, 0));
  if (!store) return toast('Falta la tienda'), $('#eS').focus(); if (!date) return toast('Falta la fecha'), $('#eD').focus(); if (!(total > 0)) return toast('Falta el total'), $('#eT').focus();
  for (const i of items) if (i.raw) S.alias[norm(i.raw)] = [i.name, i.cat];
  const t = { id: D.id || uid(), at: D.at || Date.now(), store, date, total, items, photos: D.photos || [] }, isNew = D.isNew; D = null; dlg.close();
  cache = null;
  mutate('Ticket guardado', () => {
    S.tickets = S.tickets.filter(x => x.id !== t.id).concat(t);
    if (isNew) S.list = S.list.filter(l => { const w = toks(l.name); return !w.length || !items.some(i => { const k = toks(i.name); return w.every(x => k.includes(x)); }); });
  });
  tab = isNew ? 'tickets' : tab; draw();
}
function fromScan(res) {
  if (!res || !res.pages) return;
  const p = parse(joinPages(res.pages)); window.lastRows = p.rows;   // filas leídas, para depurar
  const items = p.items.map(i => { const a = S.alias[norm(i.raw)], name = a ? a[0] : i.name; return { ...i, name, cat: a ? a[1] : guess(name) }; });
  const dup = S.tickets.some(t => t.date === p.date && Math.abs(t.total - p.total) < .01);
  const w = [!items.length && 'No he podido leer los productos. Prueba con más luz y el ticket bien estirado, o añádelos a mano.', dup && 'Ya tienes un ticket con esta fecha y este total.', !p.date && 'No he encontrado la fecha: comprueba que sea la correcta.'].filter(Boolean).join(' ');
  editor({ isNew: true, store: p.store, date: p.date || today(), total: p.total, items, photos: res.photos || [], warn: w });
}
async function grab(cmd) {
  if (D?.isNew && dlg.open) return toast('Guarda o cancela antes el ticket que tienes abierto');
  if (real) demoOff();
  if (!nat) return toast('El escáner funciona en el iPhone. Aquí puedes añadir tickets a mano.');
  try { const r = await call(cmd); $('#busy').classList.remove('on'); fromScan(r); }
  catch (e) { $('#busy').classList.remove('on'); toast('No se ha podido leer: ' + (e.message || e)); }
}
function stopShop() { shop = false; call('awake', { on: false }).catch(() => {}); }
window.busy = on => $('#busy').classList.toggle('on', on);

function prodSheet(k) {
  const p = products().get(k); if (!p) return; const c = lastPrices(p), l = p.buys[p.buys.length - 1], b = p.buys.filter(x => x.unit === l.unit), spent = p.buys.reduce((s, x) => s + x.total, 0), bo = Prices.bestOffer(p.buys, today(), 400), ch = Prices.change(p.buys), u = l.unit === 'ud' ? '' : '/' + l.unit;
  D = { prod: k };
  sheet('Producto', `<h2 style="margin-top:4px;font-size:32px">${esc(p.name)}</h2><div class="kp"><div><b>${eur(l.reg)}</b><span class="s">precio normal${u && ', por ' + l.unit}</span></div><div><b>${p.buys.length}</b><span class="s">${p.buys.length === 1 ? 'compra' : 'compras'}</span></div><div><b>${eur(spent)}</b><span class="s">en total</span></div></div>
  ${bo ? `<div class="save"><b>${eur(bo.price)}</b><span>mejor oferta: ${esc(bo.store)}, ${fd(bo.date, { day: 'numeric', month: 'long' })}. Un ${Math.round((1 - bo.price / bo.reg) * 100)} % menos de lo normal</span></div>` : ''}${ch && Math.abs(ch.pct) >= 1 ? `<p style="margin-top:12px">${ch.sure ? `El precio normal ha ${ch.pct > 0 ? 'subido' : 'bajado'} un ${dec(Math.abs(ch.pct), 1)} % en ${esc(ch.l.store)}.` : `Ha pasado de ${eur(ch.b.reg)} a ${eur(ch.l.reg)}, pero no está claro que sea una subida. Si antes era oferta, márcalo abajo.`}</p>` : ''}
  ${b.length > 1 ? `<h2>Precio</h2><svg id="pc" width="100%" height="190" role="img" aria-label="Evolución del precio, de ${eur(b[0].price)} a ${eur(l.price)}"></svg>${b.some(x => x.offer) ? '<p class="s">Los puntos amarillos son compras en oferta.</p>' : ''}` : ''}
  ${c.length > 1 ? `<h2>Por tienda</h2>${c.map((x, i) => `<div class="li"><span class="g"><b>${esc(x.store)}</b><span class="s">${fd(x.date)}</span></span><span class="pr ${i ? '' : 'dn'}">${eur(x.price)}${x.unit === 'ud' ? '' : '/' + x.unit}</span></div>`).join('')}` : ''}
  <h2>Compras</h2>${[...p.buys].reverse().slice(0, 40).map(x => `<div class="li"><span class="g"><b>${esc(x.store)}</b><span class="s">${fd(x.date, { day: 'numeric', month: 'short', year: 'numeric' })} · ${dec(x.qty, 3)} ${x.unit}${x.offer ? ` · oferta${x.reg > x.price ? ', normal ' + eur(x.reg) + (x.unit === 'ud' ? '' : '/' + x.unit) : ''}` : ''}</span></span><span class="pr">${eur(x.total)}</span>${x.off ? '' : `<button class="tag ${x.offer ? 'on' : ''}" data-a="deal" data-id="${x.id}" data-n="${x.n}" aria-pressed="${x.offer}">Oferta</button>`}</div>`).join('')}
  <h2>Corregir</h2><p class="s">Si pones el nombre de otro producto, se juntan los dos.</p><label style="margin-top:8px">Nombre<input id="pN" value="${esc(p.name)}" autocomplete="off" list="prods"></label><label style="margin-top:10px">Categoría<select id="pC">${opts(CATS, p.cat)}</select></label><p style="margin-top:12px"><button class="btn o w" data-a="saveP">Cambiar en todos los tickets</button></p>`, '<button class="btn y w" data-a="addP2">Añadir a la lista</button>');
  const svg = $('#pc'); if (!svg) return;
  const W = svg.clientWidth || 340, H = 190, v = b.map(x => x.price), lo = Math.min(...v), hi = Math.max(...v), rg = hi - lo || hi * .2 || 1, t0 = +day(b[0].date), t1 = +day(l.date) || 1;
  const X = x => 10 + (t1 === t0 ? .5 : (day(x.date) - t0) / (t1 - t0)) * (W - 20), Y = x => 36 + (1 - (x.price - lo) / rg) * (H - 82), im = v.indexOf(hi), il = v.lastIndexOf(lo), an = x => X(x) < 40 ? 'start' : X(x) > W - 40 ? 'end' : 'middle';
  svg.innerHTML = `<polyline points="${b.map(x => X(x) + ',' + Y(x)).join(' ')}" fill="none" stroke="var(--red)" stroke-width="2" stroke-linejoin="round"/>` + b.map(x => `<circle cx="${X(x)}" cy="${Y(x)}" r="${x.offer ? 6 : 4.5}" fill="${x.offer ? 'var(--y)' : 'var(--red)'}" stroke="${x.offer ? 'var(--ink)' : 'var(--bg)'}" stroke-width="2"/>`).join('') + (hi > lo ? [[im, -12], [il, 22]] : [[im, -12]]).map(([i, d]) => `<text x="${X(b[i])}" y="${Y(b[i]) + d}" text-anchor="${an(b[i])}" fill="var(--ink)" font-size="15" font-weight="600">${eur(v[i])}</text>`).join('') + `<text x="2" y="${H - 4}" fill="var(--soft)" font-size="13">${fd(b[0].date)}</text><text x="${W - 2}" y="${H - 4}" text-anchor="end" fill="var(--soft)" font-size="13">${fd(l.date)}</text>`;
}

function addText(txt) {
  const out = [];
  if (/,/.test(txt)) txt = txt.replace(/ y (?=[^,]*$)/, ', ');   // al dictar: «leche, pan y huevos»
  for (let s of txt.split(/[\n;]|,(?!\d)/)) {
    s = s.replace(/^\s*[-•*]\s*/, '').trim(); if (!s) continue; let qty = 1, unit = 'ud', m;
    if (m = s.match(/^(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos|l|litros?|uds?|unidades|x|×)?\s+(?:de\s+)?(.+)$/i)) {
      qty = num(m[1]); const u = (m[2] || '').toLowerCase(); s = m[3];
      if (/^k/.test(u)) unit = 'kg'; else if (/^g/.test(u)) { unit = 'kg'; qty /= 1000; } else if (/^l/.test(u)) unit = 'l';
    } else if (m = s.match(/^(.+?)\s*x\s*(\d+)$/i)) { s = m[1]; qty = +m[2]; }
    const name = cap(s), dup = S.list.find(l => !l.done && norm(l.name) === norm(name));
    if (dup && dup.unit === unit) { dup.qty = r2(dup.qty + qty); continue; }
    out.push({ id: uid(), name, qty: qty || 1, unit, cat: match(name)?.cat || guess(name), note: '', done: false });
  }
  S.list.push(...out); save(true); draw();
}

async function share(name, data) {
  if (nat) return call('share', name ? { name, data } : { data });
  if (!name) { await navigator.clipboard.writeText(data); return toast('Lista copiada'); }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click();
}
function demoOn() {
  flush();
  real = S; S = blank(); S.budget = 320; cache = null; let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const base = [['Leche semi 1L', .88, 6, 7], ['Pan de molde', 1.35, 1, 8], ['Huevos L 12', 2.6, 1, 10], ['Plátano', 1.99, .9, 7, 'kg'], ['Tomate rama', 2.2, .8, 9, 'kg'], ['Pechuga pollo', 6.9, .7, 9, 'kg'], ['Yogur natural', 1.4, 2, 9], ['Arroz redondo', 1.25, 1, 30], ['Aceite oliva 1L', 5.6, 1, 32], ['Café molido', 3.1, 1, 24], ['Queso curado', 4.6, 1, 15], ['Galletas avena', 1.75, 1, 14], ['Agua mineral 1,5L', .29, 6, 9], ['Detergente', 7.95, 1, 40], ['Papel higiénico', 3.6, 1, 28], ['Salmón', 12.9, .4, 20, 'kg'], ['Manzana golden', 1.89, 1.1, 11, 'kg'], ['Pizza barbacoa', 2.95, 1, 19], ['Champú', 2.2, 1, 45], ['Cerveza lata', .42, 6, 21]];
  const last = {}, sh = [['Mercadona', 1], ['Lidl', .94], ['Carrefour', 1.07]];
  for (let d = 330; d >= 1; d -= 4 + (rnd() * 3 | 0)) {
    const dt = new Date(); dt.setDate(dt.getDate() - d); const [store, f] = sh[rnd() < .55 ? 0 : rnd() < .6 ? 1 : 2], items = [];
    for (const [name, p, qt, ev, unit = 'ud'] of base) if ((last[name] ?? 999) - d >= ev - 2) { last[name] = d; const pr = r2(p * f * (1 + (330 - d) / 330 * .06 + Math.round(rnd() * 2) * .015)), qty = unit === 'kg' ? r2(qt * (.8 + rnd() * .4)) : qt; const of = rnd() < .13 ? r2(pr * qty * (rnd() < .5 ? .2 : .3)) : 0; items.push({ name, qty, unit, total: r2(pr * qty - of), cat: guess(name), ...(of ? { off: of } : {}) }); }
    if (items.length) S.tickets.push({ id: 'd' + d, at: d, store, date: iso(dt), total: r2(items.reduce((s, i) => s + i.total, 0)), items, photos: [] });
  }
  cache = null; addText('6 leche, 1 kg tomates, huevos, aceite oliva, servilletas'); S.list[2].done = true; shop = false; tab = 'gasto'; per = today().slice(0, 7); mode = 'mes'; draw(); $('#main').scrollTop = 0;
}
function demoOff() { stopShop(); S = real; real = null; cache = null; $('#toast').hidePopover(); draw(); }

// ---- Acciones ----
const A = {
  tab: v => { tab = v; draw(); $('#main').scrollTop = 0; }, undo: () => { $('#toast').hidePopover(); undoFn?.(); },
  demo: demoOn, demoOff, scan: () => grab('scan'), pick: () => grab('pick'), file: () => grab('file'),
  startShop: () => { shop = true; call('awake', { on: true }).catch(() => {}); draw(); $('#main').scrollTop = 0; },
  endShop: () => { D = {}; sheet('Compra terminada', `<p style="margin-bottom:16px">Escanea el ticket ahora y se guardan los precios. Lo que hayas comprado se quita solo de la lista.</p><p><button class="btn y w" data-a="shopScan">Escanear el ticket</button></p><p style="margin-top:12px"><button class="btn o w" data-a="shopEnd">Quitar lo comprado y salir</button></p>`, '', 'Volver'); },
  shopScan: () => { stopShop(); dlg.close(); D = null; draw(); return grab('scan'); },
  shopEnd: () => { stopShop(); dlg.close(); D = null; if (S.list.some(l => l.done)) A.clearL(); else draw(); },
  useT: (_, b) => { const t = S.tpl.find(x => x.id === b.dataset.id); mutate(`Añadida «${t.name}»`, () => { for (const i of t.items) if (!S.list.some(l => !l.done && norm(l.name) === norm(i.name))) S.list.push({ ...i, id: uid(), done: false }); }, true); $('#main').scrollTop = 0; },
  delTpl: (_, b) => mutate('Lista guardada borrada', () => { S.tpl = S.tpl.filter(t => t.id !== b.dataset.id); }, true),
  saveTpl: () => { D = {}; sheet('Guardar lista', `<label>Nombre<input id="tN" placeholder="Compra semanal" autocomplete="off"></label><p class="s" style="margin-top:10px">Podrás añadir estas ${S.list.length} cosas de golpe otro día.</p>`, '<button class="btn y w" data-a="saveTpl2">Guardar</button>', 'Cancelar'); $('#tN').focus(); },
  saveTpl2: () => { const name = $('#tN').value.trim() || 'Compra semanal'; S.tpl = S.tpl.filter(t => norm(t.name) !== norm(name)).concat({ id: uid(), name, items: S.list.map(({ name, qty, unit, cat, note }) => ({ name, qty, unit, cat, note })) }); dlg.close(); D = null; save(true); draw(); toast('Lista guardada'); },
  remind: async () => { info = { ...info, ...await call('remind') }; draw(); toast(info.notify ? 'Te avisaré el día antes' : 'Activa las notificaciones de Cesta en Ajustes'); },
  step: v => { const e = $('#lQ'), u = $('#lU').value, k = u === 'ud' ? 1 : .25; e.value = dec(Math.max(k, (num(e.value) || 0) + v * k), 3); },
  close: () => { const d = D; D = null; dlg.close(); if (d?.isNew && d.photos?.length) call('delPhotos', { ids: d.photos }).catch(() => {}); },
  manual: () => editor({ isNew: true, store: '', date: today(), total: 0, items: [{ name: '', qty: 1, unit: 'ud', total: 0, cat: 'Otros' }] }),
  check: (_, b) => { const l = S.list.find(x => x.id === b.dataset.id); l.done = !l.done; call('tap').catch(() => {}); save(true); draw(); },
  clearL: () => mutate('Comprados quitados', () => { S.list = S.list.filter(l => !l.done); }, true),
  addP: (_, b) => { addText(products().get(b.dataset.k).name.replace(/,/g, '.')); },
  addP2: () => { const p = products().get(D.prod); dlg.close(); S.list.push({ id: uid(), name: p.name, qty: 1, unit: p.buys[p.buys.length - 1].unit, cat: p.cat, note: '', done: false }); save(); draw(); toast('Añadido a la lista'); },
  editL: (_, b) => { const l = S.list.find(x => x.id === b.dataset.id); D = { l: l.id }; sheet('Editar', `<label>Producto<input id="lN" value="${esc(l.name)}" list="prods" autocomplete="off"></label><div class="f2"><label>Cantidad<input id="lQ" inputmode="decimal" value="${dec(l.qty, 3)}"></label><label>Unidad<select id="lU">${opts(['ud', 'kg', 'l'], l.unit)}</select></label></div><div class="f2"><button class="btn o" data-a="step" data-v="-1" aria-label="Menos">−</button><button class="btn o" data-a="step" data-v="1" aria-label="Más">+</button></div><label style="margin-top:12px">Categoría<select id="lC">${opts(CATS, l.cat)}</select></label><label style="margin-top:12px">Nota<input id="lO" value="${esc(l.note)}" placeholder="Marca, tamaño…"></label><p style="margin-top:24px"><button class="lk up" data-a="delL">Quitar de la lista</button></p>`, '<button class="btn y w" data-a="saveL">Guardar</button>', 'Cancelar'); },
  saveL: () => { const l = S.list.find(x => x.id === D.l), n = $('#lN').value.trim(); if (l && n) Object.assign(l, { name: n, qty: num($('#lQ').value) || 1, unit: $('#lU').value, cat: $('#lC').value, note: $('#lO').value.trim() }); dlg.close(); save(true); draw(); },
  delL: () => { const id = D.l; dlg.close(); mutate('Quitado de la lista', () => { S.list = S.list.filter(l => l.id !== id); }, true); },
  shareL: () => share('', S.list.filter(l => !l.done).map(l => '- ' + (l.qty !== 1 || l.unit !== 'ud' ? dec(l.qty, 3) + (l.unit === 'ud' ? ' × ' : ' ' + l.unit + ' ') : '') + l.name + (l.note ? ` (${l.note})` : '')).join('\n')),
  openT: (_, b) => editor(structuredClone(S.tickets.find(t => t.id === b.dataset.id))), saveT: saveTicket,
  more: (_, b) => b.closest('.it').classList.toggle('open'),
  addI: () => { $('#eI').insertAdjacentHTML('beforeend', itRow({ name: '', qty: 1, unit: 'ud', total: 0, cat: 'Otros' }, true)); $('#eI .it:last-child .nm').focus(); },
  isOff: (_, b) => { const r = b.closest('.it'), on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); r.dataset.deal = on; if (!on) $('.od', r).value = ''; else if (!$('.od', r).value) $('.od', r).focus(); sumRow(r); checkSum(); },
  delI: (_, b) => { b.closest('.it').remove(); checkSum(); }, useSum: () => { $('#eT').value = amt(readItems().reduce((a, i) => a + i.total, 0)); checkSum(); },
  photo: v => call('photo', { id: v }).catch(() => toast('La foto ya no está en este dispositivo')),
  delT: () => { const { id, photos } = D; dlg.close(); mutate('Ticket borrado', () => { S.tickets = S.tickets.filter(t => t.id !== id); }); if (photos?.length && !real) setTimeout(() => { if (!S.tickets.some(t => t.id === id)) call('delPhotos', { ids: photos }).catch(() => {}); }, 9000); },
  mode: v => { mode = v; per = v === 'año' ? per.slice(0, 4) : (today().startsWith(per) ? today().slice(0, 7) : per.slice(0, 4) + '-12'); draw(); },
  per: v => { per = shift(per, +v); draw(); }, goM: v => { mode = 'mes'; per = v; draw(); }, gm: v => { gm = v; draw(); }, grp: v => { gSel = gSel === +v ? -1 : +v; draw(); }, cat: v => { catSel = catSel === v ? '' : v; draw(); }, prod: (_, b) => prodSheet(b.dataset.k),
  deal: (_, b) => { const k = D.prod, on = b.getAttribute('aria-pressed') !== 'true', i = S.tickets.find(t => t.id === b.dataset.id)?.items[+b.dataset.n]; if (!i) return; i.deal = on; save(); draw(); const y = $('section', dlg).scrollTop; prodSheet(k); $('section', dlg).scrollTop = y; },
  reread: async () => {
    if (real) demoOff(); const L = S.tickets.filter(t => t.photos?.length && !t.items.some(i => i.off)); if (!L.length) return toast('No hay tickets con foto pendientes de revisar');
    if (!nat) return toast('Disponible en el iPhone'); busy(true); let n = 0, m = 0;
    try { for (const t of L) { const r = await call('reread', { ids: t.photos }).catch(() => null); if (!r?.pages?.length) continue;
      const found = parse(joinPages(r.pages)).items.filter(i => i.off > 0); let hit = 0;
      for (const f of found) { const i = t.items.find(x => !x.off && norm(x.raw) === norm(f.raw) && Math.abs(x.total - f.total) < .01); if (i) { i.off = f.off; hit++; } } n += hit; if (hit) m++; } }
    finally { busy(false); }
    save(); draw(); toast(n ? `Encontradas ${plural(n, 'oferta', 'ofertas')} en ${plural(m, 'ticket', 'tickets')}` : 'No he encontrado descuentos en esos tickets');
  },
  saveP: () => { const k = D.prod, n = $('#pN').value.trim(), c = $('#pC').value; if (!n) return; dlg.close(); mutate('Producto cambiado', () => { for (const t of S.tickets) for (const i of t.items) if (norm(i.name) === k || norm(i.name) === norm(n)) { if (i.raw) S.alias[norm(i.raw)] = [n, c]; i.name = n; i.cat = c; } }); },
  budget: () => { sheet('Límite mensual', `<label>Cuánto quieres gastar al mes como máximo<input id="bQ" inputmode="decimal" value="${S.budget ? dec(S.budget) : ''}" placeholder="300"></label><p class="s" style="margin-top:10px">Déjalo vacío para no tener límite.</p>`, '<button class="btn y w" data-a="saveB">Guardar</button>', 'Cancelar'); $('#bQ').focus(); },
  saveB: () => { S.budget = Math.max(0, num($('#bQ').value) || 0); dlg.close(); save(); draw(); },
  backup: async () => { await share(`cesta-copia-${today()}.json`, JSON.stringify(S)); if (!real) { S.copy = today(); save(true); draw(); } },
  csv: () => { const c = v => { let s = typeof v === 'number' ? dec(v, 3) : String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; }; share(`cesta-${today()}.csv`, '\ufeff' + [['Fecha', 'Tienda', 'Producto', 'Categoría', 'Cantidad', 'Unidad', 'Importe', 'Descuento'], ...S.tickets.flatMap(t => t.items.map(i => [t.date, t.store, i.name, i.cat, i.qty, i.unit, i.total, i.off || 0]))].map(r => r.map(c).join(';')).join('\r\n')); },
  restore: async () => { if (!nat) return toast('Disponible en el iPhone'); let s; try { const txt = await call('import'); if (!txt) return; s = checkState(JSON.parse(txt)); } catch (e) { return toast('Ese archivo no es una copia de Cesta'); } if (real) demoOff(); mutate(`Copia recuperada: ${plural(s.tickets.length, 'ticket', 'tickets')}`, () => { S = s; }); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) Promise.resolve(A[b.dataset.a]?.(b.dataset.v, b)).catch(x => toast(x.message || String(x))); });
document.addEventListener('submit', e => { e.preventDefault(); const i = $('#add'); if (i.value.trim()) { const v = i.value; i.value = ''; addText(v); } });
document.addEventListener('input', e => { if (e.target.matches?.('.od')) { const r = e.target.closest('.it'), t = $('.ofl .tag', r), on = num(e.target.value) > num($('.tt', r).value); if (on) { t.classList.add('on'); t.setAttribute('aria-pressed', true); } } if (e.target.id === 'q') { q = e.target.value; clearTimeout(qT); qT = setTimeout(() => { const a = document.activeElement?.id === 'q', s = $('#q')?.selectionStart; draw(); if (a) $('#q').setSelectionRange(s, s); }, 120); } else if (e.target.closest('#eI') || e.target.id === 'eT') checkSum(); });
document.addEventListener('change', e => { const it = e.target.closest?.('#eI .it'); if (it) queueMicrotask(() => sumRow(it)); if (e.target.matches('#eI .nm')) $('.ct', e.target.closest('.it')).value = guess(e.target.value); });
document.addEventListener('paste', e => { const t = e.clipboardData?.getData('text') || ''; if (e.target.id === 'add' && t.includes('\n')) { e.preventDefault(); addText(t); } });
let qT;
let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { if (tab === 'gasto' && !dlg.open) draw(); }, 200); });
dlg.addEventListener('close', bar);
dlg.addEventListener('cancel', e => { e.preventDefault(); A.close(); });

(async () => {
  try { const t = nat ? await call('load') : localStorage.getItem('cesta'); if (t) S = checkState(JSON.parse(t)); ready = true; draw(); if (nat) { info = await call('info').catch(() => ({})) || {}; if (info.expires) draw(); } }
  catch (e) { // nunca se guarda encima de datos que no se han podido leer
    draw(); toast('No se han podido leer los datos. Cierra la app y vuelve a abrirla.');
  }
})();
