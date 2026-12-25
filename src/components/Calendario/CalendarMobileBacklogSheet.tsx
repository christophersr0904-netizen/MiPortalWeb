/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarMobileBacklogSheet.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-03 (Fase 3 — Cajón Móvil "Por Agendar")
 * DESCRIPCIÓN: Bottom Sheet nativo Cobalt para agendar tareas vencidas o sin
 *              hora desde móvil en 1–2 toques ("En hueco libre" / "Elegir hora").
 * ============================================================================
 */

import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarPlus,
  Clock,
  Inbox,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { EASE_IOS, EASE_IOS_EXIT, SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import type { TareaRecord } from '../../types';
import { pesoPrioridadTarea } from '../../hooks/useCalendarEngine';
import type { HuecoLibreDia } from '../../utils/calendarHuecosHelpers';
import {
  calcularFechaManana,
  encontrarProximoHuecoParaDuracion
} from '../../utils/calendarReprogramacionHelpers';
import { triggerHaptic } from '../../utils/haptics';
import { formatearFechaCortaEs } from './calendarStyles';

export interface CalendarMobileBacklogSheetProps {
  isOpen: boolean;
  onClose: () => void;
  fechaSeleccionada: string;
  hoyIso: string;
  tareasVencidas: readonly TareaRecord[];
  tareasSinHora: readonly TareaRecord[];
  huecosLibresDia: readonly HuecoLibreDia[];
  onAgendarTarea: (
    tareaId: string,
    fecha: string,
    horaInicio: string,
    duracionMinutos: number
  ) => Promise<boolean>;
}

function ordenarTareasPorImpacto(tareas: readonly TareaRecord[]): TareaRecord[] {
  return [...tareas].sort((a, b) => {
    const mavA = a.es_mav ? 0 : 1;
    const mavB = b.es_mav ? 0 : 1;
    if (mavA !== mavB) return mavA - mavB;
    const prioDiff =
      pesoPrioridadTarea(a.prioridad_eisenhower) - pesoPrioridadTarea(b.prioridad_eisenhower);
    if (prioDiff !== 0) return prioDiff;
    return (a.nombre_tarea_actividad || '').localeCompare(b.nombre_tarea_actividad || '');
  });
}

export const CalendarMobileBacklogSheet: React.FC<CalendarMobileBacklogSheetProps> = ({
  isOpen,
  onClose,
  fechaSeleccionada,
  hoyIso,
  tareasVencidas,
  tareasSinHora,
  huecosLibresDia,
  onAgendarTarea
}) => {
  const [busqueda, setBusqueda] = useState('');
  const [tareaSelectorId, setTareaSelectorId] = useState<string | null>(null);
  const [fechaManual, setFechaManual] = useState(fechaSeleccionada);
  const [horaManual, setHoraManual] = useState('09:00');
  const [agendandoId, setAgendandoId] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFechaManual(fechaSeleccionada);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, fechaSeleccionada, onClose]);

  const query = busqueda.trim().toLowerCase();

  const vencidasFiltradas = useMemo(() => {
    const base = ordenarTareasPorImpacto(tareasVencidas);
    if (!query) return base;
    return base.filter(
      (t) =>
        (t.nombre_tarea_actividad || '').toLowerCase().includes(query) ||
        (t.codigo_legado || '').toLowerCase().includes(query)
    );
  }, [tareasVencidas, query]);

  const sinHoraFiltradas = useMemo(() => {
    const base = ordenarTareasPorImpacto(tareasSinHora);
    if (!query) return base;
    return base.filter(
      (t) =>
        (t.nombre_tarea_actividad || '').toLowerCase().includes(query) ||
        (t.codigo_legado || '').toLowerCase().includes(query)
    );
  }, [tareasSinHora, query]);

  const totalTareas = tareasVencidas.length + tareasSinHora.length;

  const handleAgendarEnHueco = async (tarea: TareaRecord) => {
    const durMin = Math.max(30, Math.round((Number(tarea.horas_estimadas) || 1) * 60));
    const horaMinActual =
      fechaSeleccionada === hoyIso
        ? new Date().getHours() * 60 + new Date().getMinutes()
        : 0;
    const hueco = encontrarProximoHuecoParaDuracion(huecosLibresDia, durMin, horaMinActual);

    triggerHaptic('light');
    setAgendandoId(tarea.id);
    if (hueco) {
      const ok = await onAgendarTarea(tarea.id, fechaSeleccionada, hueco.horaInicio, durMin);
      setAgendandoId(null);
      if (ok && totalTareas <= 1) onClose();
      return;
    }

    // Sin hueco libre hoy -> agendar en primer bloque de mañana (09:00)
    const manana = calcularFechaManana(fechaSeleccionada);
    const ok = await onAgendarTarea(tarea.id, manana, '09:00', durMin);
    setAgendandoId(null);
    if (ok && totalTareas <= 1) onClose();
  };

  const handleAgendarManual = async (tarea: TareaRecord) => {
    if (!fechaManual || !horaManual) return;
    const durMin = Math.max(30, Math.round((Number(tarea.horas_estimadas) || 1) * 60));
    triggerHaptic('light');
    setAgendandoId(tarea.id);
    const ok = await onAgendarTarea(tarea.id, fechaManual, horaManual, durMin);
    setAgendandoId(null);
    if (ok) {
      setTareaSelectorId(null);
      if (totalTareas <= 1) onClose();
    }
  };

  const renderTarjeta = (tarea: TareaRecord, esVencida: boolean) => {
    const durMin = Math.max(30, Math.round((Number(tarea.horas_estimadas) || 1) * 60));
    const selectorAbierto = tareaSelectorId === tarea.id;
    const procesando = agendandoId === tarea.id;

    return (
      <div
        key={`mob-backlog-${tarea.id}`}
        className={`p-3 rounded-xl bg-[#040711]/80 border ${
          esVencida ? 'border-amber-500/35' : 'border-slate-800/60'
        } space-y-2.5`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-0.5">
              {tarea.es_mav && (
                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-[9px] font-semibold text-sky-300 uppercase">
                  MAV
                </span>
              )}
              <span className="font-mono tabular-nums text-[10px] text-slate-400">
                {tarea.codigo_legado}
              </span>
              <span className="font-mono tabular-nums text-[10px] text-slate-400 inline-flex items-center gap-0.5">
                <Clock className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                {durMin}m
              </span>
            </div>
            <p className="text-xs font-semibold text-slate-100 leading-snug">
              {tarea.nombre_tarea_actividad}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={procesando}
            onClick={() => void handleAgendarEnHueco(tarea)}
            className="flex-1 min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{procesando ? 'Agendando...' : 'En hueco libre'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              if (selectorAbierto) {
                setTareaSelectorId(null);
              } else {
                setFechaManual(fechaSeleccionada);
                setHoraManual('09:00');
                setTareaSelectorId(tarea.id);
              }
            }}
            aria-expanded={selectorAbierto}
            className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
              selectorAbierto
                ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-slate-300'
            }`}
          >
            <CalendarPlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Elegir hora</span>
          </button>
        </div>

        {selectorAbierto && (
          <div className="pt-1 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06]">
            <input
              type="date"
              value={fechaManual}
              onChange={(e) => setFechaManual(e.target.value)}
              aria-label="Fecha para agendar"
              className="flex-1 min-w-[120px] min-h-[40px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500/60"
            />
            <input
              type="time"
              value={horaManual}
              onChange={(e) => setHoraManual(e.target.value)}
              aria-label="Hora para agendar"
              className="w-24 min-h-[40px] bg-white/[0.04] border border-white/[0.1] rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500/60"
            />
            <button
              type="button"
              disabled={procesando}
              onClick={() => void handleAgendarManual(tarea)}
              className="min-h-[44px] sm:min-h-[36px] px-3 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/40 text-sky-100 text-xs font-semibold transition-colors cursor-pointer active:scale-95 disabled:opacity-50"
            >
              Agendar
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="backlog-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.16, ease: EASE_IOS } }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 z-[10001] bg-slate-950/70"
          />
          <motion.div
            key="backlog-sheet-card"
            role="dialog"
            aria-modal="true"
            aria-label="Tareas por agendar"
            drag="y"
            dragConstraints={{ top: 0 }}
            dragElastic={0.2}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 400) {
                onClose();
              }
            }}
            initial={{ opacity: 0, y: '100%' }}
            animate={{ opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }}
            exit={{ opacity: 0, y: '100%', transition: { duration: 0.16, ease: EASE_IOS_EXIT } }}
            className="fixed inset-x-0 bottom-0 z-[10002] rounded-t-2xl bg-[#0D1526] border-t border-slate-800/80 shadow-cobalt-3 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] max-h-[85dvh] flex flex-col gap-3 text-slate-100 transform-gpu"
          >
            <div
              aria-hidden="true"
              className="w-10 h-1 rounded-full bg-slate-700/80 mx-auto shrink-0"
            />

            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Inbox className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-100 truncate">
                    Por Agendar
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    Día activo: {formatearFechaCortaEs(fechaSeleccionada)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                aria-label="Cerrar Por Agendar"
              >
                <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            {totalTareas > 3 && (
              <div className="relative shrink-0">
                <Search
                  className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Filtrar tareas pendientes..."
                  aria-label="Filtrar tareas por agendar"
                  className="w-full min-h-[40px] bg-[#040711]/80 border border-slate-800/70 focus:border-sky-500/60 rounded-xl pl-8 pr-3 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none"
                />
              </div>
            )}

            <div className="flex-1 overflow-y-auto custom-scrollbar space-y-3 pr-0.5">
              {vencidasFiltradas.length === 0 && sinHoraFiltradas.length === 0 ? (
                <div className="py-10 text-center space-y-2">
                  <Inbox className="w-7 h-7 text-slate-500 mx-auto" strokeWidth={1.75} aria-hidden="true" />
                  <p className="text-xs font-semibold text-slate-300">
                    {query ? 'Sin coincidencias para tu búsqueda' : 'Sin tareas pendientes de agendar'}
                  </p>
                  {query && (
                    <button
                      type="button"
                      onClick={() => setBusqueda('')}
                      className="min-h-[36px] px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-xs font-semibold cursor-pointer"
                    >
                      Limpiar filtro
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {vencidasFiltradas.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-amber-400">
                        <AlertTriangle className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                        <span>Vencidas ({vencidasFiltradas.length})</span>
                      </div>
                      {vencidasFiltradas.map((t) => renderTarjeta(t, true))}
                    </div>
                  )}

                  {sinHoraFiltradas.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                        Sin hora asignada ({sinHoraFiltradas.length})
                      </div>
                      {sinHoraFiltradas.map((t) => renderTarjeta(t, false))}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
