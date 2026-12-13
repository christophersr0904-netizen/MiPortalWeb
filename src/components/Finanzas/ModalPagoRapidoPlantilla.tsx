/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalPagoRapidoPlantilla.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-02 (Fase 2 — Mini-Sheet Pago Rápido <5s)
 * DESCRIPCIÓN: Bottom Sheet numérico Cobalt Aerodynamic para registrar un gasto
 *              desde una plantilla en 1 toque (<5 segundos).
 * ============================================================================
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { X, Zap, Check } from 'lucide-react';
import { db } from '../../db/db';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { crearGastoDetallado } from '../../services/gastosService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { convertirAPen } from '../../utils/finanzasHelpers';
import { triggerHaptic } from '../../utils/haptics';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { OPCIONES_METODO_PAGO_COBALT } from '../../constants/uiMappers';
import type { PlantillaGastoRapido, MonedaPlantilla } from '../../utils/plantillasGastoHelpers';

export interface ModalPagoRapidoPlantillaProps {
  plantilla: PlantillaGastoRapido | null;
  tipoCambioUsd: number;
  tipoCambioEur: number;
  onClose: () => void;
  onGastoRegistrado: (gastoId: string, marcarPorDetallar: boolean) => void;
}

const MONEDAS: MonedaPlantilla[] = ['PEN', 'USD', 'EUR'];

