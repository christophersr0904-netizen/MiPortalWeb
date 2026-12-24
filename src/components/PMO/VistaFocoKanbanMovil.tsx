/**
 * ============================================================================
 * ARCHIVO: src/components/PMO/VistaFocoKanbanMovil.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-KANBAN-04 (Fase 3 — Modo "Foco Hoy" Cockpit Móvil <768px)
 * DESCRIPCIÓN: Vista orientada a ejecución diaria en pantallas móviles que
 *              clasifica tareas activas sin duplicados en 4 secciones
 *              colapsables (En Curso, Vencidas, Para Hoy y Sin Fecha / Backlog),
 *              reutilizando TarjetaTareaKanban bajo estándar Cobalt Aerodynamic.
 * ============================================================================
 */

import React, { useState, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Zap,
  AlertTriangle,
  CalendarCheck,
  Layers,
  ChevronDown,
  CheckCircle2,
  Columns3,
  Plus,
  RotateCcw
} from 'lucide-react';
import type { CanonicalProyecto, CanonicalTarea } from '../../utils/entityNormalizer';
import type { HitoWbsRecord, SubtareaPaso } from '../../types';
import type { BloqueoDependenciaInfo } from '../../hooks/useKanbanBoard';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { DURATION_MICRO, EASE_IOS, EASE_IOS_EXIT } from '../../constants/motionPresets';
import { TarjetaTareaKanban } from './TarjetaTareaKanban';

export interface ClasificacionFocoKanban {
  enCurso: CanonicalTarea[];
  vencidas: CanonicalTarea[];
  paraHoy: CanonicalTarea[];
  sinFechaBacklog: CanonicalTarea[];
}

function obtenerRangoPrioridad(prioridadRaw?: string): number {
  const p = String(prioridadRaw || '').toLowerCase();
  if (p.includes('01') || p.includes('p1') || p.includes('alta') || p.includes('urgente')) return 1;
  if (p.includes('02') || p.includes('p2') || p.includes('media')) return 2;
  if (p.includes('03') || p.includes('p3') || p.includes('baja')) return 3;
  if (p.includes('04') || p.includes('p4')) return 4;
  return 5;
}

function obtenerMinutosHoraInicio(tar: CanonicalTarea): number {
  const rawHora = typeof tar.raw?.hora_inicio === 'string' ? tar.raw.hora_inicio.trim() : '';
  if (!rawHora || !rawHora.includes(':')) return Number.POSITIVE_INFINITY;
  const [hStr, mStr] = rawHora.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return Number.POSITIVE_INFINITY;
  return h * 60 + m;
}

/**
 * Clasifica tareas filtradas activas en 4 secciones mutuamente excluyentes
 * mediante precedencia estricta: En Curso > Vencidas y Bloqueadas > Para Hoy > Sin Fecha / Backlog.
 */
export function clasificarTareasFocoHoy(
  tareasFiltradas: CanonicalTarea[],
  hoyStr: string = formatFechaIsoLocal(new Date()),
  bloqueosPorTarea?: Map<string, BloqueoDependenciaInfo>
): ClasificacionFocoKanban {
  const enCurso: CanonicalTarea[] = [];
  const vencidas: CanonicalTarea[] = [];
  const paraHoy: CanonicalTarea[] = [];
  const sinFechaBacklog: CanonicalTarea[] = [];

  for (const tar of tareasFiltradas) {
    if (tar.estado === '04_Completado') continue;

    // 1. En Curso (máxima precedencia)
    if (tar.estado === '03_En_Proceso') {
      enCurso.push(tar);
      continue;
    }

    const fechaIso = tar.fecha_programada ? tar.fecha_programada.split('T')[0].trim() : '';
    const estaBloqueada = Boolean(bloqueosPorTarea?.get(tar.id)?.bloqueada);

    // 2. Vencidas y Bloqueadas (anteriores a hoy o con predecesora pendiente)
    if ((fechaIso && fechaIso < hoyStr) || estaBloqueada) {
      vencidas.push(tar);
      continue;
    }

    // 3. Para Hoy
    if (fechaIso && fechaIso === hoyStr) {
      paraHoy.push(tar);
      continue;
    }

    // 4. Sin Fecha / Backlog Rápido (01_Backlog o 02_Por_Hacer sin fecha o futuras)
    if (tar.estado === '01_Backlog' || tar.estado === '02_Por_Hacer') {
      sinFechaBacklog.push(tar);
    }
  }

  // Ordenamiento automático de "Para Hoy": MAV -> Prioridad (P1..P4) -> Hora inicio asc (sin hora al final)
  paraHoy.sort((a, b) => {
    const mavDiff = (b.es_mav ? 1 : 0) - (a.es_mav ? 1 : 0);
    if (mavDiff !== 0) return mavDiff;

    const prioDiff = obtenerRangoPrioridad(a.prioridad) - obtenerRangoPrioridad(b.prioridad);
    if (prioDiff !== 0) return prioDiff;

    return obtenerMinutosHoraInicio(a) - obtenerMinutosHoraInicio(b);
  });

  // Ordenar vencidas por fecha más antigua primero y prioridad
  vencidas.sort((a, b) => {
    const fA = a.fecha_programada ? a.fecha_programada.split('T')[0] : '';
    const fB = b.fecha_programada ? b.fecha_programada.split('T')[0] : '';
    if (fA !== fB) return fA.localeCompare(fB);
    return obtenerRangoPrioridad(a.prioridad) - obtenerRangoPrioridad(b.prioridad);
  });

  return { enCurso, vencidas, paraHoy, sinFechaBacklog };
}

