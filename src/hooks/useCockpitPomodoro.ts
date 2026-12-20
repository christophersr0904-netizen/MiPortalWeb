/**
 * ============================================================================
 * ARCHIVO: src/hooks/useCockpitPomodoro.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-REFACTOR-P1-04
 * DESCRIPCIÓN: Custom hook que desacopla el motor Pomodoro, temporizadores,
 *              síntesis Web Audio API (6 perfiles), persistencia en localStorage,
 *              heartbeat BroadcastChannel y acreditación de horas en Dexie.
 * ============================================================================
 */

import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { db, obtenerConfiguracion, guardarConfiguracion } from '../db/db';
import { syncManager } from '../services/syncManager';
import { acreditarHorasFocoEnHabitoPorId } from '../services/habitosService';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import {
  calcularSiguienteFasePomodoro,
  fusionarHistorialPomodoroDiario,
  type FasePomodoro,
  type MetricaPomodoroDia
} from '../components/Cockpit/cockpitUiHelpers';
import type { DailyScheduleItem } from './useDailySchedule';
import type { TareaRecord } from '../types';

const CLAVE_HISTORIAL_POMODORO = 'pmo_pomodoro_historial_diario';
const CLAVE_SESION_ACTIVA_POMODORO = 'pmo_pomodoro_sesion_activa';
const CLAVE_CICLOS_AUTO_LS = 'pmo_pomodoro_ciclos_auto';
const PMO_HUD_BUS_CHANNEL = 'pmo_hud_bus';
const DESCANSO_CORTO_MIN = 5;
const DESCANSO_LARGO_MIN = 15;
const CICLOS_PARA_LARGO = 4;

export interface SesionActivaPomodoro {
  finTimestamp: number;
  faseActual: FasePomodoro;
  activo: boolean;
  itemFocoId: string | null;
  itemFocoTipo: DailyScheduleItem['tipo'] | null;
  itemFocoTitulo: string | null;
  duracionMinutos: number;
  updatedAt: string;
}

interface MensajeHudBusPomodoro {
  type?: string;
  sourceId?: string;
  entidad?: 'TAREA' | 'HABITO';
  titulo?: string;
  duracionMinutos?: number;
}

interface WindowConWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

type TareaConHorasLegacy = TareaRecord & { Horas_Reales?: number };

/**
 * Acredita tiempo real de foco (en segundos) sobre `horas_reales` de una tarea
 * en Dexie y dispara sincronización pendiente + snapshot del puente local.
 * Compartido entre Cockpit (`useCockpitPomodoro`) y Kanban (`PomodoroGlobalContext`).
 */
export async function acreditarHorasFocoEnTareaPorId(
  tareaId: string,
  duracionSegundos: number
): Promise<number | null> {
  const idLimpio = String(tareaId || '').trim();
  if (!idLimpio || !Number.isFinite(duracionSegundos) || duracionSegundos <= 0) {
    return null;
  }

  const incrementoHoras = Math.round((duracionSegundos / 3600) * 100) / 100;
  if (incrementoHoras <= 0) return null;

  try {
    const tareaActual = (await db.tareas.get(idLimpio)) as TareaConHorasLegacy | undefined;
    if (!tareaActual) return null;

    const horasPrevias =
      Number(tareaActual.horas_reales ?? tareaActual.Horas_Reales ?? 0) || 0;
    const nuevasHorasReales = Math.round((horasPrevias + incrementoHoras) * 100) / 100;
    const nowIso = new Date().toISOString();

    await db.tareas.update(idLimpio, {
      horas_reales: nuevasHorasReales,
      sync_status: 'pending',
      updated_at: nowIso
    });

    syncManager.syncPendingRecords().catch(() => {});
    syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
    return nuevasHorasReales;
  } catch (err) {
    console.warn('[Pomodoro FocusHours] Error al acreditar horas reales en Dexie:', err);
    return null;
  }
}

export type PerfilAlarma = 'zen' | 'digital' | 'cristal' | 'gong' | 'radar' | 'silencio';

export const PERFILES_ALARMA: Array<{ id: PerfilAlarma; nombre: string; detalle: string }> = [
  { id: 'zen', nombre: 'Campana Zen', detalle: 'Armónico cálido (528 Hz)' },
  { id: 'digital', nombre: 'Pulso Digital', detalle: 'Doble beep nítido' },
  { id: 'cristal', nombre: 'Arpegio Cristal', detalle: 'Tríada brillante en cascada' },
  { id: 'gong', nombre: 'Gong Tibetano', detalle: 'Graves profundos y resonantes' },
  { id: 'radar', nombre: 'Eco Radar', detalle: 'Barrido secuencial en ascenso' },
  { id: 'silencio', nombre: 'Silencioso', detalle: 'Solo alerta visual y notificación' }
];

