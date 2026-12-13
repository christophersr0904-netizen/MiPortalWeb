/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/QuickPayStrip.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-02 (Fase 2 — Carrusel de Plantillas Rápidas 1 Toque)
 * DESCRIPCIÓN: Carrusel horizontal táctil Cobalt Aerodynamic para disparar el
 *              Mini-Sheet de registro de gasto en <5 segundos.
 * ============================================================================
 */

import React, { memo } from 'react';
import {
  Utensils,
  Car,
  Coffee,
  Zap,
  ShoppingBag,
  CreditCard,
  HeartPulse,
  Receipt,
  Settings2
} from 'lucide-react';
import type { PlantillaGastoRapido } from '../../utils/plantillasGastoHelpers';

export interface QuickPayStripProps {
  plantillas: PlantillaGastoRapido[];
  onSeleccionarPlantilla: (plantilla: PlantillaGastoRapido) => void;
  onAbrirGestion: () => void;
}

const ICONO_MAP: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  Utensils,
  Car,
  Coffee,
  Zap,
  ShoppingBag,
  CreditCard,
  HeartPulse,
  Receipt
};

const QuickPayStripComponent: React.FC<QuickPayStripProps> = ({
  plantillas,
  onSeleccionarPlantilla,
  onAbrirGestion
}) => {
  return (
    <div
      id="finanzas-quick-pay-strip"
      className="flex items-center gap-2 overflow-x-auto snap-x snap-mandatory scrollbar-none pb-1"
      aria-label="Plantillas rápidas de gasto"
    >
      {plantillas.map((tpl) => {
        const Icono = ICONO_MAP[tpl.icono] || Zap;
        const simbolo = tpl.moneda_original === 'USD' ? '$' : tpl.moneda_original === 'EUR' ? '€' : 'S/';
        return (
          <button
            key={tpl.id}
            type="button"
            onClick={() => onSeleccionarPlantilla(tpl)}
            className="snap-start shrink-0 min-h-[44px] px-3 py-1.5 rounded-xl bg-[#0D1526] border border-slate-800/60 hover:border-sky-500/40 hover:bg-sky-500/10 text-slate-200 inline-flex items-center gap-2 transition active:scale-[0.97] cursor-pointer"
          >
            <span className="w-6 h-6 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-300 flex items-center justify-center shrink-0">
              <Icono className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold whitespace-nowrap">{tpl.nombre}</span>
            {tpl.monto_sugerido !== null && tpl.monto_sugerido !== undefined && tpl.monto_sugerido > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                {simbolo} {tpl.monto_sugerido}
              </span>
            )}
          </button>
        );
      })}

      <button
        type="button"
        id="btn-gestionar-plantillas-rapidas"
        onClick={onAbrirGestion}
        className="snap-start shrink-0 min-h-[44px] px-3 py-1.5 rounded-xl bg-[#040711]/70 border border-dashed border-slate-800/80 hover:border-sky-500/40 text-slate-400 hover:text-sky-300 inline-flex items-center gap-1.5 text-xs font-medium transition cursor-pointer"
        title="Crear, editar o eliminar plantillas rápidas"
      >
        <Settings2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
        <span className="whitespace-nowrap">Gestionar</span>
      </button>
    </div>
  );
};

export const QuickPayStrip = memo(QuickPayStripComponent);
