# Cesta

App personal de iPhone (también iPad) para la compra: escanea tickets, guarda precios, saca estadísticas y lleva la lista. La usa una sola persona, que no programa: **explica en español y sin tecnicismos, y haz tú todo lo que puedas** (subir, compilar, comprobar y entregar el `.ipa`).

## Lo que ha pedido el usuario
- Se instala con un `.ipa` mediante Sideloadly desde Windows, con Apple ID gratuito (caduca a los 7 días y se reinstala encima). No tiene Mac.
- Fácil de usar, rápida y con funciones útiles.
- Sin recuadro rojo de selección al tocar cosas.
- En modo oscuro todo se tiene que leer, también lo que escribe en los campos.
- Gráficos, incluido el circular con el tipo de comida que más compra cada mes.
- Usar sus tickets de Lidl y destacar las ofertas. En cada producto del ticket: precio original y si lleva descuento.
- **Una subida nunca puede parecer mayor de lo que es**: comprar en oferta y luego a precio normal no es una subida.

## Cómo está hecha
Interfaz web dentro de un `WKWebView`, sin dependencias ni internet. Swift solo hace lo que la web no puede.

| Archivo | Qué hace |
|---|---|
| `App/www/index.html` | Estilos (variables con `light-dark()`) y estructura |
| `App/www/app.js` | Estado, pantallas (`vList`, `vTickets`, `vStats`, `vMore`), ventanas (`sheet`, `editor`, `prodSheet`) y acciones (objeto `A`, por `data-a`) |
| `App/www/charts.js` | Gráficos. Cada grupo de comida tiene un color fijo (`GROUPS`, `--g0`…`--g8`) |
| `App/www/parser.js` | Texto reconocido → filas → tienda, fecha, total, productos y descuentos |
| `App/www/prices.js` | Precio normal, ofertas, subidas y comparación entre tiendas |
| `App/Main.swift` | Ventana, escáner, fotos, PDF, compartir y mensajes con la web |
| `App/Support.swift` | Guardado (`Store`), lectura con Vision (`TextReader`), caducidad (`Expiry`) |
| `project.yml` | Proyecto de XcodeGen: versión, permisos y atajos del icono |

- **Puente:** la web llama a `call('orden', {...})` y Swift responde en el `switch` de `userContentController`. Órdenes: `load save scan pick file opened photo delPhotos reread share import awake info remind tap bar`. Sin iPhone, usa `localStorage`.
- **Datos:** `Documents/cesta.json` (con copia anterior) y fotos en `Documents/tickets/`.
  `{v, tickets:[{id, at, store, date, total, items, photos}], list, alias, budget, tpl, copy}`
  Producto: `{raw, name, qty, unit, total, cat, off?, deal?}`
  - `total`: lo pagado, con el descuento ya restado. `off`: descuento en euros. **Precio original = `total + off`.**
  - `deal`: lo que marca el usuario (`true` oferta, `false` no lo era). `raw`: texto del ticket; `alias` recuerda sus correcciones.
- **Precios:** `annotate()` añade `price` (pagado), `reg` (normal), `offer` y `known`. Subidas y comparaciones usan `reg`; los gastos usan `total`. Lo dudoso va a «Subidas sin confirmar».

## Reglas
- No cambies `com.aezefla.cesta` ni rompas el formato de los datos: perdería sus tickets. Los campos nuevos, opcionales y con valor por defecto en `blank()`.
- Todo texto que venga de tickets o del usuario pasa por `esc()` antes de ir a HTML.
- iOS mínimo 17.5 (lo exige `light-dark()`).
- El repositorio es público: no subas tickets reales, copias de datos ni claves.
- En cada entrega sube la versión en `project.yml` (`MARKETING_VERSION` y `CURRENT_PROJECT_VERSION`) y en `vMore()`.

## Probar
```
node tests/parser.test.js     # lector de tickets
node tests/prices.test.js     # ofertas y subidas
python3 tests/navegador.py    # interfaz en Chrome, modo claro y oscuro
```
Si un ticket real se lee mal, añade primero sus filas como caso en `parser.test.js`, sin datos personales.
Para ver la app, abre `App/www/index.html` en Chrome con 390 px de ancho y pulsa «Verla con datos de ejemplo».

## Compilar y entregar
- Cada subida lanza **Actions > Crear IPA** en tres tipos de Mac; vale el primero que termine. Artefactos: `Cesta-ipa-*` (el `.ipa`, sin firmar) y `capturas-*` (pantallas y lectura de tickets en un simulador, con las filas en `rows`).
- **La cola puede durar horas**, y una subida nueva cancela la anterior. Junta los cambios y usa `[skip ci]` si no hace falta compilar.
- Si solo cambia `App/www`, no hace falta esperar: sustituye `Payload/Cesta.app/www` en el último `.ipa` compilado, cambia la versión en su `Info.plist` (binario; `plistlib`) y vuelve a comprimir `Payload`. Sideloadly lo firma al instalar. No sirve si la web usa una orden de Swift nueva.

## Estado (31-12-2026, versión 1.3.1)
Hecho: lista, modo compra, listas guardadas, escáner, fotos, PDF, estadísticas, gráficos, ofertas, copias de seguridad, CSV y aviso de caducidad.

Sin comprobar en un iPhone real: cámara, notificación de caducidad, atajos del icono, abrir un PDF desde otra app y reinstalar conservando los datos. El lector solo se ha probado con tickets inventados.

Ideas pendientes:
1. Probar con tickets reales, sobre todo capturas de Lidl Plus, y ajustar el lector. Es lo que más mejora la app.
2. Cuando los productos no sumen el total, enseñar las líneas del ticket que no se han entendido.
3. Reconocer como el mismo producto nombres distintos entre tiendas (ahora se juntan a mano en «Corregir»).
4. Sincronizar iPhone y iPad. Con Apple ID gratuito no hay iCloud para la app.
5. Importar de Lidl Plus. No hay API oficial: el usuario **no lo ha aprobado**. Puede ir contra sus condiciones y afectar a su cuenta; pregúntale antes.
