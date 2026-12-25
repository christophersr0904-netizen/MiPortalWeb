/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/DashboardFinanciero.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F5
 * DESCRIPCIÓN: Submódulo memoizado de Dashboard Financiero Bento Grid, KPIs
 *              decisionales y widget de próximos vencimientos con Silencio Visual.
 * ============================================================================
 */

import React, { memo, useState } from 'react';
import {
  TrendingUp,
  CreditCard,
  PieChart,
  Clock,
  Flame,
  Check,
  Target,
  ChevronDown
} from 'lucide-react';
import { PanelFlujoCaja } from './PanelFlujoCaja';
import type { FilaFlujoCajaPeriodo } from '../../utils/flujoCajaHelpers';
import type {
  CuotaRecord,
  GastoRecord,
  IngresoRecord,
  CuentaFinancieraRecord
} from '../../types';

export interface DashboardFinancieroProps {
  saldoEnManoReal: number;
  realIngresos: number;
  realGastos: number;
  saldoProyectadoFinMes: number;
  totalCompromisosPendientes: number;
  cuotasPendientesCount: number;
  montoCuotasPendientes: number;
  otrosGastosPendientes: number;
  posicionBimonetaria: { totalPEN: number; totalUSD: number; totalEUR?: number };
  tipoCambioSunat: number;
  tipoCambioEur?: number;
  cuentas?: CuentaFinancieraRecord[];
  gastos?: GastoRecord[];
  ingresos?: IngresoRecord[];
  cuotas?: CuotaRecord[];
  diasCobertura: number;
  semaforoStatus: { badge: string; color: string; dot: string; barWidth: string; desc: string };
  gastosHormiga: number;
  pctGastosHormiga: number;
  capacidadAhorro: number;
  ratioAhorroPct: number;
  ratioEndeudamientoCuotas: number;
  radarCategorias: Array<{ categoria: string; total: number }>;
  proximosVencimientos: Array<{
    id: string;
    tipo: 'CUOTA' | 'GASTO';
    codigo: string;
    concepto: string;
    entidad?: string;
    fecha: string;
    diasRestantes: number;
    montoPen: number;
    raw: CuotaRecord | GastoRecord;
  }>;
  optimisticConciliados?: Record<string, boolean>;
  filasMensualesPrecalculadas?: FilaFlujoCajaPeriodo[];
  onIrAPresupuesto: () => void;
  onIrATransaccionesProgramadas: () => void;
  onToggleConciliarCuota: (cuotaId: string, estadoActual: string) => void;
  onToggleConciliarGasto: (gastoId: string) => void;
}

const EMPTY_CUENTAS_DASH: CuentaFinancieraRecord[] = [];
const EMPTY_GASTOS_DASH: GastoRecord[] = [];
const EMPTY_INGRESOS_DASH: IngresoRecord[] = [];
const EMPTY_CUOTAS_DASH: CuotaRecord[] = [];
const EMPTY_OPTIMISTIC_DASH: Record<string, boolean> = {};

