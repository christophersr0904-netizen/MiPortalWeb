/**
 * ============================================================================
 * ARCHIVO: src/components/Cockpit/DailyCockpit.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-DAILY-HUD-COCKPIT-EXEC-38
 * DESCRIPCIÓN: Cápsula Diaria Flotante, Cockpit de Ejecución Táctico Unificado
 *              (Hoy/Mañana/Semana), Riel Horario vs Checklist y Desacople PiP.
 * ============================================================================
 */

import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Clock,
  ListTodo,
  ExternalLink,
  X,
  Gauge,
  Flame,
  FolderKanban,
  Wallet,
  TrendingUp,
  TrendingDown,
  Check,
  Calendar,
  Play,
  Pause,
  RotateCcw,
  RefreshCw,
  Sparkles,
  LayoutGrid,
  Minimize2,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Plus,
  Target,
  Volume2,
  VolumeX,
  Link2,
  Repeat,
  BellRing,
  Milestone,
  FileText,
  Activity,
  CheckCircle2,
  CreditCard,
  Pencil,
  Mic,
  MicOff,
  Lightbulb,
  SkipForward,
  AlertTriangle,
  Moon,
  Sunrise
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import SpotlightCard from '../SpotlightCard';
import { db } from '../../db/db';
import {
  useDailySchedule,
  formatFechaIsoLocal,
  marcarMutacionLocalCockpit,
  huboMutacionLocalCockpitReciente,
  type HorizonteAgenda,
  type DailyScheduleItem
} from '../../hooks/useDailySchedule';
import { syncManager, esEntornoEscritorioLocal, type SyncState } from '../../services/syncManager';
import { crearTarea, actualizarTarea } from '../../services/tareasService';
import { crearGasto } from '../../services/gastosService';
import { ModalTareaFlow } from '../Modals/ModalTareaFlow';
import { ModalActividadFlow } from '../Modals/ModalActividadFlow';
import { ModalDecisionMoraHabito } from '../Modals/ModalDecisionMoraHabito';
import {
  useCockpitPomodoro,
  PERFILES_ALARMA,
  type PerfilAlarma
} from '../../hooks/useCockpitPomodoro';
import type { ModoResolucionMora } from '../../services/habitosService';
import type { ActividadPersonal, NotaRecord, IdeaRecord, PlanSuenoConfig } from '../../types';
import {
  normalizarPlanSuenoConfig,
  SUENO_CONFIG_KEY
} from '../../utils/suenoConfigHelpers';
import {
  horaAMinutos,
  resolverRegistroEfectivoPorFecha
} from '../../utils/suenoHelpers';
import { construirFranjasSuenoCalendario } from '../../utils/calendarSuenoHelpers';
import {
  abrirModalControlSueno,
  desplazarFechaIso
} from '../../utils/suenoUiHelpers';
import {
  evaluarEstadoWindDown,
  obtenerFinJornadaConWindDownDecimal
} from '../../utils/cockpitSuenoHelpers';
import {
  obtenerIdentificadoresWbs,
  resolverSiguienteTareaFoco,
  formatearTiempoInvertido,
  seleccionarTop3FocoDiario,
  obtenerDiasRielSemana,
  esEventoTarjetaSintetico,
  calcularReprogramacionRapida,
  parsearGastoRapidoCockpit,
  evaluarCargaDiariaCockpit,
  detectarProximoEventoCritico15m,
  construirUrlDeepLinkPortal,
  calcularIntervaloPollingLocalMs,
  ELECTRON_COLLAPSE_MORPH_MS,
  debeAplicarMorphElectron,
  type ModoReprogramacionRapida,
  type FasePomodoro,
  type TipoDeepLinkPortal,
  type IdentificadoresWbsItem
} from './cockpitUiHelpers';
import { triggerHaptic } from '../../utils/haptics';
import { generarCodigoCorrelativoSeguro, getProp } from '../../utils/entityNormalizer';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import {
  DURATION_MICRO,
  EASE_IOS,
  EASE_IOS_EXIT,
  SPRING_IOS_TIGHT
} from '../../constants/motionPresets';

const PRESETS_DURACION_FOCO = [10, 15, 25, 45, 60, 90] as const;
const PORTAL_WEB_URL = 'https://miportalweb-aft.pages.dev/';

type TipoQuickAddCockpit = 'TAREA' | 'ACTIVIDAD' | 'NOTA' | 'GASTO' | 'IDEA';

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  readonly error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionCtorLike {
  new (): SpeechRecognitionLike;
}

interface WindowConWidgetYPiP extends Window {
  IS_DESKTOP_WIDGET?: boolean;
  documentPictureInPicture?: {
    requestWindow: (options: { width: number; height: number }) => Promise<Window>;
  };
  SpeechRecognition?: SpeechRecognitionCtorLike;
  webkitSpeechRecognition?: SpeechRecognitionCtorLike;
}

const DRAG_REGION_STYLE: React.CSSProperties = { WebkitAppRegion: 'drag' } as unknown as React.CSSProperties;
const NO_DRAG_REGION_STYLE: React.CSSProperties = { WebkitAppRegion: 'no-drag' } as unknown as React.CSSProperties;

interface CockpitPomodoroCardProps {
  tiempoExpirado: boolean;
  focoActivoVisual: boolean;
  pomodoroCorriendo: boolean;
  pomodoroTotal: number;
  tiempoPomodoroStr: string;
  pctPomodoro: number;
  faseActual: FasePomodoro;
  ciclosCompletados: number;
  ciclosAutomaticos: boolean;
  perfilAlarma: PerfilAlarma;
  metricasFocoHoy: { bloques: number; minutos: number };
  tiempoInvertidoMin: number;
  itemFocoActivo: DailyScheduleItem | null;
  wbsItemFocoActivo: IdentificadoresWbsItem | null;
  pendientesFoco: DailyScheduleItem[];
  pendientesFocoCount: number;
  customMinutosAbierto: boolean;
  setCustomMinutosAbierto: React.Dispatch<React.SetStateAction<boolean>>;
  inputMinutosCustom: string;
  setInputMinutosCustom: React.Dispatch<React.SetStateAction<string>>;
  customPopoverRef: React.RefObject<HTMLDivElement | null>;
  sonidoPopoverAbierto: boolean;
  setSonidoPopoverAbierto: React.Dispatch<React.SetStateAction<boolean>>;
  sonidoPopoverRef: React.RefObject<HTMLDivElement | null>;
  onTogglePomodoro: () => void;
  onResetPomodoro: () => void;
  onSetPresetPomodoro: (mins: number) => void;
  onAplicarMinutosCustom: () => void;
  onCambiarPerfilAlarma: (perfil: PerfilAlarma) => void;
  onToggleCiclosAutomaticos: () => void;
  onSaltarFase: () => void;
  onReproducirAlarmaFin: (perfil?: PerfilAlarma, repeticiones?: number) => Promise<void>;
  onCerrarAudioActivo: () => void;
  onCompletarFoco: (item: DailyScheduleItem, e: React.MouseEvent) => void;
  onCambiarTareaFoco: () => void;
  onDesvincularTareaFoco: () => void;
  onVincularTareaFoco: () => void;
  onSeleccionarItemFoco: (itemId: string) => void;
}

/** Subcomponente memoizado del Temporizador Pomodoro (REQ-PERF-COCKPIT-F2 / REQ-COCKPIT-04) */
const CockpitPomodoroCard = React.memo<CockpitPomodoroCardProps>(({
  tiempoExpirado,
  focoActivoVisual,
  pomodoroCorriendo,
  pomodoroTotal,
  tiempoPomodoroStr,
  pctPomodoro,
  faseActual,
  ciclosCompletados,
  ciclosAutomaticos,
  perfilAlarma,
  metricasFocoHoy,
  tiempoInvertidoMin,
  itemFocoActivo,
  wbsItemFocoActivo,
  pendientesFoco,
  pendientesFocoCount,
  customMinutosAbierto,
  setCustomMinutosAbierto,
  inputMinutosCustom,
  setInputMinutosCustom,
  customPopoverRef,
  sonidoPopoverAbierto,
  setSonidoPopoverAbierto,
  sonidoPopoverRef,
  onTogglePomodoro,
  onResetPomodoro,
  onSetPresetPomodoro,
  onAplicarMinutosCustom,
  onCambiarPerfilAlarma,
  onToggleCiclosAutomaticos,
  onSaltarFase,
  onReproducirAlarmaFin,
  onCerrarAudioActivo,
  onCompletarFoco,
  onCambiarTareaFoco,
  onDesvincularTareaFoco,
  onVincularTareaFoco,
  onSeleccionarItemFoco
}) => {
  const [selectorFocoAbierto, setSelectorFocoAbierto] = useState(false);
  const esDescanso = faseActual !== 'TRABAJO';
  const cicloEnCurso = (ciclosCompletados % 4) + 1;

  const cardStyle = useMemo<React.CSSProperties>(
    () =>
      ({
        '--spotlight-card-surface': tiempoExpirado ? 'rgba(245, 158, 11, 0.15)' : 'rgba(13, 21, 38, 0.92)',
        '--spotlight-card-border': 'transparent',
        '--spotlight-card-shadow': tiempoExpirado ? '0 0 28px rgba(245, 158, 11, 0.28)' : 'none'
      }) as React.CSSProperties,
    [tiempoExpirado]
  );

  return (
    <SpotlightCard
      spotlightColor={
        tiempoExpirado
          ? 'rgba(245, 158, 11, 0.28)'
          : esDescanso
          ? 'rgba(16, 185, 129, 0.16)'
          : 'rgba(56, 189, 248, 0.14)'
      }
      proximity={0}
      flare={false}
      style={cardStyle}
      className={`!rounded-xl !p-3.5 !overflow-visible transition-[border-color,box-shadow] duration-150 border ${
        customMinutosAbierto || sonidoPopoverAbierto || selectorFocoAbierto ? 'z-20' : ''
      } ${
        tiempoExpirado
          ? 'border-amber-500 bg-amber-500/15 ring-2 ring-amber-500/40 shadow-[0_0_28px_rgba(245,158,11,0.28)]'
          : esDescanso && pomodoroCorriendo
          ? 'border-emerald-500/50 ring-1 ring-emerald-500/20'
          : focoActivoVisual
          ? 'border-sky-500/60 ring-1 ring-sky-500/20'
          : 'border-slate-800/80 hover:border-sky-500/40'
      }`}
    >
      {/* Fila Fase Pomodoro 2.0 + Auto-ciclos + Saltar descanso (REQ-COCKPIT-04) */}
      <div className="flex items-center justify-between gap-1.5 mb-2">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono tabular-nums font-semibold ${
            esDescanso
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
              : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
          }`}
        >
          {faseActual === 'DESCANSO_LARGO'
            ? 'Descanso largo'
            : faseActual === 'DESCANSO_CORTO'
            ? 'Descanso corto'
            : `Trabajo · Ciclo ${cicloEnCurso}/4`}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {esDescanso && (
            <button
              type="button"
              onClick={onSaltarFase}
              className="motion-ios-tactile px-2 py-0.5 rounded-md border border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-[10px] font-mono font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
              title="Saltar descanso y volver a Trabajo"
            >
              <SkipForward className="w-3 h-3 shrink-0" strokeWidth={1.75} />
              <span>Saltar</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleCiclosAutomaticos}
            aria-pressed={ciclosAutomaticos}
            className={`motion-ios-tactile px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold transition-colors cursor-pointer ${
              ciclosAutomaticos
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                : 'bg-slate-900/70 text-slate-400 border-slate-800/80 hover:text-slate-200'
            }`}
            title={
              ciclosAutomaticos
                ? 'Auto-ciclos activos: inicia descanso y trabajo automáticamente'
                : 'Auto-ciclos pausados: espera confirmación entre fases'
            }
          >
            Auto-ciclos
          </button>
        </div>
      </div>

      {/* Fila Superior: Vínculo Opcional 1-Clic (Tarea o Hábito) + Métrica Numérica */}
      <div className="relative flex items-center justify-between gap-2 mb-2 min-w-0">
        {itemFocoActivo && wbsItemFocoActivo ? (
          <>
            <div className="flex items-center gap-1.5 min-w-0 flex-1 px-2 py-0.5 rounded-lg bg-[#040711]/70 border border-slate-800/80">
              <span
                className={`text-[9px] font-mono font-bold px-1 py-0.2 rounded shrink-0 border ${
                  itemFocoActivo.tipo === 'HABITO'
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                }`}
              >
                {itemFocoActivo.tipo === 'HABITO' ? 'Hábito' : 'Tarea'}
              </span>
              <span className="text-[10px] font-mono font-bold text-slate-400 shrink-0">
                {wbsItemFocoActivo.codigo}
              </span>
              <span className="truncate max-w-[140px] text-xs text-slate-200" title={itemFocoActivo.titulo}>
                {itemFocoActivo.titulo}
              </span>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={(e) => onCompletarFoco(itemFocoActivo, e)}
                className="w-6 h-6 min-w-0 min-h-0 rounded-md hover:bg-emerald-500/15 flex items-center justify-center transition-colors cursor-pointer"
                title="Completar elemento en foco"
                aria-label="Completar elemento en foco"
              >
                <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
              </button>
              <button
                type="button"
                onClick={onCambiarTareaFoco}
                disabled={pendientesFocoCount <= 1}
                className="w-6 h-6 min-w-0 min-h-0 rounded-md hover:bg-slate-800/80 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                title="Cambiar tarea o hábito en foco"
                aria-label="Cambiar tarea o hábito en foco"
              >
                <Repeat className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                onClick={onDesvincularTareaFoco}
                className="w-6 h-6 min-w-0 min-h-0 rounded-md hover:bg-rose-500/10 flex items-center justify-center transition-colors cursor-pointer text-slate-400 hover:text-rose-400"
                title="Desvincular (Modo libre)"
                aria-label="Desvincular (Modo libre)"
              >
                <X className="w-3 h-3" strokeWidth={1.75} />
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => {
                if (pendientesFoco.length === 1) {
                  onVincularTareaFoco();
                } else {
                  setSelectorFocoAbierto((v) => !v);
                }
              }}
              disabled={pendientesFocoCount === 0}
              title={
                pendientesFocoCount > 0
                  ? 'Vincular tarea o hábito de hoy (opcional)'
                  : 'Sin tareas ni hábitos pendientes'
              }
              className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border border-dashed border-slate-700 text-slate-400 hover:text-sky-400 hover:border-sky-500/40 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Link2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
              <span>Vincular</span>
            </button>

            <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
              <Target className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} />
              <strong className="text-slate-200 font-bold">{metricasFocoHoy.bloques}</strong>
              <span>·</span>
              <strong className="text-slate-200 font-bold">{formatearTiempoInvertido(tiempoInvertidoMin)}</strong>
            </span>
          </>
        )}

        {/* Selector rápido de Tareas y Hábitos de hoy para foco Pomodoro */}
        {selectorFocoAbierto && !itemFocoActivo && pendientesFoco.length > 0 && (
          <div
            role="listbox"
            aria-label="Seleccionar tarea o hábito para Pomodoro"
            className="absolute left-0 top-full mt-1.5 w-full max-h-44 overflow-y-auto rounded-xl bg-[#0D1526] border border-slate-700/80 p-1.5 shadow-xl z-30 space-y-1"
          >
            {pendientesFoco.slice(0, 12).map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => {
                  onSeleccionarItemFoco(it.id);
                  setSelectorFocoAbierto(false);
                }}
                className="w-full px-2 py-1.5 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/70 hover:border-sky-500/40 flex items-center gap-1.5 text-left transition-colors cursor-pointer"
              >
                <span
                  className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                    it.tipo === 'HABITO'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  }`}
                >
                  {it.tipo === 'HABITO' ? 'Hábito' : 'Tarea'}
                </span>
                <span className="text-xs text-slate-200 truncate flex-1">{it.titulo}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Reloj Tabular Central con Alerta Ámbar de Alto Impacto al Expirar */}
      <div className="flex items-center justify-between gap-2 my-1.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {tiempoExpirado ? (
            <>
              <BellRing className="w-5 h-5 text-amber-400 animate-bounce shrink-0" strokeWidth={2} />
              <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold tracking-tight text-amber-400 animate-pulse">
                00:00
              </span>
              <span className="text-xs font-bold tracking-widest text-amber-300 uppercase">
                FINALIZADO
              </span>
            </>
          ) : (
            <span className="font-mono tabular-nums text-3xl sm:text-4xl font-bold tracking-tight text-slate-100">
              {tiempoPomodoroStr}
            </span>
          )}
        </div>

        {itemFocoActivo && (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
            <Target className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} />
            <strong className="text-slate-200 font-bold">{metricasFocoHoy.bloques}</strong>
            <span>·</span>
            <strong className="text-slate-200 font-bold">{formatearTiempoInvertido(tiempoInvertidoMin)}</strong>
          </span>
        )}
      </div>

      {/* Barra Ultra-Fina de Progreso */}
      <div className="w-full h-1.5 rounded-full bg-slate-900 border border-slate-800/80 overflow-hidden mb-3">
        <div
          className={`h-full transition-[width] duration-300 ease-out ${
            tiempoExpirado
              ? 'bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.45)]'
              : esDescanso
              ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
              : 'bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.25)]'
          }`}
          style={{ width: `${tiempoExpirado ? 100 : pctPomodoro}%` }}
        />
      </div>

      {/* Barra de Control Única y Compacta: 1 Botón Principal + 3 Micro-Iconos (36x36px) */}
      <div className="flex items-center justify-between gap-2">
        {tiempoExpirado ? (
          <button
            type="button"
            onClick={onResetPomodoro}
            title="Reiniciar"
            aria-label="Reiniciar temporizador"
            className="h-9 px-5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shadow-[0_0_16px_rgba(245,158,11,0.4)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Reiniciar</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onTogglePomodoro}
            title={pomodoroCorriendo ? 'Pausar' : 'Iniciar'}
            aria-label={pomodoroCorriendo ? 'Pausar temporizador' : 'Iniciar temporizador'}
            className={`h-9 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              pomodoroCorriendo
                ? 'bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100'
                : 'bg-sky-500 hover:bg-sky-400 text-slate-950'
            }`}
          >
            {pomodoroCorriendo ? (
              <>
                <Pause className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                <span>Pausar</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                <span>Iniciar</span>
              </>
            )}
          </button>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {!tiempoExpirado && (
            <button
              type="button"
              onClick={onResetPomodoro}
              className="h-9 w-9 min-w-0 min-h-0 rounded-xl border border-slate-800/80 bg-[#0D1526] hover:border-sky-500/40 text-slate-400 hover:text-sky-400 flex items-center justify-center transition-colors cursor-pointer"
              title="Reiniciar"
              aria-label="Reiniciar"
            >
              <RotateCcw className="w-4 h-4" strokeWidth={1.75} />
            </button>
          )}

          {/* Popover Duración */}
          <div ref={customPopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setInputMinutosCustom(String(Math.max(1, Math.round(pomodoroTotal / 60))));
                setSonidoPopoverAbierto(false);
                setCustomMinutosAbierto((v) => !v);
              }}
              className={`h-9 w-9 min-w-0 min-h-0 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                customMinutosAbierto
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800/80 bg-[#0D1526] hover:border-sky-500/40 text-slate-400 hover:text-sky-400'
              }`}
              title="Duración"
              aria-label="Duración"
              aria-expanded={customMinutosAbierto}
            >
              <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
            </button>

            <AnimatePresence>
              {customMinutosAbierto && (
                <motion.div
                  key="popover-duracion-cockpit"
                  role="dialog"
                  aria-label="Duración personalizada del temporizador"
                  initial={{ opacity: 0, scale: 0.97, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: DURATION_MICRO, ease: EASE_IOS } }}
                  exit={{ opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.11, ease: EASE_IOS_EXIT } }}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 top-full mt-1.5 w-52 bg-[#0D1526] border border-slate-700/80 rounded-xl p-2.5 shadow-lg z-30 space-y-2 will-change-[transform,opacity]"
                >
                  <div className="grid grid-cols-3 gap-1.5">
                    {PRESETS_DURACION_FOCO.map((mins) => {
                      const activo = pomodoroTotal === mins * 60;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => {
                            onSetPresetPomodoro(mins);
                            setCustomMinutosAbierto(false);
                          }}
                          className={`motion-ios-tactile h-7 min-h-0 px-2 rounded-lg font-mono tabular-nums text-xs border transition-colors cursor-pointer ${
                            activo
                              ? 'bg-sky-500/15 text-sky-300 border-sky-500/50 font-semibold'
                              : 'bg-[#040711]/70 text-slate-300 border-slate-800/80 hover:border-sky-500/40 hover:text-sky-300'
                          }`}
                        >
                          {mins}m
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-800/80">
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={inputMinutosCustom}
                      onChange={(e) => setInputMinutosCustom(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          onAplicarMinutosCustom();
                        }
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setCustomMinutosAbierto(false);
                        }
                      }}
                      autoFocus
                      aria-label="Minutos personalizados"
                      placeholder="min"
                      className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-[#040711]/80 border border-slate-800/80 focus:border-sky-500/50 text-xs font-mono tabular-nums text-slate-100 text-center outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={onAplicarMinutosCustom}
                      className="motion-ios-tactile w-8 h-8 min-w-0 min-h-0 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="Confirmar minutos"
                      aria-label="Confirmar minutos"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Popover Sonido (6 perfiles Web Audio API) */}
          <div ref={sonidoPopoverRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setCustomMinutosAbierto(false);
                setSonidoPopoverAbierto((v) => !v);
              }}
              className={`motion-ios-tactile h-9 w-9 min-w-0 min-h-0 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                sonidoPopoverAbierto
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-slate-800/80 bg-[#0D1526] hover:border-sky-500/40 text-slate-400 hover:text-sky-400'
              }`}
              title={`Sonido: ${PERFILES_ALARMA.find((p) => p.id === perfilAlarma)?.nombre || 'Campana Zen'}`}
              aria-label="Sonido"
              aria-expanded={sonidoPopoverAbierto}
            >
              {perfilAlarma === 'silencio' ? (
                <VolumeX className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <Volume2 className="w-4 h-4" strokeWidth={1.75} />
              )}
            </button>

            <AnimatePresence>
              {sonidoPopoverAbierto && (
                <motion.div
                  key="popover-sonido-cockpit"
                  role="menu"
                  aria-label="Perfiles acústicos de alarma"
                  initial={{ opacity: 0, scale: 0.97, y: -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: DURATION_MICRO, ease: EASE_IOS } }}
                  exit={{ opacity: 0, scale: 0.97, y: -4, transition: { duration: 0.11, ease: EASE_IOS_EXIT } }}
                  style={{ transformOrigin: 'top right' }}
                  className="absolute right-0 top-full mt-1.5 w-52 bg-[#0D1526] border border-slate-700/80 rounded-xl p-1.5 shadow-lg z-30 space-y-0.5 font-sans will-change-[transform,opacity]"
                >
                  {PERFILES_ALARMA.map((perfil) => {
                    const activo = perfilAlarma === perfil.id;
                    return (
                      <button
                        key={perfil.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={activo}
                        onClick={() => {
                          onCambiarPerfilAlarma(perfil.id);
                          if (perfil.id !== 'silencio') {
                            void onReproducirAlarmaFin(perfil.id, 1);
                          } else {
                            onCerrarAudioActivo();
                          }
                        }}
                        className={`motion-ios-tactile w-full px-2.5 py-1.5 rounded-lg text-left flex items-center justify-between gap-2 transition-colors cursor-pointer border ${
                          activo
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                            : 'text-slate-300 hover:bg-slate-800/70 hover:text-slate-100 border-transparent'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{perfil.nombre}</div>
                          <div className="text-[10px] text-slate-400 truncate">{perfil.detalle}</div>
                        </div>
                        {activo && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={2} />}
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </SpotlightCard>
  );
});
CockpitPomodoroCard.displayName = 'CockpitPomodoroCard';

interface CockpitBentoTareasListProps {
  tresTareasClave: DailyScheduleItem[];
  focoDiarioCompletado: boolean;
  itemFocoActivoId: string | null;
  onSeleccionarDetalle: (tarea: DailyScheduleItem) => void;
  onToggle: (item: DailyScheduleItem, e?: React.MouseEvent) => Promise<boolean>;
  onVerAgendaTareas: () => void;
}

/** Lista memoizada de Top 3 Tareas Clave para aislarlas del tick 1s del Pomodoro */
const CockpitBentoTareasList = React.memo<CockpitBentoTareasListProps>(({
  tresTareasClave,
  focoDiarioCompletado,
  itemFocoActivoId,
  onSeleccionarDetalle,
  onToggle,
  onVerAgendaTareas
}) => {
  return (
    <div className="space-y-2">
      {tresTareasClave.length === 0 ? (
        focoDiarioCompletado ? (
          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-950/20 border border-emerald-500/30">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
              <span className="text-xs font-medium text-emerald-200 truncate">
                Foco diario completado
              </span>
            </div>
            <button
              type="button"
              onClick={onVerAgendaTareas}
              className="text-[11px] font-mono text-sky-300 hover:text-sky-200 px-2 py-1 rounded-lg hover:bg-sky-500/10 transition-colors cursor-pointer shrink-0"
            >
              Ver Agenda
            </button>
          </div>
        ) : (
          <div className="text-center py-3 text-xs text-slate-400 font-mono">
            Sin tareas prioritarias para hoy
          </div>
        )
      ) : (
        tresTareasClave.map((tarea) => {
          const wbs = obtenerIdentificadoresWbs(tarea);
          const esEnFoco =
            !tarea.completado &&
            (itemFocoActivoId === tarea.id || tarea.estadoRitmo === 'FOCUS_ACTUAL');

          return (
            <div
              key={tarea.id}
              onClick={() => onSeleccionarDetalle(tarea)}
              className={`group flex items-start justify-between gap-2 p-3.5 rounded-xl bg-[#0D1526]/90 border transition-colors cursor-pointer ${
                tarea.completado
                  ? 'border-slate-800/40 opacity-50'
                  : esEnFoco
                  ? 'border-sky-500/60 ring-1 ring-sky-500/20'
                  : 'border-slate-800/80 hover:border-sky-500/40'
              }`}
              title="Clic para ver detalle de la tarea"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void onToggle(tarea, e);
                  }}
                  title={tarea.completado ? 'Reabrir tarea' : 'Completar tarea'}
                  aria-label={
                    tarea.completado
                      ? `Desmarcar ${tarea.titulo}`
                      : `Completar ${tarea.titulo}`
                  }
                  className="motion-ios-tactile min-w-[36px] min-h-[36px] w-9 h-9 -ml-1.5 -mt-1 flex items-center justify-center rounded-lg hover:bg-slate-800/50 transition-colors cursor-pointer shrink-0"
                >
                  <motion.span
                    key={tarea.completado ? 'done' : 'todo'}
                    initial={{ scale: 0.85, opacity: 0.75 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={SPRING_IOS_TIGHT}
                    className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                      tarea.completado
                        ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                        : 'bg-slate-900/90 border-slate-600 group-hover:border-sky-400 text-transparent'
                    }`}
                  >
                    <Check className="w-3 h-3" strokeWidth={2.5} />
                  </motion.span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-mono text-slate-400 truncate mb-0.5">
                    {wbs.textoLinea}
                  </div>
                  <div
                    className={`text-xs truncate transition-colors ${
                      tarea.completado
                        ? 'line-through text-slate-500'
                        : 'text-slate-100 group-hover:text-white font-semibold'
                    }`}
                  >
                    {tarea.titulo}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {tarea.horaInicio || 'Hoy'}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-sky-400 transition-colors" />
              </div>
            </div>
          );
        })
      )}
    </div>
  );
});
CockpitBentoTareasList.displayName = 'CockpitBentoTareasList';

