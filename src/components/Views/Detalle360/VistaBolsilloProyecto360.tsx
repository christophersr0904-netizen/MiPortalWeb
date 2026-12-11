/**
 * ============================================================================
 * ARCHIVO: src/components/Views/Detalle360/VistaBolsilloProyecto360.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-PORTAFOLIO-03 (Fase 2 — Modo "Bolsillo" Móvil <768px en 360°)
 * DESCRIPCIÓN: Vista móvil compacta y accionable para seguimiento táctico del
 *              proyecto en celular: Micro-Hero de salud/avance/finanzas, Top 3
 *              hitos críticos, Top 5 tareas activas con check-in DoD y accesos
 *              rápidos 44px. Cero consultas extra a Dexie.
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  DollarSign,
  Flag,
  LayoutDashboard,
  Plus,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Link2,
  Columns3,
  FileText,
  Play,
  Timer
} from 'lucide-react';
import { db } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { validarDoDSubtareas } from '../../../utils/entityNormalizer';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import { triggerHaptic } from '../../../utils/haptics';
import type { RentabilidadProyecto } from '../../../utils/finanzasProyectoHelpers';
import { ModalDoDAdvertencia } from '../../Modals/ModalDoDAdvertencia';
import type {
  HitoWbsRecord,
  ProyectoRecord,
  SubtareaPaso,
  TareaRecord
} from '../../../types';

export interface EstadoSaludBolsillo {
  etiqueta: string;
  dotSolidClass: string;
  badgeClass: string;
}

export interface VistaBolsilloProyecto360Props {
  proyectoActivo: ProyectoRecord;
  estadoSalud: EstadoSaludBolsillo;
  pctAvance: number;
  pctTiempo: number;
  burnPct: number;
  saldoRestante: number;
  simboloMoneda: string;
  hitosProyecto: HitoWbsRecord[];
  tareasProyecto: TareaRecord[];
  tareasCompartidasMap?: Map<string, string>;
  subtareasPorTareaMap: Map<string, SubtareaPaso[]>;
  onAbrirTarea: (tareaId: string) => void;
  onCrearTarea: () => void;
  onRegistrarGasto: () => void;
  rentabilidad?: RentabilidadProyecto;
  onRegistrarIngreso?: () => void;
  onRegistrarCheckinHoy: () => void;
  onAbrirEnKanban?: (proyectoCodigo: string) => void;
  onVerNotas?: () => void;
  onIniciarPomodoro?: (tarea: TareaRecord) => void;
  pomodoroTareaActivaId?: string | null;
  pomodoroEnEjecucion?: boolean;
  onVer360Completo: (hitoCodigo?: string) => void;
}

function obtenerRangoPrioridadTarea(raw?: string): number {
  const p = String(raw || '').toLowerCase();
  if (p.includes('01') || p.includes('p1') || p.includes('alta') || p.includes('urgente')) return 1;
  if (p.includes('02') || p.includes('p2') || p.includes('media')) return 2;
  if (p.includes('03') || p.includes('p3') || p.includes('baja')) return 3;
  return 4;
}

function calcularDiasHastaFecha(fechaIso: string, hoyIso: string): number | null {
  if (!fechaIso) return null;
  const f1 = new Date(`${hoyIso}T00:00:00`).getTime();
  const f2 = new Date(`${fechaIso}T00:00:00`).getTime();
  if (Number.isNaN(f1) || Number.isNaN(f2)) return null;
  return Math.round((f2 - f1) / (1000 * 60 * 60 * 24));
}

export const VistaBolsilloProyecto360: React.FC<VistaBolsilloProyecto360Props> = ({
  proyectoActivo,
  estadoSalud,
  pctAvance,
  pctTiempo,
  burnPct,
  saldoRestante,
  simboloMoneda,
  hitosProyecto,
  tareasProyecto,
  tareasCompartidasMap,
  subtareasPorTareaMap,
  onAbrirTarea,
  onCrearTarea,
  onRegistrarGasto,
  rentabilidad,
  onRegistrarIngreso,
  onRegistrarCheckinHoy,
  onAbrirEnKanban,
  onVerNotas,
  onIniciarPomodoro,
  pomodoroTareaActivaId,
  pomodoroEnEjecucion,
  onVer360Completo
}) => {
  const [dodPendiente, setDodPendiente] = useState<{
    tarea: TareaRecord;
    pendientes: number;
    total: number;
  } | null>(null);

  const hoyIso = formatFechaIsoLocal(new Date());

  // Top 3 hitos no completados ordenados por fecha_limite ascendente
  const proximosHitos = useMemo(() => {
    const pendientes = hitosProyecto.filter((h) => {
      const est = String(h.estado || h.Estado || '').toUpperCase();
      return !est.includes('03_') && !est.includes('COMPLETAD');
    });

    pendientes.sort((a, b) => {
      const fA = String(a.fecha_limite || a.fecha_limite_plan || '9999-12-31').split('T')[0];
      const fB = String(b.fecha_limite || b.fecha_limite_plan || '9999-12-31').split('T')[0];
      return fA.localeCompare(fB);
    });

    return pendientes.slice(0, 3);
  }, [hitosProyecto]);

  // Top 5 tareas activas priorizando vencidas y P1/P2
  const tareasCriticas = useMemo(() => {
    const activas = tareasProyecto.filter((t) => {
      const est = String(t.estado_tarea || t.Estado_Tarea || '').toUpperCase();
      return !est.includes('04_') && !est.includes('COMPLETAD') && !est.includes('05_') && !t.archivado;
    });

    activas.sort((a, b) => {
      const fA = String(a.fecha_programada || a.Fecha_Programada || '').split('T')[0];
      const fB = String(b.fecha_programada || b.Fecha_Programada || '').split('T')[0];
      const vencA = Boolean(fA && fA < hoyIso);
      const vencB = Boolean(fB && fB < hoyIso);
      if (vencA !== vencB) return vencA ? -1 : 1;

      const prioDiff =
        obtenerRangoPrioridadTarea(a.prioridad_eisenhower) -
        obtenerRangoPrioridadTarea(b.prioridad_eisenhower);
      if (prioDiff !== 0) return prioDiff;

      return (fA || '9999-12-31').localeCompare(fB || '9999-12-31');
    });

    return activas.slice(0, 5);
  }, [tareasProyecto, hoyIso]);

  const ejecutarToggleTarea = async (t: TareaRecord) => {
    const nowIso = new Date().toISOString();
    await db.tareas.update(t.id, {
      estado_tarea: '04_Completado',
      fecha_completado: hoyIso,
      updated_at: nowIso,
      sync_status: 'pending'
    });
    triggerHaptic('success');
    syncManager.syncPendingRecords().catch(() => {});
  };

  const handleCheckTarea = async (t: TareaRecord) => {
    const codUpper = String(t.codigo_legado || '').trim().toUpperCase();
    const idUpper = String(t.id || '').trim().toUpperCase();
    const pasosPorCod = codUpper ? subtareasPorTareaMap.get(codUpper) || [] : [];
    const pasosPorId = idUpper && idUpper !== codUpper ? subtareasPorTareaMap.get(idUpper) || [] : [];
    const pasos = pasosPorCod.length > 0 ? pasosPorCod : pasosPorId;
    const idPadreRef = pasosPorCod.length > 0 ? codUpper : idUpper;
    const dod = validarDoDSubtareas(idPadreRef, pasos);

    if (!dod.valido) {
      triggerHaptic('warning');
      setDodPendiente({ tarea: t, pendientes: dod.pendientes, total: dod.total });
      return;
    }

    await ejecutarToggleTarea(t);
  };

  return (
    <div className="space-y-4">
      {/* 1. Micro-Hero Compacto */}
      <section className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 border border-violet-500/30">
                {proyectoActivo.codigo_legado || proyectoActivo.id}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${estadoSalud.badgeClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${estadoSalud.dotSolidClass}`} />
                <span>{estadoSalud.etiqueta}</span>
              </span>
            </div>
            <h1 className="text-base font-bold text-slate-100 leading-snug break-words">
              {proyectoActivo.nombre_proyecto || proyectoActivo.codigo_legado}
            </h1>
          </div>
        </div>

        {/* Barra dual Avance Físico vs Cronograma % t */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
            <span className="text-slate-300">
              Avance <b className="text-sky-300">{pctAvance}%</b>
            </span>
            <span className="text-slate-400">
              Cronog. <b className="text-slate-200">{pctTiempo}% t</b>
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-slate-800/80 overflow-hidden relative">
            <div
              className="h-full bg-sky-400/25 rounded-full absolute left-0 top-0"
              style={{ width: `${Math.min(100, pctTiempo)}%` }}
            />
            <div
              className="h-full bg-sky-400 rounded-full absolute left-0 top-0 transition-[width] duration-300"
              style={{ width: `${Math.min(100, pctAvance)}%` }}
            />
          </div>
        </div>

        {/* Píldora Financiera Dual (Burn Rate + Saldo BAC o Balance Neto si tiene ingresos) */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#040711]/70 border border-slate-800/60 text-xs font-mono tabular-nums flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <Wallet className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Burn:</span>
            <b
              className={
                burnPct > 100
                  ? 'text-rose-400'
                  : burnPct > 85
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }
            >
              {burnPct}%
            </b>
          </span>
          {rentabilidad && rentabilidad.ingresosTotales > 0 ? (
            <span className="text-slate-400">
              Balance:{' '}
              <b className={rentabilidad.balanceNetoReal >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {rentabilidad.balanceNetoReal >= 0 ? '+' : '-'}
                {simboloMoneda}{' '}
                {Math.abs(rentabilidad.balanceNetoReal).toLocaleString('es-PE', {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0
                })}
              </b>
            </span>
          ) : (
            <span className="text-slate-400">
              Saldo:{' '}
              <b className="text-slate-100">
                {simboloMoneda}{' '}
                {saldoRestante.toLocaleString('es-PE', {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0
                })}
              </b>
            </span>
          )}
        </div>
      </section>

      {/* 2. Bloque: Próximos Hitos Críticos (Top 3) */}
      <section className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
            <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Próximos Hitos Críticos</span>
          </h2>
          <span className="font-mono tabular-nums text-[10px] text-slate-400">
            {proximosHitos.length} de {hitosProyecto.length}
          </span>
        </div>

        {proximosHitos.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">Sin hitos pendientes en este proyecto.</p>
        ) : (
          <div className="space-y-2">
            {proximosHitos.map((h) => {
              const cod = h.codigo_legado || h.id;
              const nombre = h.nombre_elemento || h.nombre_hito || cod;
              const fechaLim = String(h.fecha_limite || h.fecha_limite_plan || '').split('T')[0];
              const diffDias = calcularDiasHastaFecha(fechaLim, hoyIso);
              const vencido = diffDias !== null && diffDias < 0;
              const pronto = diffDias !== null && diffDias >= 0 && diffDias <= 5;

              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onVer360Completo(cod);
                  }}
                  className="w-full min-h-[44px] p-2.5 rounded-xl bg-[#040711]/65 border border-slate-800/60 hover:border-sky-500/40 flex items-center justify-between gap-2 text-left transition cursor-pointer active:scale-[0.99]"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono tabular-nums text-[10px] font-bold text-sky-300">
                        {cod}
                      </span>
                      {diffDias !== null && (
                        <span
                          className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded border font-semibold ${
                            vencido
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                              : pronto
                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                : 'bg-slate-800/80 text-slate-300 border-slate-700/70'
                          }`}
                        >
                          {vencido
                            ? `${Math.abs(diffDias)}d vencido`
                            : diffDias === 0
                              ? 'Hoy'
                              : `en ${diffDias}d`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-semibold text-slate-100 truncate">{nombre}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Bloque: Tareas Críticas / Pendientes (Top 5) */}
      <section className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300 inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Tareas Críticas / Pendientes</span>
          </h2>
          <span className="font-mono tabular-nums text-[10px] text-slate-400">
            Top {tareasCriticas.length}
          </span>
        </div>

        {tareasCriticas.length === 0 ? (
          <p className="text-xs text-slate-400 py-2">No hay tareas pendientes en este proyecto.</p>
        ) : (
          <div className="space-y-1.5">
            {tareasCriticas.map((t) => {
              const fProg = String(t.fecha_programada || t.Fecha_Programada || '').split('T')[0];
              const vencida = Boolean(fProg && fProg < hoyIso);
              const prioRango = obtenerRangoPrioridadTarea(t.prioridad_eisenhower);

              return (
                <div
                  key={t.id}
                  className={`rounded-xl bg-[#040711]/65 border flex items-center gap-1 pr-3 transition ${
                    vencida ? 'border-rose-500/35' : 'border-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void handleCheckTarea(t)}
                    aria-label={`Completar ${t.nombre_tarea_actividad}`}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 cursor-pointer active:scale-90 transition"
                  >
                    <span className="w-5 h-5 rounded-md border border-slate-600 hover:border-sky-400 bg-slate-900 flex items-center justify-center text-transparent">
                      <Check className="w-3.5 h-3.5" strokeWidth={2.25} aria-hidden="true" />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onAbrirTarea(t.id)}
                    className="flex-1 min-w-0 py-2 text-left cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-slate-100 truncate">
                      {t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad}
                    </p>
                    <div className="flex items-center gap-1.5 mt-0.5 font-mono tabular-nums text-[10px] text-slate-400">
                      <span>{t.codigo_legado}</span>
                      {tareasCompartidasMap?.has(t.id) && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-sky-500/15 border border-sky-400/40 text-sky-300 font-bold">
                          <Link2 className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Compartida · {tareasCompartidasMap.get(t.id)}</span>
                        </span>
                      )}
                      {prioRango <= 2 && (
                        <span
                          className={
                            prioRango === 1 ? 'text-rose-300 font-bold' : 'text-amber-300 font-semibold'
                          }
                        >
                          P{prioRango}
                        </span>
                      )}
                      {fProg && (
                        <span className={`inline-flex items-center gap-0.5 ${vencida ? 'text-rose-300 font-semibold' : ''}`}>
                          <Clock className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>{fProg}</span>
                        </span>
                      )}
                    </div>
                  </button>

                  {onIniciarPomodoro && (() => {
                    const esActivaPomo = pomodoroTareaActivaId === t.id && Boolean(pomodoroEnEjecucion);
                    return (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onIniciarPomodoro(t);
                        }}
                        aria-label={esActivaPomo ? 'En foco Pomodoro' : `Iniciar Pomodoro en ${t.nombre_tarea_actividad}`}
                        className={`min-h-[36px] px-2.5 rounded-lg border text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors ${
                          esActivaPomo
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/45'
                            : 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border-sky-500/30'
                        }`}
                      >
                        {esActivaPomo ? (
                          <Timer className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        ) : (
                          <Play className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        )}
                        <span>{esActivaPomo ? 'Foco' : 'Play'}</span>
                      </button>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Accesos Rápidos (grid-cols-2, min-h-44px) */}
      <section className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onCrearTarea();
          }}
          className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-slate-800/60 text-xs font-semibold text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
        >
          <Plus className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Nueva Tarea</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            onRegistrarGasto();
          }}
          className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-slate-800/60 text-xs font-semibold text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
        >
          <DollarSign className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Registrar Gasto</span>
        </button>

        {onRegistrarIngreso && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onRegistrarIngreso();
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-emerald-500/30 text-xs font-semibold text-emerald-300 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
          >
            <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>+ Ingreso</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            triggerHaptic('medium');
            onRegistrarCheckinHoy();
          }}
          className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-slate-800/60 text-xs font-semibold text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
        >
          <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Check-in Hoy</span>
        </button>

        {onAbrirEnKanban && proyectoActivo.codigo_legado && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onAbrirEnKanban(proyectoActivo.codigo_legado);
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-slate-800/60 text-xs font-semibold text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
          >
            <Columns3 className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Kanban</span>
          </button>
        )}

        {onVerNotas && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onVerNotas();
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#0D1526] hover:bg-slate-800/80 border border-slate-800/60 text-xs font-semibold text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition"
          >
            <FileText className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Notas</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onVer360Completo();
          }}
          className={`min-h-[44px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-xs font-bold text-sky-300 inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition ${
            onRegistrarIngreso ? 'col-span-2' : ''
          }`}
        >
          <LayoutDashboard className="w-4 h-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span>Ver 360° Completo</span>
        </button>
      </section>

      <ModalDoDAdvertencia
        isOpen={dodPendiente !== null}
        onClose={() => setDodPendiente(null)}
        onConfirmar={() => {
          const pend = dodPendiente;
          setDodPendiente(null);
          if (pend) {
            void ejecutarToggleTarea(pend.tarea);
          }
        }}
        tareaCodigo={dodPendiente?.tarea.codigo_legado || 'TAREA'}
        tareaNombre={dodPendiente?.tarea.nombre_tarea_actividad || 'Tarea'}
        pendientes={dodPendiente?.pendientes || 0}
        total={dodPendiente?.total || 0}
      />
    </div>
  );
};

export default VistaBolsilloProyecto360;
