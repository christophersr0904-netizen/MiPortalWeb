import React, { useEffect, useState, lazy, Suspense, useTransition } from 'react';
import { MotionConfig, motion, AnimatePresence } from 'motion/react';
import { EASE_IOS, EASE_IOS_EXIT, SPRING_IOS_TIGHT, TRANSITION_VIEW, DURATION_VIEW } from './constants/motionPresets';
import { SkeletonVistaCobalt } from './components/UI/SkeletonVistaCobalt';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronRight, Pause, Play, Square, Timer, X } from 'lucide-react';
import { HeaderMaestro, type VistaGlobal } from './components/Layout/HeaderMaestro';
import { BottomNavMobile } from './components/Layout/BottomNavMobile';
import { WidgetIdeasBubble, marcarIdeaConvertida } from './components/Ideas/WidgetIdeasBubble';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useUndoDelete } from './hooks/useUndoDelete';
import { db, inicializarDatosSemillaSiVacio } from './db/db';
import { syncManager } from './services/syncManager';
import type {
  ActividadPersonal,
  GastoRecord,
  IngresoRecord,
  NotaRecord,
  TareaRecord,
  VinculoEntidad
} from './types';
import { resolverDestinoNavegacionEntidad } from './utils/mencionesNotasHelpers';
import type { CalendarSlotPrefill } from './hooks/useCalendarEngine';
import { UndoDeleteProvider } from './context/UndoDeleteContext';
import { NotasVinculadasProvider } from './context/NotasVinculadasContext';
import {
  PomodoroGlobalProvider,
  usePomodoroGlobal,
  formatearSegundosMMSS
} from './context/PomodoroGlobalContext';
import { UndoToastContainer } from './components/UI/UndoToastContainer';
import {
  EVENTO_ABRIR_SUENO,
  type AbrirSuenoEventDetail,
  type SuenoTabId
} from './utils/suenoUiHelpers';
import { mostrarToastCobalt } from './utils/toastCobalt';
import { triggerHaptic } from './utils/haptics';

function esDesktopWidgetWindow(): boolean {
  if (typeof window === 'undefined') return false;
  return (window as Window & { IS_DESKTOP_WIDGET?: boolean }).IS_DESKTOP_WIDGET === true;
}

// ErrorBoundary global para blindar tanto el Cockpit como el Portal contra pantallas azules vacías
interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
}

// ErrorBoundary granular por vista para aislar fallos de renderizado y permitir recuperación sin recargar la app (REQ-HARDENING-P0-01)
interface ViewErrorBoundaryProps {
  children: React.ReactNode;
  vistaNombre: string;
  onReset?: () => void;
}

export class ViewErrorBoundary extends React.Component<
  ViewErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ViewErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[ViewErrorBoundary:${this.props.vistaNombre}] Fallo de renderizado:`, error, info);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: undefined });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="w-full h-full min-h-[380px] flex flex-col items-center justify-center p-6 bg-[#040711] text-slate-200 select-none">
          <div className="max-w-md w-full p-6 rounded-2xl bg-[#0D1526] border border-rose-500/40 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.8),0_8px_10px_-6px_rgba(244,63,94,0.18)] space-y-4 text-center">
            <div className="w-10 h-10 mx-auto rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <span className="font-mono font-bold text-base">!</span>
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-200">
                Error en la vista {this.props.vistaNombre}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                La vista encontró un error inesperado al renderizarse. El resto del portal sigue funcionando con normalidad.
              </p>
            </div>
            {this.state.error && (
              <pre className="p-3 rounded-lg bg-[#020617] border border-rose-500/20 text-[10px] font-mono text-rose-300 text-left max-h-32 overflow-auto whitespace-pre-wrap break-words">
                {this.state.error.message}
              </pre>
            )}
            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 text-xs font-bold transition-colors cursor-pointer active:scale-95"
              >
                Reintentar vista
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

class CockpitErrorBoundary extends React.Component<
  { children: React.ReactNode; scope?: 'Cockpit' | 'Portal' },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode; scope?: 'Cockpit' | 'Portal' }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${this.props.scope || 'Cockpit'} ErrorBoundary]`, error, info);
  }

  render() {
    if (this.state.hasError) {
      const scopeLabel = this.props.scope === 'Portal' ? 'el Portal Principal' : 'el Cockpit';
      return (
        <div className="w-full h-full min-h-screen flex flex-col items-center justify-center p-6 bg-[#040711] text-slate-200 font-sans text-xs select-none">
          <div className="max-w-xl w-full p-5 rounded-2xl bg-[#0D1526] border border-rose-500/40 shadow-2xl space-y-3">
            <p className="font-bold text-sm text-rose-400">Error al montar {scopeLabel}</p>
            <pre className="p-3 rounded-lg bg-[#020617] border border-rose-500/30 text-[11px] font-mono text-rose-200 text-left max-w-full max-h-60 overflow-auto whitespace-pre-wrap break-words">
              {this.state.error?.stack || this.state.error?.message || 'Error desconocido'}
            </pre>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-bold cursor-pointer"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    if ('serviceWorker' in navigator) {
                      const regs = await navigator.serviceWorker.getRegistrations();
                      await Promise.all(regs.map((r) => r.unregister()));
                    }
                    if ('caches' in window) {
                      const keys = await caches.keys();
                      await Promise.all(keys.map((k) => caches.delete(k)));
                    }
                  } finally {
                    window.location.reload();
                  }
                }}
                className="px-3.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-bold cursor-pointer"
              >
                Limpiar Caché SW y Recargar
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// Carga diferida con code-splitting para optimización drástica de bundle (REQ-SYS-001-F7)
const ViewKanban = lazy(() =>
  import('./components/Views/ViewKanban').then((m) => ({ default: m.ViewKanban }))
);
const ViewCalendario = lazy(() =>
  import('./components/Views/ViewCalendario').then((m) => ({ default: m.ViewCalendario }))
);
const ViewPortafolio = lazy(() =>
  import('./components/Views/ViewPortafolio').then((m) => ({ default: m.ViewPortafolio }))
);
const ViewHabitos = lazy(() =>
  import('./components/Views/ViewHabitos').then((m) => ({ default: m.ViewHabitos }))
);
const ViewNotas = lazy(() =>
  import('./components/Views/ViewNotas').then((m) => ({ default: m.ViewNotas }))
);
const ViewDetalle360 = lazy(() =>
  import('./components/Views/ViewDetalle360').then((m) => ({ default: m.ViewDetalle360 }))
);
const ViewFinanzas = lazy(() =>
  import('./components/Views/ViewFinanzas').then((m) => ({ default: m.ViewFinanzas }))
);

