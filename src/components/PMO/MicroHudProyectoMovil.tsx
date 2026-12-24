/**
 * ============================================================================
 * ARCHIVO: src/components/PMO/MicroHudProyectoMovil.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-KANBAN-04 (Fase 3 — Micro-HUD Ejecutivo Móvil <768px)
 * DESCRIPCIÓN: Cinta ejecutiva colapsable de 1 línea visible solo en <768px
 *              cuando hay un proyecto activo en el tablero Kanban. Reutiliza
 *              las métricas ya calculadas en ViewKanban (CPI, SPI, avance físico,
 *              cronograma, presupuesto y contadores) sin consultas extra a Dexie.
 * ============================================================================
 */

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  FolderKanban,
  Sparkles,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Clock,
  AlertTriangle,
  CalendarRange,
  Wallet,
  CheckSquare,
  X
} from 'lucide-react';
import type { CanonicalProyecto } from '../../utils/entityNormalizer';
import { formatearFechaDdMmYyyy } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { SPRING_IOS_TIGHT, EASE_IOS_EXIT } from '../../constants/motionPresets';

export interface MicroHudProyectoMovilProps {
  proyecto: CanonicalProyecto;
  avanceReal: number;
  progresoTemporal: number | null;
  gastoContextualPen: number;
  presupuestoContextualPen: number;
  contadoresTareas: { total: number; activas: number; completadas: number };
  onVerDetalle360?: (proyectoId: string) => void;
  onDeseleccionar: () => void;
}

