# Fase 0 — Línea Base Global de Diseño y Accesibilidad (OMS Map)

**Fecha:** 2026-12-08  
**Alcance:** Análisis global transversal previo a la auditoría por apartado (solo lectura; sin cambios de código).  
**Herramientas:** Dembrandt (extracción de tokens en vivo + contraste WCAG 2.1 sobre sesión autenticada y no autenticada), Axe Core `4.10.2` (Playwright sobre shell, vistas principales, dropdowns, drawers y modales) e inspección estática de `assets/css/`, `assets/js/` e `index.html`.  
**Fuente de verdad declarada:** [DESIGN.md](../../DESIGN.md), [.impeccable/design.json](../../.impeccable/design.json) y [00-tokens.css](../../assets/css/00-tokens.css).

---

## 1. Inventario Real de Tokens (Dembrandt vs. Especificación)

Dembrandt reportó un puntaje de **consistencia = 76/100** y **contraste = 94/100** en el shell inicial (53 CSS custom properties activas en `:root`), evidenciando brechas entre los tokens definidos en `00-tokens.css` y los valores computados realmente en el DOM.

### 1.1 Colores y Semántica
| Rol | Token oficial (`00-tokens.css`) | Valor canónico | Uso real / Drift observado |
| :--- | :--- | :--- | :--- |
| Primario marca | `--pluz-blue` / hover / active / subtle | `#3c5a9f` / `#2e4885` / `#223769` / `#edf2fa` | Dembrandt detecta `rgb(108, 171, 94)` como "primary" por volumen de uso en badges/KPIs; persisten `#2563eb` y `#1d4ed8` (Tailwind) en `20-map-leaflet.css`, `30-tables-modals.css` y `chartsManager.js`. |
| Shell oscuro | `--pluz-dark` / `--pluz-dark-elevated` / `--dark-panel` | `#111c38` / `#1a294d` / `rgba(17,28,56,0.96)` | Coexiste con `#0f172a` y `#1e293b` hardcoded en `20-dashboard.css`, `20-map-leaflet.css`, `30-tables-modals.css` y `40-drawers-charts.css`. |
| Acento marca | `--pluz-yellow` / subtle | `#fbc140` / `#fef7e0` | Tab activo y botón `#linkOperaLog`; en `:hover` de `#linkOperaLog` pasa a texto `#ffffff` sobre fondo/borde amarillo. |
| Positivo / Éxito | `--pluz-green` / `--plazo-ok` | `#6cab5e` / `#eef7ec` | Se usa con texto `#111c38` en navbar (`6.11:1`), pero con texto `#ffffff` en dashboards/modales (`2.75:1`); además existen `#16a34a` y `#22c55e` hardcoded. |
| Plazo alerta / vencido | `--plazo-warning` / `--plazo-overdue` | `#d97706` / `#e63946` | Coexisten con `#f59e0b` (8 apariciones) y `#dc2626` (4 apariciones en `30-tables-modals.css` y `90-modern.css`). |
| Criticidad Quántico | `--critico-quantico` | `#be185d` / `#fdf2f8` | Aislado correctamente en chips y badges Quántico. |
| Contratistas | `--contractor-{cobra,dominion,inmel,lari}` y `-text` | `#ea580c`, `#0284c7`, `#059669`, `#7c3aed` (texto AA: `#c2410c`, `#0369a1`, `#047857`, `#6d28d9`; dark: `#fdba74`, `#7dd3fc`, `#6ee7b7`, `#c4b5fd`) | Alineado con `00-tokens.css` (variantes `-text` añadidas para contraste AA sobre `#ffffff` y `-subtle`). |
| Superficies y tintas | `--surface-canvas`, `--surface-card`, `--surface-subtle`, `--border-default`, `--border-strong`, `--ink-{primary,secondary,muted}` | `#f8f9fa`, `#ffffff`, `#f1f5f9`, `#dfe5ef`, `#cbd5e1`, `#17213a`, `#475569`, `#546377` *(ajustado desde `#64748b` en remediación global)* | `00-foundation.css` ya no redefine `:root` y `index.html` enlaza `00-tokens.css` primero como fuente única; quedan `#e2e8f0`, `#f8fafc`, `#94a3b8` hardcoded por apartado para Fase 1. |