// Carga diferida de modales pesados y DailyCockpit bajo demanda (REQ-PERF-FLUIDITY-02)
const DailyCockpit = lazy(() =>
  import('./components/Cockpit/DailyCockpit').then((m) => ({ default: m.DailyCockpit }))
);
const ModalTareaFlow = lazy(() =>
  import('./components/Modals/ModalTareaFlow').then((m) => ({ default: m.ModalTareaFlow }))
);
const ModalActividadFlow = lazy(() =>
  import('./components/Modals/ModalActividadFlow').then((m) => ({ default: m.ModalActividadFlow }))
);
const ModalNuevoProyecto = lazy(() =>
  import('./components/Modals/ModalNuevoProyecto').then((m) => ({ default: m.ModalNuevoProyecto }))
);
const ModalGasto = lazy(() =>
  import('./components/Modals/ModalGasto').then((m) => ({ default: m.ModalGasto }))
);
const ModalIngreso = lazy(() =>
  import('./components/Modals/ModalIngreso').then((m) => ({ default: m.ModalIngreso }))
);
const EditorNotaModal = lazy(() =>
  import('./components/Notas/EditorNotaModal').then((m) => ({ default: m.EditorNotaModal }))
);
const AsistenteIaModal = lazy(() =>
  import('./components/IA/AsistenteIaModal').then((m) => ({ default: m.AsistenteIaModal }))
);
const ModalExportarPdf = lazy(() =>
  import('./components/Modals/ModalExportarPdf').then((m) => ({ default: m.ModalExportarPdf }))
);
const ModalAtajosTeclado = lazy(() =>
  import('./components/Modals/ModalAtajosTeclado').then((m) => ({ default: m.ModalAtajosTeclado }))
);
const ModalControlSueno = lazy(() => import('./components/Sueno/ModalControlSueno'));

