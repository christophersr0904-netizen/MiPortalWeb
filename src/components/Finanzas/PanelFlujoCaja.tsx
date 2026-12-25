/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/PanelFlujoCaja.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-05 (Fase 5 — Flujo de Caja Temporal con SVG Nativo)
 * DESCRIPCIÓN: Selector Mensual/Trimestral/Anual, gráfica SVG nativa (0 deps)
 *              con tap-to-inspect, tabla desktop y tarjetas móviles sin scroll X.
 * ============================================================================
 */

import React, { memo, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { TrendingUp, AlertTriangle } from 'lucide-react';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import {
  calcularFlujoCajaPorPeriodos,
  type GranularidadFlujoCaja,
  type FilaFlujoCajaPeriodo
} from '../../utils/flujoCajaHelpers';
import type {
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  CuentaFinancieraRecord
} from '../../types';

export interface PanelFlujoCajaProps {
  saldoLiquidoActualPen: number;
  gastos: GastoRecord[];
  ingresos: IngresoRecord[];
  cuotas: CuotaRecord[];
  cuentas: CuentaFinancieraRecord[];
  tcUsd: number;
  tcEur: number;
  filasMensualesPrecalculadas?: FilaFlujoCajaPeriodo[];
}

const OPCIONES_GRANULARIDAD: Array<{ id: GranularidadFlujoCaja; label: string }> = [
  { id: 'MENSUAL', label: 'Mensual' },
  { id: 'TRIMESTRAL', label: 'Trimestral' },
  { id: 'ANUAL', label: 'Anual' }
];

function fmtPen(n: number): string {
  const signo = n < 0 ? '-' : '';
  return `${signo}S/ ${Math.abs(n).toLocaleString('es-PE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

const PanelFlujoCajaComponent: React.FC<PanelFlujoCajaProps> = ({
  saldoLiquidoActualPen,
  gastos,
  ingresos,
  cuotas,
  cuentas,
  tcUsd,
  tcEur,
  filasMensualesPrecalculadas
}) => {
  const [granularidad, setGranularidad] = useState<GranularidadFlujoCaja>('MENSUAL');
  const [claveSeleccionada, setClaveSeleccionada] = useState<string | null>(null);

  const filas = useMemo(() => {
    if (granularidad === 'MENSUAL' && filasMensualesPrecalculadas) {
      return filasMensualesPrecalculadas;
    }
    return calcularFlujoCajaPorPeriodos({
      granularidad,
      saldoLiquidoActualPen,
      gastos,
      ingresos,
      cuotas,
      cuentas,
      tcUsd,
      tcEur
    });
  }, [
    granularidad,
    filasMensualesPrecalculadas,
    saldoLiquidoActualPen,
    gastos,
    ingresos,
    cuotas,
    cuentas,
    tcUsd,
    tcEur
  ]);

  const filaActiva: FilaFlujoCajaPeriodo | null = useMemo(() => {
    if (filas.length === 0) return null;
    if (claveSeleccionada) {
      const match = filas.find((f) => f.clave === claveSeleccionada);
      if (match) return match;
    }
    return filas.find((f) => f.esActual) || filas[0];
  }, [filas, claveSeleccionada]);

  // Geometría SVG nativa (responsiva)
  const svgMetrics = useMemo(() => {
    const width = 680;
    const height = 210;
    const padL = 16;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;

    let maxVal = 100;
    let minVal = 0;

    for (const f of filas) {
      const ingTot = f.ingresosRealesPen + f.ingresosProgramadosPen;
      const egrTot =
        f.egresosRealesPen + f.egresosProgramadosPen + f.cuotasPendientesPen + f.desgravamenEstimadoPen;
      maxVal = Math.max(maxVal, ingTot, egrTot, f.saldoFinalProyectadoPen);
      minVal = Math.min(minVal, f.saldoFinalProyectadoPen, 0);
    }

    const rango = Math.max(maxVal - minVal, 1);
    const yScale = (val: number): number => padT + ((maxVal - val) / rango) * innerH;
    const zeroY = yScale(0);

    const colW = filas.length > 0 ? innerW / filas.length : innerW;
    const barW = Math.min(18, Math.max(6, colW * 0.24));

    const puntos = filas.map((f, idx) => {
      const cx = padL + idx * colW + colW / 2;
      const ingTot = f.ingresosRealesPen + f.ingresosProgramadosPen;
      const egrTot =
        f.egresosRealesPen + f.egresosProgramadosPen + f.cuotasPendientesPen + f.desgravamenEstimadoPen;
      const yIng = yScale(ingTot);
      const yEgr = yScale(egrTot);
      const ySaldo = yScale(f.saldoFinalProyectadoPen);

      return {
        fila: f,
        cx,
        colX: padL + idx * colW,
        colW,
        barW,
        ingY: Math.min(yIng, zeroY),
        ingH: Math.max(2, Math.abs(zeroY - yIng)),
        egrY: Math.min(yEgr, zeroY),
        egrH: Math.max(2, Math.abs(zeroY - yEgr)),
        saldoY: ySaldo
      };
    });

    const polylinePoints = puntos.map((p) => `${p.cx.toFixed(1)},${p.saldoY.toFixed(1)}`).join(' ');

    return { width, height, padL, padR, padB, zeroY, puntos, polylinePoints };
  }, [filas]);

  const hayAlgunDeficit = useMemo(() => filas.some((f) => f.enDeficit), [filas]);

  return (
    <section
      id="panel-flujo-caja-periodos"
      className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 rounded-xl p-4 space-y-4"
    >
      {/* Cabecera + Selector de Granularidad */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Flujo de Caja Proyectado</span>
            {hayAlgunDeficit && (
              <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/35 inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                <span>Déficit detectado</span>
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Toca cualquier periodo para inspeccionar ingresos, egresos, cuotas y saldo proyectado en PEN.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Granularidad de flujo de caja"
          className="inline-flex items-center p-1 rounded-xl bg-[#040711] border border-slate-800/80 gap-1 self-start sm:self-auto"
        >
          {OPCIONES_GRANULARIDAD.map((op) => {
            const activo = granularidad === op.id;
            return (
              <button
                key={op.id}
                type="button"
                role="tab"
                aria-selected={activo}
                onClick={() => {
                  setGranularidad(op.id);
                  setClaveSeleccionada(null);
                }}
                className={`relative min-h-[40px] sm:min-h-[32px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activo ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {activo && (
                  <motion.span
                    layoutId="flujo-caja-granularidad-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
                  />
                )}
                <span className="relative z-10">{op.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Gráfica Temporal SVG Nativa (0 dependencias externas) */}
      <div className="bg-[#040711]/80 border border-slate-800/80 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500/80" />
              <span>Ingresos</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-500/80" />
              <span>Egresos + Cuotas</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-0.5 bg-sky-400 rounded-full" />
              <span>Saldo Final Proyectado</span>
            </span>
          </div>
          <span className="font-mono tabular-nums text-[10px] text-slate-400">Moneda base: PEN</span>
        </div>

        <div className="w-full overflow-x-auto custom-scrollbar pb-1">
          <svg
            viewBox={`0 0 ${svgMetrics.width} ${svgMetrics.height}`}
            className="w-full min-w-[540px] h-44 sm:h-52 select-none"
            role="img"
            aria-label="Gráfica temporal de flujo de caja"
          >
          {/* Línea de referencia S/ 0 */}
          <line
            x1={svgMetrics.padL}
            y1={svgMetrics.zeroY}
            x2={svgMetrics.width - svgMetrics.padR}
            y2={svgMetrics.zeroY}
            stroke="rgba(148, 163, 184, 0.28)"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {/* Barras por periodo + zona interactiva tap-to-inspect */}
          {svgMetrics.puntos.map((p) => {
            const esSel = filaActiva?.clave === p.fila.clave;
            return (
              <g
                key={p.fila.clave}
                role="button"
                tabIndex={0}
                aria-label={`Inspeccionar periodo ${p.fila.etiqueta}`}
                onClick={() => setClaveSeleccionada(p.fila.clave)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setClaveSeleccionada(p.fila.clave);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                <rect
                  x={p.colX + 2}
                  y={4}
                  width={Math.max(4, p.colW - 4)}
                  height={svgMetrics.height - 8}
                  rx="8"
                  fill={esSel ? 'rgba(56, 189, 248, 0.08)' : 'transparent'}
                  stroke={esSel ? 'rgba(56, 189, 248, 0.25)' : 'transparent'}
                  strokeWidth="1"
                />
                {/* Barra Ingresos */}
                <rect
                  x={p.cx - p.barW - 1.5}
                  y={p.ingY}
                  width={p.barW}
                  height={p.ingH}
                  rx="3"
                  fill={esSel ? 'rgba(16, 185, 129, 0.92)' : 'rgba(16, 185, 129, 0.65)'}
                />
                {/* Barra Egresos */}
                <rect
                  x={p.cx + 1.5}
                  y={p.egrY}
                  width={p.barW}
                  height={p.egrH}
                  rx="3"
                  fill={esSel ? 'rgba(244, 63, 94, 0.92)' : 'rgba(244, 63, 94, 0.65)'}
                />
                {/* Etiqueta X */}
                <text
                  x={p.cx}
                  y={svgMetrics.height - 10}
                  textAnchor="middle"
                  fill={esSel ? '#7dd3fc' : p.fila.enDeficit ? '#fda4af' : '#94a3b8'}
                  fontSize="11"
                  fontWeight={esSel || p.fila.esActual ? '700' : '500'}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {p.fila.etiqueta}
                </text>
              </g>
            );
          })}

          {/* Línea de Saldo Final Proyectado */}
          {svgMetrics.puntos.length > 1 && (
            <polyline
              fill="none"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={svgMetrics.polylinePoints}
              className="pointer-events-none"
            />
          )}

          {/* Puntos de Saldo Final */}
          {svgMetrics.puntos.map((p) => {
            const esSel = filaActiva?.clave === p.fila.clave;
            return (
              <circle
                key={`pt-${p.fila.clave}`}
                cx={p.cx}
                cy={p.saldoY}
                r={esSel ? 5 : 3.5}
                fill={p.fila.enDeficit ? '#f43f5e' : '#38bdf8'}
                stroke="#040711"
                strokeWidth="1.5"
                className="pointer-events-none"
              />
            );
          })}
          </svg>
        </div>

        {/* Tarjeta Tap-to-Inspect del periodo seleccionado */}
        {filaActiva && (
          <div className="p-3 rounded-xl bg-[#0D1526] border border-slate-800/80 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono tabular-nums">
            <div>
              <span className="block font-sans text-[10px] text-slate-400">
                {filaActiva.etiqueta} · Saldo Inicial
              </span>
              <span className="font-bold text-slate-200">{fmtPen(filaActiva.saldoInicialPen)}</span>
            </div>
            <div>
              <span className="block font-sans text-[10px] text-slate-400">Ingresos (Real/Prog)</span>
              <span className="font-bold text-emerald-400">
                +{fmtPen(filaActiva.ingresosRealesPen + filaActiva.ingresosProgramadosPen)}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[10px] text-slate-400">Egresos + Cuotas</span>
              <span className="font-bold text-rose-400">
                -{fmtPen(
                  filaActiva.egresosRealesPen +
                    filaActiva.egresosProgramadosPen +
                    filaActiva.cuotasPendientesPen +
                    filaActiva.desgravamenEstimadoPen
                )}
              </span>
            </div>
            <div>
              <span className="block font-sans text-[10px] text-slate-400">Flujo Neto</span>
              <span className={`font-bold ${filaActiva.flujoNetoPen >= 0 ? 'text-sky-300' : 'text-rose-400'}`}>
                {filaActiva.flujoNetoPen >= 0 ? '+' : ''}
                {fmtPen(filaActiva.flujoNetoPen)}
              </span>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <span className="block font-sans text-[10px] text-slate-400">Saldo Final Proy.</span>
              <span className={`font-black ${filaActiva.enDeficit ? 'text-rose-400' : 'text-emerald-400'}`}>
                {fmtPen(filaActiva.saldoFinalProyectadoPen)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Tabla Desktop (>=640px) */}
      <div className="hidden sm:block overflow-x-auto rounded-xl border border-slate-800/80">
        <table className="w-full text-xs font-mono tabular-nums text-left">
          <thead className="bg-[#040711] text-[10px] font-sans uppercase tracking-wider text-slate-400 border-b border-slate-800/80">
            <tr>
              <th className="py-2.5 px-3">Periodo</th>
              <th className="py-2.5 px-3 text-right">Saldo Inicial</th>
              <th className="py-2.5 px-3 text-right">Ingresos</th>
              <th className="py-2.5 px-3 text-right">Egresos</th>
              <th className="py-2.5 px-3 text-right">Cuotas/Desg.</th>
              <th className="py-2.5 px-3 text-right">Flujo Neto</th>
              <th className="py-2.5 px-3 text-right">Saldo Final</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {filas.map((f) => {
              const ingTot = f.ingresosRealesPen + f.ingresosProgramadosPen;
              const egrBase = f.egresosRealesPen + f.egresosProgramadosPen;
              const cuoYDesg = f.cuotasPendientesPen + f.desgravamenEstimadoPen;
              const esSel = filaActiva?.clave === f.clave;
              return (
                <tr
                  key={`row-${f.clave}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setClaveSeleccionada(f.clave)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setClaveSeleccionada(f.clave);
                    }
                  }}
                  className={`cursor-pointer transition-colors ${
                    f.enDeficit
                      ? 'bg-rose-950/25 hover:bg-rose-950/35'
                      : esSel
                        ? 'bg-sky-500/10'
                        : 'hover:bg-white/[0.02]'
                  }`}
                >
                  <td className="py-2.5 px-3 font-semibold text-slate-100 whitespace-nowrap">
                    {f.etiqueta}
                    {f.esActual && (
                      <span className="ml-1.5 text-[9.5px] font-sans px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                        Actual
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right text-slate-300">{fmtPen(f.saldoInicialPen)}</td>
                  <td className="py-2.5 px-3 text-right text-emerald-400">+{fmtPen(ingTot)}</td>
                  <td className="py-2.5 px-3 text-right text-rose-400">-{fmtPen(egrBase)}</td>
                  <td className="py-2.5 px-3 text-right text-violet-300">-{fmtPen(cuoYDesg)}</td>
                  <td className={`py-2.5 px-3 text-right font-semibold ${f.flujoNetoPen >= 0 ? 'text-sky-300' : 'text-rose-400'}`}>
                    {f.flujoNetoPen >= 0 ? '+' : ''}
                    {fmtPen(f.flujoNetoPen)}
                  </td>
                  <td className={`py-2.5 px-3 text-right font-bold ${f.enDeficit ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {fmtPen(f.saldoFinalProyectadoPen)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Tarjetas Móviles Apiladas (<640px) sin scroll horizontal forzado */}
      <div className="block sm:hidden space-y-2">
        {filas.map((f) => {
          const ingTot = f.ingresosRealesPen + f.ingresosProgramadosPen;
          const egrTot =
            f.egresosRealesPen + f.egresosProgramadosPen + f.cuotasPendientesPen + f.desgravamenEstimadoPen;
          return (
            <button
              key={`mob-${f.clave}`}
              type="button"
              onClick={() => setClaveSeleccionada(f.clave)}
              className={`w-full text-left p-3 rounded-xl border transition font-mono tabular-nums space-y-1.5 cursor-pointer ${
                f.enDeficit
                  ? 'bg-rose-950/25 border-rose-500/40'
                  : filaActiva?.clave === f.clave
                    ? 'bg-sky-500/10 border-sky-500/40'
                    : 'bg-[#040711]/70 border-slate-800/80'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-slate-100">{f.etiqueta}</span>
                  {f.esActual && (
                    <span className="text-[9.5px] font-sans px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                      Actual
                    </span>
                  )}
                  {f.enDeficit && (
                    <span className="text-[9.5px] font-sans font-bold px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40">
                      Déficit
                    </span>
                  )}
                </div>
                <span className={`text-sm font-black ${f.enDeficit ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {fmtPen(f.saldoFinalProyectadoPen)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  Ing: <strong className="text-emerald-400">+{fmtPen(ingTot)}</strong>
                </span>
                <span>
                  Egr: <strong className="text-rose-400">-{fmtPen(egrTot)}</strong>
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export const PanelFlujoCaja = memo(PanelFlujoCajaComponent);