export const ModalPagoRapidoPlantilla: React.FC<ModalPagoRapidoPlantillaProps> = ({
  plantilla,
  tipoCambioUsd,
  tipoCambioEur,
  onClose,
  onGastoRegistrado
}) => {
  const isOpen = Boolean(plantilla);
  useBodyScrollLock(isOpen);

  const [montoStr, setMontoStr] = useState('');
  const [moneda, setMoneda] = useState<MonedaPlantilla>('PEN');
  const [metodoPago, setMetodoPago] = useState('Yape / Plin');
  const [cuentaId, setCuentaId] = useState<string>('');
  const [marcarPorDetallar, setMarcarPorDetallar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const cuentasLive = useLiveQuery(() => db.cuentas_financieras.toArray(), []) ?? [];
  const cuentasActivas = useMemo(() => cuentasLive.filter((c) => c.activa !== false), [cuentasLive]);

  useEffect(() => {
    if (!plantilla) return;
    setMontoStr(plantilla.monto_sugerido ? String(plantilla.monto_sugerido) : '');
    setMoneda(plantilla.moneda_original || 'PEN');
    setMetodoPago(plantilla.metodo_pago || 'Yape / Plin');
    const pred = cuentasActivas.find((c) => c.es_predeterminada);
    setCuentaId(pred?.id || '');
    setMarcarPorDetallar(true);
    setGuardando(false);
    setErrorMsg(null);
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 60);
    return () => window.clearTimeout(t);
  }, [plantilla, cuentasActivas]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!plantilla) return null;

  const montoNum = parseFloat(montoStr);
  const tcAplicado = moneda === 'USD' ? tipoCambioUsd : moneda === 'EUR' ? tipoCambioEur : 1;
  const montoPenCalculado = Number.isFinite(montoNum) && montoNum > 0
    ? convertirAPen(montoNum, moneda, tipoCambioUsd, tipoCambioEur)
    : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardando) return;
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorMsg('Ingresa un monto mayor a 0.');
      inputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setGuardando(true);
    try {
      const { gasto: gastoCreado } = await crearGastoDetallado({
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        cuenta_id: cuentaId || null,
        categoria_gasto: plantilla.categoria_gasto || 'Varios',
        descripcion_gasto: plantilla.nombre,
        moneda_original: moneda,
        monto_original: montoNum,
        tipo_cambio: tcAplicado,
        monto_pen: montoPenCalculado,
        fecha_gasto: formatFechaIsoLocal(new Date()),
        estado_pago: 'PAGADO',
        metodo_pago: metodoPago,
        agendar_calendar: false,
        agendado_calendar: 'No'
      });

      triggerHaptic('success');
      mostrarToastCobalt(
        `Gasto registrado: ${plantilla.nombre} (S/ ${montoPenCalculado.toFixed(2)})`,
        'success'
      );
      onGastoRegistrado(gastoCreado.id, marcarPorDetallar);
      onClose();
    } catch (err) {
      console.error('[ModalPagoRapidoPlantilla] Error registrando gasto rápido:', err);
      setErrorMsg('No se pudo registrar el gasto. Intenta nuevamente.');
    } finally {
      setGuardando(false);
    }
  };

  return createPortal(
    <div
      id="modal-pago-rapido-backdrop"
      className="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="modal-pago-rapido-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Registro rápido ${plantilla.nombre}`}
        className="w-full max-w-md bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden text-slate-100"
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100 truncate">{plantilla.nombre}</h3>
              <p className="text-[11px] text-slate-400 truncate">{plantilla.categoria_gasto}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar captura rápida"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
              {errorMsg}
            </div>
          )}

          {/* Monto Hero */}
          <div className="p-3 rounded-2xl bg-[#040711] border border-slate-800/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="input-monto-pago-rapido" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Monto del Gasto
              </label>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0D1526] border border-slate-800/80 gap-0.5">
                {MONEDAS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMoneda(m)}
                    className={`h-7 px-2 rounded-md text-[11px] font-mono tabular-nums font-bold transition cursor-pointer ${
                      moneda === m
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <input
              ref={inputRef}
              id="input-monto-pago-rapido"
              type="number"
              step="0.01"
              min="0.01"
              inputMode="decimal"
              autoFocus
              required
              value={montoStr}
              onChange={(e) => setMontoStr(e.target.value)}
              placeholder="0.00"
              className="w-full bg-[#0D1526] border border-slate-800/80 focus:border-sky-500/70 focus:ring-1 focus:ring-sky-500/40 rounded-xl px-3 py-2.5 text-3xl font-mono tabular-nums font-bold text-center text-slate-100 placeholder-slate-600 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            {moneda !== 'PEN' && montoPenCalculado > 0 && (
              <div className="text-center text-[11px] font-mono tabular-nums text-emerald-400 font-semibold">
                ≈ S/ {montoPenCalculado.toFixed(2)} (TC {tcAplicado.toFixed(3)})
              </div>
            )}
          </div>

          {/* Método de Pago Compacto + Cuenta / Tarjeta Opcional */}
          <div className={cuentasActivas.length > 0 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2.5' : ''}>
            <div>
              <label htmlFor="select-metodo-pago-rapido" className="block text-[11px] font-semibold text-slate-400 mb-1">
                Método de Pago
              </label>
              <select
                id="select-metodo-pago-rapido"
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800/80 focus:border-sky-500/70 text-xs text-slate-100 font-medium outline-none cursor-pointer"
              >
                {OPCIONES_METODO_PAGO_COBALT.map((op) => (
                  <option key={op.valor} value={op.valor} className="bg-[#0D1526] text-slate-100">
                    {op.etiqueta}
                  </option>
                ))}
              </select>
            </div>
            {cuentasActivas.length > 0 && (
              <div>
                <label htmlFor="select-cuenta-pago-rapido" className="block text-[11px] font-semibold text-slate-400 mb-1">
                  Cuenta / Tarjeta
                </label>
                <select
                  id="select-cuenta-pago-rapido"
                  value={cuentaId}
                  onChange={(e) => setCuentaId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800/80 focus:border-sky-500/70 text-xs text-slate-100 font-medium outline-none cursor-pointer"
                >
                  <option value="" className="bg-[#0D1526]">Sin asignar</option>
                  {cuentasActivas.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#0D1526]">
                      {c.nombre} ({c.moneda})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Toggle Por Detallar Después */}
          <div className="pt-1 border-t border-slate-800/60">
            <SwitchCobalt
              id="switch-pago-rapido-por-detallar"
              checked={marcarPorDetallar}
              onChange={setMarcarPorDetallar}
              label="Marcar para detallar después"
              sublabel="Permite completar proyecto o comprobante más tarde"
              size="sm"
            />
          </div>

          {/* CTA Único */}
          <button
            type="submit"
            disabled={guardando}
            id="btn-submit-pago-rapido"
            className="w-full min-h-[44px] rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/40 text-xs font-bold flex items-center justify-center gap-2 transition active:scale-[0.98] cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{guardando ? 'Registrando...' : 'Registrar Gasto'}</span>
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
};
