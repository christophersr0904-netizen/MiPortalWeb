import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShieldAlert,
  Plus,
  Edit3,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  X,
  Check,
  ShieldCheck
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, registrarTombstone } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { generarCodigoCorrelativoSeguro } from '../../../utils/entityNormalizer';
import { generateSafeUUID } from '../../../utils/uuidGenerator';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import { calcularSeveridadRiesgo } from '../../../utils/revisionSemanalHelpers';
import type {
  CategoriaRiesgoProyecto,
  EstadoRiesgoProyecto,
  NivelImpactoRiesgo,
  NivelProbabilidadRiesgo,
  RiesgoProyectoRecord
} from '../../../types';

interface PanelRiesgosProyectoProps {
  proyectoId: string;
  proyectoCodigo: string;
}

const CATEGORIAS: Array<{ id: CategoriaRiesgoProyecto; label: string }> = [
  { id: 'CRONOGRAMA', label: 'Cronograma' },
  { id: 'PRESUPUESTO', label: 'Presupuesto' },
  { id: 'ALCANCE', label: 'Alcance' },
  { id: 'TECNICO', label: 'Técnico' },
  { id: 'EXTERNO', label: 'Externo' }
];

const PROBABILIDADES: NivelProbabilidadRiesgo[] = ['BAJA', 'MEDIA', 'ALTA'];
const IMPACTOS: NivelImpactoRiesgo[] = ['BAJO', 'MEDIO', 'ALTO'];
const ESTADOS: EstadoRiesgoProyecto[] = ['ACTIVO', 'MITIGADO', 'MATERIALIZADO', 'CERRADO'];

const ESTILOS_SEVERIDAD: Record<'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA', string> = {
  CRITICA: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
  ALTA: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  MEDIA: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  BAJA: 'bg-slate-800/70 text-slate-300 border-slate-700/70'
};

const ESTILOS_ESTADO: Record<EstadoRiesgoProyecto, string> = {
  ACTIVO: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  MATERIALIZADO: 'bg-rose-600/25 text-rose-200 border-rose-400/50',
  MITIGADO: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  CERRADO: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
};

