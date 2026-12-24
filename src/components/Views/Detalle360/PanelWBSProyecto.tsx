/**
 * ============================================================================
 * ARCHIVO: src/components/Views/Detalle360/PanelWBSProyecto.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-REFACTOR-P1-06 (Desacoplamiento Modular de Pestaña WBS)
 * DESCRIPCIÓN: Panel de Estructura Jerárquica de Entregables e Hitos (WBS),
 *              Grafo de Red aislado, Ruta Crítica CPM, desglose de tareas,
 *              subtareas y gastos bajo estándar visual Cobalt Aerodynamic (A.2.2).
 * ============================================================================
 */

import React, { useState, useEffect, useRef } from 'react';
import { CollapsibleMotion } from '../../UI/CollapsibleMotion';
import {
  Layers,
  Milestone,
  Flag,
  ChevronRight,
  ChevronDown,
  Package,
  Flame,
  Calendar,
  CheckSquare,
  Bot,
  DollarSign,
  Trash2,
  Check,
  Clock,
  Receipt,
  Tag,
  Gem,
  Circle,
  FolderOpen,
  Plus,
  Pencil,
  Link2,
  Play,
  Timer,
  CalendarCheck
} from 'lucide-react';
import { db } from '../../../db/db';
import { BadgeNotasVinculadas } from '../../Notas/BadgeNotasVinculadas';
import { syncManager } from '../../../services/syncManager';
import type {
  ProyectoRecord,
  HitoWbsRecord,
  TareaRecord,
  GastoRecord,
  SubtareaPaso
} from '../../../types';
import { GrafoWBS, type GrafoWBSPreloadedData } from '../../WBS/GrafoWBS';
import { ModalDoDAdvertencia } from '../../Modals/ModalDoDAdvertencia';
import { calcularDesfaseDias, clasificarDesfase } from '../../../utils/metricasEjecucionHelpers';
import { validarDoDSubtareas } from '../../../utils/entityNormalizer';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import { obtenerSimboloMoneda } from '../../../utils/monedaHelpers';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import { useUndoDelete } from '../../../hooks/useUndoDelete';
import { eliminarHitoWBS } from '../../../services/proyectosService';

export interface FaseAgrupadaWBS {
  nombre: string;
  paquetes: HitoWbsRecord[];
  marcadores: HitoWbsRecord[];
  pesoTotal: number;
}

export interface CPMCalculoProyecto {
  rutaCritica: string[];
  duracionProyecto: number;
}

export interface PanelWBSProyectoProps {
  proyectoActivo: ProyectoRecord;
  hitosProyecto: HitoWbsRecord[];
  cpmCalculo: CPMCalculoProyecto;
  fasesAgrupadas: FaseAgrupadaWBS[];
  tareasPorHito: Map<string, TareaRecord[]>;
  gastosPorHito: Map<string, GastoRecord[]>;
  subtareasPorTareaMap: Map<string, SubtareaPaso[]>;
  gastosPorTareaMap: Map<string, GastoRecord[]>;
  tareasGenerales: TareaRecord[];
  gastosGenerales: GastoRecord[];
  tareasCompartidasMap?: Map<string, string>;
  datosGrafoPreloaded?: GrafoWBSPreloadedData;
  onIniciarPomodoro?: (tarea: TareaRecord) => void;
  pomodoroTareaActivaId?: string | null;
  pomodoroEnEjecucion?: boolean;
  onAbrirModalCrearHitoFase: (nombreFase?: string) => void;
  onCrearTareaHito: (hitoCodigo?: string) => void;
  onEditarTarea: (tareaId: string) => void;
  onEditarHito?: (hito: HitoWbsRecord) => void;
  onEditarGasto?: (gasto: GastoRecord) => void;
  onDesglosarConIA: (paquete: HitoWbsRecord) => void;
  onRegistrarGastoHito: (hitoIdKey: string) => void;
  hitoCodigoInicial?: string | null;
  onHitoInicialConsumido?: () => void;
}

