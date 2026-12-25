/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/ModalGestionPlantillas.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-02 (Fase 2 — Gestión de Plantillas Rápidas de Gasto)
 * DESCRIPCIÓN: Bottom Sheet / Modal Cobalt Aerodynamic para crear, editar y
 *              eliminar plantillas de captura rápida en 1 toque.
 * ============================================================================
 */

import React, { useState, useEffect, useRef } from 'react';
import { X, Plus, Trash2, Pencil, Save, RotateCcw, Zap } from 'lucide-react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  DEFAULT_PLANTILLAS_GASTO,
  type PlantillaGastoRapido,
  type MonedaPlantilla
} from '../../utils/plantillasGastoHelpers';
import {
  OPCIONES_CATEGORIA_GASTO_COBALT,
  OPCIONES_METODO_PAGO_COBALT
} from '../../constants/uiMappers';
import { mostrarToastCobalt } from '../../utils/toastCobalt';

export interface ModalGestionPlantillasProps {
  isOpen: boolean;
  plantillas: PlantillaGastoRapido[];
  onClose: () => void;
  onGuardarPlantillas: (nuevas: PlantillaGastoRapido[]) => Promise<void>;
}

const ICONOS_DISPONIBLES: Array<{ clave: string; etiqueta: string }> = [
  { clave: 'Utensils', etiqueta: 'Comida' },
  { clave: 'Car', etiqueta: 'Transporte' },
  { clave: 'Coffee', etiqueta: 'Café' },
  { clave: 'Zap', etiqueta: 'Rápido' },
  { clave: 'ShoppingBag', etiqueta: 'Compras' },
  { clave: 'CreditCard', etiqueta: 'Tarjeta' },
  { clave: 'HeartPulse', etiqueta: 'Salud' },
  { clave: 'Receipt', etiqueta: 'Servicios' }
];

