# DESIGN.md — MiPortalWeb (PMO Personal & Life OS)

> **Sistema de Diseño Canónico:** Cobalt Aerodynamic (`A.2.2`)  
> **Uso:** Fuente de verdad visual para diseño en Google Stitch (`stitch.withgoogle.com` / `StitchMCP`) y traducción segura a JSX + Tailwind CSS en React 19.  
> **Gobernanza:** Derivado directamente de `src/index.css`, `tailwind.config.ts`, `src/constants/motionPresets.ts`, `HeaderMaestro.tsx` y `BottomNavMobile.tsx`.

---

## 1. Identidad Visual y Filosofía

- **Estética:** Oscuro aeroespacial sobrio (*Cobalt Aerodynamic*), de alta densidad ejecutiva, inspiración **iOS / Linear**, con profundidad controlada mediante sombras azul-noche multicapa y micro-bordes translúcidos.
- **Idioma de UI:** Español (ES), micro-copys directos y ejecutivos.
- **Regla de Cero Emojis:** Prohibidos los emojis en DOM, botones, etiquetas, badges o placeholders. Toda iconografía usa **Lucide React** (`strokeWidth={1.75}` por defecto; `2` solo en indicadores de alerta/check primario).
- **Modo de Color:** `darkMode: 'class'` (`<html class="dark bg-[#040711]">`).

---

## 2. Paleta de Colores Canónica

### 2.1 Fondos y Superficies

| Token / Rol | Hex / RGBA | Clase Tailwind | Uso Canónico |
| :--- | :--- | :--- | :--- |
| Lienzo base (`--bg-canvas`) | `#040711` | `bg-[#040711]` / `bg-cobalt-canvas` | Fondo principal de la app, inputs embebidos, áreas de scroll |
| Superficie elevada 1 (`--bg-surface-1`) | `#0D1526` | `bg-[#0D1526]` / `bg-cobalt-surface` | Tarjetas Bento, modales, header sticky, paneles laterales |
| Superficie elevada 1B (cabeceras/pies) | `#0A101D` / `#090E1A` | `bg-[#0A101D]` / `bg-[#090E1A]` | Cabeceras y pies sticky de modales, barras de tabs |
| Superficie elevada 2 (`--bg-surface-2`) | `#1e293b` | `bg-slate-800` / `bg-slate-850` | Chips neutros, divisores internos, estados hover discretos |
| Superficie hover (`--bg-surface-hover`) | `#243247` | `bg-cobalt-surface-hover` | Hover sobre tarjetas y filas interactivas |
| Backdrop de modales / sheets | `rgba(2, 6, 23, 0.70–0.80)` | `bg-slate-950/70` o `bg-slate-950/80` | Overlay con `backdrop-blur-sm` |

### 2.2 Bordes y Separadores

| Rol | Valor | Clase Tailwind | Uso |
| :--- | :--- | :--- | :--- |
| Micro-borde sutil (`--border-subtle`) | `rgba(30, 41, 59, 0.45)` | `border-slate-800/40` | Superficies flotantes, header, tarjetas en reposo |
| Borde estándar de contenedor | `rgba(30, 41, 59, 0.80)` | `border-slate-800/80` / `border-slate-800` | Modales, inputs, contenedores Bento |
| Borde de foco / activo (`--border-focus`) | `#38bdf8` | `border-sky-500` / `border-sky-500/40` | Inputs enfocados, tarjetas activas, pills seleccionadas |

### 2.3 Tipografía y Jerarquía de Texto

| Rol | Valor | Clase Tailwind |
| :--- | :--- | :--- |
| Texto primario (`--text-primary`) | `#f8fafc` | `text-slate-100` |
| Texto secundario (`--text-secondary`) | `#94a3b8` | `text-slate-400` / `text-slate-300` |
| Texto atenuado (`--text-muted`) | `#64748b` | `text-slate-500` |

### 2.4 Acentos Semánticos

| Semántica | Color Base | Superficie Tintada | Borde | Uso |
| :--- | :--- | :--- | :--- | :--- |
| **Cobalto / Primario (`--accent-brand`)** | `#38bdf8` (`text-sky-400` / `text-sky-300`) | `bg-sky-500/15` / `bg-sky-950/35` | `border-sky-500/30` / `border-sky-800/50` | CTA principal, pestaña activa, foco, enlaces |
| **Esmeralda (Éxito / Sincronizado / Ingresos)** | `#34d399` (`text-emerald-400` / `text-emerald-300`) | `bg-emerald-500/10` / `bg-emerald-950/60` | `border-emerald-500/25` | Estado "Al Día", tareas completadas, ingresos, ahorro |
| **Ámbar (Alerta / Reconectando / Hitos)** | `#fbbf24` (`text-amber-400` / `text-amber-300`) | `bg-amber-500/10` / `bg-amber-500/20` | `border-amber-500/30` | Mora, reconexión, hitos marcador, advertencias WIP/DoD |
| **Rosa / Rojo (Crítico / Gastos / Destructivo)** | `#fb7185` (`text-rose-400` / `text-rose-500`) | `bg-rose-500/10` / `bg-rose-950/60` | `border-rose-500/30` | Errores de validación, acciones destructivas, sobrepresupuesto |

