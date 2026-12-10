# Fase 3A — Auditoría de Diseño: 2B. Métricas & Control — Señales & Llamadas (`calls`) y Creación de Órdenes (`orderCreation`)

**Fecha:** 2026-12-09  
**Alcance auditado (solo lectura; sin cambios de código):**
- **HTML:** `#llamadasModalOverlay`, `#callDetailOverlay` y `#creacionOrdenesOverlay` en [index.html](../../index.html) (`L575–605`, `L1488–1562`).
- **CSS:** secciones de Señales & Llamadas y Creación de Órdenes en [20-dashboard.css](../../assets/css/20-dashboard.css) (`L1877–2748`), [30-tables-modals.css](../../assets/css/30-tables-modals.css) (`L433–1022`, `L1870–1906`), [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (`L59–125`, `L1757–1819`) y [30-responsive.css](../../assets/css/30-responsive.css) (`L270–310`).
- **JS:** [30-llamadas.js](../../assets/js/30-llamadas.js) (`L1–466`) y [23-creacion-ordenes.js](../../assets/js/23-creacion-ordenes.js) (`L1–1251`).

**Contexto evaluado:** Sesión autenticada (`PLUZ`, **6,246** registros de llamadas / **3,019** ODMs / **485** reiterados / **137** alta presión en Señales & Llamadas; **7,680** tickets totales / **953** hoy / **854** con ODM en Creación de Órdenes) en **Desktop (`1440×900`)** y **Móvil (`390×844`)**.

---

## 1. UI/UX Pro Max (Jerarquía, Densidad, Ergonomía y Flujos)

### 1.1 Señales & Llamadas (`primaryView: calls` — `#llamadasModalOverlay` + `#callDetailOverlay`)
1. **Jerarquía visual de KPIs (`.calls-kpi-grid`):**
   - La grilla de 4 tarjetas (`Registros de llamadas`, `ODM con llamadas`, `Contactos reiterados`, `Alta presión`) mantiene buena lectura en desktop (`4 × 319px`, `104px` de alto, `tabular-nums` activo) y responde bien a `2×2` (`≤ 1024px`) y `1` columna (`≤ 480px`).
   - **Desviación de escala (`DESIGN.md`):** `.calls-kpi strong` usa `font-size: 1.75rem` (`28px`) en [40-drawers-charts.css:113](../../assets/css/40-drawers-charts.css#L113) (vs. `--text-display: 1.5rem / 24px`).
2. **Densidad y escaneabilidad de `.calls-table` (`200` filas iniciales paginadas):**
   - En desktop (`1440×900`), la tabla muestra 10 columnas con cabecera sticky oscura, filas alternas y acento lateral rojo (`box-shadow: inset 3px 0 var(--plazo-overdue)`) en `.calls-row--critical`.
   - **Fricciones detectadas:**
     - `.calls-table-scroll` desborda horizontalmente `43px` en `1440×900` (`clientW: 1261px` vs `scrollW: 1304px`) sin indicador ni región enfocable por teclado (`tabindex="0"` + `role="region"`).
     - En [30-tables-modals.css:552](../../assets/css/30-tables-modals.css#L552), `.calls-table` usa `font-size: 11.5px` (fuera de los 6 pasos fijos).
     - En **móvil (`390×844`)**, la tabla se transforma correctamente en tarjetas apiladas (`grid-template-columns: minmax(105px, .8fr) 1.2fr`, `0px` overflow horizontal en documento), pero el botón `.btn-ticket-pin` (`📍`) dentro de la celda `Ticket` mide **`24×24 px`** (muy por debajo de `44×44 px`), y `#callsLoadMore` mide **`36px`** de alto.
3. **Ergonomía del drawer de detalle `#callDetailOverlay`:**
   - Muy buena síntesis operativa: cabecera sticky oscura con botón `✕` (`34×34 px` desktop, `44×44 px` móvil), resumen de presión + botón de salto directo al mapa (`.call-map-action-btn`), ficha `<dl class="call-detail-grid">` de 2 columnas (1 columna en móvil) y línea de tiempo cronológica (`.call-timeline-card`) ordenada de la llamada más reciente a la más antigua.
   - **Fricciones detectadas:**
     - En `390×844`, `.call-map-action-btn` mide **`36px`** de alto (bajo `44px`).
     - `#callDetailOverlay` conserva `style="display:none;"` inline en [index.html:1554](../../index.html#L1554) y `overlay.style.display = 'flex' / 'none'` en [30-llamadas.js:342,370](../../assets/js/30-llamadas.js#L342).

### 1.2 Creación de Órdenes (`primaryView: orderCreation` — `#creacionOrdenesOverlay`)
1. **Jerarquía visual de KPIs (`.co-kpi-grid`):**
   - 5 tarjetas claras (`Típico 1.ª ODM`, `Promedio / P90 (1.ª ODM)`, `En plazo (≤ 5 min)`, `Demoras críticas (> 30 min)`, `Escalamiento (≥ 2 ODMs)`), todas con `tabular-nums` y bordes laterales semánticos consistentes (`4px`).
   - **Desviación de escala:** `.co-kpi-val` usa `font-size: 1.75rem` (`28px`) en [20-dashboard.css:2136](../../assets/css/20-dashboard.css#L2136) (vs. `24px` oficial).
2. **Filtros, gráficos de distribución y tablas (`.co-filter-card`, `.co-two-col`, `#coTblTickets`):**
   - En `1440×900`, la barra de filtros en 3 filas (ventana temporal + pills de tipo de falla con conteo + selectores/búsqueda/CSV) es muy legible y no desborda (`0px` overflow).
   - La sección de dos columnas (`Tiempos por Tipo de Falla Reportada` a la izquierda; `Por Contrata`, `Distribución de demora` con alternancia `1.ª ODM` / `Última ODM` y `Turnos` a la derecha) permite filtrar haciendo clic en cualquier fila o barra.
   - La tabla `Detalle por Ticket` expande en línea una línea de tiempo horizontal (`.co-timeline`) con saltos entre `Inicio Ticket OMS` y cada ODM (`+Xm`), muy útil para diagnóstico rápido.
   - **Fricciones detectadas:**
     - **Targets en desktop (`1440×900`) por debajo de `34px`:** `.co-date-pill` (`29px`), `.co-pill` (`30px`), `.co-select` (`31px`), `.co-input` (`31–33px`), `.co-btn` (`31px`) y `.co-seg-btn` (`24px`).
     - **Targets en móvil (`390×844`) por debajo de `44px`:** `.co-dist-row` (`25px` de alto) y las filas clicables `.co-clickable` en `Por Contrata` (`34px` de alto).
     - **Regiones scrollables horizontales en móvil (`390×844`):** los 3 `.co-table-wrap` desbordan horizontalmente dentro de su contenedor (`391px`, `109px` y `627px` de scroll extra; en desktop el tercero desborda `254px` en vertical) sin `tabindex="0"`, `role="region"` ni `aria-label`.

---

## 2. Auditoría de Accesibilidad (Axe Core `4.10.2` + Revisión Manual Teclado/ARIA)

### 2.1 Resultados de Axe Core `4.10.2` sobre DOM vivo
| Escenario evaluado | Viewport | Regla Axe | Impacto | Conteo / Selector | Detalle |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `#llamadasModalOverlay` (vista por defecto) | `1440×900` y `390×844` | **`nested-interactive`** *(Local `AUD-006`)* | Serious | **199** (`tr[onclick="openCallDetail(...)"]`) | `<tr role="button" tabindex="0">` contiene `<button class="btn-ticket-pin">` ([30-llamadas.js:210-212](../../assets/js/30-llamadas.js#L210-L212)). |
| `#llamadasModalOverlay` (vista por defecto) | `1440×900` y `390×844` | **`aria-prohibited-attr`** *(incomplete, Local `AUD-017`)* | Serious | **1** (`.calls-kpi-grid`) | `aria-label="Resumen de llamadas"` sobre `<div>` sin `role` ([index.html:1511](../../index.html#L1511)). |
| `#llamadasModalOverlay` (filtro `Frecuencia` abierto) | `1440×900` | **`form-field-multiple-labels`** *(incomplete)* | Moderate | **4** (`#callsRepeatFilter input`) | `<label><span>Frecuencia</span><div id="callsRepeatFilter"></div></label>` envuelve al multiselect y a sus checkboxes internos ([index.html:1525-1526](../../index.html#L1525-L1526)). |
| `#callDetailOverlay` abierto | `1440×900` y `390×844` | `0` violaciones | — | — | `ModalA11y` aplica `role="dialog"`, `aria-modal="true"`, trap de foco y foco inicial en `#btnCloseCallDetail`. |
| `#creacionOrdenesOverlay` (con timeline expandido) | `1440×900` y `390×844` | `0` violaciones | — | — | Sin violaciones automáticas en Axe, pero presenta hallazgos manuales de teclado/scroll/etiquetas abajo. |

### 2.2 Hallazgos manuales de accesibilidad (Locales `AUD-006`, `AUD-017`, `AUD-013`, Teclado, ARIA y Contraste AA)
1. **Porción local de `AUD-006` — `nested-interactive` en `#llamadasTableBody`:**
   - [30-llamadas.js:210-212](../../assets/js/30-llamadas.js#L210-L212) asigna `role="button" tabindex="0" onclick="openCallDetail(...)"` al `<tr>` completo mientras la segunda celda incluye `<button type="button" class="btn-ticket-pin">`. Solución recomendada: retirar `role="button"`, `tabindex="0"` y `onclick` del `<tr>`, y convertir el identificador de la primera columna (`Aviso`) en un `<button type="button" class="calls-detail-trigger">` dedicado (conservando opcionalmente un handler de clic en `<tr>` solo para puntero que ignore botones internos, sin `role="button"` en `<tr>`).
2. **Porción local `AUD-017` — `aria-label` prohibido en `.calls-kpi-grid`:**
   - [index.html:1511](../../index.html#L1511): `<div class="calls-kpi-grid" aria-label="Resumen de llamadas">` requiere `role="region"` (o `<section aria-label="Resumen de llamadas">`).
3. **Porción local de `AUD-013` — Regiones scrollables y estado vacío inicial:**
   - `.calls-table-scroll` ([index.html:1530](../../index.html#L1530)) y los 3 `.co-table-wrap` ([23-creacion-ordenes.js:607,632,668](../../assets/js/23-creacion-ordenes.js#L607)) carecen de `tabindex="0"`, `role="region"` y `aria-label` descriptivo (`scrollable-region-focusable`).
   - `<tbody id="llamadasTableBody"></tbody>` ([index.html:1546](../../index.html#L1546)) arranca vacío antes de `loadLlamadas()` / `renderLlamadasTable()` (debe incluir una fila inicial accesible `<tr class="calls-empty-row"><td colspan="10">...</td></tr>`).
4. **Controles de formulario, encabezados ordenables y ARIA:**
   - **Multiselects envueltos en `<label>`:** En [index.html:1525-1526](../../index.html#L1525-L1526), `<label><span>Frecuencia</span><div id="callsRepeatFilter"></div></label>` y `<label><span>Estado</span><div id="callsStatusFilter"></div></label>` deben cambiarse a `<div class="calls-filter-field"><span id="...">Frecuencia</span><div id="callsRepeatFilter"></div></div>` (evitando `form-field-multiple-labels` al abrir el menú).
   - **Buscador sin etiqueta:** `#coSearch` ([23-creacion-ordenes.js:565](../../assets/js/23-creacion-ordenes.js#L565)) solo usa `placeholder` y carece de `aria-label="Buscar Ticket, ODM, Alimentador o Distrito"`.
   - **Cabeceras ordenables sin teclado ni `aria-sort`:** `.calls-th-sortable` ([index.html:1534-1543](../../index.html#L1534-L1543) y `updateLlamadasSortHeaderIcons()` en [30-llamadas.js:154-163](../../assets/js/30-llamadas.js#L154-L163)) usan `onclick` en `<th>` sin `<button type="button">` interno ni `aria-sort="ascending|descending|none"`.
   - **Estado de filtros clicables:** `.co-pill`, `.co-date-pill`, `.co-seg-btn` y `.co-dist-row` en [23-creacion-ordenes.js](../../assets/js/23-creacion-ordenes.js) alternan `.active` sin `aria-pressed="true/false"`; y `#btnSubnavCreacionFromCalls` / `#btnSubnavCallsFromCreacion` conservan `style="display: none;"` inline ([index.html:594,1506](../../index.html#L594)).
5. **Fallas de Contraste WCAG 2.1 AA verificadas con `dembrandt:check_contrast`:**
   | Elemento / Archivo | Par medido | Ratio | Requerido | Veredicto |
   | :--- | :--- | :---: | :---: | :--- |
   | `.co-turno-crit` en tarjetas de turno ([20-dashboard.css:2494](../../assets/css/20-dashboard.css#L2494)) | `#e63946` (`--plazo-overdue`) sobre `#f8f9fa` / `#f1f5f9` | **3.95:1** | 4.5:1 | **FALLA AA** (usar `var(--plazo-overdue-text)`) |
   | `.calls-error-row strong` ([30-tables-modals.css:703](../../assets/css/30-tables-modals.css#L703)) | `#e63946` (`--plazo-overdue`) sobre `#ffffff` | **4.17:1** | 4.5:1 | **FALLA AA** (usar `var(--plazo-overdue-text)`) |
   | `.co-b-ok`, `.co-b-warn`, `.co-b-pend`, `.co-b-danger`, `.co-b-ejec`, `.call-state`, `.call-detail-eyebrow`, `.co-btn-export` | `#2f6b24/#eef7ec` (`5.89:1`), `#9a5104/#fef3c7` (`5.31:1`), `#b91c1c/#fdecee` (`5.67:1`), `#3c5a9f/#edf2fa` (`5.92:1`), `#cbd5e1/#111c38` (`11.34:1`), `#111c38/#6cab5e` (`6.11:1`) | ≥ 5.31:1 | 4.5:1 | **PASA AA** *(solo migrar hexes a tokens)* |

---

## 3. Auditoría Dembrandt + Impeccable (Cumplimiento de `00-global-baseline.md`)

### 3.1 Porción local de `AUD-010` — Tokens de Color y Tailwind Drift
| Archivo (alcance 2B) | Hexes hardcoded (hits / únicos) | Valores fuera de token detectados |
| :--- | :---: | :--- |
| [20-dashboard.css](../../assets/css/20-dashboard.css#L1877-L2748) (`.co-*`) | 20 / 9 | `#0f172a` (track dark), `#2f6b24`, `#9a5104`, `#b91c1c` (equivalentes a `--pluz-green-text`, `--plazo-warning-text`, `--plazo-overdue-text`), `#86efac`, `#fcd34d`, `#fca5a5`, `#93c5fd`, `#ffffff`. |
| [30-tables-modals.css](../../assets/css/30-tables-modals.css#L433-L1022) (`.calls-*` / `.call-detail-*`) | 7 / 4 | `#2f6b25` (`--pluz-green-text`), `#92400e` (`--plazo-warning-text`), `#991b1b` (`--plazo-overdue-text`), `#ffffff`. |
| [23-creacion-ordenes.js](../../assets/js/23-creacion-ordenes.js#L16-L24) | 20 / 11 | Fallbacks Tailwind `#64748b` y `#94a3b8` en `CONTRACTOR_COLORS` (L23), `renderRightAnalytics` (L964, L1011) y `renderTicketsTable` (L1103) — deben usar `var(--ink-muted)`. |

### 3.2 Porción local de `AUD-011` — Escala Tipográfica (`Operate Mode`) y `tabular-nums`
- **Tamaños fuera de la escala fija (`24 / 18 / 15 / 13 / 11 / 12px mono`):**
  - `1.75rem` (`28px`) en `.calls-kpi strong` ([40-drawers-charts.css:113](../../assets/css/40-drawers-charts.css#L113)) y `.co-kpi-val` ([20-dashboard.css:2136](../../assets/css/20-dashboard.css#L2136)) → unificar a `var(--text-display)` (`24px`).
  - `11.5px` en `.calls-table` ([30-tables-modals.css:552](../../assets/css/30-tables-modals.css#L552)); `12.5px` en `.call-timeline-title` ([30-tables-modals.css:913](../../assets/css/30-tables-modals.css#L913)); `12px`, `14px` y `16px` en múltiples reglas de ambos CSS.
  - **Positivo:** `0` reglas `< 11px` en el alcance 2B y `tabular-nums` aplicado correctamente en KPIs, conteos y tablas.

### 3.3 Porción local de `AUD-014` — Sombras, Radios y Espaciado Base `4px`
- **Sombras:** Cumple `flat-by-default` (`box-shadow: none` en tarjetas, `--shadow-lg` en `.call-detail-dialog`).
- **Espaciados/radios fuera de múltiplos de `4px`:**
  - `20-dashboard.css` (`.co-*`): `5px`, `6px`, `9px`, `10px`, `11px`, `14px`, `18px`.
  - `30-tables-modals.css` (`.calls-*` / `.call-detail-*`): `3px`, `5px`, `6px`, `7px`, `9px`, `10px`, `13px`, `14px`, `15px`, `18px`, `42px`.
  - `40-drawers-charts.css` (`.calls-kpi*`): `3px`, `6px`, `15px`, `18px`.

### 3.4 Porción local de `AUD-015` — `!important` e Inline Styles
- **`!important`:** `0` en `.co-*` y `.calls-*` desktop; **`10`** en el bloque móvil de `.call-detail-header button` ([30-tables-modals.css:1886-1894](../../assets/css/30-tables-modals.css#L1886-L1894)) + `min-width: 0 !important` en `.calls-table td` (L1879).
- **Inline `style="..."`:**
  - `index.html`: `3` (`#btnSubnavCreacionFromCreacion` / `#btnSubnavCallsFromCreacion` L594, `#btnSubnavCreacionFromCalls` L1506, `#callDetailOverlay` L1554).
  - `23-creacion-ordenes.js`: `4` (`style="width:..."` / `style="background:..."` en `.co-bar-fill` L924, `.co-dot` L967/1112 y `.co-dist-fill` L1031 — aceptables para valores dinámicos calculados, aunque pueden migrarse a custom properties `--co-pct` / `--co-dot-color`).
- **Nota sobre `AUD-016` (solo referencia, se atiende en Fase 4):** Existen `21` transiciones con `ease` genérico en `.co-*` (`20-dashboard.css:1961–2668`), y `calls-load-pulse` (`30-tables-modals.css:695`) usa `ease-in-out`.

---

## 4. Plan Priorizado de Cambios Locales (Para Aprobación en Fase 3B)

### Crítico (Bloqueantes A11y / Operación)
1. **Eliminar `nested-interactive` en `#llamadasTableBody` (`AUD-006`, 199 nodos):**
   - En [30-llamadas.js:210-212](../../assets/js/30-llamadas.js#L210-L212), quitar `role="button"`, `tabindex="0"` y `onkeydown` de `<tr class="calls-row">`; renderizar el disparador de detalle como `<button type="button" class="calls-detail-trigger">` en la columna `Aviso` (manteniendo clic en fila solo para puntero excluyendo `.btn-ticket-pin`).

### Alto (Contraste AA, ARIA y Targets Móvil/Desktop)
2. **Corregir fallas de contraste WCAG AA (`AUD-023`):**
   - Cambiar `color: var(--plazo-overdue)` a `color: var(--plazo-overdue-text)` en `.co-turno-crit` ([20-dashboard.css:2494](../../assets/css/20-dashboard.css#L2494), sube de `3.95:1` a `7.28:1`) y en `.calls-error-row strong` ([30-tables-modals.css:703](../../assets/css/30-tables-modals.css#L703), sube de `4.17:1` a `7.28:1`).
3. **Corregir `form-field-multiple-labels` y `aria-prohibited-attr` (`AUD-017`):**
   - En [index.html:1511](../../index.html#L1511), añadir `role="region"` a `.calls-kpi-grid` (o convertir a `<section>`).
   - En [index.html:1525-1526](../../index.html#L1525-L1526), reemplazar `<label><span>Frecuencia</span><div id="callsRepeatFilter"></div></label>` y `<label><span>Estado</span><div id="callsStatusFilter"></div></label>` por `<div class="calls-filter-field"><span class="calls-filter-label">...</span><div id="..."></div></div>` (ajustando el selector en [30-tables-modals.css:57,486](../../assets/css/30-tables-modals.css#L57)).
4. **Garantizar targets táctiles `≥ 44×44 px` en móvil y `≥ 34px` en desktop (`AUD-024`):**
   - En [30-tables-modals.css:1870-1906](../../assets/css/30-tables-modals.css#L1870-L1906) (móvil): añadir `min-width: 44px; min-height: 44px;` a `.calls-table .btn-ticket-pin`, `min-height: 44px;` a `#callsLoadMore` y `.call-map-action-btn`.
   - En [20-dashboard.css:2706-2722](../../assets/css/20-dashboard.css#L2706-L2722) (móvil): añadir `min-height: 44px;` a `.co-dist-row` y `.co-table tr.co-clickable td`; y en desktop (`1440×900`) elevar `.co-date-pill`, `.co-pill`, `.co-select`, `.co-input`, `.co-btn` y `.co-seg-btn` a `min-height: 34px`.

### Medio (Regiones Scrollables, Teclado y Tokens)
5. **Accesibilidad de tablas scrollables, estado vacío y ordenamiento (`AUD-013`):**
   - Añadir `tabindex="0" role="region" aria-label="..."` a `.calls-table-scroll` ([index.html:1530](../../index.html#L1530)) y a los 3 `.co-table-wrap` ([23-creacion-ordenes.js:607,632,668](../../assets/js/23-creacion-ordenes.js#L607)).
   - Añadir fila vacía inicial en `<tbody id="llamadasTableBody">` ([index.html:1546](../../index.html#L1546)).
   - Añadir `aria-label` a `#coSearch` ([23-creacion-ordenes.js:565](../../assets/js/23-creacion-ordenes.js#L565)), `<button type="button">` + `aria-sort` en `.calls-th-sortable` ([index.html:1534-1543](../../index.html#L1534-L1543), [30-llamadas.js:154-163](../../assets/js/30-llamadas.js#L154-L163)), y `aria-pressed` en `.co-pill`, `.co-date-pill`, `.co-seg-btn` y `.co-dist-row`.
6. **Limpieza de tokens cromáticos y escala tipográfica (`AUD-010`, `AUD-011`):**
   - Reemplazar hexes hardcoded por `--pluz-green-text`, `--plazo-warning-text`, `--plazo-overdue-text`, `--ink-muted` y `--surface-canvas` en [20-dashboard.css](../../assets/css/20-dashboard.css#L1877-L2748), [30-tables-modals.css](../../assets/css/30-tables-modals.css#L659-L661) y [23-creacion-ordenes.js](../../assets/js/23-creacion-ordenes.js#L23).
   - Alinear `.calls-kpi strong` y `.co-kpi-val` a `var(--text-display)` (`24px`), `.calls-table` a `var(--text-label)`/`12px` y `.call-timeline-title` a `var(--text-body)`.

### Bajo (Higiene CSS/HTML)
7. **Unificar espaciados base `4px`, reducir `!important` y reemplazar `style="display:none;"` (`AUD-014`, `AUD-015`):**
   - Redondear paddings/gaps impares (`3/5/6/7/9/10/11/13/14/15/18px`) a múltiplos de `4px` (`--space-1` a `--space-6`) en `.co-*` y `.calls-*`.
   - Migrar `style="display:none;"` de `#callDetailOverlay` ([index.html:1554](../../index.html#L1554) / [30-llamadas.js:342,370](../../assets/js/30-llamadas.js#L342)) y `btnSubnavCreacionFrom*` a `[hidden]`/clases, y retirar `!important` innecesarios en `.call-detail-header button` móvil ([30-tables-modals.css:1886-1894](../../assets/css/30-tables-modals.css#L1886-L1894)).

---

## 5. Resultados de Ejecución y Verificación (Fase 3B — 2026-12-09)

Se ejecutaron los ítems **1 al 7** (excluyendo motion `AUD-016`, reservado para Fase 4) y se recompilaron los bundles con `node scripts/build-bundle.js`.

### 5.1 Verificación en Vivo (Playwright + Axe Core `4.10.2`)
| Escenario | Viewport | Violaciones Axe (Antes → Después) | Incomplete Axe (Antes → Después) | Targets / Overflow |
| :--- | :---: | :---: | :---: | :--- |
| `#llamadasModalOverlay` (vista por defecto + filtros abiertos) | `1440×900` | `199` (`nested-interactive`) → **`0`** | `5` (`aria-prohibited-attr`, `form-field-multiple-labels`) → **`0`** | Ordenamiento `<button class="calls-sort-btn">` + `aria-sort` verificado; `tabular-nums` en KPIs, contador y tabla. |
| `#callDetailOverlay` abierto | `1440×900` y `390×844` | `0` → **`0`** | `0` → **`0`** | `#btnCloseCallDetail` (`44×44px` móvil) y `.call-map-action-btn` (`≥ 44px` móvil). |
| `#llamadasModalOverlay` (estado vacío + móvil) | `390×844` | `199` → **`0`** | `1` → **`0`** *(solo 20 `color-contrast` incomplete por fondo transparente)* | `0px` overflow horizontal en documento y overlay; `.btn-ticket-pin`, `.calls-detail-trigger`, `#callsLoadMore` y filtros `≥ 44px`. |
| `#creacionOrdenesOverlay` (timeline expandido + estado vacío) | `1440×900` | `0` → **`0`** | `0` → **`0`** | **`0`** controles `< 34px` en desktop; `tabular-nums` en KPIs y tablas. |
| `#creacionOrdenesOverlay` (móvil) | `390×844` | `0` → **`0`** | — | `0px` overflow horizontal en documento; **`0`** targets `< 44px` (incluyendo `.co-dist-row` y `#coTblContratas tr.co-clickable td`). |

### 5.2 Pendientes fuera de alcance 3B
- `AUD-016` (21 transiciones con `ease` genérico en `.co-*` y `ease-in-out` en `calls-load-pulse`): reservado para **Fase 4 (Motion)**.
- `#btnSubnavCreacionFromCalls` / `#btnSubnavCallsFromCreacion` (`style="display: none;"`): gestionados por el shell global (`50-navigation.js`).
