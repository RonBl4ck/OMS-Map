---
name: OMS Map — Pluz Energía
description: Consola cartográfica y analítica operativa 24/7 para el monitoreo, despacho y control de plazos de emergencias eléctricas de Pluz Energía.
colors:
  pluz-blue: "#3c5a9f"
  pluz-blue-hover: "#2e4885"
  pluz-blue-active: "#223769"
  pluz-blue-subtle: "#edf2fa"
  pluz-yellow: "#fbc140"
  pluz-yellow-subtle: "#fef7e0"
  pluz-green: "#6cab5e"
  pluz-green-subtle: "#eef7ec"
  pluz-dark: "#111c38"
  pluz-dark-elevated: "#1a294d"
  plazo-ok: "#6cab5e"
  plazo-ok-subtle: "#eef7ec"
  plazo-warning: "#d97706"
  plazo-warning-subtle: "#fef3c7"
  plazo-overdue: "#e63946"
  plazo-overdue-subtle: "#fdecee"
  critico-quantico: "#be185d"
  critico-quantico-subtle: "#fdf2f8"
  contractor-cobra: "#ea580c"
  contractor-dominion: "#0284c7"
  contractor-inmel: "#059669"
  contractor-lari: "#7c3aed"
  surface-canvas: "#f8f9fa"
  surface-card: "#ffffff"
  surface-subtle: "#f1f5f9"
  border-default: "#dfe5ef"
  border-strong: "#cbd5e1"
  ink-primary: "#17213a"
  ink-secondary: "#475569"
  ink-muted: "#64748b"
  dark-surface-canvas: "#0f172a"
  dark-surface-card: "#1e293b"
  dark-border-default: "#334155"
  dark-ink-primary: "#f8fafc"
  dark-ink-muted: "#94a3b8"
typography:
  display:
    fontFamily: "Outfit, Inter, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 800
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Outfit, Inter, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.45
    letterSpacing: "0em"
  label:
    fontFamily: "Inter, system-ui, -apple-system, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.04em"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
rounded:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  full: "9999px"
spacing:
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  5: "20px"
  6: "24px"
  8: "32px"
components:
  button-primary:
    backgroundColor: "{colors.pluz-blue}"
    textColor: "{colors.surface-card}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.pluz-blue-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-subtle}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  tab-active:
    backgroundColor: "{colors.pluz-yellow}"
    textColor: "{colors.pluz-dark}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "7px 13px"
  card-surface:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.md}"
    padding: "16px"
  input-control:
    backgroundColor: "{colors.surface-card}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 10px"
  chip-filter:
    backgroundColor: "{colors.surface-subtle}"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "5px 10px"
---

# Design System: OMS Map — Pluz Energía

## Overview

**Creative North Star: "La Consola de Despacho de Alta Precisión"**

OMS Map es una herramienta de operación continua 24/7 (`Operate Mode`) para el centro de control de emergencias eléctricas de Pluz Energía y supervisores en campo. Su estética responde a la precisión industrial y la sobriedad cartográfica: el mapa y el estado de los **plazos** de atención mandan en todo momento, mientras la interfaz retrocede hacia superficies neutras, contrastes nítidos y controles predecibles.

La identidad de Pluz Energía vive en detalles estructurales exactos —el shell superior en Azul Oscuro PLUZ, las acciones primarias en Azul PLUZ y el destello mínimo de Amarillo PLUZ en selección activa—, nunca en gradientes decorativos ni en coloraciones de alarma sobre filtros inactivos. En una app GIS que se opera cientos de veces por turno, la velocidad percibida y la ausencia de fricción valen más que cualquier ornamento.

