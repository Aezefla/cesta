// Precio normal, ofertas y subidas reales. Sin navegador: se prueba con `node tests/prices.test.js`.
(function (root) {
  const days = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);

  /* Cada compra llega con {date, store, unit, qty, total, off, deal}, en orden de fecha:
     off = descuento que ponía el ticket; deal = lo que ha marcado el usuario (true / false).
     Añade: price (lo pagado), reg (precio normal), offer (era oferta) y known (el precio normal es fiable). */
  function annotate(buys) {
    const groups = new Map();
    for (const b of buys) {
      const off = Math.max(0, b.off || 0);
      b.price = b.total / b.qty; b.reg = (b.total + off) / b.qty;
      b.offer = b.deal === false ? false : off > 0 || b.deal === true; b.known = !b.offer || off > 0; b.guess = false;
      const k = b.store + '|' + b.unit; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(b);
    }
    for (const g of groups.values()) {
      const near = (i, s) => { for (let j = i + s; g[j]; j += s) if (g[j].known) return g[j]; return null; };
      // Una bajada que luego vuelve al precio de antes era una oferta, aunque el ticket no lo dijera
      g.forEach((b, i) => {
        if (b.offer || b.deal === false) return; const p = near(i, -1); if (!p || b.reg > p.reg * .92) return;
        const back = g.slice(i + 1).find(x => x.known && x.reg > b.reg * 1.05); if (back && back.reg >= p.reg * .92 && back.reg <= p.reg * 1.25 && days(b.date, back.date) <= 120) { b.offer = b.guess = true; b.known = false; }
      });
      g.forEach((b, i) => { if (b.offer && !b.known) { const n = near(i, -1) || near(i, 1); b.reg = n ? Math.max(n.reg, b.price) : b.price; } });
    }
    return buys;
  }

  // Cambio del precio normal en la última tienda. sure = false si puede no ser una subida de verdad.
  function change(buys) {
    const l = [...buys].reverse().find(b => b.known); if (!l) return null;
    const same = buys.filter(b => b.known && b.store === l.store && b.unit === l.unit && b.date < l.date); if (!same.length) return null;
    const b = same[same.length - 1], pct = (l.reg / b.reg - 1) * 100;
    const seen = same.filter(x => Math.abs(x.reg / b.reg - 1) < .05).length;      // veces que se pagó el precio antiguo
    return { b, l, pct, sure: pct < 60 && pct > -50 && !(pct > 15 && seen < 2) };
  }

  // Comparación a largo plazo para saber cuánto ha subido la cesta
  function longRise(buys, now) {
    const l = [...buys].reverse().find(b => b.known); if (!l || days(l.date, now) > 60) return null;
    const old = buys.filter(x => x.known && x.store === l.store && x.unit === l.unit && days(x.date, l.date) >= 90 && days(x.date, l.date) <= 400); if (!old.length) return null;
    const s = old.slice(0, 3).sort((a, b) => a.reg - b.reg), b = s[s.length >> 1], r = l.reg / b.reg - 1;
    return r > .6 || r < -.5 || (r > .25 && old.length < 2) ? null : { r, w: l.reg * l.qty, days: days(b.date, l.date) };
  }

  // Precio normal de hoy en cada tienda (la última vez que se vio)
  function byStore(buys, now, max = 240) {
    const m = new Map();
    for (const b of buys) if (days(b.date, now) <= max && (b.known || !m.has(b.store) || !m.get(b.store).known)) m.set(b.store, b);
    return [...m.values()].map(b => ({ ...b, paid: b.price, price: b.reg })).sort((a, b) => a.price - b.price);
  }
  const bestOffer = (buys, now, max = 150) => buys.filter(b => b.offer && b.price < b.reg * .98 && days(b.date, now) <= max).sort((a, b) => a.price - b.price)[0] || null;

  const api = { annotate, change, longRise, byStore, bestOffer };
  if (typeof module !== 'undefined') module.exports = api; else root.Prices = api;
})(this);
