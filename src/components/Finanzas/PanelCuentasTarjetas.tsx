/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/PanelCuentasTarjetas.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — Panel de Cuentas, Billeteras y Tarjetas)
 * DESCRIPCIÓN: Grid Cobalt Aerodynamic con saldos derivados reactivos, uso de
 *              línea de crédito, ciclos corte/pago, estado de cuenta y transferencias.
 * ============================================================================
 */

import React, { memo, useMemo, useState } from 'react';
import {
  CreditCard,
  Wallet,
  Landmark,
  Plus,
  ArrowLeftRight,
  FileText,
  Pencil,
  Trash2,
  Star
} from 'lucide-react';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { eliminarCuentaFinanciera } from '../../services/cuentasFinancierasService';
import {
  ETIQUETAS_TIPO_CUENTA,
  calcularResumenCuenta,
  calcularCiclosTarjeta,
  type ResumenCuentaFinanciera
} from '../../utils/cuentasFinancierasHelpers';
import { ModalCuentaFinanciera } from './ModalCuentaFinanciera';
import { ModalTransferenciaFinanciera } from './ModalTransferenciaFinanciera';
import { ModalEstadoCuentaCiclo } from './ModalEstadoCuentaCiclo';
import type {
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  TipoTransferenciaFinanciera
} from '../../types';

export interface PanelCuentasTarjetasProps {
  cuentas: CuentaFinancieraRecord[];
  gastos: GastoRecord[];
  ingresos: IngresoRecord[];
  cuotas: CuotaRecord[];
  transferencias: TransferenciaFinancieraRecord[];
  tipoCambioUsd: number;
  tipoCambioEur: number;
}