**Key Characteristics:**
- **Sobriedad operativa:** Superficies claras y neutras que dejan respirar la cartografía Leaflet/CARTO y los marcadores de falla.
- **Color con valor funcional inequívoco:** Rojo, ámbar y verde se reservan estrictamente para estados de plazo y criticidad operativa.
- **Densidad legible bajo sol y en sala:** Tipografía tabular (`Inter`), contraste AA/AAA y jerarquía clara sin tamaños microscópicos (< 11px).
- **Movimiento rápido, sobrio e interrumpible:** Transiciones cortas (< 220ms) bajo el criterio de Emil Kowalski; cero animación en cambios frecuentes de pestaña o atajos de teclado.
- **Rigor terminológico corporativo:** Toda la interfaz visible y exportaciones usan **`plazo`** (nunca `SLA`).

## Colors

Paleta corporativa validada contra el logotipo oficial de Pluz Energía (`Branding-PLUZ.md`), extendida con neutros fríos de alta legibilidad y semántica estricta de estados de plazo y contratistas.

### Primary
- **Azul PLUZ (`pluz-blue`, `--pluz-blue`)**: Color primario de marca. Usado en botones de acción principal, enlaces interactivos (tickets a mapa), focos de teclado, encabezados de sección y estados seleccionados.
- **Azul PLUZ Hover (`pluz-blue-hover`, `--pluz-blue-hover`)**: Estado hover de acciones primarias y bordes activos.
- **Azul PLUZ Active (`pluz-blue-active`, `--pluz-blue-active`)**: Estado presionado (`:active`) y énfasis de alta densidad en controles primarios.
- **Azul PLUZ Sutil (`pluz-blue-subtle`, `--pluz-blue-subtle`)**: Fondo de chips seleccionados, filas resaltadas y enlaces de ticket a mapa.

### Secondary
- **Azul Oscuro PLUZ (`pluz-dark`, `--pluz-dark`)**: Superficie estructural del shell superior persistente (`top-navbar`), cabeceras sticky de tablas operativas y encabezados de modales técnicos.
- **Amarillo PLUZ (`pluz-yellow`, `--pluz-yellow`)**: Acento exclusivo de marca. Reservado para el tab activo en el shell oscuro, indicador de usuario conectado y detalles puntuales del logotipo.
- **Verde PLUZ (`pluz-green`, `--pluz-green`)**: Color complementario corporativo y señal positiva (trabajos ejecutados, estado dentro de plazo, actualización exitosa). Nunca reemplaza al azul como color primario de navegación.

### Tertiary (Semántica de Plazos, Criticidad y Contratistas)
- **Dentro de Plazo (`plazo-ok`, `--plazo-ok`)**: `< 75%` del plazo transcurrido o trabajo ejecutado.
- **Próximo a Vencer (`plazo-warning`, `--plazo-warning`)**: `≥ 75%` y `< 100%` del plazo; alertas preventivas de cuadrilla (`> 4h` sin cierre).
- **Fuera de Plazo / Crítico (`plazo-overdue`, `--plazo-overdue`)**: `≥ 100%` del plazo vencido, averías críticas, SED > 2 fallas y errores bloqueantes. Derivado del rojo semántico oficial PLUZ (`#E63946`).
- **Criticidad Quántico (`critico-quantico`, `--critico-quantico`)**: Exclusivo para tickets etiquetados como `Quántico` en Supervisión PLUZ.
- **Contratistas (`contractor-cobra`, `contractor-dominion`, `contractor-inmel`, `contractor-lari`)**: Reservados estrictamente a badges de identificación, series de gráficos y leyenda por empresa contratista.

### Neutral
- **Lienzo Base (`surface-canvas`, `--surface-canvas`)**: Fondo general de vistas analíticas (Indicadores, Balance Diario, Cuadrillas, Llamadas). Alineado al gris ultra claro oficial PLUZ (`#F8F9FA`).
- **Superficie de Tarjeta (`surface-card`, `--surface-card`)**: Tarjetas KPI, contenedores de gráficos, tablas, modales y barra flotante sobre el mapa.
- **Superficie Sutil (`surface-subtle`, `--surface-subtle`)**: Cabeceras secundarias, fondos de inputs inactivos, botones secundarios y chips neutros en reposo.
- **Bordes (`border-default`, `border-strong`)**: Separación nítida entre superficies sin depender de sombras pesadas.
- **Tintas (`ink-primary`, `ink-secondary`, `ink-muted`)**: Jerarquía de texto con contraste garantizado sobre blanco y lienzo base.
- **Modo Oscuro (`[data-theme="dark"]`)**: Reservado mediante tokens `dark-*` para consistencia futura cuando se active el tema oscuro sobre mapa CARTO Dark.

