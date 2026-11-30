import React, { useState, useTransition } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SPRING_SNAPPY } from '../../constants/motionPresets';
import { TableroHabitos } from '../Habitos/TableroHabitos';
import { DashboardHabitos } from '../Habitos/Dashboard/DashboardHabitos';
import { ViewMetasPlanes } from '../Habitos/Metas/ViewMetasPlanes';
import { ModalActividadFlow } from '../Modals/ModalActividadFlow';
import { Activity, LayoutGrid, Plus, Target } from 'lucide-react';

type SubtabHabitos = 'tablero' | 'metas' | 'dashboard';

export const ViewHabitos: React.FC = () => {
  const [tabActiva, setTabActiva] = useState<SubtabHabitos>('tablero');
  const [, startTabTransition] = useTransition();
  const [modalActividadAbierto, setModalActividadAbierto] = useState(false);

  return (
    <div id="vista-habitos-wrapper" className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[#040711]">
      {/* ================================================================= */}
      {/* TOOLBAR EJECUTIVA UNIFICADA DE HÁBITOS & VIDA (REQ-UX-HABITOS-01) */}
      {/* ================================================================= */}
      <header className="shrink-0 overflow-visible relative z-30 bg-[#040711] border-b border-white/[0.06]">
        <div
          role="toolbar"
          aria-label="Barra de herramientas de Hábitos y Vida"
          className="min-h-[44px] sm:h-12 px-3 sm:px-5 py-1.5 sm:py-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 overflow-visible relative"
        >
          {/* Zona Izquierda: Identidad Minimalista */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100 truncate">
              Hábitos & Vida
            </h2>
          </div>

          {/* Zona Derecha: Subpestañas Segmentadas + Separador + CTA Cobalt Único */}
          <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end min-w-0">
            {/* Selector de Subpestañas Compacto Estilo Linear (Deslizable en Móvil) */}
            <div
              role="tablist"
              aria-label="Navegación estratégica del módulo de Hábitos y Vida"
              className="h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 overflow-x-auto max-w-full flex-nowrap scrollbar-none"
            >
              {[
                { id: 'tablero' as const, etiqueta: 'Tablero', icono: LayoutGrid },
                { id: 'metas' as const, etiqueta: 'Metas', icono: Target },
                { id: 'dashboard' as const, etiqueta: 'Dashboard', icono: Activity }
              ].map((tab) => {
                const estaActiva = tabActiva === tab.id;
                const Icono = tab.icono;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={estaActiva}
                    id={`subtab-habitos-${tab.id}`}
                    onClick={() => startTabTransition(() => setTabActiva(tab.id))}
                    className={`relative h-6 px-2 sm:px-2.5 rounded-md text-xs font-medium transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer select-none shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                      estaActiva
                        ? 'text-sky-200'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    {estaActiva && (
                      <motion.div
                        layoutId="subtab-habitos-indicator"
                        className="absolute inset-0 rounded-md bg-sky-500/15 border border-sky-500/30 shadow-sm"
                        transition={SPRING_SNAPPY}
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Icono className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{tab.etiqueta}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <span
              role="separator"
              aria-orientation="vertical"
              className="w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
            />

            {/* Acción Primaria Única (+ Nuevo Hábito en Cobalt) */}
            <button
              type="button"
              id="btn-nuevo-habito-header"
              onClick={() => setModalActividadAbierto(true)}
              className="h-7 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Registrar nuevo hábito o compromiso personal"
              aria-label="Nuevo Hábito"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Nuevo</span>
              <span>Hábito</span>
            </button>
          </div>
        </div>
      </header>

      {/* ================================================================= */}
      {/* VISTA CONDICIONAL SEGÚN SUBPESTAÑA ACTIVA                         */}
      {/* ================================================================= */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={tabActiva}
            initial={{ opacity: 0, y: 3 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -2 }}
            transition={{ duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 min-h-0 flex flex-col"
          >
            {tabActiva === 'tablero' ? (
              <TableroHabitos ocultarHeader={true} />
            ) : tabActiva === 'metas' ? (
              <ViewMetasPlanes onCrearMeta={() => setModalActividadAbierto(true)} />
            ) : (
              <DashboardHabitos onCrearActividad={() => setModalActividadAbierto(true)} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* FAB Flotante Cobalt Exclusivo Móvil (REQ-UX-HABITOS-04) */}
      <button
        type="button"
        id="fab-nuevo-habito-movil"
        onClick={() => setModalActividadAbierto(true)}
        aria-label="Nuevo Hábito"
        title="Registrar nuevo hábito o compromiso personal"
        className="fixed bottom-20 right-4 z-30 w-11 h-11 rounded-full bg-sky-500/90 hover:bg-sky-400 text-white shadow-lg shadow-sky-500/25 flex items-center justify-center md:hidden transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80"
      >
        <Plus className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
      </button>

      {/* Modal Canónico ActividadFlow para creación directa */}
      {modalActividadAbierto && (
        <ModalActividadFlow
          isOpen={modalActividadAbierto}
          onClose={() => setModalActividadAbierto(false)}
        />
      )}
    </div>
  );
};
