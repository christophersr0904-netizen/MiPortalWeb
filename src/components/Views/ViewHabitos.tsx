import React, { useState, useTransition, useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { motion, AnimatePresence } from 'motion/react';
import { SPRING_SNAPPY } from '../../constants/motionPresets';
import { TableroHabitos } from '../Habitos/TableroHabitos';
import { DashboardHabitos } from '../Habitos/Dashboard/DashboardHabitos';
import { ViewMetasPlanes } from '../Habitos/Metas/ViewMetasPlanes';
import { ModalActividadFlow } from '../Modals/ModalActividadFlow';
import { Activity, LayoutGrid, Moon, Plus, Target } from 'lucide-react';
import { db } from '../../db/db';
import {
  normalizarPlanSuenoConfig,
  obtenerPlanParaFecha,
  SUENO_CONFIG_KEY
} from '../../utils/suenoConfigHelpers';
import {
  evaluarEstadoSueno,
  formatearDuracionHorasMin,
  resolverRegistroEfectivoPorFecha
} from '../../utils/suenoHelpers';
import {
  abrirModalControlSueno,
  SUENO_ESTADO_STYLES
} from '../../utils/suenoUiHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';

type SubtabHabitos = 'tablero' | 'metas' | 'dashboard';

interface ViewHabitosProps {
  subtabInicial?: SubtabHabitos | null;
  onSubtabInicialConsumido?: () => void;
}

export const ViewHabitos: React.FC<ViewHabitosProps> = ({
  subtabInicial = null,
  onSubtabInicialConsumido
}) => {
  const [tabActiva, setTabActiva] = useState<SubtabHabitos>(subtabInicial || 'tablero');
  const [, startTabTransition] = useTransition();
  const [modalActividadAbierto, setModalActividadAbierto] = useState(false);
  const [solicitudCrearMetaTick, setSolicitudCrearMetaTick] = useState(0);

  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);

  // Consulta consolidada Dexie (1 único useLiveQuery con Promise.all síncrono)
  const suenoHoyLive = useLiveQuery(
    async () => {
      const [registrosHoy, configRec] = await Promise.all([
        db.registros_sueno
          ? db.registros_sueno.where('fecha_clave').equals(hoyIso).toArray()
          : Promise.resolve([]),
        db.configuracion_usuario
          ? db.configuracion_usuario.get(SUENO_CONFIG_KEY)
          : Promise.resolve(undefined)
      ]);
      return { registrosHoy, configRec };
    },
    [hoyIso]
  );

  const registrosSuenoHoy = suenoHoyLive?.registrosHoy;
  const configSuenoRecord = suenoHoyLive?.configRec;

  const resumenSuenoHoy = useMemo(() => {
    const planConfig = normalizarPlanSuenoConfig(configSuenoRecord?.valor);
    const planDia = obtenerPlanParaFecha(hoyIso, planConfig);
    const mapa = resolverRegistroEfectivoPorFecha(registrosSuenoHoy || []);
    const reg = mapa.get(hoyIso) || null;
    const durMin = reg && reg.duracion_real_min > 0 ? reg.duracion_real_min : 0;
    const evaluacion = evaluarEstadoSueno(durMin > 0 ? durMin : null, planDia.duracionMetaMin);
    return {
      duracionMin: durMin,
      estado: evaluacion.estado,
      estilo: SUENO_ESTADO_STYLES[evaluacion.estado]
    };
  }, [configSuenoRecord?.valor, hoyIso, registrosSuenoHoy]);

  useEffect(() => {
    if (subtabInicial) {
      setTabActiva(subtabInicial);
      onSubtabInicialConsumido?.();
    }
  }, [subtabInicial, onSubtabInicialConsumido]);

  const handleAccionCrearContextual = () => {
    if (tabActiva === 'metas') {
      setSolicitudCrearMetaTick((prev) => prev + 1);
      return;
    }
    setModalActividadAbierto(true);
  };

  return (
    <div id="vista-habitos-wrapper" className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[#040711]">
      {/* ================================================================= */}
      {/* TOOLBAR EJECUTIVA UNIFICADA DE HÁBITOS & VIDA (REQ-UX-HABITOS-01) */}
      {/* ================================================================= */}
      <header className="shrink-0 overflow-visible relative z-30 bg-[#040711] border-b border-white/[0.06]">
        <div
          role="toolbar"
          aria-label="Barra de herramientas de Hábitos y Vida"
          className="min-h-[52px] sm:h-12 px-2 sm:px-5 py-1 sm:py-0 flex flex-nowrap items-center justify-between gap-1 sm:gap-2 overflow-visible relative"
        >
          {/* Zona Izquierda: Identidad Minimalista (oculta en <640px para priorizar 3 pestañas en 360px) */}
          <div className="hidden sm:flex items-center gap-2 min-w-0 shrink-0">
            <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100 truncate">
              Hábitos & Vida
            </h2>
          </div>

          {/* Zona Derecha: Subpestañas Segmentadas + Separador + CTA Cobalt Único */}
          <div className="flex items-center gap-1 sm:gap-1.5 flex-1 sm:flex-initial justify-between sm:justify-end min-w-0">
            {/* Selector de Subpestañas Compacto Estilo Linear (3 pestañas visibles en 360px) */}
            <div
              role="tablist"
              aria-label="Navegación estratégica del módulo de Hábitos y Vida"
              className="min-h-[40px] sm:min-h-0 sm:h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 overflow-x-auto max-w-full flex-nowrap scrollbar-none"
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
                    className={`relative min-h-[36px] sm:min-h-0 sm:h-6 px-2 sm:px-2.5 rounded-md text-[11px] sm:text-xs font-medium transition-colors inline-flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer select-none shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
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
                    <span className="relative z-10 inline-flex items-center gap-1 sm:gap-1.5">
                      <Icono className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span>{tab.etiqueta}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Acceso Compacto a Control de Descanso y Sueño (REQ-SUENO-02) */}
            <button
              type="button"
              id="btn-abrir-control-sueno"
              onClick={() => {
                triggerHaptic('light');
                abrirModalControlSueno({ fechaClave: hoyIso, tabInicial: 'HOY' });
              }}
              className="relative min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-auto sm:px-2 shrink-0 rounded-lg border border-slate-800/50 bg-[#0D1526]/80 hover:border-indigo-500/40 text-slate-300 hover:text-indigo-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/60"
              title={
                resumenSuenoHoy.duracionMin > 0
                  ? `Descanso de anoche: ${formatearDuracionHorasMin(resumenSuenoHoy.duracionMin)} (${resumenSuenoHoy.estilo.label})`
                  : 'Registrar descanso y sueno'
              }
              aria-label={
                resumenSuenoHoy.duracionMin > 0
                  ? `Abrir control de sueno (${formatearDuracionHorasMin(resumenSuenoHoy.duracionMin)})`
                  : 'Abrir control de sueno'
              }
            >
              <span className="relative inline-flex items-center justify-center">
                <Moon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span
                  className={`absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full ${resumenSuenoHoy.estilo.dotClass}`}
                  aria-hidden="true"
                />
              </span>
              <span className="hidden sm:inline font-mono tabular-nums text-[11px] whitespace-nowrap">
                {resumenSuenoHoy.duracionMin > 0
                  ? formatearDuracionHorasMin(resumenSuenoHoy.duracionMin)
                  : 'Sueno'}
              </span>
            </button>

            <span
              role="separator"
              aria-orientation="vertical"
              className="hidden sm:block w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
            />

            {/* Acción Primaria Contextual (+ en móvil <640px, + Hábito / + Meta / Plan en desktop) */}
            <button
              type="button"
              id="btn-nuevo-habito-header"
              onClick={handleAccionCrearContextual}
              className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-7 px-2 sm:px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1 transition active:scale-95 cursor-pointer shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
              title={
                tabActiva === 'metas'
                  ? 'Crear nueva Meta o Plan Estratégico'
                  : 'Registrar nuevo hábito o compromiso personal'
              }
              aria-label={tabActiva === 'metas' ? 'Nueva Meta o Plan' : 'Nuevo Hábito'}
            >
              <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {tabActiva === 'metas' ? (
                <span className="hidden sm:inline">Meta / Plan</span>
              ) : (
                <span className="hidden sm:inline">Nuevo Hábito</span>
              )}
            </button>
            </div>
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
              <ViewMetasPlanes
                solicitudCrearMetaTick={solicitudCrearMetaTick}
                onCrearMeta={() => setSolicitudCrearMetaTick((prev) => prev + 1)}
              />
            ) : (
              <DashboardHabitos onCrearActividad={() => setModalActividadAbierto(true)} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Modal Canónico ActividadFlow montado estable para animación exit */}
      <ModalActividadFlow
        isOpen={modalActividadAbierto}
        onClose={() => setModalActividadAbierto(false)}
      />
    </div>
  );
};