---

## 3. Tipografía, Escalas y Números Tabulares

- **Fuente UI Sans:** `'Plus Jakarta Sans', system-ui, -apple-system, sans-serif` (pesos `400`, `500`, `600`, `700`, `800`).
- **Fuente Numérica / Código:** `'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` (pesos `400`, `500`, `600`, `700`).
- **Regla Inquebrantable de Números:** Toda cifra, importe monetario (`S/`, `$`, `€`), hora (`HH:mm`), fecha, porcentaje, contador, código legado (`PRO-XXX`, `TAR-XXX`, `HAB-XXX`) o KPI **debe** llevar `font-mono tabular-nums` (`.tabular-nums` aplica `font-variant-numeric: tabular-nums`).
- **Escala Base de UI Ejecutiva:**
  - Títulos de vista / header: `text-base sm:text-lg font-bold tracking-tight`
  - Títulos de modal / sección: `text-sm md:text-base font-black` o `text-xs font-extrabold`
  - Cuerpo / tarjetas / controles: `text-xs` (`12px`) y `text-sm` (`14px`)
  - Micro-etiquetas, badges, contadores: `text-[10px]` y `text-[11px]` (`font-semibold` / `font-bold`)

---

## 4. Radios, Elevaciones, Sombras y Glassmorphism

### 4.1 Radios de Borde
- **Modales Desktop / Contenedores Bento:** `rounded-2xl` (`16px`).
- **Bottom Sheets Móviles:** `rounded-t-3xl` (`24px` superior).
- **Botones, Inputs, Selectores y Tarjetas Compactas:** `rounded-xl` (`12px`) o `rounded-lg` (`8px`).
- **Pills, Badges y FAB Circular:** `rounded-full`.

### 4.2 Sombras Multicapa Cobalt (`tailwind.config.ts` / `src/index.css`)
- **Elevación 1 (`shadow-cobalt-1` / `--elevation-1`):**
  `0 10px 25px -5px rgba(2, 6, 23, 0.8), 0 8px 10px -6px rgba(30, 58, 138, 0.18)`
- **Elevación Hover (`shadow-cobalt-hover` / `--elevation-hover`):**
  `0 14px 28px -4px rgba(2, 6, 23, 0.85), 0 10px 14px -5px rgba(30, 58, 138, 0.28)`
- **Elevación 3 (`shadow-cobalt-3` / `--elevation-3`):**
  `0 25px 50px -12px rgba(2, 6, 23, 0.9), 0 12px 24px -8px rgba(30, 58, 138, 0.25)`

### 4.3 Glassmorphism Controlado (GPU-Safe)
- **Header sticky (`HeaderMaestro`):** `bg-[#0D1526]/95 backdrop-blur-md border-b border-slate-800/40`.
- **Bottom Nav Móvil (`BottomNavMobile`):** `bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/80`.
- **Regla de Rendimiento:** Prohibido aplicar `backdrop-blur-*` sobre listas con scroll continuo o decenas de tarjetas simultáneas; reservar blur únicamente para chrome fijo (header, bottom nav, overlays/backdrops).

### 4.4 Patrones de Control
- **Ghost Controls / Filtros:** Sin marcos pesados. Inactivo `text-slate-400 hover:text-sky-300`; activo `text-sky-300 bg-sky-950/35 border border-sky-800/50` con indicador deslizante `layoutId`.
- **Inputs Numéricos:** Sin spin buttons nativos (suprimidos globalmente en `src/index.css` dentro de `@layer base`), con `font-mono tabular-nums`, `inputMode="decimal"` y bloqueo de negativos donde corresponda.

---

## 5. Sistema de Movimiento iOS / Linear (60–120 FPS)

Definido en `src/constants/motionPresets.ts` (y CSS GPU-only en `src/index.css`). **Solo animar `transform` y `opacity`**; prohibido `transition-all`.

