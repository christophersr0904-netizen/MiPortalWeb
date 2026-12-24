import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ModalMotionShell } from '../../UI/ModalMotionShell';
import {
  X,
  ClipboardCheck,
  Clock,
  Wallet,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  ChevronLeft,
  Check
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { useBodyScrollLock } from '../../../hooks/useBodyScrollLock';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import {
  calcularSeveridadRiesgo,
  sugerirSaludProyecto,
  type SaludSugerida360
} from '../../../utils/revisionSemanalHelpers';
import type { RentabilidadProyecto } from '../../../utils/finanzasProyectoHelpers';
import type {
  HitoWbsRecord,
  ProyectoRecord,
  RiesgoProyectoRecord,
  TareaRecord
} from '../../../types';

interface ModalRevisionSemanal360Props {
  abierto: boolean;
  onCerrar: () => void;
  proyecto: ProyectoRecord;
  hitosProyecto: HitoWbsRecord[];
  tareasProyecto: TareaRecord[];
  spi: number;
  cpi: number;
  burnPct: number;
  simboloMoneda: string;
  rentabilidad: RentabilidadProyecto;
}

const OPCIONES_SALUD: Array<{
  id: SaludSugerida360;
  etiqueta: string;
  desc: string;
  activoClass: string;
  dotClass: string;
}> = [
  {
    id: 'VERDE',
    etiqueta: 'VERDE · Saludable',
    desc: 'En plazo y dentro del presupuesto.',
    activoClass: 'bg-emerald-500/15 border-emerald-500/50 text-emerald-200',
    dotClass: 'bg-emerald-400'
  },
  {
    id: 'AMBAR',
    etiqueta: 'ÁMBAR · En Riesgo',
    desc: 'Desvíos controlables que requieren ajuste.',
    activoClass: 'bg-amber-500/15 border-amber-500/50 text-amber-200',
    dotClass: 'bg-amber-400'
  },
  {
    id: 'ROJO',
    etiqueta: 'ROJO · Crítico',
    desc: 'Bloqueo severo, sobrecosto o mora crítica.',
    activoClass: 'bg-rose-500/15 border-rose-500/50 text-rose-200',
    dotClass: 'bg-rose-500'
  }
];

export const ModalRevisionSemanal360: React.FC<ModalRevisionSemanal360Props> = ({
  abierto,
  onCerrar,
  proyecto,
  hitosProyecto,
  tareasProyecto,
  spi,
  cpi,
  burnPct,
  simboloMoneda,
  rentabilidad
}) => {
  useBodyScrollLock(abierto);

  const [paso, setPaso] = useState<1 | 2 | 3>(1);
  const [saludSeleccionada, setSaludSeleccionada] = useState<SaludSugerida360>('VERDE');
  const [notaRevision, setNotaRevision] = useState('');
  const [guardando, setGuardando] = useState(false);

  const riesgosProyecto = useLiveQuery(async () => {
    if (!db.riesgos_proyecto || !proyecto.id) return [] as RiesgoProyectoRecord[];
    return db.riesgos_proyecto.where('proyecto_id').equals(proyecto.id).toArray();
  }, [proyecto.id]) ?? [];

  const hoyStr = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const limite7dStr = useMemo(() => {
    const dt = new Date();
    dt.setDate(dt.getDate() + 7);
    return formatFechaIsoLocal(dt);
  }, []);

  const analisis = useMemo(() => {
    const hitosActivos = hitosProyecto.filter((h) => {
      const est = String(h.estado || '').toLowerCase();
      return !est.includes('complet') && !est.includes('03_');
    });
    const hitosVencidos = hitosActivos.filter(
      (h) => Boolean(h.fecha_limite) && String(h.fecha_limite).slice(0, 10) < hoyStr
    );
    const hitosProximos7d = hitosActivos.filter((h) => {
      const f = String(h.fecha_limite || '').slice(0, 10);
      return Boolean(f) && f >= hoyStr && f <= limite7dStr;
    });

    const tareasActivas = tareasProyecto.filter(
      (t) => t.estado_tarea !== '04_Completado' && t.estado_tarea !== '05_Archivado'
    );
    const tareasVencidas = tareasActivas.filter(
      (t) => Boolean(t.fecha_programada) && String(t.fecha_programada).slice(0, 10) < hoyStr
    );

    const riesgosActivos = riesgosProyecto.filter(
      (r) => r.estado === 'ACTIVO' || r.estado === 'MATERIALIZADO'
    );
    const riesgosAltosActivos = riesgosActivos.filter(
      (r) => calcularSeveridadRiesgo(r.probabilidad, r.impacto).score >= 4
    );

    const sugerencia = sugerirSaludProyecto({
      spi,
      cpi,
      hitosVencidos: hitosVencidos.length,
      riesgosAltosActivos: riesgosAltosActivos.length,
      tareasVencidas: tareasVencidas.length,
      burnPct
    });

    return {
      hitosVencidos,
      hitosProximos7d,
      tareasVencidas,
      riesgosActivos,
      riesgosAltosActivos,
      sugerencia
    };
  }, [hitosProyecto, tareasProyecto, riesgosProyecto, hoyStr, limite7dStr, spi, cpi, burnPct]);

  useEffect(() => {
    if (abierto) {
      setPaso(1);
      setSaludSeleccionada(analisis.sugerencia.salud);
      setNotaRevision(proyecto.health_motivo || '');
    }
  }, [abierto, analisis.sugerencia.salud, proyecto.health_motivo]);

  useEffect(() => {
    if (!abierto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onCerrar();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [abierto, onCerrar]);

  const submitLockRef = useRef(false);

  const handleConfirmarRevision = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      const motivoFinal =
        notaRevision.trim() || analisis.sugerencia.motivos.join(' · ');

      await db.proyectos.update(proyecto.id, {
        health_status: saludSeleccionada,
        health_motivo: motivoFinal,
        ultima_revision: hoyStr,
        spi: Number(spi.toFixed(2)),
        cpi: Number(cpi.toFixed(2)),
        version: (proyecto.version || 1) + 1,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(
        `Revisión 360° registrada (${hoyStr}) · Salud: ${saludSeleccionada}`,
        'success'
      );
      onCerrar();
    } catch (err) {
      console.error('[ModalRevisionSemanal360] Error al guardar revisión:', err);
      mostrarToastCobalt('No se pudo registrar la revisión semanal', 'error');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={abierto}
      onClose={onCerrar}
      id="modal-revision-semanal-360"
      ariaLabel={`Revisión Semanal 360° ${proyecto.codigo_legado}`}
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      cardClassName="w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border border-slate-800/60 shadow-[0_20px_50px_rgba(2,6,23,0.9)] text-slate-100"
    >
        {/* CABECERA */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-800/70 bg-[#0A101D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/35 flex items-center justify-center text-sky-400 shrink-0">
              <ClipboardCheck className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-slate-100 truncate">
                Revisión Semanal 360° · {proyecto.codigo_legado}
              </h3>
              <p className="text-[11px] text-slate-400 truncate">
                {proyecto.nombre_proyecto}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCerrar}
            className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/70 inline-flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Cerrar revisión semanal"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* STEPPER 3 PASOS */}
        <div className="shrink-0 px-5 py-2.5 bg-[#080E1B] border-b border-slate-800/60 grid grid-cols-3 gap-2 text-[11px]">
          {(
            [
              { n: 1 as const, label: '1. Cronograma' },
              { n: 2 as const, label: '2. Finanzas y Riesgos' },
              { n: 3 as const, label: '3. Diagnóstico' }
            ]
          ).map((item) => {
            const activo = paso === item.n;
            const completado = paso > item.n;
            return (
              <button
                key={item.n}
                type="button"
                onClick={() => setPaso(item.n)}
                className={`min-h-[36px] px-2 rounded-lg font-bold border transition-colors cursor-pointer truncate ${
                  activo
                    ? 'bg-sky-500/15 border-sky-500/45 text-sky-300'
                    : completado
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-[#040711] border-slate-800/60 text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* CUERPO DE CADA PASO */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar text-xs">
          {paso === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
                <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60">
                  <span className="text-[10px] font-sans uppercase text-slate-400 block">SPI Real</span>
                  <span className={`text-lg font-black ${spi < 0.85 ? 'text-rose-400' : spi < 0.95 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {spi.toFixed(2)}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60">
                  <span className="text-[10px] font-sans uppercase text-slate-400 block">Hitos Vencidos</span>
                  <span className={`text-lg font-black ${analisis.hitosVencidos.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {analisis.hitosVencidos.length}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60">
                  <span className="text-[10px] font-sans uppercase text-slate-400 block">Tareas Vencidas</span>
                  <span className={`text-lg font-black ${analisis.tareasVencidas.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {analisis.tareasVencidas.length}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                  <span>Hitos Vencidos ({analisis.hitosVencidos.length})</span>
                </h4>
                {analisis.hitosVencidos.length === 0 ? (
                  <p className="p-3 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                    <span>Sin hitos vencidos al día de hoy ({hoyStr}).</span>
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {analisis.hitosVencidos.map((h) => (
                      <div
                        key={h.id}
                        className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-rose-100 truncate">
                          {h.nombre_elemento}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-rose-300 shrink-0">
                          {h.fecha_limite}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Próximos Hitos (7 días: {analisis.hitosProximos7d.length})
                </h4>
                {analisis.hitosProximos7d.length === 0 ? (
                  <p className="p-3 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-slate-400">
                    Sin hitos con vencimiento en los próximos 7 días.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {analisis.hitosProximos7d.map((h) => (
                      <div
                        key={h.id}
                        className="p-2.5 rounded-xl bg-[#040711] border border-slate-800/70 flex items-center justify-between gap-2"
                      >
                        <span className="font-medium text-slate-200 truncate">
                          {h.nombre_elemento}
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-sky-300 shrink-0">
                          {h.fecha_limite}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {paso === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 font-mono tabular-nums">
                <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60">
                  <span className="text-[10px] font-sans uppercase text-slate-400 block">Burn Rate</span>
                  <span className={`text-lg font-black ${burnPct > 100 ? 'text-rose-400' : burnPct > 85 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {burnPct}%
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60">
                  <span className="text-[10px] font-sans uppercase text-slate-400 block">CPI Costo</span>
                  <span className={`text-lg font-black ${cpi < 0.85 ? 'text-rose-400' : cpi < 0.95 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {cpi.toFixed(2)}
                  </span>
                </div>
                {rentabilidad.ingresosTotales > 0 && (
                  <div className="p-3 rounded-xl bg-[#040711] border border-slate-800/60 col-span-2 sm:col-span-1">
                    <span className="text-[10px] font-sans uppercase text-slate-400 block flex items-center gap-1">
                      <Wallet className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                      <span>Balance Neto</span>
                    </span>
                    <span className={`text-base font-black ${rentabilidad.balanceNetoReal >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {rentabilidad.balanceNetoReal >= 0 ? '+' : ''}
                      {simboloMoneda} {rentabilidad.balanceNetoReal.toLocaleString('es-PE', { maximumFractionDigits: 0 })}
                    </span>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.75} />
                  <span>Riesgos Activos ({analisis.riesgosActivos.length})</span>
                </h4>
                {analisis.riesgosActivos.length === 0 ? (
                  <p className="p-3 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-emerald-300">
                    Sin riesgos activos abiertos en el radar.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {analisis.riesgosActivos.map((r) => {
                      const sev = calcularSeveridadRiesgo(r.probabilidad, r.impacto);
                      return (
                        <div
                          key={r.id}
                          className="p-2.5 rounded-xl bg-[#040711] border border-slate-800/70 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-100 block truncate">
                              {r.titulo}
                            </span>
                            {r.plan_mitigacion && (
                              <span className="text-[11px] text-slate-400 block truncate">
                                Mitigación: {r.plan_mitigacion}
                              </span>
                            )}
                          </div>
                          <span className="font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/35 shrink-0">
                            {sev.nivel} ({sev.score}/9)
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {paso === 3 && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#040711] border border-sky-500/30 space-y-1.5">
                <div className="flex items-center gap-2 text-sky-300 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                  <span>Sugerencia Automática del Motor 360°: {analisis.sugerencia.salud}</span>
                </div>
                <ul className="list-disc pl-5 text-[11px] text-slate-300 space-y-0.5">
                  {analisis.sugerencia.motivos.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Confirmar Estado de Salud del Proyecto
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {OPCIONES_SALUD.map((opt) => {
                    const sel = saludSeleccionada === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSaludSeleccionada(opt.id)}
                        className={`min-h-[56px] p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          sel
                            ? opt.activoClass
                            : 'bg-[#040711] border-slate-800/70 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 font-bold text-xs">
                          <span className={`w-2.5 h-2.5 rounded-full ${opt.dotClass}`} />
                          <span>{opt.etiqueta}</span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="revision-360-nota"
                  className="block text-[11px] font-bold text-slate-300"
                >
                  Nota de Revisión / Próxima Acción de Control (health_motivo)
                </label>
                <textarea
                  id="revision-360-nota"
                  rows={3}
                  value={notaRevision}
                  onChange={(e) => setNotaRevision(e.target.value)}
                  placeholder="Resume decisiones tomadas, ajustes de plazo o bloqueos escalados..."
                  className="w-full rounded-xl bg-[#040711] border border-slate-800/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60 resize-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* FOOTER STICKY CON SAFE AREA */}
        <div className="shrink-0 px-5 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800/70 bg-[#0A101D] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => (paso === 1 ? onCerrar() : setPaso((paso - 1) as 1 | 2))}
            className="min-h-[44px] px-4 rounded-xl border border-slate-800 bg-[#0D1526] text-slate-300 hover:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {paso > 1 && <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />}
            <span>{paso === 1 ? 'Cancelar' : 'Anterior'}</span>
          </button>

          {paso < 3 ? (
            <button
              type="button"
              onClick={() => setPaso((paso + 1) as 2 | 3)}
              className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Siguiente</span>
              <ChevronRight className="w-4 h-4" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              id="btn-confirmar-revision-semanal-360"
              disabled={guardando}
              onClick={() => void handleConfirmarRevision()}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-4 h-4" strokeWidth={2} />
              <span>{guardando ? 'Guardando...' : 'Confirmar Check-in 360°'}</span>
            </button>
          )}
        </div>
    </ModalMotionShell>
  );
};
