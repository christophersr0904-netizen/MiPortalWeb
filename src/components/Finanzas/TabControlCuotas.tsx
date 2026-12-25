/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/TabControlCuotas.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F5
 * DESCRIPCIÓN: Submódulo memoizado de Gobernanza de Cuotas y Créditos Bancarios
 *              con acumulación O(N) centralizada y soporte UI Optimista.
 * ============================================================================
 */

import React, { memo, useMemo } from 'react';
import { Building, Wrench, Check, CreditCard, Calendar, Plus, Pencil, Trash2 } from 'lucide-react';
import { formatearFechaDdMmYyyy } from '../../utils/timeFormatters';
import { convertirAPen } from '../../utils/finanzasHelpers';
import { PanelCuentasTarjetas } from './PanelCuentasTarjetas';
import type {
  CuotaRecord,
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord,
  GastoRecord,
  IngresoRecord
} from '../../types';

export interface TabControlCuotasProps {
  cuotasRaw: CuotaRecord[];
  cuentasRaw?: CuentaFinancieraRecord[];
  transferenciasRaw?: TransferenciaFinancieraRecord[];
  gastosRaw?: GastoRecord[];
  ingresosRaw?: IngresoRecord[];
  montoCuotasPendientes: number;
  tipoCambioUsd?: number;
  tipoCambioEur?: number;
  optimisticConciliados?: Record<string, boolean>;
  onSanearCuotas: () => void;
  onAbrirModalNuevaCuota: () => void;
  onToggleConciliarCuota: (cuotaId: string, estadoActual: string) => void;
  onEditarCuota?: (cuota: CuotaRecord) => void;
  onEliminarCuota?: (cuota: CuotaRecord) => void;
}

const EMPTY_CUENTAS_TAB: CuentaFinancieraRecord[] = [];
const EMPTY_TRANSFERENCIAS_TAB: TransferenciaFinancieraRecord[] = [];
const EMPTY_GASTOS_TAB: GastoRecord[] = [];
const EMPTY_INGRESOS_TAB: IngresoRecord[] = [];
const EMPTY_OPTIMISTIC_MAP: Record<string, boolean> = {};

