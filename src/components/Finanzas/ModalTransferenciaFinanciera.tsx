/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalTransferenciaFinanciera.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — Transferencias Internas y Pago de Tarjeta)
 * DESCRIPCIÓN: Bottom Sheet Cobalt Aerodynamic para mover fondos entre cuentas o
 *              pagar tarjetas de crédito con soporte bimoneda y atajo de deuda actual.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, ArrowLeftRight, CreditCard, Check } from 'lucide-react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { crearTransferenciaFinanciera } from '../../services/cuentasFinancierasService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { convertirAPen } from '../../utils/finanzasHelpers';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import type { CuentaFinancieraRecord, TipoTransferenciaFinanciera } from '../../types';
import type { ResumenCuentaFinanciera } from '../../utils/cuentasFinancierasHelpers';

export interface ModalTransferenciaFinancieraProps {
  isOpen: boolean;
  onClose: () => void;
  cuentas: CuentaFinancieraRecord[];
  resumenesPorCuenta: Map<string, ResumenCuentaFinanciera>;
  tipoCambioUsd: number;
  tipoCambioEur: number;
  destinoInicialId?: string | null;
  tipoInicial?: TipoTransferenciaFinanciera;
}

export const ModalTransferenciaFinanciera: React.FC<ModalTransferenciaFinancieraProps> = ({
  isOpen,
  onClose,
  cuentas,
  resumenesPorCuenta,
  tipoCambioUsd,
  tipoCambioEur,
  destinoInicialId = null,
  tipoInicial = 'TRANSFERENCIA'
}) => {
  useBodyScrollLock(isOpen);

  const [tipoTransferencia, setTipoTransferencia] = useState<TipoTransferenciaFinanciera>(tipoInicial);
  const [cuentaOrigenId, setCuentaOrigenId] = useState('');
  const [cuentaDestinoId, setCuentaDestinoId] = useState('');
  const [montoOrigen, setMontoOrigen] = useState('');
  const [tipoCambio, setTipoCambio] = useState(1);
  const [fecha, setFecha] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cuentasActivas = useMemo(() => cuentas.filter((c) => c.activa !== false), [cuentas]);
  const cuentasOrigenDisponibles = useMemo(
    () => cuentasActivas.filter((c) => c.tipo_cuenta !== 'TARJETA_CREDITO'),
    [cuentasActivas]
  );

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setGuardando(false);
    setFecha(formatFechaIsoLocal(new Date()));
    setDescripcion('');
    setMontoOrigen('');

    const destinoObj = destinoInicialId ? cuentasActivas.find((c) => c.id === destinoInicialId) : null;
    const tipoResuelto: TipoTransferenciaFinanciera =
      destinoObj?.tipo_cuenta === 'TARJETA_CREDITO' ? 'PAGO_TARJETA' : tipoInicial;
    setTipoTransferencia(tipoResuelto);

    const origenDefault = cuentasOrigenDisponibles.find((c) => c.es_predeterminada && c.id !== destinoInicialId)
      || cuentasOrigenDisponibles.find((c) => c.id !== destinoInicialId)
      || cuentasOrigenDisponibles[0];
    setCuentaOrigenId(origenDefault?.id || '');

    if (destinoObj) {
      setCuentaDestinoId(destinoObj.id);
    } else {
      const destDefault = cuentasActivas.find((c) => c.id !== origenDefault?.id);
      setCuentaDestinoId(destDefault?.id || '');
    }
  }, [isOpen, destinoInicialId, tipoInicial, cuentasActivas, cuentasOrigenDisponibles]);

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

  const cuentaOrigen = useMemo(
    () => cuentasActivas.find((c) => c.id === cuentaOrigenId) || null,
    [cuentasActivas, cuentaOrigenId]
  );
  const cuentaDestino = useMemo(
    () => cuentasActivas.find((c) => c.id === cuentaDestinoId) || null,
    [cuentasActivas, cuentaDestinoId]
  );

  const esBimoneda = Boolean(cuentaOrigen && cuentaDestino && cuentaOrigen.moneda !== cuentaDestino.moneda);

  useEffect(() => {
    if (!cuentaOrigen || !cuentaDestino || cuentaOrigen.moneda === cuentaDestino.moneda) {
      setTipoCambio(1);
      return;
    }
    if (cuentaOrigen.moneda === 'USD' || cuentaDestino.moneda === 'USD') {
      setTipoCambio(tipoCambioUsd);
    } else {
      setTipoCambio(tipoCambioEur);
    }
  }, [cuentaOrigen, cuentaDestino, tipoCambioUsd, tipoCambioEur]);

  const montoOrigenNum = parseFloat(montoOrigen);
  const montoDestinoCalculado = useMemo(() => {
    if (!Number.isFinite(montoOrigenNum) || montoOrigenNum <= 0) return 0;
    if (!cuentaOrigen || !cuentaDestino || cuentaOrigen.moneda === cuentaDestino.moneda) {
      return Number(montoOrigenNum.toFixed(2));
    }
    const enPen = convertirAPen(
      montoOrigenNum,
      cuentaOrigen.moneda,
      cuentaOrigen.moneda === 'USD' || cuentaDestino.moneda === 'USD' ? tipoCambio : tipoCambioUsd,
      cuentaOrigen.moneda === 'EUR' || cuentaDestino.moneda === 'EUR' ? tipoCambio : tipoCambioEur
    );
    if (cuentaDestino.moneda === 'USD') {
      return Number((enPen / (tipoCambio > 0 ? tipoCambio : tipoCambioUsd)).toFixed(2));
    }
    if (cuentaDestino.moneda === 'EUR') {
      return Number((enPen / (tipoCambio > 0 ? tipoCambio : tipoCambioEur)).toFixed(2));
    }
    return Number(enPen.toFixed(2));
  }, [montoOrigenNum, cuentaOrigen, cuentaDestino, tipoCambio, tipoCambioUsd, tipoCambioEur]);

  const resumenDestino = cuentaDestino ? resumenesPorCuenta.get(cuentaDestino.id) : undefined;
  const deudaActualDestino = resumenDestino?.esTarjetaCredito ? resumenDestino.deudaCorriente : 0;

  const handleUsarDeudaActual = () => {
    if (!cuentaDestino || !cuentaOrigen || deudaActualDestino <= 0) return;
    if (cuentaOrigen.moneda === cuentaDestino.moneda) {
      setMontoOrigen(deudaActualDestino.toFixed(2));
    } else {
      const deudaPen = convertirAPen(deudaActualDestino, cuentaDestino.moneda, tipoCambioUsd, tipoCambioEur);
      const enOrigen = cuentaOrigen.moneda === 'USD'
        ? deudaPen / (tipoCambio > 0 ? tipoCambio : tipoCambioUsd)
        : cuentaOrigen.moneda === 'EUR'
          ? deudaPen / (tipoCambio > 0 ? tipoCambio : tipoCambioEur)
          : deudaPen;
      setMontoOrigen(enOrigen.toFixed(2));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || guardando) return;
    if (!cuentaOrigen || !cuentaDestino) {
      setErrorMsg('Selecciona cuenta de origen y cuenta de destino.');
      return;
    }
    if (cuentaOrigen.id === cuentaDestino.id) {
      setErrorMsg('La cuenta de origen y destino deben ser diferentes.');
      return;
    }
    if (!Number.isFinite(montoOrigenNum) || montoOrigenNum <= 0 || montoOrigenNum > 999_999_999_999.99) {
      setErrorMsg('Ingresa un monto válido mayor a cero.');
      return;
    }
    if (esBimoneda && (!Number.isFinite(tipoCambio) || tipoCambio <= 0 || tipoCambio > 999_999.9999)) {
      setErrorMsg('Ingresa un tipo de cambio válido mayor a cero.');
      return;
    }
    if (!Number.isFinite(montoDestinoCalculado) || montoDestinoCalculado <= 0) {
      setErrorMsg('El monto calculado en destino debe ser mayor a cero.');
      return;
    }

    submittingRef.current = true;
    setGuardando(true);
    setErrorMsg(null);
    try {
      const tipoFinal: TipoTransferenciaFinanciera =
        cuentaDestino.tipo_cuenta === 'TARJETA_CREDITO' ? 'PAGO_TARJETA' : tipoTransferencia;
      await crearTransferenciaFinanciera({
        tipo_transferencia: tipoFinal,
        cuenta_origen_id: cuentaOrigen.id,
        cuenta_destino_id: cuentaDestino.id,
        monto_origen: Number(montoOrigenNum.toFixed(2)),
        moneda_origen: cuentaOrigen.moneda,
        monto_destino: montoDestinoCalculado,
        moneda_destino: cuentaDestino.moneda,
        tipo_cambio: esBimoneda ? tipoCambio : 1,
        fecha: fecha || formatFechaIsoLocal(new Date()),
        descripcion:
          descripcion.trim() ||
          (tipoFinal === 'PAGO_TARJETA'
            ? `Pago ${cuentaDestino.nombre} desde ${cuentaOrigen.nombre}`
            : `Transferencia ${cuentaOrigen.nombre} → ${cuentaDestino.nombre}`)
      });
      mostrarToastCobalt(
        tipoFinal === 'PAGO_TARJETA'
          ? `Pago de tarjeta registrado (${cuentaDestino.moneda} ${montoDestinoCalculado.toFixed(2)})`
          : `Transferencia registrada (${cuentaOrigen.moneda} ${montoOrigenNum.toFixed(2)})`,
        'success'
      );
      onClose();
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalTransferenciaFinanciera] Error:', err);
      setErrorMsg('No se pudo registrar la operación.');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-transferencia-backdrop"
      cardId="modal-transferencia-card"
      ariaLabel="Registrar transferencia o pago de tarjeta"
      backdropClassName="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-md max-h-[92dvh] flex flex-col bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 overflow-hidden text-slate-100"
    >
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-300 flex items-center justify-center">
              {tipoTransferencia === 'PAGO_TARJETA' ? (
                <CreditCard className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ArrowLeftRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {tipoTransferencia === 'PAGO_TARJETA' ? 'Pago de Tarjeta de Crédito' : 'Transferencia entre Cuentas'}
              </h3>
              <p className="text-[11px] text-slate-400">Movimiento interno sin alterar tus gastos mensuales</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de transferencia"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-4 space-y-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] text-xs custom-scrollbar">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Switcher tipo */}
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[#040711] border border-slate-800/80 gap-1">
            <button
              type="button"
              onClick={() => setTipoTransferencia('TRANSFERENCIA')}
              className={`min-h-[38px] rounded-lg font-semibold transition cursor-pointer ${
                tipoTransferencia === 'TRANSFERENCIA'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Transferencia
            </button>
            <button
              type="button"
              onClick={() => setTipoTransferencia('PAGO_TARJETA')}
              className={`min-h-[38px] rounded-lg font-semibold transition cursor-pointer ${
                tipoTransferencia === 'PAGO_TARJETA'
                  ? 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Pago Tarjeta
            </button>
          </div>

          <div>
            <label className="block text-slate-400 font-semibold mb-1">Cuenta Origen</label>
            <select
              value={cuentaOrigenId}
              onChange={(e) => {
                const nuevoOrigen = e.target.value;
                setCuentaOrigenId(nuevoOrigen);
                if (nuevoOrigen === cuentaDestinoId) {
                  const alternativa = cuentasActivas.find((c) => c.id !== nuevoOrigen);
                  setCuentaDestinoId(alternativa ? alternativa.id : '');
                }
              }}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-100 outline-none focus:border-sky-500/60 cursor-pointer"
            >
              {cuentasOrigenDisponibles.map((c) => (
                <option key={c.id} value={c.id} className="bg-[#0D1526]">
                  {c.nombre} ({c.moneda})
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-slate-400 font-semibold">
                {tipoTransferencia === 'PAGO_TARJETA' ? 'Tarjeta de Crédito Destino' : 'Cuenta Destino'}
              </label>
              {deudaActualDestino > 0 && (
                <button
                  type="button"
                  onClick={handleUsarDeudaActual}
                  className="text-[11px] font-semibold text-violet-300 hover:text-violet-200 underline cursor-pointer font-mono tabular-nums"
                >
                  Usar deuda actual ({cuentaDestino?.moneda} {deudaActualDestino.toFixed(2)})
                </button>
              )}
            </div>
            <select
              value={cuentaDestinoId}
              onChange={(e) => setCuentaDestinoId(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-100 outline-none focus:border-sky-500/60 cursor-pointer"
            >
              {cuentasActivas
                .filter((c) => c.id !== cuentaOrigenId)
                .map((c) => (
                  <option key={c.id} value={c.id} className="bg-[#0D1526]">
                    {c.nombre} ({c.moneda})
                  </option>
                ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 font-semibold mb-1">
                Monto ({cuentaOrigen?.moneda || 'PEN'})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                required
                value={montoOrigen}
                onKeyDown={(e) => {
                  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                }}
                onChange={(e) => setMontoOrigen(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold text-base outline-none focus:border-sky-500/60"
              />
            </div>

            <div>
              <InputFechaCobalt
                label="Fecha"
                value={fecha}
                onChange={setFecha}
                className="min-h-[44px] rounded-xl px-3 py-2"
              />
            </div>
          </div>

          {esBimoneda && (
            <div className="p-3 rounded-xl bg-[#040711]/80 border border-amber-500/30 flex items-center justify-between gap-3">
              <div>
                <label className="block text-[10px] text-amber-300 font-bold uppercase">Tipo de Cambio</label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={tipoCambio}
                  onKeyDown={(e) => {
                    if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v) && v > 0) setTipoCambio(v);
                  }}
                  className="mt-1 w-24 min-h-[36px] sm:h-8 px-2 rounded-lg bg-[#0D1526] border border-slate-800 text-base sm:text-xs text-amber-300 font-mono tabular-nums font-bold outline-none"
                />
              </div>
              <div className="text-right font-mono tabular-nums">
                <span className="block text-[10px] text-slate-400">Recibe en destino</span>
                <span className="text-sm font-bold text-emerald-400">
                  {cuentaDestino?.moneda} {montoDestinoCalculado.toFixed(2)}
                </span>
              </div>
            </div>
          )}

          <div>
            <label className="block text-slate-400 font-semibold mb-1">Descripción (Opcional)</label>
            <input
              type="text"
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Ej. Pago total ciclo actual"
              className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/60"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/60">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-800 hover:bg-slate-800 text-slate-300 font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="min-h-[44px] px-5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/40 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span>{guardando ? 'Registrando...' : 'Confirmar Operación'}</span>
            </button>
          </div>
        </form>
    </ModalMotionShell>
  );
};