export interface VistaFocoKanbanMovilProps {
  tareasFiltradas: CanonicalTarea[];
  cargandoDatosIniciales: boolean;
  draggedTaskId: string | null;
  hoveredTaskId: string | null;
  predecesorasHover: Set<string>;
  sucesorasHover: Set<string>;
  predecesorasOcultas: string[];
  sucesorasOcultas: string[];
  subtareasPorTarea: Map<string, SubtareaPaso[]>;
  proyectosMap: Map<string, CanonicalProyecto>;
  hitosMap: Map<string, HitoWbsRecord>;
  gastosPorTarea: Map<string, number>;
  tareasLookupMap?: Map<string, { codigo: string; nombre: string }>;
  onDragStartTask: (e: React.DragEvent, taskId: string) => void;
  onDragEndTask: () => void;
  onMouseEnterTask: (codigo: string) => void;
  onMouseLeaveTask: () => void;
  onSeleccionarTarea: (id: string, estado: string) => void;
  onMoverTareaAEstado: (tar: CanonicalTarea, nuevoEstado: string) => void;
  onArchivarTarea: (tar: CanonicalTarea) => void;
  onEliminarTarea: (id: string, nombre: string) => void;
  onCambiarATablero: () => void;
  onCrearNuevaTarea: () => void;
  onReprogramarFecha?: (tareaId: string, nuevaFechaISO: string) => void;
  wipLimitEnProceso?: number;
  bloqueosPorTarea?: Map<string, BloqueoDependenciaInfo>;
  onEnfocarTareaBloqueante?: (tareaId: string) => void;
  onIrACalendario?: (fecha: string, tareaId?: string) => void;
  onIrAHitoWBS?: (proyectoCodigo: string, hitoCodigo: string) => void;
  onIniciarPomodoro?: (tar: CanonicalTarea) => void;
  pomodoroTareaActivaId?: string | null;
  pomodoroEnEjecucion?: boolean;
  onConvertirAHabito?: (tar: CanonicalTarea) => void;
  onConvertirAIdea?: (tar: CanonicalTarea) => void;
  hayFiltrosActivos?: boolean;
  onLimpiarFiltros?: () => void;
}

type SeccionFocoKey = 'enCurso' | 'vencidas' | 'paraHoy' | 'sinFechaBacklog';

const EMPTY_SUBTAREAS_FOCO: SubtareaPaso[] = [];
const EMPTY_STRINGS_FOCO: string[] = [];