### Named Rules
- **The Official Palette Rule.** Ningún componente puede introducir azules o verdes por defecto de Tailwind (`#2563eb`, `#1d4ed8`, `#0284c7`, `#10b981`, `#16a34a`) para acciones generales de marca; toda acción primaria hereda `--pluz-blue` y toda acción positiva `--pluz-green`. (`#0284c7` queda restringido exclusivamente al contratista Dominion).
- **The Quiet Filter Rule.** Un filtro inactivo siempre usa superficie neutra (`--surface-subtle` + `--border-default`). Los colores semánticos (`--plazo-overdue`, `--plazo-warning`, `--critico-quantico`) solo se encienden cuando el filtro está activo o cuando representan un dato real en estado de alerta.
- **The Accent Restraint Rule.** Amarillo PLUZ (`--pluz-yellow`) ocupa `≤ 5%` del viewport y nunca se usa como fondo de tarjetas, banners grandes ni texto sobre fondo blanco (falla contraste AA).

## Typography

**Display Font:** `Outfit` (fallback: `Inter, system-ui, sans-serif`)
**Body & UI Font:** `Inter` (fallback: `system-ui, -apple-system, sans-serif`)
**Mono / Operational IDs Font:** `ui-monospace` (`SFMono-Regular, Menlo, Monaco, Consolas, monospace`)

**Character:** `Inter` sostiene el 95% de la consola con legibilidad superior en tablas densas, formularios y KPIs numéricos. `Outfit` aporta identidad geométrica sobria únicamente en la marca `OMS MAP` y títulos de vista principal.

### Hierarchy
- **Display** (800, `1.5rem` / `24px`, line-height `1.15`, `-0.02em`): Títulos de vista principal (`Métricas & Control`, `Cuadrillas & Campo`, `Balance Diario`) y marca `OMS MAP` en el shell.
- **Headline** (700, `1.125rem` / `18px`, line-height `1.25`, `-0.015em`): Títulos de modales, drawers de detalle y encabezados de paneles principales.
- **Title** (700, `0.9375rem` / `15px`, line-height `1.35`, `-0.01em`): Títulos de tarjetas de sección, bloques de gráficos y subsecciones de formulario.
- **Body** (500/600, `0.8125rem` / `13px`, line-height `1.45`): Controles de formulario, botones estándar, celdas de tabla legibles y texto descriptivo (máximo `65–75ch` en párrafos).
- **Label** (700, `0.6875rem` / `11px`, line-height `1.2`, `+0.04em`, uppercase opcional): Etiquetas de filtros, cabeceras de KPI, chips, badges de estado y encabezados de tabla compacta.
- **Mono** (600/700, `0.75rem` / `12px`, line-height `1.3`): Números de Ticket, códigos ODM, códigos de SED, horas de cierre y marcas de tiempo (`font-variant-numeric: tabular-nums`).

### Named Rules
- **The Fixed Operate Scale Rule.** No usar `clamp()` fluido ni más de 6 pasos tipográficos en la app operativa. Ningún texto informativo o interactivo puede bajar de `11px` (`0.6875rem`); el tamaño mínimo absoluto para metadatos auxiliares no críticos es `10px`.
- **The Tabular Numbers Rule.** Todo KPI, contador de tickets, duración, hora de `Primer cierre` / `Último cierre` y columna numérica debe aplicar `font-variant-numeric: tabular-nums` para evitar saltos horizontales al actualizar datos en vivo.
- **The Zero Segoe Rule.** Eliminar cualquier referencia residual a `'Segoe UI'` en `00-foundation.css` y estilos inline de `index.html`; todo hereda `--font-sans` o `--font-display`.

## Layout