export interface UseCockpitPomodoroProps {
  esWidgetNativo?: boolean;
  itemFocoActivo?: DailyScheduleItem | null;
  pipWindow?: Window | null;
  onSincronizarItemFocoRemoto?: (itemId: string) => void;
}

export function useCockpitPomodoro({
  esWidgetNativo: _esWidgetNativo = false,
  itemFocoActivo = null,
  pipWindow = null,
  onSincronizarItemFocoRemoto
}: UseCockpitPomodoroProps = {}) {
  // Duración inicial configurada en localStorage (1 - 180 min)
  const duracionInicialMin = (() => {
    if (typeof window !== 'undefined') {
      const saved = parseInt(localStorage.getItem('pmo_pomodoro_minutos') || '', 10);
      if (!isNaN(saved) && saved >= 1 && saved <= 180) return saved;
    }
    return 25;
  })();

  const duracionInicialPomodoro = duracionInicialMin * 60;
  const [trabajoMin, setTrabajoMin] = useState<number>(duracionInicialMin);
  const [faseActual, setFaseActual] = useState<FasePomodoro>('TRABAJO');
  const [ciclosCompletados, setCiclosCompletados] = useState<number>(0);
  const [ciclosAutomaticos, setCiclosAutomaticos] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const raw = localStorage.getItem(CLAVE_CICLOS_AUTO_LS);
      return raw === null ? true : raw === 'true';
    } catch {
      return true;
    }
  });
  const [pomodoroSegundos, setPomodoroSegundos] = useState(duracionInicialPomodoro);
  const [pomodoroCorriendo, setPomodoroCorriendo] = useState(false);
  const [pomodoroTotal, setPomodoroTotal] = useState(duracionInicialPomodoro);
  const timerPomodoroRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const targetEndTimestampRef = useRef<number | null>(null);
  const segmentoInicioRef = useRef<number | null>(null);
  const expiracionNotificadaRef = useRef(false);
  const activeAudioCtxRef = useRef<AudioContext | null>(null);
  const audioCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemFocoActivoRef = useRef<DailyScheduleItem | null>(itemFocoActivo);
  itemFocoActivoRef.current = itemFocoActivo;
  const onSincronizarItemFocoRemotoRef = useRef(onSincronizarItemFocoRemoto);
  onSincronizarItemFocoRemotoRef.current = onSincronizarItemFocoRemoto;

  const pomodoroTotalRef = useRef<number>(duracionInicialPomodoro);
  pomodoroTotalRef.current = pomodoroTotal;
  const trabajoMinRef = useRef<number>(trabajoMin);
  trabajoMinRef.current = trabajoMin;
  const faseActualRef = useRef<FasePomodoro>(faseActual);
  faseActualRef.current = faseActual;
  const ciclosCompletadosRef = useRef<number>(ciclosCompletados);
  ciclosCompletadosRef.current = ciclosCompletados;
  const ciclosAutomaticosRef = useRef<boolean>(ciclosAutomaticos);
  ciclosAutomaticosRef.current = ciclosAutomaticos;

  // Popover minimalista de duración personalizada (1-180 min)
  const [customMinutosAbierto, setCustomMinutosAbierto] = useState(false);
  const [inputMinutosCustom, setInputMinutosCustom] = useState(String(duracionInicialMin));
  const customPopoverRef = useRef<HTMLDivElement | null>(null);

  // Popover y perfiles de alarma sonora
  const [tiempoExpirado, setTiempoExpirado] = useState(false);
  const [sonidoPopoverAbierto, setSonidoPopoverAbierto] = useState(false);
  const sonidoPopoverRef = useRef<HTMLDivElement | null>(null);

  const [perfilAlarma, setPerfilAlarma] = useState<PerfilAlarma>(() => {
    if (typeof window !== 'undefined') {
      const guardado = localStorage.getItem('pmo_perfil_alarma');
      if (
        guardado === 'zen' ||
        guardado === 'digital' ||
        guardado === 'cristal' ||
        guardado === 'gong' ||
        guardado === 'radar' ||
        guardado === 'silencio'
      ) {
        return guardado;
      }
    }
    return 'zen';
  });
  const perfilAlarmaRef = useRef<PerfilAlarma>(perfilAlarma);
  perfilAlarmaRef.current = perfilAlarma;

  const handleCambiarPerfilAlarma = (perfil: PerfilAlarma) => {
    setPerfilAlarma(perfil);
    perfilAlarmaRef.current = perfil;
    try {
      localStorage.setItem('pmo_perfil_alarma', perfil);
    } catch (err) {
      console.warn('[Cockpit] Error al persistir pmo_perfil_alarma en localStorage:', err);
    }
  };

  // Métrica de Bloques Diarios de Foco
  const obtenerKeyFocoHoy = () => {
    const hoyStr = formatFechaIsoLocal(new Date());
    return `pmo_foco_metric_${hoyStr}`;
  };

  const [metricasFocoHoy, setMetricasFocoHoy] = useState<{ bloques: number; minutos: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(obtenerKeyFocoHoy());
        if (raw) {
          const parsed = JSON.parse(raw);
          return {
            bloques: Number(parsed.bloques) || 0,
            minutos: Number(parsed.minutos) || 0
          };
        }
      } catch (err) {
        console.warn('[Cockpit] Error al leer pmo_foco_metric de localStorage:', err);
      }
    }
    return { bloques: 0, minutos: 0 };
  });

  const publicarSesionActiva = useCallback(
    async (activo: boolean, finTimestamp: number | null, fase: FasePomodoro, duracionMin: number) => {
      try {
        const item = itemFocoActivoRef.current;
        const payload: SesionActivaPomodoro = {
          finTimestamp: finTimestamp ?? 0,
          faseActual: fase,
          activo,
          itemFocoId: item ? item.id : null,
          itemFocoTipo: item ? item.tipo : null,
          itemFocoTitulo: item ? item.titulo : null,
          duracionMinutos: Math.max(1, Math.round(duracionMin)),
          updatedAt: new Date().toISOString()
        };
        await guardarConfiguracion<SesionActivaPomodoro>(CLAVE_SESION_ACTIVA_POMODORO, payload);
        syncManager.syncPendingRecords().catch(() => {});
      } catch (err) {
        console.warn('[Cockpit Pomodoro] Error al publicar sesión activa:', err);
      }
    },
    []
  );

  // Hidratación inicial multi-dispositivo desde configuracion_usuario (historial + sesión activa)
  useEffect(() => {
    let cancelado = false;
    const hidratarDesdeConfig = async () => {
      try {
        const hoyStr = formatFechaIsoLocal(new Date());
        const keyHoy = `pmo_foco_metric_${hoyStr}`;
        let localHoy: MetricaPomodoroDia | null = null;
        try {
          const rawLs = localStorage.getItem(keyHoy);
          if (rawLs) {
            const p = JSON.parse(rawLs);
            localHoy = {
              bloques: Number(p.bloques) || 0,
              minutos: Number(p.minutos) || 0,
              updatedAt: new Date().toISOString()
            };
          }
        } catch {
          // noop
        }

        const remotoMap = await obtenerConfiguracion<Record<string, MetricaPomodoroDia>>(
          CLAVE_HISTORIAL_POMODORO,
          {}
        );
        if (cancelado) return;

        const localMap: Record<string, MetricaPomodoroDia> = localHoy ? { [hoyStr]: localHoy } : {};
        const fusionado = fusionarHistorialPomodoroDiario(localMap, remotoMap);
        const metricaHoy = fusionado[hoyStr];
        if (metricaHoy) {
          setMetricasFocoHoy({ bloques: metricaHoy.bloques, minutos: metricaHoy.minutos });
          try {
            localStorage.setItem(
              keyHoy,
              JSON.stringify({ bloques: metricaHoy.bloques, minutos: metricaHoy.minutos })
            );
          } catch {
            // noop
          }
        }

        // Sesión activa sincronizada entre dispositivos
        const sesionRemota = await obtenerConfiguracion<SesionActivaPomodoro | null>(
          CLAVE_SESION_ACTIVA_POMODORO,
          null
        );
        if (cancelado || !sesionRemota || !sesionRemota.activo) return;
        const restanteRemoto = Math.ceil((sesionRemota.finTimestamp - Date.now()) / 1000);
        if (restanteRemoto > 2) {
          const durSeg = Math.max(60, Math.round((sesionRemota.duracionMinutos || 25) * 60));
          setFaseActual(sesionRemota.faseActual || 'TRABAJO');
          faseActualRef.current = sesionRemota.faseActual || 'TRABAJO';
          setPomodoroTotal(durSeg);
          pomodoroTotalRef.current = durSeg;
          setPomodoroSegundos(Math.min(durSeg, restanteRemoto));
          targetEndTimestampRef.current = sesionRemota.finTimestamp;
          segmentoInicioRef.current = sesionRemota.faseActual === 'TRABAJO' ? Date.now() : null;
          setTiempoExpirado(false);
          setPomodoroCorriendo(true);
          if (sesionRemota.itemFocoId) {
            onSincronizarItemFocoRemotoRef.current?.(sesionRemota.itemFocoId);
          }
        }
      } catch (err) {
        console.warn('[Cockpit Pomodoro] Error al hidratar configuración multi-dispositivo:', err);
      }
    };

    void hidratarDesdeConfig();
    return () => {
      cancelado = true;
    };
  }, []);

  // Escucha de BroadcastChannel('pmo_hud_bus') para inicios desde Kanban / Detalle 360° (REQ-COCKPIT-04)
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let canal: BroadcastChannel | null = null;
    try {
      canal = new BroadcastChannel(PMO_HUD_BUS_CHANNEL);
      canal.onmessage = (event: MessageEvent<MensajeHudBusPomodoro>) => {
        const msg = event.data;
        if (!msg || msg.type !== 'START_POMODORO_FROM_KANBAN') return;
        const mins = Math.max(1, Math.min(180, Math.round(msg.duracionMinutos || trabajoMinRef.current || 25)));
        const segs = mins * 60;
        if (msg.sourceId) {
          onSincronizarItemFocoRemotoRef.current?.(msg.sourceId);
        }
        expiracionNotificadaRef.current = false;
        setFaseActual('TRABAJO');
        faseActualRef.current = 'TRABAJO';
        setPomodoroTotal(segs);
        pomodoroTotalRef.current = segs;
        setPomodoroSegundos(segs);
        const finTs = Date.now() + segs * 1000;
        targetEndTimestampRef.current = finTs;
        segmentoInicioRef.current = Date.now();
        setTiempoExpirado(false);
        setPomodoroCorriendo(true);
        void publicarSesionActiva(true, finTs, 'TRABAJO', mins);
      };
    } catch {
      // Silencioso en entornos sin BroadcastChannel
    }

    return () => {
      if (canal) {
        try {
          canal.close();
        } catch {
          // noop
        }
      }
    };
  }, [publicarSesionActiva]);

  const registrarBloqueCompletado = (duracionSegundos: number) => {
    try {
      const minBloque = Math.max(1, Math.round(duracionSegundos / 60));
      const hoyStr = formatFechaIsoLocal(new Date());
      const key = `pmo_foco_metric_${hoyStr}`;
      const actual = (() => {
        try {
          const raw = localStorage.getItem(key);
          if (raw) return JSON.parse(raw);
        } catch (err) {
          console.warn('[Cockpit] Error al leer key de foco actual en registrarBloqueCompletado:', err);
        }
        return { bloques: 0, minutos: 0 };
      })();
      const actualizado = {
        bloques: (Number(actual.bloques) || 0) + 1,
        minutos: (Number(actual.minutos) || 0) + minBloque
      };
      localStorage.setItem(key, JSON.stringify(actualizado));
      setMetricasFocoHoy(actualizado);

      // Persistir historial diario fusionado en configuracion_usuario para sync multi-dispositivo
      void (async () => {
        try {
          const remotoPrevio = await obtenerConfiguracion<Record<string, MetricaPomodoroDia>>(
            CLAVE_HISTORIAL_POMODORO,
            {}
          );
          const fusionado = fusionarHistorialPomodoroDiario(
            {
              [hoyStr]: {
                bloques: actualizado.bloques,
                minutos: actualizado.minutos,
                updatedAt: new Date().toISOString()
              }
            },
            remotoPrevio
          );
          await guardarConfiguracion(CLAVE_HISTORIAL_POMODORO, fusionado);
          syncManager.syncPendingRecords().catch(() => {});
        } catch (errSync) {
          console.warn('[Cockpit FocusMetric] Error al sincronizar historial diario:', errSync);
        }
      })();
    } catch (e) {
      console.warn('[Cockpit FocusMetric] Error al persistir bloque de foco:', e);
    }
  };

  const acreditarHorasFocoEnEntidad = async (duracionSegundos: number) => {
    const itemFoco = itemFocoActivoRef.current;
    if (!itemFoco || !Number.isFinite(duracionSegundos) || duracionSegundos <= 0) return;

    const entidadId = String(itemFoco.raw?.id || itemFoco.id || '').trim();
    if (!entidadId) return;

    if (itemFoco.tipo === 'TAREA') {
      await acreditarHorasFocoEnTareaPorId(entidadId, duracionSegundos);
    } else if (itemFoco.tipo === 'HABITO') {
      await acreditarHorasFocoEnHabitoPorId(entidadId, duracionSegundos);
    }
  };

  const acreditarSegmentoPendienteSiAplica = (minSegundos: number = 15) => {
    if (faseActualRef.current !== 'TRABAJO' || segmentoInicioRef.current === null) return;
    const inicio = segmentoInicioRef.current;
    segmentoInicioRef.current = null;
    const transcurrido = Math.max(0, Math.round((Date.now() - inicio) / 1000));
    if (transcurrido >= minSegundos) {
      void acreditarHorasFocoEnEntidad(transcurrido);
    }
  };

  const cerrarAudioActivo = () => {
    if (audioCloseTimerRef.current) {
      clearTimeout(audioCloseTimerRef.current);
      audioCloseTimerRef.current = null;
    }
    if (activeAudioCtxRef.current) {
      const ctxToClose = activeAudioCtxRef.current;
      activeAudioCtxRef.current = null;
      try {
        if (ctxToClose.state !== 'closed') {
          ctxToClose.close().catch((errClose) => {
            console.debug('[Cockpit Audio] Fallo al cerrar ctxToClose promise:', errClose);
          });
        }
      } catch (err) {
        console.debug('[Cockpit Audio] Excepción al cerrar audio context activo:', err);
      }
    }
  };

  useEffect(() => {
    return () => {
      cerrarAudioActivo();
    };
  }, []);

  // Web Audio API Synthesis
  const programarCicloAlarma = (
    ctx: AudioContext,
    destino: AudioNode,
    perfilActivo: Exclude<PerfilAlarma, 'silencio'>,
    tInicio: number
  ): number => {
    if (perfilActivo === 'digital') {
      [
        { freq: 1567.98, t: 0, dur: 0.1 },
        { freq: 2093.0, t: 0.14, dur: 0.14 }
      ].forEach(({ freq, t, dur }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, tInicio + t);

        gain.gain.setValueAtTime(0.0001, tInicio + t);
        gain.gain.linearRampToValueAtTime(0.42, tInicio + t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, tInicio + t + dur);

        osc.connect(gain);
        gain.connect(destino);
        osc.start(tInicio + t);
        osc.stop(tInicio + t + dur + 0.02);
      });
      return 0.3;
    }

    if (perfilActivo === 'cristal') {
      [880, 1108.73, 1318.51].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const inicio = tInicio + idx * 0.1;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, inicio);

        gain.gain.setValueAtTime(0.0001, inicio);
        gain.gain.exponentialRampToValueAtTime(0.4, inicio + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.45);

        osc.connect(gain);
        gain.connect(destino);
        osc.start(inicio);
        osc.stop(inicio + 0.48);
      });
      return 0.68;
    }

    if (perfilActivo === 'gong') {
      [
        { freq: 130.81, peak: 0.45, dur: 1.15 },
        { freq: 196.0, peak: 0.18, dur: 0.95 },
        { freq: 261.63, peak: 0.09, dur: 0.75 }
      ].forEach(({ freq, peak, dur }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, tInicio);

        gain.gain.setValueAtTime(0.0001, tInicio);
        gain.gain.exponentialRampToValueAtTime(peak, tInicio + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, tInicio + dur);

        osc.connect(gain);
        gain.connect(destino);
        osc.start(tInicio);
        osc.stop(tInicio + dur + 0.04);
      });
      return 1.2;
    }

    if (perfilActivo === 'radar') {
      [
        { freq: 620, t: 0 },
        { freq: 780, t: 0.12 },
        { freq: 940, t: 0.24 }
      ].forEach(({ freq, t }) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, tInicio + t);

        gain.gain.setValueAtTime(0.0001, tInicio + t);
        gain.gain.exponentialRampToValueAtTime(0.38, tInicio + t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, tInicio + t + 0.11);

        osc.connect(gain);
        gain.connect(destino);
        osc.start(tInicio + t);
        osc.stop(tInicio + t + 0.12);
      });
      return 0.38;
    }

    // Campana Zen (default)
    [
      { freq: 528, peak: 0.42, dur: 0.95 },
      { freq: 792, peak: 0.16, dur: 0.8 }
    ].forEach(({ freq, peak, dur }) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, tInicio);

      gain.gain.setValueAtTime(0.0001, tInicio);
      gain.gain.exponentialRampToValueAtTime(peak, tInicio + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, tInicio + dur);

      osc.connect(gain);
      gain.connect(destino);
      osc.start(tInicio);
      osc.stop(tInicio + dur + 0.04);
    });
    return 1.0;
  };

  const reproducirAlarmaFin = async (
    perfilOverride?: PerfilAlarma,
    repeticiones: number = 1,
    esFinDescanso: boolean = false
  ) => {
    const perfilActivo = perfilOverride ?? perfilAlarmaRef.current;
    if (perfilActivo === 'silencio') {
      cerrarAudioActivo();
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as WindowConWebkitAudio).webkitAudioContext;
      if (!AudioCtx) return;

      cerrarAudioActivo();
      const ctx = new AudioCtx();
      activeAudioCtxRef.current = ctx;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.setValueAtTime(-3, ctx.currentTime);
      limiter.knee.setValueAtTime(6, ctx.currentTime);
      limiter.ratio.setValueAtTime(12, ctx.currentTime);
      limiter.attack.setValueAtTime(0.002, ctx.currentTime);
      limiter.release.setValueAtTime(0.1, ctx.currentTime);
      limiter.connect(ctx.destination);

      let cursor = ctx.currentTime;
      if (esFinDescanso) {
        // Señal diferenciada suave (arpegio ascendente cálido) para fin de descanso
        [
          { freq: 440, t: 0, dur: 0.22 },
          { freq: 659.25, t: 0.16, dur: 0.35 }
        ].forEach(({ freq, t, dur }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, cursor + t);
          gain.gain.setValueAtTime(0.0001, cursor + t);
          gain.gain.exponentialRampToValueAtTime(0.32, cursor + t + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, cursor + t + dur);
          osc.connect(gain);
          gain.connect(limiter);
          osc.start(cursor + t);
          osc.stop(cursor + t + dur + 0.03);
        });
        cursor += 0.6;
      } else {
        const ciclos = Math.max(1, repeticiones);
        const pausaEntreCiclosSec = 0.6;
        let duracionCiclo = 0;

        for (let i = 0; i < ciclos; i++) {
          duracionCiclo = programarCicloAlarma(ctx, limiter, perfilActivo, cursor);
          cursor += duracionCiclo + (i < ciclos - 1 ? pausaEntreCiclosSec : 0);
        }
      }

      const cierreMs = Math.ceil((cursor - ctx.currentTime + 0.35) * 1000);
      audioCloseTimerRef.current = setTimeout(() => {
        if (activeAudioCtxRef.current === ctx) {
          activeAudioCtxRef.current = null;
        }
        audioCloseTimerRef.current = null;
        try {
          if (ctx.state !== 'closed') {
            ctx.close().catch((errClose) => {
              console.debug('[Cockpit Audio] Fallo al cerrar audio context diferido:', errClose);
            });
          }
        } catch (err) {
          console.debug('[Cockpit Audio] Excepción en cierre diferido de audio context:', err);
        }
      }, cierreMs);
    } catch (err) {
      console.warn('[Cockpit Audio] No se pudo reproducir la alarma:', err);
    }
  };

  const lanzarNotificacionExpirado = (faseFinalizada: FasePomodoro) => {
    const titulo =
      faseFinalizada === 'TRABAJO'
        ? 'Cockpit: Bloque de Foco Completado'
        : 'Cockpit: Descanso Finalizado';
    const cuerpo =
      faseFinalizada === 'TRABAJO'
        ? 'Buen trabajo. Momento de recargar energía en descanso.'
        : 'Descanso completado. Listo para el siguiente bloque de enfoque.';
    try {
      if (typeof Notification === 'undefined') return;
      if (Notification.permission === 'granted') {
        new Notification(titulo, { body: cuerpo });
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then((perm) => {
          if (perm === 'granted') {
            new Notification(titulo, { body: cuerpo });
          }
        });
      }
    } catch (e) {
      console.warn('[Cockpit Notification] Error al emitir notificación:', e);
    }
  };

  // Motor Absoluto de Temporizador sin Deriva basado en Date.now()
  useEffect(() => {
    if (!pomodoroCorriendo) {
      if (timerPomodoroRef.current) {
        clearInterval(timerPomodoroRef.current);
        timerPomodoroRef.current = null;
      }
      targetEndTimestampRef.current = null;
      return;
    }

    if (targetEndTimestampRef.current === null) {
      const segundosBase = pomodoroSegundos > 0 ? pomodoroSegundos : pomodoroTotalRef.current;
      targetEndTimestampRef.current = Date.now() + segundosBase * 1000;
    }

    const actualizarRestante = () => {
      if (targetEndTimestampRef.current === null) return;
      const restante = Math.max(0, Math.ceil((targetEndTimestampRef.current - Date.now()) / 1000));
      setPomodoroSegundos((prev) => (prev === restante ? prev : restante));
      if (restante <= 0) {
        if (timerPomodoroRef.current) {
          clearInterval(timerPomodoroRef.current);
          timerPomodoroRef.current = null;
        }
        targetEndTimestampRef.current = null;
        setPomodoroCorriendo(false);
        setTiempoExpirado(true);
      }
    };

    actualizarRestante();
    timerPomodoroRef.current = setInterval(actualizarRestante, 250);
    document.addEventListener('visibilitychange', actualizarRestante);

    return () => {
      if (timerPomodoroRef.current) {
        clearInterval(timerPomodoroRef.current);
        timerPomodoroRef.current = null;
      }
      document.removeEventListener('visibilitychange', actualizarRestante);
    };
  }, [pomodoroCorriendo]);

  // Efecto de Expiración con Ciclos Automáticos y Acreditación Dual (REQ-COCKPIT-04)
  useEffect(() => {
    if (!tiempoExpirado) {
      expiracionNotificadaRef.current = false;
      return;
    }
    if (expiracionNotificadaRef.current) return;
    expiracionNotificadaRef.current = true;

    const faseTerminada = faseActualRef.current;
    const duracionCompletada = pomodoroTotalRef.current;

    if (faseTerminada === 'TRABAJO') {
      registrarBloqueCompletado(duracionCompletada);
      if (segmentoInicioRef.current !== null) {
        acreditarSegmentoPendienteSiAplica(1);
      } else {
        void acreditarHorasFocoEnEntidad(duracionCompletada);
      }
      void reproducirAlarmaFin(undefined, 2, false);
    } else {
      segmentoInicioRef.current = null;
      void reproducirAlarmaFin(undefined, 1, true);
    }

    lanzarNotificacionExpirado(faseTerminada);

    const { siguienteFase, minutos, nuevosCiclosCompletados } = calcularSiguienteFasePomodoro(
      faseTerminada,
      ciclosCompletadosRef.current,
      {
        trabajoMin: trabajoMinRef.current,
        descansoCortoMin: DESCANSO_CORTO_MIN,
        descansoLargoMin: DESCANSO_LARGO_MIN,
        ciclosParaLargo: CICLOS_PARA_LARGO
      }
    );

    setFaseActual(siguienteFase);
    faseActualRef.current = siguienteFase;
    setCiclosCompletados(nuevosCiclosCompletados);
    ciclosCompletadosRef.current = nuevosCiclosCompletados;

    const nuevosSegundos = minutos * 60;
    setPomodoroTotal(nuevosSegundos);
    pomodoroTotalRef.current = nuevosSegundos;
    setPomodoroSegundos(nuevosSegundos);

    if (ciclosAutomaticosRef.current) {
      const nuevoFin = Date.now() + nuevosSegundos * 1000;
      targetEndTimestampRef.current = nuevoFin;
      segmentoInicioRef.current = siguienteFase === 'TRABAJO' ? Date.now() : null;
      expiracionNotificadaRef.current = false;
      setTiempoExpirado(false);
      setPomodoroCorriendo(true);
      void publicarSesionActiva(true, nuevoFin, siguienteFase, minutos);
    } else {
      void publicarSesionActiva(false, null, siguienteFase, minutos);
    }
  }, [tiempoExpirado, publicarSesionActiva]);

  const handleToggleCiclosAutomaticos = () => {
    setCiclosAutomaticos((prev) => {
      const next = !prev;
      ciclosAutomaticosRef.current = next;
      try {
        localStorage.setItem(CLAVE_CICLOS_AUTO_LS, String(next));
      } catch {
        // noop
      }
      return next;
    });
  };

  const saltarFase = () => {
    if (timerPomodoroRef.current) {
      clearInterval(timerPomodoroRef.current);
      timerPomodoroRef.current = null;
    }
    cerrarAudioActivo();
    targetEndTimestampRef.current = null;
    segmentoInicioRef.current = null;
    expiracionNotificadaRef.current = false;
    const segsTrabajo = trabajoMinRef.current * 60;
    setFaseActual('TRABAJO');
    faseActualRef.current = 'TRABAJO';
    setPomodoroTotal(segsTrabajo);
    pomodoroTotalRef.current = segsTrabajo;
    setPomodoroSegundos(segsTrabajo);
    setPomodoroCorriendo(false);
    setTiempoExpirado(false);
    void publicarSesionActiva(false, null, 'TRABAJO', trabajoMinRef.current);
  };

  const handleTogglePomodoro = () => {
    if (tiempoExpirado) {
      handleResetPomodoro();
      return;
    }
    if (pomodoroCorriendo) {
      const restante = targetEndTimestampRef.current
        ? Math.max(0, Math.ceil((targetEndTimestampRef.current - Date.now()) / 1000))
        : pomodoroSegundos;
      targetEndTimestampRef.current = null;
      acreditarSegmentoPendienteSiAplica(15);
      setPomodoroSegundos(restante);
      setPomodoroCorriendo(false);
      void publicarSesionActiva(false, null, faseActualRef.current, Math.round(pomodoroTotalRef.current / 60));
    } else {
      expiracionNotificadaRef.current = false;
      const base = pomodoroSegundos > 0 ? pomodoroSegundos : pomodoroTotal;
      if (pomodoroSegundos <= 0) {
        setPomodoroSegundos(base);
      }
      const finTs = Date.now() + base * 1000;
      targetEndTimestampRef.current = finTs;
      segmentoInicioRef.current = faseActualRef.current === 'TRABAJO' ? Date.now() : null;
      setPomodoroCorriendo(true);
      void publicarSesionActiva(true, finTs, faseActualRef.current, Math.round(pomodoroTotalRef.current / 60));
    }
  };

  const handleResetPomodoro = () => {
    if (timerPomodoroRef.current) {
      clearInterval(timerPomodoroRef.current);
      timerPomodoroRef.current = null;
    }
    cerrarAudioActivo();
    acreditarSegmentoPendienteSiAplica(15);
    targetEndTimestampRef.current = null;
    expiracionNotificadaRef.current = false;
    setPomodoroCorriendo(false);
    setTiempoExpirado(false);
    setPomodoroSegundos(pomodoroTotal);
    void publicarSesionActiva(false, null, faseActualRef.current, Math.round(pomodoroTotalRef.current / 60));
  };

  const handleSetPresetPomodoro = (minutos: number) => {
    if (timerPomodoroRef.current) {
      clearInterval(timerPomodoroRef.current);
      timerPomodoroRef.current = null;
    }
    acreditarSegmentoPendienteSiAplica(15);
    targetEndTimestampRef.current = null;
    expiracionNotificadaRef.current = false;
    const segundos = minutos * 60;
    setTrabajoMin(minutos);
    trabajoMinRef.current = minutos;
    setFaseActual('TRABAJO');
    faseActualRef.current = 'TRABAJO';
    setPomodoroTotal(segundos);
    pomodoroTotalRef.current = segundos;
    setPomodoroSegundos(segundos);
    setInputMinutosCustom(String(minutos));
    setPomodoroCorriendo(false);
    setTiempoExpirado(false);
    void publicarSesionActiva(false, null, 'TRABAJO', minutos);
    try {
      localStorage.setItem('pmo_pomodoro_minutos', String(minutos));
    } catch (err) {
      console.warn('[Cockpit Pomodoro] Error al guardar pmo_pomodoro_minutos en localStorage:', err);
    }
  };

  const handleAplicarMinutosCustom = () => {
    const min = parseInt(inputMinutosCustom, 10);
    if (!isNaN(min) && min >= 1 && min <= 180) {
      handleSetPresetPomodoro(min);
    }
    setCustomMinutosAbierto(false);
  };

  const tiempoPomodoroStr = useMemo(() => {
    const m = Math.floor(pomodoroSegundos / 60);
    const s = pomodoroSegundos % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }, [pomodoroSegundos]);

  const pctPomodoro = useMemo(() => {
    return Math.min(100, Math.max(0, ((pomodoroTotal - pomodoroSegundos) / pomodoroTotal) * 100));
  }, [pomodoroTotal, pomodoroSegundos]);

  // Cierre automático de popovers por clic fuera o Escape
  useEffect(() => {
    if (!customMinutosAbierto && !sonidoPopoverAbierto) return;

    const handlePointerOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        customMinutosAbierto &&
        customPopoverRef.current &&
        !customPopoverRef.current.contains(target)
      ) {
        setCustomMinutosAbierto(false);
      }
      if (
        sonidoPopoverAbierto &&
        sonidoPopoverRef.current &&
        !sonidoPopoverRef.current.contains(target)
      ) {
        setSonidoPopoverAbierto(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setCustomMinutosAbierto(false);
        setSonidoPopoverAbierto(false);
      }
    };

    const docs: Document[] = [document];
    if (pipWindow?.document && pipWindow.document !== document) {
      docs.push(pipWindow.document);
    }

    docs.forEach((doc) => {
      doc.addEventListener('mousedown', handlePointerOutside);
      doc.addEventListener('keydown', handleEscape);
    });

    return () => {
      docs.forEach((doc) => {
        doc.removeEventListener('mousedown', handlePointerOutside);
        doc.removeEventListener('keydown', handleEscape);
      });
    };
  }, [customMinutosAbierto, sonidoPopoverAbierto, pipWindow]);

  // Heartbeat de presencia delegado exclusivamente a desktop/preload.js (sin escrituras cada 1s a localStorage - REQ-PERF-COCKPIT-F2)
  return {
    pomodoroSegundos,
    pomodoroTotal,
    pomodoroCorriendo,
    tiempoExpirado,
    tiempoPomodoroStr,
    pctPomodoro,
    faseActual,
    ciclosCompletados,
    ciclosAutomaticos,
    descansoCortoMin: DESCANSO_CORTO_MIN,
    descansoLargoMin: DESCANSO_LARGO_MIN,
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
  };
}