const DashboardFinancieroComponent: React.FC<DashboardFinancieroProps> = ({
  saldoEnManoReal,
  realIngresos,
  realGastos,
  saldoProyectadoFinMes,
  totalCompromisosPendientes,
  cuotasPendientesCount,
  montoCuotasPendientes,
  otrosGastosPendientes,
  posicionBimonetaria,
  tipoCambioSunat,
  tipoCambioEur = 4.10,
  cuentas = EMPTY_CUENTAS_DASH,
  gastos = EMPTY_GASTOS_DASH,
  ingresos = EMPTY_INGRESOS_DASH,
  cuotas = EMPTY_CUOTAS_DASH,
  diasCobertura,
  semaforoStatus,
  gastosHormiga,
  pctGastosHormiga,
  capacidadAhorro,
  ratioAhorroPct,
  ratioEndeudamientoCuotas,
  radarCategorias,
  proximosVencimientos,
  optimisticConciliados = EMPTY_OPTIMISTIC_DASH,
  filasMensualesPrecalculadas,
  onIrAPresupuesto,
  onIrATransaccionesProgramadas,
  onToggleConciliarCuota,
  onToggleConciliarGasto
}) => {
  const [kpisExpandidosMovil, setKpisExpandidosMovil] = useState(false);

  return (
    <div
      id="vista-fin-tab-general"
      className="tab-fin-view p-2.5 sm:p-4 md:p-6 overscroll-contain space-y-3.5 sm:space-y-5 flex-1"
    >
      {/* 1. RESUMEN TOP: SALDO EN MANO HOY VS PROYECCIÓN FIN DE MES (2X2 EN MÓVIL) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5 select-none">
        {/* Card 1: Saldo en Mano Real Hoy */}
        <div
          title="Liquidez disponible y consolidada en cuentas bancarias"
          className="portal-surface p-3 sm:p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 relative overflow-hidden flex flex-col justify-between gap-2 transition-colors duration-200"
        >
          <div className="flex items-center justify-between text-slate-400 gap-1">
            <span className="text-[10px] uppercase font-bold tracking-wider truncate">Dinero Real Hoy</span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Liquidez Real Activa" />
          </div>
          <div id="kpi-saldo-en-mano" className="text-base sm:text-2xl font-bold font-mono tabular-nums text-emerald-400 truncate tracking-tight">
            S/ {saldoEnManoReal.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] sm:text-[10.5px] text-slate-400 font-mono tabular-nums bg-[#040711]/60 border border-slate-800/80 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5">
            <span>
              Cobrado: <strong id="kpi-sub-ing-real" className="text-emerald-400 font-mono tabular-nums">S/ {realIngresos.toFixed(2)}</strong>
            </span>
            <span>
              Pagado: <strong id="kpi-sub-gas-real" className="text-rose-400 font-mono tabular-nums">S/ {realGastos.toFixed(2)}</strong>
            </span>
          </div>
        </div>

        {/* Card 2: Saldo Proyectado a Fin de Mes */}
        <div
          title="Saldo proyectado deduciendo compromisos y cuotas pendientes del mes"
          className="portal-surface p-3 sm:p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 relative overflow-hidden flex flex-col justify-between gap-2 transition-colors duration-200"
        >
          <div className="flex items-center justify-between text-slate-400 gap-1">
            <span className="text-[10px] uppercase font-bold tracking-wider truncate">Saldo Proyectado</span>
            <span className="w-2 h-2 rounded-full bg-sky-400 shrink-0" title="Estimación a Fin de Mes" />
          </div>
          <div id="kpi-saldo-proyectado-fin-mes" className="text-base sm:text-2xl font-bold font-mono tabular-nums text-cyan-400 truncate tracking-tight">
            S/ {saldoProyectadoFinMes.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="flex text-[10px] sm:text-[10.5px] text-slate-400 font-mono tabular-nums items-center justify-between gap-1 bg-[#040711]/60 border border-slate-800/80 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5">
            <span className="font-sans truncate">Cobertura</span>
            <strong className="text-cyan-300 shrink-0">{diasCobertura}d</strong>
          </div>
        </div>

        {/* Card 3: Compromisos y Cuotas Pendientes del Mes */}
        <div
          title="Obligaciones financieras programadas pendientes de liquidación en el periodo"
          className="portal-surface p-3 sm:p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-2 transition-colors duration-200"
        >
          <div className="flex items-center justify-between text-slate-400 gap-1">
            <span className="text-[10px] uppercase font-bold tracking-wider truncate">Compromisos</span>
            <span className="text-[9px] sm:text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0">
              {cuotasPendientesCount + (otrosGastosPendientes > 0 ? 1 : 0)}
            </span>
          </div>
          <div id="kpi-total-compromisos-pendientes" className="text-base sm:text-2xl font-bold font-mono tabular-nums text-amber-400 truncate tracking-tight">
            S/ {totalCompromisosPendientes.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] sm:text-[10.5px] text-slate-400 font-mono tabular-nums bg-[#040711]/60 border border-slate-800/80 rounded-lg px-2 py-1 sm:px-2.5 sm:py-1.5">
            <span>
              Cuotas: <strong id="kpi-sub-cuotas-pend" className="text-violet-300 font-mono tabular-nums">S/ {montoCuotasPendientes.toFixed(2)}</strong>
            </span>
            <span>
              Otros: <strong id="kpi-sub-otros-pend" className="text-slate-200 font-mono tabular-nums">S/ {otrosGastosPendientes.toFixed(2)}</strong>
            </span>
          </div>
        </div>

        {/* Card 4: Posición Bimonetaria y TC */}
        <div
          title="Distribución de fondos en Soles (PEN) y Dólares (USD)"
          className="portal-surface p-3 sm:p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-2 transition-colors duration-200"
        >
          <div className="flex items-center justify-between text-slate-400 gap-1">
            <span className="text-[10px] uppercase font-bold tracking-wider truncate">Bimoneda</span>
            <span className="text-[9px] sm:text-[10px] font-bold font-mono tabular-nums px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
              PEN / USD
            </span>
          </div>
          <div className="bg-[#040711]/60 border border-slate-800/80 rounded-lg px-2.5 py-1.5 space-y-0.5 font-mono tabular-nums">
            <div className="flex items-baseline justify-between text-[11px] sm:text-xs">
              <span className="text-slate-400">PEN:</span>
              <span id="kpi-fin-bimon-pen" className="font-bold text-slate-100 text-xs sm:text-sm">
                S/ {posicionBimonetaria.totalPEN.toFixed(2)}
              </span>
            </div>
            <div className="flex items-baseline justify-between text-[11px] sm:text-xs">
              <span className="text-slate-400">USD:</span>
              <span id="kpi-fin-bimon-usd" className="font-bold text-emerald-400 text-xs sm:text-sm">
                $ {posicionBimonetaria.totalUSD.toFixed(2)}
              </span>
            </div>
            {(posicionBimonetaria.totalEUR ?? 0) !== 0 && (
              <div className="flex items-baseline justify-between text-[11px] sm:text-xs">
                <span className="text-slate-400">EUR:</span>
                <span id="kpi-fin-bimon-eur" className="font-bold text-sky-300 text-xs sm:text-sm">
                  € {(posicionBimonetaria.totalEUR ?? 0).toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex pt-1 mt-1 border-t border-slate-800/80 items-center justify-between text-[10px] text-slate-400">
              <span>TC USD:</span>
              <span id="kpi-fin-tc-val" className="font-bold text-amber-300">
                {tipoCambioSunat.toFixed(3)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 1.5 FLUJO DE CAJA PROYECTADO POR PERIODOS (MENSUAL / TRIMESTRAL / ANUAL) */}
      <PanelFlujoCaja
        saldoLiquidoActualPen={saldoEnManoReal}
        gastos={gastos}
        ingresos={ingresos}
        cuotas={cuotas}
        cuentas={cuentas}
        tcUsd={tipoCambioSunat}
        tcEur={tipoCambioEur}
        filasMensualesPrecalculadas={filasMensualesPrecalculadas}
      />

      {/* 2. BENTO GRID: LOS 5 KPIS DE IMPACTO DECISIONAL (LEY DEL SILENCIO VISUAL) */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between mb-1.5 sm:mb-2">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="font-bold text-slate-100 text-xs uppercase tracking-wider">
              Indicadores de Salud Financiera
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[10px] font-mono tabular-nums text-slate-400">
              Ingresos, gastos y pasivos en tiempo real
            </span>
            <button
              type="button"
              onClick={() => setKpisExpandidosMovil(!kpisExpandidosMovil)}
              aria-expanded={kpisExpandidosMovil}
              className="md:hidden min-h-[36px] flex items-center gap-1 text-[11px] font-bold text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 px-2.5 py-1 rounded-lg transition active:scale-95 cursor-pointer"
            >
              <span>{kpisExpandidosMovil ? 'Ocultar' : 'Ver 5 KPIs'}</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${kpisExpandidosMovil ? 'rotate-180' : ''}`} strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Mini cápsulas métricas compactas para móvil cuando está colapsado */}
        {!kpisExpandidosMovil && (
          <div className="md:hidden flex flex-row overflow-x-auto [&::-webkit-scrollbar]:hidden gap-1.5 py-0.5 snap-x overscroll-contain select-none">
            <div className="shrink-0 snap-start px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-[10px] font-mono tabular-nums flex items-center gap-1.5">
              <span className={`w-2 h-2 rounded-full ${semaforoStatus.dot}`} />
              <span className="text-slate-200 font-bold">{semaforoStatus.badge}</span>
              <span
                className={
                  semaforoStatus.color === 'rose'
                    ? 'text-rose-400'
                    : semaforoStatus.color === 'amber'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }
              >
                ({diasCobertura}d)
              </span>
            </div>
            <div className="shrink-0 snap-start px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-[10px] font-mono tabular-nums flex items-center gap-1.5">
              <Flame className="w-3 h-3 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-slate-400">Hormiga:</span>
              <span className="text-amber-400 font-bold">{pctGastosHormiga}%</span>
            </div>
            <div className="shrink-0 snap-start px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-[10px] font-mono tabular-nums flex items-center gap-1.5">
              <TrendingUp className="w-3 h-3 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-slate-400">Ahorro:</span>
              <span className="text-emerald-400 font-bold">{ratioAhorroPct}%</span>
            </div>
            <div className="shrink-0 snap-start px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-[10px] font-mono tabular-nums flex items-center gap-1.5">
              <CreditCard className="w-3 h-3 text-violet-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-slate-400">Deuda:</span>
              <span className="text-violet-400 font-bold">{ratioEndeudamientoCuotas}%</span>
            </div>
            <div className="shrink-0 snap-start px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-[10px] font-mono tabular-nums flex items-center gap-1.5">
              <PieChart className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-slate-300 truncate max-w-[110px]">{radarCategorias[0]?.categoria || 'Sin gastos'}</span>
            </div>
          </div>
        )}

        <div className={`${kpisExpandidosMovil ? 'grid' : 'hidden md:grid'} grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4`}>
          {/* KPI 1: SEMÁFORO DE LIQUIDEZ */}
          <div
            id="card-semaforo-liquidez"
            title={semaforoStatus.desc}
            className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-3 transition-colors duration-200"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${semaforoStatus.dot}`} id="dot-semaforo-liquidez" />
                <span className="text-xs font-bold text-slate-100 truncate">1. Semáforo de Liquidez</span>
              </div>
              <span
                id="badge-semaforo-liquidez"
                className={`text-[10px] font-bold font-mono tabular-nums px-2 py-0.5 rounded border shrink-0 ${
                  semaforoStatus.color === 'rose'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : semaforoStatus.color === 'amber'
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {semaforoStatus.badge} ({diasCobertura}d)
              </span>
            </div>
            <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 font-mono tabular-nums space-y-2">
              <div className="text-[10.5px] font-sans text-slate-400">Liquidez Neta Estimada (Fin de Mes)</div>
              <div
                id="val-semaforo-liquidez"
                className={`text-xl font-black ${
                  semaforoStatus.color === 'rose'
                    ? 'text-rose-400'
                    : semaforoStatus.color === 'amber'
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                S/ {saldoProyectadoFinMes.toFixed(2)}
              </div>
              <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                <div
                  id="bar-semaforo-liquidez"
                  className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                    semaforoStatus.color === 'rose'
                      ? 'bg-rose-500'
                      : semaforoStatus.color === 'amber'
                        ? 'bg-amber-400'
                        : 'bg-emerald-400'
                  }`}
                  style={{ width: semaforoStatus.barWidth }}
                />
              </div>
            </div>
          </div>

          {/* KPI 2: ALERTA DE FUGA / GASTOS HORMIGA */}
          <div
            id="card-gastos-hormiga"
            title={`Compras menores no esenciales del mes (<= S/ 300). Representa el ${pctGastosHormiga}% de tus egresos.`}
            className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-3 transition-colors duration-200"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Flame className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-xs font-bold text-slate-100 truncate">2. Alerta Fuga / Gastos Hormiga</span>
              </div>
              <span id="badge-gastos-hormiga" className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border shrink-0 ${gastosHormiga <= 300 ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border-rose-500/30'}`}>
                {pctGastosHormiga}% Egresos
              </span>
            </div>
            <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 font-mono tabular-nums space-y-2">
              <div className="text-[10.5px] font-sans text-slate-400">Consumo hormiga acumulado</div>
              <div id="val-gastos-hormiga" className="text-xl font-black text-amber-400">
                S/ {gastosHormiga.toFixed(2)}
              </div>
              <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                <div id="bar-gastos-hormiga" className="bg-amber-500 h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.min(pctGastosHormiga * 3, 100)}%` }} />
              </div>
            </div>
          </div>

          {/* KPI 3: CAPACIDAD DE AHORRO / SUPERÁVIT MENSUAL */}
          <div
            id="card-capacidad-ahorro"
            title={`Dinero libre para ahorro e inversión. Tasa calculada: ${ratioAhorroPct}% (Meta recomendada >= 20%).`}
            className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-3 transition-colors duration-200"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-xs font-bold text-slate-100 truncate">3. Capacidad de Ahorro</span>
              </div>
              <span id="badge-capacidad-ahorro" className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border shrink-0 ${ratioAhorroPct >= 20 ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'}`}>
                Tasa: {ratioAhorroPct}%
              </span>
            </div>
            <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 font-mono tabular-nums space-y-2">
              <div className="text-[10.5px] font-sans text-slate-400">Superávit Proyectado</div>
              <div id="val-capacidad-ahorro" className="text-xl font-black text-emerald-400">
                S/ {capacidadAhorro.toFixed(2)}
              </div>
              <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                <div id="bar-capacidad-ahorro" className="bg-emerald-400 h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.min(ratioAhorroPct, 100)}%` }} />
              </div>
            </div>
          </div>

          {/* KPI 4: NIVEL DE ENDEUDAMIENTO EN CUOTAS */}
          <div
            id="card-endeudamiento-cuotas"
            title={`Porcentaje del ingreso comprometido en cuotas bancarias. Compromiso mensual: S/ ${montoCuotasPendientes.toFixed(2)} (Límite seguro <= 30%).`}
            className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between gap-3 transition-colors duration-200"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <CreditCard className="w-4 h-4 text-violet-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-xs font-bold text-slate-100 truncate">4. Nivel de Endeudamiento</span>
              </div>
              <span id="badge-endeudamiento-cuotas" className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border shrink-0 ${ratioEndeudamientoCuotas <= 30 ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-rose-500/15 text-rose-300 border-rose-500/30'}`}>
                {ratioEndeudamientoCuotas}% Ingresos
              </span>
            </div>
            <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 font-mono tabular-nums space-y-2">
              <div className="text-[10.5px] font-sans text-slate-400">Compromiso Mensual de Cuotas</div>
              <div id="val-endeudamiento-cuotas" className="text-xl font-black text-violet-300">
                S/ {montoCuotasPendientes.toFixed(2)}
              </div>
              <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                <div id="bar-endeudamiento-cuotas" className="bg-violet-500 h-full rounded-full transition-[width] duration-500 ease-out" style={{ width: `${Math.min(ratioEndeudamientoCuotas, 100)}%` }} />
              </div>
            </div>
          </div>

          {/* KPI 5: RADAR DE CATEGORÍAS CRÍTICAS */}
          <div
            id="card-radar-categorias-criticas"
            title="Categorías con mayor presión presupuestal o consumo acelerado este periodo"
            className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 md:col-span-2 flex flex-col justify-between gap-3 transition-colors duration-200"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PieChart className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-xs font-bold text-slate-100 truncate">5. Radar de Categorías Críticas</span>
              </div>
              <button
                type="button"
                onClick={onIrAPresupuesto}
                className="text-[11px] font-semibold text-sky-300 hover:text-sky-200 hover:underline cursor-pointer shrink-0"
              >
                Ver Techos Presupuestales &rarr;
              </button>
            </div>

            <div id="lista-radar-categorias-criticas" className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {radarCategorias.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#040711]/60 border border-dashed border-slate-800/80 text-xs text-slate-400 text-center col-span-full space-y-2">
                  <p>Sin gastos imputados en el periodo</p>
                  <button
                    type="button"
                    onClick={onIrAPresupuesto}
                    className="min-h-[36px] px-3 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 text-[11px] font-semibold transition cursor-pointer"
                  >
                    Revisar Techos Presupuestales
                  </button>
                </div>
              ) : (
                radarCategorias.map((c) => (
                  <div
                    key={c.categoria}
                    className="p-3 rounded-xl bg-[#040711]/60 border border-slate-800/80 hover:border-slate-700/80 flex items-center justify-between gap-2 transition-colors font-mono tabular-nums"
                  >
                    <span className="text-xs font-sans font-semibold text-slate-200 truncate">{c.categoria}</span>
                    <span className="text-xs font-bold text-slate-100 shrink-0">S/ {c.total.toFixed(2)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. PRÓXIMOS VENCIMIENTOS Y CUOTAS (WIDGET ACCIONABLE CON UI OPTIMISTA) */}
      <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h3 className="font-bold text-xs text-slate-100 uppercase tracking-wider truncate">
              Próximos Vencimientos y Cuotas (15 Días)
            </h3>
          </div>
          <button
            type="button"
            onClick={onIrATransaccionesProgramadas}
            className="text-xs font-semibold text-sky-300 hover:text-sky-200 hover:underline cursor-pointer shrink-0"
          >
            Ver Todas las Programadas &rarr;
          </button>
        </div>

        <div id="lista-proximos-vencimientos-dashboard" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {proximosVencimientos.length === 0 ? (
            <div className="col-span-full bg-[#040711]/60 border border-dashed border-slate-800/80 rounded-xl py-8 px-6 text-center max-w-md mx-auto w-full">
              <Clock className="w-6 h-6 text-slate-400 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
              <div className="text-xs font-semibold text-slate-200 mb-1">Sin compromisos pendientes</div>
              <p className="text-[11px] text-slate-400 mb-3">
                No hay pagos ni cuotas programadas en los próximos 15 días.
              </p>
              <button
                type="button"
                onClick={onIrATransaccionesProgramadas}
                className="min-h-[36px] px-3 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 text-[11px] font-semibold transition cursor-pointer"
              >
                Explorar Programados
              </button>
            </div>
          ) : (
            proximosVencimientos.map((item) => {
              const esConciliado = optimisticConciliados[item.id] !== undefined
                ? optimisticConciliados[item.id]
                : false;

              return (
                <div
                  key={`${item.tipo}-${item.id}`}
                  className="p-3 rounded-xl border border-slate-800/80 bg-[#040711]/60 flex items-center justify-between gap-3 hover:border-sky-500/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded font-mono tabular-nums bg-violet-500/15 text-violet-300 border border-violet-500/30">
                        {item.codigo}
                      </span>
                      <span className={`text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded border ${
                        item.diasRestantes <= 1
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                          : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                      }`}>
                        {item.diasRestantes <= 0 ? 'Vence hoy' : `En ${item.diasRestantes}d`}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate">{item.concepto}</div>
                    <div className="text-[10.5px] text-slate-400 font-mono tabular-nums mt-0.5">
                      F. Límite: {item.fecha}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1.5">
                    <div className="font-mono tabular-nums text-xs font-bold text-slate-100">
                      S/ {item.montoPen.toFixed(2)}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (item.tipo === 'CUOTA') {
                          onToggleConciliarCuota(item.id, 'PENDIENTE');
                        } else {
                          onToggleConciliarGasto(item.id);
                        }
                      }}
                      className={`min-h-[44px] sm:min-h-[32px] px-3 sm:px-2 rounded-lg text-xs sm:text-[10.5px] font-semibold border transition-colors cursor-pointer inline-flex items-center justify-center gap-1 ${
                        esConciliado
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border-sky-500/30'
                      }`}
                    >
                      <Check className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                      <span>{esConciliado ? 'Liquidada' : 'Conciliar'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const DashboardFinanciero = memo(DashboardFinancieroComponent);