OMS Map opera sobre un **shell de aplicación persistente** (`--shell-height: 64px` en desktop) que fija la barra superior de navegación, contexto de usuario y frescura de datos mientras el área inferior alterna entre el mapa a pantalla completa (`100vw × 100vh`) y las vistas analíticas centradas (`max-width: 1320px`).

### Spacing Scale (Base 4px)
- `4px` (`--space-1`): Separación interna mínima entre ícono y texto, gaps de badges apilados.
- `8px` (`--space-2`): Gap estándar entre controles de una misma barra, padding vertical de inputs y botones compactos.
- `12px` (`--space-3`): Padding interno de barras de filtros, separación entre filas de formulario y grupos de tabs.
- `16px` (`--space-4`): Padding estándar de tarjetas KPI, paneles de formulario y modales medianos.
- `20px–24px` (`--space-5`, `--space-6`): Márgenes entre secciones de dashboard y padding lateral de vistas analíticas.
- `32px` (`--space-8`): Respiro inferior de vistas con scroll largo.

### Responsive Breakpoints (Consolidación Oficial)
Se unifican los 5 breakpoints dispersos actuales (`900px`, `768px`, `760px`, `620px`, `480px`) en **3 puntos de corte estructurales**:
- **Desktop (`> 1024px`)**: Shell en una sola fila (`64px`), barra de búsqueda y filtros flotante superior, tablas semánticas completas con scroll horizontal controlado, modales centrados y drawers laterales (`max-width: 620px`).
- **Tablet / Laptop compacta (`≤ 1024px`)**: Shell compacto, KPIs secundarios del header colapsados al menú de acciones, grillas de KPIs en 2 columnas (`repeat(2, 1fr)`), gráficos apilados a 1–2 columnas sin compresión.
- **Móvil en campo (`≤ 640px`, refuerzo compacto `≤ 480px`)**:
  - Shell de 2 filas limpias sin desbordamiento horizontal; tabs con scroll táctil oculto o distribución equitativa.
  - Barra de búsqueda y filtros del mapa convertida en **bottom-sheet colapsable** (estado colapsado deja libre `≥ 75%` del mapa).
  - Objetivos táctiles mínimos de **`44px × 44px`** en botones de acción, cierre de modales y triggers.
  - Detalle técnico y tablas de tickets pasan a **tarjetas apiladas** y cronología vertical (cero doble scroll horizontal + vertical simultáneo).

### Named Rules
- **The Structural Breakpoint Rule.** El responsive en OMS Map reorganiza estructura (columnas, drawers, bottom-sheet, tabla → tarjetas), nunca encoge tipografía por debajo de la legibilidad en campo.

## Elevation & Depth

OMS Map usa una estrategia **híbrida plana-estructural**: dentro de las vistas analíticas las superficies se separan mediante **contraste tonal + borde de 1px** (`--border-default`), mientras que las sombras se reservan exclusivamente para elementos que flotan sobre el mapa cartográfico o capas modales.

### Shadow Vocabulary
- **Elevation 0 (Flat / Rest)**: `none` con `1px solid var(--border-default)`. Para tarjetas KPI, contenedores de gráficos y tablas dentro de vistas analíticas.
- **Elevation 1 (`--shadow-sm`)**: `0 1px 2px rgba(17, 28, 56, 0.06), 0 4px 12px rgba(17, 28, 56, 0.06)`. Para tarjetas interactivas en hover, popovers ligeros y leyenda colapsable del mapa.
- **Elevation 2 (`--shadow-md`)**: `0 8px 24px rgba(17, 28, 56, 0.14)`. Para la barra flotante de búsqueda/filtros sobre Leaflet, dropdowns de multi-select y el banner de estado de carga.
- **Elevation 3 (`--shadow-lg`)**: `0 20px 48px rgba(17, 28, 56, 0.24)`. Para modales de autenticación, drawers de supervisión, detalle técnico y diálogos de administración.

### Named Rules
- **The Flat-By-Default Rule.** Las superficies en reposo dentro de dashboards son planas con borde de 1px; la elevación con sombra solo existe para elementos flotantes sobre el mapa, menús desplegables y modales. No crear sombras ad-hoc ni glows de neón en botones estándar.

