/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalCuentaFinanciera.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — CRUD Cuentas, Billeteras y Tarjetas de Crédito)
 * DESCRIPCIÓN: Bottom Sheet móvil / Modal Cobalt Aerodynamic con soporte completo
 *              para tarjetas de crédito (corte, pago, desgravamen, membresía, TEA).
 * ============================================================================
 */

import React, { useState, useEffect, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { X, CreditCard, Wallet, Landmark, Save } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  crearCuentaFinanciera,
  actualizarCuentaFinanciera
} from '../../services/cuentasFinancierasService';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import type {
  CuentaFinancieraRecord,
  TipoCuentaFinanciera,
  TipoDesgravamen
} from '../../types';

export interface ModalCuentaFinancieraProps {
  isOpen: boolean;
  onClose: () => void;
  cuentaEditar?: CuentaFinancieraRecord | null;
}

const TIPOS_CUENTA: Array<{ valor: TipoCuentaFinanciera; etiqueta: string }> = [
  { valor: 'BANCO_AHORRO', etiqueta: 'Cuenta Ahorro' },
  { valor: 'BANCO_CORRIENTE', etiqueta: 'Cuenta Corriente' },
  { valor: 'BILLETERA_DIGITAL', etiqueta: 'Billetera Digital (Yape/Plin)' },
  { valor: 'EFECTIVO', etiqueta: 'Efectivo' },
  { valor: 'TARJETA_CREDITO', etiqueta: 'Tarjeta de Crédito' }
];