function getPropStr(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

export const PanelWBSProyecto: React.FC<PanelWBSProyectoProps> = ({
  proyectoActivo,
  hitosProyecto,
  cpmCalculo,
  fasesAgrupadas,
  tareasPorHito,
  gastosPorHito,
  subtareasPorTareaMap,
  gastosPorTareaMap,
  tareasGenerales,
  gastosGenerales,
  tareasCompartidasMap,
  datosGrafoPreloaded,
  onIniciarPomodoro,
  pomodoroTareaActivaId,
  pomodoroEnEjecucion,
  onAbrirModalCrearHitoFase,
  onCrearTareaHito,
  onEditarTarea,
  onEditarHito,
  onEditarGasto,
  onDesglosarConIA,
  onRegistrarGastoHito,
  hitoCodigoInicial,
  onHitoInicialConsumido
}) => {
  const { programarEliminacion } = useUndoDelete();
  const [hitosExpandidos, setHitosExpandidos] = useState<Record<string, boolean>>({});
  const [pasosExpandidosMap, setPasosExpandidosMap] = useState<Record<string, boolean>>({});
  const [gastosPopoverTareaId, setGastosPopoverTareaId] = useState<string | null>(null);
  const [elementoResaltadoId, setElementoResaltadoId] = useState<string | null>(null);
  const [dodPendienteWbs, setDodPendienteWbs] = useState<{
    tarea: TareaRecord;
    pendientes: number;
    total: number;
  } | null>(null);

  const simboloMoneda = obtenerSimboloMoneda(proyectoActivo.moneda_base);

  // Enfoque automático de nodo WBS desde deep-link Kanban -> Detalle 360° (REQ-KANBAN-07)
  useEffect(() => {
    if (!hitoCodigoInicial || hitosProyecto.length === 0) return;
    const targetNorm = hitoCodigoInicial.trim().toUpperCase();
    const hitoMatch = hitosProyecto.find((h) => {
      const cod = String(h.codigo_legado || '').trim().toUpperCase();
      const wbs = String(h.wbs_code || '').trim().toUpperCase();
      return cod === targetNorm || wbs === targetNorm;
    });

    if (!hitoMatch) {
      onHitoInicialConsumido?.();
      return;
    }

    const hitoKey = hitoMatch.codigo_legado || hitoMatch.id;
    setHitosExpandidos((prev) => ({ ...prev, [hitoMatch.id]: true }));
    setElementoResaltadoId(hitoKey);

    const scrollTimer = window.setTimeout(() => {
      const elem =
        document.getElementById(`wbs-nodo-${hitoKey}`) ||
        document.getElementById(`wbs-nodo-${hitoMatch.id}`);
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      onHitoInicialConsumido?.();
    }, 90);

    const clearTimer = window.setTimeout(() => {
      setElementoResaltadoId((curr) => (curr === hitoKey ? null : curr));
    }, 2400);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [hitoCodigoInicial, hitosProyecto, onHitoInicialConsumido]);

  const toggleHito = (id: string) => {
    setHitosExpandidos((prev) => ({
      ...prev,
      [id]: prev[id] === undefined ? false : !prev[id]
    }));
  };

  const toggleTodosHitos = (expandir: boolean) => {
    const nuevoEstado: Record<string, boolean> = {};
    hitosProyecto.forEach((h: HitoWbsRecord) => {
      nuevoEstado[h.id] = expandir;
    });
    setHitosExpandidos(nuevoEstado);
  };

  const togglePasosTarea = (tareaId: string) => {
    setPasosExpandidosMap((prev) => ({
      ...prev,
      [tareaId]: !prev[tareaId]
    }));
  };

  const toggleCompletarMarcador = async (hito: HitoWbsRecord) => {
    const esCompletado = hito.estado === '03_Completado' || getPropStr(hito, 'Estado') === '03_Completado';
    const nuevoEstado = esCompletado ? '01_Pendiente' : '03_Completado';
    const nowIso = new Date().toISOString();
    const hoyLocal = formatFechaIsoLocal(new Date());
    await db.hitos_wbs.update(hito.id, {
      estado: nuevoEstado,
      fecha_real_fin: nuevoEstado === '03_Completado' ? hoyLocal : undefined,
      version: (hito.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });
    syncManager.syncPendingRecords().catch(() => {});
    mostrarToastCobalt(
      esCompletado ? 'Marcador reabierto' : 'Checkpoint DoD validado',
      'success',
      2000
    );
  };

  const ejecutarToggleTareaWbs = async (t: TareaRecord, nuevoEstado: '02_Por_Hacer' | '04_Completado') => {
    const nowIso = new Date().toISOString();
    const esCompletar = nuevoEstado === '04_Completado';
    await db.tareas.update(t.id, {
      estado_tarea: nuevoEstado,
      fecha_completado: esCompletar ? formatFechaIsoLocal(new Date()) : '',
      version: (t.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });
    syncManager.syncPendingRecords().catch(() => {});
  };

  const handleToggleTareaWbs = async (t: TareaRecord, esCompletadaActual: boolean) => {
    if (esCompletadaActual) {
      await ejecutarToggleTareaWbs(t, '02_Por_Hacer');
      return;
    }

    const codUpper = String(t.codigo_legado || '').trim().toUpperCase();
    const idUpper = String(t.id || '').trim().toUpperCase();
    const pasosPorCod = codUpper ? subtareasPorTareaMap.get(codUpper) || [] : [];
    const pasosPorId = idUpper && idUpper !== codUpper ? subtareasPorTareaMap.get(idUpper) || [] : [];
    const pasosCombinados = pasosPorCod.length > 0 ? pasosPorCod : pasosPorId;
    const idPadreRef = pasosPorCod.length > 0 ? codUpper : idUpper;
    const dod = validarDoDSubtareas(idPadreRef, pasosCombinados);

    if (!dod.valido) {
      setDodPendienteWbs({ tarea: t, pendientes: dod.pendientes, total: dod.total });
      return;
    }

    await ejecutarToggleTareaWbs(t, '04_Completado');
  };

  const hoyLocalBanner = formatFechaIsoLocal(new Date());
  const criticosSet = new Set(cpmCalculo.rutaCritica.map((c) => String(c).trim().toUpperCase()));
  let hitosVencidosCount = 0;
  let hitosCriticosVencidosCount = 0;
  hitosProyecto.forEach((h) => {
    const estH = String(h.estado || getPropStr(h, 'Estado') || '').toUpperCase();
    const compH = estH.includes('03_') || estH.includes('COMPLETAD');
    if (compH) return;
    const fLim = String(h.fecha_limite || h.fecha_limite_plan || '').split('T')[0].trim();
    if (fLim && fLim < hoyLocalBanner) {
      hitosVencidosCount++;
      const codH = String(h.codigo_legado || h.id || '').trim().toUpperCase();
      if (criticosSet.has(codH)) {
        hitosCriticosVencidosCount++;
      }
    }
  });

  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const handleNodoGrafoClick = (tipo: string, id: string, hitoPadreId?: string) => {
    if (hitoPadreId) {
      setHitosExpandidos((prev) => ({ ...prev, [hitoPadreId]: true }));
    }

    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);

    scrollTimerRef.current = setTimeout(() => {
      const targetId = tipo.includes('tarea') ? `wbs-tarea-${id}` : `wbs-nodo-${id}`;
      let elem = document.getElementById(targetId);
      if (!elem) {
        elem = document.getElementById(`wbs-tarea-${id}`) || document.getElementById(`wbs-nodo-${id}`);
      }
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setElementoResaltadoId(id);
        highlightTimerRef.current = setTimeout(() => setElementoResaltadoId(null), 1800);
      }
    }, 60);
  };

  return (
    <div className="space-y-6">
      {/* Banner de Estado de Ruta Crítica CPM */}
      <div className="portal-surface bg-[#0D1526] p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs border border-slate-800/80">
        <div className="flex items-center gap-2.5">
          <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
          <div>
            <span className="font-bold text-slate-100">Ruta Crítica CPM:</span>
            <span className="font-mono font-bold text-amber-400 ml-1">
              {cpmCalculo.rutaCritica.length} hitos críticos
            </span>
            <span className="text-slate-400 mx-1.5">•</span>
            <span className="font-mono text-slate-400 tabular-nums">
              Duración calculada: {cpmCalculo.duracionProyecto} días
            </span>
          </div>
        </div>
        <div
          className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold font-mono tabular-nums border ${
            hitosCriticosVencidosCount > 0
              ? 'bg-rose-950/60 text-rose-300 border-rose-500/40'
              : hitosVencidosCount > 0
                ? 'bg-amber-950/60 text-amber-300 border-amber-500/40'
                : 'bg-emerald-950/60 text-emerald-400 border-emerald-800/60'
          }`}
        >
          {hitosCriticosVencidosCount > 0
            ? `${hitosCriticosVencidosCount} ${hitosCriticosVencidosCount === 1 ? 'crítico vencido' : 'críticos vencidos'}`
            : hitosVencidosCount > 0
              ? `${hitosVencidosCount} ${hitosVencidosCount === 1 ? 'hito con desfase' : 'hitos con desfase'}`
              : 'Cronograma en Fecha'}
        </div>
      </div>

      {/* LIENZO INTERACTIVO: GRAFO DE RED WBS AISLADO POR PROYECTO */}
      <div className="w-full h-[500px] md:h-[680px] rounded-2xl overflow-hidden border border-slate-800 shadow-inner">
        <GrafoWBS
          proyectoId={proyectoActivo.codigo_legado || proyectoActivo.id}
          hitosExternos={hitosProyecto}
          datosPreloaded={datosGrafoPreloaded}
          onNodoClick={handleNodoGrafoClick}
        />
      </div>

      {/* Encabezado de Cascada WBS */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-300">
              Estructura Jerárquica de Entregables e Hitos (WBS)
            </h2>
            <button
              type="button"
              onClick={() => toggleTodosHitos(true)}
              className="text-[11px] text-sky-400 hover:underline font-bold px-1.5 cursor-pointer"
            >
              Expandir todos
            </button>
            <span className="text-slate-500">|</span>
            <button
              type="button"
              onClick={() => toggleTodosHitos(false)}
              className="text-[11px] text-slate-400 hover:underline font-semibold px-1.5 cursor-pointer"
            >
              Colapsar todos
            </button>
          </div>

          <button
            type="button"
            onClick={() => onAbrirModalCrearHitoFase('Fase General')}
            className="h-9 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-xl border border-sky-500/40 bg-[#0D1526] hover:bg-sky-500/15 text-sky-300 text-xs font-semibold flex items-center gap-2 shadow-[0_0_12px_rgba(56,189,248,0.12)] transition-[transform,color,background-color,border-color] duration-150 active:scale-95 cursor-pointer"
          >
            <Milestone className="w-3.5 h-3.5 text-sky-300" strokeWidth={1.75} />
            <span>Nuevo Hito / Entregable</span>
          </button>
        </div>

        {/* Agrupamiento por Fases Nivel 1 */}
        {fasesAgrupadas.length === 0 ? (
          <div className="portal-surface bg-[#0D1526] p-8 text-center text-xs text-slate-400 rounded-2xl border border-dashed border-slate-800">
            No se registran hitos específicos en este proyecto. Puedes crear paquetes de trabajo e hitos con "+ Nuevo Hito / Entregable".
          </div>
        ) : (
          <div className="space-y-6">
            {fasesAgrupadas.map((fase, idxFase) => {
              const pctPesoFase = Math.round(fase.pesoTotal * 100);
              let tareasTotalFase = 0;
              let tareasHechasFase = 0;
              fase.paquetes.forEach((h) => {
                const hKey = String(h.codigo_legado || h.id).toUpperCase();
                const listaT = tareasPorHito.get(hKey) || [];
                tareasTotalFase += listaT.length;
                tareasHechasFase += listaT.filter((t) =>
                  String(t.Estado_Tarea || t.estado_tarea || '').includes('Completad')
                ).length;
              });
              const pctAvanceFase =
                tareasTotalFase > 0 ? Math.round((tareasHechasFase / tareasTotalFase) * 100) : 0;

              return (
                <div
                  key={fase.nombre}
                  className="wbs-fase-seccion portal-surface space-y-4 p-4 md:p-5 rounded-xl bg-[#0D1526]/90 border border-slate-800/80"
                >
                  {/* Banner Header de Fase con progreso delgado y botón + visible */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      <span className="inline-flex items-center justify-center min-w-[2.2rem] px-2 h-7 rounded-md bg-violet-500/15 text-violet-300 font-mono tabular-nums font-bold text-[11px] border border-violet-500/30 tracking-tight shrink-0">
                        F{idxFase + 1}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-slate-100 text-sm md:text-base leading-tight break-words">
                            {fase.nombre}
                          </h3>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/60 border border-slate-800/60 text-[11px] text-slate-300 font-mono tabular-nums">
                            {fase.paquetes.length} WP • {fase.marcadores.length} hitos
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/60 border border-slate-800/60 text-[11px] text-sky-300 font-mono tabular-nums">
                            {tareasHechasFase}/{tareasTotalFase} tareas
                          </span>
                        </div>
                        {/* Barra de progreso delgada de la Fase */}
                        <div className="flex items-center gap-2 max-w-xs">
                          <div className="flex-1 bg-slate-800/70 h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-[width] duration-300 ease-out ${pctAvanceFase >= 80 ? 'bg-emerald-400' : 'bg-sky-500'}`}
                              style={{ width: `${pctAvanceFase}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono tabular-nums font-bold text-sky-400 shrink-0">
                            {pctAvanceFase}%
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <span className="h-8 px-2.5 text-xs bg-[#040711]/60 text-sky-300 font-mono tabular-nums font-bold rounded-lg border border-slate-800/80 flex items-center gap-1.5">
                        <span>
                          Peso: <b>{pctPesoFase}%</b>
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => onAbrirModalCrearHitoFase(fase.nombre)}
                        className="min-h-[36px] sm:min-h-[32px] h-8 px-3 rounded-lg border border-sky-500/35 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 cursor-pointer"
                        title={`Añadir Hito o Paquete de Trabajo en ${fase.nombre}`}
                      >
                        <Plus className="w-3.5 h-3.5 text-sky-300" strokeWidth={2} />
                        <Flag className="w-3.5 h-3.5 text-sky-300" strokeWidth={1.75} />
                        <span>Entregable</span>
                      </button>
                    </div>
                  </div>

                  {/* Contenedor jerárquico con línea guía vertical: Fase → Hitos/WP */}
                  <div className="ml-2 sm:ml-3 pl-3 sm:pl-3.5 border-l border-slate-800/80 space-y-3.5">
                  {/* 1. Paquetes de Trabajo (WP) */}
                  {fase.paquetes.length > 0 && (
                    <div className="space-y-3.5">
                      {fase.paquetes.map((h) => {
                        const hitoIdKey = h.codigo_legado || h.id;
                        const estaColapsado = hitosExpandidos[h.id] === false;
                        const nomElem = h.nombre_elemento || h.Nombre_Elemento || h.nombre_hito || h.Nombre_Hito || h.nombre || h.codigo_legado || 'Elemento sin nombre';
                        const tareasHito = tareasPorHito.get(String(hitoIdKey).toUpperCase()) || [];
                        const gastosHito = gastosPorHito.get(String(hitoIdKey).toUpperCase()) || [];

                        let totalGastoHito = 0;
                        gastosHito.forEach((g) => {
                          totalGastoHito +=
                            Number(g.monto_pen ?? g.Monto_PEN ?? g.Monto_Moneda_Base ?? g.monto ?? 0) || 0;
                        });

                        const presEstimadoHito = Number(h.presupuesto_asignado || 0) || 0;
                        const realEjecutadoHito = totalGastoHito;
                        const varianzaHito = presEstimadoHito > 0 ? presEstimadoHito - realEjecutadoHito : 0;
                        const pctConsumidoHito =
                          presEstimadoHito > 0
                            ? Math.round((realEjecutadoHito / presEstimadoHito) * 100)
                            : realEjecutadoHito > 0
                              ? 100
                              : 0;

                        const esCrit = cpmCalculo.rutaCritica.includes(hitoIdKey);
                        const tareasHechasHito = tareasHito.filter((t) =>
                          String(t.Estado_Tarea || t.estado_tarea || '').includes('Completad')
                        ).length;
                        const pctHito =
                          tareasHito.length > 0 ? Math.round((tareasHechasHito / tareasHito.length) * 100) : 0;

                        const esElementoResaltado =
                          elementoResaltadoId === hitoIdKey ||
                          elementoResaltadoId === h.id ||
                          elementoResaltadoId === h.codigo_legado;

                        return (
                          <div
                            key={h.id}
                            id={`wbs-nodo-${hitoIdKey}`}
                            className={`portal-surface bg-[#0D1526]/90 rounded-xl border border-slate-800/80 transition-colors ${esElementoResaltado
                                ? 'ring-1 ring-sky-400/60 shadow-[0_0_20px_rgba(56,189,248,0.28)] transition-[box-shadow,border-color] duration-300'
                                : ''
                              }`}
                          >
                            {/* Header Paquete WP */}
                            <div className="p-3.5 md:p-4 flex flex-col md:flex-row md:items-center justify-between border-b border-slate-800/80 gap-3.5 bg-[#040711]/45 rounded-t-xl">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => toggleHito(h.id)}
                                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer mt-0.5"
                                  title="Expandir o contraer paquete"
                                >
                                  {estaColapsado ? (
                                    <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
                                  ) : (
                                    <ChevronDown className="w-4 h-4" strokeWidth={1.75} />
                                  )}
                                </button>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 mb-1.5 flex-wrap">
                                    {/* Código WP en pill violeta canónica */}
                                    <span className="font-mono tabular-nums text-[10px] font-bold bg-violet-500/15 text-violet-300 px-2 py-0.5 rounded tracking-wide border border-violet-500/30">
                                      {hitoIdKey}
                                    </span>
                                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-md border bg-sky-500/10 text-sky-300 border-sky-500/30 flex items-center gap-1">
                                      <Package className="w-3 h-3" strokeWidth={1.75} />
                                      <span>Paquete WP</span>
                                    </span>
                                    <span className="text-[11px] px-2 py-0.5 rounded-md font-semibold border bg-slate-900/60 text-slate-300 border-slate-800/60">
                                      {h.estado ? String(h.estado).replace(/^\d+_/, '').replace(/_/g, ' ') : 'Pendiente'}
                                    </span>
                                    {esCrit && (
                                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-500/10 text-rose-300 border border-rose-500/30 flex items-center gap-1">
                                        <Flame className="w-3 h-3 text-rose-400" strokeWidth={1.75} />
                                        <span>Ruta Crítica</span>
                                      </span>
                                    )}
                                    <span className="text-[11px] text-slate-300 font-mono tabular-nums inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/60 border border-slate-800/60">
                                      <Calendar className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
                                      <span>{h.fecha_limite || h.Fecha_Limite_Plan || h.fecha_limite_plan || '-'}</span>
                                    </span>
                                    <span className="text-[11px] bg-slate-900/60 text-sky-300 font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border border-slate-800/60">
                                      Peso: {(() => {
                                        const rawP = Number(h.peso_pct ?? h.peso_ponderado_pct ?? h.Peso_Ponderado_Pct ?? 0) || 0;
                                        return Math.round(rawP > 1 ? rawP : rawP * 100);
                                      })()}%
                                    </span>
                                    {hitoIdKey && (
                                      <span onClick={(e) => e.stopPropagation()}>
                                        <BadgeNotasVinculadas
                                          codigo={hitoIdKey}
                                          tipo="HITO"
                                          tituloEntidad={nomElem}
                                        />
                                      </span>
                                    )}
                                  </div>

                                  <h3 className="font-bold text-slate-100 text-sm sm:text-base leading-snug break-words">
                                    {nomElem}
                                  </h3>

                                  {/* Barra de Progreso */}
                                  <div className="flex items-center gap-2 mt-2 w-full max-w-xs">
                                    <div className="flex-1 bg-slate-800/70 h-1.5 rounded-full overflow-hidden">
                                      <div
                                        className={`h-full rounded-full transition-[width] duration-300 ease-out ${pctHito >= 80 ? 'bg-emerald-400' : 'bg-sky-500'}`}
                                        style={{ width: `${pctHito}%` }}
                                      />
                                    </div>
                                    <span className="text-[11px] font-mono tabular-nums font-bold text-sky-400 shrink-0">
                                      {pctHito}%
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {/* Panel de Control Financiero & Botones */}
                              <div className="flex items-center gap-2 shrink-0 self-end md:self-center flex-wrap">
                                <div className="px-3 py-2 rounded-xl border border-slate-800/80 bg-[#040711]/60 text-right min-w-[190px]">
                                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                                    <span className="text-slate-400 font-bold uppercase">Est vs Real:</span>
                                    <span className="font-bold text-slate-300">
                                      S/ {presEstimadoHito.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} |{' '}
                                      <b
                                        className={
                                          realEjecutadoHito > presEstimadoHito && presEstimadoHito > 0
                                            ? 'text-rose-400 font-bold'
                                            : 'text-emerald-400 font-bold'
                                        }
                                      >
                                        S/ {realEjecutadoHito.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                      </b>
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1.5 text-[9.5px] font-mono tabular-nums mt-1">
                                    <span
                                      className={
                                        varianzaHito >= 0
                                          ? 'text-emerald-400 font-bold'
                                          : 'text-rose-400 font-bold'
                                      }
                                    >
                                      {presEstimadoHito > 0
                                        ? varianzaHito >= 0
                                          ? `Ahorro +S/ ${varianzaHito.toFixed(2)}`
                                          : `Desvío -S/ ${Math.abs(varianzaHito).toFixed(2)}`
                                        : 'Sin Techo'}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold ${pctConsumidoHito > 100
                                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                                          : pctConsumidoHito >= 80
                                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                        }`}
                                    >
                                      {pctConsumidoHito}%
                                    </span>
                                  </div>
                                </div>

                                {/* Botones de Acción */}
                                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#040711]/60 border border-slate-800/80">
                                  {(h.agendado_calendar === 'Si' || h.agendado_calendar === 'Sí' || Boolean(h.id_evento_calendar)) && (
                                    <span
                                      className="h-8 px-2 rounded-lg bg-sky-500/10 text-sky-300 border border-sky-500/30 text-[10px] font-bold inline-flex items-center gap-1"
                                      title="Sincronizado con Google Calendar"
                                    >
                                      <CalendarCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                                      <span className="hidden xl:inline">GCal</span>
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onCrearTareaHito(hitoIdKey)}
                                    className="min-h-[36px] sm:min-h-[32px] h-8 px-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-bold flex items-center gap-1 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 cursor-pointer"
                                    title="Crear tarea en este paquete"
                                  >
                                    <Plus className="w-3.5 h-3.5 text-slate-950" strokeWidth={2.2} />
                                    <CheckSquare className="w-3 h-3 text-slate-950" strokeWidth={2} />
                                    <span>Tarea</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onDesglosarConIA(h)}
                                    className="h-8 px-2.5 rounded-lg bg-sky-950/40 hover:bg-sky-900/60 text-sky-300 border border-sky-500/30 text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer active:scale-95"
                                    title="Desglosar tareas con IA"
                                  >
                                    <Bot className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                                    <span>IA</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onRegistrarGastoHito(hitoIdKey)}
                                    className="h-8 px-2.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer active:scale-95"
                                    title="Registrar gasto en este paquete"
                                  >
                                    <DollarSign className="w-3 h-3" strokeWidth={1.75} />
                                    <span>Gasto</span>
                                  </button>

                                  {onEditarHito && (
                                    <button
                                      type="button"
                                      onClick={() => onEditarHito(h)}
                                      className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 transition cursor-pointer"
                                      title="Editar paquete de trabajo"
                                      aria-label="Editar paquete de trabajo"
                                    >
                                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const targetHitoId = h.id;
                                      const etiqueta = h.nombre_hito || hitoIdKey || 'Paquete de trabajo';
                                      programarEliminacion({
                                        tabla: 'hitos_wbs',
                                        id: targetHitoId,
                                        etiqueta,
                                        tipo: 'HITO',
                                        commit: async () => {
                                          await eliminarHitoWBS(targetHitoId);
                                        }
                                      });
                                    }}
                                    className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                                    title="Eliminar paquete de trabajo (con opción a deshacer)"
                                    aria-label="Eliminar paquete de trabajo"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* Body Bicolumna: Tareas (col-span-7) vs Gastos (col-span-5) */}
                            <CollapsibleMotion isOpen={!estaColapsado} id={`wbs-paquete-body-${h.id}`}>
                              <div className="p-4 md:p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                                {/* COLUMNA IZQUIERDA: TAREAS (58%) */}
                                <div className="lg:col-span-7 space-y-3">
                                  <div className="flex justify-between items-center px-1 pb-1.5 border-b border-slate-800/80">
                                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                      <Layers className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                                      <span>Tareas del Paquete ({tareasHito.length})</span>
                                    </span>
                                    <span className="text-[11px] font-mono tabular-nums text-slate-400">
                                      {tareasHechasHito} de {tareasHito.length} hechas
                                    </span>
                                  </div>

                                  {tareasHito.length === 0 ? (
                                    <p className="text-xs text-slate-500 italic py-3 text-center bg-[#040711]/50 rounded-xl border border-dashed border-slate-800/80">
                                      Sin tareas asignadas a este paquete de trabajo.
                                    </p>
                                  ) : (
                                    <div className="ml-2 sm:ml-3 pl-3 sm:pl-3.5 border-l border-slate-800/80 space-y-2.5">
                                      {tareasHito.map((t) => {
                                        const tareaIdKey = t.codigo_legado || t.ID_Tarea || t.id;
                                        const esTareaResaltada =
                                          elementoResaltadoId === tareaIdKey ||
                                          elementoResaltadoId === t.id;

                                        // Estado semántico de la tarea
                                        const estRaw = String(t.Estado_Tarea || t.estado_tarea || '').trim();
                                        const estLower = estRaw.toLowerCase();
                                        const esDone =
                                          estLower.includes('completad') ||
                                          estLower.includes('04_') ||
                                          estLower.includes('done');
                                        const esProg =
                                          estLower.includes('proceso') ||
                                          estLower.includes('03_') ||
                                          estLower.includes('progress');
                                        const esBloqOVenc =
                                          estLower.includes('bloquead') ||
                                          estLower.includes('imped') ||
                                          estLower.includes('vencid') ||
                                          estLower.includes('cancel');
                                        const estadoChipLabel = esDone
                                          ? 'Completada'
                                          : esProg
                                            ? 'En Proceso'
                                            : esBloqOVenc
                                              ? 'Bloqueada'
                                              : 'Pendiente';

                                        // Prioridad Eisenhower -> barra lateral absoluta w-1 (ADN TarjetaProyecto/Kanban)
                                        const prio = String(
                                          t.Prioridad_Eisenhower || t.prioridad_eisenhower || ''
                                        ).toUpperCase();
                                        const esAltaPrio =
                                          prio.includes('P1') || prio.includes('01') || prio.includes('ALTA') || prio.includes('URGENTE');
                                        const esMediaPrio = prio.includes('P2') || prio.includes('02') || prio.includes('MEDIA');
                                        const esBajaPrio = prio.includes('P3') || prio.includes('03') || prio.includes('BAJA');

                                        const franjaClase = esDone
                                          ? 'bg-emerald-400'
                                          : esAltaPrio || esBloqOVenc
                                            ? 'bg-rose-500'
                                            : esMediaPrio
                                              ? 'bg-amber-500'
                                              : esBajaPrio || esProg
                                                ? 'bg-sky-500'
                                                : 'bg-slate-500';

                                        // Pasos/Subtareas vinculadas
                                        const pasosTarea =
                                          subtareasPorTareaMap.get(String(tareaIdKey).toUpperCase()) ||
                                          subtareasPorTareaMap.get(String(t.id).toUpperCase()) ||
                                          (Array.isArray((t as unknown as Record<string, unknown>).pasos)
                                            ? ((t as unknown as Record<string, unknown>).pasos as SubtareaPaso[])
                                            : Array.isArray((t as unknown as Record<string, unknown>).subtareas)
                                              ? ((t as unknown as Record<string, unknown>).subtareas as SubtareaPaso[])
                                              : []);
                                        const totalPasos = pasosTarea.length;
                                        const pasosHechos = pasosTarea.filter((p: SubtareaPaso) => p.completado).length;
                                        const pctPasos = totalPasos > 0 ? Math.round((pasosHechos / totalPasos) * 100) : 0;
                                        const pasosAbiertos = Boolean(pasosExpandidosMap[t.id]);

                                        // Gastos vinculados directamente a la tarea
                                        const gastosDeEstaTarea =
                                          gastosPorTareaMap.get(String(tareaIdKey).toUpperCase()) ||
                                          gastosPorTareaMap.get(String(t.id).toUpperCase()) ||
                                          [];
                                        const totalGastosTarea = gastosDeEstaTarea.reduce((acc: number, g: GastoRecord) => {
                                          return (
                                            acc +
                                            (Number(g.monto_pen ?? g.Monto_PEN ?? g.Monto_Moneda_Base ?? g.monto ?? 0) || 0)
                                          );
                                        }, 0);

                                        const fechaTareaProg = t.fecha_programada || t.Fecha_Programada || '';

                                        return (
                                          <div
                                            key={t.id}
                                            id={`wbs-tarea-${tareaIdKey}`}
                                            className={`group relative rounded-xl border border-slate-800/80 bg-[#040711]/55 p-3 pl-4 transition-colors hover:border-sky-500/40 hover:bg-[#0D1526]/90 ${esTareaResaltada
                                                ? 'ring-2 ring-sky-400 shadow-[0_0_25px_rgba(56,189,248,0.5)] transition-[box-shadow,border-color] duration-300'
                                                : ''
                                              }`}
                                          >
                                            {/* Barra Lateral Absoluta de Prioridad (w-1 ADN TarjetaProyecto) */}
                                            <div
                                              className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${franjaClase} pointer-events-none`}
                                            />

                                            {/* Cuerpo Principal de la Tarea */}
                                            <div className="flex items-start justify-between gap-2.5">
                                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                                {/* Checkbox táctil con área expandida móvil (40x40px) y check visual nítido 16px */}
                                                <button
                                                  type="button"
                                                  onClick={async (e) => {
                                                    e.stopPropagation();
                                                    await handleToggleTareaWbs(t, esDone);
                                                  }}
                                                  className="min-h-[40px] min-w-[40px] md:min-h-[24px] md:min-w-[24px] -ml-2 -my-2 md:-ml-1 md:-my-0.5 flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition"
                                                  title={
                                                    esDone ? 'Marcar como pendiente' : 'Marcar como completada'
                                                  }
                                                  aria-label={
                                                    esDone ? 'Marcar tarea como pendiente' : 'Marcar tarea como completada'
                                                  }
                                                >
                                                  <span
                                                    className={`w-4 h-4 rounded border flex items-center justify-center transition ${esDone
                                                        ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                                                        : 'border-slate-700 hover:border-slate-500 bg-slate-900'
                                                      }`}
                                                  >
                                                    {esDone && <Check className="w-3 h-3" strokeWidth={2.5} />}
                                                  </span>
                                                </button>

                                                <div className="min-w-0 flex-1 space-y-1.5">
                                                  {/* Cabecera de Tarea: Código violeta + Estado + Prioridad */}
                                                  <div className="flex items-center gap-1.5 flex-wrap leading-none">
                                                    <span className="font-mono tabular-nums text-[10px] font-bold bg-violet-500/15 text-violet-300 px-1.5 py-0.5 rounded border border-violet-500/30">
                                                      {tareaIdKey}
                                                    </span>

                                                    <span
                                                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${esDone
                                                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                                          : esProg
                                                            ? 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                                                            : esBloqOVenc
                                                              ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                                              : 'bg-slate-900/60 text-slate-300 border-slate-800/60'
                                                        }`}
                                                    >
                                                      {estadoChipLabel}
                                                    </span>

                                                    {/* Badge de Prioridad */}
                                                    {esAltaPrio ? (
                                                      <span className="flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30">
                                                        <Flame className="w-2.5 h-2.5 text-rose-400" strokeWidth={1.75} />
                                                        <span>Alta</span>
                                                      </span>
                                                    ) : (
                                                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-900/60 text-slate-400 border border-slate-800/60">
                                                        {esBajaPrio ? 'Baja' : 'Media'}
                                                      </span>
                                                    )}
                                                  </div>

                                                  {/* Título de la Tarea */}
                                                  <h4
                                                    onClick={() => onEditarTarea(t.id)}
                                                    className={`text-xs font-bold leading-snug cursor-pointer transition-colors group-hover:text-sky-300 break-words whitespace-normal ${esDone ? 'line-through text-slate-500' : 'text-slate-100'
                                                      }`}
                                                    title={t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad}
                                                  >
                                                    {t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad}
                                                  </h4>

                                                  {/* Chips Oscuros Definidos: Fecha, Horas, Desfase y Costo S/ */}
                                                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                                                    {fechaTareaProg && (
                                                      <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-300 tabular-nums bg-slate-900/60 px-2 py-0.5 rounded-md border border-slate-800/60">
                                                        <Calendar className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
                                                        <span>{String(fechaTareaProg).split('T')[0]}</span>
                                                      </span>
                                                    )}

                                                    {/* Horas estimadas */}
                                                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-300 tabular-nums bg-slate-900/60 px-2 py-0.5 rounded-md border border-slate-800/60">
                                                      <Clock className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                                                      <span>{t.horas_estimadas || t.Horas_Estimadas || 1}h</span>
                                                    </span>

                                                    {!esDone && onIniciarPomodoro && (() => {
                                                      const esActivaPomo = pomodoroTareaActivaId === t.id && Boolean(pomodoroEnEjecucion);
                                                      return (
                                                        <button
                                                          type="button"
                                                          onClick={(e) => {
                                                            e.stopPropagation();
                                                            onIniciarPomodoro(t);
                                                          }}
                                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold transition-colors cursor-pointer ${
                                                            esActivaPomo
                                                              ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                                                              : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/30'
                                                          }`}
                                                          title={esActivaPomo ? 'En foco Pomodoro' : 'Iniciar Pomodoro en esta tarea'}
                                                        >
                                                          {esActivaPomo ? (
                                                            <Timer className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                                          ) : (
                                                            <Play className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                                          )}
                                                          <span>{esActivaPomo ? 'En foco' : 'Play'}</span>
                                                        </button>
                                                      );
                                                    })()}

                                                    {/* Micro-badge Desfase Temporal en Tarea Completada */}
                                                    {(() => {
                                                      const fProg = t.fecha_programada || t.Fecha_Programada;
                                                      const fComp = t.fecha_completado || t.Fecha_Completado;
                                                      if (!esDone || !fProg || !fComp) return null;
                                                      const dias = calcularDesfaseDias(fProg, fComp);
                                                      const clasif = clasificarDesfase(dias);
                                                      if (clasif.tipo === 'SIN_DATO') return null;

                                                      let badgeClass = 'bg-sky-500/10 text-sky-300 border-sky-500/30';
                                                      if (clasif.tipo === 'MORA') {
                                                        badgeClass = 'bg-rose-500/10 text-rose-300 border-rose-500/30';
                                                      } else if (clasif.tipo === 'ADELANTO') {
                                                        badgeClass = 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
                                                      }

                                                      return (
                                                        <span
                                                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono tabular-nums font-bold border ${badgeClass}`}
                                                          title={`Programado: ${fProg} | Completado: ${fComp}`}
                                                        >
                                                          <Clock className="w-3 h-3" strokeWidth={1.75} />
                                                          <span>{clasif.etiqueta}</span>
                                                        </span>
                                                      );
                                                    })()}

                                                    {/* Badge y Mini-cápsula de Gastos Asociados (activable por clic/tap) */}
                                                    {totalGastosTarea > 0 && (
                                                      <div className="relative inline-block">
                                                        <button
                                                          type="button"
                                                          onClick={(e) => {
                                                            e.stopPropagation();
                                                            setGastosPopoverTareaId((prev) =>
                                                              prev === t.id ? null : t.id
                                                            );
                                                          }}
                                                          aria-expanded={gastosPopoverTareaId === t.id}
                                                          className="inline-flex items-center gap-1 px-2 py-0.5 min-h-[28px] rounded-md bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10.5px] font-mono tabular-nums font-semibold cursor-pointer active:scale-95 transition"
                                                          title="Toca para ver el desglose de gastos"
                                                        >
                                                          <DollarSign className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                                                          <span>{simboloMoneda} {totalGastosTarea.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                                        </button>

                                                        {/* Popover desplegable por clic/tap con conceptos y montos */}
                                                        {gastosPopoverTareaId === t.id && (
                                                          <div
                                                            onClick={(e) => e.stopPropagation()}
                                                            className="motion-ios-popover absolute left-0 bottom-full mb-1.5 z-40 w-56 max-w-[calc(100vw-48px)] p-2.5 rounded-xl bg-[#0D1526] border border-slate-700/80 shadow-cobalt-3 space-y-1 text-left"
                                                          >
                                                            <div className="text-[9.5px] font-bold text-slate-400 uppercase tracking-wider pb-1 border-b border-slate-800 flex items-center justify-between">
                                                              <span>Gastos ({gastosDeEstaTarea.length})</span>
                                                              <span className="font-mono text-emerald-400">
                                                                {simboloMoneda} {totalGastosTarea.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                              </span>
                                                            </div>
                                                            <div className="max-h-28 overflow-y-auto space-y-1 text-[10px]">
                                                              {gastosDeEstaTarea.map((gt: GastoRecord) => (
                                                                <div
                                                                  key={gt.id}
                                                                  className="flex items-center justify-between gap-1 text-slate-300"
                                                                >
                                                                  <span className="truncate flex-1">
                                                                    {gt.Descripcion_Gasto ||
                                                                      gt.descripcion_gasto ||
                                                                      gt.concepto ||
                                                                      'Gasto'}
                                                                  </span>
                                                                  <span className="font-mono tabular-nums font-bold text-emerald-400 shrink-0">
                                                                    {simboloMoneda}{' '}
                                                                    {(
                                                                      Number(gt.monto_pen ?? gt.Monto_PEN ?? gt.monto ?? 0) || 0
                                                                    ).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                                  </span>
                                                                </div>
                                                              ))}
                                                            </div>
                                                          </div>
                                                        )}
                                                      </div>
                                                    )}
                                                  </div>
                                                </div>
                                              </div>
                                            </div>

                                            {/* Micro-Checklist de Pasos/Subtareas */}
                                            {totalPasos > 0 && (
                                              <div className="mt-2.5 pt-2 border-t border-slate-800/80">
                                                <div className="flex items-center justify-between gap-2">
                                                  <button
                                                    type="button"
                                                    onClick={() => togglePasosTarea(t.id)}
                                                    className="flex items-center gap-1.5 text-[10.5px] font-medium text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                                                  >
                                                    <ChevronRight
                                                      className={`w-3.5 h-3.5 transition-transform duration-200 ${pasosAbiertos ? 'rotate-90 text-sky-400' : 'text-slate-500'
                                                        }`}
                                                      strokeWidth={1.75}
                                                    />
                                                    <span>
                                                      {pasosHechos}/{totalPasos} pasos
                                                    </span>
                                                    <span className="font-mono tabular-nums text-slate-500 text-[9.5px]">
                                                      ({pctPasos}%)
                                                    </span>
                                                  </button>

                                                  {/* Micro barra segmentada de progreso */}
                                                  <div className="w-16 bg-slate-800 h-1.5 rounded-full overflow-hidden shrink-0">
                                                    <div
                                                      className={`h-full transition-[width] duration-300 ease-out ${pctPasos === 100 ? 'bg-emerald-400' : 'bg-sky-400'
                                                        }`}
                                                      style={{ width: `${pctPasos}%` }}
                                                    />
                                                  </div>
                                                </div>

                                                {/* Lista de pasos con checkboxes interactivos */}
                                                <CollapsibleMotion isOpen={pasosAbiertos} id={`wbs-pasos-${tareaIdKey}`}>
                                                  <div className="mt-2 space-y-1 pl-3.5 border-l border-slate-800/80">
                                                    {pasosTarea.map((paso: SubtareaPaso) => (
                                                      <div
                                                        key={paso.id}
                                                        className="text-[11px] text-slate-300 py-0.5 flex items-center justify-between gap-2 hover:bg-slate-800/30 rounded px-1.5 transition-colors"
                                                      >
                                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                                          <button
                                                            type="button"
                                                            onClick={async (e) => {
                                                              e.stopPropagation();
                                                              await db.subtareas_pasos.update(paso.id, {
                                                                completado: !paso.completado,
                                                                version: (paso.version || 1) + 1,
                                                                updated_at: new Date().toISOString(),
                                                                sync_status: 'pending'
                                                              });
                                                              syncManager.syncPendingRecords().catch(() => {});
                                                            }}
                                                            aria-label={paso.completado ? 'Marcar paso como pendiente' : 'Marcar paso como completado'}
                                                            className="min-h-[40px] min-w-[40px] md:min-h-[24px] md:min-w-[24px] -ml-2 -my-1.5 md:-ml-1 md:-my-0.5 flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition"
                                                          >
                                                            <span
                                                              className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition ${paso.completado
                                                                  ? 'bg-emerald-600 border-emerald-500 text-white'
                                                                  : 'border-slate-700 hover:border-slate-500 bg-slate-800'
                                                                }`}
                                                            >
                                                              {paso.completado && (
                                                                <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                                                              )}
                                                            </span>
                                                          </button>
                                                          <span
                                                            className={`truncate ${paso.completado
                                                                ? 'line-through text-slate-500'
                                                                : 'text-slate-300'
                                                              }`}
                                                          >
                                                            {paso.descripcion_paso ||
                                                              paso.nombre_paso ||
                                                              'Paso'}
                                                          </span>
                                                        </div>
                                                      </div>
                                                    ))}
                                                  </div>
                                                </CollapsibleMotion>
                                              </div>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>

                                {/* COLUMNA DERECHA: GASTOS (42%) */}
                                <div className="lg:col-span-5 space-y-3 border-t lg:border-t-0 lg:border-l lg:pl-5 border-slate-800/80">
                                  <div className="flex justify-between items-center px-1 pb-1.5 border-b border-slate-800/80">
                                    <span className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                                      <Receipt className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                                      <span>Gastos Imputados ({gastosHito.length})</span>
                                    </span>
                                    <span className="text-xs font-mono tabular-nums font-bold text-emerald-400">
                                      {simboloMoneda} {totalGastoHito.toLocaleString('es-PE')}
                                    </span>
                                  </div>

                                  {gastosHito.length === 0 ? (
                                    <p className="text-xs text-slate-500 italic py-3 text-center bg-[#040711]/50 rounded-xl border border-dashed border-slate-800/80">
                                      Sin gastos imputados a este paquete.
                                    </p>
                                  ) : (
                                    <div className="space-y-2">
                                      {gastosHito.map((g) => {
                                        const mGasto =
                                          Number(g.monto_pen ?? g.Monto_PEN ?? g.Monto_Moneda_Base ?? g.monto ?? 0) || 0;
                                        const estPago = String(g.Estado_Pago || g.estado_pago || g.Estado || '').trim().toLowerCase();
                                        const esDesvio = Boolean(g.desvio || g.es_sobrecosto || estPago.includes('desv') || estPago.includes('sobrecosto'));
                                        const esPagado = estPago === 'pagado' || estPago === 'ejecutado';
                                        const categoria = g.Categoria_Gasto || g.categoria || g.tipo || '';
                                        const vinculo = g.tarea_nombre || g.tarea_id || g.Tarea_Asociada || null;

                                        let franjaGastoClass = 'bg-amber-500';
                                        if (esDesvio) {
                                          franjaGastoClass = 'bg-rose-500';
                                        } else if (esPagado) {
                                          franjaGastoClass = 'bg-emerald-400';
                                        }

                                        return (
                                          <div
                                            key={g.id}
                                            onClick={() => onEditarGasto?.(g)}
                                            role={onEditarGasto ? 'button' : undefined}
                                            tabIndex={onEditarGasto ? 0 : undefined}
                                            onKeyDown={(e) => {
                                              if (onEditarGasto && (e.key === 'Enter' || e.key === ' ')) {
                                                e.preventDefault();
                                                onEditarGasto(g);
                                              }
                                            }}
                                            title={onEditarGasto ? 'Clic para editar gasto' : undefined}
                                            className={`group relative overflow-hidden rounded-xl border border-slate-800/80 bg-[#040711]/55 p-2.5 pl-4 transition-colors hover:border-sky-500/30 hover:bg-[#0D1526]/90 ${onEditarGasto ? 'cursor-pointer' : ''}`}
                                          >
                                            {/* Franja Lateral Semántica */}
                                            <div className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${franjaGastoClass} pointer-events-none`} />

                                            <div className="flex items-center justify-between gap-3">
                                              {/* Concepto, Categoría, Vínculo y Fecha */}
                                              <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                  <span className="text-xs font-semibold text-slate-200 break-words group-hover:text-sky-300 transition-colors">
                                                    {g.Descripcion_Gasto || g.concepto || g.descripcion || 'Gasto'}
                                                  </span>
                                                  {categoria && (
                                                    <span className="inline-flex items-center gap-0.5 text-[9.5px] font-medium px-1.5 py-0.5 text-sky-300 bg-sky-500/10 border border-sky-500/30 rounded">
                                                      <Tag className="w-2.5 h-2.5" strokeWidth={1.75} />
                                                      <span>{categoria}</span>
                                                    </span>
                                                  )}
                                                </div>

                                                <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                  <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-slate-400 tabular-nums">
                                                    <Calendar className="w-2.5 h-2.5 text-slate-500" strokeWidth={1.75} />
                                                    <span>{g.Fecha_Gasto || g.fecha || '-'}</span>
                                                  </span>
                                                  {vinculo && (
                                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900/60 text-slate-300 border border-slate-800/60 truncate max-w-[130px]">
                                                      {vinculo}
                                                    </span>
                                                  )}
                                                </div>
                                              </div>

                                              {/* Monto y Estado */}
                                              <div className="text-right shrink-0">
                                                <div className="font-mono tabular-nums text-xs md:text-sm font-bold text-slate-100">
                                                  {simboloMoneda} {mGasto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </div>
                                                <span
                                                  className={`inline-block text-[9px] px-1.5 py-0.5 rounded font-mono font-bold uppercase tracking-wider ${esDesvio
                                                      ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                                      : esPagado
                                                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                                    }`}
                                                >
                                                  {esDesvio ? 'Desvío' : esPagado ? 'Pagado' : 'Pendiente'}
                                                </span>
                                              </div>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {gastosHito.length > 0 && (
                                    <div className="pt-2 px-1 flex justify-between items-center text-xs font-mono tabular-nums font-bold text-slate-400 border-t border-slate-800/80">
                                      <span>Total Paquete:</span>
                                      <span className="text-emerald-400">
                                        {simboloMoneda} {totalGastoHito.toLocaleString('es-PE')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </CollapsibleMotion>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 2. Checkpoints de Control Transversales (Hitos Marcadores) */}
                  {fase.marcadores.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-dashed border-slate-800/80">
                      <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 px-1">
                        <Gem className="w-3.5 h-3.5 text-violet-400" strokeWidth={1.75} />
                        <span>Checkpoints de Control Transversales ({fase.marcadores.length})</span>
                      </div>

                      <div className="space-y-2">
                        {fase.marcadores.map((h: HitoWbsRecord) => {
                          const esComp =
                            h.estado === '03_Completado' || getPropStr(h, 'Estado') === '03_Completado';
                          const marcadorIdKey = h.codigo_legado || h.id;
                          const esMarcadorResaltado =
                            elementoResaltadoId === marcadorIdKey ||
                            elementoResaltadoId === h.id ||
                            elementoResaltadoId === h.codigo_legado;
                          return (
                            <div
                              key={h.id}
                              id={`wbs-nodo-${marcadorIdKey}`}
                              className={`portal-surface bg-[#0D1526]/90 p-3.5 rounded-xl border border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs transition-colors ${esMarcadorResaltado
                                  ? 'ring-2 ring-sky-400 shadow-[0_0_25px_rgba(56,189,248,0.5)] transition-[box-shadow,border-color] duration-300'
                                  : ''
                                }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${esComp
                                      ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
                                      : 'bg-violet-500/15 border-violet-500/35 text-violet-300'
                                    }`}
                                >
                                  <Gem className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2 flex-wrap mb-0.5">
                                    <span className="font-mono tabular-nums text-[10px] font-bold bg-violet-500/15 text-violet-300 px-1.5 py-0.5 rounded border border-violet-500/30">
                                      {h.codigo_legado}
                                    </span>
                                    <h4
                                      className={`font-bold break-words ${esComp ? 'line-through text-slate-500' : 'text-slate-100'
                                        }`}
                                    >
                                      {h.nombre_elemento || h.Nombre_Elemento || h.nombre_hito || h.Nombre_Hito || h.nombre || h.codigo_legado}
                                    </h4>
                                    {(() => {
                                      const presupuestoMarcador =
                                        Number(h.presupuesto_asignado || h.Presupuesto_Asignado || 0) || 0;
                                      if (presupuestoMarcador <= 0) return null;
                                      return (
                                        <span className="text-[10px] font-mono tabular-nums text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                                          {simboloMoneda} {presupuestoMarcador.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                        </span>
                                      );
                                    })()}
                                    {h.codigo_legado && (
                                      <span onClick={(e) => e.stopPropagation()}>
                                        <BadgeNotasVinculadas
                                          codigo={h.codigo_legado}
                                          tipo="HITO"
                                          tituloEntidad={
                                            h.nombre_elemento ||
                                            h.Nombre_Elemento ||
                                            h.nombre_hito ||
                                            h.Nombre_Hito ||
                                            h.nombre ||
                                            h.codigo_legado
                                          }
                                        />
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-400 break-words leading-relaxed">
                                    DoD: {h.criterio_dod || h.criterio_aceptacion_dod || h.Criterio_Aceptacion_DoD || 'Criterio de aceptación estándar'}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                                {(h.agendado_calendar === 'Si' || h.agendado_calendar === 'Sí' || Boolean(h.id_evento_calendar)) && (
                                  <span
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/30 text-[10px] font-bold text-sky-300"
                                    title="Sincronizado con Google Calendar"
                                  >
                                    <CalendarCheck className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                                    <span>GCal</span>
                                  </span>
                                )}
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900/60 border border-slate-800/60 text-[10.5px] font-mono tabular-nums text-slate-300">
                                  <Calendar className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
                                  <span>{h.fecha_limite || h.Fecha_Limite_Plan || h.fecha_limite_plan || '-'}</span>
                                </span>
                                {onEditarHito && (
                                  <button
                                    type="button"
                                    onClick={() => onEditarHito(h)}
                                    className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 border border-slate-800/80 transition cursor-pointer"
                                    title="Editar hito marcador"
                                    aria-label="Editar hito marcador"
                                  >
                                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => toggleCompletarMarcador(h)}
                                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition cursor-pointer active:scale-95 flex items-center gap-1.5 ${esComp
                                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                      : 'bg-[#040711]/60 text-slate-300 border-slate-800/80 hover:border-sky-500/40 hover:text-white'
                                    }`}
                                >
                                  {esComp ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" strokeWidth={2} />
                                      <span>Verificado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Circle className="w-3.5 h-3.5" strokeWidth={1.75} />
                                      <span>Validar Cierre DoD</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Bloque General de Tareas y Gastos del Proyecto (Sin hito específico) */}
        {(tareasGenerales.length > 0 || gastosGenerales.length > 0) && (
          <div className="portal-surface bg-[#0D1526] p-4 md:p-5 rounded-2xl border border-slate-800 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <h3 className="font-bold text-slate-200 text-sm flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-amber-400" />
                <span>Entregables & Gastos Generales del Proyecto</span>
              </h3>
              <span className="text-xs text-slate-400 font-mono">
                {tareasGenerales.length} tareas • {gastosGenerales.length} gastos
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 space-y-2">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                  Tareas Generales
                </span>
                {tareasGenerales.map((t) => {
                  const est = String(t.estado_tarea || t.Estado_Tarea || t.estado || t.Estado || '02_Por_Hacer').toUpperCase();
                  const esComp = est.includes('04_') || est.includes('COMPLETAD') || est === 'HECHO' || est === 'DONE';
                  const esProc = est.includes('03_') || est.includes('PROCESO') || est.includes('PROGRESO');
                  const esBloq = est.includes('BLOQUEAD') || est.includes('IMPED') || est.includes('CANCEL');
                  let franjaTarea = 'bg-slate-600';
                  if (esComp) franjaTarea = 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]';
                  else if (esProc) franjaTarea = 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.4)]';
                  else if (esBloq) franjaTarea = 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.4)]';

                  return (
                    <div
                      key={t.id}
                      onClick={() => onEditarTarea(t.id)}
                      className="group relative overflow-hidden rounded-xl border border-slate-800/80 bg-[#0B1120]/90 p-2.5 transition-colors hover:border-sky-500/30 hover:bg-[#0D1526] flex items-center justify-between gap-2 text-xs cursor-pointer"
                    >
                      <div className={`absolute left-0 top-0 bottom-0 w-[3.5px] rounded-l-xl ${franjaTarea}`} />
                      <div className="pl-2 flex items-center gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await handleToggleTareaWbs(t, esComp);
                          }}
                          className="min-h-[40px] min-w-[40px] md:min-h-[24px] md:min-w-[24px] -ml-2 -my-1.5 md:-ml-1 md:-my-0.5 flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition"
                          title={esComp ? 'Marcar como pendiente' : 'Marcar como completada'}
                          aria-label={esComp ? 'Marcar tarea general como pendiente' : 'Marcar tarea general como completada'}
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center transition ${
                              esComp
                                ? 'bg-emerald-600 border-emerald-500 text-white shadow-xs'
                                : 'border-slate-700 hover:border-slate-500 bg-slate-900'
                            }`}
                          >
                            {esComp && <Check className="w-3 h-3" strokeWidth={2.5} />}
                          </span>
                        </button>
                        <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`font-medium group-hover:text-sky-300 transition-colors break-words ${
                              esComp ? 'line-through text-slate-500' : 'text-slate-200'
                            }`}
                          >
                            {t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad}
                          </span>
                          {tareasCompartidasMap?.has(t.id) && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/40 text-sky-300 text-[10px] font-mono tabular-nums font-bold shrink-0"
                              title={`Tarea compartida desde ${tareasCompartidasMap.get(t.id)}`}
                            >
                              <Link2 className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                              <span>Compartida · {tareasCompartidasMap.get(t.id)}</span>
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-slate-400 text-[11px] shrink-0 flex items-center gap-1.5">
                        {(() => {
                          const fProg = t.fecha_programada || t.Fecha_Programada;
                          const fComp = t.fecha_completado || t.Fecha_Completado;
                          if (esComp && fProg && fComp) {
                            const dias = calcularDesfaseDias(fProg, fComp);
                            const clasif = clasificarDesfase(dias);
                            if (clasif.tipo !== 'SIN_DATO') {
                              let bClass = 'text-sky-400 bg-sky-950/40 border-sky-800/40';
                              if (clasif.tipo === 'MORA') bClass = 'text-rose-400 bg-rose-950/40 border-rose-800/40';
                              else if (clasif.tipo === 'ADELANTO') bClass = 'text-emerald-400 bg-emerald-950/40 border-emerald-800/40';
                              return (
                                <span className={`text-[9.5px] px-1 py-0.5 rounded border ${bClass}`} title={`Programado: ${fProg} | Completado: ${fComp}`}>
                                  {clasif.etiqueta}
                                </span>
                              );
                            }
                          }
                          return null;
                        })()}
                        {!esComp && onIniciarPomodoro && (() => {
                          const esActivaPomo = pomodoroTareaActivaId === t.id && Boolean(pomodoroEnEjecucion);
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onIniciarPomodoro(t);
                              }}
                              className={`min-h-[28px] px-2 rounded-md border text-[10px] font-sans font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                                esActivaPomo
                                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                                  : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/30'
                              }`}
                              title={esActivaPomo ? 'En foco Pomodoro' : 'Iniciar Pomodoro en esta tarea'}
                            >
                              {esActivaPomo ? (
                                <Timer className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              ) : (
                                <Play className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              )}
                              <span>{esActivaPomo ? 'En foco' : 'Play'}</span>
                            </button>
                          );
                        })()}
                        <span>{t.horas_estimadas || 1}h</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-5 space-y-2 border-t lg:border-t-0 lg:border-l lg:pl-5 border-slate-800">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">
                  Gastos Generales
                </span>
                {gastosGenerales.map((g) => {
                  const mGasto = Number(g.monto_pen ?? g.Monto_PEN ?? g.Monto_Moneda_Base ?? g.monto ?? 0) || 0;
                  const estPago = String(g.Estado_Pago || g.estado_pago || g.Estado || '').trim().toLowerCase();
                  const esDesvio = Boolean(g.desvio || g.es_sobrecosto || estPago.includes('desv') || estPago.includes('sobrecosto'));
                  const esPagado = estPago === 'pagado' || estPago === 'ejecutado';
                  let franjaGastoClass = 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.4)]';
                  if (esDesvio) franjaGastoClass = 'bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.4)]';
                  else if (esPagado) franjaGastoClass = 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.4)]';

                  return (
                    <div
                      key={g.id}
                      onClick={() => onEditarGasto?.(g)}
                      role={onEditarGasto ? 'button' : undefined}
                      tabIndex={onEditarGasto ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (onEditarGasto && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          onEditarGasto(g);
                        }
                      }}
                      title={onEditarGasto ? 'Clic para editar gasto' : undefined}
                      className={`group relative overflow-hidden rounded-xl border border-slate-800/80 bg-[#0B1120]/90 p-2.5 transition-colors hover:border-sky-500/30 hover:bg-[#0D1526] flex items-center justify-between gap-2 text-xs ${onEditarGasto ? 'cursor-pointer' : ''}`}
                    >
                      <div className={`absolute left-0 top-0 bottom-0 w-[3.5px] rounded-l-xl ${franjaGastoClass}`} />
                      <div className="pl-2 min-w-0 flex-1">
                        <span className="font-semibold text-slate-200 group-hover:text-sky-300 transition-colors break-words block">
                          {g.Descripcion_Gasto || g.concepto || 'Gasto'}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {g.Fecha_Gasto || g.fecha || '-'}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-slate-100 font-bold shrink-0 text-xs md:text-sm">
                        {simboloMoneda} {mGasto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal Advertencia Definition of Done (DoD) al completar tareas desde WBS (REQ-PORTAFOLIO-02) */}
      <ModalDoDAdvertencia
        isOpen={dodPendienteWbs !== null}
        onClose={() => setDodPendienteWbs(null)}
        onConfirmar={() => {
          const pendiente = dodPendienteWbs;
          setDodPendienteWbs(null);
          if (pendiente) {
            void ejecutarToggleTareaWbs(pendiente.tarea, '04_Completado');
          }
        }}
        tareaCodigo={dodPendienteWbs?.tarea.codigo_legado || 'TAREA'}
        tareaNombre={dodPendienteWbs?.tarea.nombre_tarea_actividad || 'Tarea'}
        pendientes={dodPendienteWbs?.pendientes || 0}
        total={dodPendienteWbs?.total || 0}
      />
    </div>
  );
};

export default PanelWBSProyecto;
