import React, { useEffect, useRef, useState } from 'react';
import { DollarSign, ArrowUpRight, X, CreditCard } from 'lucide-react';

export interface OpcionesPlanCuotasWishlist {
  totalCuotas: number;
  entidadFinanciera: string;
}

interface ModalConvertirWishlistGastoProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmar: () => void;
  onConfirmarCuotas?: (opciones: OpcionesPlanCuotasWishlist) => void;
  notaTitulo: string;
  moneda: string;
  costoEstimado: number;
}

export const ModalConvertirWishlistGasto: React.FC<ModalConvertirWishlistGastoProps> = ({
  isOpen,
  onClose,
  onConfirmar,
  onConfirmarCuotas,
  notaTitulo,
  moneda,
  costoEstimado
}) => {
  const [modo, setModo] = useState<'GASTO' | 'CUOTAS'>('GASTO');
  const [totalCuotas, setTotalCuotas] = useState<number>(3);
  const [entidadFinanciera, setEntidadFinanciera] = useState<string>('Tarjeta / Cuotas');
  const submittingRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      submittingRef.current = false;
      setModo('GASTO');
      setTotalCuotas(3);
      setEntidadFinanciera('Tarjeta / Cuotas');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter' && modo === 'GASTO') {
        if (submittingRef.current) return;
        submittingRef.current = true;
        onConfirmar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onConfirmar, modo]);

  if (!isOpen) return null;

  const costoSeguro = Number.isFinite(costoEstimado) && costoEstimado >= 0 ? costoEstimado : 0;
  const cuotasSeguras = Number.isFinite(totalCuotas)
    ? Math.min(36, Math.max(2, Math.trunc(totalCuotas)))
    : 2;
  const montoPorCuota = cuotasSeguras > 0 ? costoSeguro / cuotasSeguras : costoSeguro;

  const handleAccionPrincipal = () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    if (modo === 'CUOTAS' && onConfirmarCuotas) {
      onConfirmarCuotas({
        totalCuotas: cuotasSeguras,
        entidadFinanciera: entidadFinanciera.trim() || 'Tarjeta / Cuotas'
      });
      return;
    }
    onConfirmar();
  };

  return (
    <div
      id="modal-convertir-wishlist-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 transition-opacity duration-200"
    >
      <div
        id="modal-convertir-wishlist-card"
        className="w-full max-w-md bg-[#0D1526] border border-emerald-500/40 rounded-t-3xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-5 shadow-[0_10px_35px_-5px_rgba(2,6,23,0.9),0_0_20px_rgba(16,185,129,0.15)] transform-gpu transition-[transform,opacity] duration-200 ease-out space-y-4 text-slate-100 select-none relative"
      >
        <div className="w-12 h-1.5 bg-slate-700 rounded-full mx-auto -mt-1 mb-2 block sm:hidden shrink-0" />
        {/* Cabecera con Ícono */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0 shadow-sm">
              {modo === 'CUOTAS' ? (
                <CreditCard className="w-5 h-5" strokeWidth={1.75} />
              ) : (
                <DollarSign className="w-5 h-5" strokeWidth={1.75} />
              )}
            </span>
            <div>
              <h3 className="font-bold text-sm text-white">
                {modo === 'CUOTAS' ? 'Crear Plan de Cuotas' : 'Convertir Deseo en Gasto'}
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-emerald-400 font-semibold">
                Wishlist • Registro Financiero
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de conversión Wishlist"
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 sm:p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-colors cursor-pointer"
            title="Cerrar (Esc)"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Selector de Destino: Gasto Directo vs Plan de Cuotas */}
        {onConfirmarCuotas && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#040711] border border-slate-800/70">
            <button
              type="button"
              onClick={() => setModo('GASTO')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                modo === 'GASTO'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <DollarSign className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Gasto Único</span>
            </button>
            <button
              type="button"
              onClick={() => setModo('CUOTAS')}
              className={`min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                modo === 'CUOTAS'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Plan de Cuotas</span>
            </button>
          </div>
        )}

        {/* Mensaje de Confirmación Contextual */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-3 space-y-2.5 text-xs text-slate-300">
          <p className="font-semibold text-slate-200 line-clamp-2">{notaTitulo}</p>

          {modo === 'GASTO' ? (
            <p className="text-slate-400 text-xs leading-relaxed">
              Se registrará un gasto real vinculado a esta nota en Finanzas por:{' '}
              <b className="text-emerald-400 font-mono tabular-nums text-sm">
                {moneda} {costoSeguro.toFixed(2)}
              </b>
              . La Wishlist se marcará como conseguida.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">N.° de Cuotas</span>
                  <input
                    type="number"
                    min={2}
                    max={36}
                    value={totalCuotas}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => {
                      const n = Number(e.target.value);
                      setTotalCuotas(Number.isFinite(n) ? Math.min(36, Math.max(2, Math.trunc(n))) : 2);
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#040711] border border-slate-700/70 focus:border-sky-500/60 font-mono tabular-nums text-base sm:text-xs text-slate-100 outline-none"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400 block">Entidad / Tarjeta</span>
                  <input
                    type="text"
                    value={entidadFinanciera}
                    onChange={(e) => setEntidadFinanciera(e.target.value)}
                    placeholder="Ej. BCP Visa"
                    className="w-full h-9 px-2.5 rounded-lg bg-[#040711] border border-slate-700/70 focus:border-sky-500/60 text-base sm:text-xs text-slate-100 outline-none"
                  />
                </label>
              </div>
              <p className="text-slate-400 text-xs leading-relaxed">
                Se crearán{' '}
                <b className="text-sky-300 font-mono tabular-nums">{cuotasSeguras} cuotas</b> de{' '}
                <b className="text-sky-300 font-mono tabular-nums">
                  {moneda} {montoPorCuota.toFixed(2)}
                </b>{' '}
                cada una (total{' '}
                <span className="font-mono tabular-nums">
                  {moneda} {costoSeguro.toFixed(2)}
                </span>
                ).
              </p>
            </div>
          )}
        </div>

        {/* Botonera de Acción */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-700/80 bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition active:scale-95 cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleAccionPrincipal}
            className={`min-h-[40px] px-4 rounded-xl text-slate-950 font-bold text-xs transition-[transform,box-shadow] duration-150 active:scale-95 flex items-center gap-1.5 cursor-pointer ${
              modo === 'CUOTAS'
                ? 'bg-sky-400 hover:bg-sky-300 shadow-[0_0_12px_rgba(56,189,248,0.3)]'
                : 'bg-emerald-500 hover:bg-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
            }`}
          >
            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2.25} />
            <span>{modo === 'CUOTAS' ? 'Crear Plan de Cuotas' : 'Registrar Gasto'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