| Preset / Clase | Definición Exacta | Uso Canónico |
| :--- | :--- | :--- |
| `EASE_IOS` | `[0.22, 1, 0.36, 1]` | Entradas suaves de vistas, popovers y fades |
| `EASE_IOS_EXIT` | `[0.32, 0, 0.67, 0]` | Salidas rápidas y nítidas (`110–140ms`) |
| `DURATION_MICRO` | `0.14` s | Popovers, dropdowns, micro-estados |
| `DURATION_VIEW` | `0.16` s | Transición entre vistas principales (`TRANSITION_VIEW`) |
| `DURATION_MODAL` | `0.20` s | Apertura/cierre de modales |
| `SPRING_IOS_TIGHT` | `type: 'spring', stiffness: 520, damping: 38, mass: 0.65` | Pills deslizantes (`layoutId`), tabs, switches |
| `SPRING_IOS_SHEET` | `type: 'spring', stiffness: 420, damping: 36, mass: 0.8` | Modales Bento, Bottom Sheets móviles (`drag="y"`), drawers |
| `.tap-ios` / `.motion-ios-tactile` | `transform: scale(0.975)` / `scale(0.97)` en `:active` (`120–140ms`) | Feedback táctil en botones de navegación y acción |
| `.cv-auto` / `.cv-auto-tall` | `content-visibility: auto; contain-intrinsic-size: auto 84px / 180px` | Virtualización CSS nativa en listas largas |
| `prefers-reduced-motion: reduce` | `<MotionConfig reducedMotion="user">` + override CSS `0.01ms` | Accesibilidad obligatoria |

---

## 6. Arquitectura de Layout, Breakpoints y Ergonomía Móvil

### 6.1 Breakpoints Tailwind
- **Móvil compacto:** `< 640px` (`default`, diseño probado a `360px` y `320px` en HUD).
- **Tablet / transición desktop:** `md` (`>= 768px`) cambia de `BottomNavMobile` a navegación superior `HeaderMaestro`.
- **Desktop amplio:** `lg` (`>= 1024px`) y `xl` (`>= 1280px`) muestran etiquetas completas de tabs y dock operativo centrado.

### 6.2 Ergonomía con Una Mano y Touch Targets
- **Área táctil mínima obligatoria:** `44x44px` (`.touch-target` / `min-w-[44px] min-h-[44px]`) en controles móviles; `48px` de altura mínima en `BottomNavMobile` (`#bottom-navigation-bar`).
- **Safe Areas PWA / iOS / Android:** Respetar `env(safe-area-inset-top)` y `env(safe-area-inset-bottom)` en `BottomNavMobile`, sheets inferiores y pies sticky de modales.
- **Prevención de colisiones:** En `< 768px`, no duplicar FABs flotantes que compitan con `BottomNavMobile` o `WidgetIdeasBubble`; priorizar acciones contextuales en cabecera y Bottom Sheets deslizables (`ModalMotionShell` con `drag="y"`).
- **Contención táctil:** `overscroll-behavior-y: none` en `html, body`, `overscroll-behavior-y: contain` en modales/paneles y `-webkit-tap-highlight-color: transparent` + `touch-action: manipulation` en controles interactivos.

### 6.3 Estructura de Navegación
- **Desktop (`HeaderMaestro.tsx`):** Sticky top `min-h-[52px]`. Izquierda: insignia `P` + título `MiPortalWeb` + píldora reactiva de sync (`#btn-sync-status-merged`). Centro: 4 tabs maestros con `layoutId="header-nav-pill"` (Tablero, Portafolio, Hábitos, Finanzas). Derecha: accesos rápidos (Calendario, Notas, Bóveda de Archivados, Menú Herramientas).
- **Móvil (`BottomNavMobile.tsx`):** Barra fija inferior (`z-[9999]`, ocultamiento reactivo al abrir teclado virtual) con 5 posiciones: Kanban, Hábitos, botón central elevado `+` (`48x48px`), Agenda (Calendario) y Más (Bottom Sheet con Portafolio, Notas, Finanzas y Archivados) + indicador superior `layoutId="mobile-nav-indicator"`.

---

## 7. Reglas de Traducción Stitch -> React (Invariantes de Blindaje)

Toda pantalla o componente diseñado en Google Stitch (`stitch.withgoogle.com` o vía `StitchMCP`) **debe cumplir estrictamente estas 5 reglas obligatorias** al trasladarse al código fuente de MiPortalWeb:

1. **UI-Only:** Solo se modifica JSX y clases Tailwind; cero cambios a hooks (`use*`), servicios (`*Service.ts`), `syncManager.ts`, `db.ts` ni firmas de props existentes.
2. **Selectores y Tests intactos:** Preservar todos los `id`, `data-testid`, `data-legacy-id`, `aria-*`, `role` y textos evaluados por Vitest.
3. **Motion iOS intacto:** Conservar `layoutId` únicos, `AnimatePresence`, `src/constants/motionPresets.ts` (`SPRING_IOS_TIGHT`, `SPRING_IOS_SHEET`, `EASE_IOS`, `EASE_IOS_EXIT`) y `0ms` de transición en nodos Drag & Drop (`CalendarTimeGrid`, `ViewKanban`).
4. **Cero coerciones `any`** y cero librerías externas nuevas sin aprobación explícita.
5. **QA Gate obligatorio** tras cada pantalla rediseñada:
   - `npx tsc --noEmit` (0 errores)
   - `npm test -- --run` (100% suites en verde)
   - `npm run build` (`dist/assets/main-*.js` `< 500 kB`, `TRANSITION_ALL=0`, `DEAD=0`)
