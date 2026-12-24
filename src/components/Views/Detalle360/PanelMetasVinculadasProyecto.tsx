import React, { useMemo, useRef, useState } from 'react';
import { Target, Plus, Unlink, Check, X } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import type { MetaPlanRecord } from '../../../types';

interface PanelMetasVinculadasProyectoProps {
  proyectoId: string;
}

function calcularProgresoMetaPct(meta: MetaPlanRecord): number {
  const objetivo = Number(meta.meta_objetivo_total) || 0;
  const acumulado = Number(meta.valor_acumulado_actual) || 0;
  if (objetivo <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((acumulado / objetivo) * 100)));
}

export const PanelMetasVinculadasProyecto: React.FC<PanelMetasVinculadasProyectoProps> = ({
  proyectoId
}) => {
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const [metaSeleccionadaId, setMetaSeleccionadaId] = useState('');
  const [guardando, setGuardando] = useState(false);
  const submitLockRef = useRef(false);

  const todasLasMetas = useLiveQuery(
    async (): Promise<MetaPlanRecord[]> =>
      db.metas_planes ? db.metas_planes.toArray() : [],
    []
  ) ?? [];

  const { metasVinculadas, metasDisponibles } = useMemo(() => {
    const activas = todasLasMetas.filter((m) => m.estado !== '05_Archivado');
    const vinculadas = activas.filter((m) => m.proyecto_id === proyectoId);
    const disponibles = activas.filter((m) => m.proyecto_id !== proyectoId);
    return { metasVinculadas: vinculadas, metasDisponibles: disponibles };
  }, [todasLasMetas, proyectoId]);

  const handleVincular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metaSeleccionadaId) {
      mostrarToastCobalt('Selecciona una meta para vincular', 'error');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;

    setGuardando(true);
    try {
      const metaActual = await db.metas_planes.get(metaSeleccionadaId);
      const versionActual = Math.max(1, Number(metaActual?.version) || 1);
      // Guardar estrictamente el UUID `proyectoId` por contrato sanitizarMetaPlanPayload
      await db.metas_planes.update(metaSeleccionadaId, {
        proyecto_id: proyectoId,
        version: versionActual + 1,
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(
        `Meta ${metaActual?.codigo_legado || ''} vinculada al proyecto`,
        'success'
      );
      setMetaSeleccionadaId('');
      setSelectorAbierto(false);
    } catch (err) {
      console.error('[PanelMetasVinculadasProyecto] Error al vincular meta:', err);
      mostrarToastCobalt('No se pudo vincular la meta', 'error');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const handleDesvincular = async (meta: MetaPlanRecord) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      const versionActual = Math.max(1, Number(meta.version) || 1);
      await db.metas_planes.update(meta.id, {
        proyecto_id: null,
        version: versionActual + 1,
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(`Meta ${meta.codigo_legado} desvinculada del proyecto`, 'info');
    } catch (err) {
      console.error('[PanelMetasVinculadasProyecto] Error al desvincular meta:', err);
      mostrarToastCobalt('Error al desvincular meta', 'error');
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div
      id="panel-metas-vinculadas-proyecto"
      className="portal-surface bg-[#0D1526] p-5 rounded-2xl border border-slate-800/40 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Metas de Vida Vinculadas
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-[#040711] border border-slate-800/70 text-emerald-300">
              {metasVinculadas.length}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            Conecta este proyecto con tus metas de largo plazo (Life OS) para trazabilidad estratégica.
          </p>
        </div>

        <button
          type="button"
          id="btn-vincular-meta-proyecto"
          disabled={metasDisponibles.length === 0}
          onClick={() => setSelectorAbierto((prev) => !prev)}
          className="min-h-[40px] px-3.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45"
        >
          {selectorAbierto ? (
            <>
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Cerrar</span>
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Vincular Meta</span>
            </>
          )}
        </button>
      </div>

      {selectorAbierto && (
        <form
          onSubmit={(e) => void handleVincular(e)}
          className="p-3.5 rounded-xl bg-[#040711]/90 border border-emerald-500/30 flex flex-col sm:flex-row gap-2.5 text-xs"
        >
          <select
            required
            value={metaSeleccionadaId}
            onChange={(e) => setMetaSeleccionadaId(e.target.value)}
            aria-label="Seleccionar meta a vincular"
            className="flex-1 min-h-[40px] rounded-xl bg-[#0D1526] border border-slate-800/80 px-3 text-xs text-slate-100 focus:outline-none focus:border-emerald-500/60"
          >
            <option value="">Seleccionar meta de vida...</option>
            {metasDisponibles.map((m) => (
              <option key={m.id} value={m.id}>
                {m.codigo_legado} · {m.nombre_meta} ({m.categoria_vida})
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={guardando}
            className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <Check className="w-3.5 h-3.5" strokeWidth={2} />
            <span>Vincular</span>
          </button>
        </form>
      )}

      {metasVinculadas.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#040711]/70 border border-slate-800/50 text-center text-xs text-slate-400">
          Sin metas de vida vinculadas a este proyecto todavía.
        </div>
      ) : (
        <div className="space-y-2">
          {metasVinculadas.map((meta) => {
            const pct = calcularProgresoMetaPct(meta);
            return (
              <div
                key={meta.id}
                className="p-3.5 rounded-xl bg-[#040711]/80 border border-slate-800/60 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                      {meta.codigo_legado}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                      {meta.categoria_vida}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] font-bold text-sky-300 ml-auto">
                      {pct}%
                    </span>
                  </div>
                  <p className="font-bold text-slate-100 truncate">{meta.nombre_meta}</p>
                  <div className="w-full h-1.5 rounded-full bg-slate-800/80 overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 rounded-full transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleDesvincular(meta)}
                  className="min-h-[36px] min-w-[36px] rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:text-rose-300 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                  title={`Desvincular meta ${meta.codigo_legado}`}
                >
                  <Unlink className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
