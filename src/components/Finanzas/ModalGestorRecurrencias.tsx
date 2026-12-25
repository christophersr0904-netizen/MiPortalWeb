/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalGestorRecurrencias.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-04 (Fase 4 — Gestor de Pagos Fijos y Suscripciones)
 * DESCRIPCIÓN: Bottom Sheet Cobalt Aerodynamic para administrar reglas de
 *              gastos e ingresos recurrentes, pausar/reactivar, editar y eliminar.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import {
  X,
  Repeat,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  Save,
  ArrowDownRight,
  ArrowUpRight
} from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  crearReglaRecurrencia,
  actualizarReglaRecurrencia,
  alternarEstadoReglaRecurrencia,
  eliminarReglaRecurrencia
} from '../../services/recurrenciaFinancieraService';
import {
  ETIQUETAS_FRECUENCIA_FINANCIERA,
  calcularEquivalenteMensualPen
} from '../../utils/recurrenciaFinancieraHelpers';
import { formatearFechaDdMmYyyy, formatFechaIsoLocal } from '../../utils/timeFormatters';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import {
  OPCIONES_CATEGORIA_GASTO_COBALT,
  OPCIONES_CATEGORIA_INGRESO_COBALT,
  OPCIONES_METODO_PAGO_COBALT
} from '../../constants/uiMappers';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import type {
  ReglaRecurrenciaFinancieraRecord,
  CuentaFinancieraRecord,
  FrecuenciaRecurrenciaFinanciera,
  TipoFlujoRecurrencia
} from '../../types';

export interface ModalGestorRecurrenciasProps {
  isOpen: boolean;
  onClose: () => void;
  reglas: ReglaRecurrenciaFinancieraRecord[];
  cuentas: CuentaFinancieraRecord[];
  tipoCambioUsd: number;
  tipoCambioEur: number;
}

type FiltroRegla = 'TODOS' | 'GASTO' | 'INGRESO';

