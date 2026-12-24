import React, { memo, useState, useRef, useEffect, useMemo } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import { resolverDependenciasTarea, type CanonicalTarea } from '../../utils/entityNormalizer';
import { formatearFechaDdMmYyyy, formatearFechaDdMm, formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { DURATION_MICRO, EASE_IOS, EASE_IOS_EXIT } from '../../constants/motionPresets';
import type { SubtareaPaso } from '../../types';
import type { BloqueoDependenciaInfo } from '../../hooks/useKanbanBoard';
import { BadgeNotasVinculadas } from '../Notas/BadgeNotasVinculadas';
import { abrirGoogleCalendarActividad } from '../../services/calendarSyncService';
import {
  Zap,
  CornerDownRight,
  AlertTriangle,
  Archive,
  Trash2,
  Lock,
  CheckSquare,
  Calendar,
  CalendarCheck2,
  Clock,
  RotateCcw,
  Check,
  HeartPulse,
  GraduationCap,
  Coffee,
  Activity,
  ArrowLeft,
  ArrowRight,
  MoreHorizontal,
  ChevronDown,
  ArrowRightLeft,
  Layers,
  CircleDot,
  CheckCircle2,
  X,
  CalendarClock,
  Milestone,
  Play,
  Timer,
  Repeat,
  Lightbulb
} from 'lucide-react';

const ESTADOS_SALTO_RAPIDO: Array<{
  id: '01_Backlog' | '02_Por_Hacer' | '03_En_Proceso' | '04_Completado';
  label: string;
  colorClass: string;
}> = [
  { id: '01_Backlog', label: 'Backlog', colorClass: 'text-slate-300' },
  { id: '02_Por_Hacer', label: 'Por Hacer', colorClass: 'text-sky-300' },
  { id: '03_En_Proceso', label: 'En Proceso', colorClass: 'text-amber-300' },
  { id: '04_Completado', label: 'Completado', colorClass: 'text-emerald-300' }
];

const SIGUIENTE_ESTADO_LOGICO: Record<string, string | undefined> = {
  '01_Backlog': '02_Por_Hacer',
  '02_Por_Hacer': '03_En_Proceso',
  '03_En_Proceso': '04_Completado'
};

function calcularFechaDesplazadaIso(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  return formatFechaIsoLocal(d);
}

export interface TarjetaTareaKanbanProps {
  tar: CanonicalTarea;
  colId: string;
  isDragged: boolean;
  isHovered: boolean;
  isPredecesora: boolean;
  isSucesora: boolean;
  atenuar: boolean;
  predecesorasOcultas: string[];
  sucesorasOcultas: string[];
  subsTarea: SubtareaPaso[];
  nombreProyecto: string;
  nombreHito: string;
  costoGasto: number;
  tareasLookupMap?: Map<string, { codigo: string; nombre: string }>;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragEnd: () => void;
  onMouseEnter: (codigo: string) => void;
  onMouseLeave: () => void;
  onClick: (id: string, estado: string) => void;
  onMoverTareaAEstado: (tar: CanonicalTarea, nuevoEstado: string) => void;
  onArchivarTarea: (tar: CanonicalTarea) => void;
  onEliminarTarea: (id: string, nombre: string) => void;
  onReprogramarFecha?: (tareaId: string, nuevaFechaISO: string) => void;
  bloqueoInfo?: BloqueoDependenciaInfo;
  onEnfocarTareaBloqueante?: (tareaId: string) => void;
  onIrACalendario?: (fecha: string, tareaId?: string) => void;
  onIrAHitoWBS?: (proyectoCodigo: string, hitoCodigo: string) => void;
  onIniciarPomodoro?: (tar: CanonicalTarea) => void;
  pomodoroActivoEnEstaTarjeta?: boolean;
  pomodoroEnEjecucion?: boolean;
  onConvertirAHabito?: (tar: CanonicalTarea) => void;
  onConvertirAIdea?: (tar: CanonicalTarea) => void;
}

interface SubtareasInlineListaProps {
  tareaId: string;
  codigoLegado: string;
  subsFallback: SubtareaPaso[];
}

/**
 * Subcomponente perezoso de subtareas inline (REQ-KANBAN-16).
 * Montado exclusivamente cuando `subtareasExpandidas === true` para mantener
 * 0 suscripciones `useLiveQuery` activas en tarjetas colapsadas.
 */
const SubtareasInlineLista: React.FC<SubtareasInlineListaProps> = memo(
  ({ tareaId, codigoLegado, subsFallback }) => {
    const subtareasInlineLive = useLiveQuery<SubtareaPaso[]>(async () => {
      const llaves = Array.from(new Set([tareaId, codigoLegado].filter(Boolean)));
      if (llaves.length === 0) return [];
      const whereClause = db.subtareas_pasos.where('id_padre_vinculado');
      return whereClause.anyOf(llaves).sortBy('numero_paso');
    }, [tareaId, codigoLegado]);

    const listaOrdenada = useMemo(
      () =>
        subtareasInlineLive ??
        [...subsFallback].sort((a, b) => (a.numero_paso || 0) - (b.numero_paso || 0)),
      [subtareasInlineLive, subsFallback]
    );

    const handleToggleSubtareaInline = async (sub: SubtareaPaso) => {
      triggerHaptic('light');
      const nuevoCompletado = !sub.completado;
      try {
        await db.subtareas_pasos.update(sub.id, {
          completado: nuevoCompletado,
          fecha_completado: nuevoCompletado ? new Date().toISOString() : undefined,
          updated_at: new Date().toISOString(),
          sync_status: 'pending'
        });
        void syncManager.syncPendingRecords().catch(() => {});
      } catch (err) {
        console.error(
          '[TarjetaTareaKanban] Error al actualizar subtarea inline:',
          import.meta.env.DEV ? err : err instanceof Error ? err.message : 'Error interno'
        );
      }
    };

    return (
      <motion.div
        key="inline-subtareas"
        initial={{ opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0, transition: { duration: DURATION_MICRO, ease: EASE_IOS } }}
        exit={{ opacity: 0, y: -4, transition: { duration: 0.11, ease: EASE_IOS_EXIT } }}
        onClick={(e) => e.stopPropagation()}
        className="pt-2 border-t border-slate-800/60 space-y-1 will-change-[transform,opacity]"
      >
        {listaOrdenada.map((sub, idx) => (
          <button
            key={sub.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleSubtareaInline(sub);
            }}
            className="min-h-[36px] w-full px-2 py-1 rounded-lg bg-[#040711]/60 hover:bg-slate-900/80 border border-slate-800/60 flex items-center gap-2 text-left transition-colors cursor-pointer active:scale-[0.99]"
          >
            <span
              className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                sub.completado
                  ? 'bg-emerald-500/20 border-emerald-500 text-emerald-400'
                  : 'border-slate-600 bg-slate-900/80 text-transparent'
              }`}
            >
              {sub.completado && <Check className="w-3 h-3" strokeWidth={2.25} aria-hidden="true" />}
            </span>
            <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
              #{idx + 1}
            </span>
            <span
              className={`text-xs leading-snug truncate ${
                sub.completado ? 'line-through text-slate-400' : 'text-slate-200'
              }`}
            >
              {sub.descripcion_paso}
            </span>
          </button>
        ))}
      </motion.div>
    );
  }
);

SubtareasInlineLista.displayName = 'SubtareasInlineLista';

const TarjetaTareaKanbanComponent: React.FC<TarjetaTareaKanbanProps> = ({
  tar,
  colId,
  isDragged,
  isHovered,
  isPredecesora,
  isSucesora,
  atenuar,
  predecesorasOcultas,
  sucesorasOcultas,
  subsTarea,
  nombreProyecto,
  nombreHito,
  costoGasto,
  tareasLookupMap,
  onDragStart,
  onDragEnd,
  onMouseEnter,
  onMouseLeave,
  onClick,
  onMoverTareaAEstado,
  onArchivarTarea,
  onEliminarTarea,
  onReprogramarFecha,
  bloqueoInfo,
  onEnfocarTareaBloqueante,
  onIrACalendario,
  onIrAHitoWBS,
  onIniciarPomodoro,
  pomodoroActivoEnEstaTarjeta = false,
  pomodoroEnEjecucion: _pomodoroEnEjecucion = false,
  onConvertirAHabito,
  onConvertirAIdea
}) => {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [subtareasExpandidas, setSubtareasExpandidas] = useState(false);
  const [sheetEstadoAbierto, setSheetEstadoAbierto] = useState(false);
  const [sheetAccionesAbierto, setSheetAccionesAbierto] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const swipeRecienteRef = useRef(false);

  useEffect(() => {
    if (!menuAbierto && !sheetEstadoAbierto && !sheetAccionesAbierto) return;
    const handleClickFuera = (e: MouseEvent) => {
      if (menuAbierto && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuAbierto(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (sheetAccionesAbierto) {
          setSheetAccionesAbierto(false);
        } else if (sheetEstadoAbierto) {
          setSheetEstadoAbierto(false);
        } else if (menuAbierto) {
          setMenuAbierto(false);
        }
      }
    };
    document.addEventListener('mousedown', handleClickFuera);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleClickFuera);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [menuAbierto, sheetEstadoAbierto, sheetAccionesAbierto]);

  // Subtareas y porcentaje de avance (alimentado por el LiveQuery consolidado del tablero)
  const totalSubs = subsTarea.length;
  const completadasSubs = useMemo(
    () => subsTarea.filter((s) => s.completado).length,
    [subsTarea]
  );
  const pctSubs = totalSubs > 0 ? Math.round((completadasSubs / totalSubs) * 100) : 0;

  const swipeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (swipeTimerRef.current !== null) {
        clearTimeout(swipeTimerRef.current);
        swipeTimerRef.current = null;
      }
    };
  }, []);

  const esPointerFino =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: fine)').matches;
  const habilitarSwipe =
    typeof window !== 'undefined' && (!esPointerFino || window.innerWidth < 768);

  const handleSwipeEnd = (_e: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!habilitarSwipe) return;
    if (info.offset.x > 72) {
      const siguiente = SIGUIENTE_ESTADO_LOGICO[colId];
      if (siguiente) {
        swipeRecienteRef.current = true;
        if (swipeTimerRef.current !== null) clearTimeout(swipeTimerRef.current);
        swipeTimerRef.current = setTimeout(() => {
          swipeTimerRef.current = null;
          swipeRecienteRef.current = false;
        }, 250);
        triggerHaptic('medium');
        onMoverTareaAEstado(tar, siguiente);
      }
    } else if (info.offset.x < -72) {
      swipeRecienteRef.current = true;
      if (swipeTimerRef.current !== null) clearTimeout(swipeTimerRef.current);
      swipeTimerRef.current = setTimeout(() => {
        swipeTimerRef.current = null;
        swipeRecienteRef.current = false;
      }, 250);
      triggerHaptic('light');
      setSheetAccionesAbierto(true);
    }
  };

  // Barra lateral absoluta de prioridad (ADN Visual TarjetaProyecto - REQ-UX-KANBAN-05)
  let barraPrioridad = 'bg-slate-500';
  const prioStr = String(tar.prioridad || tar.raw?.Prioridad_Eisenhower || '').toLowerCase();
  if (prioStr.includes('01') || prioStr.includes('p1') || prioStr.includes('alta') || prioStr.includes('urgente')) {
    barraPrioridad = 'bg-rose-500';
  } else if (prioStr.includes('02') || prioStr.includes('p2') || prioStr.includes('media')) {
    barraPrioridad = 'bg-amber-500';
  } else if (prioStr.includes('03') || prioStr.includes('p3') || prioStr.includes('baja')) {
    barraPrioridad = 'bg-sky-500';
  } else if (prioStr.includes('04') || prioStr.includes('p4')) {
    barraPrioridad = 'bg-slate-500';
  }

  // Vencimiento y fecha/hora programada
  const hoyIso = formatFechaIsoLocal(new Date());
  const fechaSoloIso = tar.fecha_programada ? tar.fecha_programada.split('T')[0] : '';
  const estaVencida = Boolean(
    fechaSoloIso &&
    fechaSoloIso < hoyIso &&
    tar.estado !== '04_Completado'
  );
  const esHoy = Boolean(
    fechaSoloIso &&
    fechaSoloIso === hoyIso &&
    tar.estado !== '04_Completado'
  );
  const horaInicioStr =
    typeof tar.raw?.hora_inicio === 'string' && tar.raw.hora_inicio.trim()
      ? tar.raw.hora_inicio.trim()
      : '';

  const formatFechaCorta = (fechaIso?: string) => {
    return formatearFechaDdMm(fechaIso, 'S/F');
  };

  const rawDep = tar.id_dependencia || tar.raw?.id_dependencia || tar.raw?.ID_Dependencia || tar.raw?.dependencia_tarea_id;
  const dependenciasResueltas = resolverDependenciasTarea(rawDep, tareasLookupMap);
  const costoTotalPen = costoGasto > 0 ? costoGasto : (tar.costo_real || Number(tar.raw?.costo_real_pen || tar.raw?.Costo_Real_PEN || 0));

  const renderIconoEnergia = () => {
    const eStr = String(tar.nivel_energia || '').toLowerCase();
    const tipoRaw = String(tar.raw?.Tipo_Tarea || tar.raw?.tipo_tarea || tar.raw?.tipo || '').toLowerCase();
    const esHabito = tar.codigo_legado.startsWith('ACT-') || tipoRaw.includes('habito') || tipoRaw.includes('rutina') || tipoRaw.includes('personal');
    const esEstudio = tipoRaw.includes('aprendizaje') || tipoRaw.includes('estudio') || /pmp|curso|tesis|cert/i.test(tar.nombre);

    if (esHabito) {
      return (
        <span title="Tipo: Personal / Hábito" className="inline-flex items-center text-pink-300 shrink-0">
          <HeartPulse className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    }
    if (esEstudio) {
      return (
        <span title="Tipo: Aprendizaje / Estudio" className="inline-flex items-center text-indigo-300 shrink-0">
          <GraduationCap className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    }
    if (eStr.includes('alta') || eStr.includes('deepwork') || eStr.includes('creativa') || eStr.includes('estrategica')) {
      return (
        <span title="Energía: Alta Cognitiva DeepWork" className="inline-flex items-center text-amber-300 shrink-0">
          <Zap className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    }
    if (eStr.includes('baja') || eStr.includes('automatica') || eStr.includes('mecanica') || eStr.includes('admin')) {
      return (
        <span title="Energía: Baja Mecánica" className="inline-flex items-center text-teal-400 shrink-0">
          <Coffee className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    }
    return (
      <span title="Energía: Media Operativa" className="inline-flex items-center text-sky-400 shrink-0">
        <Activity className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
      </span>
    );
  };

  return (
    <>
    <motion.div
      drag={habilitarSwipe ? 'x' : false}
      dragDirectionLock
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.2}
      onDragEnd={handleSwipeEnd}
      className="touch-pan-y [touch-action:pan-y]"
    >
    <div
      id={`kanban-card-${tar.codigo_legado}`}
      data-id-tarea={tar.codigo_legado}
      data-task-id={tar.id}
      draggable={esPointerFino}
      onDragStart={(e) => onDragStart(e, tar.id)}
      onDragEnd={onDragEnd}
      onMouseEnter={() => onMouseEnter(tar.codigo_legado)}
      onMouseLeave={onMouseLeave}
      onClick={() => {
        if (swipeRecienteRef.current) return;
        onClick(tar.id, tar.estado);
      }}
      className={`kanban-card shrink-0 portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-3.5 pl-4 space-y-2.5 transition-colors duration-200 relative group active:scale-[0.992] transform-gpu cursor-grab active:cursor-grabbing select-none text-xs ${
        menuAbierto ? 'overflow-visible z-30' : 'overflow-hidden'
      } touch-pan-y [touch-action:pan-y] ${
        isDragged
          ? 'opacity-40 scale-[0.98] border-sky-400/40 cursor-grabbing'
          : ''
      } ${
        atenuar ? 'kanban-card-atenuada opacity-55' : ''
      } ${
        isPredecesora ? 'kanban-card-predecesora' : ''
      } ${
        isSucesora ? 'kanban-card-sucesora' : ''
      }`}
    >
      {/* Barra lateral absoluta de prioridad (ADN Visual TarjetaProyecto) */}
      <div
        className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraPrioridad} pointer-events-none`}
      />

      {/* Badges de relación para dependencias al hacer hover */}
      {isPredecesora && (
        <div className="kanban-etiqueta-relacion flex items-center justify-between text-[10px] font-medium px-2 py-0.5 rounded-md bg-amber-500/12 text-amber-300 border border-amber-400/30 pointer-events-none">
          <span className="inline-flex items-center gap-1">
            <Zap className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Predecesora</span>
          </span>
          <span className="text-[9px] opacity-90 uppercase tracking-wider font-mono tabular-nums">{tar.codigo_legado}</span>
        </div>
      )}
      {isSucesora && (
        <div className="kanban-etiqueta-relacion flex items-center justify-between text-[10px] font-medium px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-300 border border-emerald-400/30 pointer-events-none">
          <span className="inline-flex items-center gap-1">
            <CornerDownRight className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Sucesora</span>
          </span>
          <span className="text-[9px] opacity-90 uppercase tracking-wider font-mono tabular-nums">{tar.codigo_legado}</span>
        </div>
      )}

      {/* Alerta discreta para Predecesoras o Sucesoras Ocultas por Filtro */}
      {isHovered && (predecesorasOcultas.length > 0 || sucesorasOcultas.length > 0) && (
        <div className="whitespace-normal bg-slate-950/90 text-slate-300 text-[10px] px-2 py-1 rounded-md border border-slate-800/80 pointer-events-none flex flex-col gap-0.5">
          {predecesorasOcultas.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3 text-amber-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Predecesora [{predecesorasOcultas.join(', ')}] oculta por filtros</span>
            </span>
          )}
          {sucesorasOcultas.length > 0 && (
            <span className="inline-flex items-center gap-1">
              <span>Sucesora [{sucesorasOcultas.join(', ')}] oculta por filtros</span>
            </span>
          )}
        </div>
      )}

      {/* NIVEL 1 — Cabecera Meta (Pill Violeta + Ruta WBS + Acciones) */}
      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
        <div
          className="flex items-center gap-1.5 min-w-0 flex-1"
          title={`${tar.codigo_legado} · ${nombreProyecto} · ${nombreHito}`}
        >
          <span className="text-[10px] font-mono tabular-nums font-bold bg-violet-500/15 text-violet-300 px-1.5 py-0.5 rounded border border-violet-500/30 shrink-0">
            {tar.codigo_legado}
          </span>
          <span className="text-[11px] text-slate-400 truncate">
            {nombreProyecto} · {nombreHito}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {renderIconoEnergia()}

          <BadgeNotasVinculadas
            codigo={tar.codigo_legado}
            tipo="TAREA"
            tituloEntidad={tar.nombre}
          />

          {/* Menú contextual táctil (REQ-KANBAN-03) */}
          <div ref={menuRef} className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuAbierto((prev) => !prev);
              }}
              aria-expanded={menuAbierto}
              aria-haspopup="menu"
              aria-label="Más acciones de la tarea"
              title="Acciones de la tarea"
              className={`min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] rounded-lg flex items-center justify-center transition-colors active:scale-95 cursor-pointer ${
                menuAbierto
                  ? 'bg-sky-950/40 text-sky-300'
                  : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100'
              }`}
            >
              <MoreHorizontal className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {menuAbierto && (
              <div
                role="menu"
                aria-label="Acciones de tarea"
                onClick={(e) => e.stopPropagation()}
                className="motion-ios-popover absolute right-0 top-[calc(100%+4px)] min-w-[164px] p-1 rounded-xl bg-[#0D1526] border border-slate-800/60 shadow-xl z-40 space-y-0.5"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuAbierto(false);
                    triggerHaptic('light');
                    setSheetEstadoAbierto(true);
                  }}
                  className="min-h-[40px] w-full px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-sky-300 hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Cambiar estado</span>
                </button>
                {tar.estado !== '04_Completado' && (onConvertirAHabito || onConvertirAIdea) && (
                  <>
                    <div className="border-t border-slate-800/60 my-1" role="separator" />
                    {onConvertirAHabito && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuAbierto(false);
                          onConvertirAHabito(tar);
                        }}
                        className="min-h-[40px] w-full px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-emerald-300 hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Repeat className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>Convertir en Hábito</span>
                      </button>
                    )}
                    {onConvertirAIdea && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuAbierto(false);
                          onConvertirAIdea(tar);
                        }}
                        className="min-h-[40px] w-full px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-amber-300 hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <Lightbulb className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span>Devolver a Idea</span>
                      </button>
                    )}
                    <div className="border-t border-slate-800/60 my-1" role="separator" />
                  </>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuAbierto(false);
                    onArchivarTarea(tar);
                  }}
                  className="min-h-[40px] w-full px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-amber-300 hover:bg-slate-800/70 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Archive className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Archivar tarea</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuAbierto(false);
                    onEliminarTarea(tar.id, tar.nombre);
                  }}
                  className="min-h-[40px] w-full px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-rose-400 hover:bg-rose-500/10 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Eliminar tarea</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* NIVEL 2 — Título Protagonista */}
      <h4
        className={`text-[13.5px] font-bold leading-snug break-words cursor-pointer transition-colors ${
          tar.estado === '04_Completado'
            ? 'line-through text-slate-400'
            : 'text-slate-100 hover:text-sky-300'
        }`}
        title={tar.nombre}
      >
        {tar.nombre}
      </h4>

      {/* NIVEL 3 — Pie de Metadatos con Chips Oscuros Definidos */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-800/80">
        {/* Chip Fecha / Hora programada (clicable hacia Calendario Interno — REQ-KANBAN-07) */}
        {tar.fecha_programada && onIrACalendario ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              onIrACalendario(tar.fecha_programada!, tar.id);
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono tabular-nums transition cursor-pointer active:scale-95 ${
              estaVencida
                ? 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/30 text-rose-400 font-medium'
                : esHoy
                ? 'bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/30 text-sky-300 font-medium'
                : 'bg-slate-900/60 hover:bg-sky-500/10 border-slate-800/60 hover:border-sky-500/35 text-slate-300 hover:text-sky-200'
            }`}
            title={`Ver en Calendario · ${formatearFechaDdMmYyyy(tar.fecha_programada)}${horaInicioStr ? ` · ${horaInicioStr}` : ''}`}
          >
            <Calendar
              className={`w-3 h-3 shrink-0 ${
                estaVencida ? 'text-rose-400' : esHoy ? 'text-sky-300' : 'text-slate-400'
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              {formatFechaCorta(tar.fecha_programada)}
              {horaInicioStr ? ` ${horaInicioStr}` : ''}
            </span>
          </button>
        ) : (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono tabular-nums ${
              estaVencida
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-400 font-medium'
                : esHoy
                ? 'bg-sky-500/10 border-sky-500/30 text-sky-300 font-medium'
                : 'bg-slate-900/60 border-slate-800/60 text-slate-300'
            }`}
            title={
              tar.fecha_programada
                ? `${estaVencida ? 'Vencida' : esHoy ? 'Hoy' : 'Programada'}: ${formatearFechaDdMmYyyy(tar.fecha_programada)}${horaInicioStr ? ` · ${horaInicioStr}` : ''}`
                : 'Sin fecha límite'
            }
          >
            <Calendar
              className={`w-3 h-3 shrink-0 ${
                estaVencida ? 'text-rose-400' : esHoy ? 'text-sky-300' : 'text-slate-400'
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>
              {formatFechaCorta(tar.fecha_programada)}
              {horaInicioStr ? ` ${horaInicioStr}` : ''}
            </span>
          </span>
        )}

        {/* Micro-chip clicable Hito WBS hacia Detalle 360° (REQ-KANBAN-07) */}
        {tar.hito_codigo && tar.proyecto_codigo && onIrAHitoWBS && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              onIrAHitoWBS(tar.proyecto_codigo, tar.hito_codigo!);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-500/10 hover:bg-violet-500/20 border border-violet-500/30 text-[11px] font-mono tabular-nums text-violet-300 cursor-pointer active:scale-95 transition"
            title={`Ir al nodo WBS en Detalle 360° (${tar.hito_codigo} · ${nombreHito})`}
          >
            <Milestone className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{tar.hito_codigo}</span>
          </button>
        )}

        {/* Chip de acceso directo a Google Calendar */}
        {(tar.raw?.agendado_calendar === 'Sí' || tar.raw?.id_evento_calendar) && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const { estado: _st, ...rawSinEstado } = (tar.raw || {}) as Record<string, unknown>;
              abrirGoogleCalendarActividad({
                ...rawSinEstado,
                id: tar.id,
                codigo_legado: tar.codigo_legado,
                nombre_actividad: tar.nombre,
                fecha_programada: tar.fecha_programada,
                hora_inicio: horaInicioStr || '09:00',
                duracion_horas: tar.horas_estimadas || 1,
                categoria_vida: 'LABORAL_HONORARIO',
                tipo_compromiso: 'PUNTUAL'
              });
            }}
            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 transition-colors cursor-pointer"
            title="Agendado en Google Calendar (clic para abrir)"
            aria-label="Abrir en Google Calendar"
          >
            <CalendarCheck2 className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}

        {/* Chip Horas reales / estimadas */}
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/60 border border-slate-800/60 text-[11px] font-mono tabular-nums text-slate-300"
          title={`Tiempo real / estimado: ${tar.horas_reales ?? 0}h / ${tar.horas_estimadas ?? 0}h`}
        >
          <Clock className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>{tar.horas_reales ?? 0}/{tar.horas_estimadas ?? 0}h</span>
        </span>

        {/* Chip Progreso de Subtareas + expansión inline (REQ-KANBAN-05) */}
        {totalSubs > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              setSubtareasExpandidas((prev) => !prev);
            }}
            aria-expanded={subtareasExpandidas}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-mono tabular-nums transition-colors cursor-pointer active:scale-95 ${
              subtareasExpandidas
                ? 'bg-sky-950/40 border-sky-500/40 text-sky-200'
                : 'bg-slate-900/60 border-slate-800/60 hover:border-sky-500/35 text-slate-300'
            }`}
            title={`Subtareas completadas: ${completadasSubs}/${totalSubs} (${pctSubs}%) — Clic para expandir`}
          >
            <CheckSquare
              className={`w-3 h-3 shrink-0 ${completadasSubs === totalSubs ? 'text-emerald-400' : 'text-sky-400'}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{completadasSubs}/{totalSubs}</span>
            <span className="w-7 h-1 rounded-full bg-slate-800/80 overflow-hidden inline-block shrink-0">
              <span
                className="block h-full rounded-full bg-emerald-400 transition-[width] duration-300"
                style={{ width: `${pctSubs}%` }}
              />
            </span>
            <ChevronDown
              className={`w-3 h-3 text-slate-400 shrink-0 transition-transform duration-150 ${
                subtareasExpandidas ? 'rotate-180 text-sky-300' : ''
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
        )}

        {/* Badge Persistente de Bloqueo de Dependencia (sin depender de hover — REQ-KANBAN-06) */}
        {bloqueoInfo?.bloqueada && tar.estado !== '04_Completado' && bloqueoInfo.predecesorasBloqueantes.length > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              onEnfocarTareaBloqueante?.(bloqueoInfo.predecesorasBloqueantes[0].id);
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-mono tabular-nums max-w-full cursor-pointer active:scale-95 transition ${
              bloqueoInfo.predecesoraVencida
                ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300'
                : 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300'
            }`}
            title={`Bloqueada por ${bloqueoInfo.predecesorasBloqueantes.map((p) => `${p.codigo} (${p.nombre})`).join(', ')} — Clic para abrir`}
          >
            {bloqueoInfo.predecesoraVencida ? (
              <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            <span className="truncate">
              Bloqueada · {bloqueoInfo.predecesorasBloqueantes[0].codigo}
              {bloqueoInfo.predecesorasBloqueantes.length > 1
                ? ` +${bloqueoInfo.predecesorasBloqueantes.length - 1}`
                : ''}
            </span>
          </button>
        ) : (
          /* Chips Dependencias / Bloqueos (Req) cuando no hay bloqueo activo pendiente */
          dependenciasResueltas.map((dep) => (
            <span
              key={dep.codigo}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] font-mono tabular-nums text-amber-300 max-w-full"
              title={`Requiere: ${dep.codigo} · ${dep.nombre}`}
            >
              <Lock className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="truncate">Req {dep.codigo}</span>
            </span>
          ))
        )}

        {/* Chip Presupuesto / Costo S/ */}
        {costoTotalPen > 0 && (
          <span
            className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-mono tabular-nums text-emerald-300"
            title={`Costo / presupuesto vinculado: S/ ${costoTotalPen.toFixed(2)}`}
          >
            S/ {costoTotalPen.toFixed(2)}
          </span>
        )}
      </div>

      {/* Checklist Inline de Subtareas Expandible (REQ-KANBAN-05 / REQ-KANBAN-16 perezoso) */}
      <AnimatePresence initial={false}>
        {subtareasExpandidas && totalSubs > 0 && (
          <SubtareasInlineLista
            tareaId={tar.id}
            codigoLegado={tar.codigo_legado}
            subsFallback={subsTarea}
          />
        )}
      </AnimatePresence>

      {/* Micro-Botonera Táctica de Estado (Preservada 100%, contraste Cobalt oscuro) */}
      <div className="pt-2 border-t border-slate-800/80" onClick={(e) => e.stopPropagation()}>
        {colId === '01_Backlog' && (
          <button
            type="button"
            onClick={() => onMoverTareaAEstado(tar, '02_Por_Hacer')}
            className="w-full min-h-[36px] md:min-h-[28px] md:h-7 px-2.5 rounded-lg bg-[#040711]/50 hover:bg-sky-500/15 border border-slate-800/80 hover:border-sky-500/40 text-slate-200 hover:text-sky-300 font-sans text-xs md:text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
            title="Mover a Por Hacer"
          >
            <span>Por Hacer</span>
            <ArrowRight className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          </button>
        )}

        {colId === '02_Por_Hacer' && (
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => onMoverTareaAEstado(tar, '01_Backlog')}
              className="w-9 h-9 md:w-7 md:h-7 shrink-0 rounded-lg bg-[#040711]/50 hover:bg-slate-800/70 border border-slate-800/80 hover:border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              title="Retroceder a Backlog"
              aria-label="Retroceder a Backlog"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onMoverTareaAEstado(tar, '03_En_Proceso')}
              className="flex-1 min-h-[36px] md:min-h-[28px] md:h-7 px-2.5 rounded-lg bg-[#040711]/50 hover:bg-amber-500/15 border border-slate-800/80 hover:border-amber-500/40 text-slate-200 hover:text-amber-300 font-sans text-xs md:text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              title="Iniciar tarea (Mover a En Proceso)"
            >
              <span>Iniciar</span>
              <Zap className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>
            {onIniciarPomodoro && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onIniciarPomodoro(tar);
                }}
                className={`min-h-[36px] md:min-h-[28px] px-2.5 md:px-2 rounded-lg border font-sans text-[11px] font-medium inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                  pomodoroActivoEnEstaTarjeta
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    : 'bg-[#040711]/50 hover:bg-sky-500/15 border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-300'
                }`}
                title={pomodoroActivoEnEstaTarjeta ? 'Pomodoro en foco' : 'Iniciar Pomodoro y pasar a En Proceso'}
                aria-label={pomodoroActivoEnEstaTarjeta ? 'En foco' : 'Iniciar Pomodoro'}
              >
                {pomodoroActivoEnEstaTarjeta ? (
                  <>
                    <Timer className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>En foco</span>
                  </>
                ) : (
                  <Play className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        )}

        {colId === '03_En_Proceso' && (
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => onMoverTareaAEstado(tar, '02_Por_Hacer')}
              className="w-9 h-9 md:w-7 md:h-7 shrink-0 rounded-lg bg-[#040711]/50 hover:bg-slate-800/70 border border-slate-800/80 hover:border-slate-700 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              title="Retroceder a Por Hacer"
              aria-label="Retroceder a Por Hacer"
            >
              <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            {onIniciarPomodoro && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onIniciarPomodoro(tar);
                }}
                className={`min-h-[36px] md:min-h-[28px] px-2.5 md:px-2 rounded-lg border font-sans text-[11px] font-medium inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60 ${
                  pomodoroActivoEnEstaTarjeta
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    : 'bg-[#040711]/50 hover:bg-sky-500/15 border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-300'
                }`}
                title={pomodoroActivoEnEstaTarjeta ? 'Pomodoro en foco' : 'Iniciar bloque Pomodoro'}
                aria-label={pomodoroActivoEnEstaTarjeta ? 'En foco' : 'Iniciar Pomodoro'}
              >
                {pomodoroActivoEnEstaTarjeta ? (
                  <>
                    <Timer className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>En foco</span>
                  </>
                ) : (
                  <Play className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onMoverTareaAEstado(tar, '04_Completado')}
              className="flex-1 min-h-[36px] md:min-h-[28px] md:h-7 px-2.5 rounded-lg bg-[#040711]/50 hover:bg-emerald-500/15 border border-slate-800/80 hover:border-emerald-500/40 text-slate-200 hover:text-emerald-300 font-sans text-xs md:text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
              title="Finalizar tarea (Mover a Completado)"
            >
              <span>Completar</span>
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}

        {colId === '04_Completado' && (
          <button
            type="button"
            onClick={() => onMoverTareaAEstado(tar, '03_En_Proceso')}
            className="w-full min-h-[36px] md:min-h-[28px] md:h-7 px-2.5 rounded-lg bg-[#040711]/50 hover:bg-amber-500/10 border border-slate-800/80 hover:border-amber-500/40 text-slate-300 hover:text-amber-300 font-sans text-xs md:text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.98] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
            title="Reabrir tarea a En Proceso"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Reabrir</span>
          </button>
        )}
      </div>
    </div>
    </motion.div>

    {/* Bottom Sheet: Salto Directo de Estado (REQ-KANBAN-05 / REQ-FLUIDEZ-02) */}
    <ModalMotionShell
      isOpen={sheetEstadoAbierto}
      onClose={() => setSheetEstadoAbierto(false)}
      variant="sheet"
      ariaLabel="Cambiar estado de la tarea"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border-t sm:border border-slate-800/60 shadow-cobalt-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3 text-slate-100"
    >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="font-mono tabular-nums text-[10px] text-sky-300 font-bold">
                {tar.codigo_legado}
              </span>
              <h3 className="text-sm font-semibold text-slate-100 truncate">Cambiar estado</h3>
            </div>
            <button
              type="button"
              onClick={() => setSheetEstadoAbierto(false)}
              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 flex items-center justify-center cursor-pointer"
              aria-label="Cerrar selector de estado"
            >
              <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-1.5">
            {ESTADOS_SALTO_RAPIDO.map((opt) => {
              const actual = colId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSheetEstadoAbierto(false);
                    if (!actual) {
                      onMoverTareaAEstado(tar, opt.id);
                    }
                  }}
                  className={`min-h-[44px] w-full px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer active:scale-[0.99] transition ${
                    actual
                      ? 'bg-sky-950/40 border-sky-500/40 text-sky-200'
                      : 'bg-[#040711]/50 border-slate-800/60 hover:border-slate-700 text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {opt.id === '01_Backlog' && <Layers className={`w-4 h-4 ${opt.colorClass}`} strokeWidth={1.75} aria-hidden="true" />}
                    {opt.id === '02_Por_Hacer' && <CircleDot className={`w-4 h-4 ${opt.colorClass}`} strokeWidth={1.75} aria-hidden="true" />}
                    {opt.id === '03_En_Proceso' && <Zap className={`w-4 h-4 ${opt.colorClass}`} strokeWidth={1.75} aria-hidden="true" />}
                    {opt.id === '04_Completado' && <CheckCircle2 className={`w-4 h-4 ${opt.colorClass}`} strokeWidth={1.75} aria-hidden="true" />}
                    <span>{opt.label}</span>
                  </span>
                  {actual && <Check className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={2} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
    </ModalMotionShell>

    {/* Bottom Sheet: Acciones Rápidas (Swipe Izquierda <768px — REQ-KANBAN-05 / REQ-FLUIDEZ-02) */}
    <ModalMotionShell
      isOpen={sheetAccionesAbierto}
      onClose={() => setSheetAccionesAbierto(false)}
      variant="sheet"
      ariaLabel="Acciones rápidas de tarea"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border-t sm:border border-slate-800/60 shadow-cobalt-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-4 text-slate-100"
    >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="font-mono tabular-nums text-[10px] text-sky-300 font-bold">
                {tar.codigo_legado}
              </span>
              <h3 className="text-sm font-semibold text-slate-100 truncate">{tar.nombre}</h3>
            </div>
            <button
              type="button"
              onClick={() => setSheetAccionesAbierto(false)}
              className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 flex items-center justify-center cursor-pointer"
              aria-label="Cerrar acciones rápidas"
            >
              <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          {/* Iniciar Pomodoro (REQ-KANBAN-08) */}
          {tar.estado !== '04_Completado' && onIniciarPomodoro && (
            <button
              type="button"
              onClick={() => {
                setSheetAccionesAbierto(false);
                onIniciarPomodoro(tar);
              }}
              className={`min-h-[44px] w-full px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition ${
                pomodoroActivoEnEstaTarjeta
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                  : 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-500/35 text-sky-200'
              }`}
            >
              {pomodoroActivoEnEstaTarjeta ? (
                <>
                  <Timer className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>En foco</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Iniciar Pomodoro</span>
                </>
              )}
            </button>
          )}

          {/* Reprogramar rápido */}
          {onReprogramarFecha && (
            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                <span>Reprogramar</span>
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { label: 'Hoy', dias: 0 },
                    { label: 'Mañana', dias: 1 },
                    { label: '+1 sem', dias: 7 }
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSheetAccionesAbierto(false);
                      onReprogramarFecha(tar.id, calcularFechaDesplazadaIso(item.dias));
                    }}
                    className="min-h-[44px] px-2 rounded-xl bg-[#040711]/60 hover:bg-sky-500/15 border border-slate-800/70 hover:border-sky-500/40 text-xs font-semibold text-slate-200 hover:text-sky-200 cursor-pointer active:scale-95 transition"
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Cambiar estado */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
              <ArrowRightLeft className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
              <span>Cambiar estado</span>
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {ESTADOS_SALTO_RAPIDO.map((opt) => {
                const actual = colId === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setSheetAccionesAbierto(false);
                      if (!actual) {
                        onMoverTareaAEstado(tar, opt.id);
                      }
                    }}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition ${
                      actual
                        ? 'bg-sky-950/40 border-sky-500/40 text-sky-200'
                        : 'bg-[#040711]/60 border-slate-800/70 hover:border-slate-700 text-slate-200'
                    }`}
                  >
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Archivar */}
          <div className="pt-2 border-t border-slate-800/60">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setSheetAccionesAbierto(false);
                onArchivarTarea(tar);
              }}
              className="min-h-[44px] w-full px-3 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition"
            >
              <Archive className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>Archivar tarea</span>
            </button>
          </div>
    </ModalMotionShell>
    </>
  );
};

export const TarjetaTareaKanban = memo(TarjetaTareaKanbanComponent);

