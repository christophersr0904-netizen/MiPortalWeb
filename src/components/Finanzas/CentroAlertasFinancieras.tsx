/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/CentroAlertasFinancieras.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-05 (Fase 5 — Centro de Alertas Proactivas)
 * DESCRIPCIÓN: Banner colapsable Cobalt Aerodynamic que agrupa alertas críticas
 *              y advertencias financieras con CTA directo sin ruido visual.
 * ============================================================================
 */

import React, { memo } from 'react';
import { CollapsibleMotion } from '../UI/CollapsibleMotion';
import {
  AlertTriangle,
  CreditCard,
  CalendarClock,
  TrendingDown,
  ChevronDown,
  ChevronRight
} from 'lucide-react';
import type { AlertaFinanciera, TipoAlertaFinanciera } from '../../utils/alertasFinancierasHelpers';

export interface CentroAlertasFinancierasProps {
  alertas: AlertaFinanciera[];
  expandido: boolean;
  onToggleExpandido: () => void;
  onAccionAlerta: (alerta: AlertaFinanciera) => void;
}

function obtenerIconoAlerta(tipo: TipoAlertaFinanciera) {
  switch (tipo) {
    case 'TARJETA_CORTE_PAGO':
      return CreditCard;
    case 'VENCIMIENTO_CUOTA_PAGO':
      return CalendarClock;
    case 'DEFICIT_FLUJO_CAJA':
      return TrendingDown;
    case 'TECHO_PRESUPUESTO':
    default:
      return AlertTriangle;
  }
}

const CentroAlertasFinancierasComponent: React.FC<CentroAlertasFinancierasProps> = ({
  alertas,
  expandido,
  onToggleExpandido,
  onAccionAlerta
}) => {
  if (alertas.length === 0) return null;

  const principal = alertas[0];
  const IconoPrincipal = obtenerIconoAlerta(principal.tipo);
  const restantes = alertas.length - 1;
  const esCritica = principal.severidad === 'CRITICA';

  return (
    <div id="centro-alertas-financieras" className="px-2.5 sm:px-6 pt-2 shrink-0">
      <div
        className={`rounded-xl bg-[#0D1526] border transition-colors ${
          esCritica ? 'border-rose-500/35' : 'border-slate-800/60'
        }`}
      >
        {/* Fila Colapsada: Alerta más crítica + contador + botón expandir */}
        <button
          type="button"
          id="btn-toggle-centro-alertas"
          aria-expanded={expandido}
          onClick={onToggleExpandido}
          className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] rounded-xl transition cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                esCritica
                  ? 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
              }`}
            >
              <IconoPrincipal className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100 truncate">
                {principal.titulo}
              </div>
              <div className="text-[10.5px] text-slate-400 truncate hidden sm:block">
                {principal.detalle}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {restantes > 0 && (
              <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-slate-900 border border-slate-800 text-slate-300">
                +{restantes} {restantes === 1 ? 'alerta' : 'alertas'}
              </span>
            )}
            <ChevronDown
              className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                expandido ? 'rotate-180 text-sky-300' : ''
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </div>
        </button>

        {/* Lista Expandida */}
        <CollapsibleMotion isOpen={expandido} id="centro-alertas-lista">
          <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-800/60">
            {alertas.map((alerta) => {
              const Icono = obtenerIconoAlerta(alerta.tipo);
              const crit = alerta.severidad === 'CRITICA';
              return (
                <div
                  key={alerta.id}
                  className={`p-2.5 rounded-xl bg-[#040711]/75 border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    crit ? 'border-rose-500/30' : 'border-amber-500/25'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Icono
                      className={`w-4 h-4 mt-0.5 shrink-0 ${crit ? 'text-rose-400' : 'text-amber-300'}`}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-100">{alerta.titulo}</div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{alerta.detalle}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAccionAlerta(alerta)}
                    className={`min-h-[36px] px-3 rounded-lg text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition cursor-pointer shrink-0 border ${
                      crit
                        ? 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border-rose-500/35'
                        : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border-sky-500/30'
                    }`}
                  >
                    <span>{alerta.ctaLabel}</span>
                    <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </CollapsibleMotion>
      </div>
    </div>
  );
};

export const CentroAlertasFinancieras = memo(CentroAlertasFinancierasComponent);