const PanelCuentasTarjetasComponent: React.FC<PanelCuentasTarjetasProps> = ({
  cuentas,
  gastos,
  ingresos,
  cuotas,
  transferencias,
  tipoCambioUsd,
  tipoCambioEur
}) => {
  const { estaOculto, programarEliminacion, hiddenIdsSet } = useUndoDelete();

  const [modalCuentaAbierto, setModalCuentaAbierto] = useState(false);
  const [cuentaEditar, setCuentaEditar] = useState<CuentaFinancieraRecord | null>(null);
  const [modalTransferenciaAbierto, setModalTransferenciaAbierto] = useState(false);
  const [destinoTransferenciaId, setDestinoTransferenciaId] = useState<string | null>(null);
  const [tipoTransferenciaInicial, setTipoTransferenciaInicial] = useState<TipoTransferenciaFinanciera>('TRANSFERENCIA');
  const [cuentaEstadoCuenta, setCuentaEstadoCuenta] = useState<CuentaFinancieraRecord | null>(null);

  const cuentasVisibles = useMemo(
    () =>
      cuentas.filter(
        (c) =>
          c.activa !== false &&
          !hiddenIdsSet.has(c.id) &&
          !estaOculto(c.id)
      ),
    [cuentas, hiddenIdsSet, estaOculto]
  );

  const { resumenesPorCuenta, ciclosPorCuenta, liquidezTotalPen, deudaTarjetasPen, lineaDisponibleTotalPen } = useMemo(() => {
    const mapa = new Map<string, ResumenCuentaFinanciera>();
    const mapaCiclos = new Map<string, ReturnType<typeof calcularCiclosTarjeta>>();
    const fechaHoy = new Date();
    let liquidez = 0;
    let deuda = 0;
    let disponible = 0;

    for (const c of cuentasVisibles) {
      const res = calcularResumenCuenta(c, gastos, ingresos, transferencias, cuotas, tipoCambioUsd, tipoCambioEur);
      mapa.set(c.id, res);
      if (res.esTarjetaCredito) {
        mapaCiclos.set(c.id, calcularCiclosTarjeta(c.dia_corte || 25, c.dia_pago || 10, fechaHoy));
        deuda += res.lineaUsadaPen;
        disponible += res.lineaDisponiblePen;
      } else {
        liquidez += res.saldoActualPen;
      }
    }

    return {
      resumenesPorCuenta: mapa,
      ciclosPorCuenta: mapaCiclos,
      liquidezTotalPen: liquidez,
      deudaTarjetasPen: deuda,
      lineaDisponibleTotalPen: disponible
    };
  }, [cuentasVisibles, gastos, ingresos, transferencias, cuotas, tipoCambioUsd, tipoCambioEur]);

  const abrirPagoTransferencia = (destinoId: string | null, tipo: TipoTransferenciaFinanciera) => {
    setDestinoTransferenciaId(destinoId);
    setTipoTransferenciaInicial(tipo);
    setModalTransferenciaAbierto(true);
  };

  const handleEliminarCuenta = (cuenta: CuentaFinancieraRecord) => {
    programarEliminacion({
      tabla: 'cuentas_financieras',
      id: cuenta.id,
      idsSecundarios: cuenta.codigo_legado ? [cuenta.codigo_legado] : [],
      etiqueta: cuenta.nombre,
      tipo: 'CUOTA',
      commit: async () => {
        await eliminarCuentaFinanciera(cuenta.id);
      }
    });
  };

  return (
    <section id="panel-cuentas-tarjetas" className="space-y-4">
      {/* Cabecera */}
      <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
            <Landmark className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Cuentas Bancarias, Billeteras y Tarjetas de Crédito</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Saldos, línea disponible y ciclos de corte/pago calculados en tiempo real.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {cuentasVisibles.length >= 2 && (
            <button
              type="button"
              id="btn-transferir-pagar-tc"
              onClick={() => abrirPagoTransferencia(null, 'TRANSFERENCIA')}
              className="min-h-[44px] sm:min-h-[36px] px-3.5 bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/30 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Transferir / Pagar TC</span>
            </button>
          )}
          <button
            type="button"
            id="btn-nueva-cuenta-tarjeta"
            onClick={() => {
              setCuentaEditar(null);
              setModalCuentaAbierto(true);
            }}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Cuenta / Tarjeta</span>
          </button>
        </div>
      </div>

      {/* Strip Resumen Superior */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Liquidez Total en Cuentas</div>
          <div className="text-xl font-black font-mono tabular-nums text-emerald-400 mt-1">
            S/ {liquidezTotalPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Deuda Total en Tarjetas</div>
          <div className="text-xl font-black font-mono tabular-nums text-rose-400 mt-1">
            S/ {deudaTarjetasPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
        <div className="portal-surface p-3.5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80">
          <div className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Línea Disponible Total</div>
          <div className="text-xl font-black font-mono tabular-nums text-sky-400 mt-1">
            S/ {lineaDisponibleTotalPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Grid de Cuentas y Tarjetas */}
      {cuentasVisibles.length === 0 ? (
        <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-8 px-6 text-center max-w-md mx-auto w-full">
          <Wallet className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
          <div className="text-sm font-semibold text-slate-200 mb-1">Sin cuentas ni tarjetas registradas</div>
          <p className="text-xs text-slate-400 leading-relaxed mb-4">
            Registra tus cuentas bancarias, Yape/Plin o tarjetas de crédito para controlar saldos, ciclos de corte y estados de cuenta.
          </p>
          <button
            type="button"
            onClick={() => {
              setCuentaEditar(null);
              setModalCuentaAbierto(true);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-semibold text-xs inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            <span>Registrar primera cuenta</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {cuentasVisibles.map((cuenta) => {
            const res = resumenesPorCuenta.get(cuenta.id);
            const esTarjeta = cuenta.tipo_cuenta === 'TARJETA_CREDITO';
            const simbolo = cuenta.moneda === 'USD' ? '$' : cuenta.moneda === 'EUR' ? '€' : 'S/';
            const ciclos = esTarjeta ? (ciclosPorCuenta.get(cuenta.id) ?? null) : null;

            const usoPct = res?.porcentajeUso ?? 0;
            const colorUso = usoPct >= 80 ? 'bg-rose-500' : usoPct >= 50 ? 'bg-amber-500' : 'bg-sky-500';

            return (
              <div
                key={cuenta.id}
                className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 relative flex flex-col justify-between gap-3 transition-colors duration-200"
              >
                <div
                  className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl pointer-events-none ${
                    esTarjeta ? 'bg-violet-500' : 'bg-sky-500'
                  }`}
                />

                <div className="space-y-2.5 pl-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                          {ETIQUETAS_TIPO_CUENTA[cuenta.tipo_cuenta]}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25">
                          {cuenta.moneda}
                        </span>
                        {cuenta.es_predeterminada && (
                          <span
                            title="Cuenta predeterminada"
                            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30"
                          >
                            <Star className="w-2.5 h-2.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Default</span>
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-slate-100 mt-1.5 truncate">{cuenta.nombre}</h4>
                      {cuenta.entidad_financiera && (
                        <p className="text-[11px] text-slate-400 truncate">{cuenta.entidad_financiera}</p>
                      )}
                    </div>
                    <span className="w-8 h-8 rounded-lg bg-[#040711] border border-slate-800 flex items-center justify-center shrink-0 text-sky-400">
                      {esTarjeta ? (
                        <CreditCard className="w-4 h-4 text-violet-400" strokeWidth={1.75} aria-hidden="true" />
                      ) : cuenta.tipo_cuenta === 'EFECTIVO' || cuenta.tipo_cuenta === 'BILLETERA_DIGITAL' ? (
                        <Wallet className="w-4 h-4 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Landmark className="w-4 h-4 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      )}
                    </span>
                  </div>

                  {/* Saldos / Línea */}
                  {esTarjeta && res ? (
                    <div className="bg-[#040711]/70 border border-slate-800/80 rounded-xl p-2.5 space-y-2 font-mono tabular-nums">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="block font-sans text-[10px] text-slate-400 uppercase">Línea Usada</span>
                          <span className="text-sm font-bold text-rose-400">
                            {simbolo} {res.lineaUsada.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="block font-sans text-[10px] text-slate-400 uppercase">Disponible</span>
                          <span className="text-sm font-bold text-emerald-400">
                            {simbolo} {res.lineaDisponible.toFixed(2)}
                          </span>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <div className="flex justify-between text-[10px] text-slate-400">
                          <span className="font-sans">Uso de línea</span>
                          <span className="font-bold text-slate-200">{usoPct}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                          <div className={`h-full rounded-full ${colorUso}`} style={{ width: `${usoPct}%` }} />
                        </div>
                      </div>
                      {ciclos && (
                        <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-800/70">
                          <span className="text-slate-400">
                            Corte en <strong className="text-sky-300">{ciclos.diasParaCorte}d</strong>
                          </span>
                          <span className="text-slate-400">
                            Pago en <strong className="text-amber-300">{ciclos.diasParaPago}d</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="bg-[#040711]/70 border border-slate-800/80 rounded-xl p-3 font-mono tabular-nums">
                      <span className="block font-sans text-[10px] text-slate-400 uppercase">Saldo Disponible</span>
                      <span
                        className={`text-lg font-black ${
                          (res?.saldoActual ?? 0) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {simbolo}{' '}
                        {(res?.saldoActual ?? 0).toLocaleString('es-PE', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2
                        })}
                      </span>
                    </div>
                  )}
                </div>

                {/* Acciones */}
                <div className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-slate-800/80 pl-1 flex-wrap">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCuentaEstadoCuenta(cuenta)}
                      className="min-h-[38px] px-2.5 rounded-lg bg-[#040711]/80 hover:bg-slate-800/80 text-slate-200 hover:text-sky-300 border border-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Estado</span>
                    </button>
                    {cuentasVisibles.length >= 2 && (
                      <button
                        type="button"
                        onClick={() =>
                          abrirPagoTransferencia(cuenta.id, esTarjeta ? 'PAGO_TARJETA' : 'TRANSFERENCIA')
                        }
                        className="min-h-[38px] px-2.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/30 text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>{esTarjeta ? 'Pagar' : 'Mover'}</span>
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCuentaEditar(cuenta);
                        setModalCuentaAbierto(true);
                      }}
                      aria-label={`Editar ${cuenta.nombre}`}
                      className="min-h-[38px] min-w-[38px] rounded-lg bg-[#040711]/70 hover:bg-slate-800/80 text-slate-400 hover:text-sky-300 border border-slate-800/80 flex items-center justify-center transition cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleEliminarCuenta(cuenta)}
                      aria-label={`Eliminar ${cuenta.nombre}`}
                      className="min-h-[38px] min-w-[38px] rounded-lg bg-[#040711]/70 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-800/80 flex items-center justify-center transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modales */}
      <ModalCuentaFinanciera
        isOpen={modalCuentaAbierto}
        onClose={() => {
          setModalCuentaAbierto(false);
          setCuentaEditar(null);
        }}
        cuentaEditar={cuentaEditar}
      />

      <ModalTransferenciaFinanciera
        isOpen={modalTransferenciaAbierto}
        onClose={() => {
          setModalTransferenciaAbierto(false);
          setDestinoTransferenciaId(null);
        }}
        cuentas={cuentasVisibles}
        resumenesPorCuenta={resumenesPorCuenta}
        tipoCambioUsd={tipoCambioUsd}
        tipoCambioEur={tipoCambioEur}
        destinoInicialId={destinoTransferenciaId}
        tipoInicial={tipoTransferenciaInicial}
      />

      <ModalEstadoCuentaCiclo
        cuenta={cuentaEstadoCuenta}
        gastos={gastos}
        ingresos={ingresos}
        cuotas={cuotas}
        transferencias={transferencias}
        tipoCambioUsd={tipoCambioUsd}
        tipoCambioEur={tipoCambioEur}
        onClose={() => setCuentaEstadoCuenta(null)}
        onRegistrarPagoTarjeta={(cuentaId) => abrirPagoTransferencia(cuentaId, 'PAGO_TARJETA')}
      />
    </section>
  );
};

export const PanelCuentasTarjetas = memo(PanelCuentasTarjetasComponent);
