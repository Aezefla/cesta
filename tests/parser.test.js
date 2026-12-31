const T = require('../App/www/parser.js'), assert = require('assert');
const hoy = new Date(2026, 11, 25);
const cases = {
  mercadona: { rows: ['MERCADONA, S.A.  A-46103834', 'C/ COLON 12', '46004 VALENCIA', 'TELÉFONO: 960000000', '19/12/2026 19:32  OP: 123456', 'FACTURA SIMPLIFICADA: 2222-013-111111',
    'Descripción  P. Unit  Importe', '1 LECHE SEMI 1L  0,88', '6 AGUA MINERAL 1,5L  0,27  1,62', '1 PAN DE MOLDE  1 , 35', '1 PLATANO', '0,745 kg  1,99 €/kg  1,48', '2 YOGUR GRIEGO  1,50  3,00',
    'TOTAL (€)  8,33', 'TARJETA BANCARIA  8,33', 'IVA  BASE IMPONIBLE (€)  CUOTA (€)', '10%  7,57  0,76'],
    store: 'Mercadona', date: '2026-12-19', total: 8.33, n: 5, has: [['Plátano', .745, 'kg', 1.48], ['Agua mineral 1,5L', 6, 'ud', 1.62], ['Yogur griego', 2, 'ud', 3], ['Pan de molde', 1, 'ud', 1.35]] },
  lidl: { rows: ['LIDL SUPERMERCADOS S.A.U.', 'NIF A60195278', 'EUR', 'Leche entera  0,86 A', 'Tomate rama  1,12 B', '0,562 kg x 1,99 EUR/kg', 'Yogur natural  0,99 x  2  1,98 A', 'Queso curado  4,49 B', 'Promo Lidl Plus  -0,90', 'Total  7,55', 'Entregado  7,55', '20.12.26 11:04'],
    store: 'Lidl', date: '2026-12-20', total: 7.55, n: 4, has: [['Tomate rama', .562, 'kg', 1.12], ['Yogur natural', 2, 'ud', 1.98], ['Queso curado', 1, 'ud', 3.59]] },
  carrefour: { rows: ['CENTROS COMERCIALES CARREFOUR SA', 'CEBOLLA MALLA 1KG  1,29', 'CERVEZA LATA 33CL', '6 x ( 0,55 )  3,30', 'DETERGENTE  8,95', 'DTO. 2a UNIDAD  2,00-', '=====', '3 ARTICULOS TOTAL A PAGAR  11,54', 'TARJETA  11,54', '21/12/2026  18:20'],
    store: 'Carrefour', date: '2026-12-21', total: 11.54, n: 3, has: [['Cerveza lata 33cl', 6, 'ud', 3.3], ['Detergente', 1, 'ud', 6.95]] },
  ocrMalo: { rows: ['Frutas Paco', '3/12/2026', 'MANZANA GOLDEN  O,95', 'PERA CONFERENCIA  1.2O', '2 x 0,60', 'TOTAL', '2,15 €'],
    store: 'Frutas Paco', date: '2026-12-03', total: 2.15, n: 2, has: [['Pera conferencia', 2, 'ud', 1.2]] },
  sinTotal: { rows: ['ALDI', 'Pan  1,00', 'Huevos L 12  2,79', 'Tarjeta  3,79'], store: 'Aldi', date: null, total: 3.79, n: 2, has: [['Huevos L 12', 1, 'ud', 2.79]] },
  lidlOfertas: { rows: ['LIDL SUPERMERCADOS S.A.U.', 'Pechuga pavo  1,99 B', 'Desc. Lidl Plus  -0,40', 'Uva blanca  2,78 A', '0,930 kg x 2,99 EUR/kg', 'Promo Lidl Plus  -0,56', 'Yogur griego  1,29 x 2  2,58 B', 'DTO. 20%  -0,52', 'Cupón Lidl Plus  -1,00', 'Total  4,87', '23/12/2026 18:01'],
    store: 'Lidl', date: '2026-12-23', total: 4.87, n: 4, has: [['Pechuga pavo', 1, 'ud', 1.59, .4], ['Uva blanca', .93, 'kg', 2.22, .56], ['Yogur griego', 2, 'ud', 2.06, .52]] },
  vacio: { rows: [], store: '', date: null, total: 0, n: 0, has: [] }
};
for (const [k, c] of Object.entries(cases)) {
  const r = T.parse(c.rows, hoy);
  try {
    assert.equal(r.store, c.store); assert.equal(r.date, c.date); assert.equal(r.total, c.total); assert.equal(r.items.length, c.n);
    if (r.items.length) assert.equal(r.sum, c.total);
    for (const [n, q, u, t, off] of c.has) { const i = r.items.find(i => i.name === n); assert(i, 'falta ' + n); assert.deepEqual([i.qty, i.unit, i.total], [q, u, t], n); if (off) assert.equal(i.off, off, n); }
    console.log('ok  ', k);
  } catch (e) { console.log('FALLO', k, e.message, JSON.stringify({ ...r, rows: undefined }, null, 1)); process.exitCode = 1; }
}
// La letra del IVA mal leída no puede hacer desaparecer un producto
for (const fin of ['0,95 A', '0,95 Д', '0,95 4', '0,95 A.', '095 A', '0,95 €A', '0,95 -A', '0,95 *', '0,95€']) {
  const r = T.parse(['LIDL', 'Pan  1,00 A', 'Leche entera  ' + fin, 'Total  1,95'], hoy);
  if (r.sum !== 1.95 || r.items.length !== 2) { console.log('FALLO final', fin, JSON.stringify(r.items)); process.exitCode = 1; }
}
console.log('ok   letra del IVA');
// Foto inclinada: las dos columnas siguen casando
const s = .06, ch = []; ['Leche 0,88', 'Pan 1,35', 'Arroz 1,20', 'Aceite 6,45'].forEach((t, i) => { const [a, b] = t.split(' '), y = .1 + i * .035;
  ch.push({ t: a, x: .1, y: y + .1 * s, w: .2, h: .022, s }, { t: b, x: .8, y: y + .8 * s, w: .1, h: .022, s }); });
assert.deepEqual(T.toRows(ch.reverse()), ['Leche  0,88', 'Pan  1,35', 'Arroz  1,20', 'Aceite  6,45']); console.log('ok   inclinado');
