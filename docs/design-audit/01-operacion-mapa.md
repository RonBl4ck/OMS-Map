# Fase 3A — Auditoría de Diseño: 1. Operación / Mapa (`primaryView: map`)

**Fecha:** 2026-12-08  
**Alcance auditado (solo lectura; sin cambios de código):**
- **HTML:** `#map`, `#mapSearchToolbar`, `#addressResultBox`, `#mapCurrentDistrictHud`, `#mapEmojiLegend`, `#sedLayersModalOverlay`, `#criticalSedDrawer` (inyectado) en [index.html](../../index.html).
- **CSS:** [10-map.css](../../assets/css/10-map.css), [20-map-leaflet.css](../../assets/css/20-map-leaflet.css) y las secciones de `#criticalSedDrawer` en [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) *(más verificación de cascada en [30-tables-modals.css](../../assets/css/30-tables-modals.css), [30-responsive.css](../../assets/css/30-responsive.css) y [90-modern.css](../../assets/css/90-modern.css))*.
- **JS:** [10-map.js](../../assets/js/10-map.js), [mapManager.js](../../assets/js/components/mapManager.js), [markersManager.js](../../assets/js/components/markersManager.js), [sedCloudsManager.js](../../assets/js/components/sedCloudsManager.js), [jcAreasManager.js](../../assets/js/components/jcAreasManager.js), [mapPopups.js](../../assets/js/templates/mapPopups.js), [35-critical-panel.js](../../assets/js/35-critical-panel.js).

**Contexto evaluado:** Sesión autenticada (`PLUZ`, 499 incidencias en mapa, 505 registros totales, 311 SEDs críticas) en **Desktop (`1440×900` y `1366×768`)** y **Móvil (`390×844`)**.

---

## 1. UI/UX Pro Max + Contraste de Patrones (Mapas Operativos)

> **Nota sobre Mobbin:** `mobbin_mobbin:search_screens` devolvió rechazo de licencia (*"Mobbin MCP requires a paid plan. Upgrade at https://mobbin.com/pricing"*). Siguiendo la regla del conector, no se reintentó ni se fabricaron referencias de Mobbin; la evaluación de patrones se apoya en `ui-ux-pro-max` (`ux-guidelines.csv`), [DESIGN.md](../../DESIGN.md) y [ux_audit/03_ux_audit.md](../../ux_audit/03_ux_audit.md).

