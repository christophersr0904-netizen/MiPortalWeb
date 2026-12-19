import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion, AnimatePresence } from 'motion/react';
import { CalendarDays, Moon, Sliders, Sun, X } from 'lucide-react';
import { db } from '../../db/db';
import { EASE_IOS, SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import {
  normalizarPlanSuenoConfig,
  SUENO_CONFIG_KEY
} from '../../utils/suenoConfigHelpers';
import { resolverRegistroEfectivoPorFecha } from '../../utils/suenoHelpers';
import type { SuenoTabId } from '../../utils/suenoUiHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { TabSuenoHoy } from './TabSuenoHoy';
import { TabSuenoSemana } from './TabSuenoSemana';
import { TabSuenoPlan } from './TabSuenoPlan';

export interface ModalControlSuenoProps {
  isOpen: boolean;
  onClose: () => void;
  fechaInicial?: string;
  tabInicial?: SuenoTabId;
}

const TABS_SUENO: ReadonlyArray<{ id: SuenoTabId; label: string; icon: typeof Sun }> = [
  { id: 'HOY', label: 'Hoy', icon: Sun },
  { id: 'SEMANA', label: 'Semana', icon: CalendarDays },
  { id: 'PLAN', label: 'Plan Base', icon: Sliders }
];

export const ModalControlSueno: React.FC<ModalControlSuenoProps> = ({
  isOpen,
  onClose,
  fechaInicial,
  tabInicial = 'HOY'
}) => {
  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const [tabActiva, setTabActiva] = useState<SuenoTabId>(tabInicial);
  const [fechaClave, setFechaClave] = useState<string>(fechaInicial || hoyIso);

  useEffect(() => {
    if (!isOpen) return;
    setTabActiva(tabInicial || 'HOY');
    setFechaClave(fechaInicial || formatFechaIsoLocal(new Date()));
  }, [isOpen, fechaInicial, tabInicial]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  const registros = useLiveQuery(
    async () => (db.registros_sueno ? await db.registros_sueno.toArray() : []),
    [],
    []
  );

  const configRecord = useLiveQuery(
    async () =>
      db.configuracion_usuario
        ? await db.configuracion_usuario.get(SUENO_CONFIG_KEY)
        : undefined,
    []
  );

  const planConfig = useMemo(
    () => normalizarPlanSuenoConfig(configRecord?.valor),
    [configRecord?.valor]
  );

  const mapaRegistros = useMemo(
    () => resolverRegistroEfectivoPorFecha(registros || []),
    [registros]
  );

  const registroActual = mapaRegistros.get(fechaClave) || null;

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Control de Descanso y Sueno"
        className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center p-0 sm:p-4"
      >
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: EASE_IOS }}
          onClick={onClose}
          className="fixed inset-0 bg-[#040711]/80 backdrop-blur-sm"
        />

        {/* Panel modal / Bottom Sheet */}
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.98 }}
          transition={{ duration: 0.2, ease: EASE_IOS }}
          className="relative z-10 w-full sm:max-w-2xl max-h-[95dvh] sm:max-h-[90dvh] flex flex-col bg-[#0D1526] border border-slate-800/60 rounded-t-2xl sm:rounded-2xl shadow-[0_18px_45px_-10px_rgba(2,6,23,0.9),0_10px_20px_-8px_rgba(30,58,138,0.28)] overflow-hidden"
        >
          {/* Cabecera sticky */}
          <div className="shrink-0 sticky top-0 z-20 bg-[#0D1526]/95 backdrop-blur-md border-b border-slate-800/50 px-4 py-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Moon className="w-4 h-4 text-indigo-400 shrink-0" strokeWidth={1.75} />
                <h2 className="text-sm sm:text-base font-semibold tracking-tight text-slate-100 truncate">
                  Descanso y Sueno
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition cursor-pointer"
                aria-label="Cerrar panel de sueno"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Segmented control 3 pestañas */}
            <div
              role="tablist"
              aria-label="Secciones de descanso y sueno"
              className="grid grid-cols-3 p-0.5 rounded-xl bg-[#040711]/80 border border-slate-800/60 gap-0.5"
            >
              {TABS_SUENO.map((tab) => {
                const activa = tabActiva === tab.id;
                const Icono = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={activa}
                    onClick={() => {
                      triggerHaptic('selection');
                      setTabActiva(tab.id);
                    }}
                    className={`relative min-h-[38px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer select-none ${
                      activa ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {activa && (
                      <motion.div
                        layoutId="sueno-modal-tab-pill"
                        transition={SPRING_IOS_TIGHT}
                        className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Icono className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>{tab.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Contenido scrollable con safe-area inferior */}
          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
            {tabActiva === 'HOY' && (
              <TabSuenoHoy
                fechaClave={fechaClave}
                onCambiarFecha={setFechaClave}
                registroActual={registroActual}
                planConfig={planConfig}
              />
            )}
            {tabActiva === 'SEMANA' && (
              <TabSuenoSemana
                fechaReferencia={fechaClave}
                onCambiarSemana={setFechaClave}
                onSeleccionarDia={(fechaSeleccionada) => {
                  setFechaClave(fechaSeleccionada);
                  setTabActiva('HOY');
                }}
                registros={registros || []}
                planConfig={planConfig}
              />
            )}
            {tabActiva === 'PLAN' && <TabSuenoPlan planConfig={planConfig} />}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};

export default ModalControlSueno;