### 1.2 Tipografía
* **Familias activas:** `Outfit` (display/headers), `Inter` (body/UI), `ui-monospace` (códigos), pero Dembrandt detecta **`Helvetica Neue` / `Arial`** filtrándose en controles de Leaflet (`21px`, `13px`, `12px`).
* **Escala oficial (6 pasos):** `24px` (Display), `18px` (Headline), `15px` (Title), `13px` (Body), `11px` (Label), `12px` (Mono).
* **Escala real detectada (16+ tamaños):** `24px`, `22px`, `21px`, `20px`, `18px`, `16px`, `15px`, `14px`, `13.5px`, `13px`, `12.5px`, `12px`, `11.5px`, `11px`, `10.5px`, `10px` (y `9.5px` / `9px` en CSS/JS).
* **Colisiones de jerarquía (Dembrandt):** `text` y `heading-3` comparten `15px/700`; `ui`, `heading-3`, `body` y `text` comparten `14px/700`; `text` y `heading-4` comparten `14px/800`; `ui`, `body` y `heading-3` comparten `13px/700`.
* **Violación de escala fija:** `10-layout.css:672` usa `clamp(16px, 3vw, 38px)` y existen **54 reglas `< 11px`** en CSS (`30-tables-modals.css`: 26, `20-map-leaflet.css`: 12, `40-drawers-charts.css`: 8, `10-map.css`: 3, `20-dashboard.css`: 3, `10-layout.css`: 2), además de `9px` y `10px` inline en `modalsManager.js`.

### 1.3 Espaciado, Radios, Elevación y Motion
* **Espaciado:** La base declarada es `4px` (`--space-1` a `--space-8`), pero Dembrandt clasifica el sitio como `scaleType: "custom"` por abundancia de valores fuera de múltiplos de 4 (`1px`, `2px`, `3px`, `5px`×138, `6px`×182, `7px`×137, `9px`×68, `10px`×78, `14px`×36, `15px`×8, `17px`×24, `18px`×15).
* **Radii:** Oficiales = `4px`, `6px`, `10px`, `14px`, `9999px`. Drift detectado: `0px/2px`, `5px`, `8px`, `9px` (`.mobile-actions-trigger`), `999px` (vs `9999px`), `50%`.
* **Sombras:** Oficiales = 3 (`--shadow-sm`, `--shadow-md`, `--shadow-lg`). Dembrandt detectó **14 valores distintos**, incluyendo sombras ad-hoc (`rgba(0,0,0,0.03)`, `rgba(0,0,0,0.08)`, `rgba(0,0,0,0.25)`, `rgba(9,16,34,0.18)`, `rgba(18,31,61,0.18)`, `rgba(15,23,42,...)` y glow/sombra en barras/tabs).
* **Motion:** Se cumplen `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)` ×92), `--ease-drawer` (`cubic-bezier(0.32, 0.72, 0, 1)`), duraciones `120ms–220ms`, `prefers-reduced-motion` y `@media (hover: hover)` en `10-layout.css`; sin embargo, persisten **34 transiciones con `ease` genérico** y la animación infinita `criticalMarkerPulse` (`box-shadow` animado en bucle infinito en `90-modern.css:10831-10847`) que contradice la prohibición de animar `box-shadow` en bucles infinitos.

---

## 2. Hallazgos Transversales (Contraste, Tokens, Shell y Accesibilidad)

