/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarMobileAgenda.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FEAT-CAL-01 (Vista Móvil Automática: Agenda + Tira Semanal Táctil)
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Clock, Check, CheckCircle2, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Moon } from 'lucide-react';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import { obtenerPlanParaFecha } from '../../utils/suenoConfigHelpers';
import { evaluarEstadoSueno, formatearDuracionHorasMin } from '../../utils/suenoHelpers';
import { abrirModalControlSueno, SUENO_ESTADO_STYLES } from '../../utils/suenoUiHelpers';
import type { PlanSuenoConfig, RegistroSuenoRecord } from '../../types';
import {
  formatearFechaCortaDm,
  type MarcadorEjecucionReal
} from '../../utils/calendarMarcadoresHelpers';
import {
  obtenerRangoVisible,
  type CalendarEventItem,
  type PositionedCalendarEvent
} from '../../hooks/useCalendarEngine';
import {
  CALENDAR_ENTITY_STYLES,
  DIAS_SEMANA_CORTOS,
  EXTERNAL_GCAL_STRIPE_STYLE,
  MESES_ES,
  formatearFechaCortaEs,
  resolverBordeEstadoEvento
} from './calendarStyles';
import type { PopoverAnchorPosition } from './CalendarEventPopover';

export interface CalendarMobileWeekStripProps {
  fechasSemana: string[];
  fechaSeleccionada: string;
  hoyIso: string;
  eventosPorFecha: Map<
    string,
    { allDay: CalendarEventItem[]; timed: PositionedCalendarEvent[] }
  >;
  marcadoresEjecucion?: MarcadorEjecucionReal[];
  registroSuenoDia?: RegistroSuenoRecord | null;
  planSuenoConfig?: PlanSuenoConfig;
  mostrarCapaSueno?: boolean;
  onSelectDay: (fechaIso: string) => void;
}

interface CalendarMobileAgendaProps {
  fechasSemana: string[];
  fechaSeleccionada: string;
  hoyIso: string;
  eventosPorFecha: Map<
    string,
    { allDay: CalendarEventItem[]; timed: PositionedCalendarEvent[] }
  >;
  marcadoresEjecucion?: MarcadorEjecucionReal[];
  registroSuenoDia?: RegistroSuenoRecord | null;
  planSuenoConfig?: PlanSuenoConfig;
  mostrarCapaSueno?: boolean;
  onSelectDay: (fechaIso: string) => void;
  onSelectEvent: (evento: CalendarEventItem, anchor: PopoverAnchorPosition) => void;
  onToggleCompletar?: (evento: CalendarEventItem) => void;
  onAgendarNuevo?: () => void;
  ocultarTiraSuperior?: boolean;
}

export function esCompletableEnAgenda(ev: CalendarEventItem): boolean {
  if (ev.rawRef.kind === 'tarjeta_tc' || ev.rawRef.kind === 'externo_gcal') {
    return false;
  }
  return (
    ev.rawRef.kind === 'tarea' ||
    ev.rawRef.kind === 'habito' ||
    ev.rawRef.kind === 'actividad' ||
    ev.rawRef.kind === 'gasto' ||
    ev.rawRef.kind === 'ingreso' ||
    ev.rawRef.kind === 'cuota' ||
    ev.rawRef.kind === 'hito' ||
    ev.rawRef.kind === 'hito_plan' ||
    ev.rawRef.kind === 'meta_plan'
  );
}

function obtenerPuntosDensidad(eventos: CalendarEventItem[]): string[] {
  if (eventos.length === 0) return [];
  const vistos = new Set<string>();
  const unicos: CalendarEventItem[] = [];
  const resto: CalendarEventItem[] = [];
  for (const ev of eventos) {
    if (!vistos.has(ev.entidad)) {
      vistos.add(ev.entidad);
      unicos.push(ev);
    } else {
      resto.push(ev);
    }
  }
  return [...unicos, ...resto]
    .slice(0, 3)
    .map((ev) => CALENDAR_ENTITY_STYLES[ev.entidad].dotClass);
}