### 1.1 Jerarquía visual y saturación de controles flotantes / HUDs sobre el mapa
1. **Colisión física entre `#mapSearchToolbar`, `.top-navbar` y controles nativos de Leaflet (Crítico):**
   - **Desktop (`1440×900` y `1366×768`):** `.map-top-controls` aplica `top: 10px` ([10-map.css:4](../../assets/css/10-map.css#L4)) **y además** `.search-container-map` aplica `top: calc(var(--shell-height) + 12px)` ([20-map-leaflet.css:666](../../assets/css/20-map-leaflet.css#L666)), resultando en `y = 90px`. Como `.top-navbar` mide `97px` reales (`AUD-019`, registrado como `Global`), `#mapSearchToolbar` **se solapa 7 px debajo del shell**.
   - **Control de capas base (`.leaflet-control-layers`) totalmente inaccesible:** Al usar `position: 'topright'` ([mapManager.js:114](../../assets/js/components/mapManager.js#L114), [10-map.js:98](../../assets/js/10-map.js#L98)), su bounding box queda en `y = 10..58px` tanto en `1440×900`, `1366×768` como en `390×844` — **100% oculto detrás de `.top-navbar` (`z-index: 3150`, `bottom: 97px` desktop / `123px` móvil)**, impidiendo cambiar entre CARTO Voyager, Positron, Dark, OSM y Satélite.
   - **Solapamiento HUD de Distrito vs. Botón de Leyenda en móvil (`390×844`):** `#mapCurrentDistrictHud` queda en `x: 10..217, y: 753..778` ([20-map-leaflet.css:1537-1542](../../assets/css/20-map-leaflet.css#L1537-L1542), `bottom: 66px`) y `#btnToggleMapLegend` queda en `x: 10..122, y: 726..770` ([30-responsive.css:239-245](../../assets/css/30-responsive.css#L239-L245), `bottom: 74px`), **montándose directamente uno encima del otro**.
2. **Sobrecarga de fila en `#mapSearchToolbar` (`1440×900` y `1366×768`):**
   - Con perfil `PLUZ`, el toolbar muestra **11 controles visibles simultáneamente** (`searchTypeMap`, `inputTicket`, 7 dropdowns multi-select, `btnMapFiltros`, `btnLimpiar`), provocando salto a **2 filas completas (`h = 102px`, `y = 90..192px`)** incluso a `1440px` de ancho. Además mezclan alturas dispares en la misma fila: `inputTicket` (`29px`), `btnLimpiar` (`29px`), `searchTypeMap` (`31px`) y `.multiselect-btn` (`38px`) — violando la altura mínima desktop de `34px` ([DESIGN.md:277](../../DESIGN.md#L277)) y la alineación base.
   - Según la regla *Chip Collection Reflow* y *Fixed Positioning* de `ui-ux-pro-max`, los filtros de baja frecuencia (p. ej. `Día`, `Empresa`, `Estado (PLUZ)`) en mapas operativos tipo consola de despacho deben mantenerse en una sola fila compacta o colapsarse tras un popover/drawer unificado de filtros avanzados, preservando >80% del lienzo cartográfico libre (`1366×768` hoy pierde `192px` arriba + `341px` de leyenda abierta a la derecha).
3. **Saturación en esquina inferior y leyenda expandida por defecto:**
   - `#mapLegendContent` mide `224×341px` y abre expandido por defecto en desktop (`min-width: 769px` en [mapManager.js:802](../../assets/js/components/mapManager.js#L802)); en `1366×768` llega desde `y = 361px` hasta `y = 702px`, dejando solo `79px` debajo de `.map-locate-control` (`bottom: 282px`) y ocupando espacio cartográfico valioso.
   - En móvil (`390×844`), el bottom-sheet colapsado mide solo `66px` (bien: libera `>75%` del mapa), pero al expandirse sube a `523px` (`y = 321..844`), dejando apenas `198px` visibles de mapa entre navbar (`123px`) y bottom-sheet (`321px`).
4. **Legibilidad y ergonomía de popups (`mapPopups.js`):**
   - La estructura en 3 zonas (`__top` fijo con título + banner de plazo, `__scroll` con grilla de 2 columnas y tarjetas colapsables, `__actions` fijo al pie) sigue un patrón sólido para mapas densos.
   - **Fricciones detectadas:**
     - **Botones de enlace rotos visualmente por Leaflet (Crítico):** En los popups reales, `<a class="oms-popup__btn oms-popup__btn--maps">` y `<a class="oms-popup__btn oms-popup__btn--primary">` pierden su color de texto ante `.leaflet-container a { color: #0078A8; }` de Leaflet (`specificity (0,2,1)` > `(0,1,0)`). Renderizan texto azul `#0078A8` sobre verde `#6cab5e` y sobre azul `#3c5a9f`.
     - **Franja `IMPORTANTE` truncada:** `.oms-popup__important-name` usa `white-space: nowrap; text-overflow: ellipsis` sin permitir expandir o leer el titular completo en móvil táctil (donde `title="..."` no funciona).
     - **Títulos y enlaces compactos:** `➕ Reportar Novedad` mide `24px` de alto en desktop (`h: 24px`) y los 3 botones inferiores `28–30px`, debajo de `34px` desktop y `44px` móvil.
5. **Ergonomía de `#sedLayersModalOverlay` y `#criticalSedDrawer`:**
   - **`#sedLayersModalOverlay`:** Diseño claro en 2 columnas (`grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr))`), pero `#btnClearSedLayerForm` mide apenas `18px` de alto en móvil (`44px` requeridos) y el flujo de edición/creación no tiene confirmación visual en línea cuando la lista de SEDs contiene códigos inválidos o duplicados.
   - **`#criticalSedDrawer`:**
     - **Bug de CSS roto en producción ([40-drawers-charts.css:1748-1772](../../assets/css/40-drawers-charts.css#L1748-L1772)):** El bloque `@media (max-width: 480px)` cierra prematuramente en la línea 1752 (`}`), dejando las reglas móviles de `.range-pill`, `.critical-insights-grid { grid-template-columns: 1fr !important; }`, `.critical-table-wrapper` y `.critical-drawer-close` (`44px !important`) aplicadas **globalmente en desktop**, además de una llave huérfana `}` en la línea 1772. Eso rompe la grilla `1fr 1fr` de `.critical-insights-grid` en desktop.
     - **Móvil `390×844`:** `.critical-drawer` queda en `x = 16px, width = 374px` (deja una franja de `16px` a la izquierda por `max-width: 96vw` en [40-drawers-charts.css:623](../../assets/css/40-drawers-charts.css#L623) aunque tenga `width: 100% !important`). Su header mide `141px` porque no apila el título sobre las acciones (`📍 Ver en Mapa`, expandir `32×32px`, cerrar `44×44px`).
     - **Scroll doble en móvil:** `.critical-table-wrapper` (`clientWidth: 305px`, `scrollWidth: 577px`) exige scroll horizontal dentro de un drawer con scroll vertical en `390×844`, cuando [DESIGN.md:224](../../DESIGN.md#L224) exige tarjetas apiladas o vista compacta sin doble scroll en móvil.

---

## 2. Auditoría de Accesibilidad (Axe Core `4.10.2` + Revisión Manual Teclado/ARIA)

### 2.1 Resultados de Axe Core `4.10.2` sobre DOM vivo
| Escenario evaluado | Regla Axe | Impacto | Conteo / Selector | Detalle |
| :--- | :--- | :--- | :--- | :--- |
| Mapa con `#btnMapFiltros` y `#mapMultiDia` abiertos | `0` violaciones (`wcag2a/aa/21a/21aa/best-practice`) | — | — | `color-contrast` marcado `incomplete` por fondos translúcidos sobre `<canvas>`/tiles Leaflet; `link-in-text-block` en atribución Leaflet. |
| Popup de marcador abierto (`#2600276934`) | **`heading-order`** | Moderate | `.oms-popup__title` (`<h4>`) | Salta de `<h1>` (`#shellMainHeading`) a `<h4>` en [mapPopups.js:642](../../assets/js/templates/mapPopups.js#L642), [mapPopups.js:767](../../assets/js/templates/mapPopups.js#L767) y fallback [10-map.js:647](../../assets/js/10-map.js#L647). |
| `#sedLayersModalOverlay` abierto | `0` violaciones | — | — | Usa `ModalA11y` correctamente. |
| `#criticalSedDrawer` abierto (con datos y con tabla vacía) | **`heading-order`** (`AUD-018`) | Moderate | `.critical-section-title` (`<h4>`) | Salta de `<h2>` (`#criticalSedTitle` en [35-critical-panel.js:80](../../assets/js/35-critical-panel.js#L80)) a `<h4>` en [35-critical-panel.js:128,144,153,167](../../assets/js/35-critical-panel.js#L128). |

### 2.2 Hallazgos críticos de accesibilidad fuera del alcance automático de Axe
1. **Local de `AUD-013` — `.critical-table` y `.critical-table-wrapper` ([35-critical-panel.js:178-192](../../assets/js/35-critical-panel.js#L178-L192)):**
   - Al inyectarse el drawer en el DOM (`ensureCriticalPanelDom`), `#criticalEventsTableBody` arranca **vacío** (`<!-- Filas dinámicas -->`) sin fila vacía accesible (`<td colspan="5">`), disparando `th-has-data-cells` si se inspecciona antes del primer render o si falla el render.
   - `.critical-table-wrapper` (`overflow-x: auto` en [40-drawers-charts.css:1180](../../assets/css/40-drawers-charts.css#L1180)) carece de `tabindex="0"`, `role="region"` y `aria-label="Historial de intervenciones de la SED"` (`scrollable-region-focusable`).
2. **Controles interactivos sin soporte de teclado (`WCAG 2.1.1 Keyboard`, Crítico):**
   - **Filas de llaves en `#criticalSedDrawer` ([35-critical-panel.js:1117](../../assets/js/35-critical-panel.js#L1117)):** `<div class="critical-key-row" onclick="toggleCriticalKeyFilter(...)" role="button" tabindex="0">` tiene `role="button"` y `tabindex="0"`, pero **ningún manejador `keydown` para `Enter` / `Space`**. Es inoperable desde teclado (o debe convertirse en `<button type="button">`).
   - **Chip de filtro activo de llave ([35-critical-panel.js:168](../../assets/js/35-critical-panel.js#L168)):** `<div id="criticalKeyFilterTag" onclick="setCriticalKeyFilter('ALL')">` no es `<button>`, ni tiene `role="button"`, `tabindex="0"` o `aria-label`.
3. **Campos de búsqueda y botones sin nombre accesible explícito o estado ARIA:**
   - `#inputTicket` ([index.html:157](../../index.html#L157)) y `#criticalTableSearchInput` ([35-critical-panel.js:175](../../assets/js/35-critical-panel.js#L175)) dependen únicamente de `placeholder` (sin `<label>` asociado ni `aria-label`).
   - `#btnToggleMobileFilterBar` ([index.html:147](../../index.html#L147)) carece de `aria-expanded` y `aria-controls="mapFilterContentWrapper"`.
   - Botones `.range-pill` ([35-critical-panel.js:103-107](../../assets/js/35-critical-panel.js#L103-L107)) carecen de `type="button"` y `aria-pressed="true/false"`; el grupo `#criticalRangePills` carece de `role="group"` + `aria-labelledby`.
   - Marcadores Leaflet creados con `keyboard: false` ([markersManager.js:159](../../assets/js/components/markersManager.js#L159), [10-map.js:742](../../assets/js/10-map.js#L742)), excluyendo los marcadores del tab order del teclado (mitigado parcialmente por búsqueda por Ticket/Dirección, pero bloquea navegación cartográfica por teclado).
   - En [35-critical-panel.js:1170](../../assets/js/35-critical-panel.js#L1170), el `<svg>` dentro de `.ticket-copy-btn` carece de `aria-hidden="true"` y el botón carece de `type="button"` y `aria-label` con el número de ticket.
4. **Contraste WCAG 2.1 AA fallido verificado con `dembrandt:check_contrast` (Crítico / Alto):**
   - **`#addressResultBox` en `mapManager.js` ([mapManager.js:201,580,584,627,631,632,646-651,783](../../assets/js/components/mapManager.js#L580)):** `mapManager.js` (activo en el bundle) aún inyecta estilos inline pensados para fondo oscuro sobre un contenedor claro (`rgba(255,255,255,0.96)`):
     - `#7dd3fc` sobre `#ffffff`: **1.67:1** (FALLA AA, req. 4.5:1)
     - `#cbd5e1` sobre `#ffffff`: **1.48:1** (FALLA AA)
     - `#fbbf24` sobre `#ffffff`: **1.67:1** (FALLA AA)
     - `#4ade80` sobre `#ffffff`: **1.74:1** (FALLA AA)
     - `#38bdf8` sobre `#ffffff`: **2.14:1** (FALLA AA)
     - `#f87171` sobre `#ffffff`: **2.77:1** (FALLA AA)
     *(Nota: las clases `.address-result-*` ya existen en [10-map.css:355-417](../../assets/css/10-map.css#L355-L417) y también en el fallback de `10-map.js`, pero `mapManager.js` nunca fue actualizado).*
   - **Acciones de enlace en popup (`.oms-popup__btn--maps` y `--primary`):** Sobreescritos por `.leaflet-container a` (`#0078a8`):
     - `#0078a8` sobre `#6cab5e`: **1.79:1** (FALLA AA)
     - `#0078a8` sobre `#3c5a9f`: **1.35:1** (FALLA AA)
   - **`.critical-toast-title` ([40-drawers-charts.css:1358](../../assets/css/40-drawers-charts.css#L1358)):** `#e63946` (`--plazo-overdue`) sobre `#ffffff` = **4.17:1** (FALLA AA; debe usar `--plazo-overdue-text` `#991b1b` o `--plazo-overdue-bg` `#c81e2b`).
   - **Estados vacíos en `#criticalSedDrawer` ([35-critical-panel.js:1087,1141](../../assets/js/35-critical-panel.js#L1087)):** `#94a3b8` sobre `#ffffff` = **2.56:1** (FALLA AA; debe usar `--ink-muted` `#546377`).
   - **`.jc-area-filter-btn` ([20-map-leaflet.css:1743-1745](../../assets/css/20-map-leaflet.css#L1743-L1745)):** `#ffffff` sobre `#059669` = **3.77:1** (FALLA AA; usar `--pluz-blue` + `#ffffff` o `--pluz-green` + `--pluz-dark`).

---

## 3. Auditoría Dembrandt + Impeccable (Cumplimiento de `00-global-baseline.md`)

### 3.1 Porción local de `AUD-010` — Tokens de Color y Tailwind Drift
| Archivo | Hexes hardcoded (únicos / apariciones) | Colores Tailwind / fuera de token detectados |
| :--- | :---: | :--- |
| [20-map-leaflet.css](../../assets/css/20-map-leaflet.css) | **41 únicos / 88 apariciones** | `#2563eb`, `#16a34a`, `#22c55e`, `#14532d`, `#1e3a8a`, `#9333ea`, `#a855f7`, `#581c87`, `#f59e0b`, `#64748b`, `#94a3b8`, `#334155`, `#facc15`, `#0f766e`, `#5b984e`, `#c82333`, `#0f4c81`, `#fef9c3`, `#dbeafe`, `#1e40af`, `#93c5fd`, `#ffedd5`, `#fdba74`, `#0f172a`, `#e2e8f0`, `#475569`, `#f1f5f9`, `#059669`, `#065f46`, `#166534`, `#7f1d1d`, `#78350f`, `#9a3412` |
| [10-map.css](../../assets/css/10-map.css) | 13 únicos / 32 apariciones *(7 en L18-105 son Shell Global)* | `#991b1b`, `#92400e`, `#dbeafe`, `#fecaca`, `#fde68a`, `#93c5fd`, `#fca5a5`, `#166534`, `#86efac`, `#6b8dd6` (en mapa L211-903) |
| [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (L600-1490, 1736-1772) | 7 únicos / 16 apariciones | `#991b1b`, `#166534`, `#92400e`, `#c82333`, `#cbd5e1`, `#f8fafc` |
| [mapManager.js](../../assets/js/components/mapManager.js) | 10 únicos / 16 apariciones | `#7dd3fc`, `#cbd5e1`, `#fbbf24`, `#4ade80`, `#38bdf8`, `#f87171`, `#94a3b8`, `#2563eb`, `#60a5fa`, `#ffffff` |
| [10-map.js](../../assets/js/10-map.js) | 20 únicos / 17 líneas | `#b91c1c`, `#fee2e2`, `#fca5a5`, `#2b4791`, `#dbeafe`, `#f0f7ff`, `#bae6fd`, `#0369a1`, `#0f172a`, `#334155`, `#dc2626`, `#2563eb`, `#60a5fa`, `#f87171`, `#6d5bd0`, `#8b7de3` (código fallback duplicado) |
| [35-critical-panel.js](../../assets/js/35-critical-panel.js) | 8 únicos / 13 apariciones | `#3c5a9f`, `#2e4885`, `#e63946`, `#c82333`, `#111c38`, `#f8fafc`, `#64748b`, `#94a3b8` |
| [jcAreasManager.js](../../assets/js/components/jcAreasManager.js) & [sedCloudsManager.js](../../assets/js/components/sedCloudsManager.js) | 3 + 2 únicos | `#10b981`, `#059669`, `#065f46`; `#6d5bd0`, `#8b7de3` |

### 3.2 Porción local de `AUD-011` — Reglas Tipográficas `< 11px`
- **[10-map.css](../../assets/css/10-map.css):** 3 reglas locales de Mapa `< 11px` (plus 1 global en L84 `.nav-kpi-title`):
  - `.multiselect-btn:after` `10px` (L557)
  - `.legend-section-divider` `10px` (L784)
  - `.sed-cloud-label` `10px` (L903)
- **[20-map-leaflet.css](../../assets/css/20-map-leaflet.css):** **12 reglas `< 11px`**:
  - `10px`: `.oms-popup__k` (L212), `.oms-popup__important-tag` (L243), `.ticket-cell-badges .btn-ticket-reinc` (L786), `.ticket-cell-badges .badge-suministro-importante` (L792), `.marker-reinc-badge` (L918), `.btn-ticket-reinc` (L945), `.marker-imp-badge` (L975), `.badge-suministro-importante` (L996).
  - `10.5px`: `.sed-critical-link` (L844), `.marker-bulk-order-badge` (L1527), `.contractor-conflict-origin` (L1571), `.jc-area-status-pill` (L1681).
- **JS inline y etiqueta `<small>`:**
  - [mapManager.js:584,631,632](../../assets/js/components/mapManager.js#L584) usa `font-size:10px` inline.
  - En DOM vivo dentro de `#addressResultBox`, `<button class="address-ticket-result">` (`11px`) envuelve `<small>` sin regla explícita, computando **`9.17px`** (`smaller`) para la dirección y la distancia.
  - [10-map.js:595,597,619,620](../../assets/js/10-map.js#L595) usa `font-size:10px` inline en el fallback de popup.

### 3.3 Porción local de `AUD-014` — Sombras, Radios y Espaciado Base 4px
- **Sombras ad-hoc (vs `--shadow-sm / --shadow-md / --shadow-lg`):**
  - `10-map.css`: 8 declaraciones (`0 6px 24px rgba(0,0,0,0.35)` en `.top-navbar`, `0 2px 5px rgba(17,28,56,0.2)` en `.marker-sla-badge`, etc.).
  - `20-map-leaflet.css`: 15 declaraciones (clusters con `0 6px 18px ...`, `.map-current-district-hud` `0 4px 14px ...`, `.marker-bulk-order-badge` `0 2px 6px ...`, `.jc-area-label` `0 3px 10px ...`, `.search-container-map` usa `--shadow-lg` en L669 cuando `DESIGN.md:236` asigna `--shadow-md` a la barra de filtros).
  - `40-drawers-charts.css` (drawer): 2 declaraciones (`0 0 0 3px rgba(...)` y `0 0 0 2px rgba(...)`).
- **Radios fuera de escala oficial (`4px / 6px / 10px / 14px / 9999px`):**
  - `10-map.css`: `8px` (L50), `50%` (L817, L829), `999px` (L848, L900).
  - `20-map-leaflet.css`: `999px` (6 veces: L1487, L1521, L1570, L1613, L1647, L1684), `8px` (L1742 `.jc-area-filter-btn`), y `.search-container-map` usa `--radius-lg` (`14px`, L668) cuando `DESIGN.md:248` define `--radius-md` (`10px`).
  - `40-drawers-charts.css` (drawer): `3px` (L922, L1083, L1090), `8px` (L1757).
- **Espaciados no múltiplos de `4px`:**
  - `10-map.css`: 43 declaraciones (`3px`, `5px`, `6px`, `7px`, `9px`, `10px`, `14px`, `62px`).
  - `20-map-leaflet.css`: 91 declaraciones (`1px`, `2px`, `3px`, `5px`, `6px`, `7px`, `9px`, `10px`, `14px`, `26px`).
  - `40-drawers-charts.css` (drawer): 46 declaraciones (`2px`, `3px`, `6px`, `10px`, `14px`, `18px`, `22px`).

### 3.4 Porción local de `AUD-015` — Inline Styles y `!important` Prescindibles
- **`style="..."` / `.style.*` en alcance de Mapa:**
  - [index.html](../../index.html): 13 `style="display: none;"` en controles de mapa y `#sedLayersModalOverlay` / `#sedLayerModalAlert` (L165–169, 185, 195–197, 267, 304, 1565, 1601) — deberían usar `[hidden]` o clases de estado.
  - [mapManager.js](../../assets/js/components/mapManager.js): 20 ocurrencias (L202–203, 577, 580, 584, 624, 627, 631–632, 646–651, 674, 730, 783, 815).
  - [35-critical-panel.js](../../assets/js/35-critical-panel.js): 18 ocurrencias (L126, 151, 154, 168, 199, 463, 465, 587–591, 937–938, 1087, 1123 [dinámico `%`, legítimo], 1141, 1395, 1423).
  - [10-map.js](../../assets/js/10-map.js): 31 ocurrencias (casi todas en código fallback duplicado + `show/hide` vía `style.display`).
  - [mapPopups.js:348-350,762](../../assets/js/templates/mapPopups.js#L762) (`--sed-accent` CSS custom prop es aceptable), [jcAreasManager.js:129,185](../../assets/js/components/jcAreasManager.js#L185) (`background`/`border-color` dinámico por JC).
- **`!important` en CSS del apartado (57 total en alcance):**
  - `10-map.css`: 18 (`sed-cloud-label` L898–904, `sed-polygon-tooltip` L980–991, `.marker-sla-badge:hover` L1032).
  - `20-map-leaflet.css`: 25 (`.contr-pin-*` L1287–1312, `.is-suministro-*` L908–966, `.leaflet-bottom.leaflet-right` L900–901, `.jc-areas-pane--passthrough` L1601–1606, `.is-sed-critica-pulse` L696–697, etc.).
  - `40-drawers-charts.css` (drawer): 14 (concentrados en L1742–1771, en parte fuera del `@media` por el cierre prematuro de L1752).
- **Cascada rota en móvil (`30-tables-modals.css` vs `30-responsive.css`):**
  - `.custom-multiselect .multiselect-btn { min-height: 38px; }` ([30-tables-modals.css:22-23](../../assets/css/30-tables-modals.css#L22-L23)) vence por especificidad `(0,2,0)` a `.multiselect-btn { min-height: 44px; }` ([30-responsive.css:156-159](../../assets/css/30-responsive.css#L156-L159)), dejando los 7 selectores del mapa en **`38px`** de altura a `390×844`.
- **Código muerto / duplicado detectado:**
  - `#btnToggleSedLayer` referenciado en [sedCloudsManager.js:228](../../assets/js/components/sedCloudsManager.js#L228) y [10-map.js:1640](../../assets/js/10-map.js#L1640) no existe en `index.html`.
  - [10-map.js](../../assets/js/10-map.js) conserva copias completas desfasadas de `applyBaseLayers`, `initMap`, `setupMapMarkers`, `renderAddressResults`, `filterMapMarkers` (que además asigna erróneamente `window.visibleMapLocations = mapLocations` en L1501 en lugar de `visibleLocations`).

### 3.5 Estados límite verificados
1. **Sin resultados de búsqueda:**
   - Modo `SED` / `Alimentador` sin coincidencias: el mapa queda vacío (`0` marcadores) sin ningún mensaje de estado vacío en pantalla (solo `#topNavCount` muestra `0`).
   - Modo `Dirección` sin resultados: `#addressResultBox` muestra texto, pero en `mapManager.js:646` con contraste `1.48:1` (`#cbd5e1` sobre blanco).
2. **0 SEDs críticas / 0 eventos en rango:**
   - `#criticalSedDrawer`: `renderCriticalInsights` renderiza `<span class="insight-desc">` (clase sin estilos definidos en CSS); `renderCriticalKeys` y `renderCriticalEventsTable` muestran texto `#94a3b8` (`2.56:1`); antes de abrirse por primera vez, `#criticalEventsTableBody` carece de fila vacía accesible.
3. **Textos largos en popups:**
   - `.oms-popup__important-name` trunca con `ellipsis` sin expansión táctil; `.oms-popup__v` usa `word-break: break-word` dentro de `.oms-popup__scroll` (`max-height: min(62vh, 460px)`), evitando desbordamiento del popup.
4. **Móvil (`390×844`):**
   - `overflowX: false` en vista base, pero overlap `legend` ↔ `districtHud`, `.leaflet-control-layers` oculto bajo `.top-navbar`, multiselects a `38px`, `#criticalSedDrawer` desplazado `16px` (`width: 374px`), `#btnClearSedLayerForm` de `18px`, y controles internos del drawer `< 44px`.

---

## 4. Plan Priorizado de Cambios Locales — Estado de Ejecución (Fase 3B)

> **Ejecución Fase 3B completada (`2026-12-08`):** Ítems **1 al 10 ejecutados completos** e **ítem 11 ejecutado parcialmente** según alcance aprobado. `AUD-019` permanece registrado como `Global` (solo se usó `var(--shell-height)` sin hardcodear `97px`) y `AUD-016` / motion se difiere a Fase 4.

### Prioridad CRÍTICA — ✅ Completado
1. **✅ Despejar `#mapSearchToolbar` y `.leaflet-control-layers`:** Eliminado `top` duplicado en `.search-container-map` ([20-map-leaflet.css](../../assets/css/20-map-leaflet.css)) y unificado en `.map-top-controls` con `top: calc(var(--shell-height) + var(--space-3))` ([10-map.css](../../assets/css/10-map.css)). Movido `baseLayersControl` a `position: 'bottomright'` en [mapManager.js](../../assets/js/components/mapManager.js) y [10-map.js](../../assets/js/10-map.js); visible y accesible en `1440×900` (`y: 825`) y `390×844` (`y: 695`).
2. **✅ Contraste crítico en `#addressResultBox`:** Reemplazados todos los inline styles heredados de fondo oscuro en [mapManager.js](../../assets/js/components/mapManager.js) por las clases semánticas `.address-result-*` (contraste AA verificado en vivo).
3. **✅ Contraste en botones de enlace de popups:** Añadida especificidad `.leaflet-container a.oms-popup__btn--primary/--maps/--critical` en [20-map-leaflet.css](../../assets/css/20-map-leaflet.css) (`rgb(17,28,56)` sobre verde y `#ffffff` sobre azul/rojo).
4. **✅ Cierre prematuro de `@media (max-width: 480px)`:** Reparado bloque en [40-drawers-charts.css](../../assets/css/40-drawers-charts.css); `.critical-insights-grid` recupera 2 columnas en desktop (`256.5px 256.5px`).

### Prioridad ALTA — ✅ Completado
5. **✅ Teclado, `heading-order` (`AUD-018`) y local `AUD-013`:**
   - `h3.critical-section-title` en [35-critical-panel.js](../../assets/js/35-critical-panel.js) y `h2.oms-popup__title` en [mapPopups.js](../../assets/js/templates/mapPopups.js) / [10-map.js](../../assets/js/10-map.js).
   - Fila vacía inicial en `#criticalEventsTableBody`, `tabindex="0" role="region"` en `.critical-table-wrapper`, `<button type="button">` en `.critical-key-row` y `#criticalKeyFilterTag`, `aria-label` en `#inputTicket` y `#criticalTableSearchInput`, `aria-expanded` sincronizado en `#btnToggleMobileFilterBar` y `aria-pressed` en `.range-pill`.
6. **✅ Móvil `390×844` (targets `≥ 44px` y cero solapamientos):** Separados `#mapEmojiLegend` (`bottom: 108px + safe-area`, `y: 692..736`) y `#mapCurrentDistrictHud` (`y: 753..776`); `.search-container-map .custom-multiselect .multiselect-btn` a `44px`; `#criticalSedDrawer` a `100vw` (`x: 0, w: 390`) y controles de popup, drawer y `#btnClearSedLayerForm` a `44px` en [30-responsive.css](../../assets/css/30-responsive.css) y [40-drawers-charts.css](../../assets/css/40-drawers-charts.css).
7. **✅ Contraste AA y `AUD-010`:** Corregidos `.critical-toast-title` (`--plazo-overdue-text`) y `.jc-area-filter-btn` (`--pluz-blue` + `#ffffff`); eliminados los 41 hexes no blancos en [20-map-leaflet.css](../../assets/css/20-map-leaflet.css), hexes de mapa en [10-map.css](../../assets/css/10-map.css), hexes del drawer en [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) y colores fuera de token en [35-critical-panel.js](../../assets/js/35-critical-panel.js) y [jcAreasManager.js](../../assets/js/components/jcAreasManager.js).

### Prioridad MEDIA — ✅ Completado
8. **✅ Tipografía `< 11px` (`AUD-011`):** Eliminadas todas las reglas locales `< 11px` en `10-map.css`, `20-map-leaflet.css`, `mapManager.js` y `.address-ticket-result small` (`9.17px` → `11px`).
9. **✅ Escala `4px`, alturas, sombras y radios (`AUD-014`):** Controles desktop del toolbar unificados a `36–38px`; `.search-container-map` alineado a `--radius-md` + `--shadow-md`; radios y espaciados normalizados a tokens de [00-tokens.css](../../assets/css/00-tokens.css).
10. **✅ Estados límite:** Aviso no intrusivo en [markersManager.js](../../assets/js/components/markersManager.js) cuando filtros/búsqueda dejan `0` marcadores visibles (se limpia automáticamente al volver a coincidir o limpiar); `.oms-popup__important-name` con wrap legible sin `ellipsis`.

### Prioridad BAJA — 🟡 Parcial (Acotado según aprobación)
11. **🟡 Higiene y bugs puntuales:**
    - **Completado:** Corregido bug `window.visibleMapLocations = visibleLocations` en [10-map.js:1501](../../assets/js/10-map.js), eliminadas referencias muertas a `#btnToggleSedLayer` en [sedCloudsManager.js](../../assets/js/components/sedCloudsManager.js) y [10-map.js](../../assets/js/10-map.js), retirados inline styles innecesarios en `35-critical-panel.js` y `mapManager.js`, y regenerados bundles con `node scripts/build-bundle.js`.
    - **Deuda diferida (`AUD-015`):** Se mantienen intactos los `style="display: none;"` de `index.html` y los `!important` de reglas no modificadas (ej. `.contr-pin-*`, `.is-sed-critica-pulse`, `.sed-cloud-label`, `.sed-polygon-tooltip`) para evitar regresiones fuera de alcance.

---

## 5. Verificación Post-Cambio (`2026-12-08`)

- **Build:** `node scripts/build-bundle.js` ejecutado sin errores (`00-modules.bundle.js` 858 KB, `90-modern.css` 267 KB, versiones sincronizadas).
- **Axe Core `4.10.2` (Antes vs. Después):**
  - **Antes (3A):** `heading-order` en `.oms-popup__title` (`<h4>`) y `.critical-section-title` (`<h4>`, `AUD-018`), más `AUD-013` manual en `.critical-table` / `.critical-table-wrapper` y fallas de contraste AA (`1.35:1 – 4.17:1`).
  - **Después (3B):** **0 violaciones Axe Core** tanto en **`1440×900`** (controles abiertos, búsqueda con resultados y estado 0 resultados, popup abierto, `#sedLayersModalOverlay` y `#criticalSedDrawer` con datos y vacío) como en **`390×844`** (toolbar expandido, popup, `#sedLayersModalOverlay` y `#criticalSedDrawer`).
- **Tests unitarios:** De las 10 suites relacionadas con mapa/diseño, pasaron 8 completas; las únicas 2 fallas observadas (`renderSedPopup` en `map-modules-split.test.js` y detección de `#0284c7` de `00-tokens.css` dentro de `90-modern.css` en `mobile-cohesion-polish.test.js`) ya fallaban idénticamente en la línea base previa a 3B (cero regresiones introducidas).
