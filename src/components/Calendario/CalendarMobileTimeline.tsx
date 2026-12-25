/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarMobileTimeline.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-02 (Fase 2 — Vista Horario Móvil + Huecos Libres)
 * DESCRIPCIÓN: Línea de tiempo horaria vertical táctil (05:00–23:59, 56px/h)
 *              con sección colapsable All-Day, anti-solapamiento en columnas,
 *              línea de hora actual con auto-scroll y bloques interactivos de
 *              "Hueco Libre" para agendar en 1 toque.
 * ============================================================================
 */

import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { CollapsibleMotion } from '../UI/CollapsibleMotion';
import { Check, CheckCircle2, ChevronDown, ChevronRight, Moon, Plus, Sunrise } from 'lucide-react';
import {
  horaAMinutos,
  type CalendarEventItem,
  type PositionedCalendarEvent
} from '../../hooks/useCalendarEngine';
import {
  calcularHuecosLibresDia,
  formatearDuracionHueco
} from '../../utils/calendarHuecosHelpers';
import type { MarcadorEjecucionReal } from '../../utils/calendarMarcadoresHelpers';
import {
  obtenerLimitesJornadaDesdeSueno,
  siestasAIntervalosBloqueados,
  type FranjaSuenoCalendario
} from '../../utils/calendarSuenoHelpers';
import { abrirModalControlSueno } from '../../utils/suenoUiHelpers';
import type { PlanSuenoConfig, RegistroSuenoRecord, SiestaRecord } from '../../types';
import { triggerHaptic } from '../../utils/haptics';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { esCompletableEnAgenda } from './CalendarMobileAgenda';
import {
  CALENDAR_ENTITY_STYLES,
  EXTERNAL_GCAL_STRIPE_STYLE,
  resolverBordeEstadoEvento
} from './calendarStyles';
import type { PopoverAnchorPosition } from './CalendarEventPopover';

const HORA_INICIO_TIMELINE = 5; // 05:00
const HORA_FIN_TIMELINE = 24; // hasta 23:59
const PX_POR_HORA = 56;
const PX_POR_MINUTO = PX_POR_HORA / 60;
const TOTAL_HORAS = HORA_FIN_TIMELINE - HORA_INICIO_TIMELINE;
const ALTURA_TOTAL_PX = TOTAL_HORAS * PX_POR_HORA;

/** Línea en vivo de hora actual aislada (REQ-FLUIDEZ-04): evita re-renderizar todo CalendarMobileTimeline cada 60 s. */
const LineaHoraActualTimeline: React.FC<{ esHoy: boolean }> = memo(({ esHoy }) => {
  const [ahoraMin, setAhoraMin] = useState<number>(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  useEffect(() => {
    if (!esHoy) return;
    const actualizar = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = new Date();
      setAhoraMin(now.getHours() * 60 + now.getMinutes());
    };
    const id = window.setInterval(actualizar, 60_000);
    document.addEventListener('visibilitychange', actualizar);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', actualizar);
    };
  }, [esHoy]);

  if (!esHoy || ahoraMin < HORA_INICIO_TIMELINE * 60 || ahoraMin > HORA_FIN_TIMELINE * 60) {
    return null;
  }

  const topPx = (ahoraMin - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO;
  return (
    <div
      style={{ top: `${topPx}px` }}
      className="absolute inset-x-0 z-[3] flex items-center pointer-events-none"
      aria-hidden="true"
    >
      <span className="w-2 h-2 rounded-full bg-rose-500 -ml-1 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
      <div className="flex-1 h-[1.5px] bg-rose-500/80" />
    </div>
  );
});
LineaHoraActualTimeline.displayName = 'LineaHoraActualTimeline';

interface BloqueEventoTimelineProps {
  ev: PositionedCalendarEvent;
  onSelectEvent: (evento: CalendarEventItem, anchor: PopoverAnchorPosition) => void;
  onToggleCompletar?: (evento: CalendarEventItem) => void;
}