const getVistaDesdeHash = (): VistaGlobal => {
  if (typeof window === 'undefined') return 'kanban';
  const rawHash = window.location.hash.replace(/^#/, '').toLowerCase().trim();
  const vistasValidas: VistaGlobal[] = ['kanban', 'calendario', 'portafolio', 'habitos', 'financiero', 'detalle', 'notas'];
  if (vistasValidas.includes(rawHash as VistaGlobal)) {
    return rawHash as VistaGlobal;
  }
  return 'kanban';
};

const VistaCargandoFallback: React.FC = () => <SkeletonVistaCobalt />;
const EMPTY_TAREAS_FOCO: TareaRecord[] = [];

/** Barra de estado flotante compacta para tareas en progreso y Pomodoro global (REQ-OPS-28 / REQ-KANBAN-08 / REQ-CALENDARIO-05). */
const BarraFocoTareasEnProgreso: React.FC<{
  onAbrirTarea: (tareaId: string) => void;
  onAbrirHabitos?: () => void;
}> = React.memo(({ onAbrirTarea, onAbrirHabitos }) => {
  const { estaOculto } = useUndoDelete();
  const {
    tareaActivaId,
    entidadActiva,
    tituloActivo,
    segundosRestantes,
    enEjecucion,
    pausarPomodoro,
    reanudarPomodoro,
    detenerYGuardarPomodoro
  } = usePomodoroGlobal();
  const [ocultoTemporal, setOcultoTemporal] = useState(false);
  const [indice, setIndice] = useState(0);

  useEffect(() => {
    if (tareaActivaId) {
      setOcultoTemporal(false);
    }
  }, [tareaActivaId]);

  const tareasActivasRaw =
    useLiveQuery(
      () => db.tareas.where('estado_tarea').equals('03_En_Proceso').toArray(),
      [],
      EMPTY_TAREAS_FOCO
    ) ?? EMPTY_TAREAS_FOCO;

  const tareasActivas = React.useMemo(
    () =>
      tareasActivasRaw.filter(
        (t) => !estaOculto(t.id) && !(t.codigo_legado && estaOculto(t.codigo_legado))
      ),
    [tareasActivasRaw, estaOculto]
  );

  const hayPomodoroActivo = Boolean(tareaActivaId);
  const mostrarBarraFoco = hayPomodoroActivo || (!ocultoTemporal && tareasActivas.length > 0);
  const tareaActual = tareasActivas.length > 0 ? tareasActivas[indice % tareasActivas.length] : null;
  const titulo = tareaActual
    ? tareaActual.nombre_tarea_actividad ||
      (tareaActual as TareaRecord & { titulo?: string }).titulo ||
      tareaActual.codigo_legado ||
      'Tarea en curso'
    : 'Tarea en curso';

  return (
    <AnimatePresence>
      {mostrarBarraFoco && hayPomodoroActivo && tareaActivaId && (
        <motion.div
          key="barra-foco-pomodoro"
          id="micro-widget-foco-progreso"
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_IOS_TIGHT }}
          exit={{ opacity: 0, y: 8, scale: 0.96, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] left-3 md:bottom-5 md:left-1/2 md:-translate-x-1/2 z-[9980] max-w-[calc(100vw-84px)] sm:max-w-md pointer-events-auto select-none transform-gpu"
        >
        <div className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 min-h-[44px] rounded-full bg-[#0D1526]/95 backdrop-blur-xl border border-sky-500/40 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.85),0_0_15px_rgba(56,189,248,0.18)] text-xs text-slate-100">
          <button
            type="button"
            onClick={() => {
              if (entidadActiva === 'HABITO') {
                onAbrirHabitos?.();
              } else {
                onAbrirTarea(tareaActivaId);
              }
            }}
            className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer active:scale-[0.98] transition-transform"
            title={
              entidadActiva === 'HABITO'
                ? `Pomodoro activo: ${tituloActivo} (Clic para ir a Hábitos)`
                : `Pomodoro activo: ${tituloActivo} (Clic para abrir tarea)`
            }
          >
            <Timer className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-mono tabular-nums text-xs font-bold text-sky-300 bg-sky-500/15 border border-sky-500/35 px-2 py-0.5 rounded-full shrink-0">
              {formatearSegundosMMSS(segundosRestantes)}
            </span>
            <span className="truncate text-xs font-semibold text-slate-100 max-w-[100px] sm:max-w-[170px]">
              {tituloActivo}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (enEjecucion) {
                pausarPomodoro();
              } else {
                reanudarPomodoro();
              }
            }}
            aria-label={enEjecucion ? 'Pausar Pomodoro' : 'Reanudar Pomodoro'}
            title={enEjecucion ? 'Pausar Pomodoro' : 'Reanudar Pomodoro'}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 transition cursor-pointer active:scale-95 shrink-0"
          >
            {enEjecucion ? (
              <Pause className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              void detenerYGuardarPomodoro().then((horas) => {
                mostrarToastCobalt(
                  horas !== null
                    ? `Foco guardado (${horas}h acumuladas)`
                    : 'Bloque de foco detenido',
                  'info',
                  2600
                );
              });
            }}
            aria-label="Detener y guardar Pomodoro"
            title="Detener y guardar horas reales"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-full bg-slate-800/80 hover:bg-rose-500/20 border border-slate-700/80 hover:border-rose-500/40 text-slate-300 hover:text-rose-300 transition cursor-pointer active:scale-95 shrink-0"
          >
            <Square className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </motion.div>
      )}
      {mostrarBarraFoco && !hayPomodoroActivo && tareaActual && (
        <motion.div
          key="barra-foco-tarea"
          id="micro-widget-foco-progreso"
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1, transition: SPRING_IOS_TIGHT }}
          exit={{ opacity: 0, y: 8, scale: 0.96, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] left-3 md:bottom-5 md:left-1/2 md:-translate-x-1/2 z-[9980] max-w-[calc(100vw-84px)] sm:max-w-sm pointer-events-auto select-none transform-gpu"
        >
      <div className="flex items-center gap-1.5 px-2.5 py-1 min-h-[40px] rounded-full bg-[#0D1526]/95 backdrop-blur-xl border border-sky-500/35 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.85),0_0_15px_rgba(56,189,248,0.18)] text-xs text-slate-100">
        <button
          type="button"
          onClick={() => onAbrirTarea(tareaActual.id)}
          className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer active:scale-[0.98] transition-transform"
          title={`En Progreso: ${titulo} (Clic para abrir)`}
        >
          <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse shrink-0" />
          <span className="font-mono tabular-nums text-[10px] font-bold text-sky-300 bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 rounded shrink-0">
            {tareaActual.codigo_legado || 'FOCO'}
          </span>
          <span className="truncate text-xs font-semibold text-slate-100 max-w-[115px] sm:max-w-[180px]">
            {titulo}
          </span>
        </button>

        {tareasActivas.length > 1 && (
          <button
            type="button"
            onClick={() => setIndice((prev) => prev + 1)}
            className="min-w-[28px] min-h-[28px] px-1.5 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-mono tabular-nums text-[10px] font-bold flex items-center justify-center gap-0.5 cursor-pointer shrink-0 transition"
            title="Ver siguiente tarea en progreso"
            aria-label="Siguiente tarea en progreso"
          >
            <span>{(indice % tareasActivas.length) + 1}/{tareasActivas.length}</span>
            <ChevronRight className="w-3 h-3" strokeWidth={1.75} />
          </button>
        )}

        <button
          type="button"
          onClick={() => setOcultoTemporal(true)}
          aria-label="Ocultar barra de tarea en progreso"
          title="Ocultar temporalmente"
          className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-full text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
        </button>
      </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
});

BarraFocoTareasEnProgreso.displayName = 'BarraFocoTareasEnProgreso';

/**
 * Latch ligero para modales lazy-loaded (REQ-FLUIDEZ-02): no descarga el chunk
 * hasta la primera apertura, pero mantiene el componente montado después para que
 * su <AnimatePresence> interno reproduzca la animación `exit` al cerrarse.
 */
function useHasOpened(isOpen: boolean): boolean {
  const [opened, setOpened] = useState(isOpen);
  useEffect(() => {
    if (isOpen) setOpened(true);
  }, [isOpen]);
  return opened || isOpen;
}

export const App: React.FC = () => {
  // REQ-SUENO-02: Instancia única de ModalControlSueno disponible en Portal Web y Desktop HUD
  const [modalSuenoState, setModalSuenoState] = useState<{
    open: boolean;
    fechaClave?: string;
    tabInicial?: SuenoTabId;
  }>({ open: false });

  // FIX-COCKPIT-NATIVE-SIGNAL-RESTORE-119: Reconocimiento dual de entorno nativo Electron
  // Se detecta tanto por la marca inmutable inyectada en desktop/preload.js (window.IS_DESKTOP_WIDGET)
  // como por parámetros explícitos de URL (?widget=desktop o ?mode=hud).
  // En navegador normal (http://localhost:3000/), window.IS_DESKTOP_WIDGET es undefined y monta el Layout completo.
  const [esModoHud, setEsModoHud] = useState(() => {
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      return (
        esDesktopWidgetWindow() ||
        searchParams.get('widget') === 'desktop' ||
        hashParams.get('widget') === 'desktop' ||
        searchParams.get('mode') === 'hud' ||
        hashParams.get('mode') === 'hud'
      );
    }
    return false;
  });

  const esWidgetNativo = typeof window !== 'undefined' && (
    esDesktopWidgetWindow() ||
    new URLSearchParams(window.location.search).get('widget') === 'desktop' ||
    new URLSearchParams(window.location.hash.replace(/^#/, '')).get('widget') === 'desktop' ||
    new URLSearchParams(window.location.search).get('mode') === 'hud' ||
    new URLSearchParams(window.location.hash.replace(/^#/, '')).get('mode') === 'hud'
  );

  const [vistaActiva, setVistaActiva] = useState<VistaGlobal>(() => getVistaDesdeHash());
  const [, startViewTransition] = useTransition();

  const handleCambiarVista = (vista: VistaGlobal) => {
    startViewTransition(() => {
      setVistaActiva(vista);
    });
    if (typeof window !== 'undefined' && !esModoHud && !esWidgetNativo) {
      if (window.location.hash.replace(/^#/, '') !== vista) {
        window.history.replaceState(null, '', `#${vista}`);
      }
    }
  };

  useEffect(() => {
    if (esModoHud || esWidgetNativo) return;
    const handleHashChange = () => {
      const vista = getVistaDesdeHash();
      startViewTransition(() => {
        setVistaActiva(vista);
      });
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [esModoHud, esWidgetNativo]);

  const [proyectoSeleccionadoId, setProyectoSeleccionadoId] = useState<string | null>(null);
  const [calendarioDeepLink, setCalendarioDeepLink] = useState<{ fecha: string; tareaId?: string } | null>(null);
  const [hitoCodigoDetalleInicial, setHitoCodigoDetalleInicial] = useState<string | null>(null);
  const [proyectoCodigoKanbanInicial, setProyectoCodigoKanbanInicial] = useState<string | null>(null);
  const [subtabHabitosInicial, setSubtabHabitosInicial] = useState<'tablero' | 'metas' | 'dashboard' | null>(null);

  const handleNavegarACalendarioConFecha = React.useCallback(
    (fecha: string, tareaId?: string) => {
      const fechaLimpia = String(fecha || '').split('T')[0].trim();
      if (fechaLimpia) {
        setCalendarioDeepLink({ fecha: fechaLimpia, tareaId });
      }
      handleCambiarVista('calendario');
    },
    [handleCambiarVista]
  );

  const handleVerDetalle360 = (proyectoId: string, hitoCodigo?: string) => {
    setProyectoSeleccionadoId(proyectoId);
    setHitoCodigoDetalleInicial(hitoCodigo ?? null);
    handleCambiarVista('detalle');
  };

  const handleAbrirProyectoEnKanban = (proyectoCodigo: string) => {
    const codigoLimpio = String(proyectoCodigo || '').trim();
    if (codigoLimpio) {
      setProyectoCodigoKanbanInicial(codigoLimpio);
    }
    handleCambiarVista('kanban');
  };
  const [asistenteAbierto, setAsistenteAbierto] = useState(false);
  const [modalAtajosAbierto, setModalAtajosAbierto] = useState(false);
  const [modalPdfAbierto, setModalPdfAbierto] = useState(false);
  const [drawerArchivadosAbierto, setDrawerArchivadosAbierto] = useState(false);
  const [modalHabitoGlobalAbierto, setModalHabitoGlobalAbierto] = useState(false);
  const [actividadEditarGlobal, setActividadEditarGlobal] = useState<ActividadPersonal | null>(null);
  const [actividadFechaOcurrenciaGlobal, setActividadFechaOcurrenciaGlobal] = useState<string | null>(null);
  const [actividadPrefillGlobal, setActividadPrefillGlobal] = useState<CalendarSlotPrefill | null>(null);
  const [actividadIdeaPrefill, setActividadIdeaPrefill] = useState<{ titulo: string; notas: string } | null>(null);
  const [modalProyectoGlobalAbierto, setModalProyectoGlobalAbierto] = useState(false);
  const [proyectoIdeaPrefill, setProyectoIdeaPrefill] = useState<{ nombre: string; descripcion: string } | null>(null);
  const [ideaEnConversion, setIdeaEnConversion] = useState<{
    ideaId: string;
    destino: 'TAREA' | 'PROYECTO' | 'HABITO';
  } | null>(null);
  const [modalGastoGlobalAbierto, setModalGastoGlobalAbierto] = useState(false);
  const [gastoEditarGlobal, setGastoEditarGlobal] = useState<GastoRecord | null>(null);
  const [gastoPrefillGlobal, setGastoPrefillGlobal] = useState<CalendarSlotPrefill | null>(null);
  const [modalIngresoGlobalAbierto, setModalIngresoGlobalAbierto] = useState(false);
  const [ingresoEditarGlobal, setIngresoEditarGlobal] = useState<IngresoRecord | null>(null);
  const [ingresoPrefillGlobal, setIngresoPrefillGlobal] = useState<CalendarSlotPrefill | null>(null);
  const [modalNotaGlobalAbierto, setModalNotaGlobalAbierto] = useState(false);
  const [notaEditarGlobal, setNotaEditarGlobal] = useState<NotaRecord | null>(null);
  const [notasTabInicial, setNotasTabInicial] = useState<'notas' | 'ideas' | undefined>(undefined);
  const handleConsumirNotasTabInicial = React.useCallback(() => {
    setNotasTabInicial(undefined);
  }, []);
  const [modalTareaProps, setModalTareaProps] = useState<{
    isOpen: boolean;
    tareaId: string | null;
    initialColumna?: string;
    initialProyectoCodigo?: string | null;
    initialTitulo?: string;
    initialNotas?: string;
    initialFechaProgramada?: string;
    initialHoraInicio?: string;
    initialHoraFin?: string;
    initialDuracionMinutos?: number;
    initialDuracionHoras?: number;
  } | null>(null);

  // Integración centralizada de atajos de teclado y pila LIFO
  useGlobalShortcuts({
    vistaActiva,
    onCambiarVista: handleCambiarVista,
    modalAtajosAbierto,
    setModalAtajosAbierto,
    modalPdfAbierto,
    setModalPdfAbierto,
    drawerArchivadosAbierto,
    setDrawerArchivadosAbierto,
    asistenteIaAbierto: asistenteAbierto,
    setAsistenteIaAbierto: setAsistenteAbierto
  });

  useEffect(() => {
    // Detectar si se solicitó modo HUD por parámetro de URL (?mode=hud o #mode=hud o ?mode=cockpit-only)
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      if (
        esDesktopWidgetWindow() ||
        searchParams.get('widget') === 'desktop' ||
        hashParams.get('widget') === 'desktop' ||
        searchParams.get('mode') === 'hud' ||
        hashParams.get('mode') === 'hud'
      ) {
        setEsModoHud(true);
      }

      // Sellar interfaz exclusivamente en el tema oficial Dark Cobalt (REQ-UI-32-FIX)
      document.documentElement.classList.add('dark');
      document.documentElement.removeAttribute('data-theme');

      // Enrutador Deep-Link para App Shortcuts PWA (?action=...) (REQ-OPS-28)
      const isHudInit =
        esDesktopWidgetWindow() ||
        searchParams.get('widget') === 'desktop' ||
        hashParams.get('widget') === 'desktop' ||
        searchParams.get('mode') === 'hud' ||
        hashParams.get('mode') === 'hud';

      const actionParam = searchParams.get('action') || hashParams.get('action');
      if (!isHudInit && actionParam) {
        switch (actionParam) {
          case 'record':
          case 'voice_idea':
            setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent('pmo:abrir-captura-idea', { detail: { autoRecord: true } })
              );
            }, 100);
            break;
          case 'nueva_idea':
            setTimeout(() => {
              window.dispatchEvent(
                new CustomEvent('pmo:abrir-captura-idea', { detail: { autoRecord: false } })
              );
            }, 100);
            break;
          case 'gasto':
          case 'nuevo_gasto':
            setModalGastoGlobalAbierto(true);
            break;
          case 'nueva_tarea':
            setModalTareaProps({
              isOpen: true,
              tareaId: null,
              initialColumna: '01_Backlog'
            });
            break;
          case 'nueva_nota':
            handleCambiarVista('notas');
            setModalNotaGlobalAbierto(true);
            break;
          case 'nuevo_habito':
            handleCambiarVista('habitos');
            setModalHabitoGlobalAbierto(true);
            break;
          default:
            break;
        }
        const hashDestino =
          actionParam === 'nueva_nota'
            ? '#notas'
            : actionParam === 'nuevo_habito'
            ? '#habitos'
            : window.location.hash;
        window.history.replaceState({}, '', `${window.location.pathname}${hashDestino}`);
      }
    }

    // REQ-MOBILE-47-EXEC: Solicitar persistencia duradera para evitar desalojo de IndexedDB en iOS/Android
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      navigator.storage.persist().then((concedido) => {
        if (import.meta.env.DEV) {
          console.log(`[Storage] Persistencia IndexedDB concedida: ${concedido ? 'SÍ' : 'NO'}`);
        }
      }).catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[Storage] Error al solicitar persistencia de almacenamiento:', err);
        }
      });
    }

    // Hidratar en frío si la base de datos Dexie está vacía o incompleta (I/O paralelo ultra-rápido)
    // En modo HUD / widget nativo de escritorio, priorizar snapshot del puente local antes de la semilla fría
    const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const hashParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.hash.replace(/^#/, '')) : null;
    const isHud =
      esDesktopWidgetWindow() ||
      searchParams?.get('widget') === 'desktop' ||
      hashParams?.get('widget') === 'desktop' ||
      searchParams?.get('mode') === 'hud' ||
      hashParams?.get('mode') === 'hud';

    (async () => {
      try {
        if (isHud) {
          await syncManager.cargarSnapshotDesdePuenteLocal().catch(() => false);
        }
        await inicializarDatosSemillaSiVacio();
        if (isHud) {
          await syncManager.sincronizarTodo().catch((err) => {
            if (import.meta.env.DEV) console.warn('[App] Error en syncManager.sincronizarTodo al arrancar modo HUD:', err);
          });
        } else if (typeof navigator !== 'undefined' && navigator.onLine) {
          // REQ-SYNC-41-EXEC / REQ-BUGFIX-72-EXEC: En arranque web normal, sincronización bidireccional segura (Pull -> Push)
          syncManager.sincronizarTodo().catch((err) => {
            if (import.meta.env.DEV) console.warn('[App] Error en syncManager.sincronizarTodo al arrancar web:', err);
          });
        }
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[App] Error al inicializar semilla de datos:', err);
      }
    })();

    // Listener global para navegación inversa desde notas vinculadas (Fase 4.43)
    const handleAbrirEntidad = async (e: Event) => {
      const customEvent = e as CustomEvent<VinculoEntidad>;
      const v = customEvent.detail;
      if (!v || !v.codigo) return;

      const destino = resolverDestinoNavegacionEntidad({ tipo: v.tipo, codigo: v.codigo });
      const codigoLimpio = v.codigo.trim();

      if (destino === 'NOTA') {
        const notaTarget =
          (v.id_entidad ? await db.notas.get(v.id_entidad) : undefined) ||
          (await db.notas.where('codigo_legado').equals(codigoLimpio).first());
        if (notaTarget) {
          setNotaEditarGlobal(notaTarget);
          setModalNotaGlobalAbierto(true);
        } else {
          setNotasTabInicial('notas');
          handleCambiarVista('notas');
        }
      } else if (destino === 'IDEA') {
        setNotasTabInicial('ideas');
        handleCambiarVista('notas');
      } else if (destino === 'HITO') {
        const hitoTarget =
          (v.id_entidad ? await db.hitos_wbs.get(v.id_entidad) : undefined) ||
          (await db.hitos_wbs.where('codigo_legado').equals(codigoLimpio).first());
        if (hitoTarget) {
          const proyPadre =
            (hitoTarget.proyecto_id ? await db.proyectos.get(hitoTarget.proyecto_id) : undefined) ||
            (hitoTarget.proyecto_codigo
              ? await db.proyectos.where('codigo_legado').equals(hitoTarget.proyecto_codigo).first()
              : undefined);
          if (proyPadre) {
            setProyectoSeleccionadoId(proyPadre.id);
            setHitoCodigoDetalleInicial(hitoTarget.codigo_legado || codigoLimpio);
            handleCambiarVista('detalle');
          } else {
            handleCambiarVista('portafolio');
          }
        } else {
          handleCambiarVista('portafolio');
        }
      } else if (destino === 'TAREA') {
        setModalTareaProps({
          isOpen: true,
          tareaId: codigoLimpio
        });
      } else if (destino === 'HABITO') {
        const act = await db.actividades_personales
          .where('codigo_legado')
          .equals(codigoLimpio)
          .first();
        if (act) {
          setActividadEditarGlobal(act);
          setModalHabitoGlobalAbierto(true);
        } else {
          handleCambiarVista('habitos');
        }
      } else if (destino === 'META') {
        setSubtabHabitosInicial('metas');
        handleCambiarVista('habitos');
      } else if (destino === 'PROYECTO') {
        const proy =
          (v.id_entidad ? await db.proyectos.get(v.id_entidad) : undefined) ||
          (await db.proyectos.where('codigo_legado').equals(codigoLimpio).first());
        if (proy) {
          setProyectoSeleccionadoId(proy.id);
          handleCambiarVista('detalle');
        } else {
          handleCambiarVista('portafolio');
        }
      } else if (destino === 'EVENTO_GCAL') {
        handleCambiarVista('calendario');
      } else if (destino === 'FINANZAS') {
        handleCambiarVista('financiero');
      }
    };

    const handleAbrirSueno = (ev: Event) => {
      const detail = (ev as CustomEvent<AbrirSuenoEventDetail>).detail || {};
      setModalSuenoState({
        open: true,
        fechaClave: detail.fechaClave,
        tabInicial: detail.tabInicial || 'HOY'
      });
    };

    // Los listeners de ciclo de vida (focus / visibilitychange) se gestionan centralizadamente en syncManager.ts con cooldown de 60s
    window.addEventListener('pmo:abrir-entidad', handleAbrirEntidad);
    window.addEventListener(EVENTO_ABRIR_SUENO, handleAbrirSueno);

    return () => {
      window.removeEventListener('pmo:abrir-entidad', handleAbrirEntidad);
      window.removeEventListener(EVENTO_ABRIR_SUENO, handleAbrirSueno);
    };
  }, []);

  // Soporte de ventana transparente y silueta orgánica para widget flotante (REQ-DESKTOP-05)
  // En modo widget, el contenedor tiene tamaño exacto sin áreas muertas
  useEffect(() => {
    if (esModoHud || esWidgetNativo) {
      document.documentElement.style.backgroundColor = 'transparent';
      document.body.style.backgroundColor = 'transparent';
      const root = document.getElementById('root');
      if (root) {
        root.style.backgroundColor = 'transparent';
        root.style.overflow = 'hidden';
      }
      document.body.style.overflow = 'hidden';
    } else {
      document.documentElement.style.backgroundColor = '';
      document.body.style.backgroundColor = '';
      const root = document.getElementById('root');
      if (root) {
        root.style.backgroundColor = '';
        root.style.overflow = '';
      }
      document.body.style.overflow = '';
    }
  }, [esModoHud, esWidgetNativo]);

  // Lector de Deep-Links desde Cockpit HUD hacia el Portal Web (REQ-COCKPIT-05)
  useEffect(() => {
    if (esModoHud || esWidgetNativo || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const openTipo = (params.get('openTipo') || '').trim().toUpperCase();
    const openCodigo = (params.get('openCodigo') || '').trim();
    const openFecha = (params.get('openFecha') || '').trim();
    if (!openTipo) return;

    try {
      const cleanUrl = `${window.location.pathname}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    } catch {
      // Silencioso en entornos sin History API mutable
    }

    if (openTipo === 'CALENDARIO' && openFecha) {
      handleNavegarACalendarioConFecha(openFecha);
      return;
    }

    if (openCodigo) {
      const timer = setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('pmo:abrir-entidad', {
            detail: { tipo: openTipo, codigo: openCodigo }
          })
        );
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [esModoHud, esWidgetNativo, handleNavegarACalendarioConFecha]);

  // REQ-FLUIDEZ-02: Latches de primera apertura para permitir animación `exit` en modales lazy
  const tareaModalMontado = useHasOpened(Boolean(modalTareaProps?.isOpen));
  const habitoModalMontado = useHasOpened(modalHabitoGlobalAbierto);
  const gastoModalMontado = useHasOpened(modalGastoGlobalAbierto);
  const ingresoModalMontado = useHasOpened(modalIngresoGlobalAbierto);
  const asistenteModalMontado = useHasOpened(asistenteAbierto);
  const suenoModalMontado = useHasOpened(modalSuenoState.open);
  const notaGlobalModalMontado = useHasOpened(modalNotaGlobalAbierto);

  const handleConvertirIdeaViewNotasATarea = React.useCallback(
    (idea: { id: string; enunciado: string; detalle?: string }) => {
      setIdeaEnConversion({ ideaId: idea.id, destino: 'TAREA' });
      setModalTareaProps({
        isOpen: true,
        tareaId: null,
        initialColumna: '02_Por_Hacer',
        initialTitulo: idea.enunciado,
        initialNotas: idea.detalle
      });
    },
    []
  );

  const handleConvertirIdeaViewNotasAProyecto = React.useCallback(
    (idea: { id: string; enunciado: string; detalle?: string }) => {
      setIdeaEnConversion({ ideaId: idea.id, destino: 'PROYECTO' });
      setProyectoIdeaPrefill({
        nombre: idea.enunciado,
        descripcion: idea.detalle || ''
      });
      setModalProyectoGlobalAbierto(true);
    },
    []
  );

  const handleConvertirIdeaViewNotasAHabito = React.useCallback(
    (idea: { id: string; enunciado: string; detalle?: string }) => {
      setIdeaEnConversion({ ideaId: idea.id, destino: 'HABITO' });
      setActividadEditarGlobal(null);
      setActividadPrefillGlobal(null);
      setActividadIdeaPrefill({
        titulo: idea.enunciado,
        notas: idea.detalle || ''
      });
      setModalHabitoGlobalAbierto(true);
    },
    []
  );

  // Si está en modo widget flotante de escritorio (Electron / Desktop HUD / Standalone)
  if (esModoHud || esWidgetNativo) {
    return (
      <CockpitErrorBoundary>
        <UndoDeleteProvider>
          <MotionConfig reducedMotion="user" transition={TRANSITION_VIEW}>
            <div className="w-full h-full bg-transparent p-0 overflow-hidden flex flex-col font-sans select-none">
              <Suspense fallback={null}>
                <ViewErrorBoundary vistaNombre="Cockpit Diario">
                  <DailyCockpit
                    modoForzadoDesacoplado={true}
                    onAbrirAsistenteIa={() => setAsistenteAbierto(true)}
                    onCerrarDesacoplado={() => {
                      if (esWidgetNativo && window.desktopWidget?.close) {
                        window.desktopWidget.close();
                      } else {
                        setEsModoHud(false);
                      }
                    }}
                  />
                </ViewErrorBoundary>
              </Suspense>
              {asistenteModalMontado && (
                <Suspense fallback={null}>
                  <AsistenteIaModal
                    isOpen={asistenteAbierto}
                    onClose={() => setAsistenteAbierto(false)}
                  />
                </Suspense>
              )}
              {suenoModalMontado && (
                <Suspense fallback={null}>
                  <ModalControlSueno
                    isOpen={modalSuenoState.open}
                    fechaInicial={modalSuenoState.fechaClave}
                    tabInicial={modalSuenoState.tabInicial}
                    onClose={() => setModalSuenoState((prev) => ({ ...prev, open: false }))}
                  />
                </Suspense>
              )}
              <UndoToastContainer />
            </div>
          </MotionConfig>
        </UndoDeleteProvider>
      </CockpitErrorBoundary>
    );
  }

  return (
    <CockpitErrorBoundary scope="Portal">
      <UndoDeleteProvider>
        <PomodoroGlobalProvider>
        <NotasVinculadasProvider>
        <MotionConfig reducedMotion="user" transition={TRANSITION_VIEW}>
          <div className="min-h-[100dvh] h-[100dvh] flex flex-col overflow-hidden bg-[#040711] text-slate-200 antialiased font-sans safe-area-insets">
            {/* 1. Header Maestro Global */}
            <HeaderMaestro
              vistaActiva={vistaActiva}
              onCambiarVista={handleCambiarVista}
              onAbrirAsistenteIA={() => setAsistenteAbierto(true)}
              onAbrirAtajos={() => setModalAtajosAbierto(true)}
              onAbrirExportarPdf={() => setModalPdfAbierto(true)}
              drawerArchivadosAbierto={drawerArchivadosAbierto}
              onToggleDrawerArchivados={setDrawerArchivadosAbierto}
            />

            {/* 2. Área Central con Renderizado Condicional de Vistas Canónicas */}
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto overscroll-contain md:overflow-hidden relative pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-0">
              <Suspense fallback={<VistaCargandoFallback />}>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={vistaActiva}
                    initial={{ opacity: 0, y: 5 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      transition: { duration: DURATION_VIEW, ease: EASE_IOS }
                    }}
                    exit={{
                      opacity: 0,
                      y: -3,
                      transition: { duration: 0.1, ease: EASE_IOS_EXIT }
                    }}
                    className="h-full w-full"
                  >
                    {vistaActiva === 'kanban' && (
                      <ViewErrorBoundary vistaNombre="Tablero Kanban">
                        <ViewKanban
                          onSeleccionarProyecto={(id) => {
                            handleVerDetalle360(id);
                          }}
                          onVerDetalle360={handleVerDetalle360}
                          onNavegarCalendarioFecha={handleNavegarACalendarioConFecha}
                          proyectoCodigoInicial={proyectoCodigoKanbanInicial}
                          onProyectoInicialConsumido={() => setProyectoCodigoKanbanInicial(null)}
                        />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'calendario' && (
                      <ViewErrorBoundary vistaNombre="Calendario Maestro">
                        <ViewCalendario
                          fechaInicial={calendarioDeepLink?.fecha ?? null}
                          tareaEnfocarId={calendarioDeepLink?.tareaId ?? null}
                          onDeepLinkConsumido={() => setCalendarioDeepLink(null)}
                          onAbrirTarea={(tareaId) => {
                            setModalTareaProps({
                              isOpen: true,
                              tareaId
                            });
                          }}
                          onCrearTareaConDetalles={(prefill) => {
                            setModalTareaProps({
                              isOpen: true,
                              tareaId: null,
                              initialColumna: '02_Por_Hacer',
                              initialProyectoCodigo: '',
                              initialTitulo: prefill.titulo,
                              initialFechaProgramada: prefill.fecha,
                              initialHoraInicio: prefill.horaInicio,
                              initialHoraFin: prefill.horaFin,
                              initialDuracionMinutos: prefill.duracionMinutos,
                              initialDuracionHoras: prefill.duracionHoras
                            });
                          }}
                          onAbrirActividad={(actividad, fechaOcurrencia) => {
                            setActividadPrefillGlobal(null);
                            setActividadEditarGlobal(actividad);
                            setActividadFechaOcurrenciaGlobal(fechaOcurrencia || null);
                            setModalHabitoGlobalAbierto(true);
                          }}
                          onCrearActividadConDetalles={(prefill) => {
                            setActividadEditarGlobal(null);
                            setActividadFechaOcurrenciaGlobal(null);
                            setActividadPrefillGlobal(prefill);
                            setModalHabitoGlobalAbierto(true);
                          }}
                          onAbrirGasto={(gasto, prefill) => {
                            setGastoEditarGlobal(gasto || null);
                            setGastoPrefillGlobal(gasto ? null : (prefill || null));
                            setModalGastoGlobalAbierto(true);
                          }}
                          onAbrirIngreso={(ingreso, prefill) => {
                            setIngresoEditarGlobal(ingreso || null);
                            setIngresoPrefillGlobal(ingreso ? null : (prefill || null));
                            setModalIngresoGlobalAbierto(true);
                          }}
                          onNavegarVista={handleCambiarVista}
                        />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'portafolio' && (
                      <ViewErrorBoundary vistaNombre="Portafolio de Proyectos">
                        <ViewPortafolio
                          onSeleccionarProyecto={(id) => {
                            setProyectoSeleccionadoId(id);
                            handleCambiarVista('detalle');
                          }}
                          onAbrirEnKanban={handleAbrirProyectoEnKanban}
                        />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'habitos' && (
                      <ViewErrorBoundary vistaNombre="Hábitos y Rutinas">
                        <ViewHabitos
                          subtabInicial={subtabHabitosInicial}
                          onSubtabInicialConsumido={() => setSubtabHabitosInicial(null)}
                        />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'financiero' && (
                      <ViewErrorBoundary vistaNombre="Finanzas & Cashflow">
                        <ViewFinanzas onNavegarCalendarioFecha={handleNavegarACalendarioConFecha} />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'detalle' && (
                      <ViewErrorBoundary vistaNombre="Detalle 360 del Proyecto">
                        <ViewDetalle360
                          proyectoIdSeleccionado={proyectoSeleccionadoId}
                          hitoCodigoInicial={hitoCodigoDetalleInicial}
                          onHitoInicialConsumido={() => setHitoCodigoDetalleInicial(null)}
                          onSeleccionarOtroProyecto={(id) => {
                            setHitoCodigoDetalleInicial(null);
                            setProyectoSeleccionadoId(id);
                          }}
                          onAbrirEnKanban={handleAbrirProyectoEnKanban}
                          onVolverAlPortafolio={() => handleCambiarVista('portafolio')}
                        />
                      </ViewErrorBoundary>
                    )}

                    {vistaActiva === 'notas' && (
                      <ViewErrorBoundary vistaNombre="Bóveda de Notas">
                        <ViewNotas
                          tabInicial={notasTabInicial}
                          onConsumirTabInicial={handleConsumirNotasTabInicial}
                          onConvertirIdeaATarea={handleConvertirIdeaViewNotasATarea}
                          onConvertirIdeaAProyecto={handleConvertirIdeaViewNotasAProyecto}
                          onConvertirIdeaAHabito={handleConvertirIdeaViewNotasAHabito}
                        />
                      </ViewErrorBoundary>
                    )}
                  </motion.div>
                </AnimatePresence>
              </Suspense>
            </div>

        {/* 3. Barra de Foco en Progreso + Micro-Botón '+' Expandible Flotante de Ideas */}
        <BarraFocoTareasEnProgreso
          onAbrirTarea={(id) =>
            setModalTareaProps({
              isOpen: true,
              tareaId: id
            })
          }
          onAbrirHabitos={() => handleCambiarVista('habitos')}
        />

        <WidgetIdeasBubble
          onAbrirAsistenteIA={() => setAsistenteAbierto(true)}
          onConvertirATarea={(idea) => {
            setIdeaEnConversion({ ideaId: idea.id, destino: 'TAREA' });
            setModalTareaProps({
              isOpen: true,
              tareaId: null,
              initialColumna: '02_Por_Hacer',
              initialTitulo: idea.enunciado,
              initialNotas: idea.detalle
            });
          }}
          onConvertirAProyecto={(idea) => {
            setIdeaEnConversion({ ideaId: idea.id, destino: 'PROYECTO' });
            setProyectoIdeaPrefill({
              nombre: idea.enunciado,
              descripcion: idea.detalle
            });
            setModalProyectoGlobalAbierto(true);
          }}
          onConvertirAHabito={(idea) => {
            setIdeaEnConversion({ ideaId: idea.id, destino: 'HABITO' });
            setActividadEditarGlobal(null);
            setActividadPrefillGlobal(null);
            setActividadIdeaPrefill({
              titulo: idea.enunciado,
              notas: idea.detalle
            });
            setModalHabitoGlobalAbierto(true);
          }}
          onConvertirANota={() => {
            handleCambiarVista('notas');
          }}
          onNavegarVista={handleCambiarVista}
        />

        {/* Modal TareaFlow para conversiones globales */}
        {tareaModalMontado && (
          <Suspense fallback={null}>
            <ModalTareaFlow
              isOpen={Boolean(modalTareaProps?.isOpen)}
              onClose={() => {
                setModalTareaProps((prev) => (prev ? { ...prev, isOpen: false } : null));
                setIdeaEnConversion((prev) => (prev?.destino === 'TAREA' ? null : prev));
              }}
              onGuardado={(tareaCodigo) => {
                if (ideaEnConversion?.destino === 'TAREA') {
                  void marcarIdeaConvertida(ideaEnConversion.ideaId, 'TAREA', tareaCodigo || '');
                  setIdeaEnConversion(null);
                  mostrarToastCobalt('Idea convertida en Tarea', 'success');
                }
              }}
              tareaId={modalTareaProps?.tareaId ?? null}
              initialColumna={modalTareaProps?.initialColumna}
              initialProyectoCodigo={modalTareaProps?.initialProyectoCodigo}
              initialTitulo={modalTareaProps?.initialTitulo}
              initialNotas={modalTareaProps?.initialNotas}
              initialFechaProgramada={modalTareaProps?.initialFechaProgramada}
              initialHoraInicio={modalTareaProps?.initialHoraInicio}
              initialHoraFin={modalTareaProps?.initialHoraFin}
              initialDuracionMinutos={modalTareaProps?.initialDuracionMinutos}
              initialDuracionHoras={modalTareaProps?.initialDuracionHoras}
            />
          </Suspense>
        )}

        {/* Modal NuevoProyecto para conversión segura de Ideas (REQ-NOTAS-01) */}
        {modalProyectoGlobalAbierto && (
          <Suspense fallback={null}>
            <ModalNuevoProyecto
              abierto={modalProyectoGlobalAbierto}
              initialNombre={proyectoIdeaPrefill?.nombre}
              initialDescripcion={proyectoIdeaPrefill?.descripcion}
              onCerrar={() => {
                setModalProyectoGlobalAbierto(false);
                setProyectoIdeaPrefill(null);
                setIdeaEnConversion((prev) => (prev?.destino === 'PROYECTO' ? null : prev));
              }}
              onProyectoCreado={(proyectoCodigo) => {
                if (ideaEnConversion?.destino === 'PROYECTO') {
                  void marcarIdeaConvertida(ideaEnConversion.ideaId, 'PROYECTO', proyectoCodigo || '');
                  setIdeaEnConversion(null);
                }
                setModalProyectoGlobalAbierto(false);
                setProyectoIdeaPrefill(null);
                mostrarToastCobalt('Idea convertida en Proyecto', 'success');
                handleCambiarVista('portafolio');
              }}
            />
          </Suspense>
        )}

        {/* 4. Barra Fija Inferior Móvil con Bottom Sheets */}
        <BottomNavMobile
          vistaActiva={vistaActiva}
          onCambiarVista={handleCambiarVista}
          onCrearTareaRapida={() => {
            setModalTareaProps({
              isOpen: true,
              tareaId: null,
              initialColumna: '01_Backlog'
            });
          }}
          onCrearHabitoRapido={() => {
            setActividadEditarGlobal(null);
            setActividadPrefillGlobal(null);
            setActividadIdeaPrefill(null);
            setModalHabitoGlobalAbierto(true);
          }}
          onCrearNotaRapida={() => {
            setNotaEditarGlobal(null);
            setModalNotaGlobalAbierto(true);
          }}
          onCrearGastoRapido={() => {
            setGastoEditarGlobal(null);
            setGastoPrefillGlobal(null);
            setModalGastoGlobalAbierto(true);
          }}
          onAbrirDrawerArchivados={() => setDrawerArchivadosAbierto(true)}
        />

      {/* Modal Canónico ActividadFlow (Global) */}
      {habitoModalMontado && (
        <Suspense fallback={null}>
          <ModalActividadFlow
            isOpen={modalHabitoGlobalAbierto}
            actividadEditar={actividadEditarGlobal}
            fechaOcurrencia={actividadFechaOcurrenciaGlobal}
            initialSlot={actividadPrefillGlobal}
            initialTitulo={actividadIdeaPrefill?.titulo}
            initialNotas={actividadIdeaPrefill?.notas}
            onGuardadoExitoso={(actividadGuardada) => {
              if (ideaEnConversion?.destino === 'HABITO') {
                void marcarIdeaConvertida(
                  ideaEnConversion.ideaId,
                  'HABITO',
                  actividadGuardada.codigo_legado || actividadGuardada.id
                );
                setIdeaEnConversion(null);
                mostrarToastCobalt('Idea convertida en Hábito', 'success');
              }
            }}
            onClose={() => {
              setModalHabitoGlobalAbierto(false);
              setActividadEditarGlobal(null);
              setActividadFechaOcurrenciaGlobal(null);
              setActividadPrefillGlobal(null);
              setActividadIdeaPrefill(null);
              setIdeaEnConversion((prev) => (prev?.destino === 'HABITO' ? null : prev));
            }}
          />
        </Suspense>
      )}

      {/* Modal Canónico Gasto (Global) */}
      {gastoModalMontado && (
        <Suspense fallback={null}>
          <ModalGasto
            isOpen={modalGastoGlobalAbierto}
            gastoEditar={gastoEditarGlobal}
            initialSlot={gastoPrefillGlobal}
            onClose={() => {
              setModalGastoGlobalAbierto(false);
              setGastoEditarGlobal(null);
              setGastoPrefillGlobal(null);
            }}
          />
        </Suspense>
      )}

      {/* Modal Canónico Ingreso (Global) */}
      {ingresoModalMontado && (
        <Suspense fallback={null}>
          <ModalIngreso
            isOpen={modalIngresoGlobalAbierto}
            ingresoEditar={ingresoEditarGlobal}
            initialSlot={ingresoPrefillGlobal}
            onClose={() => {
              setModalIngresoGlobalAbierto(false);
              setIngresoEditarGlobal(null);
              setIngresoPrefillGlobal(null);
            }}
          />
        </Suspense>
      )}

      {/* Modal Canónico Nota Rápida / Deep-Link (Global, latch exit) */}
      {notaGlobalModalMontado && (
        <Suspense fallback={null}>
          <EditorNotaModal
            isOpen={modalNotaGlobalAbierto}
            nota={notaEditarGlobal}
            onClose={() => {
              setModalNotaGlobalAbierto(false);
              setNotaEditarGlobal(null);
            }}
          />
        </Suspense>
      )}

      {/* 5. Modal Asistente IA */}
      {asistenteModalMontado && (
        <Suspense fallback={null}>
          <AsistenteIaModal
            isOpen={asistenteAbierto}
            onClose={() => setAsistenteAbierto(false)}
          />
        </Suspense>
      )}

      {/* 6. Modal Canónico de Atajos de Teclado */}
      {modalAtajosAbierto && (
        <Suspense fallback={null}>
          <ModalAtajosTeclado
            isOpen={modalAtajosAbierto}
            onClose={() => setModalAtajosAbierto(false)}
            scopeInicial={
              vistaActiva === 'financiero'
                ? 'finanzas'
                : vistaActiva === 'detalle'
                ? 'portafolio'
                : vistaActiva === 'calendario'
                ? 'global'
                : vistaActiva
            }
          />
        </Suspense>
      )}

      {/* 7. Modal Canónico de Exportación PDF */}
      {modalPdfAbierto && (
        <Suspense fallback={null}>
          <ModalExportarPdf
            isOpen={modalPdfAbierto}
            onClose={() => setModalPdfAbierto(false)}
            proyectoIdSeleccionado={proyectoSeleccionadoId}
          />
        </Suspense>
      )}

      {/* 7b. Modal Canónico de Control de Descanso y Sueño (REQ-SUENO-02) */}
      {suenoModalMontado && (
        <Suspense fallback={null}>
          <ModalControlSueno
            isOpen={modalSuenoState.open}
            fechaInicial={modalSuenoState.fechaClave}
            tabInicial={modalSuenoState.tabInicial}
            onClose={() => setModalSuenoState((prev) => ({ ...prev, open: false }))}
          />
        </Suspense>
      )}

      {/* 8. Notificaciones y Búfer Global de Deshacer */}
      <UndoToastContainer />
    </div>
    </MotionConfig>
        </NotasVinculadasProvider>
        </PomodoroGlobalProvider>
  </UndoDeleteProvider>
    </CockpitErrorBoundary>
  );
};
