/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalEstadoCuentaCiclo.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — Estado de Cuenta por Ciclo de Facturación)
 * DESCRIPCIÓN: Bottom Sheet / Full Sheet bancario Cobalt Aerodynamic con selector
 *              de ciclo actual/cerrado/mes previo, desgravamen y pago directo.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { X, FileText, CreditCard, Calendar, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { formatearFechaDdMmYyyy } from '../../utils/timeFormatters';
import {
  calcularCiclosTarjeta,
  calcularEstadoCuentaCiclo
} from '../../utils/cuentasFinancierasHelpers';
import type {
  CuentaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  TransferenciaFinancieraRecord
} from '../../types';

export interface ModalEstadoCuentaCicloProps {
  cuenta: CuentaFinancieraRecord | null;
  gastos: GastoRecord[];
  ingresos: IngresoRecord[];
  cuotas: CuotaRecord[];
  transferencias: TransferenciaFinancieraRecord[];
  tipoCambioUsd: number;
  tipoCambioEur: number;
  onClose: () => void;
  onRegistrarPagoTarjeta?: (cuentaId: string) => void;
}

type SelectorCiclo = 'ACTUAL' | 'CERRADO' | 'MES_PREVIO';

function obtenerRangoMesCalendario(offsetMes: number): { inicio: string; fin: string; fechaPago: string } {
  const hoy = new Date();
  const base = new Date(hoy.getFullYear(), hoy.getMonth() + offsetMes, 1);
  const anio = base.getFullYear();
  const mes = base.getMonth();
  const ultimoDia = new Date(anio, mes + 1, 0).getDate();
  const inicio = `${anio}-${String(mes + 1).padStart(2, '0')}-01`;
  const fin = `${anio}-${String(mes + 1).padStart(2, '0')}-${String(ultimoDia).padStart(2, '0')}`;
  return { inicio, fin, fechaPago: fin };
}

export const ModalEstadoCuentaCiclo: React.FC<ModalEstadoCuentaCicloProps> = ({
  cuenta,
  gastos,
  ingresos,
  cuotas,
  transferencias,
  tipoCambioUsd,
  tipoCambioEur,
  onClose,
  onRegistrarPagoTarjeta
}) => {
  const isOpen = Boolean(cuenta);
  useBodyScrollLock(isOpen);

  const [cicloSel, setCicloSel] = useState<SelectorCiclo>('ACTUAL');

  useEffect(() => {
    if (isOpen) setCicloSel('ACTUAL');
  }, [isOpen, cuenta?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const rangoActivo = useMemo(() => {
    if (!cuenta) return obtenerRangoMesCalendario(0);
    if (cuenta.tipo_cuenta === 'TARJETA_CREDITO') {
      const ciclos = calcularCiclosTarjeta(cuenta.dia_corte || 25, cuenta.dia_pago || 10, new Date());
      if (cicloSel === 'ACTUAL') return ciclos.cicloActual;
      if (cicloSel === 'CERRADO') return ciclos.cicloCerrado;
      return obtenerRangoMesCalendario(-2);
    }
    if (cicloSel === 'ACTUAL') return obtenerRangoMesCalendario(0);
    if (cicloSel === 'CERRADO') return obtenerRangoMesCalendario(-1);
    return obtenerRangoMesCalendario(-2);
  }, [cuenta, cicloSel]);

  const estadoCuenta = useMemo(() => {
    if (!cuenta) return null;
    return calcularEstadoCuentaCiclo(
      cuenta,
      gastos,
      ingresos,
      cuotas,
      transferencias,
      rangoActivo.inicio,
      rangoActivo.fin,
      tipoCambioUsd,
      tipoCambioEur
    );
  }, [cuenta, gastos, ingresos, cuotas, transferencias, rangoActivo, tipoCambioUsd, tipoCambioEur]);

  const esTarjeta = cuenta?.tipo_cuenta === 'TARJETA_CREDITO';
  const simbolo = cuenta?.moneda === 'USD' ? '$' : cuenta?.moneda === 'EUR' ? '€' : 'S/';

  return (
    <ModalMotionShell
      isOpen={Boolean(cuenta && estadoCuenta)}
      onClose={onClose}
      id="modal-estado-cuenta-backdrop"
      cardId="modal-estado-cuenta-card"
      ariaLabel={cuenta ? `Estado de cuenta ${cuenta.nombre}` : 'Estado de cuenta'}
      backdropClassName="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[88dvh] flex flex-col bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 overflow-hidden text-slate-100"
    >
      {cuenta && estadoCuenta && (
        <>
        {/* Cabecera */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100 truncate">
                Estado de Cuenta · {cuenta.nombre}
              </h3>
              <p className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
                {formatearFechaDdMmYyyy(rangoActivo.inicio)} → {formatearFechaDdMmYyyy(rangoActivo.fin)}
                {esTarjeta && ` · Pago: ${formatearFechaDdMmYyyy(rangoActivo.fechaPago)}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar estado de cuenta"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Selector de Periodo */}
        <div className="px-4 py-2.5 border-b border-slate-800/60 bg-[#040711]/70 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
          {(
            [
              { id: 'ACTUAL', label: esTarjeta ? 'Ciclo Actual' : 'Mes Actual' },
              { id: 'CERRADO', label: esTarjeta ? 'Ciclo Cerrado Anterior' : 'Mes Anterior' },
              { id: 'MES_PREVIO', label: 'Hace 2 Meses' }
            ] as Array<{ id: SelectorCiclo; label: string }>
          ).map((op) => (
            <button
              key={op.id}
              type="button"
              onClick={() => setCicloSel(op.id)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold whitespace-nowrap transition cursor-pointer border ${
                cicloSel === op.id
                  ? 'bg-sky-500/15 text-sky-200 border-sky-500/35'
                  : 'bg-[#0D1526] text-slate-400 border-slate-800/80 hover:text-slate-200'
              }`}
            >
              {op.label}
            </button>
          ))}
        </div>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar text-xs">
          {/* Resumen Bancario */}
          <div className="p-3.5 rounded-2xl bg-[#040711]/90 border border-slate-800/80 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono tabular-nums">
              {esTarjeta ? (
                <>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Consumos</span>
                    <span className="text-sm font-bold text-rose-400">
                      {simbolo} {estadoCuenta.totalConsumos.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Cuotas Ciclo</span>
                    <span className="text-sm font-bold text-violet-300">
                      {simbolo} {estadoCuenta.totalCuotasCiclo.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Desgravamen</span>
                    <span className="text-sm font-bold text-amber-300">
                      {simbolo} {estadoCuenta.desgravamenEstimado.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Pagos</span>
                    <span className="text-sm font-bold text-emerald-400">
                      -{simbolo} {estadoCuenta.totalPagosAplicados.toFixed(2)}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Ingresos</span>
                    <span className="text-sm font-bold text-emerald-400">
                      +{simbolo} {estadoCuenta.totalIngresosCiclo.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Gastos</span>
                    <span className="text-sm font-bold text-rose-400">
                      -{simbolo} {estadoCuenta.totalConsumos.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Entradas Trf.</span>
                    <span className="text-sm font-bold text-sky-300">
                      +{simbolo} {estadoCuenta.totalPagosAplicados.toFixed(2)}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0D1526] border border-slate-800/70">
                    <span className="block font-sans text-[10px] text-slate-400 uppercase">Salidas Trf.</span>
                    <span className="text-sm font-bold text-amber-300">
                      -{simbolo} {estadoCuenta.totalSalidasTransferencias.toFixed(2)}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80">
              <div>
                <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
                  {esTarjeta ? 'Total a Pagar del Ciclo' : 'Flujo Neto del Periodo'}
                </span>
                <span
                  className={`text-xl font-black font-mono tabular-nums ${
                    esTarjeta
                      ? estadoCuenta.totalAPagar > 0
                        ? 'text-rose-400'
                        : 'text-emerald-400'
                      : estadoCuenta.saldoPeriodo >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                  }`}
                >
                  {simbolo}{' '}
                  {(esTarjeta ? estadoCuenta.totalAPagar : estadoCuenta.saldoPeriodo).toLocaleString('es-PE', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2
                  })}
                </span>
              </div>

              {esTarjeta && onRegistrarPagoTarjeta && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRegistrarPagoTarjeta(cuenta.id);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/40 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <CreditCard className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                  <span>Registrar Pago de Tarjeta</span>
                </button>
              )}
            </div>
          </div>

          {/* Listado Cronológico */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Movimientos del Periodo ({estadoCuenta.movimientos.length})
              </span>
            </div>

            {estadoCuenta.movimientos.length === 0 ? (
              <div className="p-6 rounded-xl bg-[#040711]/60 border border-dashed border-slate-800/80 text-center text-slate-400">
                Sin movimientos registrados en este rango de fechas.
              </div>
            ) : (
              <div className="space-y-1.5">
                {estadoCuenta.movimientos.map((mov) => {
                  const esPositivo = mov.tipo === 'INGRESO' || mov.tipo === 'TRANSFERENCIA_ENTRADA';
                  return (
                    <div
                      key={mov.id}
                      className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#040711]/70 border border-slate-800/70"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                            esPositivo
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
                          }`}
                        >
                          {esPositivo ? (
                            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-100 truncate">{mov.descripcion}</div>
                          <div className="text-[10.5px] text-slate-400 flex items-center gap-1.5 font-mono tabular-nums">
                            <Calendar className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            <span>{formatearFechaDdMmYyyy(mov.fecha)}</span>
                            <span>·</span>
                            <span className="font-sans truncate">{mov.categoria}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className={`font-bold ${esPositivo ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {esPositivo ? '+' : '-'}{simbolo} {mov.montoMonedaCuenta.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-slate-400">{mov.estado}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800/60 bg-[#090D1A] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl border border-slate-800 hover:bg-slate-800 text-slate-200 text-xs font-semibold cursor-pointer"
          >
            Cerrar
          </button>
        </div>
        </>
      )}
    </ModalMotionShell>
  );
};