export const ModalCuentaFinanciera: React.FC<ModalCuentaFinancieraProps> = ({
  isOpen,
  onClose,
  cuentaEditar = null
}) => {
  useBodyScrollLock(isOpen);

  const [nombre, setNombre] = useState('');
  const [tipoCuenta, setTipoCuenta] = useState<TipoCuentaFinanciera>('BANCO_AHORRO');
  const [entidad, setEntidad] = useState('');
  const [moneda, setMoneda] = useState<'PEN' | 'USD' | 'EUR'>('PEN');
  const [saldoInicial, setSaldoInicial] = useState('0');
  const [lineaCredito, setLineaCredito] = useState('');
  const [diaCorte, setDiaCorte] = useState('25');
  const [diaPago, setDiaPago] = useState('10');
  const [desgravamenTipo, setDesgravamenTipo] = useState<TipoDesgravamen>('NINGUNO');
  const [desgravamenValor, setDesgravamenValor] = useState('');
  const [exonerarSaldoCero, setExonerarSaldoCero] = useState(true);
  const [membresiaAnual, setMembresiaAnual] = useState('');
  const [teaReferencial, setTeaReferencial] = useState('');
  const [esPredeterminada, setEsPredeterminada] = useState(false);
  const [notas, setNotas] = useState('');
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const esEdicion = Boolean(cuentaEditar);
  const esTarjeta = tipoCuenta === 'TARJETA_CREDITO';

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setGuardando(false);
    if (cuentaEditar) {
      setNombre(cuentaEditar.nombre || '');
      setTipoCuenta(cuentaEditar.tipo_cuenta || 'BANCO_AHORRO');
      setEntidad(cuentaEditar.entidad_financiera || '');
      setMoneda(cuentaEditar.moneda || 'PEN');
      setSaldoInicial(String(cuentaEditar.saldo_inicial ?? 0));
      setLineaCredito(cuentaEditar.linea_credito_total ? String(cuentaEditar.linea_credito_total) : '');
      setDiaCorte(cuentaEditar.dia_corte ? String(cuentaEditar.dia_corte) : '25');
      setDiaPago(cuentaEditar.dia_pago ? String(cuentaEditar.dia_pago) : '10');
      setDesgravamenTipo(cuentaEditar.desgravamen_tipo || 'NINGUNO');
      setDesgravamenValor(cuentaEditar.desgravamen_valor ? String(cuentaEditar.desgravamen_valor) : '');
      setExonerarSaldoCero(cuentaEditar.desgravamen_exonerar_saldo_cero !== false);
      setMembresiaAnual(cuentaEditar.membresia_anual ? String(cuentaEditar.membresia_anual) : '');
      setTeaReferencial(cuentaEditar.tea_referencial ? String(cuentaEditar.tea_referencial) : '');
      setEsPredeterminada(Boolean(cuentaEditar.es_predeterminada));
      setNotas(cuentaEditar.notas || '');
    } else {
      setNombre('');
      setTipoCuenta('BANCO_AHORRO');
      setEntidad('');
      setMoneda('PEN');
      setSaldoInicial('0');
      setLineaCredito('');
      setDiaCorte('25');
      setDiaPago('10');
      setDesgravamenTipo('NINGUNO');
      setDesgravamenValor('');
      setExonerarSaldoCero(true);
      setMembresiaAnual('');
      setTeaReferencial('');
      setEsPredeterminada(false);
      setNotas('');
    }
  }, [isOpen, cuentaEditar]);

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

  const parseOpcionalNum = (val: string, min = 0, max = 999_999_999_999.99): number | null => {
    const limpio = val.trim();
    if (!limpio) return null;
    const n = parseFloat(limpio);
    if (!Number.isFinite(n)) return null;
    return Math.min(max, Math.max(min, n));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || guardando) return;
    if (!nombre.trim()) {
      setErrorMsg('Ingresa un nombre para la cuenta o tarjeta.');
      return;
    }

    const saldoRaw = parseFloat(saldoInicial);
    const saldoNum = Number.isFinite(saldoRaw)
      ? Math.min(999_999_999_999.99, Math.max(-999_999_999_999.99, saldoRaw))
      : 0;
    const lineaNum = esTarjeta ? parseOpcionalNum(lineaCredito, 0, 999_999_999_999.99) : null;
    const corteParsed = parseInt(diaCorte, 10);
    const pagoParsed = parseInt(diaPago, 10);
    const corteNum = esTarjeta ? Math.min(31, Math.max(1, Number.isFinite(corteParsed) ? corteParsed : 25)) : null;
    const pagoNum = esTarjeta ? Math.min(31, Math.max(1, Number.isFinite(pagoParsed) ? pagoParsed : 10)) : null;
    const desgMax = desgravamenTipo === 'PORCENTAJE' ? 100 : 999_999.9999;
    const desgValNum = esTarjeta && desgravamenTipo !== 'NINGUNO' ? parseOpcionalNum(desgravamenValor, 0, desgMax) : null;
    const membresiaNum = esTarjeta ? parseOpcionalNum(membresiaAnual, 0, 9_999_999_999.99) : null;
    const teaNum = esTarjeta ? parseOpcionalNum(teaReferencial, 0, 999.99) : null;

    submittingRef.current = true;
    setGuardando(true);
    setErrorMsg(null);

    try {
      const payload: Partial<CuentaFinancieraRecord> = {
        nombre: nombre.trim(),
        tipo_cuenta: tipoCuenta,
        entidad_financiera: entidad.trim() || undefined,
        moneda,
        saldo_inicial: saldoNum,
        linea_credito_total: lineaNum,
        dia_corte: corteNum,
        dia_pago: pagoNum,
        desgravamen_tipo: esTarjeta ? desgravamenTipo : 'NINGUNO',
        desgravamen_valor: desgValNum,
        desgravamen_exonerar_saldo_cero: esTarjeta ? exonerarSaldoCero : true,
        membresia_anual: membresiaNum,
        tea_referencial: teaNum,
        es_predeterminada: esPredeterminada,
        activa: true,
        notas: notas.trim() || undefined
      };

      if (cuentaEditar) {
        await actualizarCuentaFinanciera(cuentaEditar.id, payload);
        mostrarToastCobalt(`Cuenta actualizada: ${nombre.trim()}`, 'success');
      } else {
        await crearCuentaFinanciera(payload);
        mostrarToastCobalt(`Cuenta creada: ${nombre.trim()}`, 'success');
      }
      onClose();
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalCuentaFinanciera] Error guardando cuenta:', err);
      setErrorMsg('No se pudo guardar la cuenta. Intenta nuevamente.');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-cuenta-financiera-backdrop"
      cardId="modal-cuenta-financiera-card"
      ariaLabel={esEdicion ? 'Editar cuenta financiera' : 'Nueva cuenta o tarjeta'}
      backdropClassName="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-lg max-h-[92dvh] flex flex-col bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 overflow-hidden text-slate-100"
    >
        {/* Cabecera */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 flex items-center justify-center">
              {esTarjeta ? (
                <CreditCard className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              ) : tipoCuenta === 'EFECTIVO' || tipoCuenta === 'BILLETERA_DIGITAL' ? (
                <Wallet className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Landmark className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                {esEdicion ? 'Editar Cuenta / Tarjeta' : 'Nueva Cuenta o Tarjeta'}
              </h3>
              <p className="text-[11px] text-slate-400">
                Saldos y estados de cuenta derivados en tiempo real
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de cuenta"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 space-y-3.5 custom-scrollbar text-xs">
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Nombre de la Cuenta</label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. BCP Soles, Yape, Visa Signature..."
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/60"
                />
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Tipo de Cuenta</label>
                <select
                  value={tipoCuenta}
                  onChange={(e) => setTipoCuenta(e.target.value as TipoCuentaFinanciera)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 outline-none focus:border-sky-500/60 cursor-pointer"
                >
                  {TIPOS_CUENTA.map((t) => (
                    <option key={t.valor} value={t.valor} className="bg-[#0D1526]">
                      {t.etiqueta}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Entidad / Banco</label>
                <input
                  type="text"
                  value={entidad}
                  onChange={(e) => setEntidad(e.target.value)}
                  placeholder="Ej. BCP, BBVA, Interbank"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/60"
                />
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">Moneda</label>
                <select
                  value={moneda}
                  onChange={(e) => setMoneda(e.target.value as 'PEN' | 'USD' | 'EUR')}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 font-mono outline-none focus:border-sky-500/60 cursor-pointer"
                >
                  <option value="PEN" className="bg-[#0D1526]">PEN (S/)</option>
                  <option value="USD" className="bg-[#0D1526]">USD ($)</option>
                  <option value="EUR" className="bg-[#0D1526]">EUR (€)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 font-semibold mb-1">
                  {esTarjeta ? 'Deuda Inicial' : 'Saldo Inicial'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={saldoInicial}
                  onKeyDown={(e) => {
                    if (['e', 'E', '+'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => setSaldoInicial(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-sky-500/60"
                />
              </div>
            </div>

            {/* Configuración Avanzada de Tarjeta de Crédito */}
            {esTarjeta && (
              <div className="p-3.5 rounded-2xl bg-[#040711]/80 border border-violet-500/30 space-y-3">
                <div className="flex items-center gap-2 text-violet-300 font-bold text-xs border-b border-slate-800/80 pb-2">
                  <CreditCard className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Parámetros de Tarjeta de Crédito</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Línea de Crédito Total</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={lineaCredito}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setLineaCredito(e.target.value)}
                      placeholder="Ej. 8000"
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-violet-500/60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Día de Corte (1–31)</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={diaCorte}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setDiaCorte(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-violet-500/60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Día Límite Pago (1–31)</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={diaPago}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setDiaPago(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-violet-500/60"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Seguro de Desgravamen</label>
                    <select
                      value={desgravamenTipo}
                      onChange={(e) => setDesgravamenTipo(e.target.value as TipoDesgravamen)}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 outline-none focus:border-violet-500/60 cursor-pointer"
                    >
                      <option value="NINGUNO" className="bg-[#0D1526]">Ninguno</option>
                      <option value="FIJO" className="bg-[#0D1526]">Monto Fijo</option>
                      <option value="PORCENTAJE" className="bg-[#0D1526]">% del Saldo</option>
                    </select>
                  </div>
                  {desgravamenTipo !== 'NINGUNO' && (
                    <div>
                      <label className="block text-slate-400 font-semibold mb-1">
                        {desgravamenTipo === 'FIJO' ? `Monto Fijo (${moneda})` : 'Porcentaje (%)'}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        max={desgravamenTipo === 'PORCENTAJE' ? '100' : undefined}
                        inputMode="decimal"
                        value={desgravamenValor}
                        onKeyDown={(e) => {
                          if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                        }}
                        onChange={(e) => setDesgravamenValor(e.target.value)}
                        placeholder={desgravamenTipo === 'FIJO' ? 'Ej. 9.90' : 'Ej. 0.35'}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-violet-500/60"
                      />
                    </div>
                  )}
                </div>

                {desgravamenTipo !== 'NINGUNO' && (
                  <SwitchCobalt
                    id="switch-exonerar-desgravamen"
                    checked={exonerarSaldoCero}
                    onChange={setExonerarSaldoCero}
                    label="Exonerar si saldo al corte es 0"
                    sublabel="No cobrar desgravamen cuando no haya deuda facturada"
                    size="sm"
                  />
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-slate-800/60">
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Membresía Anual (Opc.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={membresiaAnual}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setMembresiaAnual(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums outline-none focus:border-violet-500/60"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">TEA Referencial % (Opc.)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="999.99"
                      inputMode="decimal"
                      value={teaReferencial}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setTeaReferencial(e.target.value)}
                      placeholder="Ej. 45.0"
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums outline-none focus:border-violet-500/60"
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="pt-1 border-t border-slate-800/60">
              <SwitchCobalt
                id="switch-cuenta-predeterminada"
                checked={esPredeterminada}
                onChange={setEsPredeterminada}
                label="Cuenta predeterminada para nuevos gastos"
                sublabel="Se preseleccionará automáticamente en registro rápido y gastos"
                size="sm"
              />
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-800/60 bg-[#090D1A]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-800 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              id="btn-guardar-cuenta-financiera"
              className="min-h-[44px] px-5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/40 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{guardando ? 'Guardando...' : esEdicion ? 'Guardar Cambios' : 'Crear Cuenta'}</span>
            </button>
          </div>
        </form>
    </ModalMotionShell>
  );
};