### 2.1 Fallas de Contraste WCAG 2.1 AA (Verificadas con `dembrandt:check_contrast`)
| Elemento / Patrón | Par computado (Línea base) | Par remediado (`2026-12-08`) | Ratio nuevo | Requerido AA | Resultado |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `#linkOperaLog:hover` / `:focus-visible` | `#ffffff` sobre `#fbc140` (`1.64:1`) | `--pluz-dark` (`#111c38`) sobre `--pluz-yellow` (`#fbc140`) | **10.27:1** | 4.5:1 | **PASA (AAA)** |
| Botones verdes (`#btnExportFilteredTable`, `#btnSubmitBulkPluz`, `#btnSaveContractorExcelBulk`, `.ops-btn-success`, `.segdia-btn-export`, `.co-btn-export`, `.tech-btn-export*`) | `#ffffff` sobre `#6cab5e` (`2.75:1`) | `--pluz-dark` (`#111c38`) sobre `--pluz-green` (`#6cab5e`) / `--pluz-green-hover` (`#5b984e`) | **6.11:1** / **4.85:1** | 4.5:1 | **PASA (AA)** |
| Badges `.nav-closed-badge` / `.subnav-closed-badge` / `.closed-new-badge` | `#ffffff` sobre `#6cab5e` (`2.75:1`) | `--pluz-dark` (`#111c38`) sobre `--pluz-green` (`#6cab5e`) | **6.11:1** | 4.5:1 | **PASA (AA)** |
| Token de texto verde accesible (`--pluz-green-text`) sobre blanco / `--pluz-green-subtle` | `#6cab5e` sobre `#ffffff` (`2.75:1`) | `--pluz-green-text` (`#2f6b25`, dark: `#86efac`) sobre `#ffffff` / `#eef7ec` | **6.46:1** / **5.89:1** | 4.5:1 | **PASA (AA)** |
| Badges / chips `--plazo-warning` y `--plazo-warning-text` | `#ffffff` sobre `#d97706` (`3.19:1`) | `--pluz-dark` (`#111c38`) sobre `--plazo-warning` (`#d97706`) / `--plazo-warning-text` (`#92400e`, dark: `#fcd34d`) sobre `#fef3c7` y `#ffffff` | **5.29:1** / **6.37:1** / **7.09:1** | 4.5:1 | **PASA (AA)** |
| `.status-badge.pendiente` / badges rojos críticos (`--plazo-overdue-bg`) | `#ffffff` sobre `#e63946` (`4.17:1`) | `#ffffff` sobre `--plazo-overdue-bg` (`#c81e2b`) y `--plazo-overdue-text` (`#991b1b`, dark: `#fca5a5`) sobre `#fdecee` | **5.71:1** / **7.28:1** | 4.5:1 | **PASA (AA)** |
| Texto secundario `--ink-muted` sobre `--surface-subtle` / `--surface-canvas` / `--surface-card` | `#64748b` sobre `#f1f5f9` (`4.34:1`) | `--ink-muted` (`#546377`, dark: `#94a3b8`) sobre `#f1f5f9` / `#f8f9fa` / `#ffffff` | **5.59:1** / **5.81:1** / **6.13:1** | 4.5:1 | **PASA (AA)** |

#### Tokens ajustados y añadidos en `assets/css/00-tokens.css` (`2026-12-08`)
* **Ajustado:** `--ink-muted: #546377` (en reemplazo de `#64748b` en tema claro; conserva `#94a3b8` en `[data-theme="dark"]`).
* **Añadidos (pares accesibles AA sin alterar los colores canónicos de marca):**
  * `--pluz-green-hover: #5b984e` (hover accesible con texto `--pluz-dark`, `4.85:1`).
  * `--pluz-green-text: #2f6b25` (`[data-theme="dark"]`: `#86efac`).
  * `--plazo-warning-text: #92400e` (`[data-theme="dark"]`: `#fcd34d`).
  * `--plazo-overdue-bg: #c81e2b` (fondo sólido accesible con texto `#ffffff`, `5.71:1`).
  * `--plazo-overdue-text: #991b1b` (`[data-theme="dark"]`: `#fca5a5`).
  * `--contractor-cobra-text: #c2410c` (`5.18:1` sobre `#ffffff`, `4.88:1` sobre `#fff7ed`; `[data-theme="dark"]`: `#fdba74`, `8.67:1` sobre `#1e293b`).
  * `--contractor-dominion-text: #0369a1` (`5.93:1` sobre `#ffffff`, `5.17:1` sobre `#e0f2fe`; `[data-theme="dark"]`: `#7dd3fc`, `8.77:1` sobre `#1e293b`).
  * `--contractor-inmel-text: #047857` (`5.48:1` sobre `#ffffff`, `4.84:1` sobre `#d1fae5`; `[data-theme="dark"]`: `#6ee7b7`, `9.60:1` sobre `#1e293b`).
  * `--contractor-lari-text: #6d28d9` (`7.10:1` sobre `#ffffff`, `5.98:1` sobre `#ede9fe`; `[data-theme="dark"]`: `#c4b5fd`, `7.92:1` sobre `#1e293b`).
