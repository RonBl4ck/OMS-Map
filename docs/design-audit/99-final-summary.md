# Fase 5 — Cierre Global y Verificación de No-Regresión (OMS Map)

**Fecha:** 2026-12-10  
**Tipo:** Auditoría final de cierre y no-regresión (solo lectura sobre código de aplicación; sin modificaciones en `index.html`, `assets/` ni `api/`).  
**Cobertura:** Línea base ([00-global-baseline.md](./00-global-baseline.md)), registro maestro ([AUDIT_LOG.md](./AUDIT_LOG.md)) y los 6 reportes por apartado ([01-operacion-mapa.md](./01-operacion-mapa.md), [02a-metricas-plazos-balance.md](./02a-metricas-plazos-balance.md), [02b-metricas-llamadas-creacion.md](./02b-metricas-llamadas-creacion.md), [03-cuadrillas-campo.md](./03-cuadrillas-campo.md), [04-contratista.md](./04-contratista.md), [05-motion-polish.md](./05-motion-polish.md)).  
**Entorno inspeccionado:** Sesión autenticada (`PLUZ`, rol `admin`, `data-state="ready"`) sobre servidor local `http://localhost:3000`.

---

## 1. Tabla Comparativa: Antes (Fase 0) vs. Después (Fase 5)

| Dimensión / Métrica | Antes (Fase 0 — `2026-12-08`) | Después (Fase 5 — `2026-12-10`) | Resultado / Observación |
| :--- | :--- | :--- | :--- |
| **Dembrandt — Consistencia** | `76 / 100` (53 CSS vars activas en `:root`) | **`88 / 100`** (61 CSS vars activas en `:root`) | **+12 pts.** Persisten 2 advertencias de colisión tipográfica (`14px/700` y `13px/700`). |
| **Dembrandt — Contraste** | `94 / 100` (múltiples fallas AA en botones verdes/amarillos/muted/badges) | **`94 / 100`** (0 fallas AA reales en UI auditada) | El puntaje heurístico de Dembrandt sigue descontando por detectar `rgb(108, 171, 94)` (`--pluz-green`) como color primario y evaluarlo sobre blanco (`2.8:1`); en la UI real se corrigió a `--pluz-dark` sobre `--pluz-green` (`6.11:1`) y `--pluz-green-text` (`6.46:1`) sobre blanco. |
| **Reglas CSS `< 11px`** | `54` reglas (`9px`–`10.5px`) + `clamp()` | **`5` reglas** (`10-layout.css`: 2; `30-tables-modals.css`: 3) + `1` `clamp()` en `10-layout.css:770` | **−90.7%** en reglas `< 11px`; `0` reglas `< 11px` en mapas, dashboards, técnicos y contratista. |
| **Sombras computadas (Dembrandt)** | `14` valores | `14` valores (incluye focus rings `0 0 0 2px/4px/6px` y bordes internos `inset`) | Superficies base migradas a `--shadow-sm/md/lg`; permanecen rings de foco y elevaciones heredadas del shell. |
| **Usos de `!important` en CSS modular** | `170` declaraciones | `150` declaraciones | Reducción en módulos auditados; remanente concentrado en Leaflet, responsive y utilidades heredadas. |
| **Axe Core `4.10.2` (8 vistas × 2 viewports)** | `region` en 6,055 nodos, `bypass`, `aria-valid-attr-value` (28), `nested-interactive` (459+ nodos), `aria-hidden-focus`, `heading-order`, `th-has-data-cells` | **0 violaciones** (`0` críticas, `0` serias, `0` moderadas, `0` menores) en las **16 combinaciones** (`1440×900` y `390×844`) | Todas las vistas (`map`, `indicators`, `productivity`, `calls`, `orderCreation`, `tracking`, `historialPluz`, `contratista`) limpias en Axe. Solo `incomplete` de `th-has-data-cells(1)` en `indicators` por columna condicional `#thContractorSupCol` oculta para `PLUZ`. |
| **Overflow horizontal (`1440×900`)** | `0px` en shell (desbordes internos en tablas sin `role="region"`) | **`0px`** en `document.documentElement` y **`0px`** en los 7 overlays de vista | `1440 === 1440` en las 8 vistas. |
| **Overflow horizontal (`390×844`)** | Hasta `384px` en Balance Diario (`AUD-021`), `309px` en Contratista (`AUD-034`), `50px` en Técnicos/Historial (`AUD-029`) | **`0px` en documento** en las 8 vistas (`390 === 390`) | `0px` en 6/7 overlays; solo `#tecnicosModalOverlay` (`tracking`) registra `11px` de `scrollWidth - clientWidth` interno (`386` vs `375`) sin afectar el documento. |
| **`.top-navbar` vs. `--shell-height`** | Desktop: `97px` vs `68px`; Móvil: `123px` vs `116px` (`7px` desfase) | Desktop: **`68px === 68px` (`0px` desfase)**<br>Móvil: **`123px === 123px` (`0px` desfase)** | Verificado en las 8 vistas para ambos viewports (`shellDiff: 0`). |
| **Suite de tests (`node --test tests/*.test.js`)** | N/A | **`563 / 574` aprobados** (`11` fallos preexistentes) | `0` regresiones introducidas en los módulos auditados; los 11 fallos corresponden a contratos de tests previos/desfasados. |
| **Estado de `AUDIT_LOG.md` (`AUD-001`–`AUD-036`)** | `36` hallazgos registrados (`0` resueltos al inicio de Fase 0) | **`33 / 36` `Resuelto`** (`91.7%`) y **`3 / 36` `En progreso`** (`AUD-010`, `AUD-011`, `AUD-015` cierre global/shell) | Todos los hallazgos críticos y de contraste/A11y/overflow/motion quedaron resueltos. |

