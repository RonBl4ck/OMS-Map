# Fase 3A — Auditoría de Diseño: 3. Cuadrillas & Campo — Técnicos (`tracking`) e Historial & Supervisión PLUZ (`historialPluz`)

**Fecha:** 2026-12-09  
**Alcance auditado (solo lectura; sin cambios de código):**
- **HTML:** `#tecnicosModalOverlay`, `#techDetailModalOverlay`, `#historialPluzOverlay` y `#supervisorModalOverlay` en [index.html](../../index.html) (`L608–738`, `L741–858`, `L1094–1271`).
- **CSS:** [40-technicians.css](../../assets/css/40-technicians.css) (`L1–1303`), secciones de Supervisión / Historial PLUZ / Drawer en [30-tables-modals.css](../../assets/css/30-tables-modals.css) (`L1075–3139`), [40-drawers-charts.css](../../assets/css/40-drawers-charts.css) (`L2343–2404`) y [30-responsive.css](../../assets/css/30-responsive.css) (`L275–360`).
- **JS:** [40-tecnicos.js](../../assets/js/40-tecnicos.js), [operalogService.js](../../assets/js/services/operalogService.js), [45-historial-pluz.js](../../assets/js/45-historial-pluz.js), [modalsManager.js](../../assets/js/components/modalsManager.js), [supervisorService.js](../../assets/js/services/supervisorService.js) y [sedBitacoraService.js](../../assets/js/services/sedBitacoraService.js).

**Contexto evaluado:** Sesión autenticada (`PLUZ`) en **Desktop (`1440×900`)** y **Móvil en campo (`390×844`)** con datos vivos:
- `tracking` (`#tecnicosModalOverlay`): `4` filas visibles, `2` técnicos activos, `6` trabajos cerrados, `0h 28m` promedio desde último trabajo, `0` alertas `>4h`.
- `historialPluz` (`#historialPluzOverlay`): `262` tarjetas de tickets críticos/quánticos (`219` SEDs, `49` quánticos, `215` críticos) en modo `TICKETS`, y `3` registros en modo `BITACORA_SED`.

---

## 1. UI/UX Pro Max (Jerarquía, Densidad, Ergonomía y Móvil `390×844`)

