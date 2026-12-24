import React, { useMemo, useRef, useState } from 'react';
import {
  Network,
  Plus,
  Link2,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  Trash2,
  X,
  Check
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, registrarTombstone } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { generateSafeUUID } from '../../../utils/uuidGenerator';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import { detectarCicloRelacionProyecto } from '../../../utils/multiProyectoHelpers';
import type {
  ProyectoRecord,
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord,
  TareaRecord,
  TipoRelacionProyecto
} from '../../../types';

interface PanelRelacionesProyectoProps {
  proyectoActivo: ProyectoRecord;
  todosProyectos: ProyectoRecord[];
  todasTareas: TareaRecord[];
  onSeleccionarOtroProyecto?: (proyectoId: string) => void;
}

const ETIQUETAS_RELACION: Record<
  TipoRelacionProyecto,
  { saliente: string; entrante: string; badgeClass: string }
> = {
  DEPENDE_DE: {
    saliente: 'Depende de',
    entrante: 'Bloquea / Precede a',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35'
  },
  PROGRAMA_PADRE: {
    saliente: 'Parte de Programa',
    entrante: 'Subproyecto del Programa',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/35'
  },
  RELACIONADO_CON: {
    saliente: 'Relacionado con',
    entrante: 'Relacionado con',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35'
  }
};

