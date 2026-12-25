/**
 * ============================================================================
 * ARCHIVO: src/components/Calendario/CalendarCapacityBar.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-03 (Fase 3 — Micro-Barra de Capacidad y Sobrecarga)
 * DESCRIPCIÓN: Franja compacta Cobalt con carga ocupada vs capacidad diaria,
 *              ajuste rápido inline (-/+ 1..18h) y sugerencia 1-toque para
 *              aligerar el día cuando existe sobrecarga.
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Minus, Plus, SlidersHorizontal } from 'lucide-react';
import type { CalendarEventItem, CargaDiariaInfo } from '../../hooks/useCalendarEngine';
import {
  CAPACIDAD_DIARIA_MAX_HORAS,
  CAPACIDAD_DIARIA_MIN_HORAS
} from '../../utils/calendarConfigHelpers';
import { seleccionarSugerenciaAligerarDia } from '../../utils/calendarReprogramacionHelpers';
import { triggerHaptic } from '../../utils/haptics';

export interface CalendarCapacityBarProps {
  carga?: CargaDiariaInfo;
  capacidadActualHoras: number;
  eventosDelDia: readonly CalendarEventItem[];
  onCambiarCapacidad: (nuevaCapacidadHoras: number) => void;
  onMoverSugerenciaAManana: (evento: CalendarEventItem) => void;
}

function formatearHorasCompactas(horas: number): string {
  const redondeado = Math.round(horas * 10) / 10;
  return Number.isInteger(redondeado) ? `${redondeado}h` : `${redondeado.toFixed(1)}h`;
}

const CalendarCapacityBarComponent: React.FC<CalendarCapacityBarProps> = ({
  carga,
  capacidadActualHoras,
  eventosDelDia,
  onCambiarCapacidad,
  onMoverSugerenciaAManana
}) => {
  const [editandoCapacidad, setEditandoCapacidad] = useState(false);

  const ocupadas = carga?.horasComprometidas ?? 0;
  const capacidad = carga?.capacidadHoras ?? capacidadActualHoras;
  const porcentaje = capacidad > 0 ? Math.round((ocupadas / capacidad) * 100) : 0;
  const excesoHoras = Math.max(0, Number((ocupadas - capacidad).toFixed(1)));
  const libresHoras = Math.max(0, Number((capacidad - ocupadas).toFixed(1)));
  const enSobrecarga = ocupadas > capacidad;

  const sugerencia = useMemo(
    () => (enSobrecarga ? seleccionarSugerenciaAligerarDia(eventosDelDia) : null),
    [enSobrecarga, eventosDelDia]
  );

  const barraColor = enSobrecarga
    ? 'bg-rose-500/85'
    : porcentaje >= 80
    ? 'bg-amber-400/85'
    : 'bg-sky-400/85';

  return (
    <div className="bg-[#0D1526] border border-slate-800/40 rounded-xl px-3 py-2 space-y-1.5 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono tabular-nums text-xs font-semibold text-slate-200">
            {formatearHorasCompactas(ocupadas)}
          </span>
          <span className="text-slate-600 text-xs">/</span>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('selection');
              setEditandoCapacidad((prev) => !prev);
            }}
            aria-expanded={editandoCapacidad}
            aria-label="Ajustar capacidad diaria"
            title="Ajustar capacidad diaria"
            className="min-h-[36px] sm:min-h-[26px] inline-flex items-center gap-1 px-2 sm:px-1.5 py-0.5 rounded-md bg-white/[0.04] hover:bg-sky-500/15 border border-white/[0.08] hover:border-sky-500/30 font-mono tabular-nums text-xs font-semibold text-sky-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          >
            <span>{formatearHorasCompactas(capacidad)}</span>
            <SlidersHorizontal className="w-3 h-3 opacity-75" strokeWidth={1.75} aria-hidden="true" />
          </button>

          {enSobrecarga ? (
            <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[11px] font-medium text-rose-300">
              <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>+{formatearHorasCompactas(excesoHoras)} sobrecarga</span>
            </span>
          ) : (
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {formatearHorasCompactas(libresHoras)} libres
            </span>
          )}
        </div>

        {editandoCapacidad && (
          <div className="flex items-center gap-1" role="group" aria-label="Ajuste de capacidad diaria">
            <button
              type="button"
              disabled={capacidadActualHoras <= CAPACIDAD_DIARIA_MIN_HORAS}
              onClick={() => {
                triggerHaptic('selection');
                onCambiarCapacidad(Math.max(CAPACIDAD_DIARIA_MIN_HORAS, Math.round(capacidadActualHoras - 1)));
              }}
              className="min-h-[36px] min-w-[36px] rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
              aria-label="Reducir capacidad en 1 hora"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <span className="font-mono tabular-nums text-xs text-sky-300 px-1.5">
              {formatearHorasCompactas(capacidadActualHoras)}
            </span>
            <button
              type="button"
              disabled={capacidadActualHoras >= CAPACIDAD_DIARIA_MAX_HORAS}
              onClick={() => {
                triggerHaptic('selection');
                onCambiarCapacidad(Math.min(CAPACIDAD_DIARIA_MAX_HORAS, Math.round(capacidadActualHoras + 1)));
              }}
              className="min-h-[36px] min-w-[36px] rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-slate-200 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
              aria-label="Aumentar capacidad en 1 hora"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Micro-barra de progreso */}
      <div className="w-full h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[transform,opacity,background-color] duration-200 ${barraColor}`}
          style={{ width: `${Math.min(100, Math.max(0, porcentaje))}%` }}
        />
      </div>

      {/* Sugerencia discreta accionable ante sobrecarga */}
      {enSobrecarga && sugerencia && (
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.05]">
          <p className="text-[11px] text-amber-200/90 truncate min-w-0">
            Sugerencia: mover <span className="font-semibold text-slate-100">&lsquo;{sugerencia.titulo}&rsquo;</span> a mañana
          </p>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onMoverSugerenciaAManana(sugerencia);
            }}
            className="min-h-[36px] px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
          >
            <span>Mover</span>
            <ArrowRight className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export const CalendarCapacityBar = React.memo(CalendarCapacityBarComponent);
CalendarCapacityBar.displayName = 'CalendarCapacityBar';
