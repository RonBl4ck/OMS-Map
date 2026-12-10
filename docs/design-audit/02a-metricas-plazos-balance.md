# Fase 3A — Auditoría de Diseño: 2A. Métricas & Control — Plazos & Reportes (`indicators`) y Balance Diario (`productivity`)

**Fecha:** 2026-12-08  
**Alcance auditado (solo lectura; sin cambios de código):**
- **HTML:** `#tdOmsModalOverlay`, `#pluz24hPanel`, `#tdOmsTable`, `#bulkPluzModalOverlay` y `#seguimientoDiaOverlay` en [index.html](../../index.html).
- **CSS:** [20-dashboard.css](../../assets/css/20-dashboard.css) (`L1–1801`), secciones de tablas/modales/carga masiva en [30-tables-modals.css](../../assets/css/30-tables-modals.css) (`L1–326`, `L1124–1210`, `L2151–2216`, `L3020–3157`, `L3472–3542`, `L4013–4129`), secciones de KPIs/gráficos/panel +24h/toast en [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (`L1–58`, `L174–595`, `L1580–1813`, `L1814–2365`), y reglas responsivas del bloque en [30-responsive.css](../../assets/css/30-responsive.css) (`L263–357`).
- **JS:** [20-dashboard.js](../../assets/js/20-dashboard.js), [dashboardManager.js](../../assets/js/components/dashboardManager.js), [chartsManager.js](../../assets/js/components/chartsManager.js), [pluz24hMatrix.js](../../assets/js/components/pluz24hMatrix.js), [25-contractor-report.js](../../assets/js/25-contractor-report.js), [22-seguimiento-dia.js](../../assets/js/22-seguimiento-dia.js), [seguimientoDiaService.js](../../assets/js/services/seguimientoDiaService.js), [42-seguimiento-cerrados.js](../../assets/js/42-seguimiento-cerrados.js) y [cerradosService.js](../../assets/js/services/cerradosService.js).

**Contexto evaluado:** Sesión autenticada (`PLUZ`, 509 casos pendientes en Plazos & Reportes, 59 filas en Matriz Estado PLUZ con `Todos` / 130 en `+24h`; 7,649 ingresos y 7,600 cierres en 7 días / 80 cerrados renderizados de 8,440 cargados y 134 puntos recurrentes en Balance Diario) en **Desktop (`1440×900`)** y **Móvil (`390×844`)**.

---

## 1. UI/UX Pro Max (Jerarquía, Densidad, Gráficos, Matriz 24h y Ergonomía de Flujos)

### 1.1 Plazos & Reportes (`primaryView: indicators` — `#tdOmsModalOverlay`)
1. **Jerarquía visual de KPIs (`.kpi-cards-grid`):**
   - La grilla superior de 4 tarjetas (`Total de incidencias`, `Dentro de plazo`, `Próximas a vencer`, `Fuera de plazo`) logra escaneo inmediato en desktop (`4 × 321px`, `y = 181.6..285.4px`, `tabular-nums` activo en `.kpi-num` y `.kpi-sub`) y apila a 2 columnas (`≤ 1024px`) y 1 columna (`≤ 480px`).
   - **Desviación de escala (`DESIGN.md`):** `.kpi-num` usa `1.75rem` (`28px`) en [20-dashboard.css:86](../../assets/css/20-dashboard.css#L86) y [40-drawers-charts.css:52](../../assets/css/40-drawers-charts.css#L52) (vs. `--text-display: 1.5rem / 24px`). Asimismo, el borde izquierdo semántico de `.kpi-total` hereda `--pluz-blue`, mientras que las tarjetas vecinas usan `3px`/`4px` inconsistente (`4px` en `20-dashboard.css:68` vs `::before` `4px` en `40-drawers-charts.css:32-45`).
2. **Densidad y saturación en `.filters-toolbar`:**
   - En `1440×900` con perfil `PLUZ`, el bloque de filtros ocupa **3 filas** dentro de la tarjeta:
     - Fila 1: 7 selectores facetados (`Día`, `Intervalo`, `Empresa`, `Tipo de Falla`, `Estado`, `Estado (PLUZ)`, `Capa SED`) con alturas dispares (`38px` en multi-selects vs `40px` en `Estado (PLUZ)` y `42px` en el contenedor de `Capa SED`).
     - Fila 2: 7 chips checkbox (`≥ 7 Llamadas`, `SED >2 Fallas (7D)`, `S. Reincidentes`, `S. Importantes`, `Top Críticas`, `Excedidos de tiempo`, `Quántico / Crítico`) a `34px` de alto, cumpliendo *Quiet Filter Rule* (neutros en reposo, semánticos al marcar).
     - Fila 3: `Limpiar Filtros`, `Solo Gráficos` y `Solo Texto` (deshabilitados visualmente con baja prominencia cuando no hay contratista único seleccionado) caen envueltos a una **tercera línea** a la derecha, generando espacio vacío vertical innecesario debajo de los chips.
   - **Móvil (`390×844`):**
     - `.multiselect-btn` mide **`38px`** (por debajo de `44px`): `.custom-multiselect .multiselect-btn` en [30-tables-modals.css:22-23](../../assets/css/30-tables-modals.css#L22-L23) (enlazado vía `90-modern.css` después de `20-dashboard.css`) gana a `.multiselect-btn { min-height: 44px; }` en `30-responsive.css`.
     - El botón `⚙️ Gestionar Capas SED...` mide **`28px`** de alto y los 7 `.td-filter-chip` quedan en **`40px`** ([20-dashboard.css:309](../../assets/css/20-dashboard.css#L309)) por debajo del mínimo móvil de `44px`.
3. **Legibilidad de gráficos SVG (`20-dashboard.js:290-605` / `chartsManager.js:270-605`):**
   - El layout 2×2 en desktop con leyenda compartida interactiva arriba (`.charts-toolbar-card`) y alternancia `Apilado` / `Comparar` es claro y funcional.
   - **Fricciones detectadas:**
     - En `1440×900`, barras pequeñas (`1` o `2` casos en `INMEL`, `COBRA`, `FUSIBLE`, `16-20h>`, `60-80h>`) muestran segmentos de `2px` sin etiqueta legible dentro (se requiere hover para el tooltip, pero **en táctil/móvil no hay hover** ni alternativa de lectura).
     - En `390×844`, `.chart-card` fuerza `min-width: 470px` con `overflow-x: auto` ([40-drawers-charts.css:1764-1765](../../assets/css/40-drawers-charts.css#L1764-L1765)): provoca **scroll horizontal por cada tarjeta** dentro de una vista vertical, y los controles de filtro del gráfico (`.chart-mode-btn` `22px`, `.chart-legend-item` `27px`, `.chart-card__action-btn` `26px`) incumplen el mínimo táctil de `44px`.
     - **Deuda arquitectónica de código duplicado:** [20-dashboard.js](../../assets/js/20-dashboard.js) redefine `renderModernCharts`, `renderTdOmsTable` y `updateTableSortHeaderIcons`, sobrescribiendo a [chartsManager.js](../../assets/js/components/chartsManager.js) y [dashboardManager.js](../../assets/js/components/dashboardManager.js) (ambos cargados previamente en `00-modules.bundle.js`). Eso deja código desincronizado en `dashboardManager.js` (que aún contiene inline styles y `9px` que ya habían sido limpiados en `20-dashboard.js`).
4. **Matriz 24h PLUZ (`#pluz24hPanel` / `pluz24hMatrix.js`):**
   - Muy buena síntesis jerárquica en cabecera (toggle colapsable, selector `Todos` / `+24h`, badge total, chips `Pendientes` por empresa clicables y botones de copia imagen/texto).
   - **Fricciones:**
     - En `390×844`, `#pluz24hTableWrap` desborda horizontalmente (`clientWidth: 353px`, `scrollWidth: 646px`) sin `tabindex="0"`/`role="region"`, y los botones internos (`#btnTogglePluz24h` `28px`, `.pluz24h-scope-btn` `22px` —aunque CSS móvil L2264 declara `44px` para `.pluz24h-scope-btn`, en `indMobileDiag` se midieron `#pluz24hTotalBadge` `22px`, `.pluz24h-chip` `22px`, `.pluz24h-interval-btn` `19px`, `.pluz24h-cell-btn` `21px`) son difíciles de pulsar con el pulgar.
     - En la vista `Todos` de la matriz, el único indicador de intervalos `≥ 24h` es una línea vertical ámbar de `3px` (`box-shadow: inset 3px 0 0 var(--plazo-warning)` en [40-drawers-charts.css:2113](../../assets/css/40-drawers-charts.css#L2113)), sin badge o marca textual `+24h` que acompañe al color.
5. **Tabla `#tdOmsTable` (`509` filas) y ergonomía móvil:**
   - En desktop (`1440×900`), 13 columnas visibles entran limpias con cabecera sticky y primera columna fija (`Ticket`).
   - Sin embargo, en `390×844`, las acciones dentro de celda (`.btn-ticket-pin` `24×24px`, `.btn-sup-action` `31×23px`, `.btn-sup-new` `23px`, `.btn-ticket-reinc` `20px`) quedan muy por debajo de `44px`, obligando a zoom o precisión milimétrica. Además los encabezados ordenables (`<th onclick="sortTdOmsTable(...)">`) no tienen `<button>` ni `tabindex="0"` para teclado.
6. **Modal `#bulkPluzModalOverlay`:**
   - **Falla visual severa en cabecera (`bulk-1440.png` y `bulk-390.png`):** El botón cerrar `#btnCloseBulkPluzModal` hereda `color: var(--ink-muted)` (`#546377`) de [20-dashboard.css:43](../../assets/css/20-dashboard.css#L43) sobre el fondo oscuro `--pluz-dark` (`#111c38`) de `.ops-modal-header`, quedando **casi invisible (`2.75:1`)**.
   - **Previsualización y botones en móvil:** `.bulk-pluz-preview-head` rompe en 2 líneas desalineadas en desktop cuando el resumen crece; cada fila de `#bulkPluzPreviewList` se inyecta con inline styles (`padding: 5px 8px`, `10px` font) en `20-dashboard.js:3077-3110`; en `390×844`, `.ops-modal-footer--end` apila `Cancelar` (85 px) y `Registrar` (236 px) alineados a la derecha en 2 filas asimétricas en vez de ocupar `100%` en móvil.

### 1.2 Balance Diario (`primaryView: productivity` — `#seguimientoDiaOverlay`)
1. **Toolbar y flujo de filtros (`22-seguimiento-dia.js:2138-2171`):**
   - En desktop (`1440×900`), la barra sticky de una sola fila (`Periodo`, `Empresa`, `Falla OMS`, `Falla Real`, `Desde/Hasta/Ahora/24h`) es limpia y clara.
   - **En móvil (`390×844`, `seg-390.png`):**
     - **Overflow horizontal severo (`overlayClientW: 375px`, `overlayScrollW: 759px` — `384px` de desbordamiento):** Causado por `.segdia-card` sin `min-width: 0` dentro de `.segdia-charts-grid` (`grid-template-columns: 1fr` en `@media (max-width: 1024px)` en [20-dashboard.css:1717](../../assets/css/20-dashboard.css#L1717), en lugar de `minmax(0, 1fr)`), lo que deja ambos `<canvas>` de Chart.js en **`711px`** de ancho (`segdia-card` en `749px`), y por `.segdia-table` (`812px`) empujando el contenedor si la tabla/acordeón no limita `min-width: 0`.
     - El sub-bloque `.segdia-time-filter` apila `Desde`, select `00:00`, `Hasta`, select `24:00`, `Ahora` y `24h` en **6 filas verticales** dentro de un recuadro interno gigante (~300 px de alto) por `flex-direction: column; align-items: stretch` ([20-dashboard.css:1743-1750](../../assets/css/20-dashboard.css#L1743-L1750)), cuando una grilla 2×2 (`Desde | Hasta`, `Ahora | 24h`) sería mucho más compacta y operable.
2. **KPIs y Gráficos Chart.js (`22-seguimiento-dia.js:1207-1780`):**
   - Los 4 KPIs (`Ingresos`, `Cierres`, `Balance Neto`, `TTR Promedio`) muestran `tabular-nums` correcto y pills de contexto (`62.3% intradía`, `37.7% backlog`, `Carga en aumento`).
   - En **Gráfico B (`Cierres por Contratista (Semana)`)**, las barras con valores muy bajos (`PA`) o `0` (`Sin empresa`, `DOMINION`, `APOYO`) no muestran etiquetas numéricas al final de la barra, dejando filas aparentemente vacías sin confirmación de `0` vs `1–10`.
   - En **Gráfico A (`Evolución Diaria`)**, el texto numérico sobre las barras verdes (`Cierres`) usa `PALETTE.cierresBosque` (`#4e8a42` sobre `#ffffff`), que falla contraste AA (`4.17:1`).
3. **Acordeones `Seguimiento de Cerrados` y `Monitor de Recurrencia 7D`:**
   - Buen patrón de acordeón con Grid `0fr -> 1fr` y paginación de 80 filas / Top 20 expandible.
   - **Fricciones:** Las cabeceras ordenables de `Seguimiento de Cerrados` (`22-seguimiento-dia.js:2116-2120`) no son `<button>` ni tienen `tabindex`/`aria-sort`; en móvil, `.segdia-closed-subbar` tiene `.multiselect-btn` a `38px` (`Técnico`, `Zona / SET`, `Estado`), `.closed-note-text` (`role="button"`) mide `17–33px` de alto y `.segdia-ticket-pill` mide `36px`.

---

## 2. Auditoría de Accesibilidad (Axe Core `4.10.2` + Revisión Manual Teclado/ARIA)

### 2.1 Resultados de Axe Core `4.10.2` sobre DOM vivo
| Escenario evaluado | Viewport | Regla Axe | Impacto | Conteo / Selector | Detalle |
| :--- | :---: | :--- | :--- | :--- | :--- |
| `#tdOmsModalOverlay` vista por defecto + filtros abiertos | `1440×900` y `390×844` | **`nested-interactive`** *(Local `AUD-006`)* | Serious | **4** (`svg.chart-card__svg` ×4, 80 `<rect>` internos) | `<svg role="img">` contiene `<rect class="chart-bar-interactive" tabindex="0" role="button">` ([20-dashboard.js:599](../../assets/js/20-dashboard.js#L599) y [chartsManager.js:599](../../assets/js/components/chartsManager.js#L599)). |
| `#tdOmsTable` (con 509 filas y en búsqueda vacía) | `1440×900` y `390×844` | **`th-has-data-cells`** *(incomplete, Local `AUD-013`)* | Serious | **1** (`#tdOmsTable`) | `<thead>` tiene 14 `<th>` (con `#thContractorSupCol` oculto vía `style="display: none;"`), mientras `<tbody>` emite 13 `<td>` (o `colspan="13"` en estado vacío). |
| `#pluz24hPanel` expandido | `1440×900` | `0` violaciones | — | — | `#pluz24hBody` sincroniza `aria-hidden` e `inert` correctamente (`AUD-008`). |
| `#bulkPluzModalOverlay` abierto (con vista previa) | `1440×900` y `390×844` | `0` violaciones | — | — | `ModalA11y` gestiona `role="dialog"`, `aria-modal="true"`, focus inicial y trap. *(Nota: Axe no detectó el contraste `2.75:1` de `#btnCloseBulkPluzModal` por ser carácter Unicode `✕` sobre `rgba(0,0,0,0)` en header heredado).* |
| `#seguimientoDiaOverlay` completo | `1440×900` y `390×844` | `0` violaciones | — | — | En `390×844` reportó `color-contrast` *incomplete* por composición en cabecera consolidada, sin violaciones confirmadas por Axe. |

### 2.2 Hallazgos manuales de accesibilidad (Locales `AUD-006`, `AUD-013`, Teclado, ARIA y Contraste AA)
1. **Porción local de `AUD-006` — `nested-interactive` en gráficos SVG:**
   - [20-dashboard.js:599](../../assets/js/20-dashboard.js#L599) (activo en producción) y [chartsManager.js:599](../../assets/js/components/chartsManager.js#L599) colocan `role="img"` en `<svg>` mientras sus `<rect>` internos tienen `tabindex="0"` y `role="button"`. Debe sustituirse `role="img"` en `<svg>` por `role="group"` (o trasladar el rol/etiqueta descriptiva al contenedor `<figure>`/`<div role="region">` y mantener `<svg>` sin `role="img"`).
2. **Porción local de `AUD-013` — Tablas sin estado vacío inicial y regiones scrollables no enfocables:**
   - **`#tdOmsTableBody`** ([index.html:535-537](../../index.html#L535-L537)): arranca vacío antes del primer `renderTdOmsTable()`, sin fila vacía accesible (`<tr><td colspan="13" class="td-empty-cell">...</td></tr>`), y el `<th>` inactivo `#thContractorSupCol` usa `style="display: none;"` en vez de `[hidden]`, disparando `th-has-data-cells` en Axe.
   - **Regiones scrollables sin `tabindex="0"` / `role="region"` / `aria-label` (`scrollable-region-focusable`):**
     - `#pluz24hTableWrap` ([index.html:483](../../index.html#L483) — `scrollWidth: 646px` vs `clientWidth: 353px` en móvil).
     - `.tech-table-scroll.segdia-closed-table-wrap` ([22-seguimiento-dia.js:2112](../../assets/js/22-seguimiento-dia.js#L2112)).
     - `.segdia-table-container` ([22-seguimiento-dia.js:2626](../../assets/js/22-seguimiento-dia.js#L2626)).
     - `.segdia-closures-scroll` ([22-seguimiento-dia.js:1861,1946](../../assets/js/22-seguimiento-dia.js#L1861)).
   - *(Nota positiva: `.dashboard-table-scroll` en [index.html:515](../../index.html#L515) ya cuenta con `tabindex="0" role="region" aria-label="Casos pendientes; tabla desplazable"`.)*
3. **Encabezados de ordenamiento y inputs sin acceso por teclado / etiqueta (`WCAG 2.1.1` / `4.1.2`):**
   - `#tdOmsTable th[data-sort]` ([index.html:519-532](../../index.html#L519-L532)) y `[data-closed-sort]` ([22-seguimiento-dia.js:2116-2120](../../assets/js/22-seguimiento-dia.js#L2116-L2120)) usan `onclick` directamente sobre `<th>` sin `<button type="button">` interno ni soporte `Enter`/`Space`; además `updateClosedSortHeaderIcons()` ([42-seguimiento-cerrados.js:387-396](../../assets/js/42-seguimiento-cerrados.js#L387-L396)) y `dashboardManager.js:173` omiten `aria-sort="ascending|descending|none"`.
   - `#inputFilterTable` ([index.html:511](../../index.html#L511)) y `#inputSearchRecurrent` ([22-seguimiento-dia.js:2615](../../assets/js/22-seguimiento-dia.js#L2615)) carecen de `<label>` asociado o `aria-label` (dependen solo de `placeholder`).
   - `#bulkPluzEstadoChips`: `setBulkPluzSelectedEstado()` ([20-dashboard.js:2833-2844](../../assets/js/20-dashboard.js#L2833-L2844)) cambia `.active` pero **no actualiza `aria-pressed="true/false"`** en los chips.
   - `#chartSeguimientoA` y `#chartSeguimientoB` ([22-seguimiento-dia.js:2581,2595](../../assets/js/22-seguimiento-dia.js#L2581)) son `<canvas>` sin `role="img"` ni `aria-label` descriptivo.
4. **Fallas de Contraste WCAG 2.1 AA verificadas con `dembrandt:check_contrast`:**
   | Elemento / Archivo | Par medido | Ratio | Requerido | Veredicto |
   | :--- | :--- | :---: | :---: | :--- |
   | `#btnCloseBulkPluzModal` sobre `.ops-modal-header` ([20-dashboard.css:43](../../assets/css/20-dashboard.css#L43) sobre [30-tables-modals.css:3101](../../assets/css/30-tables-modals.css#L3101)) | `#546377` sobre `#111c38` | **2.75:1** | 4.5:1 | **FALLA AA** |
   | Etiquetas numéricas verdes en `Evolución Diaria` ([22-seguimiento-dia.js:27,1332](../../assets/js/22-seguimiento-dia.js#L1332)) | `#4e8a42` (`PALETTE.cierresBosque`) sobre `#ffffff` | **4.17:1** | 4.5:1 | **FALLA AA** |
   | Textos `(Sin JC)`, `(Sin hora límite)` en `#bulkPluzPreviewList` ([20-dashboard.js:3078,3081](../../assets/js/20-dashboard.js#L3078)) y `NORMAL`/`--` en `dashboardManager.js:407,424` | `#94a3b8` sobre `#ffffff` | **2.56:1** | 4.5:1 | **FALLA AA** |

---

## 3. Auditoría Dembrandt + Impeccable (Cumplimiento de `00-global-baseline.md`)

### 3.1 Porción local de `AUD-010` — Tokens de Color y Tailwind Drift
| Archivo (alcance 2A) | Hexes hardcoded (hits / únicos) | Valores fuera de token detectados |
| :--- | :---: | :--- |
| [20-dashboard.css](../../assets/css/20-dashboard.css) (`L1–1801`) | 18 hits / **6 únicos** directos | `#2f6b25`, `#7f1d1d`, `#831843`, `#92400e`, `#991b1b`, `#fbd5d9` |
| [30-tables-modals.css](../../assets/css/30-tables-modals.css) (secciones 2A) | 20 hits / **15 únicos** directos | `#edf0f5`, `#f3f6fb`, `#854d0e`, `#92400e`, `#991b1b`, `#9a3412`, `#b91c1c`, `#d97706`, `#fde68a`, `#fed7aa`, `#fef08a`, `#fef9c3`, `#2f6b25`, `#cbd5e1`, `#fad7dc` |
| [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (secciones 2A) | 15 hits / **7 únicos** directos | `#294d23`, `#991b1b`, `#dfe8f7`, `#e2e8f0`, `#92400e`, `#fde68a` |
| [20-dashboard.js](../../assets/js/20-dashboard.js) | 55 hits / **36 únicos** | `#0284c7`, `#0369a1`, `#065f46`, `#16a34a`, `#1e40af`, `#b45309`, `#b91c1c`, `#bae6fd`, `#bfdbfe`, `#dc2626`, `#e0f2fe`, `#e2e8f0`, `#ecfdf5`, `#eff6ff`, `#f59e0b`, `#fde68a`, `#fecaca`, `#fef2f2`, `#fef3c7`, `#fffbeb`, `#64748b`, `#94a3b8`, etc. (sobre todo en `#bulkPluzModalOverlay` L3077–3254 y `renderModernCharts` L430–568) |
| [chartsManager.js](../../assets/js/components/chartsManager.js) | 32 hits / **19 únicos** | `#1d4ed8` (título de reporte), `#0f172a`, `#1e293b`, `#334155`, `#64748b`, `#b91c1c`, `#e2e8f0`, `#e8edf5`, `#eef2f7`, etc. |
| [dashboardManager.js](../../assets/js/components/dashboardManager.js) | 13 hits / **11 únicos** | `#38bdf8`, `#1e293b`, `#64748b`, `#831843`, `#94a3b8`, `#e2e8f0`, `#f59e0b`, `#f8fafc`, `#fffbeb` |
| [22-seguimiento-dia.js](../../assets/js/22-seguimiento-dia.js) (`PALETTE` L18–42) | 28 hits / **18 únicos** | `#4e8a42` (falla contraste AA), `#64748b` (debe ser `--ink-muted` `#546377`), `#edf0f5`, `#dfe5ef`, `#e2e8f0`, etc. |
| [pluz24hMatrix.js](../../assets/js/components/pluz24hMatrix.js) (`L9–14, 284–430`) | 13 hits / **11 únicos** | `#e2e8f0`, `#f8fafc`, `#fed7aa`, `#fff7ed`, `#cbd5e1` |
| [25-contractor-report.js](../../assets/js/25-contractor-report.js) | 28 hits / **18 únicos** | `#1d4ed8` (título de reporte Canvas L278), `#166534`, `#f0fdf4`, `#bbf7d0`, `#0f172a`, `#1e293b`, `#64748b`, `#e2e8f0`, `#f8fafc` |

### 3.2 Porción local de `AUD-011` — Tipografía `< 11px` y `tabular-nums`
- **Reglas `< 11px` verificadas:**
  - **CSS:** `.td-sort-icon` `10px` ([30-tables-modals.css:211](../../assets/css/30-tables-modals.css#L211)), `.td-fsm-mismatch-note` `10px` ([30-tables-modals.css:1181](../../assets/css/30-tables-modals.css#L1181)), `.bulk-jc-tag` / `.bulk-emp-pill` `10px` ([30-tables-modals.css:2154,2200](../../assets/css/30-tables-modals.css#L2154)), `.chart-card__pill span` `10.5px` ([40-drawers-charts.css:229](../../assets/css/40-drawers-charts.css#L229)), `.td-chart-tooltip__footer` `10.5px` ([40-drawers-charts.css:573](../../assets/css/40-drawers-charts.css#L573)).
  - **JS DOM / SVG:** `20-dashboard.js` (`486, 510, 544, 564` en SVG `10px`/`10.5px` y `3077–3096` en `#bulkPluzPreviewList` `10px` ×4), `chartsManager.js` (`484, 509, 543, 563` en SVG `10px`/`10.5px` y `638, 686, 718` en Canvas `10px`), `dashboardManager.js` (`183` `9px`, `374, 389, 405, 407, 424` `10px`), `25-contractor-report.js` (`285` `9.5px`, `340` `10px`, `461, 472` `9px`).
- **Jerarquía / Escala:** `.kpi-num` (`20-dashboard.css:86`, `40-drawers-charts.css:52`) y `.segdia-kpi-val` (`20-dashboard.css:757`) computan `28px` (`1.75rem`) fuera de la escala fija de 6 pasos (`--text-display: 1.5rem / 24px`).
- **`tabular-nums`:** Cumplido en `.kpi-num`, `.kpi-sub`, `.chart-legend-count`, `.chart-card__pill`, `.pluz24h-badge`, `.pluz24h-table td`, `#tdOmsTable`, `.td-cell-mono`, `.sup-eta-tag`, `.segdia-kpi-val`, `.segdia-pill`, `.closed-time-cell`, `.closed-dur-chip` y `.segdia-badge-val`. Únicamente falta `tabular-nums` explícito en los números de eje/barra de Canvas 2D (`pluz24hMatrix.js` y `25-contractor-report.js` ya usan `--font-mono` en tablas Canvas) y en el badge `#tableCasesCount` de `.td-table-title` (hereda de `.td-table-title`).

### 3.3 Porción local de `AUD-014` — Sombras, Radios y Espaciado Base `4px`
- **Sombras ad-hoc (vs `--shadow-sm / --shadow-md / --shadow-lg`):**
  - `20-dashboard.css`: `0 4px 16px rgba(17,28,56,0.2)` (`.view-header-bar` L30), `0 0 0 3px rgba(60,90,159,0.14/0.16)` (foco inputs L427, L477), `inset 3px 0 0 var(--pluz-green)` (`.closed-row-recent` L1183).
  - `30-tables-modals.css`: `0 16px 36px rgba(18,31,61,.18)` (`.multiselect-dropdown-menu` L41), `0 0 0 3px rgba(60,90,159,0.18)` (L157).
  - `40-drawers-charts.css`: `0 1px 2px rgba(17,28,56,0.08)` (`.chart-mode-btn.is-active` L367 y `.pluz24h-scope-btn.is-active` L1902), `0 0 0 2px rgba(...)` (L1941, L1997), `inset 3px 0 0 var(--plazo-warning)` (L2113).
- **Radios fuera de escala (`4 / 6 / 10 / 14 / 9999px`):**
  - `20-dashboard.css:262`: `.legend-color` usa `3px` (y luego `40-drawers-charts.css:480` lo cambia a `50%`).
  - `chartsManager.js` / `20-dashboard.js`: SVG `<rect>` usa `rx="3"` y `rx="2"` en barras agrupadas.
- **Espaciados fuera de múltiplos de `4px`:**
  - `20-dashboard.css` (`L1–1801`): **69 apariciones** (`1px`, `2px`, `5px`, `6px`, `10px`, `14px`, `15px`, `18px`, `25px`).
  - `30-tables-modals.css` (secciones 2A): **23 apariciones** (`1px`, `2px`, `3px`, `5px`, `6px`, `7px`, `10px`, `14px`).
  - `40-drawers-charts.css` (secciones 2A): **56 apariciones** (`2px`, `3px`, `5px`, `6px`, `7px`, `9px`, `10px`, `11px`, `14px`, `17px`, `18px`, `34px`).
  - `30-responsive.css` (`L263–357`): **5 apariciones** (`10px`, `14px`).

### 3.4 Porción local de `AUD-015` — Inline Styles y `!important`
- **Inline styles (`style="..."` / `.style.*`):**
  - [index.html](../../index.html): **22 `style="display: none;"`** en controles 2A (`L327, 331, 334, 384, 388, 407, 415, 419, 426, 427, 446, 495, 499, 503, 530, 531, 532, 565` en Plazos/Balance y `L1028, 1068, 1078, 1085` en `#bulkPluzModalOverlay`).
  - [20-dashboard.js](../../assets/js/20-dashboard.js): uso extensivo de `.style.*` para visibilidad (`style.display` en filtros, columnas, `#pluz24hPanel` y `#bulkPluzModalOverlay`) e inline `style="..."` en `#bulkPluzPreviewList` (`L3077–3110`) y `#bulkPluzAlert` (`L3134–3253`), más `style="width:100%; height:..."` en `<svg>` (`L599`) y `style="background:..."` en `.legend-color` (`L327`).
  - [dashboardManager.js](../../assets/js/components/dashboardManager.js): **33 líneas** con `style="..."` inline (celdas `<tr>`/`<td>` de tabla y flechas de ordenamiento) que divergen de las clases CSS ya adoptadas por `20-dashboard.js`.
  - [22-seguimiento-dia.js:2317](../../assets/js/22-seguimiento-dia.js#L2317): `contractorGroup.style.display`.
- **`!important` en CSS del bloque:**
  - `20-dashboard.css` (`L1–1801`): **0**.
  - `30-tables-modals.css` (secciones 2A): **6** (`L16–17`, `L1164–1176`).
  - `40-drawers-charts.css` (secciones 2A): **41** (37 en `.btn-copy-*` L1591–1728 + 3 en `@media (prefers-reduced-motion)` L2276–2300 + 1 en KPI L11).
  - `30-responsive.css` (`L263–357`): **9** (en `.table-section-card` L322, `#inputFilterTable` L326, etc.).
- **Nota breve sobre `AUD-016` (Motion — diferido a Fase 4):** Persisten transiciones con `ease` genérico en `20-dashboard.css` (16), `30-tables-modals.css` (8) y `40-drawers-charts.css` (24), además de `animationDuration: 250ms` en Chart.js (`22-seguimiento-dia.js`); ninguna bloquea la usabilidad ni la operación por teclado, por lo que no se propone refactor de motion aquí.
- **Rigor terminológico (`SLA` vs `plazo`):** Cero apariciones visibles de `"SLA"` en UI de `2A`; solo permanecen 6 comentarios internos JSDoc/JS en [chartsManager.js:4,23](../../assets/js/components/chartsManager.js#L4) y [25-contractor-report.js:211-225](../../assets/js/25-contractor-report.js#L211).

### 3.5 Hallazgos del Shell Global detectados durante la auditoría (Fuera de alcance 2A)
- **Nuevo hallazgo `Global` (`AUD-020`) — Solapamiento de pestañas en `.top-navbar` a `390×844`:** En móvil (`ind-390.png` y `seg-390.png`), los 4 botones de `.map-tabs-nav` (`#tabMapa`, `#tabTdOms`, `#tabTecnicos`, `#tabContratista`) se comprimen a `61.9px` de ancho cada uno y sus etiquetas de texto se montan unas encima de otras. Se registra como `Global` en [AUDIT_LOG.md](./AUDIT_LOG.md) para remediación del shell, sin proponer cambios dentro de 2A.

### 3.6 Estados límite verificados
1. **0 filas / búsqueda sin coincidencias:**
   - `#tdOmsTable`: antes del primer render (`index.html:535`) está vacío (`0` `<tr>`); tras render con filtro vacío (`__NO_MATCH_999__`), muestra `.td-empty-cell`, aunque con `colspan="13"` sobre 14 `<th>`.
   - `#pluz24hPanel`: muestra `.pluz24h-empty-state` legible y chips `Sin pendientes`.
   - `Seguimiento de Cerrados` y `Recurrencia 7D`: muestran `.closed-empty-state` y `.segdia-empty-state` claros.
2. **Muchos registros (`509` pendientes / `8,440` cerrados / `134` recurrentes):**
   - `Cerrados` pagina en bloques de `80` (`Mostrar más`) y `Recurrencia 7D` limita a Top 20 expandible, manteniendo fluidez.
   - `#tdOmsTable` renderiza las `509` filas de golpe dentro de `.dashboard-table-scroll` (`max-height: 460px`).
3. **Textos largos:**
   - `#tdOmsTable` trunca detalles operativos/críticos a 40 caracteres con `title="..."` (inaccesible en móvil táctil) y `.td-cell-falla` envuelve texto hasta `118px`.
   - En `Cerrados`, `.closed-note-text` permite clic / `Enter` / `Space` para expandir/contraer notas largas (`aria-expanded`).
4. **Loading / Error (`#bulkPluzModalOverlay` y `#seguimientoDiaOverlay`):**
   - `#bulkPluzAlert` en `20-dashboard.js` funciona para validación, carga y error de red, pero inyecta estilos inline con hexes Tailwind.
   - Los KPIs iniciales usan placeholder `—` (`data-loading-kpi`).
5. **Móvil (`390×844`):**
   - `#tdOmsModalOverlay` no tiene overflow de página (`375 === 375`), pero `.chart-card` fuerza scroll horizontal de `470px`, `#pluz24hTableWrap` desborda `646px` y múltiples controles interactivos miden `19–40px`.
   - `#seguimientoDiaOverlay` sí presenta **overflow horizontal severo (`759px` vs `375px`)** por `.segdia-card` sin `min-width: 0` (`749px`) y tablas sin contención.

---

## 4. Plan Priorizado de Cambios Locales (Pendiente de Aprobación para Fase 3B)

### Prioridad CRÍTICA
1. **Corregir contraste `2.75:1` en `#btnCloseBulkPluzModal` y `#bulkPluzModalOverlay`:**
   - Asegurar que `.ops-modal-header .btn-close-modal` (o `#bulkPluzModalOverlay .btn-close-modal`) use `#ffffff` con hover translúcido claro (`16.84:1`) en [30-tables-modals.css](../../assets/css/30-tables-modals.css) / [20-dashboard.css](../../assets/css/20-dashboard.css).
2. **Eliminar overflow horizontal en móvil (`390×844`) de `#seguimientoDiaOverlay`:**
   - Añadir `min-width: 0` en `.segdia-card`, `.segdia-chart-wrapper` y `.segdia-accordion`, y corregir `@media (max-width: 1024px)` en [20-dashboard.css:1717](../../assets/css/20-dashboard.css#L1717) a `grid-template-columns: minmax(0, 1fr)` para que Chart.js no expanda la tarjeta a `749px`.
   - Contener `.segdia-table-container` / `.segdia-closed-table-wrap` dentro de `max-width: 100%; min-width: 0;` y compactar `.segdia-time-filter` en una grilla `2×2` legible en móvil.
3. **Resolver porción local de `AUD-006` (`nested-interactive` en los 4 gráficos SVG):**
   - Quitar `role="img"` de `<svg class="chart-card__svg">` en [20-dashboard.js:599](../../assets/js/20-dashboard.js#L599) y [chartsManager.js:599](../../assets/js/components/chartsManager.js#L599) (mantener el título/descripción accesible en `<section>` / `aria-label` de un contenedor externo o `role="group"` en `<svg>`), logrando `0` violaciones Axe Core.

### Prioridad ALTA
4. **Resolver porción local de `AUD-013` y accesibilidad de tablas/controles:**
   - Añadir fila vacía inicial en `#tdOmsTableBody` en [index.html:535](../../index.html#L535) y reemplazar `style="display: none;"` de columnas condicionales (`#thSupervisorOperativoCol`, `#thSupervisorCriticoCol`, `#thContractorSupCol`) por `[hidden]` / ajuste dinámico de `colspan` para eliminar `th-has-data-cells`.
   - Añadir `tabindex="0" role="region" aria-label="..."` a `#pluz24hTableWrap` ([index.html:483](../../index.html#L483)), `.segdia-closed-table-wrap` ([22-seguimiento-dia.js:2112](../../assets/js/22-seguimiento-dia.js#L2112)), `.segdia-table-container` ([22-seguimiento-dia.js:2626](../../assets/js/22-seguimiento-dia.js#L2626)) y `.segdia-closures-scroll` ([22-seguimiento-dia.js:1861,1946](../../assets/js/22-seguimiento-dia.js#L1861)).
   - Convertir los encabezados ordenables de `#tdOmsTable` y `Seguimiento de Cerrados` en `<button type="button">` dentro de `<th>` (con `aria-sort` sincronizado en `updateTableSortHeaderIcons` y `updateClosedSortHeaderIcons`).
   - Añadir `aria-label` explícito a `#inputFilterTable` e `#inputSearchRecurrent`, `aria-label` + `role="img"` a `#chartSeguimientoA` / `#chartSeguimientoB`, y sincronizar `aria-pressed` en `setBulkPluzSelectedEstado()` ([20-dashboard.js:2833](../../assets/js/20-dashboard.js#L2833)).
5. **Corregir contrastes AA restantes (`dembrandt:check_contrast`):**
   - Sustituir `PALETTE.cierresBosque` (`#4e8a42`, `4.17:1`) por `--pluz-green-text` (`#2f6b25`, `6.46:1`) en las etiquetas de barras de [22-seguimiento-dia.js:27,1332](../../assets/js/22-seguimiento-dia.js#L1332).
   - Sustituir `#94a3b8` (`2.56:1`) por `--ink-muted` (`#546377`, `6.13:1`) en `#bulkPluzPreviewList` ([20-dashboard.js:3078,3081](../../assets/js/20-dashboard.js#L3078)) y [dashboardManager.js:407,424](../../assets/js/components/dashboardManager.js#L407).
6. **Garantizar objetivos táctiles `≥ 44×44px` en móvil (`390×844`):**
   - Corregir la cascada de `.multiselect-btn` en vistas analíticas (`#tdOmsModalOverlay`, `#seguimientoDiaOverlay`, `#segdiaCerradosAccordion`) para que midan `min-height: 44px` en `≤ 640px` (venciendo a `30-tables-modals.css:22`).
   - Elevar a `min-height: 44px` en `≤ 640px` los controles de `#tdOmsModalOverlay` (`#tdFilterGroupCapaSed` botón, `.td-filter-chip`, `.chart-mode-btn`, `.chart-legend-item`, `.chart-card__action-btn`, `#btnTogglePluz24h`, `#pluz24hTotalBadge`, `.pluz24h-chip`, `.pluz24h-interval-btn`, `.pluz24h-cell-btn`, acciones en `#tdOmsTable`) y de `#seguimientoDiaOverlay` (`.segdia-ticket-pill`, `.closed-note-text`), además de hacer botones de footer full-width en `#bulkPluzModalOverlay` en móvil.

### Prioridad MEDIA
7. **Limpieza local de `AUD-010` (Tokens de color y Tailwind drift):**
   - Reemplazar hexes hardcoded de `20-dashboard.css` (`L1–1801`), secciones 2A de `30-tables-modals.css` y `40-drawers-charts.css`, `20-dashboard.js` (`renderModernCharts`, `#bulkPluzPreviewList` y `#bulkPluzAlert` usando clases `.ops-alert--*`), `chartsManager.js`, `dashboardManager.js`, `22-seguimiento-dia.js`, `pluz24hMatrix.js` y `25-contractor-report.js` (`#1d4ed8` → `--pluz-blue`, `#64748b` → `--ink-muted` `#546377`, etc.).
8. **Limpieza local de `AUD-011` (Tipografía `< 11px` y escala Operate Mode):**
   - Subir a `≥ 11px` todas las reglas CSS/JS/SVG/Canvas `< 11px` (`.td-sort-icon`, `.td-fsm-mismatch-note`, `.bulk-jc-tag`, `.chart-card__pill span`, `.td-chart-tooltip__footer`, SVG `> 24h` / valores de barra, `#bulkPluzPreviewList`, Canvas 2D de `chartsManager.js` y `25-contractor-report.js`).
   - Alinear `.kpi-num` y `.segdia-kpi-val` a `var(--text-display)` (`1.5rem / 24px`) y unificar alturas de `.filters-toolbar` en desktop (`38px`).
9. **Limpieza local de `AUD-014` (Sombras, radios y espaciado base `4px`):**
   - Normalizar radios (`legend-color` a `--radius-full`, `rx="4"` en SVG) y sombras ad-hoc (`0 16px 36px` → `--shadow-md`, `0 4px 16px` → `--shadow-sm` o plano), y llevar márgenes/paddings/gaps clave del bloque a múltiplos de `4px`.
10. **Mejoras de densidad y legibilidad en gráficos y Matriz 24h:**
    - Añadir marcador textual `+24h` en filas `≥ 24h` de `#pluz24hTableWrap` en modo `Todos` (no depender solo del borde ámbar `3px`).
    - Mostrar etiqueta numérica al final de cada barra en `Cierres por Contratista (Semana)` (`22-seguimiento-dia.js`) incluyendo valores `0` o bajos (`PA`, `DOMINION`, `APOYO`).
    - Alinear `.filters-toolbar` en desktop para evitar la 3.ª fila huérfana cuando los botones de reporte están ocultos o inactivos, y mejorar `.bulk-pluz-preview-head` para evitar quiebre asimétrico.

### Prioridad BAJA
11. **Higiene local de `AUD-015` y consolidación JS:**
    - Reemplazar `style="display: none;"` en `index.html` (alcance 2A) por `[hidden]` / clases semánticas y retirar los inline `style="..."` de `#bulkPluzPreviewList`, `#bulkPluzAlert` y `dashboardManager.js` (alineando `dashboardManager.js` / `chartsManager.js` con `20-dashboard.js` para eliminar la divergencia de copias duplicadas).
    - Limpiar los comentarios internos que aún mencionan `SLA` en `chartsManager.js` y `25-contractor-report.js` y regenerar los bundles con `node scripts/build-bundle.js`.

---

## 5. Ejecución y Verificación Post-Cambio (Fase 3B — 2026-12-08)

Se ejecutaron los ítems **1 al 10 completos** y el **ítem 11 acotado**, manteniendo intactos `AUD-020` (Global), `AUD-016` (Fase 4) y las secciones compartidas fuera del alcance 2A.

### Archivos modificados
* HTML: `index.html` (`[hidden]` en `#pluz24hPanel` y columnas de supervisión `#tdOmsTable`, `<button class="td-sort-btn">` + `aria-sort`, `tabindex="0"` + `role="region"` en `#pluz24hTableWrap`, `aria-label` en `#inputFilterTable`, fila inicial en `#tdOmsTableBody`, hashes regenerados).
* CSS (alcance 2A): `assets/css/20-dashboard.css` (`L1–1801`), `assets/css/30-tables-modals.css` (secciones `#tdOmsTable`, `.bulk-pluz-*`, `.ops-alert`, `.filters-toolbar` e ícono de cierre acotado a `#bulkPluzModalOverlay`), `assets/css/40-drawers-charts.css` (`.kpi-num`, `.chart-card*`, `.legend-color--*`, `#pluz24hPanel`), `assets/css/30-responsive.css` (`L263–357`, `.multiselect-btn` móvil acotado a `#tdOmsModalOverlay` y `#seguimientoDiaOverlay`).
* JS (alcance 2A): `assets/js/20-dashboard.js`, `assets/js/components/chartsManager.js`, `assets/js/components/dashboardManager.js`, `assets/js/components/pluz24hMatrix.js`, `assets/js/25-contractor-report.js`, `assets/js/22-seguimiento-dia.js`, `assets/js/42-seguimiento-cerrados.js`.
* Bundles regenerados (`node scripts/build-bundle.js`): `assets/js/00-modules.bundle.js`, `assets/css/90-modern.css`.

### Resultados de pruebas y verificación en vivo
* **Tests unitarios (`node --test`):** 90/90 tests aprobados en las 12 suites del bloque y línea base (`dashboard-modules-split`, `dashboard-presentation`, `td-oms-polish`, `pluz-24h-matrix`, `supervisor-bulk-paste`, `contractor-report-copy`, `balance-diario-polish`, `seguimiento-dia`, `seguimiento-dia-reincidencias`, `seguimiento-cerrados`, `css-architecture`, `shell-a11y-baseline`). Fallo preexistente fuera de alcance 2A en `tests/mobile-cohesion-polish.test.js` (`#0284c7` de `00-tokens.css` compilado en `90-modern.css`).
* **Axe Core `4.10.2` (`1440×900` y `390×844`):**
  * `#tdOmsModalOverlay` (`#pluz24hPanel` colapsado y expandido): **0 violaciones** (`nested-interactive`, `aria-allowed-attr` y `scrollable-region-focusable` eliminadas). Único `incomplete`: `th-has-data-cells (1)` cuando `#thContractorSupCol` permanece `[hidden]` para perfil `PLUZ` (14 `<th>` en DOM vs. 13 columnas visibles).
  * `#bulkPluzModalOverlay` (abierto con fila de previsualización): **0 violaciones y 0 incomplete** en `1440×900` y `390×844`. Botón `#btnCloseBulkPluzModal` verificado en `rgb(255, 255, 255)` (`36×36 px` desktop, `44×44 px` móvil), botones del pie apilados (`318×44 px` móvil) y alertas vía `.ops-alert--error`.
  * `#seguimientoDiaOverlay` (`Seguimiento de Cerrados` expandido): **0 violaciones** en `1440×900` (0 `incomplete`) y `390×844` (`incomplete`: 21 comprobaciones de `color-contrast` sobre contenedores con scroll).
* **Interacción y layout en vivo:**
  * Overflow móvil Balance Diario (`390×844`): **eliminado** (`document.documentElement`: `scrollWidth 390 === clientWidth 390`; `#seguimientoDiaOverlay`: `375 === 375`; `.segdia-root`: `351 === 351`; antes `759` vs. `375` en `AUD-021`). `.segdia-time-filter` verificado en grilla compacta 2 columnas con controles de `44 px` y `.segdia-kpi-val` / `.kpi-num` en `24px` (`tabular-nums`).
  * Ordenamiento en vivo: `#tdOmsTable` (`ticket`: `2600273504` asc → `2600277067` desc) y `Seguimiento de Cerrados` (`00:12` asc → `23:01` desc) con `aria-sort` actualizado; estado vacío de búsqueda en `#tdOmsTable` verificado con `colspan="13"` (`13` columnas visibles).
  * Objetivos táctiles móvil (`390×844`): `44 px` verificados en `.multiselect-btn`, `.td-filter-chip`, `.btn-action-sm`, `#btnResetFilters`, `.pluz24h-toggle`, `.pluz24h-scope-btn`, `.pluz24h-cell-btn` (`44×44`), `.btn-ticket-pin` (`44×44`), `.segdia-ticket-pill` y `.segdia-btn-focus-sed` (`44×44`).