* **Base AUD-010 aplicada:** Se eliminó el `:root` legado duplicado de `assets/css/00-foundation.css`, se enlazó `assets/css/00-tokens.css` antes que cualquier otro CSS en `index.html` y se añadió herencia explícita de `font-family: var(--font-sans)` para `.leaflet-container`, `.leaflet-control`, `.leaflet-bar a` y `.leaflet-popup-close-button` en `assets/css/20-map-leaflet.css` (resincronizado en `assets/css/90-modern.css`).

### 2.2 Accesibilidad Transversal (Axe Core + Inspección DOM/Teclado)
1. **Ausencia total de landmarks semánticos y jerarquía `<h1>` (`region` + `bypass`):**
   * El shell usa `<div>` para `.top-navbar`, `#map` y vistas `.td-oms-full-view` (sin `<header>`, `<nav>`, `<main>` ni skip-link). En Axe Core sobre el documento completo dispara `region` en 6,055 nodos y `bypass` (serious).
   * No existe ningún `<h1>` en el documento; la jerarquía salta de documento sin título principal a `<h2>` (`#authModalTitle`, `#criticalSedTitle`) y `<h3>`/`<h4>` (`.modal-header-title` es un `<div>`), generando también `heading-order` en `#criticalSedDrawer`.
2. **Controles interactivos anidados (`nested-interactive`, serious):**
   * **Métricas & Control (`chartsManager.js:599`):** `<svg role="img">` contiene `<rect class="chart-bar-interactive" tabindex="0" role="button">` (4 gráficos).
   * **Señales & Llamadas (`30-llamadas.js:210-212`):** 199 filas `<tr role="button" tabindex="0" onclick="...">` contienen `<button class="btn-ticket-pin">`.
   * **Historial PLUZ (`45-historial-pluz.js:636-662`):** 256 encabezados `<div class="hp-card-header" role="button" tabindex="0">` contienen botones internos (`.hp-sed-pill`, `.sup-jc-copy-btn`).
3. **Atributos ARIA rotos o en elementos ocultos (`aria-valid-attr-value` crítico + `aria-hidden-focus` serio):**
   * `domUtils.js:225` asigna `aria-controls="${containerId}Menu"` con `aria-haspopup="true"` sobre botones cuyos menús permanecen ocultos con `display: none` o fuera del flujo accesible (28 triggers en Mapa, Métricas, Balance, Llamadas y Cuadrillas).
   * `#criticalSedDrawer` (`35-critical-panel.js:75`) y `#pluz24hBody` (`index.html:476`) mantienen `aria-hidden="true"` sin `inert` ni `visibility: hidden`, dejando controles tabbables dentro de regiones ocultas (`aria-hidden-focus`).
   * `.calls-kpi-grid` (`index.html:1506`) usa `aria-label` sobre un `<div>` sin `role` (`aria-prohibited-attr`).
