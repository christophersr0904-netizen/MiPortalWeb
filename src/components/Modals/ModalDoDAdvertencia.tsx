import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { ModalMotionShell } from '../UI/ModalMotionShell';

interface ModalDoDAdvertenciaProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmar: () => void;
  onAbrirTarea?: () => void;
  tareaCodigo: string;
  tareaNombre: string;
  pendientes: number;
  total: number;
}

export const ModalDoDAdvertencia: React.FC<ModalDoDAdvertenciaProps> = ({
  isOpen,
  onClose,
  onConfirmar,
  onAbrirTarea,
  tareaCodigo,
  tareaNombre,
  pendientes,
  total
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'Enter') {
        const activo = document.activeElement as HTMLElement | null;
        if (activo && activo.tagName === 'BUTTON' && activo.dataset.dodConfirm !== 'true') {
          return;
        }
        e.preventDefault();
        onConfirmar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onConfirmar]);

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-dod-advertencia-backdrop"
      cardId="modal-dod-advertencia-card"
      ariaLabel="Definition of Done"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-md bg-[#0D1526] border border-amber-500/40 rounded-t-3xl sm:rounded-2xl p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:pb-5 shadow-[0_10px_35px_-5px_rgba(2,6,23,0.9),0_0_20px_rgba(245,158,11,0.15)] space-y-4 text-slate-100 relative select-none"
    >
        {/* Cabecera con Ícono Semántico */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 shrink-0 shadow-sm">
              <AlertTriangle className="w-5 h-5" strokeWidth={1.75} />
            </span>
            <div>
              <h3 className="font-bold text-sm text-white">Definition of Done (DoD)</h3>
              <span className="text-[11px] font-mono tabular-nums text-amber-300 font-semibold">
                {tareaCodigo}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar advertencia de Definition of Done"
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 sm:p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
            title="Cerrar (Esc)"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Mensaje Contextual */}
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-3 space-y-1.5 text-xs text-slate-300">
          <p className="font-medium text-slate-200 line-clamp-2">
            {tareaNombre}
          </p>
          <p className="text-slate-400">
            Esta tarea tiene <b className="text-amber-400 font-mono tabular-nums">{pendientes}</b> de{' '}
            <b className="text-white font-mono tabular-nums">{total}</b> subtareas pendientes de ejecución.
          </p>
        </div>

        <p className="text-xs text-slate-400">
          ¿Deseas marcarla como <b>Completada</b> omitiendo las subtareas restantes?
        </p>

        {/* Botonera de Acción */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 sm:py-1.5 rounded-xl border border-slate-700/80 bg-slate-900/80 hover:bg-slate-800 text-slate-300 hover:text-white text-xs font-semibold transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
          >
            Cancelar
          </button>
          {onAbrirTarea && (
            <button
              type="button"
              onClick={onAbrirTarea}
              className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 sm:py-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 hover:text-sky-200 text-xs font-semibold transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/60"
            >
              Abrir tarea
            </button>
          )}
          <button
            type="button"
            data-dod-confirm="true"
            onClick={onConfirmar}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 sm:py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-[transform,box-shadow] duration-150 shadow-[0_0_12px_rgba(245,158,11,0.3)] active:scale-95 flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
          >
            <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Completar de todos modos</span>
          </button>
        </div>
    </ModalMotionShell>
  );
};

