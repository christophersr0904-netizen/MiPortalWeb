import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PlanSuenoConfig, RegistroSuenoRecord } from '../../types';
import {
  calcularResumenSemanalSueno,
  formatearDuracionHorasMin,
  obtenerRangoSemanaLunesADomingo
} from '../../utils/suenoHelpers';
import {
  calcularCoordenadasBandaSueno,
  desplazarFechaIso,
  formatearDiaCortoSueno,
  formatearRangoSemanaCorto,
  SUENO_ESTADO_STYLES
} from '../../utils/suenoUiHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';

interface TabSuenoSemanaProps {
  fechaReferencia: string;
  onCambiarSemana: (nuevaFechaReferencia: string) => void;
  onSeleccionarDia: (fechaClave: string) => void;
  registros: RegistroSuenoRecord[];
  planConfig: PlanSuenoConfig;
}

// Marcas sobre eje 18h [18:00 = 0%, 12:00 = 100%]
const MARCAS_EJE_SEMANA = [
  { label: '20:00', pct: 11.11 },
  { label: '23:00', pct: 27.78 },
  { label: '02:00', pct: 44.44 },
  { label: '05:00', pct: 61.11 },
  { label: '08:00', pct: 77.78 },
  { label: '11:00', pct: 94.44 }
] as const;

