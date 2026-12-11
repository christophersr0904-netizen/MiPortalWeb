/**
 * ============================================================================
 * ARCHIVO: src/context/PomodoroGlobalContext.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-KANBAN-08 (Fase 6B — Motor Pomodoro Global y Ejecución Directa)
 * DESCRIPCIÓN: Contexto global de temporizador Pomodoro anti-deriva (Date.now())
 *              con acreditación de `horas_reales` en Dexie (vía helper compartido
 *              de `useCockpitPomodoro`) y difusión BroadcastChannel (`pmo_hud_bus`)
 *              para sincronización con el Cockpit Electron.
 * ============================================================================
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { acreditarHorasFocoEnTareaPorId } from '../hooks/useCockpitPomodoro';
import { mostrarToastCobalt } from '../utils/toastCobalt';

export const PMO_HUD_BUS_CHANNEL = 'pmo_hud_bus';
const DEFAULT_POMODORO_MINUTOS = 25;

export interface IniciarPomodoroParams {
  tareaId: string;
  titulo: string;
  duracionMinutos?: number;
}

export interface PomodoroGlobalContextValue {
  tareaActivaId: string | null;
  tituloActivo: string;
  segundosRestantes: number;
  enEjecucion: boolean;
  duracionMinutos: number;
  iniciarPomodoroParaTarea: (params: IniciarPomodoroParams) => void;
  pausarPomodoro: () => void;
  reanudarPomodoro: () => void;
  detenerYGuardarPomodoro: () => Promise<number | null>;
}

/** Formatea una cantidad de segundos en `MM:SS` determinista. */
export function formatearSegundosMMSS(segundos: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(segundos) ? segundos : 0));
  const min = Math.floor(safe / 60);
  const seg = safe % 60;
  return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
}

function leerDuracionDefaultMinutos(): number {
  if (typeof window === 'undefined') return DEFAULT_POMODORO_MINUTOS;
  try {
    const raw = window.localStorage.getItem('pmo_pomodoro_minutos') || '';
    const parsed = parseInt(raw, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 180) {
      return parsed;
    }
  } catch {
    // Silencioso en entornos sin localStorage
  }
  return DEFAULT_POMODORO_MINUTOS;
}

const DEFAULT_CONTEXT_VALUE: PomodoroGlobalContextValue = {
  tareaActivaId: null,
  tituloActivo: '',
  segundosRestantes: DEFAULT_POMODORO_MINUTOS * 60,
  enEjecucion: false,
  duracionMinutos: DEFAULT_POMODORO_MINUTOS,
  iniciarPomodoroParaTarea: () => {},
  pausarPomodoro: () => {},
  reanudarPomodoro: () => {},
  detenerYGuardarPomodoro: async () => null
};

const PomodoroGlobalContext = createContext<PomodoroGlobalContextValue>(DEFAULT_CONTEXT_VALUE);