4. **Falta de gestión de foco y accesibilidad en modales/drawers y regiones scrollables:**
   * Ningún modal o drawer (`#supervisorModalOverlay`, `#bulkPluzModalOverlay`, `#sedLayersModalOverlay`, `#configPinModalOverlay`, `#techDetailModalOverlay`, `#contractorSupModalOverlay`, `#contractorExcelBulkModalOverlay`, `#callDetailOverlay`) implementa **focus trap (`Tab`/`Shift+Tab`)**, `inert` en el fondo, ni restauración del foco al botón disparador al cerrar. `#callDetailOverlay` además carece de `role="dialog"` / `aria-modal="true"` en el overlay (los tiene en la `<section>` interna).
   * Los botones de cierre `.btn-close-modal` y `#criticalExpandBtn` carecen de `aria-label` (solo usan texto `"✕"` o `title`), y la tabla `.tech-table-scroll` carece de `tabindex="0"` + `role="region"` (`scrollable-region-focusable`).
5. **Shell, Targets y Responsive:**
   * En desktop, `#btnOpenConfig`, `#btnLogout` y `#btnRefreshLiveOms` miden **28×28 px** y `.btn-nav-primary` mide **30 px** de alto (por debajo del mínimo de **34 px** en desktop de `DESIGN.md`).
   * En móvil (`390×844`), no hay overflow horizontal y los targets táctiles alcanzan `44×44 px`, pero `.top-navbar` mide **123 px** de alto mientras `--shell-height` en `@media (max-width: 640px)` fija **116 px**, provocando **7 px de solapamiento** con `.td-oms-full-view`.
6. **Estados Loading / Empty / Error:**
   * El banner `#appDataStatus` (`data-state="idle|loading|ready|error"`) con `role="status"` + `aria-live="polite"` + botón `#btnRetryDataLoad` y bloqueo `[data-requires-primary-data]:disabled` es sólido, igual que los placeholders KPI (`—`) y `.multiselect-btn--loading`.
   * Sin embargo, al estar `#appDataStatus` en `top: calc(var(--shell-height) + 92px)` en desktop, flota sobre el toolbar/mapa; y varias tablas vacías (`#tdOmsTable`, `.critical-table`, `.tech-detail-table`) renderizan `<tbody>` vacío en lugar de una fila vacía accesible (generando `th-has-data-cells` en Axe), mientras `.td-empty-cell` solo existe de inicio en `#contratistaTable` y `.hp-empty-state` en Historial PLUZ.
7. **Cascada CSS, Inline Styles y Deuda Técnica:**
   * **170 usos de `!important`** distribuidos en los módulos CSS (`40-drawers-charts.css`: 59, `30-tables-modals.css`: 36, `30-responsive.css`: 27, `20-map-leaflet.css`: 25, `10-map.css`: 18, `20-dashboard.css`: 5, `10-layout.css`: 4) + override block en `90-modern.css`.
   * **278 atributos `style="..."`** en el DOM vivo (visibilidad con `style="display: none;"` en `index.html` y estilos inline hardcoded en `modalsManager.js`, `mapPopups.js`, `10-map.js`, `chartsManager.js`, `35-critical-panel.js`).
   * **Cero apariciones de `"SLA"`** en texto visible (cumple la regla terminológica `plazo`); `Segoe UI` eliminado del CSS activo.

---

## 3. Reglas de Diseño Obligatorias para la Auditoría por Apartado

Cada apartado auditado en las Fases 1+ deberá respetar estrictamente estas reglas globales:
1. **Fuente única de tokens (`00-tokens.css`):** Cero hexes hardcoded de Tailwind (`#2563eb`, `#1d4ed8`, `#16a34a`, `#22c55e`, `#dc2626`, `#f59e0b`, `#0f172a`, `#1e293b`, `#e2e8f0`, `#f8fafc`, `#94a3b8`) y cero atributos `style="..."` para colores/espaciados/visibilidad (usar `[hidden]`, clases semánticas y tokens `--*`). Eliminar duplicidad de `:root` en `00-foundation.css`.
2. **Contraste WCAG AA garantizado (≥ 4.5:1 texto normal, ≥ 3:1 texto grande/UI):**
   - Prohibido `#ffffff` sobre `--pluz-green` (`#6cab5e`) o `--pluz-yellow` (`#fbc140`): usar `#111c38` (`--pluz-dark`) o un verde oscuro con ratio ≥ 4.5:1 para botones positivos y badges.
   - Corregir `#linkOperaLog:hover`, `.status-badge` (`#e63946`), warning badges (`#d97706`) y `--ink-muted` sobre `--surface-subtle`.
