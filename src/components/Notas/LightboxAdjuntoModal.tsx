/**
 * ============================================================================
 * ARCHIVO: src/components/Notas/LightboxAdjuntoModal.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-04 (Fase 4 — Visor Real Lightbox Táctil)
 * ESTÁNDAR VISUAL: Cobalt Aerodynamic (#040711/95, border-slate-800/40)
 * ============================================================================
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Download,
  Trash2,
  FileText
} from 'lucide-react';
import type { AdjuntoDrive } from '../../types';
import {
  descargarAdjunto,
  esAdjuntoMetaSoloReferencia,
  esImagenAdjunto,
  esUrlAdjuntoSegura
} from '../../utils/adjuntosHelpers';

export interface LightboxAdjuntoModalProps {
  isOpen: boolean;
  adjuntos: AdjuntoDrive[];
  indiceInicial?: number;
  onClose: () => void;
  onEliminar?: (adjuntoId: string) => void;
}

const NIVELES_ZOOM = [1, 2, 3] as const;

const LightboxAdjuntoModalComponent: React.FC<LightboxAdjuntoModalProps> = ({
  isOpen,
  adjuntos,
  indiceInicial = 0,
  onClose,
  onEliminar
}) => {
  const [indiceActual, setIndiceActual] = useState(indiceInicial);
  const [zoomIdx, setZoomIdx] = useState<number>(0);
  const [confirmandoEliminarId, setConfirmandoEliminarId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setConfirmandoEliminarId(null);
      return;
    }
    const clamped = Math.max(0, Math.min(indiceInicial, Math.max(0, adjuntos.length - 1)));
    setIndiceActual(clamped);
    setZoomIdx(0);
    setConfirmandoEliminarId(null);
  }, [isOpen, indiceInicial, adjuntos.length]);

  const handleAnterior = useCallback(() => {
    if (adjuntos.length <= 1) return;
    setIndiceActual((prev) => (prev - 1 + adjuntos.length) % adjuntos.length);
    setZoomIdx(0);
  }, [adjuntos.length]);

  const handleSiguiente = useCallback(() => {
    if (adjuntos.length <= 1) return;
    setIndiceActual((prev) => (prev + 1) % adjuntos.length);
    setZoomIdx(0);
  }, [adjuntos.length]);

  const handleCiclarZoom = useCallback(() => {
    setZoomIdx((prev) => (prev + 1) % NIVELES_ZOOM.length);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        handleAnterior();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        handleSiguiente();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose, handleAnterior, handleSiguiente]);

  if (!isOpen || adjuntos.length === 0 || typeof document === 'undefined') {
    return null;
  }

  const indiceSeguro = Math.max(0, Math.min(indiceActual, adjuntos.length - 1));
  const actual = adjuntos[indiceSeguro];
  const urlSegura = esUrlAdjuntoSegura(actual.url);
  const esImagen = urlSegura && esImagenAdjunto(actual);
  const esSoloMeta = esAdjuntoMetaSoloReferencia(actual.url);
  const zoomFactor = NIVELES_ZOOM[zoomIdx];

  return createPortal(
    <div
      id="lightbox-adjunto-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Visor de adjunto: ${actual.nombre}`}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[10050] bg-[#040711]/95 backdrop-blur-md flex flex-col justify-between pb-[env(safe-area-inset-bottom)] select-none"
    >
      {/* Cabecera Superior */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="shrink-0 px-3 sm:px-5 py-3 border-b border-slate-800/60 bg-[#0D1526]/80 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {adjuntos.length > 1 && (
            <span className="font-mono tabular-nums text-xs px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30 shrink-0">
              {indiceSeguro + 1} / {adjuntos.length}
            </span>
          )}
          <span className="text-xs sm:text-sm font-medium text-slate-100 truncate">
            {actual.nombre}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {esImagen && (
            <>
              <button
                type="button"
                onClick={handleCiclarZoom}
                className="min-h-[44px] min-w-[44px] rounded-xl text-slate-300 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center gap-1 px-2 transition cursor-pointer"
                title={`Zoom (${zoomFactor}x)`}
                aria-label={`Cambiar zoom (${zoomFactor}x)`}
              >
                {zoomFactor > 1 ? (
                  <ZoomOut className="w-4 h-4" strokeWidth={1.75} />
                ) : (
                  <ZoomIn className="w-4 h-4" strokeWidth={1.75} />
                )}
                <span className="font-mono tabular-nums text-[11px]">{zoomFactor}x</span>
              </button>
              {zoomFactor > 1 && (
                <button
                  type="button"
                  onClick={() => setZoomIdx(0)}
                  className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                  title="Restablecer zoom"
                  aria-label="Restablecer zoom"
                >
                  <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
                </button>
              )}
            </>
          )}

          {!esSoloMeta && urlSegura && (
            <button
              type="button"
              onClick={() => descargarAdjunto(actual)}
              className="min-h-[44px] min-w-[44px] rounded-xl text-slate-300 hover:text-emerald-300 hover:bg-emerald-500/10 flex items-center justify-center transition cursor-pointer"
              title="Descargar adjunto"
              aria-label="Descargar adjunto"
            >
              <Download className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}

          {onEliminar && (
            <button
              type="button"
              onClick={() => {
                if (confirmandoEliminarId !== actual.id) {
                  setConfirmandoEliminarId(actual.id);
                  if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
                  confirmTimerRef.current = setTimeout(() => {
                    setConfirmandoEliminarId(null);
                    confirmTimerRef.current = null;
                  }, 4000);
                  return;
                }
                if (confirmTimerRef.current) {
                  clearTimeout(confirmTimerRef.current);
                  confirmTimerRef.current = null;
                }
                setConfirmandoEliminarId(null);
                onEliminar(actual.id);
                if (adjuntos.length <= 1) {
                  onClose();
                } else if (indiceSeguro >= adjuntos.length - 1) {
                  setIndiceActual(Math.max(0, adjuntos.length - 2));
                }
              }}
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center gap-1.5 px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer ${
                confirmandoEliminarId === actual.id
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-semibold'
                  : 'text-slate-400 hover:text-rose-400 hover:bg-rose-500/10'
              }`}
              title={confirmandoEliminarId === actual.id ? 'Confirmar eliminación' : 'Eliminar adjunto'}
              aria-label={confirmandoEliminarId === actual.id ? 'Confirmar eliminación del adjunto' : 'Eliminar adjunto'}
            >
              <Trash2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
              {confirmandoEliminarId === actual.id && <span>Confirmar</span>}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-300 hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition cursor-pointer"
            title="Cerrar visor (Esc)"
            aria-label="Cerrar visor"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Área Central */}
      <div
        className="flex-1 min-h-0 relative flex items-center justify-center p-4 overflow-auto"
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {esImagen ? (
          <img
            src={actual.url}
            alt={actual.nombre}
            onClick={(e) => {
              e.stopPropagation();
              handleCiclarZoom();
            }}
            style={{ transform: `scale(${zoomFactor})` }}
            className="max-h-full max-w-full object-contain rounded-xl transition-transform duration-200 ease-out cursor-zoom-in shadow-cobalt-3"
          />
        ) : (
          <div
            onClick={(e) => e.stopPropagation()}
            className="portal-surface w-full max-w-md rounded-2xl bg-[#0D1526] border border-slate-800/60 p-6 text-center space-y-4"
          >
            <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-semibold text-slate-100 break-all">{actual.nombre}</h4>
              <p className="text-xs font-mono text-slate-400">{actual.mimeType || 'application/octet-stream'}</p>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {esSoloMeta
                ? 'Referencia local de metadatos: el archivo supera el límite de almacenamiento sincronizado y no contiene binario descargable.'
                : !urlSegura
                  ? 'Recurso bloqueado por política de seguridad: solo se permiten enlaces HTTPS o archivos PDF/texto/imagen raster válidos.'
                  : 'Archivo disponible para descarga directa en este dispositivo.'}
            </p>
            {!esSoloMeta && urlSegura && (
              <button
                type="button"
                onClick={() => descargarAdjunto(actual)}
                className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Download className="w-4 h-4" strokeWidth={1.75} />
                <span>Descargar archivo</span>
              </button>
            )}
          </div>
        )}

        {/* Controles Anterior / Siguiente */}
        {adjuntos.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleAnterior();
              }}
              className="fixed left-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-[#0D1526]/90 border border-slate-700/70 text-slate-200 hover:text-sky-300 hover:border-sky-500/50 flex items-center justify-center shadow-lg transition cursor-pointer"
              title="Adjunto anterior"
              aria-label="Adjunto anterior"
            >
              <ChevronLeft className="w-5 h-5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleSiguiente();
              }}
              className="fixed right-3 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-[#0D1526]/90 border border-slate-700/70 text-slate-200 hover:text-sky-300 hover:border-sky-500/50 flex items-center justify-center shadow-lg transition cursor-pointer"
              title="Siguiente adjunto"
              aria-label="Siguiente adjunto"
            >
              <ChevronRight className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};

export const LightboxAdjuntoModal = React.memo(LightboxAdjuntoModalComponent);
