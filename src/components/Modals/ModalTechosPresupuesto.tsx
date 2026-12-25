/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalTechosPresupuesto.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F8 (Motor Real de Techos Presupuestales)
 * DISEÑO: Cobalt Aerodynamic Bento (#0D1526, border-slate-800/80, font-mono tabular-nums)
 * ============================================================================
 */

import React, { useState, useEffect, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { Target, X, Plus, Trash2, RotateCcw, Save } from 'lucide-react';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { obtenerConfiguracion, guardarConfiguracion } from '../../db/db';

export interface TechoPresupuestoItem {
  categoria: string;
  asignado: number;
}

export const STORAGE_KEY_TECHOS = 'pmo_techos_presupuesto';
export const EVENT_TECHOS_UPDATED = 'pmo:techos-updated';

export const DEFAULT_TECHOS_PRESUPUESTO: TechoPresupuestoItem[] = [
  { categoria: 'Vivienda & Servicios', asignado: 850 },
  { categoria: 'Alimentación & Supermercado', asignado: 700 },
  { categoria: 'Educación, Certificaciones & Libros', asignado: 600 },
  { categoria: 'Transporte & Movilidad', asignado: 250 },
  { categoria: 'Salud, Gimnasio & Cuidado Personal', asignado: 350 },
  { categoria: 'Ocio, Restaurantes & Suscripciones', asignado: 300 },
  { categoria: 'Materiales & Equipos', asignado: 500 },
  { categoria: 'Licencias / Software', asignado: 200 }
];

let techosEnMemoria: TechoPresupuestoItem[] | null = null;

// Cargar en segundo plano desde Dexie (con fallback a DEFAULT)
obtenerConfiguracion<TechoPresupuestoItem[]>(STORAGE_KEY_TECHOS, DEFAULT_TECHOS_PRESUPUESTO)
  .then((val) => {
    if (Array.isArray(val) && val.length > 0) {
      techosEnMemoria = val;
    }
  })
  .catch(() => {});

export function obtenerTechosConfigurados(): TechoPresupuestoItem[] {
  if (techosEnMemoria && techosEnMemoria.length > 0) {
    return techosEnMemoria;
  }
  return DEFAULT_TECHOS_PRESUPUESTO;
}

export async function obtenerTechosConfiguradosAsync(): Promise<TechoPresupuestoItem[]> {
  const val = await obtenerConfiguracion<TechoPresupuestoItem[]>(STORAGE_KEY_TECHOS, DEFAULT_TECHOS_PRESUPUESTO);
  if (Array.isArray(val) && val.length > 0) {
    techosEnMemoria = val;
    return val;
  }
  return DEFAULT_TECHOS_PRESUPUESTO;
}

interface ModalTechosPresupuestoProps {
  isOpen: boolean;
  onClose: () => void;
  onGuardado?: () => void;
}

export const ModalTechosPresupuesto: React.FC<ModalTechosPresupuestoProps> = ({
  isOpen,
  onClose,
  onGuardado
}) => {
  useBodyScrollLock(isOpen);

  const [techos, setTechos] = useState<TechoPresupuestoItem[]>([]);
  const [nuevaCategoria, setNuevaCategoria] = useState('');
  const [nuevoMonto, setNuevoMonto] = useState<string>('');
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const [confirmRestablecer, setConfirmRestablecer] = useState(false);
  const confirmTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    obtenerTechosConfiguradosAsync()
      .then((c) => {
        if (!cancelled) setTechos(c);
      })
      .catch(() => {});
    setNuevaCategoria('');
    setNuevoMonto('');
    setConfirmRestablecer(false);
    return () => {
      cancelled = true;
    };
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
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handleModificarMonto = (index: number, valorStr: string) => {
    const parsed = parseFloat(valorStr);
    const num = Number.isFinite(parsed) && parsed >= 0 ? Math.min(999_999_999_999.99, parsed) : 0;
    setTechos((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, asignado: num } : item))
    );
  };

  const handleEliminarItem = (index: number) => {
    setTechos((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAgregarCategoria = () => {
    const nombre = nuevaCategoria.trim();
    if (!nombre) {
      mostrarToastCobalt('Ingresa un nombre para la categoría', 'warning');
      return;
    }
    if (techos.some((t) => t.categoria.toLowerCase() === nombre.toLowerCase())) {
      mostrarToastCobalt('Esa categoría ya existe en la lista', 'warning');
      return;
    }
    const parsed = parseFloat(nuevoMonto);
    const monto = Number.isFinite(parsed) && parsed >= 0 ? Math.min(999_999_999_999.99, parsed) : 100;
    setTechos((prev) => [...prev, { categoria: nombre, asignado: monto }]);
    setNuevaCategoria('');
    setNuevoMonto('');
  };

  const handleRestablecerDefault = () => {
    setTechos(DEFAULT_TECHOS_PRESUPUESTO);
    setConfirmRestablecer(false);
    mostrarToastCobalt('Techos restablecidos a valores por defecto', 'info');
  };

  const handleGuardar = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setGuardando(true);
    try {
      techosEnMemoria = techos;
      await guardarConfiguracion(STORAGE_KEY_TECHOS, techos);
      window.dispatchEvent(new CustomEvent(EVENT_TECHOS_UPDATED));
      mostrarToastCobalt('Techos presupuestales guardados correctamente', 'success');
      if (onGuardado) onGuardado();
      onClose();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Error al guardar techos:', e);
      mostrarToastCobalt('Error al persistir la configuración de techos', 'error');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  const totalAsignado = techos.reduce((acc, t) => acc + (t.asignado || 0), 0);

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-techos-backdrop"
      cardId="modal-techos-container"
      ariaLabel="Techos de Presupuesto"
      backdropClassName="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-5 z-[10001]"
      cardClassName="w-full max-w-2xl bg-[#0D1526] border border-slate-800/80 rounded-t-2xl sm:rounded-2xl shadow-cobalt-3 flex flex-col max-h-[90dvh] overflow-hidden text-slate-100"
    >
        {/* HEADER BENTO */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/60 bg-[#090D1A]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <Target className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="font-bold text-sm sm:text-base text-slate-100 flex items-center gap-2">
                <span>Configuración de Techos Presupuestales</span>
              </h2>
              <p className="text-xs text-slate-400">
                Define el límite de gasto mensual permitido por categoría (Moneda Base: PEN)
              </p>
            </div>
          </div>
          <button
            type="button"
            id="btn-cerrar-modal-techos"
            onClick={onClose}
            aria-label="Cerrar configuración de techos presupuestales"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            title="Cerrar modal (Esc)"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* LISTADO DE CATEGORÍAS */}
        <div className="p-5 overflow-y-auto space-y-4 custom-scrollbar flex-1">
          {/* BARRA DE TOTALIZACIÓN */}
          <div className="p-3.5 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300">Presupuesto Mensual Total Tope:</span>
            <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
              S/ {totalAsignado.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          <div className="space-y-2">
            {techos.map((item, idx) => (
              <div
                key={`${item.categoria}-${idx}`}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/40 border border-slate-800/60 hover:border-slate-700/80 transition"
              >
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-medium text-slate-200 block truncate">
                    {item.categoria}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative flex items-center">
                    <span className="absolute left-2.5 text-xs text-slate-400 font-mono">S/</span>
                    <input
                      type="number"
                      step="10"
                      min="0"
                      value={item.asignado}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => handleModificarMonto(idx, e.target.value)}
                      className="w-24 sm:w-28 pl-7 pr-2.5 py-1.5 bg-[#090D1A] border border-slate-700/80 focus:border-emerald-500 rounded-lg text-base sm:text-xs font-mono tabular-nums text-slate-100 outline-none text-right"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEliminarItem(idx)}
                    aria-label={`Eliminar techo de ${item.categoria}`}
                    className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer flex items-center justify-center"
                    title="Eliminar categoría"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* AGREGAR NUEVA CATEGORÍA */}
          <div className="p-3.5 rounded-xl bg-slate-900/30 border border-dashed border-slate-800 flex flex-col sm:flex-row items-center gap-2.5">
            <input
              type="text"
              placeholder="Nueva categoría (ej. Mascotas, Seguros)..."
              value={nuevaCategoria}
              onChange={(e) => setNuevaCategoria(e.target.value)}
              className="flex-1 w-full px-3 py-1.5 bg-[#090D1A] border border-slate-700/80 focus:border-indigo-500 rounded-lg text-base sm:text-xs text-slate-100 outline-none placeholder:text-slate-500"
            />
            <div className="relative flex items-center w-full sm:w-auto">
              <span className="absolute left-2.5 text-xs text-slate-400 font-mono">S/</span>
              <input
                type="number"
                placeholder="0.00"
                step="10"
                min="0"
                value={nuevoMonto}
                onKeyDown={(e) => {
                  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                }}
                onChange={(e) => setNuevoMonto(e.target.value)}
                className="w-full sm:w-28 pl-7 pr-2.5 py-1.5 bg-[#090D1A] border border-slate-700/80 focus:border-indigo-500 rounded-lg text-base sm:text-xs font-mono tabular-nums text-slate-100 outline-none text-right"
              />
            </div>
            <button
              type="button"
              onClick={handleAgregarCategoria}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Añadir</span>
            </button>
          </div>
        </div>

        {/* FOOTER ACCIONES */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-800/60 bg-[#090D1A]">
          {confirmRestablecer ? (
            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-amber-950/60 border border-amber-500/40">
              <span className="text-[11px] font-semibold text-amber-200">¿Restablecer?</span>
              <button
                type="button"
                onClick={handleRestablecerDefault}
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
                setConfirmRestablecer(true);
                if (confirmTimerRef.current !== null) window.clearTimeout(confirmTimerRef.current);
                confirmTimerRef.current = window.setTimeout(() => {
                  setConfirmRestablecer(false);
                  confirmTimerRef.current = null;
                }, 4000);
              }}
              className="min-h-[44px] px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-slate-200 transition flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Restablecer</span>
            </button>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3.5 py-1.5 rounded-xl border border-slate-800 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              id="btn-guardar-techos-modal"
              disabled={guardando}
              onClick={handleGuardar}
              className="min-h-[44px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{guardando ? 'Guardando...' : 'Guardar Techos'}</span>
            </button>
          </div>
        </div>
    </ModalMotionShell>
  );
};

