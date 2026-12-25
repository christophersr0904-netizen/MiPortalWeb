/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarDatePickerPopover.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-UX-CAL-05 (Popover Mini-Calendario y Selector Mes/Año)
 * DESCRIPCIÓN: Popover compacto Cobalt Aerodynamic con vista de Días y vista
 *              rápida de Meses/Años (grilla 3×4) para saltar en 2 clics.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, Calendar, X } from 'lucide-react';
import { DURATION_MICRO, EASE_IOS, EASE_IOS_EXIT } from '../../constants/motionPresets';
import {
  obtenerRangoVisible,
  crearFechaMediodia
} from '../../hooks/useCalendarEngine';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { MESES_ES } from './calendarStyles';

const LETRAS_DIAS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const;
const MESES_CORTOS = [
  'Ene', 'Feb', 'Mar', 'Abr',
  'May', 'Jun', 'Jul', 'Ago',
  'Sep', 'Oct', 'Nov', 'Dic'
] as const;

interface CalendarDatePickerPopoverProps {
  isOpen: boolean;
  fechaAncla: Date;
  hoyIso: string;
  onSelectDate: (fechaIso: string) => void;
  onIrAHoy: () => void;
  onClose: () => void;
}

export const CalendarDatePickerPopover: React.FC<CalendarDatePickerPopoverProps> = ({
  isOpen,
  fechaAncla,
  hoyIso,
  onSelectDate,
  onIrAHoy,
  onClose
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [modo, setModo] = useState<'dias' | 'meses'>('dias');
  const [cursorMes, setCursorMes] = useState<Date>(() =>
    new Date(fechaAncla.getFullYear(), fechaAncla.getMonth(), 1, 12, 0, 0)
  );

  // Sincronizar cursor interno al abrir el popover
  useEffect(() => {
    if (isOpen) {
      setModo('dias');
      setCursorMes(new Date(fechaAncla.getFullYear(), fechaAncla.getMonth(), 1, 12, 0, 0));
    }
  }, [isOpen, fechaAncla]);

  // Cierre por clic fuera o tecla Escape
  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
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
  }, [isOpen, onClose]);

  const fechasGrid = useMemo(
    () => obtenerRangoVisible(cursorMes, 'mes').fechas,
    [cursorMes]
  );

  const fechaAnclaIso = formatFechaIsoLocal(fechaAncla);
  const anioCursor = cursorMes.getFullYear();
  const mesCursor = cursorMes.getMonth();

  const navegarMes = (delta: number) => {
    setCursorMes((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1, 12, 0, 0));
  };

  const navegarAnio = (delta: number) => {
    setCursorMes((prev) => new Date(prev.getFullYear() + delta, prev.getMonth(), 1, 12, 0, 0));
  };

  const handleSeleccionarMes = (mesIdx: number) => {
    // Mantener día actual acotado al último día del mes destino
    const ultimoDiaMesDestino = new Date(anioCursor, mesIdx + 1, 0).getDate();
    const diaObjetivo = Math.min(fechaAncla.getDate(), ultimoDiaMesDestino);
    const nuevaFecha = crearFechaMediodia(new Date(anioCursor, mesIdx, diaObjetivo, 12, 0, 0));
    onSelectDate(formatFechaIsoLocal(nuevaFecha));
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="cal-date-picker-popover"
          ref={containerRef}
          role="dialog"
          aria-label="Selector rápido de fecha, mes y año"
          initial={{ opacity: 0, scale: 0.97, y: -4 }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            transition: { duration: DURATION_MICRO, ease: EASE_IOS }
          }}
          exit={{
            opacity: 0,
            scale: 0.97,
            y: -3,
            transition: { duration: 0.11, ease: EASE_IOS_EXIT }
          }}
          style={{ transformOrigin: 'top left' }}
          className="fixed inset-x-3 top-28 mx-auto max-w-[320px] md:absolute md:inset-x-auto md:left-0 md:top-full md:mt-1.5 md:w-[276px] md:mx-0 bg-[#0D1526] border border-slate-800/80 rounded-xl shadow-cobalt-3 p-3.5 z-[9990] text-slate-200 select-none transform-gpu will-change-[transform,opacity]"
        >
      {/* Cabecera de navegación interna + cierre unificado */}
      <div className="flex items-center justify-between gap-1 mb-2.5">
        <div className="flex items-center gap-0.5 min-w-0">
          <button
            type="button"
            onClick={() => (modo === 'dias' ? navegarMes(-1) : navegarAnio(-1))}
            className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            aria-label={modo === 'dias' ? 'Mes anterior' : 'Año anterior'}
            title={modo === 'dias' ? 'Mes anterior' : 'Año anterior'}
          >
            <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setModo((prev) => (prev === 'dias' ? 'meses' : 'dias'))}
            className="min-h-[36px] sm:min-h-0 px-2 py-0.5 rounded-md text-xs font-semibold text-slate-100 hover:text-sky-300 hover:bg-white/[0.05] transition-colors cursor-pointer font-mono tabular-nums truncate focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            title={
              modo === 'dias'
                ? 'Cambiar a selector rápido de Mes y Año'
                : 'Volver al mini-calendario de días'
            }
          >
            {modo === 'dias' ? `${MESES_ES[mesCursor]} ${anioCursor}` : `${anioCursor}`}
          </button>

          <button
            type="button"
            onClick={() => (modo === 'dias' ? navegarMes(1) : navegarAnio(1))}
            className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            aria-label={modo === 'dias' ? 'Mes siguiente' : 'Año siguiente'}
            title={modo === 'dias' ? 'Mes siguiente' : 'Año siguiente'}
          >
            <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          aria-label="Cerrar selector de fecha"
          title="Cerrar (Esc)"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {/* Cuerpo: Vista Días vs Vista Meses/Años */}
      {modo === 'dias' ? (
        <div>
          <div className="grid grid-cols-7 gap-0.5 mb-1">
            {LETRAS_DIAS.map((letra) => (
              <div
                key={letra}
                className="text-center text-[10px] font-mono font-medium text-slate-400 py-0.5"
              >
                {letra}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-0.5">
            {fechasGrid.map((fIso) => {
              const [, m, d] = fIso.split('-').map(Number);
              const esDelMes = m - 1 === mesCursor;
              const esHoy = fIso === hoyIso;
              const esSeleccionado = fIso === fechaAnclaIso;

              return (
                <button
                  key={fIso}
                  type="button"
                  onClick={() => {
                    onSelectDate(fIso);
                    onClose();
                  }}
                  className={`min-h-[36px] sm:min-h-0 sm:h-7 rounded-lg font-mono tabular-nums text-[11px] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                    esSeleccionado
                      ? 'bg-sky-500 text-white font-bold shadow-[0_0_10px_rgba(56,189,248,0.4)]'
                      : esHoy
                      ? 'ring-1 ring-sky-400/70 bg-sky-500/12 text-sky-300 font-semibold hover:bg-sky-500/20'
                      : esDelMes
                      ? 'text-slate-200 hover:bg-white/[0.07]'
                      : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.03]'
                  }`}
                >
                  {d}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {MESES_CORTOS.map((mesLabel, idx) => {
            const esMesAncla =
              anioCursor === fechaAncla.getFullYear() && idx === fechaAncla.getMonth();
            return (
              <button
                key={mesLabel}
                type="button"
                onClick={() => handleSeleccionarMes(idx)}
                className={`min-h-[36px] sm:min-h-0 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  esMesAncla
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/35 font-semibold'
                    : 'text-slate-300 hover:text-sky-200 hover:bg-white/[0.06] border border-transparent'
                }`}
              >
                {mesLabel}
              </button>
            );
          })}
        </div>
      )}

      {/* Pie: Ir a Hoy */}
      <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono text-slate-400 truncate">
          {modo === 'dias' ? 'Clic en mes para cambiar año' : 'Selecciona un mes'}
        </span>
        <button
          type="button"
          onClick={() => {
            onIrAHoy();
            onClose();
          }}
          className="min-h-[36px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 rounded-lg text-[11px] font-medium text-sky-300 hover:text-sky-200 hover:bg-sky-500/12 inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
        >
          <Calendar className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Ir a Hoy</span>
        </button>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