3. **Escala tipográfica Operate Mode fija (6 pasos) y Base 4 px:** Todo texto informativo/interactivo ≥ `11px` (cero `9px`/`9.5px`/`10px`/`10.5px`, cero `clamp()`), `tabular-nums` en todo KPI/contador/hora y unificación de espaciados/radios/sombras a los tokens oficiales (`4/6/10/14/9999px` y `--shadow-sm/md/lg`).
4. **Shell y Landmarks semánticos:** `<header>`, `<nav>`, `<main>` + skip-link; un único `<h1>` visible por vista activa y jerarquía secuencial (`h1` → `h2` → `h3`). Sincronizar `--shell-height` real con la altura de `.top-navbar` en móvil (`≤ 640px`).
5. **Overlays accesibles por defecto:** Todo modal/drawer debe tener `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, **focus trap**, restauración de foco al cerrar, `Esc` para cerrar, `aria-label` explícito en botones de icono (`✕`, expandir) e `inert` cuando esté oculto (`aria-hidden="true"`).
   - **Helper centralizado (`ModalA11y`):** Implementado en [modalA11y.js](../../assets/js/utils/modalA11y.js) y empaquetado en `assets/js/00-modules.bundle.js`. Expone `openModal(modalEl, options)` (asigna `role="dialog"` y `aria-modal="true"`, guarda el disparador activo, aplica `inert` de forma apilada sobre los hermanos del fondo marcándolos con `data-modal-inert="true"` sin pisar otros `inert` independientes, y enfoca `initialFocus`), `closeModal(modalEl, options)` (restaura el fondo, opcionalmente aplica `aria-hidden="true"` + `inert` y devuelve el foco al disparador), `setHiddenInert(el, isHidden)` (sincroniza `aria-hidden` e `inert` en regiones colapsables como `#pluz24hBody` y `#criticalSedDrawer`) y manejo global en captura de `Tab`/`Shift+Tab` (focus trap) y `Escape`.
6. **Cero controles interactivos anidados y regiones scrollables accesibles:** No envolver botones dentro de `<tr role="button">`, `<div role="button">` ni `<svg role="img">`. Toda tabla scrollable horizontal debe tener `tabindex="0"`, `role="region"`, `aria-label` y estado vacío explícito (`<td colspan="...">`) cuando no haya filas.
7. **Motion sobrio y targets mínimos:** `0ms` en cambios de tab/teclado; ≤ `220ms` con `--ease-out`/`--ease-drawer`; prohibido `transition: all`, `ease-in` y `box-shadow` infinito en loops; targets ≥ `34px` en desktop y ≥ `44×44 px` en móvil.

---

## 4. Mapa de Rutas y Archivos por Apartado

La aplicación es una SPA sin enrutador de URLs; la navegación se controla mediante `assets/js/50-navigation.js` (`selectPrimaryView` y `data-primary-view` en `<body>`) sobre overlays declarados en `index.html`.