export const MicroHudProyectoMovil: React.FC<MicroHudProyectoMovilProps> = ({
  proyecto,
  avanceReal,
  progresoTemporal,
  gastoContextualPen,
  presupuestoContextualPen,
  contadoresTareas,
  onVerDetalle360,
  onDeseleccionar
}) => {
  const [expandido, setExpandido] = useState(false);

  const cpi = typeof proyecto.cpi === 'number' && !Number.isNaN(proyecto.cpi) ? proyecto.cpi : 1.0;
  const spi = typeof proyecto.spi === 'number' && !Number.isNaN(proyecto.spi) ? proyecto.spi : 1.0;

  const cpiOptimo = cpi >= 1.0;
  const cpiRiesgo = cpi >= 0.85 && cpi < 1.0;
  const cpiColor = cpiOptimo
    ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30'
    : cpiRiesgo
      ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
      : 'text-rose-400 bg-rose-500/10 border-rose-500/30';

  const spiOptimo = spi >= 1.0;
  const spiRiesgo = spi >= 0.85 && spi < 1.0;
  const spiColor = spiOptimo
    ? 'text-sky-400 bg-sky-500/10 border-sky-500/30'
    : spiRiesgo
      ? 'text-amber-400 bg-amber-500/10 border-amber-500/30'
      : 'text-rose-400 bg-rose-500/10 border-rose-500/30';

  const avanceClamped = Math.min(100, Math.max(0, Math.round(avanceReal)));
  const consumoPct =
    presupuestoContextualPen > 0
      ? Math.round((gastoContextualPen / presupuestoContextualPen) * 100)
      : null;

  const fechaInicioFmt = proyecto.fecha_inicio ? formatearFechaDdMmYyyy(proyecto.fecha_inicio, '') : '';
  const fechaFinFmt = proyecto.fecha_fin ? formatearFechaDdMmYyyy(proyecto.fecha_fin, '') : '';

  return (
    <div
      id="micro-hud-proyecto-movil"
      className="md:hidden shrink-0 bg-[#0D1526] border-b border-slate-800/40 select-none"
    >
      {/* Fila compacta colapsada (1 sola línea) */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expandido}
        onClick={() => {
          triggerHaptic('light');
          setExpandido((prev) => !prev);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            triggerHaptic('light');
            setExpandido((prev) => !prev);
          }
        }}
        className="min-h-[44px] px-2.5 py-1 flex items-center justify-between gap-2 cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto [&::-webkit-scrollbar]:hidden">
          <FolderKanban className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono tabular-nums text-[10px] font-bold text-sky-300 bg-sky-950/60 border border-sky-500/30 px-1.5 py-0.5 rounded shrink-0">
            {proyecto.codigo_legado}
          </span>
          <span
            className="text-[11px] font-semibold text-slate-200 truncate max-w-[96px] shrink-0"
            title={proyecto.nombre}
          >
            {proyecto.nombre}
          </span>
          <span
            className="font-mono tabular-nums text-[10px] font-bold text-slate-200 bg-slate-900/80 border border-slate-800/80 px-1.5 py-0.5 rounded shrink-0"
            title={`Avance físico: ${avanceClamped}%`}
          >
            {avanceClamped}%
          </span>
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] border shrink-0 ${cpiColor}`}
            title={`CPI: ${cpi.toFixed(2)}`}
          >
            <span className="text-[9px] opacity-80">CPI</span>
            <span className="font-bold">{cpi.toFixed(2)}</span>
            {cpiOptimo ? (
              <TrendingUp className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <TrendingDown className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-mono tabular-nums text-[10px] border shrink-0 ${spiColor}`}
            title={`SPI: ${spi.toFixed(2)}`}
          >
            <span className="text-[9px] opacity-80">SPI</span>
            <span className="font-bold">{spi.toFixed(2)}</span>
            {spiOptimo ? (
              <Clock className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onVerDetalle360 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic('selection');
                onVerDetalle360(proyecto.id);
              }}
              className="min-h-[36px] px-2 rounded-lg text-[11px] font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 inline-flex items-center gap-1 cursor-pointer active:scale-95 transition"
              title="Abrir Vista 360° del Proyecto"
              aria-label="Abrir Vista 360 del Proyecto"
            >
              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-mono tabular-nums">360°</span>
            </button>
          )}
          <span className="w-7 h-7 flex items-center justify-center text-slate-400">
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-200 ${expandido ? 'rotate-180' : ''}`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </span>
        </div>
      </div>

      {/* Despliegue ejecutivo animado con SPRING_IOS_TIGHT */}
      <AnimatePresence initial={false}>
        {expandido && (
          <motion.div
            key="micro-hud-detalle"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            className="px-3 pb-3 pt-1.5 border-t border-slate-800/40 bg-[#080E1C]/80 space-y-2.5 text-xs will-change-[transform,opacity]"
          >
            {/* Nombre del proyecto + Deseleccionar */}
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-100 truncate">
                {proyecto.nombre}
              </p>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  triggerHaptic('light');
                  onDeseleccionar();
                }}
                className="min-h-[36px] px-2 rounded-lg text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
                title="Volver a Vista Global"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Salir</span>
              </button>
            </div>

            {/* Avance físico vs Cronograma % t */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Avance físico</span>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  <span className="font-bold text-sky-300">{avanceClamped}%</span>
                  {progresoTemporal !== null && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25 leading-none">
                      {progresoTemporal}% t
                    </span>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800/90 overflow-hidden border border-slate-700/40 relative">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-400 transition-[width] duration-300"
                  style={{ width: `${avanceClamped}%` }}
                />
                {progresoTemporal !== null && (
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-amber-300/80"
                    style={{ left: `${Math.min(100, Math.max(0, progresoTemporal))}%` }}
                    title={`Cronograma transcurrido: ${progresoTemporal}%`}
                  />
                )}
              </div>
              {(fechaInicioFmt || fechaFinFmt) && (
                <div className="flex items-center gap-1 text-[10px] text-slate-400 font-mono tabular-nums pt-0.5">
                  <CalendarRange className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{fechaInicioFmt || 'Inicio s/f'} → {fechaFinFmt || 'Fin s/f'}</span>
                </div>
              )}
            </div>

            {/* Indicadores EVM explícitos (Costo / Plazo) */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 py-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400">Costo (CPI)</span>
                <span className={`font-mono tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded border ${cpiColor}`}>
                  {cpi.toFixed(2)}
                </span>
              </div>
              <div className="rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 py-1.5 flex items-center justify-between gap-2">
                <span className="text-[10px] text-slate-400">Plazo (SPI)</span>
                <span className={`font-mono tabular-nums text-[11px] font-bold px-1.5 py-0.5 rounded border ${spiColor}`}>
                  {spi.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Consumo Presupuestal + Contadores de Tareas */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-[#0D1526] border border-slate-800/60 p-2 space-y-0.5">
                <span className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                  <Wallet className="w-3 h-3 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                  <span>Presupuesto</span>
                </span>
                <div className="font-mono tabular-nums text-[11px] font-bold text-slate-100 truncate">
                  PEN {gastoContextualPen.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                {presupuestoContextualPen > 0 && (
                  <div className="flex items-center justify-between gap-1 font-mono tabular-nums text-[10px] text-slate-400">
                    <span className="truncate">
                      / {presupuestoContextualPen.toLocaleString('es-PE', { maximumFractionDigits: 0 })}
                    </span>
                    {consumoPct !== null && (
                      <span
                        className={`px-1 py-0.5 rounded border leading-none ${
                          gastoContextualPen > presupuestoContextualPen
                            ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                            : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                        }`}
                      >
                        {consumoPct}%
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-[#0D1526] border border-slate-800/60 p-2 space-y-0.5">
                <span className="text-[10px] text-slate-400 inline-flex items-center gap-1">
                  <CheckSquare className="w-3 h-3 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                  <span>Tareas</span>
                </span>
                <div className="font-mono tabular-nums text-[11px] font-bold text-slate-100">
                  {contadoresTareas.activas} activas
                </div>
                <div className="font-mono tabular-nums text-[10px] text-slate-400">
                  {contadoresTareas.completadas} hechas / {contadoresTareas.total} tot.
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