export const TabSuenoSemana: React.FC<TabSuenoSemanaProps> = ({
  fechaReferencia,
  onCambiarSemana,
  onSeleccionarDia,
  registros,
  planConfig
}) => {
  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const fechasSemana = useMemo(
    () => obtenerRangoSemanaLunesADomingo(fechaReferencia),
    [fechaReferencia]
  );

  const resumen = useMemo(
    () => calcularResumenSemanalSueno(registros, fechaReferencia, planConfig),
    [registros, fechaReferencia, planConfig]
  );

  const metaSemanalTotalMin = useMemo(
    () => resumen.dias.reduce((acc, d) => acc + d.metaMin, 0),
    [resumen.dias]
  );

  const totalEfectivoMin = useMemo(
    () =>
      resumen.dias.reduce(
        (acc, d) =>
          acc + (planConfig.incluir_siestas_en_balance ? d.duracionTotalMin : d.duracionNocturnaMin),
        0
      ),
    [resumen.dias, planConfig.incluir_siestas_en_balance]
  );

  const esSemanaActual = fechasSemana.includes(hoyIso);

  const colorBalance =
    resumen.balanceSemanalMin >= 0
      ? 'text-emerald-300'
      : resumen.balanceSemanalMin >= -120
      ? 'text-amber-300'
      : 'text-rose-300';

  return (
    <div className="space-y-4">
      {/* Selector de semana L-D */}
      <div className="flex items-center justify-between gap-2 bg-[#040711]/70 border border-slate-800/50 rounded-xl p-1.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onCambiarSemana(desplazarFechaIso(fechaReferencia, -7));
          }}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.04] transition cursor-pointer"
          aria-label="Semana anterior"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div className="flex items-center gap-2">
          <span className="text-xs sm:text-sm font-mono tabular-nums font-medium text-slate-100">
            {formatearRangoSemanaCorto(fechasSemana)}
          </span>
          {!esSemanaActual && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onCambiarSemana(hoyIso);
              }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 transition cursor-pointer"
            >
              Esta semana
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onCambiarSemana(desplazarFechaIso(fechaReferencia, 7));
          }}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.04] transition cursor-pointer"
          aria-label="Semana siguiente"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* 4 KPIs compactos */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">
            Total {planConfig.incluir_siestas_en_balance ? '(+siestas)' : '(nocturno)'}
          </p>
          <p className="text-sm sm:text-base font-semibold font-mono tabular-nums text-slate-100 mt-0.5">
            {formatearDuracionHorasMin(totalEfectivoMin)}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500">
            Meta {formatearDuracionHorasMin(metaSemanalTotalMin)}
          </p>
        </div>

        <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Promedio nocturno</p>
          <p className="text-sm sm:text-base font-semibold font-mono tabular-nums text-sky-300 mt-0.5">
            {resumen.diasRegistrados > 0
              ? formatearDuracionHorasMin(resumen.promedioNocturnoMin)
              : '--'}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500">
            {resumen.diasRegistrados}/7 noches
          </p>
        </div>

        <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Balance semanal</p>
          <p className={`text-sm sm:text-base font-semibold font-mono tabular-nums mt-0.5 ${colorBalance}`}>
            {resumen.diasRegistrados > 0
              ? formatearDuracionHorasMin(resumen.balanceSemanalMin, true)
              : '--'}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500">
            {resumen.deudaSemanalMin > 0
              ? `Deuda ${formatearDuracionHorasMin(resumen.deudaSemanalMin)}`
              : 'Sin deuda'}
          </p>
        </div>

        <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-2.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Regularidad</p>
          <p className="text-sm sm:text-base font-semibold font-mono tabular-nums text-indigo-300 mt-0.5">
            {resumen.diasRegistrados >= 2 ? `${resumen.regularidadPct}%` : '--'}
          </p>
          <p className="text-[10px] font-mono tabular-nums text-slate-500">
            Jetlag: {resumen.jetlagSocialMin !== null ? `${resumen.jetlagSocialMin}m` : '--'}
          </p>
        </div>
      </div>

      {/* Gráfico horizontal de bandas L-D */}
      <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="w-14 shrink-0 text-[10px] font-medium text-slate-400">Dia</div>
          <div className="relative flex-1 h-4 text-[10px] font-mono tabular-nums text-slate-400">
            {MARCAS_EJE_SEMANA.map((m, idx) => (
              <span
                key={m.label}
                style={{ left: `${m.pct}%`, transform: 'translateX(-50%)' }}
                className={`absolute top-0 ${idx % 2 === 1 ? 'hidden sm:inline' : ''}`}
              >
                {m.label}
              </span>
            ))}
          </div>
          <div className="w-20 shrink-0 text-right text-[10px] font-medium text-slate-400">
            Duracion
          </div>
        </div>

        <div className="divide-y divide-slate-800/40">
          {resumen.dias.map((dia) => {
            const bandaPlan = calcularCoordenadasBandaSueno(
              dia.planHoraDormir,
              dia.planHoraDespertar
            );
            const tieneReal = Boolean(dia.registro?.hora_dormir && dia.registro?.hora_despertar);
            const bandaReal = tieneReal && dia.registro
              ? calcularCoordenadasBandaSueno(dia.registro.hora_dormir, dia.registro.hora_despertar)
              : null;
            const estilo = SUENO_ESTADO_STYLES[dia.estado];
            const esHoy = dia.fecha === hoyIso;

            return (
              <button
                key={dia.fecha}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  onSeleccionarDia(dia.fecha);
                }}
                className={`w-full min-h-[44px] py-1.5 flex items-center gap-2 text-left rounded-lg hover:bg-white/[0.03] transition cursor-pointer ${
                  esHoy ? 'bg-sky-500/[0.05]' : ''
                }`}
              >
                <div className="w-14 shrink-0 flex items-center gap-1.5 pl-1">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${estilo.dotClass}`} />
                  <span
                    className={`text-[11px] font-mono tabular-nums ${
                      esHoy ? 'text-sky-300 font-semibold' : 'text-slate-300'
                    }`}
                  >
                    {formatearDiaCortoSueno(dia.fecha)}
                  </span>
                </div>

                <div className="relative flex-1 h-6 rounded-md bg-slate-900/70 border border-slate-800/50 overflow-hidden">
                  {/* Banda fantasma Plan */}
                  <div
                    style={{ left: `${bandaPlan.leftPct}%`, width: `${bandaPlan.widthPct}%` }}
                    className="absolute top-0.5 bottom-0.5 rounded border border-dashed border-slate-600/70 bg-slate-700/15"
                  />
                  {/* Banda sólida Real */}
                  {bandaReal && bandaReal.widthPct > 0 && (
                    <div
                      style={{ left: `${bandaReal.leftPct}%`, width: `${bandaReal.widthPct}%` }}
                      className={`absolute top-1 bottom-1 rounded border ${estilo.barClass}`}
                    />
                  )}
                </div>

                <div className="w-20 shrink-0 flex items-center justify-end gap-1 pr-1">
                  {tieneReal ? (
                    <>
                      <span className="text-[11px] font-mono tabular-nums text-slate-200">
                        {formatearDuracionHorasMin(dia.duracionNocturnaMin)}
                      </span>
                      {dia.duracionSiestasMin > 0 && (
                        <span className="px-1 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[9px] font-mono tabular-nums">
                          +{dia.duracionSiestasMin}m
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-slate-600">--</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-1 text-[10px] text-slate-500">
          <span>Toca cualquier dia para editar su descanso</span>
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-2 rounded-sm border border-dashed border-slate-500 inline-block" />
              Plan
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-2 rounded-sm bg-emerald-500/80 inline-block" />
              Real
            </span>
          </span>
        </div>
      </div>
    </div>
  );
};