## Shapes

Geometría técnica y contenida: esquinas suavemente redondeadas que evitan tanto la dureza brutalista de `0px` como el aspecto infantil de cápsulas excesivas en tarjetas grandes.

- **`--radius-xs` (`4px`)**: Badges internos de tabla, etiquetas compactas, inputs dentro de formularios densos.
- **`--radius-sm` (`6px`)**: Botones, inputs estándar, selects, chips de filtro y pestañas internas.
- **`--radius-md` (`10px`)**: Tarjetas KPI, contenedores de tabla, menús desplegables, barra flotante de filtros.
- **`--radius-lg` (`14px`)**: Modales, drawers de detalle y bottom-sheet móvil (en móvil: `14px 14px 0 0`).
- **`--radius-full` (`9999px`)**: Puntos de estado de plazo, clusters circulares del mapa y píldoras de conteo.

## Components

Sensación general: **táctil, precisa y sin retardo**. Cada control interactivo debe cubrir los estados `default`, `hover`, `focus-visible`, `active` y `disabled` de forma consistente en toda la app.

### Motion & Micro-Interactions (Criterio Emil Kowalski para App GIS Operativa)
En una consola de despacho usada cientos de veces al día, el movimiento solo existe para dar **feedback inmediato**, **continuidad espacial** o **indicación de estado**. Nunca para decorar.

- **Curvas oficiales:**
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)` — Entradas, salidas, popovers, modales y feedback de botón.
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)` — Movimientos en pantalla (colapso de paneles, desplazamiento de indicadores).
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)` — Drawers laterales y bottom-sheet móvil.
  - **Prohibido `ease-in`** en UI: retrasa el inicio del movimiento y hace que la consola se sienta lenta.
- **Presupuesto de duración por frecuencia:**
  - **Acciones de altísima frecuencia (100+ veces/día)** — cambio de tab principal, atajos de teclado (`Esc`), filtrado rápido en tabla: **`0ms` (sin animación)**.
  - **Feedback táctil de botón (`:active`)**: `transform: scale(0.97)` con `--duration-fast` (`120ms var(--ease-out)`).
  - **Tooltips, dropdowns y popovers**: `140ms–180ms` (`--duration-base`), `opacity` + `scale(0.96 → 1)`, siempre con **`transform-origin` anclado al trigger** (nunca `center`).
  - **Modales centrados y drawers**: `180ms–220ms`, entrada desde `scale(0.96)` + `opacity: 0` (jamás desde `scale(0)`), salida más rápida (`140ms`). Modales mantienen `transform-origin: center`.
  - **Indicadores de carga (spinner)**: Giro rápido (`600ms linear infinite`) para mejorar la velocidad percibida; preferir skeletons o placeholders estables en KPIs (`—`).
- **Propiedades permitidas y accesibilidad:**
  - **Prohibido `transition: all`**. Especificar siempre propiedades exactas (`transform`, `opacity`, `background-color`, `border-color`, `color`).
  - Animar layout (`width`, `height`, `margin`, `padding`, `box-shadow` en bucles infinitos) está prohibido; priorizar `transform` y `opacity` en GPU.
  - Todo efecto `:hover` visual debe ir envuelto en `@media (hover: hover) and (pointer: fine)` para evitar estados pegados en pantallas táctiles.
  - En `@media (prefers-reduced-motion: reduce)`, desactivar traslaciones, escalados y pulsos, pero conservar transiciones breves de `opacity` (`120ms ease`) que comunican cambios de estado.

### Buttons
- **Shape:** `--radius-sm` (`6px`), altura mínima `34px` en desktop (`44px` en móvil).
- **Primary:** Fondo `--pluz-blue`, texto `#ffffff`, `font-weight: 700`. Hover: `--pluz-blue-hover`. Active: `scale(0.97)`.
- **Secondary / Reset:** Fondo `--surface-subtle`, borde `1px solid var(--border-strong)`, texto `--ink-primary`.
- **Semantic Action (Exportar / Positivo):** Fondo `--pluz-green`, texto `#ffffff` (solo para confirmación/exportación, nunca como primario general).
- **Focus:** `outline: 2px solid var(--pluz-blue); outline-offset: 2px;` visible solo con `:focus-visible`.

