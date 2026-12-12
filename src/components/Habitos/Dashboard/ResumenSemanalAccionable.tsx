import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  Flame,
  ShieldCheck,
  SlidersHorizontal
} from 'lucide-react';
import type { ActividadPersonal, HabitoLogRecord } from '../../../types';
import { calcularResumenSemanalHabitos } from '../../../utils/resumenSemanalHabitosHelpers';

export interface ResumenSemanalAccionableProps {
  actividades: ActividadPersonal[];
  logs: HabitoLogRecord[];
  onAjustarHabito?: (actividad: ActividadPersonal) => void;
}

export const ResumenSemanalAccionable: React.FC<ResumenSemanalAccionableProps> = ({
  actividades,
  logs,
  onAjustarHabito
}) => {
  const resumen = useMemo(
    () => calcularResumenSemanalHabitos(actividades, logs),
    [actividades, logs]
  );

  return (
    <section
      id="resumen-semanal-accionable-habitos"
      aria-label="Resumen Semanal Accionable"
      className="grid grid-cols-1 md:grid-cols-3 gap-3"
    >
      {/* Tarjeta 1: Consistencia Semanal */}
      <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Consistencia Semanal
          </span>
          <span className="w-7 h-7 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
            <Activity className="w-4 h-4" strokeWidth={1.75} />
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-black font-mono tabular-nums text-sky-300">
              {resumen.consistenciaSemanalPct}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {resumen.totalCheckinsSemana} check-ins (7d)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#040711] overflow-hidden border border-slate-800/60">
            <div
              className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                resumen.consistenciaSemanalPct >= 75 ? 'bg-emerald-400' : 'bg-sky-500'
              }`}
              style={{ width: `${resumen.consistenciaSemanalPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Tarjeta 2: Hábitos en Riesgo de Caída */}
      <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Hábitos en Riesgo de Caída
          </span>
          <span className="w-7 h-7 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <AlertTriangle className="w-4 h-4" strokeWidth={1.75} />
          </span>
        </div>

        {resumen.habitosEnRiesgo.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-emerald-300 py-1">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-400" strokeWidth={1.75} />
            <span>Sin hábitos críticos en los últimos 7 días.</span>
          </div>
        ) : (
          <div className="space-y-1.5">
            {resumen.habitosEnRiesgo.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-[#040711]/70 border border-slate-800/70"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-slate-200 truncate">{item.nombre}</p>
                  <span className="text-[10px] font-mono tabular-nums text-amber-300/90">
                    {item.checkins7d}/7 días · Racha {item.rachaActual}d
                  </span>
                </div>
                {onAjustarHabito && (
                  <button
                    type="button"
                    onClick={() => onAjustarHabito(item.actividad)}
                    className="min-h-[36px] px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-[11px] font-semibold inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0"
                    title={`Ajustar ${item.nombre}`}
                  >
                    <SlidersHorizontal className="w-3 h-3" strokeWidth={1.75} />
                    <span>Ajustar</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tarjeta 3: Racha Más Fuerte y Recuperación */}
      <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Racha Líder y Recuperación
          </span>
          <span className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <Flame className="w-4 h-4" strokeWidth={1.75} />
          </span>
        </div>

        <div className="space-y-1.5">
          {resumen.rachaMasFuerte ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-bold text-slate-100 truncate">
                {resumen.rachaMasFuerte.nombre}
              </span>
              <span className="text-lg font-black font-mono tabular-nums text-amber-400 shrink-0">
                {resumen.rachaMasFuerte.racha}d
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-400">Aún sin racha activa registrada.</p>
          )}

          <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/60 text-[11px] font-mono tabular-nums">
            <span className="text-slate-400 font-sans">Recuperación Never Miss Twice</span>
            <span className="font-bold text-emerald-400">{resumen.tasaRecuperacionPct}%</span>
          </div>
        </div>
      </div>
    </section>
  );
};