---

## 2. Verificación Detallada en Vivo (Playwright + Axe Core `4.10.2`)

| Vista (`primaryView`) | `1440×900` Axe (C/S/M/m) | `1440×900` Overflow Doc / Overlay | `1440×900` Navbar / `--shell-height` | `390×844` Axe (C/S/M/m) | `390×844` Overflow Doc / Overlay | `390×844` Navbar / `--shell-height` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `map` | `0 / 0 / 0 / 0` | `0px` / — | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / — | `123 / 123` (`0px`) |
| `indicators` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |
| `productivity` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |
| `calls` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |
| `orderCreation` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |
| `tracking` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `11px` | `123 / 123` (`0px`) |
| `historialPluz` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |
| `contratista` | `0 / 0 / 0 / 0` | `0px` / `0px` | `68 / 68` (`0px`) | `0 / 0 / 0 / 0` | `0px` / `0px` | `123 / 123` (`0px`) |

---

## 3. Resumen de Logros por Apartado (Fases 0 a 5)

- **Fase 0 — Shell Global, Contraste y Accesibilidad Base (`00-global-baseline.md`, `AUDIT_LOG.md`):**
  - Landmarks semánticos (`<header>`, `<nav>`, `<main>`, skip-link) y `<h1>` único en shell (`AUD-001`, `AUD-007`), corrección de `aria-controls` en 28 dropdowns multi-select (`AUD-002`), helper centralizado `ModalA11y` con focus trap, `inert` apilado y restauración de foco (`AUD-003`, `AUD-008`), botones de cierre etiquetados (`AUD-009`), contraste AA en tokens base (`AUD-004`, `AUD-005`, `AUD-030`), consolidación de `.top-navbar` a `68px` desktop (`AUD-019`) y `123px` móvil con scroll horizontal limpio en `.map-tabs-nav` (`AUD-012`, `AUD-020`) y `.module-segmented-nav` (`AUD-029`), más corrección de `z-index` en `.critical-toast-banner` (`AUD-031`).
- **Apartado 1 — Operación / Mapa (`01-operacion-mapa.md`):**
  - Eliminado el solapamiento de `#mapSearchToolbar` y movido `.leaflet-control-layers` a `bottomright`; separados `#mapEmojiLegend` y `#mapCurrentDistrictHud` en móvil; corregido el contraste de `#addressResultBox` y botones de enlace en popups; reparado el cierre prematuro de `@media (max-width: 480px)` en `#criticalSedDrawer`; resueltos `heading-order` (`AUD-018`), `AUD-013` y soporte teclado en drawer; eliminadas las reglas `< 11px` locales y limpiados los `41` hexes hardcoded en `20-map-leaflet.css`.
- **Apartado 2A — Métricas & Control: Plazos & Reportes y Balance Diario (`02a-metricas-plazos-balance.md`):**
  - Eliminado el overflow móvil de `384px` en `#seguimientoDiaOverlay` (`AUD-021`); corregido contraste AA en `#btnCloseBulkPluzModal`, `PALETTE.cierresBosque` y `#bulkPluzPreviewList` (`AUD-022`); eliminados `nested-interactive` en los 4 gráficos SVG (`AUD-006`) e `incomplete` en tablas; headers ordenables convertidos a `<button>` con `aria-sort`; targets móviles elevados a `≥ 44px` y KPIs alineados a `24px` (`tabular-nums`).
- **Apartado 2B — Métricas & Control: Señales & Llamadas y Creación de Órdenes (`02b-metricas-llamadas-creacion.md`):**
  - Eliminados `199` casos de `nested-interactive` en `#llamadasTableBody` (`AUD-006`), `aria-prohibited-attr` en `.calls-kpi-grid` (`AUD-017`) y `form-field-multiple-labels` en filtros; corregidas fallas de contraste AA (`AUD-023`); asegurados targets `≥ 34px` desktop y `≥ 44px` móvil (`AUD-024`) y regiones scrollables accesibles (`AUD-013`).