### 1.1 Técnicos (`primaryView: tracking` — `#tecnicosModalOverlay` + `#techDetailModalOverlay`)
1. **Jerarquía de KPIs y tabla principal (`.kpi-cards-grid` + `.tech-table`):**
   - Los 4 KPIs (`24px`, `tabular-nums`) son escaneables y en desktop (`1440×900`) la tabla principal muestra 11 columnas sin desbordamiento horizontal (`clientW: 1276 === scrollW: 1276`, `0px` overflow).
   - **Fricciones detectadas:**
     - **Desviación de escala en resumen visual:** `.tech-total-banner-num` usa `30px` (`40-technicians.css:226`) y `.tech-outcome-val` usa `22px` (`40-technicians.css:280`) en lugar de `--text-display` (`24px`).
     - **Filas clicables sin acceso por teclado:** En [40-tecnicos.js:697](../../assets/js/40-tecnicos.js#L697), `<tr class="tech-row-clickable" onclick="openTechDetailByIndex(${idx})">` solo responde a puntero/clic; no existe un `<button>` ni `tabindex="0"` para abrir el detalle del técnico desde teclado.
     - **Targets por debajo de `34px` en desktop:** `#btnSubnavTecnicos` (`195×30 px`) y `#tabHistorialPluz` (`197×30 px`).
2. **Ergonomía de `#techDetailModalOverlay`:**
   - Excelente síntesis de jornada (5 mini-KPIs con `tabular-nums`, track horizontal `.tech-timeline-track` con brechas entre cierres y tabla de tickets con filtro).
   - **Fricciones detectadas:**
     - `.tech-detail-table-scroll` desborda horizontalmente **`195px`** en `1440×900` (`clientW: 976`, `scrollW: 1171`) sin región enfocable por teclado.
     - **Targets pequeños en desktop:** `#btnCloseTechDetail` mide **`16×27 px`** y `.btn-ticket-pin` mide **`24×24 px`** (también `24×24 px` en móvil `390×844`).
     - **En móvil (`390×844`):** `#inputFilterTechDetail` mide `38px` de alto (bajo `44px`).
3. **Uso en campo (`390×844`) en `#tecnicosModalOverlay`:**
   - **Overflow horizontal del overlay (`50px`):** `#tecnicosModalOverlay` tiene `scrollWidth - clientWidth = 50px` porque `.module-segmented-nav` (`397px` de ancho para los 2 tabs) desborda el contenedor de `390px` *(hallazgo global compartido con `#historialPluzOverlay`, registrado como `AUD-029` en `AUDIT_LOG.md`)*.
   - **Targets táctiles `< 44px` en móvil:** Los 6 filtros `.multiselect-btn` (`#techDate`, `#techCompany`, `#techName`, `#techSkill`, `#techZone`, `#techState`) miden **`38–40 px`** de alto porque [30-responsive.css:323-328](../../assets/css/30-responsive.css#L323-L328) omitió `#tecnicosModalOverlay` de la regla `min-height: 44px`. `#inputFilterTecnicos` también mide **`38px`** de alto.

### 1.2 Historial & Supervisión PLUZ (`primaryView: historialPluz` — `#historialPluzOverlay` + `#supervisorModalOverlay`)
1. **Densidad y escaneabilidad en `#historialPluzOverlay` (`262` tarjetas):**
   - El switch segmentado (`Tickets Críticos / Quánticos` vs `Bitácora Permanente SED`), los 4 KPIs y el acordeón por tarjeta permiten explorar el historial sin saturar la pantalla inicial.
   - **Fricciones detectadas:**
     - **KPIs fuera de escala:** `.hp-kpi-num` mide `22px` computado (debe ser `24px` `--text-display`).
     - **Targets pequeños en desktop (`1440×900`):** `800` elementos `< 34px` de alto, destacando `#btnSubnavTecnicosFromHist` (`30px`), `#btnSubnavOpenBulkPluz` (`32px`), `.hp-filter-chip` (`26px`), `.hp-bit-filter-chip` (`28px`), `#btnClearSearchInput` (`19×21 px`) y `#btnRemoveSedFilter` (`14×12 px`).
     - **Móvil (`390×844`) — Overflow y Targets críticos:**
       - `overlayOverflowX: 50px` por `.module-segmented-nav` (`397px` de ancho).
       - **`789` targets táctiles `< 44px`:** `#inputFilterHistorialPluz` (`36px`), `.hp-sed-pill` (`21px`), `.hp-btn-primary` (`27px`), `.hp-btn-ghost` (`29px`), `.hp-filter-chip` (`26px`), `#btnClearSearchInput` (`19×21 px`), `#btnRemoveSedFilter` (`14×12 px`). En campo (tablet/móvil) estas acciones son difíciles de pulsar con precisión.
2. **Ergonomía del drawer `#supervisorModalOverlay` (2 columnas):**
   - El drawer lateral (`width: min(1080px, 96vw)` en desktop, `100vw` en móvil `≤ 640px`, `0px` overflow horizontal) separa bien el formulario + timeline (izquierda) de la Bitácora Permanente SED (derecha).
   - **Fricciones detectadas:**
     - **Targets pequeños en desktop (`1440×900`):** `23` controles `< 34px`, incluyendo `#btnCloseSupervisorModal` (**`16×27 px`**), `#btnOpenCurrentInHistorialPluz` (`23px`), `#btnRefreshOperaLogJc` (`20px`), `.sup-chip-btn` (`27px`), `#supInputJefeCuadrilla` (`29px`), `#supInputFinEstimado` (`31px`) y `#supInputEstadoOperativo` (`29px`).
     - **Targets pequeños en móvil (`390×844`):** `6` inputs de formulario miden **`29–31 px`** de alto (`#supInputJefeCuadrilla`, `#supInputFinEstimado`, `#supInputEstadoOperativo`, `#supInputEstadoCritico`, `#supInputDetalleCritico`, `#supBitacoraLlave`).

---

## 2. Auditoría de Accesibilidad (Axe Core `4.10.2` + Revisión Manual Teclado/ARIA)

### 2.1 Resultados de Axe Core `4.10.2` sobre DOM vivo
| Escenario evaluado | Viewport | Regla Axe | Impacto | Conteo / Selector | Detalle |
| :--- | :---: | :--- | :--- | :---: | :--- |
| `#tecnicosModalOverlay` (vista + filtro abierto) | `1440×900` | `0` violaciones | — | — | Sin tabla con scroll activo en `1440×900` (`4` filas). |
| `#tecnicosModalOverlay` | `390×844` | **`scrollable-region-focusable`** *(Local `AUD-013`)* | Serious | **1** (`.tech-table-scroll`) | Región scrollable sin `tabindex="0"` ni `role="region"`. |
| `#techDetailModalOverlay` abierto | `1440×900` y `390×844` | `0` *(Falso negativo)* | — | — | **Hallazgo crítico:** el overlay mantuvo `aria-hidden="true"` mientras estaba visible, ocultando todo su contenido al lector de pantalla y a Axe. |
| `#historialPluzOverlay` (modo `TICKETS`) | `1440×900` y `390×844` | **`nested-interactive`** *(Local `AUD-006`)* | Serious | **262** (`#hpHeader_*`) | `<div class="hp-card-header" role="button" tabindex="0">` contiene `<button class="hp-sed-pill">` y `<button class="sup-jc-copy-btn">` ([45-historial-pluz.js:636-662](../../assets/js/45-historial-pluz.js#L636-L662)). |
| `#historialPluzOverlay` (modo `BITACORA_SED`) | `1440×900` | **`nested-interactive`** *(Local `AUD-006`)* | Serious | **3** (`#hpBitHeader_*`) | Mismo patrón de encabezado `role="button"` con controles interactivos anidados en tarjetas de Bitácora SED. |
| `#supervisorModalOverlay` abierto | `1440×900` y `390×844` | **`scrollable-region-focusable`** *(Local `AUD-013`)* | Serious | **1** (`#supTimelineContainer`) | Contenedor scrollable del historial sin `tabindex="0"` ni elementos focuseables cuando solo hay texto. |

### 2.2 Hallazgos manuales de accesibilidad y Contraste AA
1. **Última porción abierta de `AUD-006` (`nested-interactive` en `45-historial-pluz.js`):**
   - Afecta tanto al modo `TICKETS` (`262` tarjetas en vivo, [L636-662](../../assets/js/45-historial-pluz.js#L636-L662)) como al modo `BITACORA_SED` (`3` tarjetas en vivo, `#hpBitHeader_*`).
   - **Solución:** Retirar `role="button"`, `tabindex="0"`, `onclick` y `onkeydown` del `<div class="hp-card-header">` y convertir el identificador del ticket (`#${cleanTicket}`) / SED en un `<button type="button" class="hp-card-toggle-btn" aria-expanded="${isExpanded}">` dedicado (manteniendo `.hp-sed-pill` y `.sup-jc-copy-btn` como hermanos, nunca descendientes).
2. **Porción local de `AUD-013` (Tablas scrollables, timelines y `<tbody>` vacíos):**
   - `.tech-table-scroll` ([index.html:643](../../index.html#L643)), `.tech-detail-table-scroll` ([index.html:715](../../index.html#L715)) y `#supTimelineContainer` ([index.html:1201](../../index.html#L1201)) deben incorporar `tabindex="0"`, `role="region"` y `aria-label` descriptivo.
   - `#tecnicosTableBody` ([index.html:643](../../index.html#L643)) y `#techDetailTableBody` ([index.html:732](../../index.html#L732)) arrancan con `<tbody>` vacío en HTML inicial (`th-has-data-cells`); deben incluir una fila vacía inicial `<td colspan="11" class="tech-empty-cell">...</td>`.
3. **Teclado y ARIA en Técnicos y Supervisión:**
   - **Fila clicable sin teclado:** `40-tecnicos.js:697` usa `<tr class="tech-row-clickable" onclick="openTechDetailByIndex(${idx})">`; convertir el nombre del técnico en `<button type="button" class="tech-name-trigger">` accesible por teclado.
   - **Cabeceras ordenables (`index.html:643`):** `<th data-tech-sort="...">` usa `onclick` sin `<button type="button">` ni `aria-sort`.
   - **Sincronización de `#techDetailModalOverlay`:** Verificar `openTechDetailByIndex` / `ModalA11y.openModal` para garantizar que `aria-hidden="true"` e `inert` se retiren de forma efectiva al abrir.
   - **Token indefinido `--muted`:** [30-tables-modals.css:1889,1903](../../assets/css/30-tables-modals.css#L1889) referencia `color: var(--muted)` (no existe en `00-tokens.css`; debe ser `var(--ink-muted)`).
4. **Fallas de Contraste WCAG 2.1 AA verificadas con `dembrandt:check_contrast`:**
   | Elemento / Archivo | Par medido | Ratio | Requerido | Veredicto |
   | :--- | :--- | :---: | :---: | :--- |
   | Textos secundarios en `modalsManager.js` (`L250,339,772,774`) y `30-tables-modals.css` | `#94a3b8` sobre `#ffffff` | **2.56:1** | 4.5:1 | **FALLA AA** → usar `var(--ink-muted)` (`#546377`, `6.13:1`) |
   | Badge `no en vista` (`modalsManager.js:769`) y timestamps (`L321`) | `#64748b` sobre `#f1f5f9` | **4.34:1** | 4.5:1 | **FALLA AA** → usar `var(--ink-muted)` (`#546377`, `5.59:1`) |
   | Feedback informativo (`supervisorService.js:319`) | `#0284c7` sobre `#ffffff` | **4.10:1** | 4.5:1 | **FALLA AA** → usar `var(--pluz-blue)` (`#3c5a9f`) o `#0369a1` (`5.9:1`) |
   | Feedback éxito (`supervisorService.js`) | `#16a34a` sobre `#ffffff` | **3.30:1** | 4.5:1 | **FALLA AA** → usar `var(--pluz-green-text)` (`#2f6b25`, `6.46:1`) |
   | `#cbd5e1/#1a294d`, `#b45309/#fef3c7`, `#0369a1/#e0f2fe`, `#047857/#ecfdf5`, `#991b1b/#fef2f2` | Verificados | **4.51–9.63:1** | 4.5:1 | **PASA AA** *(migrar hexes a tokens)* |

---

## 3. Auditoría Dembrandt + Impeccable (`00-global-baseline.md`)

1. **`AUD-010` — Hexes hardcoded / Tailwind drift:**
   - [40-technicians.css](../../assets/css/40-technicians.css): `14` ocurrencias (`4` únicos: `#1f5118`, `#92400e`, `#991b1b`, `#ffffff` → usar `--pluz-green-text`, `--plazo-warning-text`, `--plazo-overdue-text`).
   - [30-tables-modals.css](../../assets/css/30-tables-modals.css#L1075-L3139): `73` ocurrencias (`31` únicos, incluyendo `#0f172a`, `#1e293b`, `#334155`, `#475569`, `#64748b`, `#94a3b8`, `#cbd5e1`, `#e2e8f0`, `#f1f5f9`, `#f8fafc`).
   - JS local: `40-tecnicos.js` (`5` hits / `4` únicos), `modalsManager.js` (`45` hits / `24` únicos), `supervisorService.js` (`26` hits / `18` únicos).
2. **`AUD-011` — Escala tipográfica (`24 / 18 / 15 / 13 / 11 / 12px mono`) y `tabular-nums`:**
   - **Textos `< 11px`:** `8` reglas `10px` en `30-tables-modals.css` (`L1143, 1383, 1541, 1889, 1903, 2244, 2259, 2268`), `11` estilos inline en `modalsManager.js` (`9px` en `L768-769`; `9.5px` en `L339`; `10px` en `L321, 771, 772, 774, 789`; `10.5px` en `L291, 298, 306`) y `1` en `supervisorService.js:410` (`10px`).
   - **Tamaños intermedios fuera de escala:** `.tech-total-banner-num` (`30px`), `.tech-outcome-val` (`22px`), `.hp-kpi-num` (`22px`), `11.5px` / `12.5px` / `18px !important` en `30-tables-modals.css`.
   - `tabular-nums` presente en KPIs y celdas `.tech-cell-mono`/`.hp-meta-mono`; asegurar en badges de duración y conteos de vista previa masiva.
3. **`AUD-014` — Sombras, radios y espaciado base 4px:**
   - En `30-tables-modals.css` (`L1075–3139`) persisten radios fuera de escala (`5px`, `8px`, `12px`, `999px`, `50%`, `10px !important`) y sombras ad-hoc (`0 1px 3px rgba(0,0,0,0.03)`, `1px 0 0 var(--border), 8px 0 14px rgba(22,35,68,.06)`).
4. **`AUD-015` — `!important` e inline styles (`#bulkPluzAlert` incluido):**
   - `20` usos de `!important` en `30-tables-modals.css` (`L1075–3139`).
   - `50` usos de `style="..."`/`.style.` en `modalsManager.js` y `37` en `supervisorService.js`, incluyendo `#bulkPluzAlert` (`modalsManager.js:670-672` y `supervisorService.js:502-505` con colores `#fef2f2`/`#991b1b`/`#fecaca` inline) y `style="display: none;"` en `index.html` (`L619, 760, 1094, 1118, 1121, 1159, 1186, 1220, 1253`).
5. **Estados límite:** `0` técnicos y `0` tickets muestran mensajes vacíos funcionales tras renderizado, pero no en el HTML inicial; textos largos en `.tech-note-cell` / `.closed-note-text` hacen wrap seguro, pero los headers de tarjetas `.hp-ticket-card` en móvil requieren targets `≥ 44px`.

---

## 4. Plan Priorizado de Cambios Locales (Para Ejecución en Fase 3B)

### Crítico
1. **Corregir `AUD-006` (`nested-interactive`) en `45-historial-pluz.js`:** Retirar `role="button"`, `tabindex="0"`, `onclick` y `onkeydown` de `.hp-card-header` (tanto en modo `TICKETS` `L636-662` como en modo `BITACORA_SED` `#hpBitHeader_*`) y usar un `<button type="button" class="hp-card-toggle-btn" aria-expanded="...">` hermano de `.hp-sed-pill` y `.sup-jc-copy-btn`.
2. **Corregir visibilidad accesible de `#techDetailModalOverlay` (`40-tecnicos.js`):** Garantizar que `ModalA11y.openModal` retire `aria-hidden="true"` e `inert` al abrir y los restaure al cerrar.
3. **Corregir 4 fallas de contraste WCAG AA (`modalsManager.js`, `supervisorService.js`, `30-tables-modals.css`):** Reemplazar `#94a3b8`, `#64748b`, `#0284c7` y `#16a34a` sobre fondos claros por `--ink-muted` (`#546377`), `--pluz-blue` (`#3c5a9f`) y `--pluz-green-text` (`#2f6b25`).

### Alto
4. **Targets táctiles `≥ 44×44 px` en móvil (`390×844`) y `≥ 34px` en desktop (`30-responsive.css`, `40-technicians.css`, `30-tables-modals.css`):**
   - Incluir `#tecnicosModalOverlay .custom-multiselect .multiselect-btn` y `#inputFilterTecnicos` en `30-responsive.css` (`min-height: 44px`).
   - Elevar a `≥ 44px` en móvil: `.btn-ticket-pin`, `#inputFilterTechDetail`, `#inputFilterHistorialPluz`, `#btnClearSearchInput`, `#btnRemoveSedFilter`, `.hp-filter-chip`, `.hp-bit-filter-chip`, `.hp-sed-pill`, `.hp-btn-primary`, `.hp-btn-ghost`, `.sup-jc-copy-btn` y los `6` inputs/textareas de `#supervisorModalOverlay`.
   - Elevar a `≥ 34px` en desktop: `#btnCloseTechDetail`, `#btnCloseSupervisorModal`, `#btnSubnavTecnicos`, `#tabHistorialPluz`, `#btnSubnavTecnicosFromHist`, `#btnSubnavOpenBulkPluz` y chips/inputs de `#supervisorModalOverlay`.
5. **Corregir `AUD-013` y accesibilidad de teclado (`index.html`, `40-tecnicos.js`, `modalsManager.js`):**
   - Añadir `tabindex="0"`, `role="region"` y `aria-label` a `.tech-table-scroll`, `.tech-detail-table-scroll` y `#supTimelineContainer`.
   - Añadir fila vacía inicial en `#tecnicosTableBody` y `#techDetailTableBody`.
   - Convertir el nombre del técnico en `.tech-row-clickable` a `<button type="button" class="tech-name-trigger">` accesible por teclado, y añadir `<button>` + `aria-sort` a `<th data-tech-sort>`.
   - Reemplazar `var(--muted)` por `var(--ink-muted)` en `30-tables-modals.css:1889,1903`.

### Medio
6. **Eliminar hexes hardcoded (`AUD-010`) y tipografía `< 11px` / fuera de escala (`AUD-011`):**
   - Migrar hexes de `40-technicians.css`, `30-tables-modals.css` (`L1075–3139`), `40-tecnicos.js`, `modalsManager.js` y `supervisorService.js` a tokens de `00-tokens.css`.
   - Subir los `11` inline `<11px` de `modalsManager.js` (`9px–10.5px`), las `8` reglas `10px` de `30-tables-modals.css` y `supervisorService.js:410` a `var(--text-label)` (`11px`).
   - Alinear KPIs a `var(--text-display)` (`24px`) en `.hp-kpi-num`, `.tech-total-banner-num` y `.tech-outcome-val`.
7. **Limpiar inline styles (`AUD-015`) y radios/sombras (`AUD-014`):**
   - Extraer estilos inline de `modalsManager.js` (timeline y preview masivo) y `supervisorService.js` (incluyendo `#bulkPluzAlert` con clases semánticas `.ops-alert--error` / `[hidden]`) a clases en `30-tables-modals.css`.
   - Reemplazar `style="display: none;"` en `index.html` por `[hidden]` / clases de estado y reducir los `20` `!important` locales.
   - Normalizar radios (`5px`, `8px`, `12px`, `999px`) y sombras ad-hoc en `30-tables-modals.css` a tokens oficiales.

### Bajo
8. **Higiene visual secundaria:** Consolidar bordes/espaciados menores no múltiplos de `4px` en tarjetas de Historial PLUZ y formularios de Supervisión durante la limpieza de `30-tables-modals.css`.


---

## 5. Verificación Post-Remediación (Fase 3B — 2026-12-09)

Se ejecutaron los ítems `1–8` del plan local (dejando `AUD-029` Global y `AUD-016` Motion fuera de esta pasada) y se recompiló con `node scripts/build-bundle.js`.

### 5.1 Resultados Axe Core `4.10.2` (Antes vs. Después)
| Escenario | Antes (`1440×900` / `390×844`) | Después (`1440×900` / `390×844`) |
| :--- | :---: | :---: |
| `#tecnicosModalOverlay` (vista + filtro + estado vacío) | `0` / `1` (`scrollable-region-focusable`) | **`0` / `0`** *(con `.tech-table-scroll` y `.tech-chart-scroll` enfocables y fila vacía inicial)* |
| `#techDetailModalOverlay` abierto | Falso negativo (`aria-hidden="true"` activo) | **`0` / `0`** *(`aria-hidden="false"`, `inert` removido y restauración de foco activa)* |
| `#historialPluzOverlay` — modo `TICKETS` + estado vacío | `262` (`nested-interactive`) | **`0` / `0`** *(`.hp-card-toggle-btn` hermano de `.hp-sed-pill` y `.sup-jc-copy-btn`)* |
| `#historialPluzOverlay` — modo `BITACORA_SED` | `3` (`nested-interactive`) | **`0`** |
| `#supervisorModalOverlay` abierto | `1` (`scrollable-region-focusable`) | **`0` / `0`** *(`#supTimelineContainer` con `tabindex="0" role="region"`)* |

### 5.2 Targets, Contraste, Tokens e Inline Styles
- **Targets en móvil (`390×844`):**
  - `#historialPluzOverlay`: `789` targets `< 44px` → **`0`** (`smallHistCount: 0`).
  - `#supervisorModalOverlay`: `6` inputs `< 44px` → **`0`** (`smallTargetsSupCount: 0`).
  - `#techDetailModalOverlay`: `2` targets `< 44px` → **`0`** (`smallDetail: []`).
  - `#tecnicosModalOverlay`: los 6 `.multiselect-btn`, `#inputFilterTecnicos`, `#btnTechChartMode`, `#btnResetTechFilters` y `.tech-name-trigger` suben a `≥ 44px`; queda únicamente `#btnExportHistorialPluz` en `34px` por regla compartida de `.btn-export-table`.
- **Targets en desktop (`1440×900`):** `#btnCloseTechDetail` (`16×27` → `34×34 px`) y `#btnCloseSupervisorModal` (`16×27` → `34×34 px`).
- **Teclado y escala:** Ordenamiento por `<th data-tech-sort>` verificado con `aria-sort="ascending"`, apertura de detalle desde `.tech-name-trigger`, `.hp-kpi-num` en `24px` (`tabular-nums`), contraste AA corregido (`--ink-muted`, `--pluz-blue`, `--pluz-green-text`, `--plazo-warning-text`, `--plazo-overdue-text`) y extracción de estilos inline en `modalsManager.js` y `supervisorService.js` (incluyendo `#bulkPluzAlert` con `.ops-alert--*`).