### Chips & Filter Controls
- **Default (Inactivo):** Fondo `--surface-subtle`, borde `1px solid var(--border-default)`, texto `--ink-secondary`.
- **Active (Seleccionado):** Borde y texto en `--pluz-blue` con fondo `--pluz-blue-subtle`; para filtros de severidad (`≥7 Llam.`, `SED >2`, `Top Críticas`), el tinte semántico se activa únicamente cuando el checkbox está marcado (`:checked` / `.is-active`).

### Cards / Containers
- **Corner Style:** `--radius-md` (`10px`).
- **Background & Border:** `--surface-card` con `1px solid var(--border-default)`.
- **Internal Padding:** `--space-4` (`16px`) en tarjetas KPI y formularios; `--space-5` (`20px`) en paneles de tabla.

### Inputs / Fields
- **Style:** Fondo `--surface-card`, borde `1px solid var(--border-strong)`, `--radius-sm` (`6px`), padding `8px 10px`, `font-size: 13px`.
- **Focus:** Borde `--pluz-blue` + anillo suave `0 0 0 3px rgba(60, 90, 159, 0.18)`.
- **Error / Disabled:** Borde `--plazo-overdue` con mensaje textual explícito; disabled con `opacity: 0.55` y `cursor: not-allowed`.

### Navigation (Persistent Shell)
- **Container:** Fondo `--pluz-dark` (`rgba(17, 28, 56, 0.96)` con `backdrop-filter: blur(12px)`), altura `64px` desktop.
- **Tabs:** Contenedor translúcido (`rgba(255, 255, 255, 0.06)`), tab inactivo `#cbd5e1`, tab activo `--pluz-yellow` con texto `--pluz-dark`. Cambio instantáneo (`0ms` en contenido).

### Operational Data Tables
- **Header:** Sticky en `--pluz-dark` con texto `#ffffff`, `11px` uppercase/semibold, indicadores de ordenamiento consistentes.
- **Rows:** Altura cómoda (`36px–40px`), divisor `1px solid var(--border-default)`, hover sutil `--surface-subtle`, códigos en `--font-mono` con `tabular-nums`.

## Do's and Don'ts

### Do:
- **Do** usar exclusivamente variables CSS de `00-tokens.css` (única fuente de verdad enlazada en el proyecto) para colores, radios, sombras, tipografía y curvas de transición.
- **Do** usar el término **`plazo`** en toda etiqueta, columna, tooltip, leyenda y reporte visible al usuario.
- **Do** acompañar siempre cualquier estado de plazo o criticidad con texto o ícono explícito además del color.
- **Do** envolver todos los efectos `:hover` en `@media (hover: hover) and (pointer: fine)` y garantizar `44px` de área táctil en móvil.
- **Do** mantener `Primer cierre` y `Último cierre` como columnas visibles y tabulares en Seguimiento Técnico.
- **Do** extraer estilos de layout y componentes a clases CSS semánticas en lugar de atributos `style="..."` en `index.html`.

### Don't:
- **Don't** usar la palabra `SLA` en textos visibles para el usuario.
- **Don't** usar `transition: all`, curvas `ease-in`, animaciones desde `scale(0)` ni duraciones mayores a `250ms` en controles interactivos.
- **Don't** animar cambios de pestaña principal ni acciones disparadas por teclado.
- **Don't** introducir colores Tailwind arbitrarios (`#2563eb`, `#1d4ed8`, `#10b981`, `#16a34a`) fuera de los tokens PLUZ definidos.
- **Don't** pintar filtros inactivos con fondos rojos, amarillos o rosados de alerta.
- **Don't** usar `'Segoe UI'`, tamaños menores a `11px` en controles operativos ni `!important` para resolver cascadas de tokens.