export const ModalGestorRecurrencias: React.FC<ModalGestorRecurrenciasProps> = ({
  isOpen,
  onClose,
  reglas,
  cuentas,
  tipoCambioUsd,
  tipoCambioEur
}) => {
  useBodyScrollLock(isOpen);

  const [filtro, setFiltro] = useState<FiltroRegla>('TODOS');
  const [formAbierto, setFormAbierto] = useState(false);
  const [editReglaId, setEditReglaId] = useState<string | null>(null);

  // Campos del formulario inline
  const [tipoFlujo, setTipoFlujo] = useState<TipoFlujoRecurrencia>('GASTO');
  const [descripcion, setDescripcion] = useState('');
  const [categoria, setCategoria] = useState('Ocio, Restaurantes & Suscripciones');
  const [moneda, setMoneda] = useState<'PEN' | 'USD' | 'EUR'>('PEN');
  const [montoStr, setMontoStr] = useState('');
  const [cuentaId, setCuentaId] = useState('');
  const [metodoPago, setMetodoPago] = useState('Tarjeta de Crédito');
  const [frecuencia, setFrecuencia] = useState<FrecuenciaRecurrenciaFinanciera>('MENSUAL');
  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaFin, setFechaFin] = useState('');
  const [propagarFuturos, setPropagarFuturos] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const deletingRef = useRef(false);

  // Confirmación de eliminación
  const [confirmandoEliminarId, setConfirmandoEliminarId] = useState<string | null>(null);
  const [borrarFuturosAlEliminar, setBorrarFuturosAlEliminar] = useState(true);

  const cuentasActivas = useMemo(() => cuentas.filter((c) => c.activa !== false), [cuentas]);

  useEffect(() => {
    if (!isOpen) return;
    setFormAbierto(false);
    setEditReglaId(null);
    setConfirmandoEliminarId(null);
  }, [isOpen]);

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

  const { gastosFijosMensualPen, ingresosFijosMensualPen } = useMemo(() => {
    let gastos = 0;
    let ingresos = 0;
    for (const r of reglas) {
      if (!r.activa) continue;
      const mensual = calcularEquivalenteMensualPen(r, tipoCambioUsd, tipoCambioEur);
      if (r.tipo_flujo === 'INGRESO') {
        ingresos += mensual;
      } else {
        gastos += mensual;
      }
    }
    return {
      gastosFijosMensualPen: Math.round(gastos * 100) / 100,
      ingresosFijosMensualPen: Math.round(ingresos * 100) / 100
    };
  }, [reglas, tipoCambioUsd, tipoCambioEur]);

  const reglasFiltradas = useMemo(() => {
    const base = filtro === 'TODOS' ? reglas : reglas.filter((r) => r.tipo_flujo === filtro);
    return [...base].sort((a, b) => {
      if (a.activa !== b.activa) return a.activa ? -1 : 1;
      return (a.proxima_fecha_generacion || '').localeCompare(b.proxima_fecha_generacion || '');
    });
  }, [reglas, filtro]);

  const abrirNuevo = () => {
    setEditReglaId(null);
    setTipoFlujo('GASTO');
    setDescripcion('');
    setCategoria('Ocio, Restaurantes & Suscripciones');
    setMoneda('PEN');
    setMontoStr('');
    setCuentaId('');
    setMetodoPago('Tarjeta de Crédito');
    setFrecuencia('MENSUAL');
    setFechaInicio(formatFechaIsoLocal(new Date()));
    setFechaFin('');
    setPropagarFuturos(true);
    setFormAbierto(true);
  };

  const abrirEdicion = (r: ReglaRecurrenciaFinancieraRecord) => {
    setEditReglaId(r.id);
    setTipoFlujo(r.tipo_flujo);
    setDescripcion(r.descripcion);
    setCategoria(r.categoria);
    setMoneda(r.moneda_original);
    setMontoStr(String(r.monto_original));
    setCuentaId(r.cuenta_id || '');
    setMetodoPago(r.metodo_pago || 'Transferencia Bancaria');
    setFrecuencia(r.frecuencia);
    setFechaInicio(r.fecha_inicio);
    setFechaFin(r.fecha_fin || '');
    setPropagarFuturos(true);
    setFormAbierto(true);
  };

  const handleGuardarForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || guardando) return;
    const montoNum = parseFloat(montoStr);
    if (!descripcion.trim() || !Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999_999.99) {
      mostrarToastCobalt('Ingresa una descripción y un monto válido mayor a cero.', 'warning');
      return;
    }

    const tcAplicado = moneda === 'USD' ? tipoCambioUsd : moneda === 'EUR' ? tipoCambioEur : 1;
    submittingRef.current = true;
    setGuardando(true);
    try {
      if (editReglaId) {
        await actualizarReglaRecurrencia(
          editReglaId,
          {
            descripcion: descripcion.trim(),
            categoria,
            moneda_original: moneda,
            monto_original: montoNum,
            tipo_cambio: tcAplicado,
            cuenta_id: cuentaId || null,
            metodo_pago: metodoPago,
            frecuencia,
            fecha_fin: fechaFin.trim() || null
          },
          propagarFuturos ? 'REGLA_Y_FUTURAS_PROGRAMADAS' : 'SOLO_REGLA'
        );
        mostrarToastCobalt('Regla recurrente actualizada.', 'success');
      } else {
        await crearReglaRecurrencia({
          tipo_flujo: tipoFlujo,
          descripcion: descripcion.trim(),
          categoria,
          moneda_original: moneda,
          monto_original: montoNum,
          tipo_cambio: tcAplicado,
          cuenta_id: cuentaId || null,
          metodo_pago: metodoPago,
          frecuencia,
          fecha_inicio: fechaInicio || formatFechaIsoLocal(new Date()),
          fecha_fin: fechaFin.trim() || null,
          proxima_fecha_generacion: fechaInicio || formatFechaIsoLocal(new Date()),
          activa: true
        });
        mostrarToastCobalt('Pago / ingreso fijo creado y proyectado.', 'success');
      }
      setFormAbierto(false);
      setEditReglaId(null);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalGestorRecurrencias] Error guardando regla:', err);
      mostrarToastCobalt('No se pudo guardar la regla recurrente.', 'error');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  const handleConfirmarEliminar = async (id: string) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    try {
      await eliminarReglaRecurrencia(id, borrarFuturosAlEliminar);
      setConfirmandoEliminarId(null);
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalGestorRecurrencias] Error eliminando regla:', err);
      mostrarToastCobalt('No se pudo eliminar la regla recurrente.', 'error');
    } finally {
      deletingRef.current = false;
    }
    mostrarToastCobalt(
      borrarFuturosAlEliminar
        ? 'Regla y movimientos futuros programados eliminados.'
        : 'Regla recurrente eliminada (movimientos preservados).',
      'info'
    );
  };

  const categoriasDisponibles =
    tipoFlujo === 'INGRESO' ? OPCIONES_CATEGORIA_INGRESO_COBALT : OPCIONES_CATEGORIA_GASTO_COBALT;

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-gestor-recurrencias-backdrop"
      cardId="modal-gestor-recurrencias-card"
      ariaLabel="Gestor de pagos fijos y suscripciones"
      backdropClassName="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-2xl h-[92dvh] sm:h-auto sm:max-h-[88dvh] flex flex-col bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 overflow-hidden text-slate-100"
    >
        {/* Cabecera */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-300 flex items-center justify-center shrink-0">
              <Repeat className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-100 truncate">Pagos Fijos y Suscripciones</h3>
              <p className="text-[11px] text-slate-400 truncate">
                Materialización automática e idempotente de compromisos recurrentes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar gestor de recurrencias"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Contenido */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar text-xs">
          {/* Resumen Compromiso Fijo Mensual */}
          <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
            <div className="p-3 rounded-xl bg-[#040711]/80 border border-slate-800/80">
              <div className="flex items-center gap-1.5 font-sans text-[10px] uppercase tracking-wider font-bold text-slate-400">
                <ArrowDownRight className="w-3.5 h-3.5 text-rose-400" strokeWidth={1.75} aria-hidden="true" />
                <span>Gastos Fijos / Mes</span>
              </div>
              <div className="text-lg font-black text-rose-400 mt-1">
                S/ {gastosFijosMensualPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#040711]/80 border border-slate-800/80">
              <div className="flex items-center gap-1.5 font-sans text-[10px] uppercase tracking-wider font-bold text-slate-400">
                <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                <span>Ingresos Fijos / Mes</span>
              </div>
              <div className="text-lg font-black text-emerald-400 mt-1">
                S/ {ingresosFijosMensualPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          {/* Barra Filtro + Nuevo */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-[#040711] border border-slate-800/80 gap-0.5">
              {(
                [
                  { id: 'TODOS', label: 'Todos' },
                  { id: 'GASTO', label: 'Gastos Fijos' },
                  { id: 'INGRESO', label: 'Ingresos Fijos' }
                ] as Array<{ id: FiltroRegla; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFiltro(tab.id)}
                  className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                    filtro === tab.id
                      ? 'bg-sky-500/15 text-sky-200 border border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              id="btn-nueva-regla-recurrencia"
              onClick={abrirNuevo}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-500/40 font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Nuevo Pago / Ingreso Fijo</span>
            </button>
          </div>

          {/* Formulario Crear / Editar Inline */}
          {formAbierto && (
            <form
              onSubmit={handleGuardarForm}
              className="p-3.5 rounded-2xl bg-[#040711]/90 border border-violet-500/35 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-slate-800/70 pb-2">
                <span className="font-bold text-violet-200">
                  {editReglaId ? 'Editar Regla Recurrente' : 'Nuevo Pago o Ingreso Fijo'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFormAbierto(false);
                    setEditReglaId(null);
                  }}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>

              {!editReglaId && (
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0D1526] border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setTipoFlujo('GASTO');
                      setCategoria('Ocio, Restaurantes & Suscripciones');
                    }}
                    className={`min-h-[38px] rounded-lg font-semibold cursor-pointer ${
                      tipoFlujo === 'GASTO'
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                        : 'text-slate-400 border border-transparent'
                    }`}
                  >
                    Gasto Fijo / Suscripción
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTipoFlujo('INGRESO');
                      setCategoria('Sueldo_Nomina');
                    }}
                    className={`min-h-[38px] rounded-lg font-semibold cursor-pointer ${
                      tipoFlujo === 'INGRESO'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                        : 'text-slate-400 border border-transparent'
                    }`}
                  >
                    Ingreso Fijo
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Ej. Alquiler, Netflix, Internet, Sueldo..."
                  className="min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/60"
                />
                <div className="flex items-center gap-1.5">
                  <select
                    value={moneda}
                    onChange={(e) => setMoneda(e.target.value as 'PEN' | 'USD' | 'EUR')}
                    className="min-h-[42px] px-2 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono outline-none"
                  >
                    <option value="PEN">PEN</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    inputMode="decimal"
                    required
                    value={montoStr}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => setMontoStr(e.target.value)}
                    placeholder="Monto"
                    className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 font-mono tabular-nums font-bold outline-none focus:border-sky-500/60"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select
                  value={categoria}
                  onChange={(e) => setCategoria(e.target.value)}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-200 outline-none"
                >
                  {categoriasDisponibles.map((op) => (
                    <option key={op.valor} value={op.valor} className="bg-[#0D1526]">
                      {op.etiqueta}
                    </option>
                  ))}
                </select>
                <select
                  value={frecuencia}
                  onChange={(e) => setFrecuencia(e.target.value as FrecuenciaRecurrenciaFinanciera)}
                  className="min-h-[42px] px-2.5 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-200 outline-none"
                >
                  <option value="SEMANAL">Semanal</option>
                  <option value="QUINCENAL">Quincenal</option>
                  <option value="MENSUAL">Mensual</option>
                  <option value="BIMESTRAL">Bimestral</option>
                  <option value="ANUAL">Anual</option>
                </select>
                {cuentasActivas.length > 0 ? (
                  <select
                    value={cuentaId}
                    onChange={(e) => setCuentaId(e.target.value)}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-200 outline-none"
                  >
                    <option value="">Sin cuenta vinculada</option>
                    {cuentasActivas.map((c) => (
                      <option key={c.id} value={c.id} className="bg-[#0D1526]">
                        {c.nombre} ({c.moneda})
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value)}
                    className="min-h-[42px] px-2.5 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-200 outline-none"
                  >
                    {OPCIONES_METODO_PAGO_COBALT.map((op) => (
                      <option key={op.valor} value={op.valor} className="bg-[#0D1526]">
                        {op.etiqueta}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {!editReglaId && (
                  <InputFechaCobalt
                    label="Fecha de Inicio"
                    value={fechaInicio}
                    onChange={setFechaInicio}
                    className="min-h-[42px] rounded-xl px-3 py-2"
                  />
                )}
                <InputFechaCobalt
                  label="Fecha Fin (Opcional)"
                  value={fechaFin}
                  onChange={setFechaFin}
                  className="min-h-[42px] rounded-xl px-3 py-2"
                />
              </div>

              {editReglaId && (
                <SwitchCobalt
                  id="switch-propagar-futuros-regla"
                  checked={propagarFuturos}
                  onChange={setPropagarFuturos}
                  label="Actualizar también movimientos futuros programados"
                  sublabel="Mantiene intacto el historial ya pagado o cobrado"
                  size="sm"
                />
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFormAbierto(false);
                    setEditReglaId(null);
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl border border-slate-800 text-slate-300 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardando}
                  className="min-h-[42px] px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-500/40 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  <span>{guardando ? 'Guardando...' : editReglaId ? 'Guardar Cambios' : 'Crear Regla'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Lista de Reglas */}
          {reglasFiltradas.length === 0 ? (
            <div className="p-8 rounded-xl bg-[#040711]/60 border border-dashed border-slate-800/80 text-center text-slate-400">
              No hay reglas recurrentes registradas en este filtro.
            </div>
          ) : (
            <div className="space-y-2.5">
              {reglasFiltradas.map((r) => {
                const esIngreso = r.tipo_flujo === 'INGRESO';
                const simbolo = r.moneda_original === 'USD' ? '$' : r.moneda_original === 'EUR' ? '€' : 'S/';
                const confirmando = confirmandoEliminarId === r.id;

                return (
                  <div
                    key={r.id}
                    className={`p-3 rounded-xl bg-[#040711]/80 border transition ${
                      r.activa ? 'border-slate-800/80' : 'border-slate-800/40 opacity-65'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border ${
                              esIngreso
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {esIngreso ? 'INGRESO FIJO' : 'GASTO FIJO'}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums px-2 py-0.5 rounded bg-violet-500/10 text-violet-300 border border-violet-500/25">
                            {ETIQUETAS_FRECUENCIA_FINANCIERA[r.frecuencia]}
                          </span>
                          {!r.activa && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30">
                              Pausada
                            </span>
                          )}
                        </div>
                        <div className="text-sm font-bold text-slate-100 truncate">{r.descripcion}</div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-2 flex-wrap font-mono tabular-nums">
                          <span className="font-sans">{r.categoria}</span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                            <span>Próx: {formatearFechaDdMmYyyy(r.proxima_fecha_generacion)}</span>
                          </span>
                        </div>
                      </div>

                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className={`text-sm font-black ${esIngreso ? 'text-emerald-400' : 'text-rose-400'}`}>
                          {esIngreso ? '+' : '-'}{simbolo} {Number(r.monto_original || 0).toFixed(2)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2.5 mt-2.5 border-t border-slate-800/70 flex-wrap">
                      <SwitchCobalt
                        id={`switch-regla-activa-${r.id}`}
                        checked={r.activa}
                        onChange={(checked) => {
                          void alternarEstadoReglaRecurrencia(r.id, checked);
                        }}
                        label={r.activa ? 'Activa' : 'Pausada'}
                        size="sm"
                      />

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => abrirEdicion(r)}
                          aria-label={`Editar regla ${r.descripcion}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-[#0D1526] hover:bg-slate-800 text-slate-300 hover:text-sky-300 border border-slate-800 flex items-center justify-center cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBorrarFuturosAlEliminar(true);
                            setConfirmandoEliminarId(confirmando ? null : r.id);
                          }}
                          aria-label={`Eliminar regla ${r.descripcion}`}
                          className="min-w-[40px] min-h-[40px] rounded-lg bg-[#0D1526] hover:bg-rose-500/15 text-slate-300 hover:text-rose-300 border border-slate-800 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {confirmando && (
                      <div className="mt-2.5 p-2.5 rounded-xl bg-rose-950/30 border border-rose-500/35 space-y-2">
                        <label className="flex items-center gap-2 text-xs text-rose-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={borrarFuturosAlEliminar}
                            onChange={(e) => setBorrarFuturosAlEliminar(e.target.checked)}
                            className="rounded border-rose-500/50"
                          />
                          <span>Eliminar también movimientos futuros programados (no conciliados)</span>
                        </label>
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmandoEliminarId(null)}
                            className="min-h-[36px] px-3 rounded-lg border border-slate-800 text-slate-300 cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmarEliminar(r.id)}
                            className="min-h-[36px] px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                          >
                            Confirmar Eliminación
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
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
    </ModalMotionShell>
  );
};