export const ModalGestionPlantillas: React.FC<ModalGestionPlantillasProps> = ({
  isOpen,
  plantillas,
  onClose,
  onGuardarPlantillas
}) => {
  useBodyScrollLock(isOpen);

  const [lista, setLista] = useState<PlantillaGastoRapido[]>([]);
  const [editId, setEditId] = useState<string | null>(null);
  const [nombre, setNombre] = useState('');
  const [categoria, setCategoria] = useState('Alimentación & Supermercado');
  const [metodo, setMetodo] = useState('Yape / Plin');
  const [moneda, setMoneda] = useState<MonedaPlantilla>('PEN');
  const [montoStr, setMontoStr] = useState('');
  const [icono, setIcono] = useState('Zap');
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const [confirmEliminarId, setConfirmEliminarId] = useState<string | null>(null);
  const [confirmRestablecer, setConfirmRestablecer] = useState(false);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const programarResetConfirm = () => {
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
    }
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmEliminarId(null);
      setConfirmRestablecer(false);
      confirmTimerRef.current = null;
    }, 4000);
  };

  useEffect(() => {
    if (!isOpen) return;
    setLista(plantillas.map((p) => ({ ...p })));
    setEditId(null);
    setNombre('');
    setCategoria('Alimentación & Supermercado');
    setMetodo('Yape / Plin');
    setMoneda('PEN');
    setMontoStr('');
    setIcono('Zap');
    setGuardando(false);
    setConfirmEliminarId(null);
    setConfirmRestablecer(false);
  }, [isOpen, plantillas]);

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

  const limpiarForm = () => {
    setEditId(null);
    setNombre('');
    setCategoria('Alimentación & Supermercado');
    setMetodo('Yape / Plin');
    setMoneda('PEN');
    setMontoStr('');
    setIcono('Zap');
  };

  const handleEditarItem = (item: PlantillaGastoRapido) => {
    setEditId(item.id);
    setNombre(item.nombre);
    setCategoria(item.categoria_gasto);
    setMetodo(item.metodo_pago);
    setMoneda(item.moneda_original);
    setMontoStr(item.monto_sugerido ? String(item.monto_sugerido) : '');
    setIcono(item.icono || 'Zap');
  };

  const handleEliminarItem = (id: string) => {
    setLista((prev) => prev.filter((p) => p.id !== id).map((p, idx) => ({ ...p, orden: idx + 1 })));
    if (editId === id) limpiarForm();
    setConfirmEliminarId(null);
  };

  const handleAgregarOActualizar = () => {
    const nombreLimpio = nombre.trim();
    if (!nombreLimpio) {
      mostrarToastCobalt('Ingresa un nombre para la plantilla.', 'warning');
      return;
    }
    const montoNum = montoStr.trim() ? parseFloat(montoStr) : null;
    const montoValido = montoNum !== null && Number.isFinite(montoNum) && montoNum > 0 ? montoNum : null;

    if (editId) {
      setLista((prev) =>
        prev.map((p) =>
          p.id === editId
            ? {
                ...p,
                nombre: nombreLimpio,
                categoria_gasto: categoria,
                metodo_pago: metodo,
                moneda_original: moneda,
                monto_sugerido: montoValido,
                icono
              }
            : p
        )
      );
    } else {
      const nueva: PlantillaGastoRapido = {
        id: generateSafeUUID(),
        nombre: nombreLimpio,
        categoria_gasto: categoria,
        metodo_pago: metodo,
        moneda_original: moneda,
        monto_sugerido: montoValido,
        icono,
        orden: lista.length + 1
      };
      setLista((prev) => [...prev, nueva]);
    }
    limpiarForm();
  };

  const handlePersistir = async () => {
    if (submittingRef.current || guardando) return;
    submittingRef.current = true;
    setGuardando(true);
    try {
      const finalLista = lista.length > 0 ? lista : DEFAULT_PLANTILLAS_GASTO.map((p) => ({ ...p }));
      await onGuardarPlantillas(finalLista);
      mostrarToastCobalt('Plantillas rápidas guardadas y sincronizadas.', 'success');
      onClose();
    } catch {
      mostrarToastCobalt('Error al guardar plantillas rápidas.', 'error');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-gestion-plantillas-backdrop"
      cardId="modal-gestion-plantillas-card"
      ariaLabel="Gestionar plantillas rápidas de gasto"
      backdropClassName="fixed inset-0 z-[10002] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-lg max-h-[90dvh] flex flex-col bg-[#0D1526] border border-slate-800/80 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 overflow-hidden text-slate-100"
    >
        {/* Cabecera */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 flex items-center justify-center">
              <Zap className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-bold text-slate-100">Plantillas Rápidas de Gasto</h3>
              <p className="text-[11px] text-slate-400">Personaliza tus accesos de registro en 1 toque</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar gestión de plantillas"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
          >
            <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Cuerpo */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar text-xs">
          {/* Lista actual */}
          <div className="space-y-2">
            {lista.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#040711]/70 border border-slate-800/80"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-slate-100 truncate">{p.nombre}</div>
                  <div className="text-[10.5px] text-slate-400 truncate font-mono tabular-nums">
                    {p.categoria_gasto} · {p.metodo_pago}
                    {p.monto_sugerido ? ` · ${p.moneda_original} ${p.monto_sugerido.toFixed(2)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditarItem(p)}
                    aria-label={`Editar plantilla ${p.nombre}`}
                    className="min-w-[40px] min-h-[40px] rounded-lg text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 flex items-center justify-center transition cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                  {confirmEliminarId === p.id ? (
                    <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-rose-950/60 border border-rose-500/40">
                      <span className="text-[10px] font-semibold text-rose-200 px-1">¿Quitar?</span>
                      <button
                        type="button"
                        onClick={() => handleEliminarItem(p.id)}
                        className="min-h-[32px] px-2 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Sí
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmEliminarId(null)}
                        className="min-h-[32px] px-2 rounded-md text-slate-300 hover:bg-slate-800 text-[10px] font-semibold cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmRestablecer(false);
                        setConfirmEliminarId(p.id);
                        programarResetConfirm();
                      }}
                      aria-label={`Eliminar plantilla ${p.nombre}`}
                      className="min-w-[40px] min-h-[40px] rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Formulario Crear / Editar */}
          <div className="p-3 rounded-xl bg-slate-900/50 border border-dashed border-slate-800 space-y-2.5">
            <div className="text-[11px] font-bold text-slate-300">
              {editId ? 'Editar plantilla seleccionada' : 'Agregar nueva plantilla'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre (ej. Almuerzo, Cochera)"
                className="min-h-[40px] px-3 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500/60"
              />
              <div className="flex items-center gap-1.5">
                <select
                  value={moneda}
                  onChange={(e) => setMoneda(e.target.value as MonedaPlantilla)}
                  className="min-h-[40px] px-2 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-200 font-mono outline-none"
                >
                  <option value="PEN">PEN</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  inputMode="decimal"
                  value={montoStr}
                  onKeyDown={(e) => {
                    if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder="Monto opcional"
                  className="flex-1 min-h-[40px] px-2.5 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-100 placeholder-slate-500 font-mono tabular-nums outline-none focus:border-sky-500/60"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="min-h-[40px] px-2.5 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-200 outline-none"
              >
                {OPCIONES_CATEGORIA_GASTO_COBALT.map((op) => (
                  <option key={op.valor} value={op.valor} className="bg-[#0D1526]">
                    {op.etiqueta}
                  </option>
                ))}
              </select>
              <select
                value={metodo}
                onChange={(e) => setMetodo(e.target.value)}
                className="min-h-[40px] px-2.5 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-200 outline-none"
              >
                {OPCIONES_METODO_PAGO_COBALT.map((op) => (
                  <option key={op.valor} value={op.valor} className="bg-[#0D1526]">
                    {op.etiqueta}
                  </option>
                ))}
              </select>
              <select
                value={icono}
                onChange={(e) => setIcono(e.target.value)}
                className="min-h-[40px] px-2.5 rounded-lg bg-[#040711] border border-slate-800 text-base sm:text-xs text-slate-200 outline-none"
              >
                {ICONOS_DISPONIBLES.map((ic) => (
                  <option key={ic.clave} value={ic.clave} className="bg-[#0D1526]">
                    Icono: {ic.etiqueta}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2">
              {editId && (
                <button
                  type="button"
                  onClick={limpiarForm}
                  className="min-h-[40px] px-3 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
              <button
                type="button"
                onClick={handleAgregarOActualizar}
                className="min-h-[40px] px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>{editId ? 'Actualizar' : 'Añadir Plantilla'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-800/60 bg-[#090D1A]">
          {confirmRestablecer ? (
            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-amber-950/60 border border-amber-500/40">
              <span className="text-[11px] font-semibold text-amber-200">¿Restablecer?</span>
              <button
                type="button"
                onClick={() => {
                  setLista(DEFAULT_PLANTILLAS_GASTO.map((p) => ({ ...p })));
                  setConfirmRestablecer(false);
                }}
                className="min-h-[36px] px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestablecer(false)}
                className="min-h-[36px] px-2.5 rounded-lg text-slate-300 hover:bg-slate-800 text-xs font-semibold cursor-pointer"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setConfirmEliminarId(null);
                setConfirmRestablecer(true);
                programarResetConfirm();
              }}
              className="min-h-[44px] px-3 rounded-xl text-xs text-slate-400 hover:text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Restablecer</span>
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3.5 rounded-xl border border-slate-800 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition cursor-pointer"
            >
              Cerrar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={handlePersistir}
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>{guardando ? 'Guardando...' : 'Guardar Cambios'}</span>
            </button>
          </div>
        </div>
    </ModalMotionShell>
  );
};