export const PanelRiesgosProyecto: React.FC<PanelRiesgosProyectoProps> = ({
  proyectoId,
  proyectoCodigo
}) => {
  const [formAbierto, setFormAbierto] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoria, setCategoria] = useState<CategoriaRiesgoProyecto>('CRONOGRAMA');
  const [probabilidad, setProbabilidad] = useState<NivelProbabilidadRiesgo>('MEDIA');
  const [impacto, setImpacto] = useState<NivelImpactoRiesgo>('MEDIO');
  const [planMitigacion, setPlanMitigacion] = useState('');
  const [estado, setEstado] = useState<EstadoRiesgoProyecto>('ACTIVO');
  const [guardando, setGuardando] = useState(false);
  const submitLockRef = useRef(false);
  const [confirmandoEliminarId, setConfirmandoEliminarId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const solicitarConfirmacionEliminar = (id: string) => {
    setConfirmandoEliminarId(id);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmandoEliminarId((prev) => (prev === id ? null : prev));
    }, 4000);
  };

  const riesgos = useLiveQuery(async () => {
    if (!db.riesgos_proyecto) return [] as RiesgoProyectoRecord[];
    const rows = await db.riesgos_proyecto
      .where('proyecto_id')
      .equals(proyectoId)
      .toArray();
    return rows.sort((a, b) => {
      const aActivo = a.estado === 'ACTIVO' || a.estado === 'MATERIALIZADO' ? 1 : 0;
      const bActivo = b.estado === 'ACTIVO' || b.estado === 'MATERIALIZADO' ? 1 : 0;
      if (aActivo !== bActivo) return bActivo - aActivo;
      const sevA = calcularSeveridadRiesgo(a.probabilidad, a.impacto).score;
      const sevB = calcularSeveridadRiesgo(b.probabilidad, b.impacto).score;
      return sevB - sevA;
    });
  }, [proyectoId]) ?? [];

  const resumen = useMemo(() => {
    const activos = riesgos.filter((r) => r.estado === 'ACTIVO' || r.estado === 'MATERIALIZADO');
    const criticos = activos.filter(
      (r) => calcularSeveridadRiesgo(r.probabilidad, r.impacto).score >= 4
    );
    return {
      total: riesgos.length,
      activos: activos.length,
      criticos: criticos.length
    };
  }, [riesgos]);

  const resetForm = () => {
    setEditandoId(null);
    setTitulo('');
    setDescripcion('');
    setCategoria('CRONOGRAMA');
    setProbabilidad('MEDIA');
    setImpacto('MEDIO');
    setPlanMitigacion('');
    setEstado('ACTIVO');
  };

  const abrirNuevo = () => {
    resetForm();
    setFormAbierto(true);
  };

  const abrirEdicion = (r: RiesgoProyectoRecord) => {
    setEditandoId(r.id);
    setTitulo(r.titulo);
    setDescripcion(r.descripcion || '');
    setCategoria(r.categoria || 'TECNICO');
    setProbabilidad(r.probabilidad);
    setImpacto(r.impacto);
    setPlanMitigacion(r.plan_mitigacion || '');
    setEstado(r.estado);
    setFormAbierto(true);
  };

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titulo.trim()) {
      mostrarToastCobalt('Ingresa el título del riesgo o impedimento', 'error');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      if (editandoId) {
        const previo = await db.riesgos_proyecto.get(editandoId);
        await db.riesgos_proyecto.update(editandoId, {
          titulo: titulo.trim(),
          descripcion: descripcion.trim() || undefined,
          categoria,
          probabilidad,
          impacto,
          plan_mitigacion: planMitigacion.trim() || undefined,
          estado,
          version: (previo?.version || 1) + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
        mostrarToastCobalt('Riesgo actualizado correctamente', 'success');
      } else {
        const codigoLegado = await generarCodigoCorrelativoSeguro(
          db.riesgos_proyecto,
          'RSK',
          3
        );
        const nuevo: RiesgoProyectoRecord = {
          id: generateSafeUUID(),
          user_id: '00000000-0000-0000-0000-000000000001',
          proyecto_id: proyectoId,
          codigo_legado: codigoLegado,
          titulo: titulo.trim(),
          descripcion: descripcion.trim() || undefined,
          categoria,
          probabilidad,
          impacto,
          plan_mitigacion: planMitigacion.trim() || undefined,
          estado,
          version: 1,
          created_at: nowIso,
          updated_at: nowIso,
          sync_status: 'pending'
        };
        await db.riesgos_proyecto.add(nuevo);
        mostrarToastCobalt(`Riesgo ${codigoLegado} registrado en ${proyectoCodigo}`, 'success');
      }

      syncManager.syncPendingRecords().catch(() => {});
      resetForm();
      setFormAbierto(false);
    } catch (err) {
      console.error('[PanelRiesgosProyecto] Error al guardar riesgo:', err);
      mostrarToastCobalt('No se pudo guardar el riesgo', 'error');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const cambiarEstadoRapido = async (r: RiesgoProyectoRecord, nuevoEstado: EstadoRiesgoProyecto) => {
    if (r.estado === nuevoEstado) return;
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await db.riesgos_proyecto.update(r.id, {
        estado: nuevoEstado,
        version: (r.version || 1) + 1,
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(`Riesgo "${r.titulo}" marcado como ${nuevoEstado}`, 'info');
    } catch (err) {
      console.error('[PanelRiesgosProyecto] Error al cambiar estado de riesgo:', err);
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleEliminar = async (r: RiesgoProyectoRecord) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await registrarTombstone('riesgos_proyecto', r.id);
      await db.riesgos_proyecto.delete(r.id);
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(`Riesgo ${r.codigo_legado} eliminado`, 'info');
    } catch (err) {
      console.error('[PanelRiesgosProyecto] Error al eliminar riesgo:', err);
      mostrarToastCobalt('No se pudo eliminar el riesgo', 'error');
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div
      id="panel-riesgos-proyecto"
      className="portal-surface bg-[#0D1526] p-5 rounded-2xl border border-slate-800/40 space-y-4"
    >
      {/* CABECERA RADAR DE RIESGOS */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" strokeWidth={1.75} />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Radar de Riesgos e Impedimentos
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-[#040711] border border-slate-800/70 text-slate-300">
              {resumen.activos} activos
            </span>
            {resumen.criticos > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-rose-500/15 border border-rose-500/35 text-rose-300">
                {resumen.criticos} altos/críticos
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            Registra bloqueos y amenazas con su severidad (Probabilidad × Impacto) y plan de mitigación.
          </p>
        </div>

        <button
          type="button"
          id="btn-nuevo-riesgo-proyecto"
          onClick={() => (formAbierto ? setFormAbierto(false) : abrirNuevo())}
          className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          {formAbierto ? (
            <>
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Cerrar</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Nuevo Riesgo</span>
            </>
          )}
        </button>
      </div>

      {/* FORMULARIO COMPACTO DE ALTA / EDICIÓN */}
      {formAbierto && (
        <form
          onSubmit={(e) => void handleGuardar(e)}
          className="p-4 rounded-xl bg-[#040711]/90 border border-sky-500/30 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Título del Riesgo / Impedimento *
              </label>
              <input
                type="text"
                required
                value={titulo}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder="Ej. Retraso en entrega de proveedor clave"
                className="w-full min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Categoría
              </label>
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value as CategoriaRiesgoProyecto)}
                className="w-full min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              >
                {CATEGORIAS.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Probabilidad
              </label>
              <div className="grid grid-cols-3 gap-1">
                {PROBABILIDADES.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProbabilidad(p)}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      probabilidad === p
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                        : 'bg-[#0D1526] text-slate-400 border-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Impacto
              </label>
              <div className="grid grid-cols-3 gap-1">
                {IMPACTOS.map((imp) => (
                  <button
                    key={imp}
                    type="button"
                    onClick={() => setImpacto(imp)}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                      impacto === imp
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/50'
                        : 'bg-[#0D1526] text-slate-400 border-slate-800/70 hover:text-slate-200'
                    }`}
                  >
                    {imp}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Estado
              </label>
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value as EstadoRiesgoProyecto)}
                className="w-full min-h-[36px] rounded-lg bg-[#0D1526] border border-slate-800/80 px-2.5 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              >
                {ESTADOS.map((est) => (
                  <option key={est} value={est}>
                    {est}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Descripción / Contexto
              </label>
              <textarea
                rows={2}
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                placeholder="Detalle del impacto potencial..."
                className="w-full rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60 resize-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Plan de Mitigación / Contingencia
              </label>
              <textarea
                rows={2}
                value={planMitigacion}
                onChange={(e) => setPlanMitigacion(e.target.value)}
                placeholder="Acción preventiva o alternativa de respaldo..."
                className="w-full rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60 resize-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                resetForm();
                setFormAbierto(false);
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-800 text-slate-400 hover:text-slate-200 font-bold text-xs cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="min-h-[40px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" strokeWidth={2} />
              <span>{editandoId ? 'Actualizar Riesgo' : 'Guardar Riesgo'}</span>
            </button>
          </div>
        </form>
      )}

      {/* LISTADO DE RIESGOS */}
      {riesgos.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
          <span>Sin riesgos ni impedimentos registrados en este proyecto.</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {riesgos.map((r) => {
            const sev = calcularSeveridadRiesgo(r.probabilidad, r.impacto);
            return (
              <div
                key={r.id}
                className="p-3.5 rounded-xl bg-[#040711]/80 border border-slate-800/60 space-y-2.5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-300 border border-slate-700/60">
                        {r.codigo_legado}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded border ${ESTILOS_SEVERIDAD[sev.nivel]}`}
                        title={`Probabilidad ${r.probabilidad} × Impacto ${r.impacto}`}
                      >
                        {sev.nivel} ({sev.score}/9) · {r.probabilidad}/{r.impacto}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded border ${ESTILOS_ESTADO[r.estado]}`}
                      >
                        {r.estado}
                      </span>
                      {r.categoria && (
                        <span className="text-[10px] text-slate-400 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800">
                          {r.categoria}
                        </span>
                      )}
                    </div>
                    <h4 className="text-xs font-bold text-slate-100 break-words">
                      {r.titulo}
                    </h4>
                    {r.descripcion && (
                      <p className="text-[11px] text-slate-400 leading-relaxed">
                        {r.descripcion}
                      </p>
                    )}
                    {r.plan_mitigacion && (
                      <p className="text-[11px] text-sky-300/90 leading-relaxed flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" strokeWidth={1.75} />
                        <span>Mitigación: {r.plan_mitigacion}</span>
                      </p>
                    )}
                  </div>

                  {/* ACCIONES RÁPIDAS */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {(['ACTIVO', 'MITIGADO', 'CERRADO'] as const).map((est) => (
                      <button
                        key={est}
                        type="button"
                        onClick={() => void cambiarEstadoRapido(r, est)}
                        className={`min-h-[32px] px-2 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                          r.estado === est
                            ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                            : 'bg-[#0D1526] text-slate-400 border-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {est === 'CERRADO' ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                            <span>Cerrar</span>
                          </span>
                        ) : est === 'MITIGADO' ? (
                          'Mitigar'
                        ) : (
                          'Activar'
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => abrirEdicion(r)}
                      aria-label={`Editar riesgo ${r.titulo}`}
                      className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-800 bg-[#0D1526] text-slate-300 hover:text-sky-300 inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                      title="Editar riesgo"
                    >
                      <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                    {confirmandoEliminarId === r.id ? (
                      <div className="inline-flex items-center gap-1 bg-rose-950/50 border border-rose-500/40 rounded-lg px-2 py-0.5">
                        <span className="text-[10px] font-bold text-rose-200">¿Eliminar?</span>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmandoEliminarId(null);
                            void handleEliminar(r);
                          }}
                          className="min-h-[32px] px-2 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmandoEliminarId(null)}
                          className="min-h-[32px] px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => solicitarConfirmacionEliminar(r.id)}
                        aria-label={`Eliminar riesgo ${r.titulo}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                        title="Eliminar riesgo"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
