// Convierte el texto reconocido en un ticket (filas con posición) en tienda, fecha, total y productos.
// No depende del navegador: se prueba con `node tests/parser.test.js`.
(function (root) {
  const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const num = s => {
    if (typeof s === 'number') return s;
    let t = String(s ?? '').replace(/[^\d.,-]/g, '');
    if (t.includes(',') && t.includes('.')) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
    else t = t.replace(',', '.');
    return parseFloat(t);
  };

  const STORES = [
    ['Mercadona', /mercadona/], ['Lidl', /\blidl\b/], ['Aldi', /\baldi\b/], ['Carrefour', /carrefour|supeco/],
    ['Dia', /\bdia retail|\bsupermercados dia|distribuidora internacional de alimentacion|\bdia\b(?=.*(market|maxi|s a))/],
    ['Alcampo', /alcampo|auchan/], ['Eroski', /eroski/], ['Consum', /\bconsum\b/], ['Hipercor', /hipercor/],
    ['El Corte Inglés', /corte ingles|supercor/], ['BM', /\bbm super/], ['Ahorramas', /ahorra ?mas/], ['Bonpreu', /bon ?preu|esclat/],
    ['Condis', /condis/], ['Caprabo', /caprabo/], ['Gadis', /gadis/], ['Froiz', /froiz/], ['Masymas', /mas ?y ?mas\b/], ['HiperDino', /hiperdino/],
    ['Coviran', /coviran/], ['Spar', /\bspar\b/], ['Bonàrea', /bon ?area/], ['Costco', /costco/], ['Makro', /\bmakro\b/], ['Sorli', /sorli/],
    ['Primaprix', /primaprix/], ['Family Cash', /family cash/], ['Lupa', /\blupa\b/], ['Alimerka', /alimerka/], ['La Despensa', /la despensa/]
  ];

  // Agrupa los trozos de texto en filas, corrigiendo la inclinación de la foto.
  // Cada trozo: {t, x, y, w, h, s} con x/w en anchos de imagen, y/h también en anchos (misma escala) y s = pendiente.
  function toRows(chunks) {
    const c = chunks.filter(o => o.t && o.t.trim());
    if (!c.length) return [];
    const wide = c.filter(o => o.w > o.h * 4).sort((a, b) => (a.s || 0) - (b.s || 0));
    const slope = wide.length ? wide[wide.length >> 1].s || 0 : 0;
    const p = c.map(o => ({ ...o, cy: o.y + o.h / 2 - (o.x + o.w / 2) * slope })).sort((a, b) => a.cy - b.cy);
    const rows = [];
    for (const o of p) {
      let best = null, d = 1e9;
      for (const r of rows.slice(-4)) {
        const dist = Math.abs(o.cy - r.cy);
        const clash = r.items.some(i => Math.min(i.x + i.w, o.x + o.w) - Math.max(i.x, o.x) > Math.min(i.w, o.w) * .4);
        if (!clash && dist < Math.min(o.h, r.h) * .62 && dist < d) { best = r; d = dist; }
      }
      if (best) {
        best.items.push(o);
        best.cy = best.items.reduce((s, i) => s + i.cy, 0) / best.items.length;
      } else rows.push({ cy: o.cy, h: o.h, items: [o] });
    }
    return rows.sort((a, b) => a.cy - b.cy).map(r => r.items.sort((a, b) => a.x - b.x).map(i => i.t.trim()).join('  '));
  }

  // Fallos típicos del reconocimiento dentro de los números.
  const clean = s => s.replace(/[|]/g, ' ').replace(/[‚‘’`´]/g, ',').replace(/[−–—]/g, '-')
    .replace(/(^|[^A-Za-z])[Oo](?=\s?[.,]\s?\d)/g, '$10')
    .replace(/(\d[.,])[Oo](?=\d|\b)/g, '$10').replace(/(\d[.,]\d)[Oo]\b/g, '$10')
    .replace(/(\d)\s?([.,])\s(\d{2,3})(?!\d)/g, '$1$2$3').replace(/(\d)\s([.,])(\d{2})(?!\d)/g, '$1$2$3')
    .replace(/\s0(\d{2})(?=\s?[A-Z]?$)/, ' 0,$1')          // «095 A»: se perdió la coma
    .replace(/\s+/g, ' ').trim();

  const P = '(\\d{1,4}[.,]\\d{2})';
  const END = new RegExp('(?:^|[^\\d.,:/])(-\\s?)?' + P + '\\s?(?:(-)(?!\\s?[a-z]))?\\s?(?:€|eur|e)?\\s?(?:(?!kg|k9|ml|cl|gr|lt|ud|l$|g$|x)[^\\d\\s]{1,2}|(?<=\\s)\\d|\\d{1,2}\\s?%)?\\.?$', 'i');   // detrás puede ir la letra del IVA, a menudo mal leída
  const WEIGHT = /(\d{1,3}[.,]\d{1,3})\s?(kg|kgs|k9)\b\.?\s*(?:[x*a]\s*)?(?:\(?\s*(\d{1,4}[.,]\d{2})\s*(?:€|eur|e|c)?\s*(?:\/\s?(?:kg|k9))?\)?)?/i;
  const MULT = /(?:^|\s)(\d{1,3})\s*(?:uds?|un|u)?\.?\s*[x*×]\s*\(?\s*(\d{1,4}[.,]\d{2})\s*(?:€|eur|e)?(?:\s*\/\s*ud?)?\s*\)?/i;
  const TLUM = /(?:^|\s)(\d{1,4}[.,]\d{2})\s*(?:€|eur)?\s*[x*×]\s*(\d{1,3})(?=\s|$)/i;
  const TOTAL = /^\W*(?:\d+\s+(?:articulos?|productos?)\s+)?(?:importe\s+)?total\b/;
  const NOTTOTAL = /total\s+(?:iva|dto|desc|ahorr|art|prod|uni|base|promo|venta sin|puntos)|\bsub ?total/;
  const PAY = /\b(tarjeta|efectivo|entregado|visa|mastercard|contactless|a pagar|bizum)\b/;
  const SKIP = /\b(sub ?total|descripcion|importe|p unit|pvp|tarjeta|efectivo|entregado|cambio|factura|telefono|tel|tlf|nif|cif|ticket|articulos vendidos|le atendio|caja|cajero|operacion|op)\b/;
  const DISC = /\b(dto|dtos|desc|descuento|promo|promocion|ahorro|cupon|oferta|vale|lidl plus|2a unidad|segunda unidad)\b/;

  // Los tickets vienen en mayúsculas y sin tildes
  const ACC = Object.fromEntries('plátano plátanos jamón salmón café azúcar melón limón champú atún calabacín brócoli jabón melocotón lejía pañales champiñón champiñones maíz piña piñas sandía orégano pimentón bebé salchichón calabacines turrón mazapán ecológico ecológica líquido higiénico plástico atún salmón galleguín cápsulas hélices'.split(' ').map(w => [w.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), w]));
  function pretty(s) {
    s = s.replace(/^[^\p{L}\d]+|[^\p{L}\d%).]+$/gu, '').replace(/\s+/g, ' ').trim();
    const letters = s.replace(/[^\p{L}]/gu, '');
    if (letters && letters === letters.toUpperCase()) {
      s = s.toLowerCase().replace(/(\d)\s?(l|cl|ml|g|gr|kg)\b/g, (_, a, b) => a + (b === 'l' ? 'L' : b));
      s = s.replace(/[a-zñ]+/g, w => ACC[w] || w).replace(/\p{L}/u, c => c.toUpperCase());
    }
    return s;
  }

  function findDate(rows, today) {
    const t = today || new Date(), max = new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1);
    let any = null;
    for (const raw of rows) {
      const s = raw.replace(/(\d)\s?([\/.\-])\s?(?=\d)/g, '$1$2');
      for (const m of s.matchAll(/(?<!\d)(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?!\d)|(?<!\d)(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})(?!\d)/g)) {
        let [y, mo, d] = m[1] ? [+m[1], +m[2], +m[3]] : [+m[6], +m[5], +m[4]];
        if (y < 100) y += 2000;
        const dt = new Date(y, mo - 1, d);
        if (dt.getMonth() !== mo - 1 || dt.getDate() !== d || y < 2015 || dt >= max) continue;
        const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (/\d{1,2}:\d{2}/.test(s)) return iso;   // la fecha que lleva hora es la de la compra
        any = any || iso;
      }
    }
    return any;
  }

  function findStore(rows) {
    const all = norm(rows.join(' '));
    const head = norm(rows.slice(0, 8).join(' '));
    for (const src of [head, all]) for (const [n, re] of STORES) if (re.test(src)) return n;
    const first = rows.slice(0, 5).find(r => r.replace(/[^\p{L}]/gu, '').length >= 4 && !/\d{5}/.test(r));
    return first ? pretty(first.replace(/,?\s*s\.?\s?[al]\.?u?\.?\b.*$/i, '')) : '';
  }

  function parse(input, today) {
    const rows = (typeof input[0] === 'string' || !input.length ? input : toRows(input)).map(clean).filter(Boolean);
    const items = [];
    let pending = null, total = null, paid = null, closed = false;
    const push = (name, qty, unit, tot, lead) => {
      const it = { raw: name.trim(), name: pretty(name), qty, unit, total: r2(tot), lead };
      items.push(it); return it;
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], n = norm(row), m = row.match(END);
      const price = m ? num(m[2]) * (m[1] || m[3] ? -1 : 1) : null;
      if (TOTAL.test(n) && !NOTTOTAL.test(n)) {
        let v = price;
        if (v == null && rows[i + 1] && /^[^\p{L}]*\d+[.,]\d{2}\D{0,5}$/u.test(rows[i + 1])) v = num(rows[i + 1].match(/\d+[.,]\d{2}/)[0]);
        if (v != null && total == null) total = v;
        if (items.length) closed = true;
        pending = null;
        continue;
      }
      if (PAY.test(n) && price != null && paid == null) paid = price;
      if (closed) continue;

      const w = row.match(WEIGHT), x = !w && row.match(MULT), l = !w && !x && row.match(TLUM);
      const hit = w && w[3] ? w : x || l;
      if (hit && !(price < 0) && !/^(dto|desc|cupon|ahorro|promo|vale)/.test(n)) {
        const unit = w ? 'kg' : 'ud';
        const qty = w ? num(w[1]) : +(x ? x[1] : l[2]), up = num(w ? w[3] : x ? x[2] : l[1]);
        const before = row.slice(0, hit.index).trim(), after = row.slice(hit.index + hit[0].length);
        const am = after.match(new RegExp('(-\\s?)?' + P));
        const tot = am ? num(am[2]) : r2(qty * up);
        const hasName = before.replace(/[^\p{L}]/gu, '').length >= 3;
        const last = items[items.length - 1];
        if (qty > 0) {
          if (hasName) { push(before.replace(/^\d{1,2}\s+(?=\p{L})/u, ''), qty, unit, tot); pending = null; }
          else if (pending) { push(pending, qty, unit, tot); pending = null; }
          else if (last && last.qty === 1 && Math.abs(last.total + (last.off || 0) - qty * up) < .035) { last.qty = qty; last.unit = unit; last.lead = null; }
          else if (last && last.qty === 1 && Math.abs(last.total - up) < .005 && am) { last.qty = qty; last.total = tot; }
          continue;
        }
      }

      if (price == null) {
        const letters = row.replace(/[^\p{L}]/gu, '').length;
        pending = letters >= 3 && !SKIP.test(n) && !/\d{2}[:/]\d{2}|\d{5}/.test(row) && !/^(eur|euros?)$/.test(n) ? row.replace(/^\d{1,2}\s+(?=\p{L})/u, '') : null;
        continue;
      }
      let name = row.slice(0, m.index + (m[0].match(/^[^\d-]/) ? 1 : 0)).trim();
      const nn = norm(name), letters = name.replace(/[^\p{L}]/gu, '').length;
      if (letters >= 2 && SKIP.test(nn) && !DISC.test(nn)) { pending = null; continue; }

      if (price < 0 || (DISC.test(nn) && /^(dto|desc|cupon|ahorro|promo|vale)/.test(nn))) {
        const neg = -Math.abs(price), last = items[items.length - 1];
        if (last && last.total + neg > 0 && !/cupon|total|vale/.test(nn)) { last.total = r2(last.total + neg); last.off = r2((last.off || 0) - neg); }
        else push(letters >= 2 ? name : 'Descuento', 1, 'ud', neg);
        pending = null; continue;
      }
      if (letters < 2) {               // solo un precio: es del nombre de la fila anterior
        if (pending) { push(pending, 1, 'ud', price); pending = null; }
        continue;
      }
      let lead = null, qty = 1, unitPrice = null;
      const two = name.match(new RegExp('^(.*\\S)\\s+' + P + '\\s?(?:€|eur)?$', 'i'));
      if (two) { unitPrice = num(two[2]); name = two[1]; }
      const lm = name.match(/^(\d{1,3})\s+(?=\p{L})/u);
      if (lm) lead = +lm[1];
      if (unitPrice) {
        const q = price / unitPrice;
        if (lead && Math.abs(lead * unitPrice - price) < .035) { qty = lead; name = name.slice(lm[0].length); lead = null; }
        else if (Math.abs(q - Math.round(q)) < .01 && q >= 1 && q < 100) qty = Math.round(q);
      }
      push(name, qty, 'ud', price, lead);
      pending = null;
    }

    // En tickets tipo Mercadona casi todas las filas empiezan por la cantidad.
    const leads = items.filter(i => /^\d{1,3}\s+\p{L}/u.test(i.raw)).length;
    for (const it of items) {
      if (it.lead && it.lead < 100 && (it.lead === 1 || leads >= Math.max(2, items.length * .4))) {
        it.qty = it.lead; it.raw = it.raw.replace(/^\d{1,3}\s+/, ''); it.name = pretty(it.raw);
      }
      delete it.lead;
    }
    const sum = r2(items.reduce((s, i) => s + i.total, 0));
    if (total == null) total = paid;
    return { store: findStore(rows), date: findDate(rows, today), total: total ?? sum, totalRead: total != null, sum, items, rows };
  }

  // Une las páginas de un ticket largo quitando las filas repetidas en el solape.
  function joinPages(pages) {
    let out = [];
    for (const p of pages) {
      const rows = toRows(p); let cut = 0;
      for (let k = Math.min(12, rows.length, out.length); k >= 2; k--)
        if (out.slice(-k).every((r, i) => norm(r) === norm(rows[i]))) { cut = k; break; }
      out = out.concat(rows.slice(cut));
    }
    return out;
  }

  const api = { norm, num, r2, pretty, toRows, joinPages, parse };
  if (typeof module !== 'undefined') module.exports = api; else root.Ticket = api;
})(this);