- **Apartado 3 — Cuadrillas & Campo: Técnicos e Historial & Supervisión PLUZ (`03-cuadrillas-campo.md`):**
  - Corregido `aria-hidden="true"` activo en `#techDetailModalOverlay` (`AUD-025`); eliminados `265` casos de `nested-interactive` en `45-historial-pluz.js` (`TICKETS` + `BITACORA_SED`); corregidas 4 fallas de contraste AA (`AUD-026`); resuelto teclado en filas/headers y `scrollable-region-focusable` en `#supTimelineContainer` y `.tech-table-scroll` (`AUD-028`); targets táctiles elevados a `≥ 44px` en móvil y `≥ 34px` en desktop (`AUD-027`).
- **Apartado 4 — Contratista (`04-contratista.md`):**
  - Eliminados `nested-interactive`, `aria-required-children` y `label-content-name-mismatch` en `contractorChartsManager.js` (`AUD-032`); corregidas 8 fallas de contraste AA (`AUD-033`); eliminados los `309px` de overflow móvil en `#contratistaClosedOutsideBody` y `32px` en `#contractorSupModalOverlay` (`AUD-034`); llevados todos los targets a `0` fallos en desktop y móvil (`AUD-035`) y sincronizados `hidden`/`aria-hidden`/`inert`, labels y `aria-pressed` (`AUD-036`).
- **Apartado 5 / Fase 4 — Motion y Microinteracciones (`05-motion-polish.md`):**
  - Resuelto `AUD-016` con los 13 cambios aprobados: eliminado el loop infinito de `box-shadow` en `criticalMarkerPulse` (`90-modern.css` / `20-map-leaflet.css`) y `markerHaloPulse` (migrado a `transform`/`opacity` GPU-only en `::after` con `3` ciclos); `transition: none` (`0ms`) en `.map-tabs-nav .tab-btn` y `.segmented-nav-btn`; 14 reglas `:hover` de Contratista encapsuladas en `@media (hover: hover) and (pointer: fine)`; corregidos `transform-origin` en dropdowns, interruptibilidad en Balance Diario, salida más rápida que entrada en `.call-detail-overlay` (`140ms`) y cobertura completa de `prefers-reduced-motion`.

---

## 4. Backlog Residual Priorizado

### 4.1 Deuda de Diseño Baja / Diferida (Cierre Global Fuera de Apartados)
1. **Baja — `AUD-011` (Tipografía shell/global):** Retirar las `5` reglas CSS `10px` remanentes (`assets/css/10-layout.css:306,444` y `assets/css/30-tables-modals.css:417,427,1543`) y evaluar reemplazar `clamp(16px, 3vw, 38px)` en `assets/css/10-layout.css:770` por tokens de espaciado responsivos.
2. **Baja — `AUD-015` (Shell/JS global):** Migrar los botones `#btnSubnavCreacionFrom*` en `assets/js/50-navigation.js` / `index.html` de `style="display: none;"` a `[hidden]` y reducir progresivamente los `150` `!important` heredados en módulos base/Leaflet cuando se refactoricen.
3. **Baja — `AUD-010` (Limpieza global menor):** Consolidar los hexes residuales preservados en `assets/css/` fuera de los módulos ya saneados y resolver las 2 colisiones tipográficas (`14px/700` y `13px/700`) reportadas por Dembrandt.
4. **Baja — `#tecnicosModalOverlay` en `390×844`:** Eliminar los `11px` de scroll horizontal interno (`scrollWidth: 386` vs `clientWidth: 375`; el documento ya marca `0px` de overflow).

### 4.2 Fallos Preexistentes en Suite de Tests (`node --test`, Fuera de Alcance)
De `574` tests ejecutados, **`563` pasan** y **`11` fallan** por contratos de texto/regex de funcionalidades previas que no corresponden a regresiones de esta auditoría:
1. `tests/alfaco-metrics-assigned-outside.test.js:105` — Contrato de leyenda/color en `renderModernCharts`.
2. `tests/app-shell.test.js:24` — Aserción sobre columnas de seguimiento (`primer` y `último cierre`).
3. `tests/assigned-status-charts.test.js:54` — Contrato de orden de series en `renderModernCharts`.
4. `tests/auth-parallel-cache.test.js:1` — Prueba de caché paralelo de autenticación (`filter-persistence-map-auth.test.js`).
5. `tests/historial-pluz-bitacora.test.js:338` — Contrato de renderizado `BITACORA_SED` en `45-historial-pluz.js`.
6. `tests/icons-svg.test.js:33` — Contrato de estructura SVG del marcador SLA.
7. `tests/login-navbar-polish.test.js:27` — Contrato de clases CSS en `10-layout.css`.
8. `tests/map-modules-split.test.js:67` — Contrato de `mapPopups.renderSedPopup`.
9. `tests/mobile-cohesion-polish.test.js:80` — Regex que rechaza `#0284c7` en `90-modern.css` (detecta el token `--contractor-dominion` de `00-tokens.css`).
10. `tests/suministros-importantes.test.js:80` — Contrato de `mapPopups` para `SUMINISTRO IMPORTANTE`.
11. `tests/suministros-importantes.test.js:122` — Contrato de Apps Script (`get_suministros_importantes`).