| Apartado | Vista / Ruta lógica (`primaryView`) | HTML / Contenedores (`index.html`) | CSS | JS / Servicios / Componentes | APIs |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **0. Shell Global, Auth & Admin** | `#authModalOverlay`, `.top-navbar`, `#configPinModalOverlay`, `#configAdminModalOverlay` | `index.html` (L33-138, L1622-1713) | `00-foundation.css`, `00-tokens.css`, `10-layout.css`, `30-tables-modals.css`, `30-responsive.css`, `90-modern.css` | `00-core.js`, `state/store.js`, `utils/domUtils.js`, `utils/dateUtils.js`, `50-navigation.js`, `60-auth.js`, `70-admin.js`, `80-bootstrap.js`, `00-modules.bundle.js` | `api/login.js`, `api/config-data.js`, `api/get-users-admin.js`, `api/update-users.js`, `api/verify-config-pin.js`, `api/_lib/*` |
| **1. Operación / Mapa** | `map` (`#tabMapa`) | `#map`, `#mapSearchToolbar`, `#addressResultBox`, `#mapCurrentDistrictHud`, `#mapEmojiLegend`, `#sedLayersModalOverlay`, `#criticalSedDrawer` (inyectado) | `10-map.css`, `20-map-leaflet.css`, `40-drawers-charts.css` | `10-map.js`, `components/mapManager.js`, `components/markersManager.js`, `components/sedCloudsManager.js`, `components/jcAreasManager.js`, `templates/mapPopups.js`, `utils/geoUtils.js`, `utils/organicAreaUtils.js`, `sed-geometry.js`, `35-critical-panel.js`, `assets/icons/*.svg` | `api/sed-layers.js` |
| **2. Métricas & Control — Plazos & Reportes** | `indicators` (`#tabTdOms`, `#btnSubnavPlazos`) | `#tdOmsModalOverlay`, `#pluz24hPanel`, `#tdOmsTable`, `#bulkPluzModalOverlay` | `20-dashboard.css`, `30-tables-modals.css`, `40-drawers-charts.css` | `20-dashboard.js`, `components/dashboardManager.js`, `components/chartsManager.js`, `components/pluz24hMatrix.js`, `25-contractor-report.js` | `api/config-data.js` |
| **2b. Métricas & Control — Balance Diario** | `productivity` (`#tabSeguimientoDia`) | `#seguimientoDiaOverlay` | `20-dashboard.css`, `30-tables-modals.css`, `40-drawers-charts.css` | `22-seguimiento-dia.js`, `services/seguimientoDiaService.js`, `42-seguimiento-cerrados.js`, `services/cerradosService.js` | — |
| **2c. Métricas & Control — Señales & Llamadas** | `calls` (`#tabLlamadas`) | `#llamadasModalOverlay`, `#callDetailOverlay` | `20-dashboard.css`, `30-tables-modals.css` | `30-llamadas.js` | — |
| **2d. Métricas & Control — Creación de Órdenes** | `orderCreation` (`#tabCreacionOrdenes`) | `#creacionOrdenesOverlay` | `20-dashboard.css`, `30-tables-modals.css` | `23-creacion-ordenes.js` | — |
| **3. Cuadrillas & Campo — Técnicos** | `tracking` (`#tabTecnicos`, `#btnSubnavTecnicos`) | `#tecnicosModalOverlay`, `#techDetailModalOverlay` | `40-technicians.css`, `30-tables-modals.css` | `40-tecnicos.js`, `services/operalogService.js` | `api/operalog-turns.js` |
| **3b. Cuadrillas & Campo — Historial & Supervisión PLUZ** | `historialPluz` (`#tabHistorialPluz`) | `#historialPluzOverlay`, `#supervisorModalOverlay`, `#bulkPluzModalOverlay` | `30-tables-modals.css`, `40-drawers-charts.css` | `45-historial-pluz.js`, `components/modalsManager.js`, `services/supervisorService.js`, `services/sedBitacoraService.js` | `api/update-supervisor-status.js`, `api/sed-bitacora.js` |
| **4. Contratista** | `contratista` (`#tabContratista`) | `#contratistaOverlay`, `#contractorSupModalOverlay`, `#contractorMapBulkBar`, `#contractorMapBulkModalOverlay`, `#contractorBulkConflictOverlay`, `#contractorExcelBulkModalOverlay` | `20-dashboard.css`, `30-tables-modals.css`, `40-drawers-charts.css` | `46-contratista-view.js`, `services/contractorSupervisionService.js`, `components/contractorChartsManager.js`, `components/contractorExcelBulkManager.js`, `components/contractorMapBulkManager.js`, `services/operalogService.js` | `api/update-contractor-status.js`, `api/operalog-turns.js` |