const TabControlCuotasComponent: React.FC<TabControlCuotasProps> = ({
  cuotasRaw,
  cuentasRaw = EMPTY_CUENTAS_TAB,
  transferenciasRaw = EMPTY_TRANSFERENCIAS_TAB,
  gastosRaw = EMPTY_GASTOS_TAB,
  ingresosRaw = EMPTY_INGRESOS_TAB,
  montoCuotasPendientes,
  tipoCambioUsd = 3.75,
  tipoCambioEur = 4.10,
  optimisticConciliados = EMPTY_OPTIMISTIC_MAP,
  onSanearCuotas,
  onAbrirModalNuevaCuota,
  onToggleConciliarCuota,
  onEditarCuota,
  onEliminarCuota
}) => {
  // Acumulación O(N) única convirtiendo USD/EUR a PEN antes de sumar
  const kpisCuotas = useMemo(() => {
    let amortizado = 0;
    let deuda = 0;

    for (const c of cuotasRaw) {
      const estadoReal = (c.estado_cuota || '').toUpperCase() === 'PAGADO';
      const esPagado = optimisticConciliados[c.id] !== undefined
        ? optimisticConciliados[c.id]
        : estadoReal;
      const montoPen = convertirAPen(Number(c.monto_cuota || 0), c.moneda, tipoCambioUsd, tipoCambioEur);

      if (esPagado) {
        amortizado += montoPen;
      } else {
        deuda += montoPen;
      }
    }

    return { amortizado, deuda };
  }, [cuotasRaw, optimisticConciliados, tipoCambioUsd, tipoCambioEur]);

  const hoyMs = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, []);

  return (
    <div id="vista-fin-tab-cuotas" className="tab-fin-view p-4 md:p-6 space-y-6 flex-1 motion-ios-backdrop">
      {/* PANEL DE CUENTAS, BILLETERAS Y TARJETAS DE CRÉDITO */}
      <PanelCuentasTarjetas
        cuentas={cuentasRaw}
        gastos={gastosRaw}
        ingresos={ingresosRaw}
        cuotas={cuotasRaw}
        transferencias={transferenciasRaw}
        tipoCambioUsd={tipoCambioUsd}
        tipoCambioEur={tipoCambioEur}
      />

      {/* HEADER CONTROL DE CUOTAS */}
      <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-violet-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Gobernanza de Compromisos a Plazos & Deudas Bancarias</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Registrado con la cuota exacta emitida por tu banco. Concilia cuotas individuales y monitorea el avance del capital.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            type="button"
            onClick={onSanearCuotas}
            className="min-h-[44px] sm:min-h-[36px] px-3 bg-[#040711]/70 hover:bg-slate-800/70 text-slate-300 hover:text-white border border-slate-800/80 hover:border-sky-500/40 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer"
            title="Auditar y realinear columnas de cuotas desfasadas"
          >
            <Wrench className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
            <span>Sanear Cuotas</span>
          </button>
          <button
            type="button"
            onClick={onAbrirModalNuevaCuota}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Nuevo Plan de Crédito</span>
          </button>
        </div>
      </div>

      {/* KPIS RÁPIDOS DE CUOTAS */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Planes de Crédito Activos</div>
          <div id="kpi-cuotas-activas" className="text-xl font-black font-mono tabular-nums text-violet-400 mt-1">
            {cuotasRaw.length}
          </div>
        </div>
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Compromiso Bancario Mensual</div>
          <div id="kpi-cuotas-mensual" className="text-xl font-black font-mono tabular-nums text-rose-400 mt-1">
            S/ {montoCuotasPendientes.toFixed(2)}
          </div>
        </div>
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Capital Amortizado Acumulado</div>
          <div id="kpi-cuotas-amortizado" className="text-xl font-black font-mono tabular-nums text-emerald-400 mt-1">
            S/ {kpisCuotas.amortizado.toFixed(2)}
          </div>
        </div>
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Saldo Pendiente Total</div>
          <div id="kpi-cuotas-deuda" className="text-xl font-black font-mono tabular-nums text-amber-400 mt-1">
            S/ {kpisCuotas.deuda.toFixed(2)}
          </div>
        </div>
      </div>

      {/* LISTA DE PLANES DE CRÉDITO Y CUOTAS */}
      <div id="lista-planes-cuotas" className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-8">
        {cuotasRaw.length === 0 ? (
          <div className="col-span-full portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full my-2">
            <CreditCard className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
            <div className="text-sm font-semibold text-slate-200 mb-1">
              Sin planes de cuotas registrados
            </div>
            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              Registra un plan de crédito bancario para amortizar capital y monitorear cuotas mensuales.
            </p>
            <button
              type="button"
              onClick={onAbrirModalNuevaCuota}
              className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-medium text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Nuevo Plan de Crédito</span>
            </button>
          </div>
        ) : (
          cuotasRaw.map((c) => {
            const totalCuotas = Math.max(Number(c.total_cuotas || 1), 1);
            const numCuota = Number(c.numero_cuota || 0);
            const avancePct = Math.min(Math.round((numCuota / totalCuotas) * 100), 100);
            const estadoUpper = (c.estado_cuota || '').toUpperCase();
            const estadoReal = estadoUpper === 'PAGADO';
            const esPagado = optimisticConciliados[c.id] !== undefined
              ? optimisticConciliados[c.id]
              : estadoReal;

            const montoCuota = Number(c.monto_cuota || 0);
            const cuotasRestantes = Math.max(totalCuotas - numCuota, 0);
            const saldoRestante = (esPagado ? cuotasRestantes : cuotasRestantes + 1) * montoCuota;

            const fMs = c.fecha_vencimiento ? new Date(`${c.fecha_vencimiento.split('T')[0]}T00:00:00`).getTime() : Number.NaN;
            const diffDias = Number.isFinite(fMs) ? Math.ceil((fMs - hoyMs) / 86400000) : 999;
            const esVencida = !esPagado && (estadoUpper === 'VENCIDO' || diffDias < 0);
            const esProxima = !esPagado && !esVencida && diffDias <= 7;

            const barraLateral = esPagado
              ? 'bg-emerald-400'
              : esVencida
                ? 'bg-rose-500'
                : esProxima
                  ? 'bg-amber-500'
                  : 'bg-sky-500';

            const barraProgresoColor = esPagado
              ? 'bg-emerald-400'
              : esVencida
                ? 'bg-rose-500'
                : esProxima
                  ? 'bg-amber-500'
                  : 'bg-sky-500';

            return (
              <div
                key={c.id}
                className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 pl-5 relative group space-y-3 flex flex-col justify-between transition-colors duration-200"
              >
                {/* Barra lateral absoluta según estado de la cuota */}
                <div
                  className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraLateral} pointer-events-none`}
                />

                <div className="space-y-3">
                  {/* Encabezado: Pill violeta código + Entidad + Indicador Cuota */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {c.codigo_legado && (
                          <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
                            {c.codigo_legado}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded border shrink-0 ${
                            esPagado
                              ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                              : esVencida
                                ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                : esProxima
                                  ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                  : 'bg-[#040711]/70 text-slate-300 border-slate-800/80'
                          }`}
                        >
                          {esPagado ? 'Liquidada' : esVencida ? 'Vencida' : esProxima ? `Vence en ${diffDias}d` : 'Al día'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 min-w-0">
                        <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <h4 className="text-sm font-bold text-slate-100 truncate">{c.entidad_financiera}</h4>
                      </div>
                    </div>

                    <span className="text-[11px] font-bold font-mono tabular-nums text-violet-300 bg-violet-500/15 px-2 py-0.5 rounded-md border border-violet-500/30 shrink-0">
                      Cuota {c.numero_cuota}/{c.total_cuotas}
                    </span>
                  </div>

                  {/* Sub-caja Financiera Profunda (Cuota Mensual, Progreso y Saldo Restante) */}
                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 font-mono tabular-nums space-y-2">
                    <div className="grid grid-cols-2 gap-2 items-baseline">
                      <div>
                        <span className="text-[10px] font-sans uppercase tracking-wider text-slate-400 block">
                          Cuota Mensual
                        </span>
                        <span className="text-base font-bold text-slate-100">
                          {c.moneda} {montoCuota.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-slate-400 block">
                          Saldo Restante
                        </span>
                        <span className="text-sm font-semibold text-amber-300">
                          {c.moneda} {saldoRestante.toFixed(2)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between text-[10.5px] text-slate-400">
                        <span className="font-sans">Avance Capital</span>
                        <span className="font-semibold text-slate-200">{avancePct}%</span>
                      </div>
                      <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`${barraProgresoColor} h-full rounded-full transition-[width] duration-500 ease-out`}
                          style={{ width: `${avancePct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pie con Chips de Metadatos y CTA Principal de Pago */}
                <div className="flex justify-between items-center gap-2 flex-wrap pt-2.5 border-t border-slate-800/80">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-[11px] font-mono tabular-nums text-slate-300">
                      <Calendar className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{formatearFechaDdMmYyyy(c.fecha_vencimiento)}</span>
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-[11px] font-mono tabular-nums text-slate-400">
                      {cuotasRestantes === 0 ? 'Última cuota' : `Restan ${cuotasRestantes}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onEditarCuota && (
                      <button
                        type="button"
                        onClick={() => onEditarCuota(c)}
                        title="Editar cuota"
                        aria-label={`Editar cuota ${c.codigo_legado || c.entidad_financiera}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg bg-[#040711]/70 hover:bg-slate-800/80 text-slate-400 hover:text-sky-300 border border-slate-800/80 hover:border-sky-500/40 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    )}
                    {onEliminarCuota && (
                      <button
                        type="button"
                        onClick={() => onEliminarCuota(c)}
                        title="Eliminar cuota"
                        aria-label={`Eliminar cuota ${c.codigo_legado || c.entidad_financiera}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg bg-[#040711]/70 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-800/80 hover:border-rose-500/40 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleConciliarCuota(c.id, c.estado_cuota)}
                      className={`min-h-[44px] sm:min-h-[36px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                        esPagado
                          ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35'
                          : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>{esPagado ? 'Liquidada' : 'Liquidar Cuota'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export const TabControlCuotas = memo(TabControlCuotasComponent);