export const PanelRelacionesProyecto: React.FC<PanelRelacionesProyectoProps> = ({
  proyectoActivo,
  todosProyectos,
  todasTareas,
  onSeleccionarOtroProyecto
}) => {
  const [formAbierto, setFormAbierto] = useState(false);
  const [destinoId, setDestinoId] = useState('');
  const [tipoRelacion, setTipoRelacion] = useState<TipoRelacionProyecto>('RELACIONADO_CON');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);

  const todasRelaciones = useLiveQuery(
    async (): Promise<ProyectoRelacionRecord[]> =>
      db.proyectos_relaciones ? db.proyectos_relaciones.toArray() : [],
    []
  ) ?? [];

  const todosVinculosTareas = useLiveQuery(
    async (): Promise<TareaProyectoVinculoRecord[]> =>
      db.tareas_proyectos_vinculos ? db.tareas_proyectos_vinculos.toArray() : [],
    []
  ) ?? [];

  const mapaProyectosPorId = useMemo(
    () => new Map<string, ProyectoRecord>(todosProyectos.map((p) => [p.id, p])),
    [todosProyectos]
  );

  const proyectosCandidatos = useMemo(
    () => todosProyectos.filter((p) => p.id !== proyectoActivo.id),
    [todosProyectos, proyectoActivo.id]
  );

  const relacionesConectadas = useMemo(() => {
    return todasRelaciones
      .filter(
        (r) =>
          r.proyecto_origen_id === proyectoActivo.id ||
          r.proyecto_destino_id === proyectoActivo.id
      )
      .map((rel) => {
        const esSaliente = rel.proyecto_origen_id === proyectoActivo.id;
        const otroId = esSaliente ? rel.proyecto_destino_id : rel.proyecto_origen_id;
        const otroProyecto = mapaProyectosPorId.get(otroId);

        // Calcular tareas compartidas entre proyectoActivo y otroProyecto
        let tareasCompartidasCount = 0;
        if (otroProyecto) {
          const codA = proyectoActivo.codigo_legado;
          const codB = otroProyecto.codigo_legado;
          const setTareasA = new Set<string>();
          const setTareasB = new Set<string>();

          for (const t of todasTareas) {
            if (t.estado_tarea === '05_Archivado' || t.archivado) continue;
            if (t.proyecto_codigo === codA || t.proyecto_id === proyectoActivo.id) {
              setTareasA.add(t.id);
            }
            if (t.proyecto_codigo === codB || t.proyecto_id === otroProyecto.id) {
              setTareasB.add(t.id);
            }
          }
          for (const v of todosVinculosTareas) {
            if (v.proyecto_id === proyectoActivo.id || v.proyecto_codigo === codA) {
              setTareasA.add(v.tarea_id);
            }
            if (v.proyecto_id === otroProyecto.id || v.proyecto_codigo === codB) {
              setTareasB.add(v.tarea_id);
            }
          }
          for (const tid of setTareasA) {
            if (setTareasB.has(tid)) tareasCompartidasCount += 1;
          }
        }

        return {
          rel,
          esSaliente,
          otroId,
          otroProyecto,
          tareasCompartidasCount
        };
      });
  }, [
    todasRelaciones,
    proyectoActivo.id,
    proyectoActivo.codigo_legado,
    mapaProyectosPorId,
    todasTareas,
    todosVinculosTareas
  ]);

  const submitLockRef = useRef(false);

  const handleCrearRelacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destinoId) {
      mostrarToastCobalt('Selecciona un proyecto para enlazar', 'error');
      return;
    }

    const existeDuplicada = todasRelaciones.some(
      (r) =>
        r.tipo_relacion === tipoRelacion &&
        ((r.proyecto_origen_id === proyectoActivo.id && r.proyecto_destino_id === destinoId) ||
          (tipoRelacion === 'RELACIONADO_CON' &&
            r.proyecto_origen_id === destinoId &&
            r.proyecto_destino_id === proyectoActivo.id))
    );
    if (existeDuplicada) {
      mostrarToastCobalt('Esta relación ya existe entre ambos proyectos', 'warning');
      return;
    }

    if (
      detectarCicloRelacionProyecto(
        todasRelaciones,
        proyectoActivo.id,
        destinoId,
        tipoRelacion
      )
    ) {
      mostrarToastCobalt(
        'No se puede guardar: esta relación genera un ciclo o auto-vínculo dirigido',
        'error'
      );
      return;
    }

    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      const nuevo: ProyectoRelacionRecord = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        proyecto_origen_id: proyectoActivo.id,
        proyecto_destino_id: destinoId,
        tipo_relacion: tipoRelacion,
        nota: nota.trim() || undefined,
        created_at: nowIso,
        updated_at: nowIso,
        sync_status: 'pending'
      };
      await db.proyectos_relaciones.add(nuevo);
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt('Vínculo entre proyectos registrado', 'success');
      setDestinoId('');
      setNota('');
      setFormAbierto(false);
    } catch (err) {
      console.error('[PanelRelacionesProyecto] Error al crear relación:', err);
      mostrarToastCobalt('No se pudo guardar el vínculo entre proyectos', 'error');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const handleDesvincular = async (rel: ProyectoRelacionRecord) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await registrarTombstone('proyectos_relaciones', rel.id);
      await db.proyectos_relaciones.delete(rel.id);
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt('Relación desvinculada', 'info');
    } catch (err) {
      console.error('[PanelRelacionesProyecto] Error al desvincular relación:', err);
      mostrarToastCobalt('Error al desvincular relación', 'error');
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div
      id="panel-relaciones-proyecto"
      className="portal-surface bg-[#0D1526] p-5 rounded-2xl border border-slate-800/40 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Network className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Red de Proyectos Interrelacionados
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-[#040711] border border-slate-800/70 text-sky-300">
              {relacionesConectadas.length}{' '}
              {relacionesConectadas.length === 1 ? 'vínculo' : 'vínculos'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Conecta dependencias, programas padre o iniciativas relacionadas con validación anti-ciclos.
          </p>
        </div>

        <button
          type="button"
          id="btn-vincular-proyecto-relacion"
          disabled={proyectosCandidatos.length === 0}
          onClick={() => setFormAbierto((prev) => !prev)}
          className="min-h-[40px] px-3.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
        >
          {formAbierto ? (
            <>
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Cerrar</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Vincular Proyecto</span>
            </>
          )}
        </button>
      </div>

      {formAbierto && (
        <form
          onSubmit={(e) => void handleCrearRelacion(e)}
          className="p-4 rounded-xl bg-[#040711]/90 border border-sky-500/30 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Tipo de Relación
              </label>
              <select
                value={tipoRelacion}
                onChange={(e) => setTipoRelacion(e.target.value as TipoRelacionProyecto)}
                className="w-full min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              >
                <option value="DEPENDE_DE">Depende de (predecesor)</option>
                <option value="RELACIONADO_CON">Relacionado con</option>
                <option value="PROGRAMA_PADRE">Parte de Programa (padre)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                Proyecto Destino *
              </label>
              <select
                required
                value={destinoId}
                onChange={(e) => setDestinoId(e.target.value)}
                className="w-full min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
              >
                <option value="">Seleccionar proyecto del portafolio...</option>
                {proyectosCandidatos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo_legado} · {p.nombre_proyecto}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
              Nota breve de contexto (opcional)
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej. Comparte presupuesto de infraestructura o requiere entrega de API"
              className="w-full min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormAbierto(false)}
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
              <span>Guardar Vínculo</span>
            </button>
          </div>
        </form>
      )}

      {relacionesConectadas.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-center text-xs text-slate-400">
          Este proyecto aún no está enlazado con otras iniciativas del portafolio.
        </div>
      ) : (
        <div className="space-y-2">
          {relacionesConectadas.map(({ rel, esSaliente, otroId, otroProyecto, tareasCompartidasCount }) => {
            const meta = ETIQUETAS_RELACION[rel.tipo_relacion];
            const etiquetaDir = esSaliente ? meta.saliente : meta.entrante;
            return (
              <div
                key={rel.id}
                className="p-3.5 rounded-xl bg-[#040711]/80 border border-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-bold ${meta.badgeClass}`}
                    >
                      {esSaliente ? (
                        <ArrowRight className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      ) : (
                        <ArrowLeft className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                      )}
                      <span>{etiquetaDir}</span>
                    </span>
                    <span className="font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                      {otroProyecto?.codigo_legado || otroId}
                    </span>
                    {tareasCompartidasCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 border border-sky-400/35 text-sky-300 text-[10px] font-mono tabular-nums font-bold">
                        <Link2 className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                        <span>
                          {tareasCompartidasCount}{' '}
                          {tareasCompartidasCount === 1 ? 'tarea compartida' : 'tareas compartidas'}
                        </span>
                      </span>
                    )}
                  </div>
                  <p className="font-bold text-slate-100 truncate">
                    {otroProyecto?.nombre_proyecto || 'Proyecto no encontrado'}
                  </p>
                  {rel.nota && (
                    <p className="text-[11px] text-slate-400">{rel.nota}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {onSeleccionarOtroProyecto && otroProyecto && (
                    <button
                      type="button"
                      onClick={() => onSeleccionarOtroProyecto(otroProyecto.id)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#0D1526] hover:bg-slate-800 border border-slate-800 hover:border-sky-500/40 text-sky-300 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>Abrir 360°</span>
                      <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDesvincular(rel)}
                    className="min-h-[36px] min-w-[36px] rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:text-rose-300 inline-flex items-center justify-center transition-colors cursor-pointer"
                    title="Desvincular relación"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