const BloqueEventoTimelineMemo: React.FC<BloqueEventoTimelineProps> = memo(
  ({ ev, onSelectEvent, onToggleCompletar }) => {
    const inicioMin = horaAMinutos(ev.horaInicio || '08:00');
    const durMin = Math.max(20, ev.duracionMinutos ?? 30);
    const topPx = Math.max(0, (inicioMin - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO);
    const heightPx = Math.max(30, durMin * PX_POR_MINUTO - 3);
    const colWidthPct = 100 / Math.max(1, ev.totalColumns);
    const leftPct = ev.columnIndex * colWidthPct;
    const style = CALENDAR_ENTITY_STYLES[ev.entidad];
    const bordeEstado = resolverBordeEstadoEvento(ev);
    const completable = Boolean(onToggleCompletar && esCompletableEnAgenda(ev));

    return (
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => onSelectEvent(ev, { x: e.clientX, y: e.clientY })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            onSelectEvent(ev, { x: rect.left + 12, y: rect.top + 12 });
          }
        }}
        style={{
          top: `${topPx + 1}px`,
          height: `${heightPx}px`,
          left: `calc(${leftPct}% + 4px)`,
          width: `calc(${colWidthPct}% - 8px)`,
          ...(ev.entidad === 'externo_gcal' ? EXTERNAL_GCAL_STRIPE_STYLE : {})
        }}
        className={`absolute z-[2] rounded-xl border border-l-[3px] ${style.bgClass} ${style.hoverBgClass} ${style.borderClass} ${bordeEstado} px-2 py-1.5 flex items-start gap-1.5 overflow-hidden text-left shadow-sm active:scale-[0.99] transition cursor-pointer ${
          ev.completado ? 'opacity-45 saturate-50' : ''
        }`}
      >
        {completable && onToggleCompletar && (
          <button
            type="button"
            role="checkbox"
            aria-checked={ev.completado}
            aria-label={ev.completado ? `Reabrir ${ev.titulo}` : `Completar ${ev.titulo}`}
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('light');
              onToggleCompletar(ev);
            }}
            className="min-w-[36px] min-h-[36px] -m-2.5 flex items-center justify-center shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          >
            <span
              className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                ev.completado
                  ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                  : 'border-white/35 text-transparent hover:border-sky-400'
              }`}
            >
              {ev.completado && <Check className="w-2.5 h-2.5" strokeWidth={2.5} aria-hidden="true" />}
            </span>
          </button>
        )}

        <div className="min-w-0 flex-1 leading-tight">
          <p
            className={`text-[11px] font-semibold truncate ${
              ev.completado ? 'line-through text-slate-400' : style.textClass
            }`}
          >
            {ev.titulo}
          </p>
          {heightPx >= 42 && (
            <p className="font-mono tabular-nums text-[10px] text-slate-400 truncate mt-0.5">
              {ev.horaInicio}–{ev.horaFin}
            </p>
          )}
        </div>
      </div>
    );
  }
);
BloqueEventoTimelineMemo.displayName = 'BloqueEventoTimelineMemo';

export interface CalendarMobileTimelineProps {
  fechaSeleccionada: string;
  hoyIso: string;
  eventosPorFecha: Map<
    string,
    { allDay: CalendarEventItem[]; timed: PositionedCalendarEvent[] }
  >;
  marcadoresEjecucion?: MarcadorEjecucionReal[];
  franjasSuenoDia?: FranjaSuenoCalendario[];
  siestasDia?: SiestaRecord[];
  registroSuenoDia?: RegistroSuenoRecord | null;
  registroSuenoSiguiente?: RegistroSuenoRecord | null;
  planSuenoConfig?: PlanSuenoConfig;
  mostrarCapaSueno?: boolean;
  onSelectEvent: (evento: CalendarEventItem, anchor: PopoverAnchorPosition) => void;
  onToggleCompletar?: (evento: CalendarEventItem) => void;
  onSeleccionarHuecoLibre: (
    fechaIso: string,
    horaInicio: string,
    duracionMinutos: number
  ) => void;
}

const CalendarMobileTimelineComponent: React.FC<CalendarMobileTimelineProps> = ({
  fechaSeleccionada,
  hoyIso,
  eventosPorFecha,
  marcadoresEjecucion = [],
  franjasSuenoDia = [],
  siestasDia = [],
  registroSuenoDia = null,
  registroSuenoSiguiente = null,
  planSuenoConfig,
  mostrarCapaSueno = true,
  onSelectEvent,
  onToggleCompletar,
  onSeleccionarHuecoLibre
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [allDayExpandido, setAllDayExpandido] = useState(true);

  const bucket = eventosPorFecha.get(fechaSeleccionada);
  const allDayEvents = bucket?.allDay ?? [];
  const timedEvents = bucket?.timed ?? [];
  const esHoy = fechaSeleccionada === hoyIso;

  const limitesJornada = useMemo(
    () =>
      obtenerLimitesJornadaDesdeSueno(
        fechaSeleccionada,
        registroSuenoDia,
        registroSuenoSiguiente,
        planSuenoConfig
      ),
    [fechaSeleccionada, registroSuenoDia, registroSuenoSiguiente, planSuenoConfig]
  );

  const huecosLibres = useMemo(
    () =>
      calcularHuecosLibresDia(timedEvents, {
        horaInicioJornada: limitesJornada.horaInicioJornada,
        horaFinJornada: limitesJornada.horaFinJornada,
        duracionMinimaMin: 30,
        intervalosBloqueados: siestasAIntervalosBloqueados(siestasDia)
      }),
    [timedEvents, limitesJornada, siestasDia]
  );

  // Auto-scroll inicial suave hacia la hora actual (si es hoy) o primera actividad del día
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    let objetivoMin = 8 * 60;
    const nowInit = new Date();
    const ahoraMinInit = nowInit.getHours() * 60 + nowInit.getMinutes();
    if (esHoy && ahoraMinInit >= HORA_INICIO_TIMELINE * 60) {
      objetivoMin = Math.max(HORA_INICIO_TIMELINE * 60, ahoraMinInit - 60);
    } else if (timedEvents.length > 0) {
      const primerInicio = Math.min(
        ...timedEvents.map((ev) => horaAMinutos(ev.horaInicio || '08:00'))
      );
      objetivoMin = Math.max(HORA_INICIO_TIMELINE * 60, primerInicio - 45);
    }

    const topPx = Math.max(0, (objetivoMin - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    el.scrollTo({
      top: topPx,
      behavior: reduced ? 'auto' : 'smooth'
    });
  }, [fechaSeleccionada, esHoy]); // eslint-disable-line react-hooks/exhaustive-deps

  const marcasHoras = useMemo(
    () => Array.from({ length: TOTAL_HORAS }, (_, idx) => HORA_INICIO_TIMELINE + idx),
    []
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 rounded-2xl bg-[#040711] border border-slate-800/50 overflow-hidden">
      {/* Sección colapsable All-Day */}
      {allDayEvents.length > 0 && (
        <div className="shrink-0 bg-[#0D1526]/90 border-b border-slate-800/50 px-2.5 py-2">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setAllDayExpandido((prev) => !prev);
            }}
            aria-expanded={allDayExpandido}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-300 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5">
              {allDayExpandido ? (
                <ChevronDown className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
              )}
              <span>Todo el día</span>
            </span>
            <span className="font-mono tabular-nums text-[10px] text-slate-400">
              {allDayEvents.length}
            </span>
          </button>

          <CollapsibleMotion isOpen={allDayExpandido} id="cal-mobile-allday">
            <div className="mt-1.5 space-y-1 max-h-28 overflow-y-auto custom-scrollbar">
              {allDayEvents.map((ev) => {
                const style = CALENDAR_ENTITY_STYLES[ev.entidad];
                const bordeEstado = resolverBordeEstadoEvento(ev);
                const completable = Boolean(onToggleCompletar && esCompletableEnAgenda(ev));
                return (
                  <div
                    key={`tl-allday-${ev.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => onSelectEvent(ev, { x: e.clientX, y: e.clientY })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        const rect = e.currentTarget.getBoundingClientRect();
                        onSelectEvent(ev, { x: rect.left + 12, y: rect.top + 12 });
                      }
                    }}
                    style={ev.entidad === 'externo_gcal' ? EXTERNAL_GCAL_STRIPE_STYLE : undefined}
                    className={`px-2 py-1.5 rounded-lg border border-l-[3px] ${style.bgClass} ${style.borderClass} ${bordeEstado} flex items-center gap-2 text-left cursor-pointer ${
                      ev.completado ? 'opacity-45 saturate-50' : ''
                    }`}
                  >
                    {completable && onToggleCompletar && (
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={ev.completado}
                        aria-label={ev.completado ? `Reabrir ${ev.titulo}` : `Completar ${ev.titulo}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('light');
                          onToggleCompletar(ev);
                        }}
                        className="min-w-[36px] min-h-[36px] -m-2.5 flex items-center justify-center shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                      >
                        <span
                          className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                            ev.completado
                              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                              : 'border-white/35 text-transparent hover:border-sky-400'
                          }`}
                        >
                          {ev.completado && <Check className="w-2.5 h-2.5" strokeWidth={2.5} aria-hidden="true" />}
                        </span>
                      </button>
                    )}
                    <span
                      className={`text-[11px] font-semibold truncate flex-1 ${
                        ev.completado ? 'line-through text-slate-400' : style.textClass
                      }`}
                    >
                      {ev.titulo}
                    </span>
                    <span className={`px-1 py-0.5 rounded border text-[9px] uppercase shrink-0 ${style.badgeClass}`}>
                      {style.shortLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </CollapsibleMotion>
        </div>
      )}

      {/* Línea de tiempo horaria vertical 05:00–23:59 */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto custom-scrollbar relative pb-[calc(8.5rem+env(safe-area-inset-bottom,0px))]"
      >
        <div
          className="relative flex"
          style={{ height: `${ALTURA_TOTAL_PX}px` }}
        >
          {/* Columna de marcas de hora */}
          <div className="w-12 shrink-0 border-r border-white/[0.05] relative select-none bg-[#040711]">
            {marcasHoras.map((hora) => (
              <div
                key={`tl-h-${hora}`}
                style={{
                  top: `${(hora - HORA_INICIO_TIMELINE) * PX_POR_HORA}px`,
                  height: `${PX_POR_HORA}px`
                }}
                className="absolute inset-x-0 pr-1.5 flex items-start justify-end"
              >
                <span className="-mt-2 font-mono tabular-nums text-[10px] text-slate-400">
                  {String(hora).padStart(2, '0')}:00
                </span>
              </div>
            ))}
          </div>

          {/* Carril de eventos y huecos libres */}
          <div className="flex-1 relative min-w-0">
            {/* Líneas guía por hora */}
            {marcasHoras.map((hora) => (
              <div
                key={`tl-line-${hora}`}
                style={{
                  top: `${(hora - HORA_INICIO_TIMELINE) * PX_POR_HORA}px`,
                  height: `${PX_POR_HORA}px`
                }}
                className="absolute inset-x-0 border-t border-white/[0.05] pointer-events-none"
              />
            ))}

            {/* Franjas de Descanso y Sueño (REQ-SUENO-03) */}
            {mostrarCapaSueno &&
              franjasSuenoDia.map((franja) => {
                const topPx = Math.max(0, (franja.inicioMin - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO);
                const heightPx = Math.max(24, (franja.finMin - franja.inicioMin) * PX_POR_MINUTO);
                return (
                  <div
                    key={`tl-sueno-${franja.tramo}`}
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(135deg, rgba(99,102,241,0.08) 0px, rgba(99,102,241,0.08) 6px, transparent 6px, transparent 14px)',
                      top: `${topPx}px`,
                      height: `${heightPx}px`
                    }}
                    className={`absolute inset-x-0 z-[1] pointer-events-none border-y border-indigo-500/20 ${
                      franja.esPlan ? 'border-dashed' : 'border-solid'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('light');
                        abrirModalControlSueno({
                          fechaClave: franja.fechaClaveDestino,
                          tabInicial: 'HOY'
                        });
                      }}
                      className="pointer-events-auto relative z-[1] m-1 min-h-[36px] px-2 rounded-lg bg-[#0D1526]/90 border border-indigo-500/30 hover:border-indigo-400/60 text-indigo-200 text-[11px] font-mono tabular-nums inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {franja.tramo === 'AMANECER' ? (
                        <Sunrise className="w-3.5 h-3.5 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Moon className="w-3.5 h-3.5 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{franja.etiqueta}</span>
                    </button>
                  </div>
                );
              })}

            {/* Bloques explícitos de Hueco Libre */}
            {huecosLibres.map((hueco) => {
              const topPx = (hueco.inicioMin - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO;
              const heightPx = Math.max(24, hueco.duracionMinutos * PX_POR_MINUTO - 4);
              const compacto = heightPx < 36;
              return (
                <button
                  key={`hueco-${hueco.inicioMin}-${hueco.finMin}`}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSeleccionarHuecoLibre(
                      fechaSeleccionada,
                      hueco.horaInicio,
                      Math.min(hueco.duracionMinutos, 60)
                    );
                  }}
                  style={{
                    top: `${topPx + 2}px`,
                    height: `${heightPx}px`
                  }}
                  className="absolute left-1.5 right-1.5 rounded-xl border border-dashed border-sky-500/25 bg-sky-500/[0.04] hover:bg-sky-500/10 active:scale-[0.99] px-2.5 flex items-center justify-between gap-2 text-left transition cursor-pointer z-[1]"
                  aria-label={`Agendar en hueco libre de ${hueco.horaInicio} a ${hueco.horaFin}`}
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5 text-sky-400/80 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="font-mono tabular-nums text-[11px] text-sky-300/80 truncate">
                      {hueco.horaInicio} – {hueco.horaFin}
                      {!compacto && ` · ${formatearDuracionHueco(hueco.duracionMinutos)} libre`}
                    </span>
                  </div>
                  {compacto && (
                    <span className="font-mono tabular-nums text-[10px] text-sky-400/75 shrink-0">
                      {formatearDuracionHueco(hueco.duracionMinutos)}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Bloques de Eventos memoizados con anti-solapamiento en columnas (REQ-FLUIDEZ-04) */}
            {timedEvents.map((ev) => (
              <BloqueEventoTimelineMemo
                key={`tl-ev-${ev.id}`}
                ev={ev}
                onSelectEvent={onSelectEvent}
                onToggleCompletar={onToggleCompletar}
              />
            ))}

            {/* Línea en vivo de la hora actual aislada */}
            <LineaHoraActualTimeline esHoy={esHoy} />

            {/* Marcadores ligeros de Ejecución Real fuera de horario (escalonados si coinciden <=25m — REQ-CALENDARIO-09 / 14) */}
            {(() => {
              const ordenados = [...marcadoresEjecucion].sort(
                (a, b) => horaAMinutos(a.horaEjecucion) - horaAMinutos(b.horaEjecucion)
              );
              let ultimoMin = -999;
              let nivelCarril = 0;
              return ordenados.map((marcador) => {
                const minEjec = horaAMinutos(marcador.horaEjecucion);
                if (minEjec - ultimoMin <= 25) {
                  nivelCarril = (nivelCarril + 1) % 3;
                } else {
                  nivelCarril = 0;
                }
                ultimoMin = minEjec;
                const offsetRightPx = 6 + nivelCarril * 64;
                const topPx = Math.max(
                  0,
                  Math.min(ALTURA_TOTAL_PX - 20, (minEjec - HORA_INICIO_TIMELINE * 60) * PX_POR_MINUTO)
                );
                const detalleToast = `Ejecutado ${marcador.horaEjecucion}: ${marcador.titulo} · Prog. ${marcador.fechaProgramada}${marcador.horaProgramada ? ' ' + marcador.horaProgramada : ''}`;
                return (
                  <div
                    key={marcador.id}
                    style={{ top: `${topPx}px` }}
                    className="absolute inset-x-0 z-[4] pointer-events-none flex items-center -translate-y-1/2"
                  >
                    <div className="flex-1 border-t border-dashed border-emerald-400/35" />
                    <button
                      type="button"
                      style={{ marginRight: `${offsetRightPx}px` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('selection');
                        mostrarToastCobalt(detalleToast, 'info', 3500);
                      }}
                      title={detalleToast}
                      aria-label={detalleToast}
                      className="pointer-events-auto min-h-[28px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#040711]/95 border border-emerald-500/40 text-emerald-300 active:scale-95 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-2.5 h-2.5 shrink-0 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                      <span className="font-mono tabular-nums text-[9.5px] leading-none">
                        {marcador.horaEjecucion}
                      </span>
                    </button>
                  </div>
                );
              });
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};

export const CalendarMobileTimeline = memo(CalendarMobileTimelineComponent);