export const CalendarMobileWeekStrip: React.FC<CalendarMobileWeekStripProps> = ({
  fechasSemana,
  fechaSeleccionada,
  hoyIso,
  eventosPorFecha,
  onSelectDay
}) => {
  const [mesExpandido, setMesExpandido] = useState(false);

  const [anioSel, mesSelIdx] = useMemo(() => {
    const [y, m] = fechaSeleccionada.split('-').map(Number);
    return [Number.isFinite(y) ? y : new Date().getFullYear(), Number.isFinite(m) ? m - 1 : new Date().getMonth()];
  }, [fechaSeleccionada]);

  const [cursorMes, setCursorMes] = useState<{ anio: number; mes: number }>({
    anio: anioSel,
    mes: mesSelIdx
  });

  useEffect(() => {
    setCursorMes({ anio: anioSel, mes: mesSelIdx });
  }, [anioSel, mesSelIdx]);

  const fechasMes = useMemo(() => {
    const ancla = new Date(cursorMes.anio, cursorMes.mes, 1, 12, 0, 0);
    return obtenerRangoVisible(ancla, 'mes').fechas;
  }, [cursorMes.anio, cursorMes.mes]);

  const navegarMes = (delta: number) => {
    triggerHaptic('selection');
    setCursorMes((prev) => {
      const dt = new Date(prev.anio, prev.mes + delta, 1, 12, 0, 0);
      return { anio: dt.getFullYear(), mes: dt.getMonth() };
    });
  };

  return (
    <div className="rounded-2xl bg-[#0D1526] border border-slate-800/60 p-1.5 shrink-0 space-y-1.5">
      {/* Cabecera compacta para desplegar/colapsar mini-calendario mensual */}
      <div className="flex items-center justify-between px-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            setMesExpandido((prev) => !prev);
          }}
          aria-expanded={mesExpandido}
          className="inline-flex items-center gap-1.5 py-0.5 px-1.5 rounded-lg text-xs font-semibold text-slate-200 hover:text-sky-300 hover:bg-white/[0.04] transition cursor-pointer"
        >
          <CalendarDays className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
          <span className="capitalize">
            {MESES_ES[cursorMes.mes]} <span className="font-mono tabular-nums">{cursorMes.anio}</span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
              mesExpandido ? 'rotate-180 text-sky-400' : ''
            }`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>

        {mesExpandido && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => navegarMes(-1)}
              className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              aria-label="Mes anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navegarMes(1)}
              className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              aria-label="Mes siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Tira Semanal Táctil (7 días) */}
      {!mesExpandido && (
        <div className="grid grid-cols-7 gap-1">
          {fechasSemana.map((fechaIso) => {
            const [y, m, d] = fechaIso.split('-').map(Number);
            const dt = new Date(y, m - 1, d, 12, 0, 0);
            const idxLun = (dt.getDay() + 6) % 7;
            const esSeleccionado = fechaIso === fechaSeleccionada;
            const esHoy = fechaIso === hoyIso;
            const b = eventosPorFecha.get(fechaIso);
            const todosDia = [...(b?.allDay ?? []), ...(b?.timed ?? [])];
            const puntos = obtenerPuntosDensidad(todosDia);

            return (
              <button
                key={`mob-${fechaIso}`}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onSelectDay(fechaIso);
                }}
                className={`min-h-[54px] py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 transition cursor-pointer active:scale-95 ${
                  esSeleccionado
                    ? 'bg-sky-500/20 border border-sky-500/45 text-sky-200'
                    : esHoy
                    ? 'bg-sky-950/30 border border-sky-800/40 text-sky-300'
                    : 'border border-transparent text-slate-400 hover:bg-white/[0.03]'
                }`}
              >
                <span className="text-[10px] font-semibold uppercase tracking-wider">
                  {DIAS_SEMANA_CORTOS[idxLun]}
                </span>
                <span className="font-mono tabular-nums text-sm font-semibold">
                  {String(d).padStart(2, '0')}
                </span>
                <div className="flex items-center justify-center gap-0.5 h-1.5 mt-0.5">
                  {puntos.map((dotClass, idx) => (
                    <span
                      key={`${fechaIso}-dot-${idx}`}
                      className={`w-1 h-1 rounded-full ${dotClass}`}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Mini-Calendario Mensual Desplegable Integrado (0 desbordes en 360px) */}
      <AnimatePresence initial={false}>
        {mesExpandido && (
          <motion.div
            key="mobile-inline-month-grid"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            className="pt-1 pb-0.5 space-y-1 transform-gpu"
          >
            <div className="grid grid-cols-7 gap-1 px-0.5">
              {DIAS_SEMANA_CORTOS.map((dia) => (
                <div
                  key={`hdr-${dia}`}
                  className="text-center text-[10px] font-semibold uppercase tracking-wider text-slate-500 py-0.5"
                >
                  {dia}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {fechasMes.map((fechaIso) => {
                const [, m, d] = fechaIso.split('-').map(Number);
                const esMesActual = m - 1 === cursorMes.mes;
                const esSeleccionado = fechaIso === fechaSeleccionada;
                const esHoy = fechaIso === hoyIso;
                const b = eventosPorFecha.get(fechaIso);
                const todosDia = [...(b?.allDay ?? []), ...(b?.timed ?? [])];
                const puntos = obtenerPuntosDensidad(todosDia);

                return (
                  <button
                    key={`mes-${fechaIso}`}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      onSelectDay(fechaIso);
                      setMesExpandido(false);
                    }}
                    className={`min-h-[38px] py-1 rounded-lg flex flex-col items-center justify-center gap-0.5 transition cursor-pointer active:scale-95 ${
                      esSeleccionado
                        ? 'bg-sky-500/25 border border-sky-400/50 text-sky-100 font-bold'
                        : esHoy
                        ? 'bg-sky-950/35 border border-sky-700/50 text-sky-300'
                        : esMesActual
                        ? 'border border-transparent text-slate-300 hover:bg-white/[0.04]'
                        : 'border border-transparent text-slate-600 hover:bg-white/[0.02]'
                    }`}
                  >
                    <span className="font-mono tabular-nums text-xs leading-none">
                      {String(d).padStart(2, '0')}
                    </span>
                    <div className="flex items-center justify-center gap-0.5 h-1">
                      {puntos.map((dotClass, idx) => (
                        <span
                          key={`${fechaIso}-mdot-${idx}`}
                          className={`w-1 h-1 rounded-full ${dotClass}`}
                        />
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const CalendarMobileAgendaComponent: React.FC<CalendarMobileAgendaProps> = ({
  fechasSemana,
  fechaSeleccionada,
  hoyIso,
  eventosPorFecha,
  marcadoresEjecucion = [],
  registroSuenoDia = null,
  planSuenoConfig,
  mostrarCapaSueno = true,
  onSelectDay,
  onSelectEvent,
  onToggleCompletar,
  onAgendarNuevo,
  ocultarTiraSuperior = false
}) => {
  const bucket = eventosPorFecha.get(fechaSeleccionada);
  const allDayEvents = bucket?.allDay ?? [];
  const timedEvents = bucket?.timed ?? [];
  const sinEventos = allDayEvents.length === 0 && timedEvents.length === 0;

  const resumenSuenoDia = useMemo(() => {
    const planDia = obtenerPlanParaFecha(fechaSeleccionada, planSuenoConfig);
    const durMin = registroSuenoDia?.duracion_real_min ?? 0;
    const evaluacion = evaluarEstadoSueno(durMin > 0 ? durMin : null, planDia.duracionMetaMin);
    const siestas = Array.isArray(registroSuenoDia?.siestas_json) ? registroSuenoDia.siestas_json : [];
    const totalSiestasMin = siestas.reduce((acc, s) => acc + (Number(s.duracion_min) || 0), 0);
    return {
      duracionMin: durMin,
      planHorario: `${planDia.horaDormir}-${planDia.horaDespertar}`,
      horarioReal:
        registroSuenoDia?.hora_dormir && registroSuenoDia?.hora_despertar
          ? `${registroSuenoDia.hora_dormir}-${registroSuenoDia.hora_despertar}`
          : null,
      estilo: SUENO_ESTADO_STYLES[evaluacion.estado],
      totalSiestasMin
    };
  }, [fechaSeleccionada, planSuenoConfig, registroSuenoDia]);

  const renderCheckTactil = (ev: CalendarEventItem) => {
    if (!onToggleCompletar || !esCompletableEnAgenda(ev)) return null;
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={ev.completado}
        aria-label={ev.completado ? `Reabrir ${ev.titulo}` : `Completar ${ev.titulo}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleCompletar(ev);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.stopPropagation();
          }
        }}
        className="min-w-[36px] min-h-[36px] -m-2 flex items-center justify-center shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 rounded-full"
      >
        <span
          className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors active:scale-90 ${
            ev.completado
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
              : 'border-white/35 bg-transparent hover:border-sky-400 hover:bg-sky-500/15 text-transparent'
          }`}
        >
          {ev.completado && (
            <Check className="w-3 h-3" strokeWidth={2.5} aria-hidden="true" />
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 gap-3 relative">
      {/* Tira Semanal + Mini-Calendario Mensual Desplegable */}
      {!ocultarTiraSuperior && (
        <CalendarMobileWeekStrip
          fechasSemana={fechasSemana}
          fechaSeleccionada={fechaSeleccionada}
          hoyIso={hoyIso}
          eventosPorFecha={eventosPorFecha}
          onSelectDay={onSelectDay}
        />
      )}

      {/* Lista Cronológica del Día Seleccionado */}
      <div className="flex-1 overflow-y-auto custom-scrollbar space-y-2.5 pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))]">
        {mostrarCapaSueno && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              abrirModalControlSueno({ fechaClave: fechaSeleccionada, tabInicial: 'HOY' });
            }}
            className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0D1526] border border-indigo-500/25 hover:border-indigo-400/45 flex items-center justify-between gap-2 text-left transition cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Moon className="w-4 h-4 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0">
                <span className="text-xs font-medium text-slate-200 block truncate">
                  Descanso del dia
                </span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 block">
                  {resumenSuenoDia.horarioReal
                    ? `${resumenSuenoDia.horarioReal} (${formatearDuracionHorasMin(resumenSuenoDia.duracionMin)})`
                    : `Plan ${resumenSuenoDia.planHorario}`}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {resumenSuenoDia.totalSiestasMin > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono tabular-nums">
                  +{resumenSuenoDia.totalSiestasMin}m
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${resumenSuenoDia.estilo.badgeClass}`}
              >
                {resumenSuenoDia.estilo.label}
              </span>
            </div>
          </button>
        )}

        <div className="flex items-center justify-between px-1">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            {formatearFechaCortaEs(fechaSeleccionada)}
          </h3>
          <span className="font-mono tabular-nums text-[11px] text-slate-400">
            {allDayEvents.length + timedEvents.length} compromisos
          </span>
        </div>

        {sinEventos ? (
          <div className="py-12 px-4 rounded-2xl bg-[#0D1526]/60 border border-white/[0.06] flex flex-col items-center justify-center text-center gap-2.5">
            <CalendarDays className="w-7 h-7 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-xs font-semibold text-slate-300">
              Agenda despejada para este día
            </p>
            <p className="text-[11px] text-slate-400">
              Toca otro día en la tira superior o agenda un bloque para este día.
            </p>
            {onAgendarNuevo && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onAgendarNuevo();
                }}
                className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer active:scale-95"
              >
                <span>+ Agendar evento</span>
              </button>
            )}
          </div>
        ) : (
          <>
            {allDayEvents.length > 0 && (
              <div className="space-y-1.5 cv-auto">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                  Todo el día · Hitos y Finanzas
                </div>
                {allDayEvents.map((ev) => {
                  const style = CALENDAR_ENTITY_STYLES[ev.entidad];
                  const bordeEstado = resolverBordeEstadoEvento(ev);
                  return (
                    <div
                      key={ev.id}
                      role="button"
                      tabIndex={0}
                      onClick={(e) =>
                        onSelectEvent(ev, { x: e.clientX, y: e.clientY })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          onSelectEvent(ev, { x: rect.left + 12, y: rect.top + 12 });
                        }
                      }}
                      style={
                        ev.entidad === 'externo_gcal' ? EXTERNAL_GCAL_STRIPE_STYLE : undefined
                      }
                      className={`w-full p-3 rounded-xl border border-l-[3px] ${style.bgClass} ${style.hoverBgClass} ${style.borderClass} ${bordeEstado} flex items-center gap-2.5 text-left active:scale-[0.99] transition cursor-pointer ${ev.completado ? 'opacity-45 hover:opacity-80 saturate-50 transition-opacity' : ''
                        }`}
                    >
                      {renderCheckTactil(ev)}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold uppercase ${style.badgeClass}`}
                          >
                            {style.shortLabel}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 truncate">
                            {ev.codigoLegado}
                          </span>
                        </div>
                        <p
                          className={`text-xs font-semibold truncate ${ev.completado
                              ? 'line-through decoration-slate-500/70 text-slate-400'
                              : style.textClass
                            }`}
                        >
                          {ev.titulo}
                        </p>
                        {ev.subtitulo && (
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {ev.subtitulo}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {timedEvents.length > 0 && (
              <div className="space-y-1.5 cv-auto">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 px-1">
                  Bloques Horarios
                </div>
                {timedEvents.map((ev) => {
                  const style = CALENDAR_ENTITY_STYLES[ev.entidad];
                  const bordeEstado = resolverBordeEstadoEvento(ev);
                  return (
                    <div
                      key={ev.id}
                      role="button"
                      tabIndex={0}
                      onClick={(e) =>
                        onSelectEvent(ev, { x: e.clientX, y: e.clientY })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          onSelectEvent(ev, { x: rect.left + 12, y: rect.top + 12 });
                        }
                      }}
                      style={
                        ev.entidad === 'externo_gcal' ? EXTERNAL_GCAL_STRIPE_STYLE : undefined
                      }
                      className={`w-full p-3 rounded-xl border border-l-[3px] ${style.bgClass} ${style.hoverBgClass} ${style.borderClass} ${bordeEstado} flex items-start gap-2.5 text-left active:scale-[0.99] transition cursor-pointer ${ev.completado ? 'opacity-45 hover:opacity-80 saturate-50 transition-opacity' : ''
                        }`}
                    >
                      <div className="flex flex-col items-end shrink-0 w-11 pt-0.5">
                        <span className="font-mono tabular-nums text-xs font-semibold text-sky-300">
                          {ev.horaInicio}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-slate-500">
                          {ev.horaFin}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-semibold uppercase ${style.badgeClass}`}
                          >
                            {style.shortLabel}
                          </span>
                          <span className="inline-flex items-center gap-0.5 font-mono tabular-nums text-[10px] text-slate-500">
                            <Clock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                            {ev.duracionMinutos}m
                          </span>
                        </div>
                        <p
                          className={`text-xs font-semibold leading-snug ${ev.completado
                              ? 'line-through decoration-slate-500/70 text-slate-400'
                              : style.textClass
                            }`}
                        >
                          {ev.titulo}
                        </p>
                        {ev.subtitulo && (
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {ev.subtitulo}
                          </p>
                        )}
                      </div>

                      <div className="pt-0.5 shrink-0">{renderCheckTactil(ev)}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Micro-sección discreta de Ejecutados fuera de horario (REQ-CALENDARIO-09) */}
        {marcadoresEjecucion.length > 0 && (
          <div className="pt-1.5 space-y-1">
            <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-400/75 px-1">
              Ejecutados fuera de horario ({marcadoresEjecucion.length})
            </div>
            <div className="rounded-xl bg-[#0D1526]/65 border border-emerald-500/20 divide-y divide-white/[0.04]">
              {marcadoresEjecucion.map((m) => (
                <div
                  key={m.id}
                  className="px-2.5 py-1.5 flex items-center gap-2 text-[11px] min-w-0"
                  title={`Ejecutado: ${m.titulo} (${m.horaEjecucion}) · Programado: ${m.fechaProgramada}${m.horaProgramada ? ' ' + m.horaProgramada : ''}`}
                >
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-emerald-400/80 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <span className="font-mono tabular-nums text-[10.5px] text-emerald-300/90 shrink-0">
                    {m.horaEjecucion}
                  </span>
                  <span className="text-slate-300 truncate flex-1">{m.titulo}</span>
                  <span className="font-mono tabular-nums text-[10px] text-slate-500 shrink-0">
                    Prog. {formatearFechaCortaDm(m.fechaProgramada)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const CalendarMobileAgenda = React.memo(CalendarMobileAgendaComponent);
CalendarMobileAgenda.displayName = 'CalendarMobileAgenda';