interface CockpitBentoHabitosCardProps {
  habitosHoy: DailyScheduleItem[];
  completadosHabitos: number;
  totalHabitos: number;
  colorRitmo: string;
  porcentajeRitmo: number;
  onToggle: (item: DailyScheduleItem, e?: React.MouseEvent) => Promise<boolean>;
  onVerMasHabitos: () => void;
  onEditarHabito?: (item: DailyScheduleItem) => void;
}

/** Cuadrícula memoizada de Hábitos Personales aislada del tick 1s del Pomodoro */
const CockpitBentoHabitosCard = React.memo<CockpitBentoHabitosCardProps>(({
  habitosHoy,
  completadosHabitos,
  totalHabitos,
  colorRitmo,
  porcentajeRitmo,
  onToggle,
  onVerMasHabitos,
  onEditarHabito
}) => {
  const habitosOcultosCount = Math.max(0, habitosHoy.length - 8);

  return (
    <div className="rounded-xl p-3.5 bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors">
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
          Hábitos Personales
        </span>
        <div className="flex items-center gap-1.5">
          {habitosOcultosCount > 0 && (
            <button
              type="button"
              onClick={onVerMasHabitos}
              className="motion-ios-tactile px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 transition-colors cursor-pointer"
              title={`Ver los ${habitosHoy.length} hábitos de hoy en Agenda`}
            >
              +{habitosOcultosCount} más
            </button>
          )}
          <span className="px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-bold bg-slate-900 text-slate-100 border border-slate-800">
            {completadosHabitos}/{totalHabitos}
          </span>
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-bold border ${colorRitmo}`}>
            {porcentajeRitmo}%
          </span>
        </div>
      </div>

      {/* Layout Cuadrícula Compacta 2 columnas */}
      {habitosHoy.length === 0 ? (
        <div className="text-center w-full py-3 text-xs text-slate-400 font-mono">
          No hay hábitos configurados para hoy
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {habitosHoy.slice(0, 8).map((habito) => {
            const estaCompletado = habito.completado;
            return (
              <div
                key={habito.id}
                role="button"
                tabIndex={0}
                onClick={() => void onToggle(habito)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    void onToggle(habito);
                  }
                }}
                title={`${habito.codigoLegado} · ${habito.titulo}`}
                className={`motion-ios-tactile p-3 rounded-xl text-left transition-colors cursor-pointer flex flex-col justify-between border ${
                  estaCompletado
                    ? 'bg-sky-950/25 border-sky-500/40'
                    : 'bg-[#0D1526]/90 border-slate-800/80 hover:border-sky-500/40'
                }`}
              >
                <div className="flex items-center justify-between w-full mb-1.5 gap-1">
                  <span className="text-[11px] font-mono text-slate-400 truncate">
                    {habito.codigoLegado}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    {onEditarHabito && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditarHabito(habito);
                        }}
                        className="w-5 h-5 rounded flex items-center justify-center text-slate-500 hover:text-sky-300 hover:bg-slate-800/80 transition-colors cursor-pointer"
                        title={`Editar ${habito.titulo}`}
                        aria-label={`Editar ${habito.titulo}`}
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    )}
                    <motion.span
                      key={estaCompletado ? 'done' : 'todo'}
                      initial={{ scale: 0.85, opacity: 0.75 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={SPRING_IOS_TIGHT}
                      className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                        estaCompletado
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                          : 'border-slate-700 bg-slate-950/60 text-transparent'
                      }`}
                    >
                      <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                    </motion.span>
                  </div>
                </div>
                <span
                  className={`text-xs font-medium leading-tight line-clamp-2 transition-colors ${
                    estaCompletado ? 'line-through text-slate-400' : 'text-slate-100'
                  }`}
                >
                  {habito.titulo}
                </span>
                {habito.horaInicio && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 mt-1.5">
                    {habito.horaInicio}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
CockpitBentoHabitosCard.displayName = 'CockpitBentoHabitosCard';

interface CockpitInternalErrorBoundaryProps {
  children: React.ReactNode;
}

interface CockpitInternalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class CockpitInternalErrorBoundary extends React.Component<
  CockpitInternalErrorBoundaryProps,
  CockpitInternalErrorBoundaryState
> {
  constructor(props: CockpitInternalErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): CockpitInternalErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[DailyCockpit ErrorBoundary]', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full min-h-[380px] flex flex-col items-center justify-center p-6 bg-[#0B132B]/95 border border-slate-700/60 rounded-2xl text-slate-100 select-none shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-400 mb-3">
            <Gauge className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <h4 className="text-sm font-bold font-mono uppercase text-rose-300 mb-1">
            Cockpit en Recuperación
          </h4>
          <p className="text-xs text-slate-400 text-center max-w-xs mb-3">
            Se aisló una excepción de datos. Los registros locales permanecen seguros.
          </p>
          <pre className="p-2.5 rounded-lg bg-black/60 border border-rose-500/20 text-[10px] font-mono text-rose-300 max-w-full overflow-auto mb-4">
            {this.state.error?.message || 'Error de datos'}
          </pre>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-3.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 text-xs font-bold transition-colors duration-150 cursor-pointer"
          >
            Reconectar Cockpit
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface DailyCockpitProps {
  modoForzadoDesacoplado?: boolean;
  onCerrarDesacoplado?: () => void;
  onAbrirAsistenteIa?: () => void;
}

export const DailyCockpit: React.FC<DailyCockpitProps> = ({
  modoForzadoDesacoplado = false,
  onCerrarDesacoplado,
  onAbrirAsistenteIa
}) => {
  // Distinción explícita entre Electron nativo y Mini-App Móvil Standalone (?mode=hud) (REQ-COCKPIT-02)
  const esElectronNativo = typeof window !== 'undefined' && (
    (window as WindowConWidgetYPiP).IS_DESKTOP_WIDGET === true ||
    Boolean(window.desktopWidget?.isNative) ||
    new URLSearchParams(window.location.search).get('widget') === 'desktop' ||
    new URLSearchParams(window.location.hash.replace(/^#/, '')).get('widget') === 'desktop'
  );
  const esMiniAppMovilHud = modoForzadoDesacoplado && !esElectronNativo;

  // FIX-COCKPIT-NATIVE-SIGNAL-RESTORE-119: Reconocimiento dual de entorno nativo Electron
  const esWidgetNativo = typeof window !== 'undefined' && (
    esElectronNativo ||
    new URLSearchParams(window.location.search).get('mode') === 'hud' ||
    new URLSearchParams(window.location.hash.replace(/^#/, '')).get('mode') === 'hud'
  );

  // Estado de visibilidad y factor de forma (REQ-DESKTOP-05)
  // En modo widget nativo arranca en reposo (340x58) salvo que se pase ?state=open
  const [cockpitAbierto, setCockpitAbierto] = useState(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const getParam = (k: string) => searchParams.get(k) || hashParams.get(k);

      if (getParam('state') === 'open') return true;
      if (getParam('state') === 'rest') return false;
      if ((window as WindowConWidgetYPiP).IS_DESKTOP_WIDGET === true || getParam('widget') === 'desktop') {
        return false; // Inicia discretamente como cápsula flotante compacta
      }
      if (getParam('mode') === 'hud') {
        return true;
      }
    }
    return modoForzadoDesacoplado;
  });

  // Coordinación inicial y reactiva de dimensiones con Electron
  useEffect(() => {
    if (esWidgetNativo && typeof window !== 'undefined' && window.desktopWidget) {
      if (cockpitAbierto) {
        window.desktopWidget.expand();
      } else {
        window.desktopWidget.collapse();
      }
    }
  }, [esWidgetNativo, cockpitAbierto]);

  // Pestaña activa del Dock desplegado: 'BENTO' vs 'AGENDA'
  const [tabDock, setTabDock] = useState<'BENTO' | 'AGENDA'>('BENTO');
  const prefersReducedMotion = useReducedMotion();
  const [replegandoDock, setReplegandoDock] = useState(false);
  const collapseMorphTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (collapseMorphTimerRef.current !== null) {
        clearTimeout(collapseMorphTimerRef.current);
        collapseMorphTimerRef.current = null;
      }
    };
  }, []);

  // Expansión con sincronización de ventana nativa de Electron si aplica en modo HUD
  const handleAbrirCockpit = () => {
    if (replegandoDock) return;
    if (esWidgetNativo && typeof window !== 'undefined' && window.desktopWidget) {
      window.desktopWidget.expand();
    }
    setCockpitAbierto(true);
  };

  // Contracción con morph GPU-only en Electron (sin parpadeo DWM) y cierre inmediato en web/reduced-motion
  const handleContraerCockpit = () => {
    if (replegandoDock) return;
    const tieneBridgeElectron = esElectronNativo && typeof window !== 'undefined' && Boolean(window.desktopWidget);
    if (debeAplicarMorphElectron(tieneBridgeElectron, prefersReducedMotion)) {
      setReplegandoDock(true);
      if (collapseMorphTimerRef.current !== null) {
        clearTimeout(collapseMorphTimerRef.current);
      }
      collapseMorphTimerRef.current = setTimeout(() => {
        collapseMorphTimerRef.current = null;
        window.desktopWidget?.collapse();
        setCockpitAbierto(false);
        setReplegandoDock(false);
      }, ELECTRON_COLLAPSE_MORPH_MS);
      return;
    }

    if (esWidgetNativo && typeof window !== 'undefined' && window.desktopWidget) {
      window.desktopWidget.collapse();
    }
    setCockpitAbierto(false);
  };

  // Posición libre de la cápsula en modo web persistida en localStorage
  const [posicionWeb, setPosicionWeb] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window !== 'undefined') {
      const x = localStorage.getItem('pmo_cockpit_pos_x');
      const y = localStorage.getItem('pmo_cockpit_pos_y');
      if (x !== null && y !== null) {
        const parsedX = parseFloat(x);
        const parsedY = parseFloat(y);
        if (!isNaN(parsedX) && !isNaN(parsedY)) {
          const maxX = Math.max(10, window.innerWidth - 180);
          const maxY = Math.max(10, window.innerHeight - 60);
          return {
            x: Math.min(Math.max(10, parsedX), maxX),
            y: Math.min(Math.max(10, parsedY), maxY)
          };
        }
      }
    }
    return null;
  });

  const arrastreRef = useRef<{
    iniciado: boolean;
    startX: number;
    startY: number;
    elemStartX: number;
    elemStartY: number;
    haMovido: boolean;
  }>({
    iniciado: false,
    startX: 0,
    startY: 0,
    elemStartX: 0,
    elemStartY: 0,
    haMovido: false
  });

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button, [data-no-drag]')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    arrastreRef.current = {
      iniciado: true,
      startX: e.clientX,
      startY: e.clientY,
      elemStartX: rect.left,
      elemStartY: rect.top,
      haMovido: false
    };

    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!arrastreRef.current.iniciado) return;
    const dx = e.clientX - arrastreRef.current.startX;
    const dy = e.clientY - arrastreRef.current.startY;

    if (!arrastreRef.current.haMovido && Math.sqrt(dx * dx + dy * dy) > 4) {
      arrastreRef.current.haMovido = true;
    }

    if (arrastreRef.current.haMovido) {
      const nuevoX = Math.min(
        Math.max(10, arrastreRef.current.elemStartX + dx),
        window.innerWidth - 180
      );
      const nuevoY = Math.min(
        Math.max(10, arrastreRef.current.elemStartY + dy),
        window.innerHeight - 60
      );
      setPosicionWeb({ x: nuevoX, y: nuevoY });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!arrastreRef.current.iniciado) return;
    const { haMovido } = arrastreRef.current;
    arrastreRef.current.iniciado = false;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignorar si ya fue liberado
    }

    if (haMovido) {
      if (posicionWeb) {
        localStorage.setItem('pmo_cockpit_pos_x', String(posicionWeb.x));
        localStorage.setItem('pmo_cockpit_pos_y', String(posicionWeb.y));
      }
    } else {
      if (pipWindow) {
        pipWindow.focus();
      } else {
        handleAbrirCockpit();
      }
    }
  };

  // Estado reactivo de sincronización en Header del Cockpit (REQ-PERF-COCKPIT-F2)
  const [estadoSync, setEstadoSync] = useState<SyncState>(() => syncManager.getStatus());
  const [sincronizandoManual, setSincronizandoManual] = useState(false);

  useEffect(() => {
    return syncManager.subscribe((nuevoEstado) => setEstadoSync(nuevoEstado));
  }, []);

  const handleSincronizarManual = useCallback(async () => {
    if (sincronizandoManual) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      mostrarToastCobalt('Sin conexión a internet. Tus cambios siguen seguros localmente.', 'warning');
      return;
    }
    setSincronizandoManual(true);
    try {
      await syncManager.sincronizarTodo();
      mostrarToastCobalt('Sincronización completada.', 'success', 2000);
    } catch (err) {
      console.warn('[DailyCockpit] Error en sincronización manual:', err);
      mostrarToastCobalt('No se pudo completar la sincronización.', 'error');
    } finally {
      setSincronizandoManual(false);
    }
  }, [sincronizandoManual]);

  // Detección de coexistencia exclusiva y sincronización de puente local
  const [hayWidgetDeEscritorioActivo, setHayWidgetDeEscritorioActivo] = useState(false);

  useEffect(() => {
    // Si estamos dentro del widget nativo de Electron, NUNCA ocultarse
    if (esWidgetNativo) {
      setHayWidgetDeEscritorioActivo(false);
      // Al montar o al recibir foco en el widget nativo, cargar el snapshot más reciente del puente local
      syncManager.cargarSnapshotDesdePuenteLocal().catch(() => {});
      const handleFocus = () => {
        if (huboMutacionLocalCockpitReciente(5000)) return;
        syncManager.cargarSnapshotDesdePuenteLocal().catch(() => {});
      };
      window.addEventListener('focus', handleFocus);
      return () => window.removeEventListener('focus', handleFocus);
    }

    if (modoForzadoDesacoplado) return;

    if (!esEntornoEscritorioLocal()) {
      setHayWidgetDeEscritorioActivo(false);
      return;
    }

    let cancelado = false;
    let fallosConsecutivos = 0;
    let enVuelo = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;

    const cancelarTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const programarSiguiente = () => {
      cancelarTimer();
      if (cancelado) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      const esperaMs = calcularIntervaloPollingLocalMs(fallosConsecutivos);
      timerId = setTimeout(() => {
        timerId = null;
        void pingLoopbackDesktop();
      }, esperaMs);
    };

    const pingLoopbackDesktop = async () => {
      if (cancelado || enVuelo) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }

      enVuelo = true;
      const controller = new AbortController();
      activeController = controller;
      const timeoutId = setTimeout(() => controller.abort(), 300);

      try {
        const res = await fetch('http://127.0.0.1:48123/status', {
          mode: 'cors',
          cache: 'no-store',
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (!cancelado) {
          if (res.ok) {
            const data = await res.json();
            if (data.desktopWidgetAlive) {
              fallosConsecutivos = 0;
              setHayWidgetDeEscritorioActivo(true);
              return;
            }
          }
          fallosConsecutivos = Math.min(fallosConsecutivos + 1, 10);
          setHayWidgetDeEscritorioActivo(false);
        }
      } catch {
        clearTimeout(timeoutId);
        if (!cancelado) {
          fallosConsecutivos = Math.min(fallosConsecutivos + 1, 10);
          setHayWidgetDeEscritorioActivo(false);
        }
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
        enVuelo = false;
        programarSiguiente();
      }
    };

    const reanudarConReset = () => {
      if (cancelado) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        cancelarTimer();
        return;
      }
      fallosConsecutivos = 0;
      cancelarTimer();
      void pingLoopbackDesktop();
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        cancelarTimer();
        return;
      }
      reanudarConReset();
    };

    // Ping inmediato al montar (solo si la pestaña está visible) y backoff adaptativo
    void pingLoopbackDesktop();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    window.addEventListener('focus', reanudarConReset);

    return () => {
      cancelado = true;
      cancelarTimer();
      if (activeController) {
        activeController.abort();
        activeController = null;
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      window.removeEventListener('focus', reanudarConReset);
    };
  }, [esWidgetNativo, modoForzadoDesacoplado]);

  const [horizonte, setHorizonte] = useState<HorizonteAgenda>('HOY');
  const [modoVista, setModoVista] = useState<'RIEL' | 'CHECKLIST'>('CHECKLIST');
  const [filtroTipo, setFiltroTipo] = useState<'TODOS' | 'TAREAS' | 'HABITOS' | 'VENCIDAS' | 'FINANZAS'>('TODOS');

  // Referencia para anclaje y auto-scroll centrado en el slot horario en curso
  const slotActualRef = useRef<HTMLDivElement | null>(null);

  // Estado de ventana Picture-in-Picture nativa
  const [pipWindow, setPipWindow] = useState<Window | null>(null);

  // Hook unificado de datos y ritmo
  const { items, metricas, horaActual, fechaActual, toggleCompletar, cargando } = useDailySchedule(horizonte);

  // Auto-scroll centrado en el slot actual cuando se visualiza el Riel Horario en HOY
  useEffect(() => {
    if (cockpitAbierto && modoVista === 'RIEL' && horizonte === 'HOY' && !cargando) {
      const timer = setTimeout(() => {
        slotActualRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [cockpitAbierto, modoVista, horizonte, cargando]);

  // Filtrado de items según filtro secundario con optional chaining defensivo
  const itemsFiltrados = useMemo(() => {
    return (items || []).filter((item) => {
      if (!item) return false;
      if (filtroTipo === 'TODOS') return true;
      if (filtroTipo === 'TAREAS') return item.tipo === 'TAREA';
      if (filtroTipo === 'HABITOS') return item.tipo === 'HABITO';
      if (filtroTipo === 'FINANZAS') return item.tipo === 'GASTO' || item.tipo === 'INGRESO' || item.tipo === 'CUOTA';
      if (filtroTipo === 'VENCIDAS') return item.estadoRitmo === 'VENCIDO_PASADO' && !item.completado;
      return true;
    });
  }, [items, filtroTipo]);

  // Top 3 Tareas Clave Inteligente para Bento Card Focus (REQ-COCKPIT-01)
  const todasTareasHoy = useMemo(() => {
    return (items || []).filter((i) => i && i.tipo === 'TAREA');
  }, [items]);
  const todasTareasPendientesHoy = useMemo(
    () => todasTareasHoy.filter((t) => !t.completado),
    [todasTareasHoy]
  );
  const tresTareasClave = useMemo(
    () => seleccionarTop3FocoDiario(todasTareasHoy),
    [todasTareasHoy]
  );
  const tareasOcultasCount = Math.max(0, todasTareasPendientesHoy.length - tresTareasClave.length);
  const focoDiarioCompletado = todasTareasHoy.length > 0 && todasTareasPendientesHoy.length === 0;

  // Selector de día para Riel Horario 24H en horizonte SEMANA + inspección segura de bloques (REQ-COCKPIT-01)
  const [fechaRielSemana, setFechaRielSemana] = useState<string>(fechaActual);
  const [bloqueInspeccionadoId, setBloqueInspeccionadoId] = useState<string | null>(null);

  // Estados de edición completa y reprogramación rápida sin salir del HUD (REQ-COCKPIT-02)
  const [tareaEditarId, setTareaEditarId] = useState<string | null>(null);
  const [actividadEditarModal, setActividadEditarModal] = useState<ActividadPersonal | null>(null);
  const [reprogramandoBloque, setReprogramandoBloque] = useState<boolean>(false);

  const esItemReprogramableExpress = useCallback((item: DailyScheduleItem | null | undefined): boolean => {
    if (!item || esEventoTarjetaSintetico(item)) return false;
    if (item.tipo === 'TAREA') return true;
    if (item.tipo === 'HABITO') {
      const rawAct = item.raw as ActividadPersonal | undefined;
      return (
        rawAct?.tipo_compromiso === 'PUNTUAL' ||
        !rawAct?.frecuencia_ciclo ||
        rawAct.frecuencia_ciclo === 'NINGUNA'
      );
    }
    return false;
  }, []);

  const handleAbrirEditarTarea = useCallback((item: DailyScheduleItem) => {
    setTareaEditarId(item.id);
    setModalTareaFlowAbierto(true);
  }, []);

  const handleAbrirEditarActividad = useCallback(async (item: DailyScheduleItem) => {
    try {
      const registroDb = await db.actividades_personales.get(item.id);
      const actividadObjetivo = registroDb ?? (item.raw as ActividadPersonal | undefined) ?? null;
      if (actividadObjetivo) {
        setActividadEditarModal(actividadObjetivo);
      }
    } catch {
      const fallbackAct = (item.raw as ActividadPersonal | undefined) ?? null;
      if (fallbackAct) setActividadEditarModal(fallbackAct);
    }
  }, []);

  const handleReprogramarRapido = useCallback(
    async (item: DailyScheduleItem, modo: ModoReprogramacionRapida) => {
      if (reprogramandoBloque || !esItemReprogramableExpress(item)) return;
      setReprogramandoBloque(true);
      try {
        const { fecha: nuevaFecha, horaInicio: nuevaHora } = calcularReprogramacionRapida(
          item.fecha || fechaActual,
          item.horaInicio,
          modo
        );

        if (item.tipo === 'TAREA') {
          await actualizarTarea(item.id, {
            fecha_programada: nuevaFecha,
            hora_inicio: nuevaHora
          });
          marcarMutacionLocalCockpit();
        } else if (item.tipo === 'HABITO') {
          await db.actividades_personales.update(item.id, {
            fecha_programada: nuevaFecha,
            hora_inicio: nuevaHora,
            updated_at: new Date().toISOString(),
            sync_status: 'pending'
          });
          marcarMutacionLocalCockpit();
          syncManager.syncPendingRecords().catch(() => {});
          syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
        }

        triggerHaptic('selection');
        const etiquetaDestino = modo === 'MANANA' ? `mañana ${nuevaHora}` : `${nuevaFecha} · ${nuevaHora}`;
        mostrarToastCobalt(`Reprogramado para ${etiquetaDestino}`, 'success');
        setBloqueInspeccionadoId(null);
      } catch (err) {
        console.error('[DailyCockpit] Error en reprogramación rápida:', err);
        mostrarToastCobalt('No se pudo reprogramar el bloque', 'error');
      } finally {
        setReprogramandoBloque(false);
      }
    },
    [reprogramandoBloque, esItemReprogramableExpress, fechaActual]
  );

  const diasRielSemana = useMemo(
    () => obtenerDiasRielSemana(itemsFiltrados, fechaActual),
    [itemsFiltrados, fechaActual]
  );

  useEffect(() => {
    if (horizonte === 'SEMANA' && !diasRielSemana.some((d) => d.fecha === fechaRielSemana)) {
      setFechaRielSemana(fechaActual);
    }
  }, [horizonte, diasRielSemana, fechaRielSemana, fechaActual]);

  const bloqueInspeccionado = useMemo(() => {
    if (!bloqueInspeccionadoId) return null;
    return itemsFiltrados.find((i) => i.id === bloqueInspeccionadoId) || null;
  }, [bloqueInspeccionadoId, itemsFiltrados]);

  const handleVerMasTareas = useCallback(() => {
    setFiltroTipo('TAREAS');
    setTabDock('AGENDA');
  }, []);

  const handleVerMasHabitos = useCallback(() => {
    setFiltroTipo('HABITOS');
    setTabDock('AGENDA');
  }, []);

  const handleAbrirPortalWeb = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.open(PORTAL_WEB_URL, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const handleAbrirEnPortalConDeepLink = useCallback(
    (item: DailyScheduleItem) => {
      if (typeof window === 'undefined') return;
      const base = esMiniAppMovilHud ? window.location.origin : PORTAL_WEB_URL;
      const esTc = esEventoTarjetaSintetico(item);
      const tipoDestino: TipoDeepLinkPortal = esTc
        ? 'CALENDARIO'
        : item.tipo === 'TAREA' ||
          item.tipo === 'HABITO' ||
          item.tipo === 'GASTO' ||
          item.tipo === 'INGRESO' ||
          item.tipo === 'CUOTA'
        ? item.tipo
        : 'CALENDARIO';

      const url = construirUrlDeepLinkPortal(base, {
        tipo: tipoDestino,
        codigo: esTc ? undefined : item.codigoLegado || item.id,
        fecha: tipoDestino === 'CALENDARIO' ? item.fecha || fechaActual : undefined
      });

      if (esMiniAppMovilHud) {
        window.location.assign(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    [esMiniAppMovilHud, fechaActual]
  );

  // Radar de sobrecarga diaria y alerta proactiva <= 15m (REQ-COCKPIT-05)
  const [radarSobrecargaAbierto, setRadarSobrecargaAbierto] = useState(false);

  const minutosActuales = useMemo(() => {
    const match = /^(\d{1,2}):(\d{2})$/.exec((horaActual || '').trim());
    if (match) {
      return (parseInt(match[1], 10) || 0) * 60 + (parseInt(match[2], 10) || 0);
    }
    const ahora = new Date();
    return ahora.getHours() * 60 + ahora.getMinutes();
  }, [horaActual]);

  const itemsHoyOperativos = useMemo(() => {
    if (horizonte === 'HOY') return items || [];
    return (items || []).filter((i) => i && i.fecha === fechaActual);
  }, [items, horizonte, fechaActual]);

  // REQ-SUENO-04: Lectura reactiva del plan de sueño y registros del rango [hoy .. hoy+8]
  const finSuenoCockpitIso = useMemo(() => desplazarFechaIso(fechaActual, 8), [fechaActual]);

  const configSuenoCockpitRaw = useLiveQuery(
    async () =>
      db.configuracion_usuario
        ? await db.configuracion_usuario.get(SUENO_CONFIG_KEY).catch(() => undefined)
        : undefined,
    []
  );

  const registrosSuenoCockpit = useLiveQuery(
    async () =>
      db.registros_sueno
        ? await db.registros_sueno
            .where('fecha_clave')
            .between(fechaActual, finSuenoCockpitIso, true, true)
            .toArray()
            .catch(() => [])
        : [],
    [fechaActual, finSuenoCockpitIso],
    []
  );

  const planSuenoConfig = useMemo<PlanSuenoConfig>(
    () => normalizarPlanSuenoConfig(configSuenoCockpitRaw?.valor),
    [configSuenoCockpitRaw?.valor]
  );

  const mapaRegistrosSueno = useMemo(
    () => resolverRegistroEfectivoPorFecha(registrosSuenoCockpit || []),
    [registrosSuenoCockpit]
  );

  const fechaMananaIso = useMemo(() => desplazarFechaIso(fechaActual, 1), [fechaActual]);
  const registroSuenoHoy = mapaRegistrosSueno.get(fechaActual) ?? null;
  const registroSuenoManana = mapaRegistrosSueno.get(fechaMananaIso) ?? null;

  const finJornadaDecimal = useMemo(
    () => obtenerFinJornadaConWindDownDecimal(fechaActual, planSuenoConfig, registroSuenoManana),
    [fechaActual, planSuenoConfig, registroSuenoManana]
  );

  const estadoWindDown = useMemo(
    () =>
      evaluarEstadoWindDown(
        minutosActuales,
        fechaActual,
        planSuenoConfig,
        registroSuenoHoy,
        registroSuenoManana
      ),
    [minutosActuales, fechaActual, planSuenoConfig, registroSuenoHoy, registroSuenoManana]
  );

  const fechaRielActiva = useMemo(() => {
    if (horizonte === 'MANANA') return fechaMananaIso;
    if (horizonte === 'SEMANA') return fechaRielSemana;
    return fechaActual;
  }, [horizonte, fechaActual, fechaMananaIso, fechaRielSemana]);

  const franjasSuenoRiel = useMemo(() => {
    const mapa = construirFranjasSuenoCalendario(
      [fechaRielActiva],
      mapaRegistrosSueno,
      planSuenoConfig
    );
    return mapa[fechaRielActiva] ?? [];
  }, [fechaRielActiva, mapaRegistrosSueno, planSuenoConfig]);

  const siestasRiel = useMemo(() => {
    const reg = mapaRegistrosSueno.get(fechaRielActiva);
    return Array.isArray(reg?.siestas_json) ? reg.siestas_json : [];
  }, [fechaRielActiva, mapaRegistrosSueno]);

  const cargaDiaria = useMemo(
    () => evaluarCargaDiariaCockpit(itemsHoyOperativos, minutosActuales, finJornadaDecimal),
    [itemsHoyOperativos, minutosActuales, finJornadaDecimal]
  );

  const alerta15m = useMemo(
    () => detectarProximoEventoCritico15m(itemsHoyOperativos, minutosActuales),
    [itemsHoyOperativos, minutosActuales]
  );

  // Elementos pendientes elegibles para ejecución en Bloque de Modo Foco (Tareas + Hábitos de hoy)
  const pendientesFoco = useMemo(() => {
    return (items || []).filter(
      (i): i is DailyScheduleItem =>
        Boolean(i && !i.completado && (i.tipo === 'TAREA' || i.tipo === 'HABITO'))
    );
  }, [items]);

  // Sesión libre por defecto: solo resuelve tarea/hábito vinculado cuando tareaFocoId está definido (REQ-UI-33-V2 Paso 2)
  const [tareaFocoId, setTareaFocoId] = useState<string | null>(null);
  const itemFocoActivo = useMemo(() => {
    if (!tareaFocoId) return null;
    return pendientesFoco.find((i) => i.id === tareaFocoId) || null;
  }, [tareaFocoId, pendientesFoco]);

  // Motor Pomodoro 2.0, Web Audio API y Bus HUD desacoplados en hook canónico (REQ-COCKPIT-04)
  const {
    pomodoroSegundos,
    pomodoroTotal,
    pomodoroCorriendo,
    tiempoExpirado,
    tiempoPomodoroStr,
    pctPomodoro,
    faseActual,
    ciclosCompletados,
    ciclosAutomaticos,
    perfilAlarma,
    metricasFocoHoy,
    customMinutosAbierto,
    setCustomMinutosAbierto,
    inputMinutosCustom,
    setInputMinutosCustom,
    customPopoverRef,
    sonidoPopoverAbierto,
    setSonidoPopoverAbierto,
    sonidoPopoverRef,
    handleTogglePomodoro,
    handleResetPomodoro,
    handleSetPresetPomodoro,
    handleAplicarMinutosCustom,
    handleCambiarPerfilAlarma,
    handleToggleCiclosAutomaticos,
    saltarFase,
    reproducirAlarmaFin,
    cerrarAudioActivo
  } = useCockpitPomodoro({
    esWidgetNativo,
    itemFocoActivo,
    pipWindow,
    onSincronizarItemFocoRemoto: setTareaFocoId
  });

  const handleVincularTareaFoco = () => {
    const candidata =
      pendientesFoco.find((i) => i.tipo === 'TAREA') ||
      metricas?.itemEnFocus ||
      metricas?.siguienteItem ||
      pendientesFoco[0] ||
      null;
    if (candidata) {
      setTareaFocoId(candidata.id);
    }
  };

  const handleCambiarTareaFoco = () => {
    const siguiente = resolverSiguienteTareaFoco(pendientesFoco, itemFocoActivo?.id ?? null);
    if (siguiente) {
      setTareaFocoId(siguiente.id);
    }
  };

  // Métricas diarias consolidadas de ejecución y foco (REQ-UI-33 Paso 2)
  const completadasDia = metricas?.completadasTotal ?? 0;
  const totalDia = metricas?.totalItems ?? 0;
  const porcentajeCompletadoDia =
    metricas?.porcentajeTotal ?? (totalDia > 0 ? Math.round((completadasDia / totalDia) * 100) : 0);
  const minutosFocoEnCurso =
    faseActual === 'TRABAJO' && pomodoroTotal > pomodoroSegundos
      ? Math.floor((pomodoroTotal - pomodoroSegundos) / 60)
      : 0;
  const tiempoInvertidoMin = metricasFocoHoy.minutos + minutosFocoEnCurso;

  // Estado para Detalle Expandible de Tareas Clave (REQ-DESKTOP-13 Paso 2)
  const [tareaDetalleSeleccionada, setTareaDetalleSeleccionada] = useState<DailyScheduleItem | null>(null);
  const tareaDetalleActualizada = useMemo(() => {
    if (!tareaDetalleSeleccionada) return null;
    return (items || []).find((i) => i.id === tareaDetalleSeleccionada.id) || tareaDetalleSeleccionada;
  }, [items, tareaDetalleSeleccionada]);

  // Hábitos de Hoy para Bento Card Radar (REQ-DESKTOP-05)
  const habitosHoy = useMemo(() => {
    return (items || []).filter((i) => i && i.tipo === 'HABITO');
  }, [items]);
  const completadosHabitos = useMemo(() => habitosHoy.filter((h) => h.completado).length, [habitosHoy]);
  const totalHabitos = habitosHoy.length;

  // Completar rápido con aislamiento de propagación, guard anti doble-clic y guard de mora (REQ-FIX-COCKPIT-CHECK-F1)
  const [itemMoraModal, setItemMoraModal] = useState<DailyScheduleItem | null>(null);
  const toggleInFlightRef = useRef<Set<string>>(new Set());

  const handleToggle = useCallback(async (item: DailyScheduleItem, e?: React.MouseEvent): Promise<boolean> => {
    if (e) {
      e.stopPropagation();
    }
    const lockKey = item.id;
    if (toggleInFlightRef.current.has(lockKey)) return false;

    if (item.tipo === 'HABITO' && !item.completado) {
      const act = item.raw as ActividadPersonal;
      const fProg = (act?.fecha_programada || item.fecha || '').split(/[\sT]/)[0];
      const tieneRecurrencia = Boolean(
        (act?.frecuencia_ciclo && act.frecuencia_ciclo !== 'NINGUNA') ||
        (act?.regla_repeticion && act.regla_repeticion.trim() !== '') ||
        act?.tipo_compromiso === 'HABITUAL'
      );
      if (tieneRecurrencia && fProg && fProg < fechaActual) {
        setItemMoraModal(item);
        return false;
      }
    }

    toggleInFlightRef.current.add(lockKey);
    try {
      const res = await toggleCompletar(item);
      return res.ok;
    } catch (err) {
      console.error('[DailyCockpit] Error en handleToggle:', err);
      mostrarToastCobalt('No se pudo actualizar el estado. Intenta de nuevo.', 'error');
      return false;
    } finally {
      toggleInFlightRef.current.delete(lockKey);
    }
  }, [fechaActual, toggleCompletar]);

  const handleCompletarItemFoco = useCallback(
    (item: DailyScheduleItem, e: React.MouseEvent) => {
      e.stopPropagation();
      void handleToggle(item, e).then((completado) => {
        if (completado) setTareaFocoId(null);
      });
    },
    [handleToggle]
  );

  const handleDesvincularTareaFoco = useCallback(() => {
    setTareaFocoId(null);
  }, []);

  const handleConfirmarModoMoraCockpit = async (modo: ModoResolucionMora) => {
    if (!itemMoraModal) return;
    const it = itemMoraModal;
    setItemMoraModal(null);
    if (toggleInFlightRef.current.has(it.id)) return;
    toggleInFlightRef.current.add(it.id);
    try {
      await toggleCompletar(it, modo);
    } catch (err) {
      console.error('[DailyCockpit] Error al resolver mora de hábito:', err);
      mostrarToastCobalt('No se pudo completar el hábito en mora.', 'error');
    } finally {
      toggleInFlightRef.current.delete(it.id);
    }
  };

  // Quick-Add Universal 5 Entidades (Tarea / Actividad / Nota / Gasto / Idea) + Dictado por Voz (REQ-COCKPIT-03)
  const [quickAddTareaAbierto, setQuickAddTareaAbierto] = useState(false);
  const [tipoQuickAdd, setTipoQuickAdd] = useState<TipoQuickAddCockpit>('TAREA');
  const [inputQuickAddTarea, setInputQuickAddTarea] = useState('');
  const [montoQuickAddGasto, setMontoQuickAddGasto] = useState('');
  const [guardandoTareaRapida, setGuardandoTareaRapida] = useState(false);
  const [proyectoQuickAdd, setProyectoQuickAdd] = useState<string>('');
  const [hitoQuickAdd, setHitoQuickAdd] = useState<string>('');
  const [modalTareaFlowAbierto, setModalTareaFlowAbierto] = useState<boolean>(false);

  // Dictado por Voz tipado (es-PE con fallback es-ES)
  const [dictandoVoz, setDictandoVoz] = useState(false);
  const reconocimientoVozRef = useRef<SpeechRecognitionLike | null>(null);
  const soportaDictadoVoz =
    typeof window !== 'undefined' &&
    Boolean(
      (window as WindowConWidgetYPiP).SpeechRecognition ||
        (window as WindowConWidgetYPiP).webkitSpeechRecognition
    );

  const detenerDictadoVoz = useCallback(() => {
    if (reconocimientoVozRef.current) {
      try {
        reconocimientoVozRef.current.stop();
      } catch {
        // Silencioso si ya finalizó
      }
      reconocimientoVozRef.current = null;
    }
    setDictandoVoz(false);
  }, []);

  useEffect(() => {
    return () => {
      if (reconocimientoVozRef.current) {
        try {
          reconocimientoVozRef.current.abort();
        } catch {
          // Silencioso al desmontar
        }
        reconocimientoVozRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!quickAddTareaAbierto && dictandoVoz) {
      detenerDictadoVoz();
    }
  }, [quickAddTareaAbierto, dictandoVoz, detenerDictadoVoz]);

  const iniciarReconocimientoConIdioma = useCallback(
    (idioma: 'es-PE' | 'es-ES') => {
      if (typeof window === 'undefined') return;
      const win = window as WindowConWidgetYPiP;
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!SpeechCtor) return;

      const rec = new SpeechCtor();
      rec.lang = idioma;
      rec.continuous = false;
      rec.interimResults = false;

      rec.onresult = (ev: SpeechRecognitionEventLike) => {
        let transcrito = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const resultado = ev.results[i];
          if (resultado && resultado.length > 0) {
            transcrito += resultado[0].transcript;
          }
        }
        const limpio = transcrito.trim();
        if (limpio) {
          setInputQuickAddTarea((prev) => (prev.trim() ? `${prev.trim()} ${limpio}` : limpio));
        }
      };

      rec.onerror = (ev: SpeechRecognitionErrorEventLike) => {
        if (ev.error === 'language-not-supported' && idioma === 'es-PE') {
          reconocimientoVozRef.current = null;
          iniciarReconocimientoConIdioma('es-ES');
          return;
        }
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          mostrarToastCobalt('Permiso de micrófono denegado en el navegador.', 'warning');
        } else if (ev.error !== 'aborted' && ev.error !== 'no-speech') {
          mostrarToastCobalt('No se pudo transcribir el audio. Intenta nuevamente.', 'warning');
        }
        reconocimientoVozRef.current = null;
        setDictandoVoz(false);
      };

      rec.onend = () => {
        reconocimientoVozRef.current = null;
        setDictandoVoz(false);
      };

      reconocimientoVozRef.current = rec;
      try {
        rec.start();
        triggerHaptic('light');
        setDictandoVoz(true);
      } catch {
        reconocimientoVozRef.current = null;
        setDictandoVoz(false);
      }
    },
    []
  );

  const handleToggleDictadoVoz = useCallback(() => {
    if (!soportaDictadoVoz) return;
    if (dictandoVoz) {
      detenerDictadoVoz();
      return;
    }
    iniciarReconocimientoConIdioma('es-PE');
  }, [soportaDictadoVoz, dictandoVoz, detenerDictadoVoz, iniciarReconocimientoConIdioma]);

  const proyectosLive = useLiveQuery(() => db.proyectos.toArray(), []);
  const hitosLive = useLiveQuery(() => db.hitos_wbs.toArray(), []);

  const hitosFiltradosQuickAdd = useMemo(() => {
    if (!hitosLive || !proyectoQuickAdd) return [];
    return hitosLive.filter(
      (h) => h.proyecto_codigo === proyectoQuickAdd || h.proyecto_id === proyectoQuickAdd
    );
  }, [hitosLive, proyectoQuickAdd]);

  const handleCrearTareaRapida = async () => {
    const texto = inputQuickAddTarea.trim();
    if (!texto || guardandoTareaRapida) return;
    try {
      setGuardandoTareaRapida(true);
      marcarMutacionLocalCockpit();
      const fechaHoy = formatFechaIsoLocal(new Date());
      const nowIso = new Date().toISOString();

      if (tipoQuickAdd === 'ACTIVIDAD') {
        const codigoLegado = await generarCodigoCorrelativoSeguro(db.actividades_personales, 'ACT', 3);
        const nuevaActividad: ActividadPersonal = {
          id: generateSafeUUID(),
          user_id: syncManager.getUserId(),
          codigo_legado: codigoLegado,
          nombre_actividad: texto,
          tipo_compromiso: 'PUNTUAL',
          categoria_vida: '',
          estado: '02_Por_Hacer',
          racha_actual: 0,
          fecha_programada: fechaHoy,
          hora_inicio: horaActual || '08:00',
          duracion_horas: 0.5,
          agendado_calendar: 'No',
          frecuencia_ciclo: 'NINGUNA',
          regla_repeticion: '',
          created_at: nowIso,
          updated_at: nowIso,
          version: 1,
          sync_status: 'pending'
        };
        await db.actividades_personales.add(nuevaActividad);
        marcarMutacionLocalCockpit();
        await syncManager.syncPendingRecords().catch(() => {});
        await syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
        mostrarToastCobalt(`Actividad ${codigoLegado} creada para hoy.`, 'success');
      } else if (tipoQuickAdd === 'NOTA') {
        const codigoLegado = await generarCodigoCorrelativoSeguro(db.notas, 'NOT', 5);
        const nuevaNota: NotaRecord = {
          id: generateSafeUUID(),
          user_id: syncManager.getUserId(),
          codigo_legado: codigoLegado,
          titulo: texto,
          contenido_markdown: texto,
          tipo_nota: 'TEXTO',
          checklists_json: [],
          color_tema: 'sky',
          es_fijada: false,
          adjuntos_drive_json: [],
          enlaces_entidades_json: [],
          etiquetas: ['cockpit'],
          created_at: nowIso,
          updated_at: nowIso,
          version: 1,
          sync_status: 'pending'
        };
        await db.notas.add(nuevaNota);
        marcarMutacionLocalCockpit();
        await syncManager.syncPendingRecords().catch(() => {});
        await syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
        mostrarToastCobalt(`Nota rápida ${codigoLegado} guardada en tu bóveda.`, 'success');
      } else if (tipoQuickAdd === 'GASTO') {
        const montoManual = Number.parseFloat(montoQuickAddGasto.replace(',', '.'));
        const tieneMontoManual = Number.isFinite(montoManual) && montoManual > 0;
        const parseado = tieneMontoManual
          ? { descripcion: texto, monto: Number(montoManual.toFixed(2)) }
          : parsearGastoRapidoCockpit(texto);

        if (!parseado.monto || parseado.monto <= 0) {
          mostrarToastCobalt('Ingresa un monto válido > 0 (ej. "Taxi 18.50" o campo S/).', 'warning');
          setGuardandoTareaRapida(false);
          return;
        }

        const gastoCreado = await crearGasto({
          user_id: syncManager.getUserId(),
          descripcion_gasto: parseado.descripcion || texto,
          monto_original: parseado.monto,
          monto_pen: parseado.monto,
          moneda_original: 'PEN',
          tipo_cambio: 1,
          fecha_gasto: fechaHoy,
          hora_inicio: horaActual || '09:00',
          estado_pago: 'PAGADO',
          categoria_gasto: 'General',
          tipo_origen: 'Personal',
          agendar_calendar: false,
          agendado_calendar: 'No'
        });
        marcarMutacionLocalCockpit();
        await syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
        setMontoQuickAddGasto('');
        mostrarToastCobalt(
          `Gasto ${gastoCreado.codigo_legado} (S/ ${parseado.monto.toFixed(2)}) registrado.`,
          'success'
        );
      } else if (tipoQuickAdd === 'IDEA') {
        const codigoLegado = await generarCodigoCorrelativoSeguro(db.ideas, 'IDE', 3);
        const nuevaIdea: IdeaRecord = {
          id: generateSafeUUID(),
          user_id: syncManager.getUserId(),
          codigo_legado: codigoLegado,
          enunciado_idea: texto,
          tipo_captura: dictandoVoz ? 'VOZ' : 'TEXTO',
          estado: 'CAPTURA',
          fecha_captura: fechaHoy,
          updated_at: nowIso,
          sync_status: 'pending',
          etiquetas: ['cockpit']
        };
        await db.ideas.add(nuevaIdea);
        marcarMutacionLocalCockpit();
        await syncManager.syncPendingRecords().catch(() => {});
        await syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
        mostrarToastCobalt(`Idea ${codigoLegado} capturada en tu bandeja.`, 'success');
      } else {
        const { calendarResult } = await crearTarea({
          nombre_tarea_actividad: texto,
          proyecto_codigo: proyectoQuickAdd,
          hito_codigo: hitoQuickAdd || undefined,
          estado_tarea: '02_Por_Hacer',
          prioridad_eisenhower: '01_P1_Alta',
          nivel_energia_requerido: 'Media_Operativa',
          fecha_programada: fechaHoy,
          horas_estimadas: 1,
          horas_reales: 0,
          agendado_calendar: 'No'
        });

        marcarMutacionLocalCockpit();

        if (calendarResult?.success && calendarResult.mode === 'API_V3') {
          mostrarToastCobalt(
            calendarResult.message || `Tarea creada y sincronizada en Google Calendar.`,
            'success'
          );
        } else if (calendarResult?.requiereAuth) {
          mostrarToastCobalt(
            'Tarea guardada localmente · Conecta Google Calendar para sync automático.',
            'warning',
            4000
          );
        } else if (calendarResult && !calendarResult.success && calendarResult.error) {
          mostrarToastCobalt(
            `Tarea guardada · ${calendarResult.error}`,
            'warning',
            4000
          );
        } else {
          mostrarToastCobalt(
            proyectoQuickAdd
              ? `Tarea creada en ${proyectoQuickAdd} con sync en segundo plano.`
              : 'Tarea creada con sync en segundo plano.',
            'success'
          );
        }
      }

      setInputQuickAddTarea('');
      setMontoQuickAddGasto('');
      detenerDictadoVoz();
      setQuickAddTareaAbierto(false);
    } catch (err) {
      console.error('[Cockpit QuickAdd] Error al crear registro rápido:', err);
      mostrarToastCobalt(`Error al guardar: ${String(err)}`, 'error');
    } finally {
      setGuardandoTareaRapida(false);
    }
  };

  // Motor de desacople a escritorio Always-on-Top (Document Picture-in-Picture con calce 100% y fallback)
  const desacoplarAEscritorio = async () => {
    const docPiP = (window as WindowConWidgetYPiP).documentPictureInPicture;
    if (docPiP) {
      try {
        const pipWin = await docPiP.requestWindow({
          width: 420,
          height: 700,
        });

        // Clonar todas las hojas de estilo de la ventana principal para mantener Tailwind 1:1
        [...document.styleSheets].forEach((sheet) => {
          try {
            const css = [...sheet.cssRules].map((r) => r.cssText).join('');
            const style = document.createElement('style');
            style.textContent = css;
            pipWin.document.head.appendChild(style);
          } catch {
            if (sheet.href) {
              const link = document.createElement('link');
              link.rel = 'stylesheet';
              link.href = sheet.href;
              pipWin.document.head.appendChild(link);
            }
          }
        });

        // Reset exhaustivo de html y body en Document PiP para calce exacto sin descalce azul
        pipWin.document.documentElement.style.margin = '0';
        pipWin.document.documentElement.style.padding = '0';
        pipWin.document.documentElement.style.width = '100%';
        pipWin.document.documentElement.style.height = '100%';
        pipWin.document.documentElement.style.overflow = 'hidden';
        pipWin.document.documentElement.className = 'dark';

        pipWin.document.body.style.margin = '0';
        pipWin.document.body.style.padding = '0';
        pipWin.document.body.style.width = '100vw';
        pipWin.document.body.style.height = '100vh';
        pipWin.document.body.style.backgroundColor = '#040711';
        pipWin.document.body.style.overflow = 'hidden';
        pipWin.document.body.className = 'bg-[#040711] text-slate-100 m-0 p-0 overflow-hidden w-full h-full select-none';

        // Montar el contenedor con React Portal o renderizado directo
        setPipWindow(pipWin);
        setCockpitAbierto(false);
        pipWin.addEventListener('pagehide', () => setPipWindow(null));
        return;
      } catch (err) {
        console.warn('PiP declinado o no disponible, usando fallback window.open', err);
      }
    }

    // Fallback inmediato: cálculo de pantalla derecha
    const w = 420;
    const h = 720;
    const left = typeof window !== 'undefined' ? window.screen.availWidth - w - 20 : 1000;
    const top = 40;
    window.open(
      '/?mode=hud',
      'PMO_HUD_Widget',
      `width=${w},height=${h},left=${left},top=${top},status=no,menubar=no,toolbar=no`
    );
  };

  // Altura base fija por cada hora en el lienzo tipo Calendar (64px * 24h = 1536px)
  const ALTURA_HORA_PX = 64;

  // Horas del Riel Horario Completo 24H (00:00 a 23:00) ininterrumpidas con Array.from({ length: 24 })
  const slotsHorarios = useMemo(() => {
    return Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`);
  }, []);

  // Reloj de pared único reutilizado desde useDailySchedule (elimina setInterval duplicado de 60s - REQ-PERF-COCKPIT-F2)
  const { horaActualH24, minutosTotales, horaActualAmPm } = useMemo(() => {
    const [hStr, mStr] = (horaActual || '00:00').split(':');
    const h24 = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
    const mins = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
    const sufijo = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return {
      horaActualH24: String(h24).padStart(2, '0'),
      minutosTotales: h24 * 60 + mins,
      horaActualAmPm: `${String(h12).padStart(2, '0')}:${String(mins).padStart(2, '0')} ${sufijo}`
    };
  }, [horaActual]);

  const topLineaActualPx = (minutosTotales / 60) * ALTURA_HORA_PX;

  // Motor de posicionamiento proporcional tipo Calendar 24H con distribución en columnas si hay solapamiento horario
  const bloquesCalendarPosicion = useMemo(() => {
    const parseMinutos = (hm?: string | null): number => {
      if (!hm || typeof hm !== 'string' || !hm.includes(':')) return 0;
      const [hStr, mStr] = hm.split(':');
      const h = parseInt(hStr, 10) || 0;
      const m = parseInt(mStr, 10) || 0;
      return Math.min(1439, Math.max(0, h * 60 + m));
    };

    const rawBlocks = (itemsFiltrados || [])
      .filter((item): item is DailyScheduleItem => {
        if (!item) return false;
        if (horizonte === 'SEMANA' && item.fecha !== fechaRielSemana) return false;
        return true;
      })
      .map((item) => {
        const startMin = parseMinutos(item?.horaInicio);
        const durMin = Math.max(20, Number(item?.duracionMinutos) || 30);
        const endMin = Math.min(1440, startMin + durMin);
        const topPx = (startMin / 60) * ALTURA_HORA_PX;
        const heightPx = Math.max(28, (durMin / 60) * ALTURA_HORA_PX - 2);
        return {
          item,
          startMin,
          endMin,
          topPx,
          heightPx,
          colIndex: 0,
          totalCols: 1
        };
      });

    // Ordenar por minuto de inicio y luego por mayor duración
    rawBlocks.sort((a, b) => a.startMin - b.startMin || (b.endMin - b.startMin) - (a.endMin - a.startMin));

    // Agrupar bloques que se solapan en clusters para repartir el ancho proporcionalmente
    let cluster: typeof rawBlocks = [];
    let clusterMaxEnd = -1;

    const procesarCluster = (grupo: typeof rawBlocks) => {
      if (grupo.length === 0) return;
      const colsEnd: number[] = [];
      for (const b of grupo) {
        let placedCol = -1;
        for (let c = 0; c < colsEnd.length; c++) {
          if (colsEnd[c] <= b.startMin) {
            placedCol = c;
            colsEnd[c] = b.endMin;
            break;
          }
        }
        if (placedCol === -1) {
          placedCol = colsEnd.length;
          colsEnd.push(b.endMin);
        }
        b.colIndex = placedCol;
      }
      const numCols = Math.max(1, colsEnd.length);
      for (const b of grupo) {
        b.totalCols = numCols;
      }
    };

    for (const block of rawBlocks) {
      if (cluster.length === 0) {
        cluster.push(block);
        clusterMaxEnd = block.endMin;
      } else if (block.startMin < clusterMaxEnd) {
        cluster.push(block);
        if (block.endMin > clusterMaxEnd) {
          clusterMaxEnd = block.endMin;
        }
      } else {
        procesarCluster(cluster);
        cluster = [block];
        clusterMaxEnd = block.endMin;
      }
    }
    procesarCluster(cluster);

    return rawBlocks;
  }, [itemsFiltrados, horizonte, fechaRielSemana]);

  // Semáforo dinámico de color según ritmo horario con optional chaining defensivo
  const colorRitmo = useMemo(() => {
    const pct = metricas?.porcentajeRitmo ?? 100;
    if (pct >= 80) return 'text-emerald-400 border-emerald-500/30 bg-emerald-950/30';
    if (pct >= 40) return 'text-sky-400 border-sky-500/30 bg-sky-950/30';
    return 'text-rose-400 border-rose-500/30 bg-rose-950/30';
  }, [metricas?.porcentajeRitmo]);

  // Contenido interno del Cockpit (Dock Bento Dark Cobalt - REQ-UI-33)
  const wbsItemFocoActivo = itemFocoActivo ? obtenerIdentificadoresWbs(itemFocoActivo) : null;
  const focoActivoVisual =
    pomodoroCorriendo || Boolean(itemFocoActivo && itemFocoActivo.estadoRitmo === 'FOCUS_ACTUAL');

  const cockpitContent = (
    <div
      className={`flex flex-col bg-[#080D1A] border border-slate-800/80 text-slate-100 shadow-xl select-none transition-colors duration-200 overflow-hidden font-sans ${
        esMiniAppMovilHud
          ? 'w-full h-full min-h-[100dvh] flex-1 rounded-none sm:rounded-2xl pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)]'
          : modoForzadoDesacoplado || pipWindow || esWidgetNativo
          ? 'w-full h-full flex-1 rounded-2xl'
          : 'w-full md:w-[440px] h-[92dvh] md:h-[680px] max-h-[92dvh] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] md:pb-0 rounded-t-3xl md:rounded-3xl border'
      }`}
    >
      {/* 1. Cabecera Compacta con Selector de Energía y Pestañas */}
      <div
        style={esElectronNativo ? DRAG_REGION_STYLE : undefined}
        className={`px-3 py-2 border-b border-slate-800/80 bg-[#080D1A] flex items-center justify-between gap-2 shrink-0 ${
          esElectronNativo ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        {/* Lado Izquierdo: Glifo Técnico y Título Sobrio (truncable en 320px) */}
        <div className="flex items-center gap-2 min-w-0" style={esElectronNativo ? DRAG_REGION_STYLE : undefined}>
          <button
            type="button"
            onClick={handleContraerCockpit}
            style={NO_DRAG_REGION_STYLE}
            className={`relative ${
              esMiniAppMovilHud
                ? 'min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] sm:w-9 sm:h-9'
                : 'min-w-[36px] min-h-[36px] w-9 h-9'
            } rounded-lg bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 flex items-center justify-center text-sky-400 transition-colors cursor-pointer shrink-0`}
            title="Replegar Cockpit a cápsula"
            aria-label="Replegar Cockpit a cápsula"
          >
            <Gauge className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
            <span
              className={`absolute top-1 right-1 inline-flex rounded-full h-1.5 w-1.5 ${
                pomodoroCorriendo ? 'bg-sky-400' : 'bg-emerald-400'
              }`}
            />
          </button>

          <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-300 select-none min-w-0 truncate">
            Daily Cockpit
          </span>
        </div>

        {/* Lado Derecho: IA + Sync + Toggle Bento/Agenda + Portal + Controles Ventana */}
        <div className="flex items-center gap-1 shrink-0" style={NO_DRAG_REGION_STYLE}>
          {/* Botón Asistente IA 1-Toque (REQ-COCKPIT-02) */}
          {onAbrirAsistenteIa && (
            <button
              id="cockpit-btn-asistente-ia"
              type="button"
              onClick={onAbrirAsistenteIa}
              className={`motion-ios-tactile ${
                esMiniAppMovilHud
                  ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                  : 'min-w-[32px] min-h-[32px] w-8 h-8'
              } rounded-lg text-sky-400 hover:text-sky-300 hover:bg-sky-500/15 border border-transparent hover:border-sky-500/35 transition-colors cursor-pointer flex items-center justify-center shrink-0`}
              title="Abrir Asistente IA"
              aria-label="Abrir Asistente IA"
            >
              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          {/* Indicador compacto de SyncManager + Botón de sincronización manual (REQ-PERF-COCKPIT-F2) */}
          <button
            type="button"
            onClick={() => void handleSincronizarManual()}
            disabled={sincronizandoManual || estadoSync === 'syncing'}
            className={`relative ${
              esMiniAppMovilHud
                ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                : 'min-w-[32px] min-h-[32px] w-8 h-8'
            } rounded-lg text-slate-400 hover:text-sky-300 hover:bg-[#0D1526]/90 border border-transparent hover:border-slate-800/80 transition-colors cursor-pointer disabled:cursor-wait flex items-center justify-center shrink-0`}
            title={
              estadoSync === 'syncing' || sincronizandoManual
                ? 'Sincronizando datos...'
                : estadoSync === 'reconnecting'
                ? 'Reconectando sincronización · Clic para forzar sync'
                : estadoSync === 'offline'
                ? 'Sin conexión (Modo local) · Clic para reintentar'
                : estadoSync === 'error'
                ? 'Cambios pendientes / error de sync · Clic para reintentar'
                : 'Sincronizado al día · Clic para sincronizar ahora'
            }
            aria-label="Sincronizar datos del Cockpit"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                estadoSync === 'syncing' || sincronizandoManual ? 'animate-spin text-sky-400' : ''
              }`}
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span
              aria-hidden="true"
              className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                estadoSync === 'syncing' || sincronizandoManual || estadoSync === 'reconnecting'
                  ? 'bg-sky-400 animate-pulse'
                  : estadoSync === 'offline'
                  ? 'bg-amber-400'
                  : estadoSync === 'error'
                  ? 'bg-rose-400'
                  : 'bg-emerald-400'
              }`}
            />
          </button>

          {/* Switch Dock Tab con sliding pill GPU (REQ-UX-COCKPIT-IOS-F3) */}
          <div className="flex items-center bg-[#040711]/90 p-0.5 rounded-lg border border-slate-800/80 shrink-0">
            <button
              type="button"
              onClick={() => setTabDock('BENTO')}
              className={`relative motion-ios-tactile ${
                esMiniAppMovilHud
                  ? 'min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px]'
                  : 'min-w-[32px] min-h-[32px]'
              } p-1.5 rounded-md text-xs transition-colors cursor-pointer flex items-center justify-center ${
                tabDock === 'BENTO'
                  ? 'text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Vista Bento Táctica"
              aria-label="Vista Bento Táctica"
            >
              {tabDock === 'BENTO' && (
                <motion.span
                  layoutId="cockpit-modo-pill"
                  transition={SPRING_IOS_TIGHT}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-sky-500/15 border border-sky-500/40 pointer-events-none"
                />
              )}
              <LayoutGrid className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => setTabDock('AGENDA')}
              className={`relative motion-ios-tactile ${
                esMiniAppMovilHud
                  ? 'min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px]'
                  : 'min-w-[32px] min-h-[32px]'
              } p-1.5 rounded-md text-xs transition-colors cursor-pointer flex items-center justify-center ${
                tabDock === 'AGENDA'
                  ? 'text-sky-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Vista Agenda 24H"
              aria-label="Vista Agenda 24H"
            >
              {tabDock === 'AGENDA' && (
                <motion.span
                  layoutId="cockpit-modo-pill"
                  transition={SPRING_IOS_TIGHT}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-md bg-sky-500/15 border border-sky-500/40 pointer-events-none"
                />
              )}
              <Clock className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>

          {/* Botón Acceso Directo al Portal Web en navegador predeterminado (REQ-UX-COCKPIT-IOS-F3) */}
          {(esWidgetNativo || modoForzadoDesacoplado) && (
            <button
              type="button"
              onClick={handleAbrirPortalWeb}
              className={`motion-ios-tactile ${
                esMiniAppMovilHud
                  ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                  : 'min-w-[32px] min-h-[32px] w-8 h-8'
              } rounded-lg text-slate-400 hover:text-sky-300 hover:bg-[#0D1526]/90 border border-transparent hover:border-slate-800/80 transition-colors cursor-pointer flex items-center justify-center shrink-0`}
              title="Abrir Portal Web en navegador"
              aria-label="Abrir Portal Web en navegador"
            >
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          {/* Botón Desacople Always-on-Top PiP */}
          {!pipWindow && !esWidgetNativo && !modoForzadoDesacoplado && (
            <button
              type="button"
              onClick={desacoplarAEscritorio}
              className="motion-ios-tactile min-w-[36px] min-h-[36px] w-9 h-9 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-[#0D1526]/90 border border-transparent hover:border-slate-800/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              title="Desacoplar Cockpit a ventana flotante Always-on-Top en PC"
              aria-label="Desacoplar Cockpit"
            >
              <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          {/* Botón Contraer a Píldora (oculto en Mini-App Móvil Standalone ?mode=hud) */}
          {!esMiniAppMovilHud && (
            <button
              type="button"
              onClick={() => {
                if (pipWindow) {
                  pipWindow.close();
                } else {
                  handleContraerCockpit();
                }
              }}
              className="min-w-[32px] min-h-[32px] w-8 h-8 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-[#0D1526]/90 border border-transparent hover:border-slate-800/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              title="Replegar a cápsula flotante"
              aria-label="Replegar a cápsula flotante"
            >
              <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}

          {/* Botón Salir / Ocultar a Bandeja (oculto en Mini-App Móvil Standalone ?mode=hud) */}
          {(modoForzadoDesacoplado || esWidgetNativo) && !esMiniAppMovilHud && (
            <button
              type="button"
              onClick={() => {
                if (esWidgetNativo && window.desktopWidget?.close) {
                  window.desktopWidget.close();
                } else if (onCerrarDesacoplado) {
                  onCerrarDesacoplado();
                }
              }}
              className="min-w-[32px] min-h-[32px] w-8 h-8 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-[#0D1526]/90 border border-transparent hover:border-slate-800/80 transition-colors cursor-pointer flex items-center justify-center shrink-0"
              title={esElectronNativo ? 'Ocultar a la bandeja del sistema' : 'Cerrar'}
              aria-label={esElectronNativo ? 'Ocultar a la bandeja del sistema' : 'Cerrar'}
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>
      </div>

      {/* Barra Táctica de Progreso Diario + Radar de Sobrecarga (REQ-UI-33 / REQ-COCKPIT-05) */}
      <div className="px-3.5 py-2.5 bg-[#080D1A] border-b border-slate-800/80 shrink-0 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-slate-400 font-medium">Avance hoy</span>
            <span className="font-mono tabular-nums text-slate-100 font-bold">
              {completadasDia}/{totalDia}
            </span>
            <span className="text-slate-600">·</span>
            <span className="font-mono tabular-nums text-slate-100 font-bold">
              {porcentajeCompletadoDia}%
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0" title="Tiempo invertido en foco hoy">
            <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
            <span className="text-slate-400 hidden sm:inline">Tiempo invertido</span>
            <span className="font-mono tabular-nums text-slate-100 font-bold">
              {formatearTiempoInvertido(tiempoInvertidoMin)}
            </span>
          </div>
        </div>
        <div
          className="w-full h-1.5 rounded-full bg-slate-900 border border-slate-800/80 overflow-hidden"
          role="progressbar"
          aria-valuenow={porcentajeCompletadoDia}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Porcentaje completado del día"
        >
          <div
            className="h-full bg-sky-500 shadow-[0_0_8px_rgba(56,189,248,0.25)] transition-[width] duration-300 ease-out"
            style={{ width: `${porcentajeCompletadoDia}%` }}
          />
        </div>

        {/* Píldora discreta de Radar de Carga Diaria + Píldora Nocturna de Sueño (REQ-SUENO-04) */}
        <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            {cargaDiaria.nivel === 'SOBRECARGA' ? (
              <button
                id="cockpit-btn-radar-sobrecarga"
                type="button"
                onClick={() => setRadarSobrecargaAbierto((v) => !v)}
                className="motion-ios-tactile inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[10px] font-mono tabular-nums font-semibold transition-colors cursor-pointer"
                title={`Sobrecarga detectada (fin util ${estadoWindDown.horaDesconexion}): clic para ver sugerencias y mover a manana`}
              >
                <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                <span>
                  {cargaDiaria.horasPendientes.toFixed(1)}h pend · {cargaDiaria.horasRestantesUtiles.toFixed(1)}h útiles
                </span>
              </button>
            ) : (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-mono tabular-nums ${
                  cargaDiaria.nivel === 'AJUSTADO'
                    ? 'border-sky-500/30 bg-sky-500/10 text-sky-300'
                    : 'border-slate-800/80 bg-slate-900/60 text-slate-400'
                }`}
                title={`Horas utiles hasta desconexion (${estadoWindDown.horaDesconexion})`}
              >
                {cargaDiaria.horasPendientes.toFixed(1)}h pend · {cargaDiaria.horasRestantesUtiles.toFixed(1)}h útiles
              </span>
            )}

            <button
              id="btn-cockpit-control-sueno"
              type="button"
              onClick={() => {
                triggerHaptic('light');
                abrirModalControlSueno({
                  fechaClave: estadoWindDown.fechaClaveDestino,
                  tabInicial: 'HOY'
                });
              }}
              title={estadoWindDown.tooltip}
              aria-label={`Descanso y sueno: ${estadoWindDown.etiquetaCompacta}`}
              className={`inline-flex items-center gap-1 px-2 rounded-md border text-[10px] font-mono tabular-nums transition-colors cursor-pointer shrink-0 ${
                modoForzadoDesacoplado ? 'min-h-[30px]' : 'min-h-[40px] sm:min-h-[30px]'
              } ${
                estadoWindDown.fase === 'WIND_DOWN'
                  ? 'border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
                  : estadoWindDown.fase === 'HORA_DORMIR' || estadoWindDown.fase === 'EN_DESCANSO'
                  ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25'
                  : 'border-slate-800/60 bg-slate-900/60 text-slate-300 hover:border-indigo-500/40 hover:text-indigo-200'
              }`}
            >
              <Moon className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="whitespace-nowrap">{estadoWindDown.etiquetaCompacta}</span>
            </button>
          </div>
          {cargaDiaria.nivel === 'SOBRECARGA' && cargaDiaria.sugerenciasDiferir.length > 0 && (
            <button
              type="button"
              onClick={() => setRadarSobrecargaAbierto((v) => !v)}
              className="text-[10px] font-mono text-amber-300/90 hover:text-amber-200 cursor-pointer shrink-0"
            >
              {radarSobrecargaAbierto ? 'Ocultar' : `Aligerar (${cargaDiaria.sugerenciasDiferir.length})`}
            </button>
          )}
        </div>

        {/* Micro-panel inline de sugerencias para diferir a mañana */}
        {radarSobrecargaAbierto &&
          cargaDiaria.nivel === 'SOBRECARGA' &&
          cargaDiaria.sugerenciasDiferir.length > 0 && (
            <div className="mt-1 p-2 rounded-lg bg-[#0D1526] border border-amber-500/30 space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-amber-300/90">
                Sugerencias para diferir a mañana
              </div>
              {cargaDiaria.sugerenciasDiferir.map((sug) => (
                <div
                  key={sug.id}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-[#040711]/70 border border-slate-800/70"
                >
                  <span className="text-[11px] text-slate-200 truncate flex-1" title={sug.titulo}>
                    {sug.titulo}
                  </span>
                  <button
                    type="button"
                    disabled={reprogramandoBloque}
                    onClick={() => void handleReprogramarRapido(sug, 'MANANA')}
                    className="motion-ios-tactile shrink-0 px-2 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 text-amber-300 border border-amber-500/35 text-[10px] font-mono font-semibold transition-colors cursor-pointer"
                  >
                    Mover a mañana
                  </button>
                </div>
              ))}
            </div>
          )}
      </div>

      {tabDock === 'BENTO' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {/* Bento Card 1: Temporizador Pomodoro aislado con React.memo (REQ-PERF-COCKPIT-F2) */}
          <CockpitPomodoroCard
            tiempoExpirado={tiempoExpirado}
            focoActivoVisual={focoActivoVisual}
            pomodoroCorriendo={pomodoroCorriendo}
            pomodoroTotal={pomodoroTotal}
            tiempoPomodoroStr={tiempoPomodoroStr}
            pctPomodoro={pctPomodoro}
            faseActual={faseActual}
            ciclosCompletados={ciclosCompletados}
            ciclosAutomaticos={ciclosAutomaticos}
            perfilAlarma={perfilAlarma}
            metricasFocoHoy={metricasFocoHoy}
            tiempoInvertidoMin={tiempoInvertidoMin}
            itemFocoActivo={itemFocoActivo}
            wbsItemFocoActivo={wbsItemFocoActivo}
            pendientesFoco={pendientesFoco}
            pendientesFocoCount={pendientesFoco.length}
            customMinutosAbierto={customMinutosAbierto}
            setCustomMinutosAbierto={setCustomMinutosAbierto}
            inputMinutosCustom={inputMinutosCustom}
            setInputMinutosCustom={setInputMinutosCustom}
            customPopoverRef={customPopoverRef}
            sonidoPopoverAbierto={sonidoPopoverAbierto}
            setSonidoPopoverAbierto={setSonidoPopoverAbierto}
            sonidoPopoverRef={sonidoPopoverRef}
            onTogglePomodoro={handleTogglePomodoro}
            onResetPomodoro={handleResetPomodoro}
            onSetPresetPomodoro={handleSetPresetPomodoro}
            onAplicarMinutosCustom={handleAplicarMinutosCustom}
            onCambiarPerfilAlarma={handleCambiarPerfilAlarma}
            onToggleCiclosAutomaticos={handleToggleCiclosAutomaticos}
            onSaltarFase={saltarFase}
            onReproducirAlarmaFin={reproducirAlarmaFin}
            onCerrarAudioActivo={cerrarAudioActivo}
            onCompletarFoco={handleCompletarItemFoco}
            onCambiarTareaFoco={handleCambiarTareaFoco}
            onDesvincularTareaFoco={handleDesvincularTareaFoco}
            onVincularTareaFoco={handleVincularTareaFoco}
            onSeleccionarItemFoco={setTareaFocoId}
          />

          {/* Bento Card 2: Tira de las 3 Tareas Clave con Jerarquía WBS */}
          <div className="rounded-xl p-3.5 bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors">
            {tareaDetalleActualizada ? (
              /* Vista de Detalle Interna de Tarea Clave */
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setTareaDetalleSeleccionada(null)}
                    title="Volver a lista de tareas clave"
                    className="min-h-[36px] px-2 -ml-1 flex items-center gap-1 text-[11px] font-mono text-sky-400 hover:text-sky-300 rounded-lg hover:bg-slate-900/80 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" strokeWidth={2} />
                    <span>Volver a tareas</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAbrirEnPortalConDeepLink(tareaDetalleActualizada)}
                      title="Abrir en Portal Web"
                      aria-label="Abrir en Portal Web"
                      className="min-h-[36px] px-2 rounded-lg text-[11px] font-mono font-semibold bg-slate-900/90 text-slate-300 border border-slate-800/80 hover:border-sky-500/40 hover:text-sky-300 transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                      <span className="hidden sm:inline">Abrir en Portal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAbrirEditarTarea(tareaDetalleActualizada)}
                      title="Editar tarea completa"
                      className="min-h-[36px] px-2.5 rounded-lg text-[11px] font-mono font-semibold bg-slate-900/90 text-slate-200 border border-slate-800/80 hover:border-sky-500/40 hover:text-sky-300 transition-colors cursor-pointer inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" strokeWidth={1.75} />
                      <span>Editar</span>
                    </button>
                    {!tareaDetalleActualizada.completado && (
                      <button
                        type="button"
                        onClick={() => setTareaFocoId(tareaDetalleActualizada.id)}
                        title="Establecer como tarea activa en Modo Foco"
                        className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors cursor-pointer ${
                          itemFocoActivo?.id === tareaDetalleActualizada.id
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/60 ring-1 ring-sky-500/20'
                            : 'bg-slate-900/90 text-slate-300 border-slate-800/80 hover:border-sky-500/40'
                        }`}
                      >
                        {itemFocoActivo?.id === tareaDetalleActualizada.id ? 'En Foco' : 'Enfocar'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#040711]/70 border border-slate-800/80">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggle(tareaDetalleActualizada, e);
                    }}
                    title={
                      tareaDetalleActualizada.completado
                        ? 'Reabrir tarea'
                        : 'Completar tarea'
                    }
                    aria-label={
                      tareaDetalleActualizada.completado
                        ? `Reabrir ${tareaDetalleActualizada.titulo}`
                        : `Completar ${tareaDetalleActualizada.titulo}`
                    }
                    className="motion-ios-tactile min-w-[36px] min-h-[36px] w-9 h-9 -ml-1.5 -mt-1 flex items-center justify-center rounded-lg hover:bg-slate-800/60 transition-colors cursor-pointer shrink-0"
                  >
                    <motion.span
                      key={tareaDetalleActualizada.completado ? 'done' : 'todo'}
                      initial={{ scale: 0.85, opacity: 0.75 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={SPRING_IOS_TIGHT}
                      className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center transition-colors ${
                        tareaDetalleActualizada.completado
                          ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                          : 'bg-slate-900/90 border-slate-600 text-transparent hover:border-sky-400'
                      }`}
                    >
                      <Check className="w-3 h-3" strokeWidth={2.5} />
                    </motion.span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-mono text-slate-400 mb-0.5 truncate">
                      {obtenerIdentificadoresWbs(tareaDetalleActualizada).textoLinea}
                    </div>
                    <h4
                      className={`text-xs font-semibold leading-snug ${
                        tareaDetalleActualizada.completado
                          ? 'line-through text-slate-500'
                          : 'text-slate-100'
                      }`}
                    >
                      {tareaDetalleActualizada.titulo}
                    </h4>
                    <div className="flex flex-wrap items-center gap-1.5 mt-2 text-[10px] font-mono tabular-nums text-slate-400">
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800 inline-flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5 text-sky-400" strokeWidth={1.75} />
                        {tareaDetalleActualizada.duracionMinutos || 30} min
                      </span>
                      {tareaDetalleActualizada.prioridad && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-300 border border-slate-800">
                          {tareaDetalleActualizada.prioridad}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Descripción / Notas de la tarea */}
                <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80 max-h-32 overflow-y-auto scrollbar-thin">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block mb-1">
                    Descripción y Notas
                  </span>
                  <p className="text-[11px] text-slate-300 font-sans leading-relaxed whitespace-pre-wrap">
                    {getProp<string>(tareaDetalleActualizada.raw, 'notas_impedimentos', 'notas', 'descripcion') ||
                      tareaDetalleActualizada.subtitulo ||
                      'Sin notas registradas para esta tarea.'}
                  </p>
                </div>
              </div>
            ) : (
              /* Lista Top 3 Tareas Clave con Jerarquía WBS */
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-sky-400" strokeWidth={2} />
                    Foco Diario (Top 3)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {tareasOcultasCount > 0 && (
                      <button
                        type="button"
                        onClick={handleVerMasTareas}
                        className="motion-ios-tactile px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-semibold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 transition-colors cursor-pointer"
                        title={`Ver las ${todasTareasHoy.length} tareas de hoy en Agenda`}
                      >
                        +{tareasOcultasCount} más
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setQuickAddTareaAbierto((v) => !v)}
                      className="motion-ios-tactile min-w-[36px] min-h-[36px] w-9 h-9 rounded-lg bg-slate-900/90 border border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition-colors cursor-pointer flex items-center justify-center"
                      title="Captura rápida (Tarea, Actividad, Nota, Gasto o Idea)"
                      aria-label="Captura rápida"
                    >
                      <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                    </button>
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold bg-slate-900 text-slate-100 border border-slate-800">
                      {tresTareasClave.filter((t) => t.completado).length}/{tresTareasClave.length}
                    </span>
                  </div>
                </div>

                {/* Campo Inline de Captura Universal 5 Entidades + Voz (REQ-COCKPIT-03) */}
                {quickAddTareaAbierto && (
                  <div className="mb-2.5 p-2 rounded-xl bg-slate-950/95 border border-sky-500/40 shadow-xl space-y-2">
                    {/* Selector compacto de 5 entidades con scroll horizontal limpio en 320px */}
                    <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5 text-[10px] font-mono">
                      {(
                        [
                          { id: 'TAREA', label: 'Tarea', Icono: FolderKanban },
                          { id: 'ACTIVIDAD', label: 'Actividad', Icono: Activity },
                          { id: 'NOTA', label: 'Nota', Icono: FileText },
                          { id: 'GASTO', label: 'Gasto', Icono: Wallet },
                          { id: 'IDEA', label: 'Idea', Icono: Lightbulb }
                        ] as const
                      ).map(({ id, label, Icono }) => {
                        const activo = tipoQuickAdd === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => setTipoQuickAdd(id)}
                            className={`motion-ios-tactile shrink-0 min-h-[36px] sm:min-h-[30px] px-2.5 py-1 rounded-lg border flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                              activo
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/40 font-semibold'
                                : 'bg-slate-900/70 text-slate-400 border-slate-800/80 hover:text-slate-200'
                            }`}
                          >
                            <Icono className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={inputQuickAddTarea}
                        onChange={(e) => setInputQuickAddTarea(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleCrearTareaRapida();
                          if (e.key === 'Escape') {
                            setInputQuickAddTarea('');
                            setMontoQuickAddGasto('');
                            detenerDictadoVoz();
                            setQuickAddTareaAbierto(false);
                          }
                        }}
                        autoFocus
                        placeholder={
                          tipoQuickAdd === 'ACTIVIDAD'
                            ? 'Nueva actividad para hoy...'
                            : tipoQuickAdd === 'NOTA'
                            ? 'Nueva nota rápida...'
                            : tipoQuickAdd === 'GASTO'
                            ? 'Descripción o "Taxi 18.50"...'
                            : tipoQuickAdd === 'IDEA'
                            ? 'Captura tu idea rápida...'
                            : 'Nueva tarea clave...'
                        }
                        className="flex-1 min-w-0 bg-slate-900/60 border border-slate-800/60 rounded-lg text-xs text-slate-100 placeholder-slate-500 outline-none px-2.5 py-1.5 focus:border-sky-500/50"
                      />
                      <button
                        id="cockpit-btn-voz"
                        type="button"
                        onClick={handleToggleDictadoVoz}
                        disabled={!soportaDictadoVoz}
                        className={`motion-ios-tactile ${
                          esMiniAppMovilHud
                            ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                            : 'min-w-[32px] min-h-[32px] w-8 h-8'
                        } rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                          !soportaDictadoVoz
                            ? 'bg-slate-900/50 border-slate-800/60 text-slate-600 cursor-not-allowed'
                            : dictandoVoz
                            ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 cursor-pointer'
                            : 'bg-slate-800/40 border-slate-700/60 text-slate-300 hover:text-sky-300 hover:border-sky-500/40 cursor-pointer'
                        }`}
                        title={
                          !soportaDictadoVoz
                            ? 'Dictado no disponible en este navegador'
                            : dictandoVoz
                            ? 'Detener dictado por voz'
                            : 'Dictar por voz (es-PE)'
                        }
                        aria-label={dictandoVoz ? 'Detener dictado por voz' : 'Dictar por voz'}
                      >
                        {dictandoVoz ? (
                          <MicOff className="w-3.5 h-3.5" strokeWidth={1.75} />
                        ) : (
                          <Mic className="w-3.5 h-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                      {tipoQuickAdd === 'TAREA' && (
                        <button
                          type="button"
                          onClick={() => {
                            setTareaEditarId(null);
                            setModalTareaFlowAbierto(true);
                          }}
                          className={`motion-ios-tactile ${
                            esMiniAppMovilHud
                              ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px]'
                              : 'min-h-[32px]'
                          } px-2 rounded-lg border border-slate-700/60 bg-slate-800/40 hover:bg-slate-800 text-sky-400 hover:text-sky-300 text-xs flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0`}
                          title="Abrir formulario completo TareaFlow"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>

                    {/* Micro-selectores WBS / Monto Gasto / Pie contextual */}
                    {tipoQuickAdd === 'TAREA' ? (
                      <div className="space-y-1.5 text-[11px] font-mono">
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="flex items-center gap-1 bg-slate-900/80 border border-slate-800/80 rounded-lg px-2 py-1.5 min-w-0">
                            <FolderKanban className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                            <select
                              value={proyectoQuickAdd}
                              onChange={(e) => {
                                setProyectoQuickAdd(e.target.value);
                                setHitoQuickAdd('');
                              }}
                              className="w-full bg-transparent text-slate-200 outline-none cursor-pointer truncate"
                              title="Proyecto WBS"
                            >
                              <option value="" className="bg-slate-900 text-slate-400">Sin proyecto</option>
                              {(proyectosLive || []).map((p) => (
                                <option key={p.id} value={p.codigo_legado || p.id} className="bg-slate-900 text-slate-200">
                                  {p.codigo_legado || p.id}: {p.nombre_proyecto || 'Sin nombre'}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center gap-1 bg-slate-900/80 border border-slate-800/80 rounded-lg px-2 py-1.5 min-w-0">
                            <Milestone className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.75} />
                            <select
                              value={hitoQuickAdd}
                              onChange={(e) => setHitoQuickAdd(e.target.value)}
                              className="w-full bg-transparent text-slate-200 outline-none cursor-pointer truncate"
                              title="Hito WBS (Opcional)"
                            >
                              <option value="" className="bg-slate-900 text-slate-400">Sin Hito WBS</option>
                              {hitosFiltradosQuickAdd.map((h) => (
                                <option key={h.id} value={h.codigo_legado || h.id} className="bg-slate-900 text-slate-200">
                                  {h.codigo_legado || h.id}: {h.nombre_elemento || 'Hito'}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCrearTareaRapida()}
                            disabled={!inputQuickAddTarea.trim() || guardandoTareaRapida}
                            title="Guardar registro rápido"
                            className={`motion-ios-tactile ${
                              esMiniAppMovilHud ? 'min-h-[44px] sm:min-h-[32px]' : 'min-h-[32px]'
                            } px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-[11px] font-mono transition-colors cursor-pointer shrink-0`}
                          >
                            Enter
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setInputQuickAddTarea('');
                              setMontoQuickAddGasto('');
                              detenerDictadoVoz();
                              setQuickAddTareaAbierto(false);
                            }}
                            className={`motion-ios-tactile ${
                              esMiniAppMovilHud
                                ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                                : 'min-w-[32px] min-h-[32px] w-8 h-8'
                            } flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0`}
                            title="Cancelar (Esc)"
                            aria-label="Cancelar"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={2} />
                          </button>
                        </div>
                      </div>
                    ) : tipoQuickAdd === 'GASTO' ? (
                      <div className="flex items-center gap-1.5 text-[11px] font-mono">
                        <div className="flex-1 min-w-0 flex items-center gap-1.5 bg-slate-900/80 border border-slate-800/80 rounded-lg px-2 py-1 focus-within:border-sky-500/50">
                          <span className="text-slate-400 font-semibold shrink-0">S/</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={montoQuickAddGasto}
                            onChange={(e) => setMontoQuickAddGasto(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleCrearTareaRapida();
                              if (e.key === 'Escape') {
                                setInputQuickAddTarea('');
                                setMontoQuickAddGasto('');
                                detenerDictadoVoz();
                                setQuickAddTareaAbierto(false);
                              }
                            }}
                            placeholder="S/ 0.00"
                            aria-label="Monto del gasto en soles"
                            className="w-full min-w-0 bg-transparent text-slate-100 placeholder-slate-500 outline-none font-mono tabular-nums"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCrearTareaRapida()}
                          disabled={!inputQuickAddTarea.trim() || guardandoTareaRapida}
                          title="Registrar gasto rápido"
                          className={`motion-ios-tactile ${
                            esMiniAppMovilHud ? 'min-h-[44px] sm:min-h-[32px]' : 'min-h-[32px]'
                          } px-3 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-[11px] font-mono transition-colors cursor-pointer shrink-0`}
                        >
                          Enter
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInputQuickAddTarea('');
                            setMontoQuickAddGasto('');
                            detenerDictadoVoz();
                            setQuickAddTareaAbierto(false);
                          }}
                          className={`motion-ios-tactile ${
                            esMiniAppMovilHud
                              ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                              : 'min-w-[32px] min-h-[32px] w-8 h-8'
                          } flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0`}
                          title="Cancelar (Esc)"
                          aria-label="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={2} />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-[11px] font-mono">
                        <span className="flex-1 text-[10px] text-slate-400 truncate px-1">
                          {tipoQuickAdd === 'ACTIVIDAD'
                            ? 'Sin pilar · Hoy (30m)'
                            : tipoQuickAdd === 'IDEA'
                            ? 'Se guarda en Bandeja de Ideas (CAPTURA)'
                            : 'Se guarda directo en Bóveda de Notas'}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCrearTareaRapida()}
                          disabled={!inputQuickAddTarea.trim() || guardandoTareaRapida}
                          title="Guardar registro rápido"
                          className={`motion-ios-tactile ${
                            esMiniAppMovilHud ? 'min-h-[44px] sm:min-h-[32px]' : 'min-h-[32px]'
                          } px-2.5 py-1 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-slate-950 font-bold text-[11px] font-mono transition-colors cursor-pointer shrink-0`}
                        >
                          Enter
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setInputQuickAddTarea('');
                            setMontoQuickAddGasto('');
                            detenerDictadoVoz();
                            setQuickAddTareaAbierto(false);
                          }}
                          className={`motion-ios-tactile ${
                            esMiniAppMovilHud
                              ? 'min-w-[44px] min-h-[44px] sm:min-w-[32px] sm:min-h-[32px] sm:w-8 sm:h-8'
                              : 'min-w-[32px] min-h-[32px] w-8 h-8'
                          } flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0`}
                          title="Cancelar (Esc)"
                          aria-label="Cancelar"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={2} />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <CockpitBentoTareasList
                  tresTareasClave={tresTareasClave}
                  focoDiarioCompletado={focoDiarioCompletado}
                  itemFocoActivoId={itemFocoActivo?.id ?? null}
                  onSeleccionarDetalle={setTareaDetalleSeleccionada}
                  onToggle={handleToggle}
                  onVerAgendaTareas={handleVerMasTareas}
                />
              </>
            )}
          </div>

          {/* Bento Card 3: Hábitos Personales en Cuadrícula Compacta (aislado con React.memo) */}
          <CockpitBentoHabitosCard
            habitosHoy={habitosHoy}
            completadosHabitos={completadosHabitos}
            totalHabitos={totalHabitos}
            colorRitmo={colorRitmo}
            porcentajeRitmo={metricas?.porcentajeRitmo ?? 100}
            onToggle={handleToggle}
            onVerMasHabitos={handleVerMasHabitos}
            onEditarHabito={(hab) => void handleAbrirEditarActividad(hab)}
          />
        </div>
      ) : (
        <>
          {/* 2. Barra de Control Táctico Bento (Horizonte + Modo + Filtros) */}
          <div className="px-3.5 py-2.5 bg-[#080D1A] border-b border-slate-800/80 flex flex-col gap-2 shrink-0">
            {/* Fila Superior: Selector de Horizonte con sliding pill GPU */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#040711]/90 p-1 rounded-xl border border-slate-800/80 w-full">
                {(['HOY', 'MANANA', 'SEMANA'] as const).map((h) => {
                  const activo = horizonte === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHorizonte(h)}
                      className={`relative motion-ios-tactile flex-1 py-1.5 text-xs font-mono font-semibold rounded-lg transition-colors cursor-pointer ${
                        activo ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {activo && (
                        <motion.span
                          layoutId="cockpit-horizonte-pill"
                          transition={SPRING_IOS_TIGHT}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/40 pointer-events-none"
                        />
                      )}
                      <span className="relative z-10">
                        {h === 'HOY' ? 'Hoy' : h === 'MANANA' ? 'Mañana' : 'Semana'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fila Media: Modo de Vista con sliding pill GPU + Badge Turno Siguiente */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-[#040711]/90 p-0.5 rounded-xl border border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setModoVista('CHECKLIST')}
                  className={`relative motion-ios-tactile flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-lg transition-colors cursor-pointer ${
                    modoVista === 'CHECKLIST'
                      ? 'text-sky-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {modoVista === 'CHECKLIST' && (
                    <motion.span
                      layoutId="cockpit-agenda-vista-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/40 pointer-events-none"
                    />
                  )}
                  <ListTodo className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="relative z-10">Checklist</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModoVista('RIEL')}
                  className={`relative motion-ios-tactile flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono rounded-lg transition-colors cursor-pointer ${
                    modoVista === 'RIEL'
                      ? 'text-sky-300 font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {modoVista === 'RIEL' && (
                    <motion.span
                      layoutId="cockpit-agenda-vista-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/40 pointer-events-none"
                    />
                  )}
                  <Clock className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} />
                  <span className="relative z-10">Riel Horario</span>
                </button>
              </div>

              {metricas?.siguienteItem && (
                <div className="hidden sm:flex items-center gap-1.5 text-[10px] font-mono text-slate-400 truncate max-w-[200px] bg-[#040711]/60 px-2 py-1 rounded-lg border border-slate-800/80">
                  <span className="text-sky-400 font-bold shrink-0">Turno:</span>
                  <span className="truncate text-slate-200">{metricas?.siguienteItem?.titulo}</span>
                </div>
              )}
            </div>

            {/* Fila Inferior: Filtros tipo Ghost Controls */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none text-[10px] font-mono">
              {(['TODOS', 'TAREAS', 'HABITOS', 'VENCIDAS', 'FINANZAS'] as const).map((filtro) => {
                const activo = filtroTipo === filtro;
                return (
                  <button
                    key={filtro}
                    type="button"
                    onClick={() => setFiltroTipo(filtro)}
                    className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors cursor-pointer border ${
                      activo
                        ? 'bg-sky-950/50 text-sky-300 border-sky-500/40 font-semibold'
                        : 'text-slate-400 hover:text-slate-200 bg-[#040711]/60 border-slate-800/80'
                    }`}
                  >
                    {filtro === 'TODOS' && 'Todos'}
                    {filtro === 'TAREAS' && 'Tareas'}
                    {filtro === 'HABITOS' && 'Hábitos'}
                    {filtro === 'VENCIDAS' && 'Vencidas'}
                    {filtro === 'FINANZAS' && 'Finanzas'}
                  </button>
                );
              })}
            </div>
          </div>

      {/* 4. Cuerpo de Ejecución Táctica */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {cargando ? (
          <div className="flex flex-col items-center justify-center p-8 text-slate-400 space-y-2">
            <div className="w-6 h-6 rounded-full border-2 border-sky-500/20 border-t-sky-400 animate-spin" />
            <span className="text-xs font-mono">Sincronizando agenda...</span>
          </div>
        ) : modoVista === 'CHECKLIST' ? (
          /* ========================================================
             VISTA A: CHECKLIST TÁCTICO DARK COBALT (REQ-UI-33)
             ======================================================== */
          itemsFiltrados.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center space-y-3 bg-[#0D1526]/60 border border-dashed border-slate-800/80 rounded-xl my-2">
              <div className="w-10 h-10 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                <Calendar className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="space-y-1">
                <span className="text-xs font-semibold text-slate-200 block">
                  {horizonte === 'HOY'
                    ? 'Sin actividades programadas para hoy'
                    : `Sin actividades para el horizonte ${horizonte === 'MANANA' ? 'de mañana' : 'semanal'}`}
                </span>
                <span className="text-[11px] text-slate-400 block max-w-[240px]">
                  {filtroTipo !== 'TODOS'
                    ? `No hay elementos en el filtro "${filtroTipo}". Prueba cambiando a "Todos".`
                    : 'Estás al día con tus compromisos agendados.'}
                </span>
              </div>
              {horizonte === 'HOY' ? (
                <button
                  type="button"
                  onClick={() => setHorizonte('SEMANA')}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Ver Agenda de la Semana</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setHorizonte('HOY');
                    setFiltroTipo('TODOS');
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-800/80 text-xs font-medium transition-colors cursor-pointer"
                >
                  <span>Volver a Hoy</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {(itemsFiltrados || []).map((item) => {
                if (!item) return null;
                const estaCompletado = Boolean(item.completado);
                const esVencido = item.estadoRitmo === 'VENCIDO_PASADO' && !estaCompletado;
                const esFocus =
                  !estaCompletado &&
                  (item.estadoRitmo === 'FOCUS_ACTUAL' || item.id === itemFocoActivo?.id);
                const esHabito = item.tipo === 'HABITO';
                const esTarea = item.tipo === 'TAREA';
                const esIngreso = item.tipo === 'INGRESO';
                const esGasto = item.tipo === 'GASTO' || item.tipo === 'CUOTA';
                const wbs = obtenerIdentificadoresWbs(item);

                const badgeTipoClase = esHabito
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : esTarea
                  ? 'bg-sky-500/10 text-sky-300 border-sky-500/20'
                  : esIngreso
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20';

                return (
                  <div
                    key={`${item.tipo}-${item.id}-${item.fecha}-${item.horaInicio}`}
                    className={`group relative flex items-start gap-2.5 bg-[#0D1526]/90 border rounded-xl p-3.5 transition-colors ${
                      estaCompletado
                        ? 'border-slate-800/40 opacity-50'
                        : esFocus
                        ? 'border-sky-500/60 ring-1 ring-sky-500/20 hover:border-sky-400'
                        : esVencido
                        ? 'border-rose-500/40 hover:border-rose-400/60'
                        : 'border-slate-800/80 hover:border-sky-500/40'
                    }`}
                  >
                    {/* Objetivo táctil mínimo 36px exclusivo para completar tarea/actividad (REQ-UX-COCKPIT-IOS-F3) */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggle(item, e);
                      }}
                      title={estaCompletado ? `Reabrir ${item?.titulo || ''}` : `Completar ${item?.titulo || ''}`}
                      aria-label={estaCompletado ? `Desmarcar ${item?.titulo || ''}` : `Completar ${item?.titulo || ''}`}
                      className="motion-ios-tactile min-w-[36px] min-h-[36px] w-9 h-9 -ml-1.5 -mt-1 flex items-center justify-center rounded-lg hover:bg-slate-800/60 transition-colors cursor-pointer shrink-0"
                    >
                      <motion.span
                        key={estaCompletado ? 'done' : 'todo'}
                        initial={{ scale: 0.85, opacity: 0.75 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={SPRING_IOS_TIGHT}
                        className={`w-4.5 h-4.5 rounded-md border flex items-center justify-center transition-colors ${
                          estaCompletado
                            ? 'bg-emerald-500 border-emerald-400 text-slate-950 shadow-[0_0_8px_rgba(16,185,129,0.3)]'
                            : 'bg-slate-900/90 border-slate-600/80 text-transparent group-hover:border-sky-400'
                        }`}
                      >
                        <Check
                          className={`w-3 h-3 transition-opacity ${
                            estaCompletado ? 'opacity-100' : 'opacity-0'
                          }`}
                          strokeWidth={2.5}
                        />
                      </motion.span>
                    </button>

                    {/* Cuerpo de la tarjeta con Jerarquía WBS monoespaciada */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[11px] font-mono text-slate-400 truncate">
                          {wbs.textoLinea}
                        </span>
                        {!estaCompletado && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTareaFocoId(item.id);
                              setTabDock('BENTO');
                            }}
                            title="Llevar esta actividad al Bloque de Foco"
                            aria-label={`Enfocar ${item?.titulo || ''}`}
                            className={`min-w-[36px] min-h-[36px] -my-2 -mr-1.5 px-2 rounded-lg text-[10px] font-mono font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 ${
                              esFocus
                                ? 'text-sky-300 bg-sky-500/15 border border-sky-500/35'
                                : 'text-slate-400 hover:text-sky-300 hover:bg-slate-800/70'
                            }`}
                          >
                            <Target className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                            <span className="hidden sm:inline">{esFocus ? 'Foco' : 'Enfocar'}</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`text-xs font-semibold leading-snug break-words transition-colors ${
                            estaCompletado
                              ? 'line-through text-slate-500'
                              : esFocus
                              ? 'text-sky-100'
                              : 'text-slate-100 group-hover:text-white'
                          }`}
                        >
                          {item?.titulo || 'Sin título'}
                        </span>

                        {item.montoFormateado && (
                          <span
                            className={`shrink-0 px-1.5 py-0.5 rounded-md border font-mono tabular-nums text-[10px] font-bold ${
                              esIngreso
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            }`}
                          >
                            {esIngreso ? `+${item.montoFormateado}` : `-${item.montoFormateado}`}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 mt-2 flex-wrap text-[11px] font-mono tabular-nums text-slate-400">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${badgeTipoClase}`}
                        >
                          {esHabito ? (
                            <Flame className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esTarea ? (
                            <FolderKanban className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esIngreso ? (
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esGasto ? (
                            <TrendingDown className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : (
                            <Wallet className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          )}
                          <span>{item.codigoLegado || item.tipo}</span>
                        </span>

                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-900/80 border border-slate-800/80 text-slate-300 font-mono tabular-nums">
                          <Clock className="w-2.5 h-2.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                          <span>
                            {item.horaInicio}–{item.horaFin} ({item.duracionMinutos}m)
                          </span>
                        </span>

                        {esTarea && item.prioridad && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-900/70 text-slate-300 border border-slate-800/80 text-[10px]">
                            {item.prioridad}
                          </span>
                        )}

                        {(esGasto || esIngreso) && item.estadoEntidad && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md border text-[10px] font-semibold ${
                              estaCompletado
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/20'
                            }`}
                          >
                            {item.estadoEntidad}
                          </span>
                        )}

                        {esFocus && (
                          <span className="px-1.5 py-0.5 rounded-md bg-sky-500/15 text-sky-300 font-bold border border-sky-500/35 text-[10px]">
                            EN FOCO
                          </span>
                        )}

                        {esVencido && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-500/15 text-rose-300 font-bold border border-rose-500/30 text-[10px]">
                            VENCIDA
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : (
          /* ========================================================
             VISTA B: LIENZO TEMPORAL CONTINUO TIPO CALENDAR 24H (1536px)
             ======================================================== */
          <div className="space-y-2">
            {horizonte === 'SEMANA' && (
              <div
                id="cockpit-riel-semana-strip"
                className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none"
              >
                {diasRielSemana.map((dia) => {
                  const activo = fechaRielSemana === dia.fecha;
                  return (
                    <button
                      key={dia.fecha}
                      type="button"
                      onClick={() => {
                        setFechaRielSemana(dia.fecha);
                        setBloqueInspeccionadoId(null);
                      }}
                      className={`shrink-0 px-2.5 py-1.5 rounded-lg border font-mono tabular-nums text-[10.5px] flex items-center gap-1.5 transition-colors cursor-pointer ${
                        activo
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/50 font-semibold'
                          : 'bg-[#0D1526]/80 text-slate-400 border-slate-800/80 hover:text-slate-200 hover:border-slate-700'
                      }`}
                    >
                      <span>{dia.etiqueta}</span>
                      {dia.cantidad > 0 && (
                        <span
                          className={`px-1 py-0.2 rounded text-[9.5px] ${
                            activo ? 'bg-sky-500/25 text-sky-200' : 'bg-slate-800/90 text-slate-300'
                          }`}
                        >
                          {dia.cantidad}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {bloqueInspeccionado && (
              <div
                id="cockpit-riel-bloque-inspector"
                className="p-3 rounded-xl bg-[#0D1526] border border-sky-500/40 shadow-lg space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-mono tabular-nums text-sky-300 truncate">
                      {obtenerIdentificadoresWbs(bloqueInspeccionado).textoLinea} · {bloqueInspeccionado.horaInicio}–{bloqueInspeccionado.horaFin}
                    </div>
                    <div className="text-xs font-semibold text-slate-100 truncate mt-0.5">
                      {bloqueInspeccionado.titulo}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBloqueInspeccionadoId(null)}
                    className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/70 flex items-center justify-center cursor-pointer shrink-0"
                    aria-label="Cerrar inspección de bloque"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!esEventoTarjetaSintetico(bloqueInspeccionado) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        void handleToggle(bloqueInspeccionado, e);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                      <span>{bloqueInspeccionado.completado ? 'Reabrir' : 'Completar'}</span>
                    </button>
                  )}

                  {(bloqueInspeccionado.tipo === 'TAREA' || bloqueInspeccionado.tipo === 'HABITO') &&
                    !bloqueInspeccionado.completado && (
                      <button
                        type="button"
                        onClick={() => {
                          setTareaFocoId(bloqueInspeccionado.id);
                          setTabDock('BENTO');
                          setBloqueInspeccionadoId(null);
                        }}
                        className="h-8 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/35 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Play className="w-3 h-3" strokeWidth={2} />
                        <span>Enfocar Pomodoro</span>
                      </button>
                    )}

                  {bloqueInspeccionado.tipo === 'TAREA' && (
                    <button
                      type="button"
                      onClick={() => {
                        setTareaDetalleSeleccionada(bloqueInspeccionado);
                        setTabDock('BENTO');
                        setBloqueInspeccionadoId(null);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Ver detalle</span>
                    </button>
                  )}

                  {(bloqueInspeccionado.tipo === 'TAREA' || bloqueInspeccionado.tipo === 'HABITO') && (
                    <button
                      type="button"
                      onClick={() => {
                        if (bloqueInspeccionado.tipo === 'TAREA') {
                          handleAbrirEditarTarea(bloqueInspeccionado);
                        } else {
                          void handleAbrirEditarActividad(bloqueInspeccionado);
                        }
                        setBloqueInspeccionadoId(null);
                      }}
                      className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 hover:border-sky-500/40 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                      <span>Editar</span>
                    </button>
                  )}

                  {esItemReprogramableExpress(bloqueInspeccionado) && (
                    <>
                      <button
                        type="button"
                        disabled={reprogramandoBloque}
                        onClick={() => void handleReprogramarRapido(bloqueInspeccionado, 'MAS_1H')}
                        className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 disabled:opacity-50 text-sky-300 border border-slate-700/80 hover:border-sky-500/40 text-[11px] font-mono tabular-nums font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        title="Desplazar bloque +1 hora"
                      >
                        <Clock className="w-3 h-3" strokeWidth={1.75} />
                        <span>+1h</span>
                      </button>
                      <button
                        type="button"
                        disabled={reprogramandoBloque}
                        onClick={() => void handleReprogramarRapido(bloqueInspeccionado, 'MANANA')}
                        className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 disabled:opacity-50 text-amber-300 border border-slate-700/80 hover:border-amber-500/40 text-[11px] font-mono font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        title="Mover bloque para mañana conservando la hora"
                      >
                        <Calendar className="w-3 h-3" strokeWidth={1.75} />
                        <span>Mañana</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      handleAbrirEnPortalConDeepLink(bloqueInspeccionado);
                      setBloqueInspeccionadoId(null);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-slate-900/90 hover:bg-slate-800 text-slate-200 border border-slate-700/80 hover:border-sky-500/40 text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Abrir este elemento directamente en el Portal Web"
                  >
                    <ExternalLink className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                    <span>Abrir en Portal</span>
                  </button>
                </div>
              </div>
            )}

          <div
            id="cockpit-calendar-24h-canvas"
            className="relative min-h-[1536px] h-[1536px] border border-slate-800/60 rounded-2xl bg-[#040711]/95 overflow-hidden my-1 select-none"
            style={{ height: `${24 * ALTURA_HORA_PX}px`, minHeight: `${24 * ALTURA_HORA_PX}px` }}
          >
            {/* 1. Capa Base en Flujo Normal: 24 Horas Ininterrumpidas (00:00 a 23:00) con Array.from({ length: 24 }) */}
            <div className="relative w-full h-[1536px] min-h-[1536px] flex flex-col pointer-events-none">
              {Array.from({ length: 24 }, (_, idx) => {
                const slot = slotsHorarios[idx] || `${String(idx).padStart(2, '0')}:00`;
                const hSlot = slot.split(':')[0];
                const esHoraEnCurso = hSlot === horaActualH24;

                return (
                  <div
                    key={slot}
                    className={`flex items-stretch h-[64px] min-h-[64px] border-b border-slate-800/40 relative shrink-0 ${
                      esHoraEnCurso ? 'bg-sky-500/5 border-l-2 border-l-sky-400/50' : ''
                    }`}
                    style={{ height: `${ALTURA_HORA_PX}px`, minHeight: `${ALTURA_HORA_PX}px` }}
                  >
                    {/* Eje izquierdo de marcas horarias (00:00 a 23:00) */}
                    <div className="w-16 shrink-0 pr-2.5 pt-1.5 border-r border-slate-800/60 flex items-start justify-end">
                      <span
                        className={`text-[11px] font-mono tabular-nums tracking-tight leading-none ${
                          esHoraEnCurso ? 'text-sky-300 font-bold' : 'text-slate-400'
                        }`}
                      >
                        {slot}
                      </span>
                    </div>

                    {/* Guía intermedia tenue de media hora (:30) */}
                    <div className="flex-1 relative">
                      <div className="absolute left-0 right-0 top-1/2 border-b border-dashed border-slate-800/20" />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Banner informativo cuando el Riel no tiene bloques activos */}
            {bloquesCalendarPosicion.length === 0 && (
              <div className="absolute top-4 left-20 right-4 z-30 p-3.5 bg-[#0D1526]/90 border border-slate-800/80 rounded-xl flex items-center justify-between text-xs text-slate-300">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400 shrink-0">
                    <Calendar className="w-4 h-4" strokeWidth={1.75} />
                  </div>
                  <span className="font-mono text-xs">Sin bloques en el riel horario para {horizonte === 'HOY' ? 'hoy' : horizonte.toLowerCase()}</span>
                </div>
                {horizonte === 'HOY' && (
                  <button
                    type="button"
                    onClick={() => setHorizonte('SEMANA')}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/35 text-[10px] font-mono font-semibold hover:bg-sky-500/25 transition-colors cursor-pointer"
                  >
                    Ver Semana
                  </button>
                )}
              </div>
            )}

            {/* 2. Capa de Eventos Proporcionales Tipo Calendar */}
            <div className="absolute top-0 bottom-0 left-16 right-0">
              {/* 2a. Franjas de Descanso AMANECER / NOCHE (REQ-SUENO-04: z-[1] sin alterar bloquesCalendarPosicion) */}
              {franjasSuenoRiel.map((franja) => {
                const topPx = (franja.inicioMin / 60) * ALTURA_HORA_PX;
                const heightPx = Math.max(22, ((franja.finMin - franja.inicioMin) / 60) * ALTURA_HORA_PX);
                return (
                  <div
                    key={`cockpit-sueno-${fechaRielActiva}-${franja.tramo}`}
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(135deg, rgba(99,102,241,0.08) 0px, rgba(99,102,241,0.08) 6px, transparent 6px, transparent 14px)',
                      top: `${topPx}px`,
                      height: `${heightPx}px`
                    }}
                    className={`absolute inset-x-0 z-[1] pointer-events-none border-y border-indigo-500/20 ${
                      franja.esPlan ? 'border-dashed' : 'border-solid'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('light');
                        abrirModalControlSueno({
                          fechaClave: franja.fechaClaveDestino,
                          tabInicial: 'HOY'
                        });
                      }}
                      className="pointer-events-auto relative z-[2] m-1 px-1.5 py-0.5 rounded-md bg-[#0D1526]/90 border border-indigo-500/30 hover:border-indigo-400/60 text-indigo-200/90 text-[10px] font-mono tabular-nums inline-flex items-center gap-1 transition cursor-pointer"
                      title={`Editar descanso (${franja.etiqueta})`}
                    >
                      {franja.tramo === 'AMANECER' ? (
                        <Sunrise className="w-3 h-3 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      ) : (
                        <Moon className="w-3 h-3 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      )}
                      <span>{franja.etiqueta}</span>
                    </button>
                  </div>
                );
              })}

              {/* 2b. Bloques de Siestas del día en Riel 24H (no productivos, abren ModalControlSueno) */}
              {siestasRiel.map((siesta) => {
                const startMin = horaAMinutos(siesta.hora_inicio);
                const durMin = Math.max(15, Number(siesta.duracion_min) || 20);
                const topPx = (startMin / 60) * ALTURA_HORA_PX;
                const heightPx = Math.max(24, (durMin / 60) * ALTURA_HORA_PX - 2);
                const tituloSiesta =
                  siesta.tipo === 'POWER_NAP'
                    ? `Power Nap · ${durMin}m`
                    : siesta.tipo === 'CICLO'
                    ? `Siesta ciclo · ${durMin}m`
                    : `Siesta · ${durMin}m`;
                return (
                  <button
                    key={`cockpit-siesta-${siesta.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic('light');
                      abrirModalControlSueno({
                        fechaClave: fechaRielActiva,
                        tabInicial: 'HOY'
                      });
                    }}
                    style={{
                      top: `${topPx}px`,
                      height: `${heightPx}px`
                    }}
                    className="absolute left-1 right-1 z-[8] rounded-xl border border-indigo-500/35 bg-[#0f172a]/90 hover:border-indigo-400/60 px-2.5 py-1 text-left flex items-center justify-between gap-2 transition cursor-pointer overflow-hidden"
                    title={`${tituloSiesta} (${siesta.hora_inicio}-${siesta.hora_fin})`}
                  >
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-200 truncate">
                      <Moon className="w-3 h-3 text-indigo-300 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">{tituloSiesta}</span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-indigo-300/80 shrink-0">
                      {siesta.hora_inicio}-{siesta.hora_fin}
                    </span>
                  </button>
                );
              })}

              {(bloquesCalendarPosicion || []).map(({ item, topPx, heightPx, colIndex, totalCols }) => {
                if (!item) return null;
                const estaCompletado = Boolean(item.completado);
                const esFocus =
                  !estaCompletado &&
                  (item.estadoRitmo === 'FOCUS_ACTUAL' || item.id === itemFocoActivo?.id);
                const esHabito = item.tipo === 'HABITO';
                const esTarea = item.tipo === 'TAREA';
                const esIngreso = item.tipo === 'INGRESO';
                const esGasto = item.tipo === 'GASTO' || item.tipo === 'CUOTA';
                const widthPct = 100 / totalCols;
                const leftPct = colIndex * widthPct;
                const esCompacto = heightPx < 44;
                const wbs = obtenerIdentificadoresWbs(item);

                const badgeTipoClase = esHabito
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : esTarea
                  ? 'bg-sky-500/10 text-sky-300 border-sky-500/20'
                  : esIngreso
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20';

                return (
                  <div
                    key={`cal-${item.tipo}-${item.id}-${item.fecha}-${item.horaInicio}`}
                    onClick={() =>
                      setBloqueInspeccionadoId((prev) => (prev === item.id ? null : item.id))
                    }
                    style={{
                      top: `${topPx}px`,
                      height: `${heightPx}px`,
                      left: `calc(${leftPct}% + 4px)`,
                      width: `calc(${widthPct}% - 8px)`
                    }}
                    title={`${wbs.textoLinea} · ${item?.titulo || ''} (${item?.horaInicio || ''}-${item?.horaFin || ''})`}
                    className={`group absolute rounded-xl border px-2.5 py-1.5 text-xs cursor-pointer bg-[#0D1526]/90 transition-colors overflow-hidden flex items-start justify-between gap-2 z-10 hover:z-20 ${
                      bloqueInspeccionadoId === item.id
                        ? 'border-sky-400 ring-1 ring-sky-400/40'
                        : estaCompletado
                        ? 'border-slate-800/40 opacity-50'
                        : esFocus
                        ? 'border-sky-500/60 ring-1 ring-sky-500/20'
                        : 'border-slate-800/80 hover:border-sky-500/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-semibold shrink-0 border ${badgeTipoClase}`}
                        >
                          {esHabito ? (
                            <Flame className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esTarea ? (
                            <FolderKanban className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esIngreso ? (
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : esGasto ? (
                            <TrendingDown className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          ) : (
                            <Wallet className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                          )}
                          <span>{item.codigoLegado || item.tipo}</span>
                        </span>

                        <span
                          className={`font-semibold truncate leading-tight transition-colors ${
                            esCompacto ? 'text-[10.5px]' : 'text-xs'
                          } ${
                            estaCompletado
                              ? 'line-through text-slate-500'
                              : esFocus
                              ? 'text-sky-100'
                              : 'text-slate-100 group-hover:text-white'
                          }`}
                        >
                          {item?.titulo || 'Sin título'}
                        </span>

                        {item.montoFormateado && (
                          <span
                            className={`ml-auto shrink-0 px-1.5 py-0.5 rounded border font-mono tabular-nums text-[10px] font-bold ${
                              esIngreso
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            }`}
                          >
                            {esIngreso ? `+${item.montoFormateado}` : `-${item.montoFormateado}`}
                          </span>
                        )}
                      </div>

                      {!esCompacto && (
                        <div className="flex items-center gap-1.5 mt-0.5 text-[11px] font-mono tabular-nums text-slate-400 truncate">
                          <span className="truncate">{wbs.textoLinea}</span>
                          <span>·</span>
                          <span className="text-slate-300 shrink-0">
                            {item.horaInicio}–{item.horaFin}
                          </span>
                        </div>
                      )}
                    </div>

                    {esEventoTarjetaSintetico(item) ? (
                      <span
                        title="Evento informativo de Tarjeta de Crédito"
                        className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 text-amber-400/90 bg-amber-500/10 border border-amber-500/25"
                      >
                        <CreditCard className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggle(item, e);
                        }}
                        title={estaCompletado ? `Reabrir ${item?.titulo || ''}` : `Completar ${item?.titulo || ''}`}
                        aria-label={estaCompletado ? `Desmarcar ${item?.titulo || ''}` : `Completar ${item?.titulo || ''}`}
                        className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 hover:bg-slate-800/60 transition-colors cursor-pointer"
                      >
                        <span
                          className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                            estaCompletado
                              ? 'bg-emerald-500 border-emerald-400 text-slate-950'
                              : 'bg-slate-900/90 border-slate-700/80 text-transparent group-hover:border-sky-400'
                          }`}
                        >
                          <Check
                            className={`w-3 h-3 transition-opacity ${
                              estaCompletado ? 'opacity-100' : 'opacity-0'
                            }`}
                            strokeWidth={2.5}
                          />
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 3. Línea de Hora Actual en Vivo Global */}
            <div
              id="cockpit-live-time-indicator"
              ref={slotActualRef}
              className="absolute left-0 right-0 z-30 pointer-events-none flex items-center"
              style={{ top: `${topLineaActualPx}px` }}
            >
              <div className="w-16 shrink-0 pr-1.5 flex items-center justify-end">
                <span className="px-1.5 py-0.5 rounded bg-[#080D1A] border border-rose-500/50 text-rose-300 font-mono tabular-nums text-[9.5px] font-bold whitespace-nowrap leading-none">
                  {horaActualAmPm}
                </span>
              </div>

              <span className="relative -ml-1 flex h-2 w-2 shrink-0 rounded-full bg-rose-500 z-10" />

              <div className="flex-1 h-[1px] bg-rose-500/60" />
            </div>
          </div>
          </div>
        )}
      </div>
        </>
      )}

      {/* 5. Footer con Resumen Tabular */}
      <div className="px-3.5 py-2 border-t border-slate-800/80 bg-[#080D1A] flex items-center justify-between text-[11px] font-mono text-slate-400 shrink-0">
        <div className="flex items-center gap-2">
          <span>Fecha: <strong className="text-slate-200 tabular-nums">{fechaActual}</strong></span>
        </div>
        <div className="flex items-center gap-2">
          <span>
            Ritmo:{' '}
            <strong className="font-mono tabular-nums text-slate-100 font-bold">
              {metricas?.porcentajeRitmo ?? 100}%
            </strong>
          </span>
        </div>
      </div>
    </div>
  );

  // Bloque compartido de modales portalizados para ambas ramas (Electron HUD y Web) (REQ-FIX-COCKPIT-CHECK-F1 / REQ-COCKPIT-02)
  const cockpitModals = (
    <>
      {modalTareaFlowAbierto && (
        <ModalTareaFlow
          isOpen={modalTareaFlowAbierto}
          onClose={() => {
            setModalTareaFlowAbierto(false);
            setTareaEditarId(null);
          }}
          tareaId={tareaEditarId}
          initialTitulo={tareaEditarId ? undefined : inputQuickAddTarea}
          initialProyectoCodigo={tareaEditarId ? undefined : proyectoQuickAdd}
          onGuardado={() => {
            marcarMutacionLocalCockpit();
            const eraCreacion = !tareaEditarId;
            setModalTareaFlowAbierto(false);
            setTareaEditarId(null);
            if (eraCreacion) {
              setInputQuickAddTarea('');
              setQuickAddTareaAbierto(false);
            }
          }}
        />
      )}

      {actividadEditarModal && (
        <ModalActividadFlow
          isOpen={Boolean(actividadEditarModal)}
          actividadEditar={actividadEditarModal}
          onClose={() => setActividadEditarModal(null)}
          onGuardadoExitoso={() => {
            marcarMutacionLocalCockpit();
            setActividadEditarModal(null);
          }}
        />
      )}

      {itemMoraModal && (
        <ModalDecisionMoraHabito
          isOpen={Boolean(itemMoraModal)}
          onClose={() => setItemMoraModal(null)}
          actividad={itemMoraModal.raw as ActividadPersonal}
          onElegirModo={handleConfirmarModoMoraCockpit}
        />
      )}
    </>
  );

  // MODO DESACOPLADO DIRECTO (widget standalone ?mode=hud)
  if (modoForzadoDesacoplado) {
    if (!cockpitAbierto && !pipWindow) {
      return (
        <div className="w-full h-full bg-transparent flex items-center justify-center p-0 select-none overflow-hidden font-sans">
          <motion.div
            key="hud-capsule-shell"
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.12, ease: EASE_IOS }}
            className="relative w-full h-10 rounded-full bg-[#080D1A] overflow-hidden transform-gpu will-change-[transform,opacity]"
          >
            <div
              style={esWidgetNativo ? DRAG_REGION_STYLE : undefined}
              className={`w-full h-full rounded-full border ${
                tiempoExpirado
                  ? 'border-amber-500 bg-amber-500/20 ring-2 ring-amber-500/50 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                  : pomodoroCorriendo && faseActual !== 'TRABAJO'
                  ? 'border-emerald-500/60 ring-1 ring-emerald-500/20'
                  : pomodoroCorriendo
                  ? 'border-sky-500/60 ring-1 ring-sky-500/20'
                  : 'border-slate-800/80 hover:border-sky-500/40'
              } flex items-center justify-between px-3 py-1 transition-[border-color,box-shadow] duration-150 cursor-grab active:cursor-grabbing group select-none`}
              title="Cockpit Flotante OS (arrastrar para mover / clic para desplegar)"
            >
            {/* Lado Izquierdo: Icono Principal o BellRing en Alerta */}
            <div className="flex items-center gap-1.5 shrink-0" style={esWidgetNativo ? NO_DRAG_REGION_STYLE : undefined}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleAbrirCockpit();
                }}
                className="relative flex items-center justify-center p-1 rounded-full text-sky-400 hover:text-sky-300 hover:bg-slate-800/70 transition-colors cursor-pointer shrink-0"
                title="Desplegar Dock Bento"
                aria-label="Desplegar Dock Bento"
              >
                {tiempoExpirado ? (
                  <BellRing className="w-4 h-4 text-amber-400 animate-bounce shrink-0" strokeWidth={2} />
                ) : (
                  <>
                    <Gauge className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span className="absolute top-0 right-0 inline-flex rounded-full h-2 w-2 bg-sky-400" />
                  </>
                )}
              </button>
            </div>

            {/* Zona Principal Central: Display de Tiempo, Ritmo y Foco */}
            <div
              onClick={() => handleAbrirCockpit()}
              style={esWidgetNativo ? NO_DRAG_REGION_STYLE : undefined}
              className="flex-1 flex items-center justify-between gap-2 min-w-0 px-1.5 cursor-pointer"
              title="Clic para desplegar Dock Bento"
            >
              <div className="flex items-center gap-1.5 shrink-0">
                {tiempoExpirado ? (
                  <span className="font-mono tabular-nums text-amber-300 text-xs font-bold tracking-tight animate-pulse">
                    00:00
                  </span>
                ) : pomodoroCorriendo || pomodoroSegundos !== pomodoroTotal ? (
                  <div className="flex items-center gap-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        pomodoroCorriendo
                          ? faseActual !== 'TRABAJO'
                            ? 'bg-emerald-400'
                            : 'bg-sky-400'
                          : 'bg-amber-400'
                      }`}
                    />
                    <span className="font-mono tabular-nums text-slate-100 text-xs font-bold tracking-tight">
                      {tiempoPomodoroStr}
                    </span>
                    {faseActual !== 'TRABAJO' && (
                      <span className="text-[9px] font-mono font-bold text-emerald-300 uppercase">
                        Desc
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-xs font-bold font-mono tabular-nums text-slate-100">
                    {horaActual}
                  </span>
                )}
                <div className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-bold border ${colorRitmo}`}>
                  {metricas?.porcentajeRitmo ?? 100}%
                </div>
                {alerta15m && !tiempoExpirado && (
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0"
                    title={`Próximo en ${alerta15m.minutosFaltantes} min: ${alerta15m.item.titulo} (${alerta15m.item.horaInicio})`}
                  >
                    En {alerta15m.minutosFaltantes}m
                  </span>
                )}
                {!alerta15m &&
                  !tiempoExpirado &&
                  !pomodoroCorriendo &&
                  (estadoWindDown.fase === 'WIND_DOWN' || estadoWindDown.fase === 'HORA_DORMIR') && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-medium border inline-flex items-center gap-1 shrink-0 truncate max-w-[92px] ${
                        estadoWindDown.fase === 'WIND_DOWN'
                          ? 'bg-amber-500/15 text-amber-200 border-amber-500/35'
                          : 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                      }`}
                      title={estadoWindDown.tooltip}
                    >
                      <Moon className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="truncate">
                        {estadoWindDown.fase === 'WIND_DOWN' && estadoWindDown.minutosHastaDormir !== null
                          ? `${estadoWindDown.minutosHastaDormir}m`
                          : 'Dormir'}
                      </span>
                    </span>
                  )}
              </div>

              <div className="flex items-center gap-1 min-w-0 truncate text-[11px] text-slate-300 font-sans border-l border-slate-800/80 pl-2">
                <span className="truncate">
                  {tiempoExpirado
                    ? 'FINALIZADO'
                    : itemFocoActivo
                    ? itemFocoActivo.titulo
                    : 'Modo Libre'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0 ml-1" style={esWidgetNativo ? NO_DRAG_REGION_STYLE : undefined}>
              {tiempoExpirado && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResetPomodoro();
                  }}
                  className="w-6 h-6 min-w-0 min-h-0 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-[0_0_10px_rgba(245,158,11,0.4)]"
                  title="Reiniciar temporizador"
                  aria-label="Reiniciar temporizador"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.25} />
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.desktopWidget?.close) {
                    window.desktopWidget.close();
                  } else if (onCerrarDesacoplado) {
                    onCerrarDesacoplado();
                  }
                }}
                className="p-1 rounded-full text-slate-500 hover:text-rose-400 hover:bg-slate-800/80 transition-colors cursor-pointer"
                title="Ocultar a la bandeja"
                aria-label="Ocultar a la bandeja"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
            </div>
            {(pomodoroCorriendo || pomodoroSegundos !== pomodoroTotal || tiempoExpirado) && (
              <div
                aria-hidden="true"
                className="absolute bottom-0 left-3 right-3 h-[2px] bg-slate-900/90 pointer-events-none overflow-hidden rounded-full"
              >
                <div
                  className={`h-full transition-[width] duration-300 ease-out ${
                    tiempoExpirado
                      ? 'bg-amber-400'
                      : faseActual !== 'TRABAJO'
                      ? 'bg-emerald-400'
                      : 'bg-sky-400'
                  }`}
                  style={{ width: `${tiempoExpirado ? 100 : pctPomodoro}%` }}
                />
              </div>
            )}
          </motion.div>
        </div>
      );
    }

    return (
      <div className={`w-full h-full ${esWidgetNativo ? 'bg-transparent p-0' : 'bg-[#040711] p-2'} flex items-center justify-center font-sans select-none overflow-hidden`}>
        {pipWindow &&
          createPortal(
            <div className="w-screen h-screen max-w-full max-h-full flex flex-col bg-[#040711] p-2 box-border overflow-hidden">
              <CockpitInternalErrorBoundary>
                {cockpitContent}
              </CockpitInternalErrorBoundary>
            </div>,
            pipWindow.document.body
          )}
        {pipWindow ? (
          <div className="flex flex-col items-center justify-center text-center p-6 space-y-3 bg-[#0D1526]/90 border border-slate-800/80 rounded-xl max-w-sm">
            <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Gauge className="w-6 h-6" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100 uppercase font-mono">Cockpit Desacoplado</h3>
              <p className="text-xs text-slate-400 mt-1">El Cockpit se está ejecutando en la ventana flotante Always-on-Top.</p>
            </div>
            <button
              type="button"
              onClick={() => pipWindow.focus()}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/35 text-xs font-semibold hover:bg-sky-500/25 transition-colors cursor-pointer"
            >
              Enfocar Ventana PiP
            </button>
          </div>
        ) : (
          <motion.div
            key="hud-dock-shell"
            style={{ transformOrigin: 'top right' }}
            initial={prefersReducedMotion || !esElectronNativo ? false : { opacity: 0, scale: 0.96, y: -4 }}
            animate={
              replegandoDock
                ? {
                    opacity: 0,
                    scale: 0.97,
                    y: -4,
                    transition: { duration: 0.12, ease: EASE_IOS_EXIT }
                  }
                : {
                    opacity: 1,
                    scale: 1,
                    y: 0,
                    transition: SPRING_IOS_TIGHT
                  }
            }
            className="w-full h-full flex items-center justify-center transform-gpu will-change-[transform,opacity]"
          >
            <CockpitInternalErrorBoundary>
              {cockpitContent}
            </CockpitInternalErrorBoundary>
          </motion.div>
        )}
        {cockpitModals}
      </div>
    );
  }

  // Si hay un widget nativo de escritorio activo en Windows y el Cockpit web no está abierto ni en PiP,
  // se oculta la cápsula web para evitar duplicidad visual en pantalla
  if (!esWidgetNativo && !modoForzadoDesacoplado && hayWidgetDeEscritorioActivo && !cockpitAbierto && !pipWindow) {
    return null;
  }

  // MODO NORMAL DE LA APLICACIÓN PRINCIPAL
  return (
    <>
      {pipWindow &&
        createPortal(
          <div className="w-screen h-screen max-w-full max-h-full flex flex-col bg-[#040711] p-2 box-border overflow-hidden">
            <CockpitInternalErrorBoundary>
              {cockpitContent}
            </CockpitInternalErrorBoundary>
          </div>,
          pipWindow.document.body
        )}

      {/* A. CÁPSULA EN REPOSO (FLOATING PILL) */}
      {(!cockpitAbierto || pipWindow) && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          style={{
            touchAction: 'none',
            ...(posicionWeb && typeof window !== 'undefined' && window.innerWidth >= 768
              ? { left: `${posicionWeb.x}px`, top: `${posicionWeb.y}px`, bottom: 'auto', right: 'auto' }
              : {})
          }}
          className={`fixed ${
            !posicionWeb || (typeof window !== 'undefined' && window.innerWidth < 768)
              ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-4 sm:left-6 md:bottom-6 md:left-auto md:right-28'
              : ''
          } z-[9998] pointer-events-auto h-10 rounded-full bg-[#080D1A] cursor-grab active:cursor-grabbing group select-none`}
          title={pipWindow ? "Cockpit activo Always-on-Top (clic para enfocar)" : "Arrastrar para mover libremente / Clic para abrir Cockpit"}
        >
          <div
            className={`w-full h-full px-3 py-1 rounded-full border flex items-center gap-2 transition-[border-color,box-shadow] duration-150 ${
              tiempoExpirado
                ? 'border-amber-500 bg-amber-500/20 ring-2 ring-amber-500/50 shadow-[0_0_20px_rgba(245,158,11,0.35)]'
                : pomodoroCorriendo
                ? 'border-sky-500/60 ring-1 ring-sky-500/20'
                : 'border-slate-800/80 hover:border-sky-500/40'
            }`}
          >
          <div className="relative flex items-center justify-center shrink-0">
            {tiempoExpirado ? (
              <BellRing className="w-4 h-4 text-amber-400 animate-bounce shrink-0" strokeWidth={2} />
            ) : (
              <>
                <Gauge className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
                <span className="absolute -top-0.5 -right-0.5 inline-flex rounded-full h-2 w-2 bg-sky-400" />
              </>
            )}
          </div>

          {tiempoExpirado ? (
            <span className="font-mono tabular-nums text-amber-300 text-xs font-bold tracking-tight animate-pulse">
              00:00
            </span>
          ) : pomodoroCorriendo || pomodoroSegundos !== pomodoroTotal ? (
            <div className="flex items-center gap-1">
              <span className={`w-1.5 h-1.5 rounded-full ${pomodoroCorriendo ? 'bg-sky-400' : 'bg-amber-400'}`} />
              <span className="font-mono tabular-nums text-slate-100 text-xs font-bold tracking-tight">
                {tiempoPomodoroStr}
              </span>
            </div>
          ) : (
            <span className="text-xs font-bold font-mono tabular-nums text-slate-100">
              {horaActual}
            </span>
          )}

          <div
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums font-bold border ${colorRitmo}`}
          >
            {metricas?.porcentajeRitmo ?? 100}%
          </div>

          {itemFocoActivo && !tiempoExpirado && (
            <div className="hidden md:flex items-center gap-1 max-w-[140px] truncate text-[11px] text-slate-300 font-sans border-l border-slate-800 pl-2">
              <span className="truncate">{itemFocoActivo.titulo}</span>
            </div>
          )}

          {tiempoExpirado && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetPomodoro();
              }}
              className="w-6 h-6 min-w-0 min-h-0 rounded-full bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-[0_0_10px_rgba(245,158,11,0.4)]"
              title="Reiniciar temporizador"
              aria-label="Reiniciar temporizador"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={2.25} />
            </button>
          )}

          {pipWindow && (
            <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-sky-400 bg-sky-950/60 border border-sky-500/30 px-1.5 py-0.5 rounded-full">
              PiP
            </span>
          )}
          </div>
        </div>
      )}

      {/* B. COCKPIT DESPLEGADO con transición GPU limpia (REQ-UX-COCKPIT-IOS-F3) */}
      <AnimatePresence>
        {cockpitAbierto && !pipWindow && (
          <motion.div
            key="cockpit-expanded-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.15, ease: EASE_IOS } }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            className="fixed inset-0 md:inset-auto md:bottom-6 md:right-6 z-[10000] flex items-end md:items-start justify-center md:justify-end bg-black/50 md:bg-transparent backdrop-blur-xs md:backdrop-blur-none pointer-events-auto will-change-[opacity]"
          >
            {/* Backdrop móvil para cerrar */}
            <div
              className="md:hidden absolute inset-0 -z-10 cursor-pointer pointer-events-auto"
              onClick={() => setCockpitAbierto(false)}
            />
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.16, ease: EASE_IOS } }}
              exit={{ opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
              className="w-full md:w-auto origin-bottom-right pointer-events-auto will-change-[transform,opacity]"
            >
              <CockpitInternalErrorBoundary>
                {cockpitContent}
              </CockpitInternalErrorBoundary>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* C y D. MODALES PORTALIZADOS COMPARTIDOS (TareaFlow y Decisión de Mora) */}
      {cockpitModals}
    </>
  );
};

export default DailyCockpit;
