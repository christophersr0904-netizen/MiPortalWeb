/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarEventPopover.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FEAT-CAL-01 (Popover Ligero de Acción Rápida + Pomodoro)
 * ============================================================================
 */

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  DURATION_MICRO,
  EASE_IOS,
  EASE_IOS_EXIT,
  SPRING_IOS_TIGHT
} from '../../constants/motionPresets';
import {
  X,
  Clock,
  Calendar,
  Play,
  CheckCircle2,
  Circle,
  ExternalLink,
  CalendarCheck,
  MapPin,
  Video,
  Inbox,
  CheckSquare,
  Activity,
  Flame,
  Flag,
  TrendingDown,
  TrendingUp,
  ArrowRight,
  CalendarPlus,
  Sparkles,
  FileText,
  Pencil,
  Trash2,
  ChevronDown,
  Moon,
  AlertTriangle
} from 'lucide-react';
import type { CalendarEntityType, CalendarEventItem } from '../../hooks/useCalendarEngine';
import { esUrlHttpsSegura } from '../../utils/calendarConfigHelpers';
import type { PayloadActualizarEventoExternoGCal } from '../../services/calendarSyncService';
import type { SiestaRecord, TipoEntidadVinculable } from '../../types';
import {
  detectarSolapamientoConSueno,
  type FranjaSuenoCalendario
} from '../../utils/calendarSuenoHelpers';
import { abrirModalControlSueno } from '../../utils/suenoUiHelpers';
import { BadgeNotasVinculadas } from '../Notas/BadgeNotasVinculadas';
import { SeccionNotasVinculadasModal } from '../Notas/SeccionNotasVinculadasModal';
import type { HuecoLibreDia } from '../../utils/calendarHuecosHelpers';
import {
  calcularFechaManana,
  encontrarProximoHuecoParaDuracion,
  sumarUnaHoraBloque
} from '../../utils/calendarReprogramacionHelpers';
import { triggerHaptic } from '../../utils/haptics';
import {
  CALENDAR_ENTITY_STYLES,
  formatearFechaCortaEs,
  resolverBordeEstadoEvento
} from './calendarStyles';

function renderIconoEntidadPopover(entidad: CalendarEntityType, colorClass: string) {
  const cls = `w-3.5 h-3.5 shrink-0 ${colorClass}`;
  switch (entidad) {
    case 'tarea':
      return <CheckSquare className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'actividad':
      return <Activity className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'habito':
      return <Flame className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'hito':
      return <Flag className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'gasto':
      return <TrendingDown className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'ingreso':
      return <TrendingUp className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'externo_gcal':
      return <Calendar className={cls} strokeWidth={1.75} aria-hidden="true" />;
    case 'sueno':
      return <Moon className={cls} strokeWidth={1.75} aria-hidden="true" />;
  }
}

export interface PopoverAnchorPosition {
  x: number;
  y: number;
}

interface CalendarEventPopoverProps {
  evento: CalendarEventItem | null;
  anchor: PopoverAnchorPosition | null;
  onClose: () => void;
  onIniciarPomodoro: (evento: CalendarEventItem) => void;
  onToggleCompletar: (evento: CalendarEventItem) => void;
  onVerEditar: (evento: CalendarEventItem) => void;
  onDevolverABacklog?: (evento: CalendarEventItem) => void;
  onReprogramarRapido?: (
    evento: CalendarEventItem,
    nuevaFecha: string,
    nuevaHoraInicio: string
  ) => void;
  onEditarEventoGCal?: (
    eventId: string,
    payload: PayloadActualizarEventoExternoGCal
  ) => Promise<boolean>;
  onEliminarEventoGCal?: (eventId: string) => Promise<boolean>;
  onCrearNotaReunionGCal?: (evento: CalendarEventItem) => Promise<void>;
  onConvertirGCalEnTarea?: (evento: CalendarEventItem) => Promise<void>;
  huecosLibresDia?: readonly HuecoLibreDia[];
  franjasSuenoPorFecha?: Record<string, FranjaSuenoCalendario[]>;
  siestasPorFecha?: Record<string, SiestaRecord[]>;
  procesandoCompletado?: boolean;
}