export const VistaFocoKanbanMovil: React.FC<VistaFocoKanbanMovilProps> = ({
  tareasFiltradas,
  cargandoDatosIniciales,
  draggedTaskId,
  hoveredTaskId,
  predecesorasHover,
  sucesorasHover,
  predecesorasOcultas,
  sucesorasOcultas,
  subtareasPorTarea,
  proyectosMap,
  hitosMap,
  gastosPorTarea,
  tareasLookupMap,
  onDragStartTask,
  onDragEndTask,
  onMouseEnterTask,
  onMouseLeaveTask,
  onSeleccionarTarea,
  onMoverTareaAEstado,
  onArchivarTarea,
  onEliminarTarea,
  onCambiarATablero,
  onCrearNuevaTarea,
  onReprogramarFecha,
  wipLimitEnProceso,
  bloqueosPorTarea,
  onEnfocarTareaBloqueante,
  onIrACalendario,
  onIrAHitoWBS,
  onIniciarPomodoro,
  pomodoroTareaActivaId,
  pomodoroEnEjecucion,
  onConvertirAHabito,
  onConvertirAIdea,
  hayFiltrosActivos = false,
  onLimpiarFiltros
}) => {
  const [seccionesAbiertas, setSeccionesAbiertas] = useState<Record<SeccionFocoKey, boolean>>({
    enCurso: true,
    vencidas: true,
    paraHoy: true,
    sinFechaBacklog: false
  });

  const toggleSeccion = (key: SeccionFocoKey) => {
    triggerHaptic('light');
    setSeccionesAbiertas((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hoyStr = formatFechaIsoLocal(new Date());

  const { enCurso, vencidas, paraHoy, sinFechaBacklog } = useMemo(
    () => clasificarTareasFocoHoy(tareasFiltradas, hoyStr, bloqueosPorTarea),
    [tareasFiltradas, hoyStr, bloqueosPorTarea]
  );

  const todasActivasVacias =
    enCurso.length === 0 && vencidas.length === 0 && paraHoy.length === 0;

  const renderTarjeta = (tar: CanonicalTarea, esVencidaSeccion = false) => {
    const subsTarea = subtareasPorTarea.get(tar.codigo_legado) || EMPTY_SUBTAREAS_FOCO;
    const proyectoIdRaw = typeof tar.raw?.proyecto_id === 'string' ? tar.raw.proyecto_id : undefined;
    const proyAsoc =
      (tar.proyecto_codigo ? proyectosMap.get(tar.proyecto_codigo) : undefined) ||
      (proyectoIdRaw ? proyectosMap.get(proyectoIdRaw) : undefined);
    const nombreProyecto = proyAsoc?.nombre || tar.proyecto_codigo || 'General';

    const hitoIdRaw = typeof tar.raw?.hito_id === 'string' ? tar.raw.hito_id : undefined;
    const hitoAsoc =
      (tar.hito_codigo ? hitosMap.get(tar.hito_codigo) : undefined) ||
      (hitoIdRaw ? hitosMap.get(hitoIdRaw) : undefined);
    const hitoExtra = hitoAsoc as (HitoWbsRecord & { nombre?: string; nombre_hito?: string }) | undefined;
    const nombreHito =
      hitoExtra?.nombre ||
      hitoExtra?.nombre_hito ||
      hitoExtra?.nombre_elemento ||
      tar.hito_codigo ||
      'Hito Principal';

    const isHovered = hoveredTaskId === tar.codigo_legado;
    const isPredecesora = predecesorasHover.has(tar.codigo_legado.toUpperCase());
    const isSucesora = sucesorasHover.has(tar.codigo_legado.toUpperCase());
    const isRelacionada = isHovered || isPredecesora || isSucesora;
    const atenuar = hoveredTaskId !== null && !isRelacionada;

    const costoGasto = gastosPorTarea.get(tar.codigo_legado.toUpperCase()) || 0;

    return (
      <div
        key={tar.id}
        className={esVencidaSeccion ? 'border-l-2 border-rose-500/70 rounded-xl pl-1' : undefined}
      >
        <TarjetaTareaKanban
          tar={tar}
          colId={tar.estado}
          isDragged={draggedTaskId === tar.id}
          isHovered={isHovered}
          isPredecesora={isPredecesora}
          isSucesora={isSucesora}
          atenuar={atenuar}
          predecesorasOcultas={isHovered ? predecesorasOcultas : EMPTY_STRINGS_FOCO}
          sucesorasOcultas={isHovered ? sucesorasOcultas : EMPTY_STRINGS_FOCO}
          subsTarea={subsTarea}
          nombreProyecto={nombreProyecto}
          nombreHito={nombreHito}
          costoGasto={costoGasto}
          tareasLookupMap={tareasLookupMap}
          onDragStart={onDragStartTask}
          onDragEnd={onDragEndTask}
          onMouseEnter={onMouseEnterTask}
          onMouseLeave={onMouseLeaveTask}
          onClick={onSeleccionarTarea}
          onMoverTareaAEstado={onMoverTareaAEstado}
          onArchivarTarea={onArchivarTarea}
          onEliminarTarea={onEliminarTarea}
          onReprogramarFecha={onReprogramarFecha}
          bloqueoInfo={bloqueosPorTarea?.get(tar.id)}
          onEnfocarTareaBloqueante={onEnfocarTareaBloqueante}
          onIrACalendario={onIrACalendario}
          onIrAHitoWBS={onIrAHitoWBS}
          onIniciarPomodoro={onIniciarPomodoro}
          pomodoroActivoEnEstaTarjeta={Boolean(
            pomodoroTareaActivaId && pomodoroTareaActivaId === tar.id
          )}
          pomodoroEnEjecucion={pomodoroEnEjecucion}
          onConvertirAHabito={onConvertirAHabito}
          onConvertirAIdea={onConvertirAIdea}
        />
      </div>
    );
  };

  const renderSeccion = (
    key: SeccionFocoKey,
    titulo: string,
    icono: React.ReactNode,
    items: CanonicalTarea[],
    badgeClass: string,
    esVencidaSeccion = false,
    badgeLabelOverride?: string
  ) => {
    const abierta = seccionesAbiertas[key];
    return (
      <section
        id={`foco-seccion-${key}`}
        aria-label={titulo}
        className="rounded-xl bg-[#0D1526]/55 border border-slate-800/40"
      >
        <button
          type="button"
          onClick={() => toggleSeccion(key)}
          aria-expanded={abierta}
          className="min-h-[44px] w-full px-3 flex items-center justify-between gap-2 text-left cursor-pointer active:scale-[0.99] transition-colors hover:bg-white/[0.02] rounded-xl"
        >
          <span className="flex items-center gap-2 min-w-0">
            {icono}
            <span className="text-xs font-semibold tracking-tight text-slate-100 truncate">
              {titulo}
            </span>
            <span
              className={`font-mono tabular-nums text-[10px] font-semibold px-1.5 py-0.5 leading-none rounded border ${badgeClass}`}
            >
              {badgeLabelOverride ?? items.length}
            </span>
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
              abierta ? 'rotate-180' : ''
            }`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>

        <AnimatePresence initial={false}>
          {abierta && (
            <motion.div
              key={`${key}-body`}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0, transition: { duration: DURATION_MICRO, ease: EASE_IOS } }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.11, ease: EASE_IOS_EXIT } }}
              className="px-2.5 pb-2.5 pt-1 space-y-2 will-change-[transform,opacity]"
            >
              {items.length === 0 ? (
                <p className="text-[11px] text-slate-500 text-center py-3">
                  Sin tareas en esta sección
                </p>
              ) : (
                items.map((tar) => renderTarjeta(tar, esVencidaSeccion))
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    );
  };

  if (cargandoDatosIniciales) {
    return (
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto space-y-2.5 pb-4 custom-scrollbar">
        <div className="animate-pulse bg-[#0D1526]/70 rounded-xl border border-slate-800/40 h-24 p-3.5" />
        <div className="animate-pulse bg-[#0D1526]/70 rounded-xl border border-slate-800/40 h-24 p-3.5" />
      </div>
    );
  }

  return (
    <div
      id="vista-foco-kanban-movil"
      className="md:hidden flex-1 min-h-0 overflow-y-auto space-y-2.5 pb-6 custom-scrollbar overscroll-contain"
    >
      {hayFiltrosActivos && tareasFiltradas.length === 0 ? (
        <div className="rounded-2xl bg-[#0D1526]/85 border border-slate-800/40 p-6 text-center space-y-3 shadow-cobalt-1">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">
              Sin tareas con los filtros activos
            </h3>
            <p className="text-xs text-slate-400">
              Ninguna tarea coincide con tu búsqueda o filtros seleccionados.
            </p>
          </div>
          {onLimpiarFiltros && (
            <div className="flex items-center justify-center pt-1">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onLimpiarFiltros();
                }}
                className="min-h-[44px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              >
                <RotateCcw className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            </div>
          )}
        </div>
      ) : todasActivasVacias ? (
        <div className="rounded-2xl bg-[#0D1526]/85 border border-slate-800/40 p-6 text-center space-y-3 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.8),0_8px_10px_-6px_rgba(30,58,138,0.18)]">
          <div className="w-10 h-10 mx-auto rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
            <CheckCircle2 className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-100">
              Sin pendientes críticos para hoy
            </h3>
            <p className="text-xs text-slate-400">
              No tienes tareas en curso, vencidas ni programadas para la fecha actual.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onCambiarATablero();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-slate-800/80 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition"
            >
              <Columns3 className="w-4 h-4 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
              <span>Ir a Tablero</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onCrearNuevaTarea();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Nueva tarea</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {renderSeccion(
            'enCurso',
            'En Curso',
            <Zap className="w-4 h-4 text-amber-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />,
            enCurso,
            wipLimitEnProceso !== undefined && enCurso.length > wipLimitEnProceso
              ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
              : 'bg-sky-500/10 text-sky-300 border-sky-500/30',
            false,
            wipLimitEnProceso !== undefined ? `${enCurso.length}/${wipLimitEnProceso}` : undefined
          )}

          {vencidas.length > 0 &&
            renderSeccion(
              'vencidas',
              'Vencidas y Bloqueadas',
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />,
              vencidas,
              'bg-rose-500/10 text-rose-300 border-rose-500/30',
              true
            )}

          {renderSeccion(
            'paraHoy',
            'Para Hoy',
            <CalendarCheck className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />,
            paraHoy,
            'bg-sky-500/10 text-sky-300 border-sky-500/30'
          )}
        </>
      )}

      {/* Sección 4 — Sin Fecha / Backlog Rápido (colapsada por defecto) */}
      {sinFechaBacklog.length > 0 &&
        renderSeccion(
          'sinFechaBacklog',
          'Sin Fecha / Backlog Rápido',
          <Layers className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />,
          sinFechaBacklog,
          'bg-slate-800/80 text-slate-300 border-slate-700/60'
        )}
    </div>
  );
};
