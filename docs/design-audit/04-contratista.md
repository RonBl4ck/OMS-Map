# Fase 3A — Auditoría de Diseño: 4. Contratista (`primaryView: contratista`)

**Fecha:** 2026-12-10  
**Alcance auditado (solo lectura; sin cambios de código de aplicación):**
- **HTML:** `#contractorMapBulkBar` (`L304–312`), `#contratistaOverlay` (`L861–1025`), `#contractorSupModalOverlay` (`L1274–1355`), `#contractorMapBulkModalOverlay` (`L1358–1415`), `#contractorBulkConflictOverlay` (`L1418–1437`) y `#contractorExcelBulkModalOverlay` (`L1440–1486`) en [index.html](../../index.html).
- **CSS:** Secciones de Contratista en [20-dashboard.css](../../assets/css/20-dashboard.css) (`L2760–3435`), [30-tables-modals.css](../../assets/css/30-tables-modals.css) (`L4630–5676`), [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (`L2405–3000`) y [30-responsive.css](../../assets/css/30-responsive.css) (ausencia total de reglas `@media (max-width: 640px)` para `#contratistaOverlay` / `#contractor*`).
- **JS:** [46-contratista-view.js](../../assets/js/46-contratista-view.js), [contractorSupervisionService.js](../../assets/js/services/contractorSupervisionService.js), [contractorChartsManager.js](../../assets/js/components/contractorChartsManager.js), [contractorExcelBulkManager.js](../../assets/js/components/contractorExcelBulkManager.js) y [contractorMapBulkManager.js](../../assets/js/components/contractorMapBulkManager.js).

**Contexto evaluado:** Sesión autenticada (`PLUZ`) en **Desktop (`1440×900`)** y **Móvil (`390×844`)** con datos vivos en `#contratistaOverlay` (`232` seguimientos activos visibles: `185` en curso, `14` ejecutados/C. Campo, `16` con código y descargo, `76`/`121` técnicos en carga por canal y sección `Historial de Cerrados del Día — Fuera de Campo` activa). Además, para verificar los 4 modales exclusivos de edición (`#contractorSupModalOverlay`, `#contractorExcelBulkModalOverlay`, `#contractorMapBulkModalOverlay` + `#contractorMapBulkBar` y `#contractorBulkConflictOverlay`) y los controles editables de fila, se invocaron sus flujos JS reales en sesión de prueba efímera en memoria (sin modificar credenciales ni archivos del repositorio).

---

## 1. UI/UX Pro Max (Jerarquía, Densidad, Flujos y Móvil `390×844`)

### 1.1 Vista Principal `#contratistaOverlay` (KPIs, Filtros, Gráficos y `#contratistaTable`)
1. **Jerarquía visual de KPIs y gráficos (`#contratistaOverlay`):**
   - Los 4 KPIs superiores (`#contrKpiTotal`, `#contrKpiEnCurso`, `#contrKpiEjecutados`, `#contrKpiConDescargo`) usan `24px` (`--font-display`) + `tabular-nums` en desktop (`1440×900`), aunque bajan a `20px` en móvil (`≤ 640px`) por regla compartida en [30-responsive.css:333](../../assets/css/30-responsive.css#L333).
   - El colapso por defecto de `Analítica del Turno` (`#btnToggleContratistaCharts`) y `Carga por Técnico` (`#btnToggleContratistaWorkload`) evita empujar `#contratistaTable` fuera del primer viewport en desktop.
   - **Fricciones detectadas en analítica y carga por técnico:**
     - `.contr-donut-pct` mide `22px` en lugar de `24px` (`--text-display`).
     - El botón de filtro por canal dentro de `Carga por Técnico (JC)` (`.contr-chart-ch-btn`: `Todos / FSM / Fuera`) mide apenas **`20px` de alto**, y las píldoras superiores (`.contr-channel-pill`) miden **`24–25px`**.
     - Las barras horizontales clicables (`.contr-workload-label`: `18px`, `.contr-bar-seg`: `12px`, `.contr-plazo-label`: `14–29px`, `.contr-legend-row`: `26px`) presentan áreas de clic estrechas tanto en desktop como en móvil.
2. **Densidad y escaneabilidad de `#contratistaTable`:**
   - La tabla tiene **14 columnas** (`Ticket`, `ODM`, `Empresa`, `Estado`, `Técnico (JC)`, `Ruta`, `Código`, `Hora Restauración`, `Descargo`, `SED`, `Suministro`, `Intervalo`, `Actualización`, `Acción`), por lo que desborda horizontalmente **`615px` en `1440×900`** (`overflowY: 13125`) y **`1605px` en `390×844`**, cortando la columna `Descargo` y dejando `SED`, `Suministro`, `Intervalo`, `Actualización` y `Acción` fuera de vista sin scroll horizontal.
   - A diferencia de `#tdOmsTable`, `#callsTable` y `.tech-detail-table` (que ya cuentan con patrón card-table / hint táctil en `≤ 640px` dentro de [30-tables-modals.css:1899-1950](../../assets/css/30-tables-modals.css#L1899-L1950)), `#contratistaTable` **no tiene adaptación responsive en móvil (`390×844`)** ni en [30-responsive.css](../../assets/css/30-responsive.css).
3. **Overflow horizontal crítico en móvil (`390×844`) al expandir Cerrados Fuera de Campo:**
   - Al expandir `#contratistaClosedOutsideSection`, **`#contratistaOverlay` desborda horizontalmente `309px`** (`scrollWidth: 699` vs `clientWidth: 390`).
   - **Causa raíz exacta:** `#contratistaClosedOutsideBody` ([index.html:1008](../../index.html#L1008)) usa `class="td-table-scroll contr-closed-outside-body"`, pero **la clase `.td-table-scroll` no existe en ninguna hoja CSS** y `.contr-closed-outside-body` ([20-dashboard.css:3385](../../assets/css/20-dashboard.css#L3385)) solo define `border-top` sin `overflow-x: auto; max-width: 100%;`. En consecuencia, `#contratistaClosedOutsideTable` (`686px` de ancho) empuja el `<section>` y todo `#contratistaOverlay` fuera del viewport.

### 1.2 Flujos Individual y Masivos (`SupModal`, `ExcelBulk`, `MapBulk` y `ConflictModal`)
1. **Supervisión individual (`#contractorSupModalOverlay`):**
   - Buena separación de metadatos OMS en píldoras (`Ticket`, `ODM`, `SED`, `Suministro`, `Intervalo`, `Inicio`) y asteriscos condicionales (`data-closure-req`) para `C. CAMPO` / `EJECUTADO`.
   - **Fricción crítica en móvil (`390×844`):** `.contractor-sup-footer-actions` ([30-tables-modals.css:4915](../../assets/css/30-tables-modals.css#L4915)) usa `display: flex; gap: 8px; margin-left: auto;` **sin `flex-wrap: wrap`**. Al tener 4 botones (`🗑️ Eliminar`, `Cancelar`, `🔒 Cerrar OMS`, `💾 Guardar Supervisión`), el pie desborda **`32px` horizontalmente** dentro de `.sup-drawer-body` y recorta `Eliminar` y `Guardar Supervisión` en los bordes.
   - **Salto de título en header móvil:** `.sup-header-title` ([30-tables-modals.css:3735](../../assets/css/30-tables-modals.css#L3735)) usa `display: inline-flex; gap: 6px;`, lo que separa el texto del `#<span id="contractorSupModalTicketNum">` como un bloque distante en el borde derecho al hacer wrap en `390px`.
2. **Carga masiva por Excel (`#contractorExcelBulkModalOverlay`):**
   - Flujo claro en 3 pasos: selector de estado de despacho, textarea de pegado con contador (`detectados` / `activos en OMS`) + toggle de ruta, y vista previa con badges (`OperaLog`, `Ya asignado`, `Sin cruce OMS`).
   - **Fricciones:** Checkbox `#chkContractorExcelAssignRoute` (`13×13 px` sin área táctil ampliada), chips `.sup-chip-btn` de `27px` en desktop y `#btnCloseContractorExcelBulk` de `16.3×27 px` en desktop.
3. **Selección masiva en mapa (`#contractorMapBulkBar` + `#contractorMapBulkModalOverlay`) y Conflictos (`#contractorBulkConflictOverlay`):**
   - **Header roto en móvil (`390×844`):** En `#contractorBulkModalTitle` (`⚡ Asignación Masiva en Mapa (<span id="contractorBulkModalCount">0</span> tickets)`), `.sup-header-title` (`inline-flex` + `gap: 6px`) parte visualmente el paréntesis de apertura del contador (`Mapa (      2 tickets)`).
   - **Targets diminutos en reordenamiento de chips:** `.contractor-bulk-chip__move` (`↑`/`↓`) mide **`18×18 px`** y `.contractor-bulk-chip__remove` (`×`) mide **`16×16 px`** tanto en desktop como en móvil.
   - **En `#contractorMapBulkBar`:** Los 4 botones usan `.ops-btn-sm` (`28px` de alto en desktop) y `#btnCloseContractorBulkMode` mide **`29×44 px`** en móvil (ancho `< 44px`).
   - **En `#contractorBulkConflictOverlay`:** Flujo claro (`Cancelar` / `Omitir ya asignados` / `Reasignar de todas formas`) y `0px` de overflow en desktop y móvil, aunque carece de botón `✕` en `.ops-modal-header` para consistencia con los demás modales.

### 1.3 Inventario de Targets Menores al Mínimo (`< 34px` desktop / `< 44×44 px` móvil)
| Contenedor | Viewport | Conteo total | Controles críticos observados (`ancho × alto px`) |
| :--- | :---: | :---: | :--- |
| `#contratistaOverlay` (default) | `1440×900` | **626** | `#inputContratistaSearch` (`505.7×29`), `#selectContratistaEstado` (`232×31`), `#selectContratistaTecnico` (`217×31`), `#selectContratistaEmpresa` (`170×31`), `#btnToggleContratistaCharts` (`127×28`), `#btnToggleContratistaWorkload` (`126.6×28`), `.contr-channel-pill` (`24–25`), `.contr-action-btn` (`104.7×28`), `.contr-delete-btn` (`31.1×28`), `.sup-jc-copy-btn-xs` (`25.1×24`), `.contr-ticket-map-btn` (`63.2×14`), `.contr-route-input` (`44×22`), `.contr-route-arrow` (`18×13`). |
| `#contratistaOverlay` (default) | `390×844` | **392** | `#inputContratistaSearch` (`306×29`), selects de filtro (`31`), `.contr-channel-pill` (`24–25`), `.contr-delete-btn` (`31.1×44`, ancho `< 44`), `.sup-jc-copy-btn-xs` (`25.1×24`), `.contr-ticket-map-btn` (`63.2×14`), `.contr-route-input` (`44×22`), `.contr-route-arrow` (`18×13`). |
| `#contratistaOverlay` (gráficos abiertos) | `1440×900` / `390×844` | **717** / **473** | `.contr-chart-ch-btn` (`20`), `.contr-workload-label` (`18`), `.contr-bar-seg` (`12`), `.contr-chart-toggle-more` (`24`), `.contr-legend-row` (`26`), `.contr-plazo-label` (`14–29`). |
| `#contractorSupModalOverlay` | `1440×900` | **13** | `#btnCloseContractorSupModal` (`16.3×27`), `7` `.sup-chip-btn` (`27`), `#btnRefreshContractorOperaLogJc` (`86.3×20.3`), `4` inputs (`29–31`). |
| `#contractorSupModalOverlay` | `390×844` | **4** | `#contractorSupInputEstado` (`29`), `#contractorSupInputTecnico` (`29`), `#contractorSupInputCodigo` (`29`), `#contractorSupInputHoraRest` (`31`). |
| `#contractorExcelBulkModalOverlay` | `1440×900` / `390×844` | **7** / **1** | Desktop: `#btnCloseContractorExcelBulk` (`16.3×27`), `5` `.sup-chip-btn` (`27`), `#chkContractorExcelAssignRoute` (`13×13`). Móvil: `#chkContractorExcelAssignRoute` (`13×13`). |
| `#contractorMapBulkBar` | `1440×900` / `390×844` | **4** / **1** | Desktop: `4` botones `.ops-btn-sm` (`28` alto, `#btnCloseContractorBulkMode` `29×28`). Móvil: `#btnCloseContractorBulkMode` (`29×44`). |
| `#contractorMapBulkModalOverlay` | `1440×900` / `390×844` | **17** / **9** | Desktop: `#btnCloseContractorBulkModal` (`16.3×27`), `#btnContractorBulkSortProximity` (`28`), `.contractor-bulk-chip__move` (`18×18`), `.contractor-bulk-chip__remove` (`16×16`), `5` `.sup-chip-btn` (`27`), `#btnRefreshContractorBulkJc` (`20.3`), `2` inputs (`29`), checkbox (`13×13`). Móvil: chips `18×18`/`16×16`, `2` inputs (`29`), checkbox (`13×13`). |

---

## 2. Auditoría de Accesibilidad (Axe Core `4.10.2` + Revisión Manual Teclado/ARIA/Contraste)

### 2.1 Resultados de Axe Core `4.10.2` sobre DOM vivo
| Escenario evaluado | Viewport | Regla Axe | Impacto | Conteo | Selectores / Detalle |
| :--- | :---: | :--- | :--- | :---: | :--- |
| `#contratistaOverlay` (default con filas) | `1440×900` y `390×844` | `0` violaciones | — | — | Oculta el defecto de `.contratista-table-scroll` al existir botones focuseables dentro de `<tbody>`. |
| `#contratistaOverlay` (gráficos expandidos) | `1440×900` | **`aria-required-children`** | **Critical** | **1** | `.contr-donut-legend` (`role="list"`) contiene `<button class="contr-legend-row">` sin `role="listitem"`. |
| `#contratistaOverlay` (gráficos expandidos) | `1440×900` | **`label-content-name-mismatch`** | **Serious** | **6** | `.contr-legend-row` ([contractorChartsManager.js:1225](../../assets/js/components/contractorChartsManager.js#L1225)): texto visible `"Sin tomar 270 78%"` vs `aria-label="Filtrar Sin tomar: 270 tickets (78%)"`. |
| `#contratistaOverlay` (gráficos expandidos) | `1440×900` y `390×844` | **`nested-interactive`** *(Local `AUD-006`)* | **Serious** | **3** | `.contr-donut-svg` (`L1244`), `.contr-hourly-svg` (`L1362`) y `.contr-closure-hourly-svg` (`L1479`) tienen `<svg role="img">` envolviendo `<circle role="button" tabindex="0">` y `<g role="button" tabindex="0">`. |
| `#contratistaOverlay` (estado vacío) | `390×844` | **`scrollable-region-focusable`** *(Local `AUD-013`)* | **Serious** | **1** | `.contratista-table-scroll` (`overflowX: 1605` en móvil / `615` en desktop) carece de `tabindex="0"` y `role="region"`. |
| `#contractorSupModalOverlay` | `1440×900` y `390×844` | `0` violaciones | — | — | Focus trap (`ModalA11y`) verificado (`bgInertCount: 26`). |
| `#contractorExcelBulkModalOverlay` | `1440×900` y `390×844` | `0` violaciones | — | — | Focus trap (`ModalA11y`) verificado (`bgInertCount: 26`). |
| `#contractorMapBulkBar` | `1440×900` y `390×844` | `0` violaciones | — | — | `role="region"`, `aria-label="Selección masiva en mapa"`. |
| `#contractorMapBulkModalOverlay` | `1440×900` y `390×844` | `0` violaciones | — | — | Focus trap (`ModalA11y`) verificado (`bgInertCount: 26`). |
| `#contractorBulkConflictOverlay` | `1440×900` y `390×844` | `0` violaciones | — | — | Focus trap (`ModalA11y`) verificado (`bgInertCount: 26`). |

### 2.2 Hallazgos Manuales de ARIA, Teclado, `AUD-013` y Modales
1. **Porción local de `AUD-013` (Tablas scrollables, encabezados ordenables y estado vacío):**
   - `.contratista-table-scroll` ([index.html:971](../../index.html#L971)) y `#contratistaClosedOutsideBody` ([index.html:1008](../../index.html#L1008)) carecen de `tabindex="0"`, `role="region"` y `aria-label` descriptivo.
   - `#contratistaTable` ([index.html:975-987](../../index.html#L975-L987)) usa `<th class="td-th-sortable" data-contr-sort="..." onclick="sortContratistaTable(...)">` sin `<button type="button">` interno, por lo que no es operable desde teclado; además [46-contratista-view.js:222](../../assets/js/46-contratista-view.js#L222) sobrescribe `th.innerHTML` con `<span ... style="color: #38bdf8; font-weight: bold;">`.
   - `#contratistaClosedOutsideTableBody` ([index.html:1021](../../index.html#L1021)) inicia como `<tbody>` vacío sin fila vacía accesible (`<td colspan="7" class="td-empty-cell">...</td>`) para el estado inicial.
2. **Gestión de `aria-hidden` / `inert` y foco en los 4 modales + barra de mapa:**
   - En estado abierto, `ModalA11y.openModal` aplica `role="dialog"`, `aria-modal="true"`, `data-modal-inert="true"` al fondo (`26` hermanos) y mantiene el focus trap (`Tab` / `Shift+Tab` probados y confirmados dentro del modal).
   - Sin embargo, en el HTML inicial cerrado ([index.html:304,1274,1358,1418,1440](../../index.html#L1274)), los 4 modales y `#contractorMapBulkBar` usan `style="display: none;"` sin `aria-hidden="true"` ni `inert` / `[hidden]` iniciales. Al abrir y cerrar, `ModalA11y.closeModal` devuelve el foco al disparador y restaura el fondo.
   - Nota de integración global (`AUD-031` en `AUDIT_LOG.md`): `.critical-toast-banner` (`z-index: 99999` en [40-drawers-charts.css:1373](../../assets/css/40-drawers-charts.css#L1373)) se superpone encima de `#contractorSupModalOverlay` (`z-index: 4200`) y `#contractorExcelBulkModalOverlay` (`z-index: 10050`), tapando acciones del footer en móvil.
3. **Labels huérfanos/faltantes y atributos de chips:**
   - `#contractorSupInputEstado` ([index.html:1312](../../index.html#L1312)) y `#contractorBulkInputEstado` ([index.html:1393](../../index.html#L1393)) no tienen `<label for="...">` asociado; el `<label class="sup-subcard-label">` previo ([index.html:1298,1381](../../index.html#L1298)) es un label huérfano sin `for`.
   - `#contractorSupEstadoChips` ([index.html:1302](../../index.html#L1302)) y `#contractorBulkEstadoChips` ([index.html:1385](../../index.html#L1385)) no actualizan `aria-pressed` (a diferencia de `#contractorExcelEstadoChips` en [contractorExcelBulkManager.js:606](../../assets/js/components/contractorExcelBulkManager.js#L606)).
   - `.contr-legend-row` ([contractorChartsManager.js:1225](../../assets/js/components/contractorChartsManager.js#L1225)) y `.contr-bar-seg` / `.contr-workload-label` / `.contr-plazo-label` (`L1132,1137,1281,1286`) repiten `role="button" tabindex="0"` redundantes sobre `<button type="button">`.

### 2.3 Verificación de Contraste WCAG 2.1 AA (Fallas Locales y Tokens Contratista)
| Elemento / Archivo | Par medido (computado) | Ratio | Requerido | Veredicto |
| :--- | :--- | :---: | :---: | :--- |
| Feedback informativo/guardado (`contractorSupervisionService.js:2305,2351`) | `#0284c7` sobre `#ffffff` | **4.10:1** | 4.5:1 | **FALLA AA** → usar clase semántica con `var(--pluz-blue)` (`6.66:1`) |
| Botón Áreas JC activo (`30-tables-modals.css:4961`) | `#ffffff` sobre `#059669` | **3.77:1** | 4.5:1 | **FALLA AA** → usar `#047857` (`5.48:1`) o `--pluz-green-text` (`#2f6b25`, `6.46:1`) |
| Pill `.contr-wl-pendiente` (`30-tables-modals.css:5240`) | `#15803d` sobre `rgba(34,197,94,0.14)` / `#f8f9fa` | **4.25:1** | 4.5:1 | **FALLA AA** → usar `var(--pluz-green-text)` sobre `var(--plazo-ok-subtle)` (`5.89:1`) |
| Pill `.contr-wl-derivado` (`20-dashboard.css:2846`) | `#b45309` sobre `rgba(217,119,6,0.14)` / `#f8f9fa` | **4.13:1** | 4.5:1 | **FALLA AA** → usar `var(--plazo-warning-text)` sobre `var(--plazo-warning-subtle)` (`6.37:1`) |
| Badge `.excel-bulk-badge-operalog` (`30-tables-modals.css:5457`) | `#15803d` sobre `rgba(34,197,94,0.14)` / `#ffffff` | **4.45:1** | 4.5:1 | **FALLA AA** → usar `var(--pluz-green-text)` sobre `var(--plazo-ok-subtle)` (`5.89:1`) |
| Badge `.excel-bulk-badge-conflict` (`30-tables-modals.css:5463`) | `#b45309` sobre `rgba(245,158,11,0.16)` / `#ffffff` | **4.43:1** | 4.5:1 | **FALLA AA** → usar `var(--plazo-warning-text)` sobre `var(--plazo-warning-subtle)` (`6.37:1`) |
| Barras SVG `contractorChartsManager.js:1345` | `#94a3b8` sobre `#ffffff` | **2.56:1** | 3.0:1 (UI) | **FALLA AA (1.4.11)** → usar `var(--ink-muted)` (`#546377`, `6.13:1`) |
| Segmentos SVG/barras `contractorChartsManager.js:26-27` | `#22c55e` (`2.28:1`) y `#f97316` (`2.80:1`) sobre `#ffffff` | **2.28–2.80:1** | 3.0:1 (UI) | **FALLA AA (1.4.11)** → usar `#15803d` / `--pluz-green-text` y `--contractor-cobra` (`#ea580c`, `3.56:1`) |
| `--contractor-lari` (`#7c3aed`) sobre `#ffffff` / `--contractor-lari-subtle` (`#ede9fe`) | `#7c3aed` sobre `#ffffff` / `#ede9fe` | **5.70:1** / **4.80:1** | 4.5:1 | **PASA AA** |
| `--contractor-{cobra,dominion,inmel}` (`#ea580c`, `#0284c7`, `#059669`) como texto sobre `#ffffff` o `-subtle` *(Global `AUD-030`)* | `#ea580c` (`3.56`/`3.35`), `#0284c7` (`4.10`/`3.57`), `#059669` (`3.77`/`3.32`) | **3.32–4.10:1** | 4.5:1 | **FALLA AA como texto** *(pasan ≥ 3:1 como trazo/gráfico; requieren variantes `-text` globales en `00-tokens.css`)* |

---

## 3. Auditoría Dembrandt + Impeccable (`00-global-baseline.md`)

1. **`AUD-010` — Porción final de hexes hardcoded / Tailwind drift:**
   - [20-dashboard.css](../../assets/css/20-dashboard.css#L2760-L3435): `79` ocurrencias (`28` únicos, incluyendo `#0f172a`, `#1e293b`, `#475569`, `#64748b`, `#94a3b8`, `#cbd5e1`, `#e2e8f0`, `#f1f5f9`, `#f59e0b`, `#f8fafc`).
   - [30-tables-modals.css](../../assets/css/30-tables-modals.css#L4630-L5676): `67` ocurrencias (`33` únicos, incluyendo `#059669`, `#0f766e`, `#15803d`, `#1d4ed8`, `#1e293b`, `#22c55e`, `#2563eb`, `#334155`, `#475569`, `#64748b`, `#dc2626`, `#e2e8f0`, `#f59e0b`, `#f8fafc`, `#f97316`).
   - [40-drawers-charts.css](../../assets/css/40-drawers-charts.css#L2405-L3000): `3` ocurrencias (`#15803d`, `#b91c1c`, `#f8fafc`).
   - **JS local:** `46-contratista-view.js` (`L222`: `#38bdf8` inline), `contractorSupervisionService.js` (`6` hits: `#475569`, `#dc2626`, `#0284c7`), `contractorChartsManager.js` (`11` hits: `#f97316`, `#22c55e`, `#2563eb`, `#9333ea`, `#d97706`, `#64748b`, `#10b981`, `#0ea5e9`, `#3c5a9f`, `#94a3b8`, `#6cab5e`), `contractorMapBulkManager.js` (`6` hits: `#2563eb`, `#3b82f6`, `#dc2626`).
2. **`AUD-011` — Tipografía `< 11px`, escala Operate Mode (`24/18/15/13/11/12px mono`) y `tabular-nums`:**
   - **Reglas `< 11px`:** `19` en CSS (`20-dashboard.css`: `3` de `10px–10.5px`; `30-tables-modals.css`: `11` de `8px–10.5px` como `.contr-route-arrow` `8px`, `.sup-contractor-card-label` `9.5px`, `.contractor-sup-meta`/`.contractor-sup-indicator`/`.contr-wl-pill`/`.contractor-bulk-chip__move` `10px`; `40-drawers-charts.css`: `5` de `9.5px–10.5px` como `.contr-hourly-axis` `9.5px`, `.contr-donut-sub`/`.contr-hourly-val` `10px`, `.contr-mini-legend-item`/`.contr-plazo-alert-pill` `10.5px`). En DOM vivo se midieron `221` textos `< 11px` en vista por defecto y hasta `834` con gráficos expandidos en móvil.
   - **Tamaños fuera de escala:** `11.5px`, `12.5px`, `13.5px`, `14px`, `15.5px`, `16px`, `20px` (KPIs en móvil `≤ 640px`), `22px` (`.contr-donut-pct`).
   - `tabular-nums` presente en KPIs, tablas y contadores; verificar también `.contractor-sup-pill` y badges de ruta.
3. **`AUD-014` — Sombras, radios y espaciado base 4px:**
   - **Radios no oficiales:** `28` reglas con `0`, `3px`, `5px`, `7px`, `8px`, `999px` (en vez de `9999px`) y `50%`.
   - **Sombras ad-hoc:** `10` declaraciones fuera de `--shadow-sm/md/lg` (`0 1px 2px rgba(17,28,56,0.04)`, `0 1px 3px rgba(180,83,9,0.08)`, `0 1px 4px rgba(180,83,9,0.22)`, `0 8px 20px rgba(17,28,56,0.24)`, `0 12px 32px rgba(15,23,42,0.32)`, `0 -10px 26px rgba(15,23,42,0.18)` y rings de foco/estado `0 0 0 2px/3px`).
   - **Espaciados fuera de base 4px:** Paddings `1px 6px`, `2px 7px`, `3px 9px`, `6px 9px`, `7px 10px`, `10px 14px`, `11px` gaps/márgenes.
4. **`AUD-015` — `!important` e inline styles locales:**
   - **CSS local:** `7` `!important` (`20-dashboard.css`: `4`, `30-tables-modals.css`: `2`, `40-drawers-charts.css`: `1`).
   - **HTML ([index.html](../../index.html)):** `19` atributos `style="display: none;"` en `L304, 872, 887, 930, 938, 947, 1000, 1274, 1296, 1344, 1346, 1348, 1358, 1402, 1407, 1418, 1440, 1472, 1479`.
   - **JS local:** `85` ocurrencias de `.style.`/`style=` (`46-contratista-view.js`: `16`, `contractorSupervisionService.js`: `23`, `contractorChartsManager.js`: `10`, `contractorExcelBulkManager.js`: `9`, `contractorMapBulkManager.js`: `27`), incluyendo visibilidad por `.style.display` y colores por `.style.color` en feedback.
5. **Estados límite:**
   - `0` registros activos y búsqueda sin resultados renderizan correctamente el estado vacío (`<td colspan="14" class="td-empty-cell">`) en `#contratistaTableBody`; en cambio, `#contratistaClosedOutsideTableBody` arranca vacío en HTML inicial.
   - Textos largos en `.contratista-descargo-cell` hacen wrap seguro (`white-space: normal; word-break: break-word;`), y `.contr-workload-name` trunca con elipsis (`text-overflow: ellipsis`).

---

## 4. Plan Priorizado de Cambios Locales (Para Aprobación y Ejecución en Fase 3B)

### Crítico
1. **Corregir `nested-interactive`, `aria-required-children` y `label-content-name-mismatch` en `contractorChartsManager.js` (`AUD-032` / `AUD-006`):**
   - Retirar `role="img"` de los `<svg>` interactivos (`.contr-donut-svg`, `.contr-hourly-svg`, `.contr-closure-hourly-svg`) o mover la interactividad a botones HTML hermanos / grupo accesible sin anidar controles dentro de `role="img"`.
   - Retirar `role="list"` de `.contr-donut-legend` (`L1251`) y reemplazar `aria-label="Filtrar ..."` en `.contr-legend-row` (`L1225`) por un texto accesible que preserve el nombre visible completo (o eliminar el `aria-label` redundante y usar `aria-pressed` + `title` / descripción `aria-describedby`), eliminando las `6` violaciones `label-content-name-mismatch`.
2. **Corregir las 8 fallas de contraste WCAG AA en Contratista (`AUD-033`):**
   - Reemplazar `#0284c7` en `contractorSupervisionService.js:2305,2351` por clase semántica `.sup-save-feedback--info` (`var(--pluz-blue)`, `6.66:1`).
   - Reemplazar `#059669` en `.btn-contractor-jc-areas.active` (`30-tables-modals.css:4961`) por `#047857` (`5.48:1`) o `var(--pluz-green-text)`.
   - Reemplazar `#15803d` / `#b45309` en `.contr-wl-pendiente`, `.contr-wl-derivado`, `.excel-bulk-badge-operalog` y `.excel-bulk-badge-conflict` por `var(--pluz-green-text)`/`var(--plazo-ok-subtle)` (`5.89:1`) y `var(--plazo-warning-text)`/`var(--plazo-warning-subtle)` (`6.37:1`).
   - Ajustar colores de gráficos SVG/barras en `contractorChartsManager.js` (`#94a3b8` → `var(--ink-muted)` `6.13:1`; `#22c55e` → `#15803d` `5.02:1`; `#f97316` → `var(--contractor-cobra)` `3.56:1`) para cumplir WCAG 1.4.11 (`≥ 3:1`).
3. **Eliminar el overflow horizontal crítico en móvil `390×844` (`AUD-034`):**
   - Añadir `overflow-x: auto; max-width: 100%;` a `.contr-closed-outside-body` (o definir `.td-table-scroll`) en `20-dashboard.css` / `30-tables-modals.css` para eliminar los `309px` de desbordamiento al expandir Cerrados Fuera de Campo.
   - Añadir `flex-wrap: wrap; justify-content: flex-end;` en `.contractor-sup-footer-actions` (`30-tables-modals.css:4915`) y reglas `@media (max-width: 640px)` para que el footer de `#contractorSupModalOverlay` no recorte botones en `390px`.

### Alto
4. **Garantizar targets táctiles `≥ 44×44 px` en móvil (`390×844`) y `≥ 34 px` en desktop (`1440×900`) (`AUD-035`):**
   - Añadir bloque dedicado de Contratista en `30-responsive.css` (`≤ 640px`): `min-height: 44px` en filtros (`#inputContratistaSearch`, `#selectContratistaEstado`, `#selectContratistaTecnico`, `#selectContratistaEmpresa`), botones de acción/toggle (`#btnToggleContratistaCharts`, `#btnToggleContratistaWorkload`, `.contr-channel-pill`, `.contr-chart-ch-btn`, `.contr-chart-toggle-more`), botones e inputs de los 4 modales (`#contractorSupInput*`, `#contractorBulkInput*`, `#btnRefreshContractor*`, `#btnContractorBulkSortProximity`, `.sup-chip-btn`, `.contractor-bulk-chip__move/remove` ampliados), `#contractorMapBulkBar` (`#btnCloseContractorBulkMode` `44×44 px`), y controles de fila en `#contratistaTable` (`.contr-delete-btn` `min-width: 44px`, `.sup-jc-copy-btn-xs`, `.contr-ticket-map-btn`, `.contr-route-input` y `.contr-route-arrow` o diseño card-table en `≤ 640px`).
   - Elevar a `≥ 34 px` en desktop (`1440×900`): `#btnCloseContractorSupModal`, `#btnCloseContractorExcelBulk`, `#btnCloseContractorBulkModal` (`34×34 px`), botones de `#contractorMapBulkBar`, `.contr-action-btn`, filtros de `#contratistaOverlay` e inputs/chips de los modales (`34px`).
5. **Cerrar `AUD-013` y accesibilidad de formularios/headers (`AUD-036`):**
   - Añadir `tabindex="0"`, `role="region"` y `aria-label` a `.contratista-table-scroll` (`index.html:971`) y `#contratistaClosedOutsideBody` (`index.html:1008`), más fila vacía inicial en `#contratistaClosedOutsideTableBody` (`index.html:1021`).
   - Convertir `<th data-contr-sort>` en `#contratistaTable` (`index.html:975-987` y `46-contratista-view.js:214-228`) para usar `<button type="button">` interno accesible por teclado manteniendo `aria-sort` sin inline `style`.
   - Vincular `<label for="contractorSupInputEstado">` y `<label for="contractorBulkInputEstado">` en `index.html`, sincronizar `aria-pressed` en `#contractorSupEstadoChips` y `#contractorBulkEstadoChips`, añadir botón de cierre `✕` (`aria-label`) en `#contractorBulkConflictOverlay` y corregir el salto de `.sup-header-title` envolviendo el texto + `<span>` dentro de un único contenedor inline en `#contractorSupModalTitle` y `#contractorBulkModalTitle`.
   - Inicializar los 4 modales cerrados y `#contractorMapBulkBar` con `[hidden]` / `aria-hidden="true"` y sincronizar `hidden` al abrir/cerrar con `ModalA11y`.

### Medio
6. **Eliminar hexes hardcoded (`AUD-010`) y normalizar tipografía `< 11px` (`AUD-011`):**
   - Migrar los `149` hexes CSS (`20-dashboard.css`, `30-tables-modals.css`, `40-drawers-charts.css`) y `24` hexes en JS local a tokens de `00-tokens.css`.
   - Subir las `19` reglas CSS `< 11px` (`8px`–`10.5px`) a `var(--text-label)` (`11px`) y alinear `.contr-donut-pct` (`22px` → `24px` `--text-display`) y tamaños intermedios (`11.5px`, `12.5px`, `13.5px`, `15.5px`).
7. **Limpiar inline styles, `!important` (`AUD-015`) y radios/sombras (`AUD-014`):**
   - Reemplazar los `19` `style="display: none;"` en `index.html` y las `85` mutaciones `.style.`/`style=` en los 5 JS por `[hidden]` y clases semánticas (`.sup-save-feedback--*`, clases de estado), reduciendo los `7` `!important` locales.
   - Normalizar los `28` radios no oficiales (`3px`, `5px`, `7px`, `8px`, `999px`, `50%`) y `10` sombras ad-hoc a `--radius-*` y `--shadow-*` de `00-tokens.css`.

### Bajo
8. **Ergonomía de tabla ancha en desktop/móvil y orden secundario:**
   - Añadir indicador visual de scroll horizontal (`.dashboard-table-hint`) y evaluar vista card-table en `≤ 640px` para `#contratistaTable` (homóloga a `#tdOmsTable` y `#callsTable`), además de ajustar espaciados menores fuera de múltiplos de `4px` en tarjetas de carga y modales.

---

## 5. Verificación Post-Remediación (Fase 3B — 2026-12-10)

Se ejecutaron los ítems **1–7 completos** y el **8 acotado** (`.dashboard-table-hint` y espaciados base `4px`, manteniendo el patrón de tabla scrollable sin card-table en móvil, y dejando fuera `AUD-030`, `AUD-031` globales y `AUD-016` motion). Se recompilaron los bundles con `node scripts/build-bundle.js` (`assets/js/00-modules.bundle.js`, `assets/css/90-modern.css` y hashes en `index.html`).

### 5.1 Resultados Axe Core `4.10.2` (Antes vs. Después)
| Escenario evaluado | Antes (`1440×900` / `390×844`) | Después (`1440×900` / `390×844`) |
| :--- | :---: | :---: |
| `#contratistaOverlay` (default + filtros + ordenamiento) | `0` / `0` *(oculto por botones en `<tbody>`)* | **`0` / `0`** *(`.td-sort-btn` clic y `Enter` verificados: `ascending` → `descending`)* |
| `#contratistaOverlay` (gráficos + carga + Cerrados Fuera expandidos) | `10` (`aria-required-children`, `label-content-name-mismatch` ×6, `nested-interactive` ×3) / `4` | **`0` / `0`** *(`role="group"` en SVG, `aria-pressed` sin `aria-label` divergente)* |
| `#contratistaOverlay` (estado vacío) | `0` / `1` (`scrollable-region-focusable`) | **`0` / `0`** *(`.contratista-table-scroll` y `#contratistaClosedOutsideBody` con `tabindex="0"` + `role="region"`)* |
| `#contractorMapBulkBar` | `0` / `0` | **`0` / `0`** |
| `#contractorSupModalOverlay` abierto | `0` / `0` *(posterior: `aria-input-field-name` / `aria-required-children` en dropdown loading)* | **`0` / `0`** *(`aria-label` + `role="status"` en estado vacío/cargando)* |
| `#contractorExcelBulkModalOverlay` abierto | `0` / `0` | **`0` / `0`** |
| `#contractorMapBulkModalOverlay` abierto | `0` / `0` | **`0` / `0`** |
| `#contractorBulkConflictOverlay` abierto | `0` / `0` | **`0` / `0`** *(con `#btnCloseContractorBulkConflict` `✕`)* |

### 5.2 Overflow, Targets, Tipografía, Modales y Pruebas Unitarias
- **Overflow horizontal (`docOverflowX` / `rootOverflowX`):**
  - `#contratistaOverlay` expandido en `390×844`: `309 px` → **`0 px`**.
  - `#contractorSupModalOverlay` en `390×844`: `32 px` → **`0 px`** (`flex-wrap: wrap` en `.contractor-sup-footer-actions`).
  - Resto de vistas y modales en `1440×900` y `390×844`: **`0 px`**.
- **Targets táctiles (`< 34 px` desktop / `< 44×44 px` móvil):**
  - `#contratistaOverlay` default: `626` / `392` → **`0` / `0`**.
  - `#contratistaOverlay` expandido: `717` / `473` → **`0` / `0`**.
  - `#contractorMapBulkBar`: `4` / `1` → **`0` / `0`**.
  - `#contractorSupModalOverlay`: `13` / `4` → **`0` / `0`**.
  - `#contractorExcelBulkModalOverlay`: `7` / `1` → **`0` / `0`**.
  - `#contractorMapBulkModalOverlay`: `17` / `9` → **`0` / `0`**.
  - `#contractorBulkConflictOverlay`: `0` / `0` → **`0` / `0`**.
- **Tipografía y Tokens:**
  - Textos `< 11 px` en DOM vivo: `221–834` → **`0`** en todos los escenarios (`1440×900` y `390×844`).
  - KPIs (`#contrKpiTotal`, `#contrKpiEnCurso`, `#contrKpiEjecutados`, `#contrKpiConDescargo`, `.contr-donut-pct`): **`24px`** + **`font-variant-numeric: tabular-nums`** en desktop y móvil.
  - Hexes hardcoded locales en CSS Contratista: `20-dashboard.css` (`79` → `3`: `#fef9c3` y `#d97706` preservados por contrato de test FSM), `30-tables-modals.css` (`67` → `13`: `#ffffff` / `#fde68a`), `40-drawers-charts.css` (`3` → `1`: `#ffffff`). `!important` locales reducidos de `7` a `1` (`.map-box-select-active { cursor: crosshair !important; }`).
- **Ciclo de Modales (`ModalA11y`):** Los 4 modales inician con `hidden`, `aria-hidden="true"` e `inert`; al abrir retiran los 3 atributos, aplican `inert` a `23` hermanos del fondo y mantienen focus trap (`Tab` y `Shift+Tab` dentro del diálogo); al cerrar restauran los atributos y devuelven el foco al elemento disparador.
- **Tests unitarios (`node --test`):** `189 / 190` aprobados en `contractor-*.test.js`, `alfaco-*.test.js`, `shell-a11y-baseline.test.js` y `css-architecture.test.js` (el único fallo corresponde a `tests/alfaco-metrics-assigned-outside.test.js`, preexistente y perteneciente al módulo `Métricas & Control` / `chartsManager.js` fuera de este apartado).