export const CalendarEventPopover: React.FC<CalendarEventPopoverProps> = ({
  evento,
  anchor,
  onClose,
  onIniciarPomodoro,
  onToggleCompletar,
  onVerEditar,
  onDevolverABacklog,
  onReprogramarRapido,
  onEditarEventoGCal,
  onEliminarEventoGCal,
  onCrearNotaReunionGCal,
  onConvertirGCalEnTarea,
  huecosLibresDia = [],
  franjasSuenoPorFecha,
  siestasPorFecha,
  procesandoCompletado = false
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [esMovil, setEsMovil] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [mostrarSelectorHora, setMostrarSelectorHora] = useState(false);
  const [fechaManual, setFechaManual] = useState('');
  const [horaManual, setHoraManual] = useState('09:00');
  const [editandoGcal, setEditandoGcal] = useState(false);
  const [confirmandoEliminarGcal, setConfirmandoEliminarGcal] = useState(false);
  const [procesandoGcal, setProcesandoGcal] = useState(false);
  const [gcalTituloEdit, setGcalTituloEdit] = useState('');
  const [gcalFechaEdit, setGcalFechaEdit] = useState('');
  const [gcalHoraEdit, setGcalHoraEdit] = useState('09:00');
  const [gcalDuracionEdit, setGcalDuracionEdit] = useState(60);
  const [gcalUbicacionEdit, setGcalUbicacionEdit] = useState('');
  const [notasExpandido, setNotasExpandido] = useState(false);

  useEffect(() => {
    setMostrarSelectorHora(false);
    setEditandoGcal(false);
    setConfirmandoEliminarGcal(false);
    setProcesandoGcal(false);
    setNotasExpandido(false);
    if (evento) {
      setFechaManual(evento.fecha);
      setHoraManual(evento.horaInicio || '09:00');
      setGcalTituloEdit(evento.titulo);
      setGcalFechaEdit(evento.fecha);
      setGcalHoraEdit(evento.horaInicio || '09:00');
      setGcalDuracionEdit(evento.duracionMinutos ?? 60);
      setGcalUbicacionEdit(
        evento.rawRef.kind === 'externo_gcal' ? evento.rawRef.record.location || '' : ''
      );
    }
  }, [evento]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const actualizar = () => setEsMovil(mq.matches);
    actualizar();
    mq.addEventListener('change', actualizar);
    return () => mq.removeEventListener('change', actualizar);
  }, []);

  useEffect(() => {
    if (!evento) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (esMovil) return;
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest?.('[role="dialog"], [data-portal-popover="true"]')) {
        if (!popoverRef.current?.contains(targetEl)) return;
      }
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [evento, onClose, esMovil]);

  const activo = Boolean(evento && anchor);
  const estilo = evento ? CALENDAR_ENTITY_STYLES[evento.entidad] : CALENDAR_ENTITY_STYLES.tarea;
  const bordeIzq = evento ? resolverBordeEstadoEvento(evento) : '';
  const soportaPomodoro = Boolean(
    evento &&
      (evento.entidad === 'tarea' ||
        evento.entidad === 'actividad' ||
        evento.entidad === 'habito')
  );
  const esReprogramable = Boolean(
    evento &&
      onReprogramarRapido &&
      (evento.rawRef.kind === 'tarea' ||
        evento.rawRef.kind === 'actividad' ||
        evento.rawRef.kind === 'habito' ||
        evento.rawRef.kind === 'gasto' ||
        evento.rawRef.kind === 'ingreso' ||
        evento.rawRef.kind === 'externo_gcal')
  );
  const proximoHuecoLibre =
    evento && !evento.allDay && huecosLibresDia.length > 0
      ? encontrarProximoHuecoParaDuracion(
          huecosLibresDia,
          evento.duracionMinutos ?? 60
        )
      : null;

  // Clamp seguro dentro del viewport para evitar desbordes
  const width = 304;
  const estHeight = 220;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

  const left = anchor ? Math.max(12, Math.min(anchor.x, vw - width - 12)) : 12;
  const top = anchor
    ? anchor.y + estHeight + 16 > vh
      ? Math.max(12, anchor.y - estHeight - 10)
      : Math.max(12, anchor.y + 8)
    : 12;

  const estadoLegible = evento
    ? evento.completado
      ? 'Completado'
      : (evento.estado || 'Pendiente').replace(/^\d+_/, '').replace(/_/g, ' ')
    : '';

  const resolverVinculoNota = (
    ev: CalendarEventItem | null
  ): { codigo: string; tipo: TipoEntidadVinculable } | null => {
    if (!ev || ev.rawRef.kind === 'tarjeta_tc') return null;
    if (ev.rawRef.kind === 'externo_gcal') {
      return { codigo: `GCAL:${ev.sourceId}`, tipo: 'EVENTO_GCAL' };
    }
    const codigo = (ev.codigoLegado || '').trim();
    if (!codigo) return null;
    switch (ev.rawRef.kind) {
      case 'tarea':
        return { codigo, tipo: 'TAREA' };
      case 'actividad':
        return { codigo, tipo: 'ACTIVIDAD' };
      case 'habito':
        return { codigo, tipo: 'HABITO' };
      case 'hito':
      case 'hito_plan':
        return { codigo, tipo: 'HITO' };
      case 'meta_plan':
        return { codigo, tipo: 'META' };
      case 'gasto':
        return { codigo, tipo: 'GASTO' };
      case 'ingreso':
        return { codigo, tipo: 'INGRESO' };
      case 'cuota':
        return { codigo, tipo: 'CUOTA' };
      default:
        return null;
    }
  };

  const vinculoNota = resolverVinculoNota(evento);

  const solapamientoSueno =
    evento &&
    !evento.allDay &&
    (evento.entidad === 'tarea' || evento.entidad === 'actividad' || evento.entidad === 'habito') &&
    evento.horaInicio &&
    evento.horaFin
      ? detectarSolapamientoConSueno(
          evento.horaInicio,
          evento.horaFin,
          franjasSuenoPorFecha?.[evento.fecha] ?? [],
          siestasPorFecha?.[evento.fecha] ?? []
        )
      : null;

  return (
    <AnimatePresence>
      {activo && evento && (
        <>
          {esMovil && (
            <motion.div
              key="cal-event-sheet-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { duration: 0.16, ease: EASE_IOS } }}
              exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
              onClick={onClose}
              aria-hidden="true"
              className="fixed inset-0 z-[10001] bg-slate-950/70"
            />
          )}
          <motion.div
            key={`cal-event-popover-${evento.id}`}
            ref={popoverRef}
            role="dialog"
            aria-modal={esMovil ? 'true' : undefined}
            aria-label={`Detalle de ${evento.titulo}`}
            drag={esMovil ? 'y' : false}
            dragConstraints={{ top: 0 }}
            dragElastic={0.2}
            onDragEnd={(_, info) => {
              if (esMovil && (info.offset.y > 90 || info.velocity.y > 400)) {
                onClose();
              }
            }}
            initial={esMovil ? { opacity: 0, y: '100%' } : { opacity: 0, scale: 0.97, y: 4 }}
            animate={
              esMovil
                ? { opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }
                : {
                    opacity: 1,
                    scale: 1,
                    y: 0,
                    transition: { duration: DURATION_MICRO, ease: EASE_IOS }
                  }
            }
            exit={
              esMovil
                ? { opacity: 0, y: '100%', transition: { duration: 0.16, ease: EASE_IOS_EXIT } }
                : {
                    opacity: 0,
                    scale: 0.97,
                    y: 3,
                    transition: { duration: 0.11, ease: EASE_IOS_EXIT }
                  }
            }
            style={esMovil ? undefined : { top, left, width }}
            className={
              esMovil
                ? `fixed inset-x-0 bottom-0 z-[10002] rounded-t-2xl bg-[#0D1526] border-t border-slate-800/80 border-l-[3px] ${bordeIzq} shadow-cobalt-3 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] max-h-[85dvh] overflow-y-auto text-slate-200 select-none transform-gpu will-change-[transform,opacity]`
                : `fixed z-[10002] bg-[#0D1526] border border-slate-800/80 border-l-[3px] ${bordeIzq} rounded-xl shadow-cobalt-3 p-3.5 text-slate-200 select-none transform-gpu will-change-[transform,opacity]`
            }
          >
            {esMovil && (
              <div
                aria-hidden="true"
                className="w-10 h-1 rounded-full bg-slate-700/80 mx-auto mb-3 shrink-0"
              />
            )}
      {/* Cabecera: Micro-badge editorial de entidad + Código + Cerrar */}
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300 shrink-0">
            {renderIconoEntidadPopover(evento.entidad, estilo.iconColorClass)}
            <span>{estilo.shortLabel}</span>
          </span>
          {evento.codigoLegado && (
            <>
              <span className="text-slate-600 text-[10px]">·</span>
              <span className="font-mono tabular-nums text-[10px] text-slate-400 truncate">
                {evento.codigoLegado}
              </span>
            </>
          )}
          {evento.agendadoCalendar && (
            <span
              className="text-sky-400 shrink-0"
              title="Sincronizado con Google Calendar"
            >
              <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
          )}
          {vinculoNota && (
            <BadgeNotasVinculadas
              codigo={vinculoNota.codigo}
              tipo={vinculoNota.tipo}
              tituloEntidad={evento.titulo}
            />
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          aria-label="Cerrar detalle"
          title="Cerrar (Esc)"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {/* Título y subtítulo */}
      <h4
        className={`text-sm font-semibold leading-snug tracking-tight mb-1 ${
          evento.completado ? 'line-through text-slate-400' : 'text-slate-100'
        }`}
      >
        {evento.titulo}
      </h4>

      {evento.subtitulo && (
        <p className="text-[11px] text-slate-400 mb-2.5 truncate">
          {evento.subtitulo}
        </p>
      )}

      {/* Metadatos de Fecha, Horario y Estado */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-400 pb-3 mb-3 border-b border-white/[0.06]">
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {formatearFechaCortaEs(evento.fecha)}
        </span>
        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
          <Clock className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {evento.allDay
            ? 'Todo el día'
            : `${evento.horaInicio || '--:--'} – ${evento.horaFin || '--:--'}`}
        </span>
        <span
          className={`ml-auto px-1.5 py-0.5 rounded text-[10px] font-mono ${
            evento.completado
              ? 'bg-emerald-500/15 text-emerald-300'
              : 'bg-white/[0.05] text-slate-300'
          }`}
        >
          {estadoLegible}
        </span>
      </div>

      {/* Acciones Rápidas (Bidireccional para externo_gcal vs Acciones PMO Jerarquizadas) */}
      {evento.rawRef.kind === 'externo_gcal' ? (
        <div className="flex flex-col gap-2">
          {evento.rawRef.record.location && !editandoGcal && (
            <div className="flex items-start gap-1.5 text-[11px] text-slate-300 bg-white/[0.03] border border-white/[0.06] rounded-lg px-2.5 py-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
              <span className="break-words leading-snug">{evento.rawRef.record.location}</span>
            </div>
          )}

          {esUrlHttpsSegura(evento.rawRef.record.hangoutLink) && (
            <a
              href={evento.rawRef.record.hangoutLink}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            >
              <Video className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Unirse a la reunión</span>
            </a>
          )}

          {/* Puente de Productividad sobre Eventos Externos (REQ-CALENDARIO-04) */}
          {(onCrearNotaReunionGCal || onConvertirGCalEnTarea) && (
            <div className="grid grid-cols-2 gap-1.5">
              {onCrearNotaReunionGCal && (
                <button
                  type="button"
                  disabled={procesandoGcal}
                  onClick={async () => {
                    triggerHaptic('light');
                    setProcesandoGcal(true);
                    try {
                      await onCrearNotaReunionGCal(evento);
                    } finally {
                      setProcesandoGcal(false);
                    }
                  }}
                  className="min-h-[40px] md:min-h-[32px] px-2 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">Nota de reunión</span>
                </button>
              )}
              {onConvertirGCalEnTarea && (
                <button
                  type="button"
                  disabled={procesandoGcal}
                  onClick={async () => {
                    triggerHaptic('light');
                    setProcesandoGcal(true);
                    try {
                      await onConvertirGCalEnTarea(evento);
                    } finally {
                      setProcesandoGcal(false);
                    }
                  }}
                  className="min-h-[40px] md:min-h-[32px] px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 hover:text-sky-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">Convertir en tarea</span>
                </button>
              )}
            </div>
          )}

          {/* Aviso de solapamiento con descanso o siesta (REQ-SUENO-03) */}
          {solapamientoSueno && (
            <div className="flex items-start justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-2 text-[11px] text-amber-200">
              <div className="flex items-start gap-1.5 min-w-0">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{solapamientoSueno.mensaje}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onClose();
                  abrirModalControlSueno({ fechaClave: evento.fecha, tabInicial: 'HOY' });
                }}
                className="shrink-0 text-[10px] font-medium text-amber-300 hover:text-amber-100 underline underline-offset-2 cursor-pointer"
              >
                Ajustar descanso
              </button>
            </div>
          )}

          {/* Reprogramación Express también para externo_gcal (REQ-CALENDARIO-04) */}
          {esReprogramable && onReprogramarRapido && !editandoGcal && (
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Reprogramación rápida
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onReprogramarRapido(
                      evento,
                      calcularFechaManana(evento.fecha),
                      evento.horaInicio || '09:00'
                    );
                  }}
                  className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] text-slate-200 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                >
                  <ArrowRight className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Mañana</span>
                </button>
                {!evento.allDay && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      const siguiente = sumarUnaHoraBloque(
                        evento.horaInicio || '09:00',
                        evento.duracionMinutos ?? 60
                      );
                      onReprogramarRapido(evento, evento.fecha, siguiente.horaInicio);
                    }}
                    className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] text-slate-200 text-[11px] font-mono tabular-nums font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                  >
                    <Clock className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>+1h</span>
                  </button>
                )}
                {!evento.allDay && proximoHuecoLibre && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onReprogramarRapido(evento, evento.fecha, proximoHuecoLibre.horaInicio);
                    }}
                    className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                  >
                    <Sparkles className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Hueco libre</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setMostrarSelectorHora((prev) => !prev);
                  }}
                  className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-300 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                >
                  <CalendarPlus className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Elegir hora</span>
                </button>
              </div>
              {mostrarSelectorHora && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    value={fechaManual}
                    onChange={(e) => setFechaManual(e.target.value)}
                    aria-label="Nueva fecha evento Google Calendar"
                    className="flex-1 min-w-[118px] min-h-[40px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  />
                  <input
                    type="time"
                    value={horaManual}
                    onChange={(e) => setHoraManual(e.target.value)}
                    aria-label="Nueva hora evento Google Calendar"
                    className="w-24 min-h-[40px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!fechaManual) return;
                      triggerHaptic('light');
                      onReprogramarRapido(evento, fechaManual, horaManual || '09:00');
                    }}
                    className="min-h-[40px] md:min-h-[30px] px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-semibold transition cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Edición Inline Compacta para externo_gcal */}
          {editandoGcal && onEditarEventoGCal && (
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <input
                type="text"
                value={gcalTituloEdit}
                onChange={(e) => setGcalTituloEdit(e.target.value)}
                placeholder="Título del evento..."
                aria-label="Título del evento Google Calendar"
                className="w-full min-h-[38px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] focus:border-sky-500/60 rounded-lg px-2.5 text-base sm:text-xs text-slate-100 focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={gcalFechaEdit}
                  onChange={(e) => setGcalFechaEdit(e.target.value)}
                  aria-label="Fecha evento Google Calendar"
                  className="w-full min-h-[38px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                />
                {!evento.allDay && (
                  <input
                    type="time"
                    value={gcalHoraEdit}
                    onChange={(e) => setGcalHoraEdit(e.target.value)}
                    aria-label="Hora evento Google Calendar"
                    className="w-full min-h-[38px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  />
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {!evento.allDay && (
                  <div className="relative w-24 shrink-0">
                    <input
                      type="number"
                      min="5"
                      max="1440"
                      step="15"
                      value={gcalDuracionEdit}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        const durSegura = Number.isFinite(parsed)
                          ? Math.min(1440, Math.max(5, Math.round(parsed)))
                          : 60;
                        setGcalDuracionEdit(durSegura);
                      }}
                      aria-label="Duración en minutos"
                      className="w-full min-h-[38px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg pl-2 pr-6 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 font-mono text-[10px] text-slate-400 pointer-events-none">
                      m
                    </span>
                  </div>
                )}
                <input
                  type="text"
                  value={gcalUbicacionEdit}
                  onChange={(e) => setGcalUbicacionEdit(e.target.value)}
                  placeholder="Ubicación (opcional)"
                  aria-label="Ubicación del evento"
                  className="flex-1 min-w-0 min-h-[38px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditandoGcal(false)}
                  className="min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] text-slate-300 text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={procesandoGcal || !gcalTituloEdit.trim() || !gcalFechaEdit}
                  onClick={async () => {
                    if (evento.rawRef.kind !== 'externo_gcal') return;
                    setProcesandoGcal(true);
                    try {
                      const ok = await onEditarEventoGCal(evento.rawRef.record.id, {
                        titulo: gcalTituloEdit.trim(),
                        fecha: gcalFechaEdit,
                        horaInicio: evento.allDay ? undefined : gcalHoraEdit,
                        duracionMinutos: evento.allDay ? undefined : gcalDuracionEdit,
                        allDay: evento.allDay,
                        ubicacion: gcalUbicacionEdit,
                        etag: evento.rawRef.record.etag
                      });
                      if (ok) {
                        setEditandoGcal(false);
                        onClose();
                      }
                    } finally {
                      setProcesandoGcal(false);
                    }
                  }}
                  className="min-h-[36px] md:min-h-[28px] px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {procesandoGcal ? 'Guardando...' : 'Guardar'}
                </button>
              </div>
            </div>
          )}

          {/* Barra inferior: Editar, Eliminar (confirmación segura) y Abrir en Google Calendar */}
          <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
            {confirmandoEliminarGcal && onEliminarEventoGCal ? (
              <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-rose-200">¿Eliminar de Google Calendar?</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmandoEliminarGcal(false)}
                    className="min-h-[36px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 rounded-md bg-white/[0.06] text-slate-300 text-[11px] cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                  >
                    No
                  </button>
                  <button
                    type="button"
                    disabled={procesandoGcal}
                    onClick={async () => {
                      if (evento.rawRef.kind !== 'externo_gcal') return;
                      setProcesandoGcal(true);
                      try {
                        const ok = await onEliminarEventoGCal(evento.rawRef.record.id);
                        if (ok) onClose();
                      } finally {
                        setProcesandoGcal(false);
                      }
                    }}
                    className="min-h-[36px] sm:min-h-0 sm:h-7 px-2.5 rounded-md bg-rose-500/25 hover:bg-rose-500/35 border border-rose-500/40 text-rose-100 text-[11px] font-semibold cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                  >
                    {procesandoGcal ? '...' : 'Sí, eliminar'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                {onEditarEventoGCal && !editandoGcal && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setEditandoGcal(true);
                    }}
                    className="flex-1 min-h-[38px] md:min-h-[30px] px-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-slate-200 text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Editar</span>
                  </button>
                )}
                {onEliminarEventoGCal && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setConfirmandoEliminarGcal(true);
                    }}
                    className="min-h-[38px] md:min-h-[30px] px-2.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Eliminar</span>
                  </button>
                )}
              </div>
            )}

            {esUrlHttpsSegura(evento.rawRef.record.htmlLink) && (
              <a
                href={evento.rawRef.record.htmlLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-slate-300 hover:text-sky-300 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              >
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Abrir en Google Calendar</span>
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {soportaPomodoro && (
            <button
              type="button"
              onClick={() => onIniciarPomodoro(evento)}
              className="w-full min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 hover:text-sky-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Iniciar sesión Pomodoro de enfoque para este bloque"
            >
              <Play className="w-3.5 h-3.5 fill-current" strokeWidth={1.75} aria-hidden="true" />
              <span>Iniciar Pomodoro</span>
            </button>
          )}

          <div className={evento.rawRef.kind === 'tarjeta_tc' ? 'grid grid-cols-1 gap-1' : 'grid grid-cols-2 gap-1'}>
            {evento.rawRef.kind !== 'tarjeta_tc' && (
              <button
                type="button"
                disabled={procesandoCompletado}
                onClick={() => onToggleCompletar(evento)}
                title={evento.completado ? 'Marcar como pendiente' : 'Marcar como completado'}
                className={`min-h-[40px] sm:min-h-0 sm:h-7 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  evento.completado
                    ? 'bg-transparent hover:bg-white/[0.06] border-transparent hover:border-white/[0.07] text-slate-300'
                    : 'bg-transparent hover:bg-emerald-500/12 border-transparent hover:border-emerald-500/25 text-emerald-300'
                }`}
              >
                {evento.completado ? (
                  <Circle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span>{evento.completado ? 'Reabrir' : 'Completar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onVerEditar(evento)}
              title="Abrir ficha completa para ver o editar"
              className="min-h-[40px] sm:min-h-0 sm:h-7 px-2 rounded-lg bg-transparent hover:bg-white/[0.06] border border-transparent hover:border-white/[0.07] text-slate-300 hover:text-sky-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Ver / Editar</span>
            </button>
          </div>

          {/* Reprogramación Express (1–2 Toques) (REQ-CALENDARIO-03) */}
          {esReprogramable && onReprogramarRapido && (
            <div className="pt-2 border-t border-white/[0.06] space-y-2">
              <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                Reprogramación rápida
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onReprogramarRapido(
                      evento,
                      calcularFechaManana(evento.fecha),
                      evento.horaInicio || '09:00'
                    );
                  }}
                  className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] hover:border-sky-500/35 text-slate-200 hover:text-sky-200 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                >
                  <ArrowRight className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Mañana</span>
                </button>

                {!evento.allDay && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      const siguiente = sumarUnaHoraBloque(
                        evento.horaInicio || '09:00',
                        evento.duracionMinutos ?? 60
                      );
                      onReprogramarRapido(evento, evento.fecha, siguiente.horaInicio);
                    }}
                    className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] hover:border-sky-500/35 text-slate-200 hover:text-sky-200 text-[11px] font-mono tabular-nums font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                  >
                    <Clock className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>+1h</span>
                  </button>
                )}

                {!evento.allDay && proximoHuecoLibre && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onReprogramarRapido(evento, evento.fecha, proximoHuecoLibre.horaInicio);
                    }}
                    className="min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95"
                    title={`Mover a hueco libre ${proximoHuecoLibre.horaInicio}`}
                  >
                    <Sparkles className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Hueco libre</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setMostrarSelectorHora((prev) => !prev);
                  }}
                  aria-expanded={mostrarSelectorHora}
                  className={`min-h-[44px] md:min-h-[28px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer active:scale-95 ${
                    mostrarSelectorHora
                      ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                      : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-300'
                  }`}
                >
                  <CalendarPlus className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Elegir hora</span>
                </button>
              </div>

              {mostrarSelectorHora && (
                <div className="pt-1 flex flex-wrap items-center gap-1.5">
                  <input
                    type="date"
                    value={fechaManual}
                    onChange={(e) => setFechaManual(e.target.value)}
                    aria-label="Nueva fecha"
                    className="flex-1 min-w-[118px] min-h-[40px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] focus:border-sky-500/60 rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  />
                  <input
                    type="time"
                    value={horaManual}
                    onChange={(e) => setHoraManual(e.target.value)}
                    aria-label="Nueva hora"
                    className="w-24 min-h-[40px] md:min-h-[30px] bg-white/[0.04] border border-white/[0.1] focus:border-sky-500/60 rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!fechaManual) return;
                      triggerHaptic('light');
                      onReprogramarRapido(evento, fechaManual, horaManual || '09:00');
                    }}
                    className="min-h-[40px] md:min-h-[30px] px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 text-xs font-semibold transition cursor-pointer active:scale-95"
                  >
                    Aplicar
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Devolver tarea agendada a "Por Agendar" (REQ-UX-CAL-05) */}
          {evento.rawRef.kind === 'tarea' && !evento.allDay && Boolean(evento.horaInicio) && onDevolverABacklog && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onDevolverABacklog(evento);
              }}
              className="w-full min-h-[44px] md:min-h-[28px] px-2 rounded-lg bg-transparent hover:bg-white/[0.05] border border-transparent hover:border-white/[0.06] text-slate-400 hover:text-amber-300 text-[11px] font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
              title="Quitar horario y devolver esta tarea al panel Por Agendar"
            >
              <Inbox className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Por Agendar</span>
            </button>
          )}
        </div>
      )}

      {/* Sección colapsable compacta de Notas Vinculadas (REQ-CALENDARIO-05) */}
      {vinculoNota && (
        <div className="mt-2.5 pt-2 border-t border-white/[0.06]">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setNotasExpandido((prev) => !prev);
            }}
            aria-expanded={notasExpandido}
            className="w-full min-h-[36px] px-2 rounded-lg hover:bg-white/[0.04] flex items-center justify-between text-[11px] font-medium text-slate-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Notas vinculadas</span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-slate-500 transition-transform ${
                notasExpandido ? 'rotate-180 text-sky-400' : ''
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </button>
          {notasExpandido && (
            <div className="mt-2 max-h-56 overflow-y-auto custom-scrollbar">
              <SeccionNotasVinculadasModal
                codigoEntidad={vinculoNota.codigo}
                tipoEntidad={vinculoNota.tipo}
                tituloEntidad={evento.titulo}
              />
            </div>
          )}
        </div>
      )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