export const PomodoroGlobalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [duracionMinutos, setDuracionMinutos] = useState<number>(() => leerDuracionDefaultMinutos());
  const [tareaActivaId, setTareaActivaId] = useState<string | null>(null);
  const [tituloActivo, setTituloActivo] = useState<string>('');
  const [segundosRestantes, setSegundosRestantes] = useState<number>(
    () => leerDuracionDefaultMinutos() * 60
  );
  const [enEjecucion, setEnEjecucion] = useState<boolean>(false);

  const tareaActivaIdRef = useRef<string | null>(null);
  const enEjecucionRef = useRef<boolean>(false);
  const segundosRestantesRef = useRef<number>(segundosRestantes);
  const duracionMinutosRef = useRef<number>(duracionMinutos);
  const targetEndTimestampRef = useRef<number | null>(null);
  const segmentStartTimestampRef = useRef<number | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  tareaActivaIdRef.current = tareaActivaId;
  enEjecucionRef.current = enEjecucion;
  segundosRestantesRef.current = segundosRestantes;
  duracionMinutosRef.current = duracionMinutos;

  const limpiarIntervalo = useCallback(() => {
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const acreditarSegmentoActual = useCallback(async (): Promise<number | null> => {
    const tareaId = tareaActivaIdRef.current;
    const inicioSeg = segmentStartTimestampRef.current;
    segmentStartTimestampRef.current = null;

    if (!tareaId || inicioSeg === null) return null;
    const transcurridoSeg = Math.max(0, Math.round((Date.now() - inicioSeg) / 1000));
    if (transcurridoSeg <= 0) return null;

    return acreditarHorasFocoEnTareaPorId(tareaId, transcurridoSeg);
  }, []);

  const emitirInicioAHud = useCallback((tareaId: string, titulo: string) => {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      if (!channelRef.current) {
        channelRef.current = new BroadcastChannel(PMO_HUD_BUS_CHANNEL);
      }
      channelRef.current.postMessage({
        type: 'START_POMODORO_FROM_KANBAN',
        sourceId: tareaId,
        entidad: 'TAREA',
        titulo
      });
    } catch {
      // Silencioso en entornos sin soporte BroadcastChannel
    }
  }, []);

  const iniciarPomodoroParaTarea = useCallback(
    ({ tareaId, titulo, duracionMinutos: minParam }: IniciarPomodoroParams) => {
      const idLimpio = String(tareaId || '').trim();
      if (!idLimpio) return;

      // Si había otro bloque corriendo, acreditar su tiempo transcurrido antes de cambiar de foco
      if (enEjecucionRef.current && tareaActivaIdRef.current) {
        void acreditarSegmentoActual();
      }

      limpiarIntervalo();

      const minBase =
        typeof minParam === 'number' && Number.isFinite(minParam)
          ? Math.min(180, Math.max(1, Math.round(minParam)))
          : leerDuracionDefaultMinutos();
      const totalSeg = minBase * 60;
      const ahora = Date.now();

      duracionMinutosRef.current = minBase;
      tareaActivaIdRef.current = idLimpio;
      segundosRestantesRef.current = totalSeg;
      enEjecucionRef.current = true;
      targetEndTimestampRef.current = ahora + totalSeg * 1000;
      segmentStartTimestampRef.current = ahora;

      setDuracionMinutos(minBase);
      setTareaActivaId(idLimpio);
      setTituloActivo(titulo || 'Tarea en foco');
      setSegundosRestantes(totalSeg);
      setEnEjecucion(true);

      emitirInicioAHud(idLimpio, titulo || 'Tarea en foco');
    },
    [acreditarSegmentoActual, emitirInicioAHud, limpiarIntervalo]
  );

  const pausarPomodoro = useCallback(() => {
    if (!enEjecucionRef.current) return;

    limpiarIntervalo();
    if (targetEndTimestampRef.current !== null) {
      const restantes = Math.max(0, Math.ceil((targetEndTimestampRef.current - Date.now()) / 1000));
      segundosRestantesRef.current = restantes;
      setSegundosRestantes(restantes);
    }

    targetEndTimestampRef.current = null;
    enEjecucionRef.current = false;
    setEnEjecucion(false);

    void acreditarSegmentoActual();
  }, [acreditarSegmentoActual, limpiarIntervalo]);

  const reanudarPomodoro = useCallback(() => {
    if (!tareaActivaIdRef.current || enEjecucionRef.current) return;

    const segsActuales =
      segundosRestantesRef.current > 0
        ? segundosRestantesRef.current
        : duracionMinutosRef.current * 60;
    const ahora = Date.now();

    segundosRestantesRef.current = segsActuales;
    targetEndTimestampRef.current = ahora + segsActuales * 1000;
    segmentStartTimestampRef.current = ahora;
    enEjecucionRef.current = true;

    setSegundosRestantes(segsActuales);
    setEnEjecucion(true);
  }, []);

  const detenerYGuardarPomodoro = useCallback(async (): Promise<number | null> => {
    limpiarIntervalo();
    targetEndTimestampRef.current = null;
    enEjecucionRef.current = false;
    setEnEjecucion(false);

    const horasActualizadas = await acreditarSegmentoActual();

    tareaActivaIdRef.current = null;
    const resetSeg = duracionMinutosRef.current * 60;
    segundosRestantesRef.current = resetSeg;

    setTareaActivaId(null);
    setTituloActivo('');
    setSegundosRestantes(resetSeg);

    return horasActualizadas;
  }, [acreditarSegmentoActual, limpiarIntervalo]);

  // Temporizador anti-deriva basado en Date.now()
  useEffect(() => {
    if (!enEjecucion) {
      limpiarIntervalo();
      return;
    }

    limpiarIntervalo();
    intervalRef.current = setInterval(() => {
      const target = targetEndTimestampRef.current;
      if (target === null) return;

      const restantes = Math.max(0, Math.ceil((target - Date.now()) / 1000));
      segundosRestantesRef.current = restantes;
      setSegundosRestantes(restantes);

      if (restantes <= 0) {
        limpiarIntervalo();
        targetEndTimestampRef.current = null;
        enEjecucionRef.current = false;
        setEnEjecucion(false);

        void acreditarSegmentoActual().then((horas) => {
          const sufijo = horas !== null ? ` (${horas}h acumuladas)` : '';
          mostrarToastCobalt(`Bloque Pomodoro completado${sufijo}`, 'success', 3500);
        });
      }
    }, 500);

    return () => {
      limpiarIntervalo();
    };
  }, [enEjecucion, acreditarSegmentoActual, limpiarIntervalo]);

  // Limpieza segura al desmontar
  useEffect(() => {
    return () => {
      limpiarIntervalo();
      if (channelRef.current) {
        try {
          channelRef.current.close();
        } catch {
          // Silencioso
        }
        channelRef.current = null;
      }
    };
  }, [limpiarIntervalo]);

  const value = useMemo<PomodoroGlobalContextValue>(
    () => ({
      tareaActivaId,
      tituloActivo,
      segundosRestantes,
      enEjecucion,
      duracionMinutos,
      iniciarPomodoroParaTarea,
      pausarPomodoro,
      reanudarPomodoro,
      detenerYGuardarPomodoro
    }),
    [
      tareaActivaId,
      tituloActivo,
      segundosRestantes,
      enEjecucion,
      duracionMinutos,
      iniciarPomodoroParaTarea,
      pausarPomodoro,
      reanudarPomodoro,
      detenerYGuardarPomodoro
    ]
  );

  return <PomodoroGlobalContext.Provider value={value}>{children}</PomodoroGlobalContext.Provider>;
};

export function usePomodoroGlobal(): PomodoroGlobalContextValue {
  return useContext(PomodoroGlobalContext);
}
