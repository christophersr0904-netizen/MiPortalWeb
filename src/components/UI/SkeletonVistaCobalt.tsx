/**
 * ============================================================================
 * ARCHIVO: src/components/UI/SkeletonVistaCobalt.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FLUIDEZ-03 (Fase 3 — Fallback Skeleton Cobalt en Suspense)
 * DESCRIPCIÓN: Skeleton estructural Cobalt Aerodynamic (0 emojis, 0 backdrop-blur,
 *              solo pulso GPU por opacity) para evitar flash visual al cargar
 *              chunks React.lazy de vistas principales.
 * ============================================================================
 */

import React from 'react';

export const SkeletonVistaCobalt: React.FC = () => (
  <div
    role="status"
    aria-label="Cargando vista"
    className="flex-1 flex flex-col gap-4 p-4 sm:p-6 bg-[#040711] min-h-[420px] select-none"
  >
    {/* Barra compacta superior */}
    <div className="flex items-center justify-between gap-3">
      <div className="h-7 w-40 rounded-lg bg-[#0D1526]/80 border border-slate-800/40 animate-pulse" />
      <div className="flex items-center gap-2">
        <div className="h-7 w-24 rounded-lg bg-[#0D1526]/80 border border-slate-800/40 animate-pulse" />
        <div className="h-7 w-20 rounded-lg bg-[#0D1526]/80 border border-slate-800/40 animate-pulse" />
      </div>
    </div>

    {/* Fila de KPIs compactos */}
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="h-20 rounded-xl bg-[#0D1526]/80 border border-slate-800/40 p-3 flex flex-col justify-between animate-pulse"
        >
          <div className="h-2.5 w-20 rounded bg-slate-800/70" />
          <div className="h-5 w-16 rounded bg-slate-800/60" />
        </div>
      ))}
    </div>

    {/* Bloque principal de tarjetas / lista */}
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 flex-1">
      {[0, 1, 2].map((col) => (
        <div
          key={col}
          className="rounded-xl bg-[#0D1526]/80 border border-slate-800/40 p-3.5 space-y-3 animate-pulse"
        >
          <div className="h-3.5 w-28 rounded bg-slate-800/70" />
          <div className="h-16 rounded-lg bg-[#040711]/70 border border-slate-800/30" />
          <div className="h-16 rounded-lg bg-[#040711]/70 border border-slate-800/30" />
        </div>
      ))}
    </div>
    <span className="sr-only">Cargando vista</span>
  </div>
);
