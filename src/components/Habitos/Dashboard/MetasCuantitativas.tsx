import React, { useState } from 'react';
import type { ActividadPersonal, CategoriaVida, MetaPlanRecord } from '../../../types';
import { CATEGORIAS_VIDA_MAP } from '../../../types';
import { Target, Plus, ShieldCheck, ChevronRight, Compass } from 'lucide-react';
import { ModalRegistroAvanceHabito } from '../../Modals/ModalRegistroAvanceHabito';
import { registrarAvanceMetaLocal } from '../../../services/metasService';

interface MetasCuantitativasProps {
  actividades: ActividadPersonal[];
  metas?: MetaPlanRecord[];
  onRegistrarAvance: (act: ActividadPersonal, valor: number) => Promise<unknown>;
  onCrearMeta?: () => void;
  onAbrirMeta360?: (metaId: string) => void;
}

interface ItemMetaCuantitativa {
  id: string;
  esMetaPlan: boolean;
  nombre: string;
  categoria_vida: CategoriaVida | string;
  meta_macro_nombre?: string;
  unidad_medida: string;
  valor_acumulado_actual: number;
  meta_objetivo_total: number;
  nivel_rescate_minimo: number;
  targetRef: ActividadPersonal | MetaPlanRecord;
}

function leerCampoStr(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

export const resolverNombreMeta = (item: unknown): string =>
  leerCampoStr(item, 'nombre_meta') ||
  leerCampoStr(item, 'nombre_actividad') ||
  leerCampoStr(item, 'nombre') ||
  leerCampoStr(item, 'Nombre') ||
  leerCampoStr(item, 'titulo') ||
  leerCampoStr(item, 'Titulo') ||
  leerCampoStr(item, 'descripcion') ||
  leerCampoStr(item, 'actividad') ||
  'Meta sin título';

const MetasCuantitativasComponent: React.FC<MetasCuantitativasProps> = ({
  actividades,
  metas,
  onRegistrarAvance,
  onCrearMeta,
  onAbrirMeta360
}) => {
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [itemParaAvance, setItemParaAvance] = useState<ItemMetaCuantitativa | null>(null);

  // Mapear desde metas_planes si existen registros, o fallback transparente a actividades_personales
  const itemsMetas: ItemMetaCuantitativa[] = React.useMemo(
    () =>
      metas && metas.length > 0
        ? metas.map((m) => ({
            id: m.id,
            esMetaPlan: true,
            nombre: resolverNombreMeta(m),
            categoria_vida: m.categoria_vida,
            meta_macro_nombre: m.descripcion,
            unidad_medida: m.unidad_medida || 'unidades',
            valor_acumulado_actual: Number(m.valor_acumulado_actual) || 0,
            meta_objetivo_total: Math.max(1, Number(m.meta_objetivo_total) || 1),
            nivel_rescate_minimo: Math.max(0, Number(m.nivel_rescate_minimo) || 0),
            targetRef: m
          }))
        : actividades
            .filter(
              (a) =>
                a.tipo_compromiso === 'META' ||
                (a.meta_objetivo_total && Number(a.meta_objetivo_total) > 0)
            )
            .map((a) => ({
              id: a.id,
              esMetaPlan: false,
              nombre: resolverNombreMeta(a),
              categoria_vida: a.categoria_vida,
              meta_macro_nombre: a.meta_macro_nombre,
              unidad_medida: a.unidad_medida || 'unidades',
              valor_acumulado_actual: Number(a.valor_acumulado_actual) || 0,
              meta_objetivo_total: Math.max(1, Number(a.meta_objetivo_total) || 1),
              nivel_rescate_minimo: Math.max(0, Number(a.nivel_rescate_minimo) || 0),
              targetRef: a
            })),
    [metas, actividades]
  );

  const handleSumarAvance = async (item: ItemMetaCuantitativa, incremento: number) => {
    try {
      setLoadingId(item.id);
      if (item.esMetaPlan) {
        // B2 & B1: Actualizar estrictamente db.metas_planes pasando solo el incremento
        await registrarAvanceMetaLocal(item.id, incremento);
      } else {
        // B1: Pasar solo el incremento aditivo a registrarAvanceCuantitativoLocal
        await onRegistrarAvance(item.targetRef as ActividadPersonal, incremento);
      }
    } finally {
      setLoadingId(null);
    }
  };

  const handlePromptAvance = (item: ItemMetaCuantitativa) => {
    setItemParaAvance(item);
  };

  return (
    <div className="portal-surface bg-[#0D1526]/90 p-4 sm:p-5 rounded-xl border border-slate-800/80 flex flex-col justify-between">
      {/* CABECERA WIDGET */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-800/80 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Target className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Monitor de Metas Cuantitativas
            </h3>
            <p className="text-[11px] text-slate-400 font-medium">
              Progreso acumulativo y umbral de rescate mínimo
            </p>
          </div>
        </div>

        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-[#040711]/70 text-emerald-300 border border-slate-800/80 font-mono tabular-nums">
          {itemsMetas.length} en seguimiento
        </span>
      </div>

      {/* LISTA DE METAS CUANTITATIVAS */}
      {itemsMetas.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-slate-900 flex items-center justify-center text-slate-400 mb-2">
            <Target className="w-6 h-6" strokeWidth={1.75} />
          </div>
          <p className="text-xs font-bold text-slate-300">No hay metas cuantitativas activas</p>
          <p className="text-[11px] text-slate-400 max-w-[280px] mt-0.5 mb-3">
            Registra compromisos numéricos con unidades de medida (ej. Leer 500 páginas, Correr 100 km).
          </p>
          {onCrearMeta && (
            <button
              type="button"
              onClick={onCrearMeta}
              className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Crear Meta Cuantitativa</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 flex-1">
          {itemsMetas.map((m) => {
            const actual = Math.max(0, Number(m.valor_acumulado_actual) || 0);
            const total = Math.max(1, Number(m.meta_objetivo_total) || 1);
            const unidad = m.unidad_medida?.trim() || 'unidades';
            const ratio = actual / total;
            const pct = Number.isFinite(ratio) ? Math.min(100, Math.max(0, Math.round(ratio * 100))) : 0;
            const cfg = CATEGORIAS_VIDA_MAP[m.categoria_vida as keyof typeof CATEGORIAS_VIDA_MAP];

            // Porcentaje del nivel de rescate mínimo
            const rescate = Math.max(0, Number(m.nivel_rescate_minimo) || 0);
            const rescateRatio = rescate / total;
            const rescatePct = (rescate > 0 && Number.isFinite(rescateRatio))
              ? Math.min(100, Math.max(0, Math.round(rescateRatio * 100)))
              : null;

            return (
              <div
                key={m.id}
                className="p-3.5 rounded-xl bg-[#040711]/60 border border-slate-800/80 flex flex-col justify-between hover:border-sky-500/40 transition-colors duration-150 group min-h-[145px]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span
                      onClick={() => {
                        if (onAbrirMeta360) onAbrirMeta360(m.id);
                      }}
                      className={`text-xs font-bold text-slate-100 truncate group-hover:text-teal-400 transition-colors ${
                        onAbrirMeta360 ? 'cursor-pointer hover:underline' : ''
                      }`}
                      title="Clic para abrir la Vista Detallada 360°"
                    >
                      {m.nombre}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {onAbrirMeta360 && (
                        <button
                          type="button"
                          onClick={() => onAbrirMeta360(m.id)}
                          className="min-h-[36px] sm:min-h-[24px] px-2 sm:px-1.5 py-0.5 rounded-md bg-sky-950/60 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-800/60 text-[9.5px] font-bold flex items-center gap-1 transition cursor-pointer"
                          title="Abrir Vista Detallada 360°"
                        >
                          <Compass className="w-3 h-3" strokeWidth={1.75} />
                          <span>360°</span>
                        </button>
                      )}
                      {cfg && (
                        <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-md border ${cfg.badgeClase} truncate`}>
                          {cfg.nombre.split(' ')[0]}
                        </span>
                      )}
                    </div>
                  </div>

                  {m.meta_macro_nombre && (
                    <p className="text-[10px] text-slate-400 font-medium truncate mb-2">
                      Macro: {m.meta_macro_nombre}
                    </p>
                  )}

                  {/* Números de progreso */}
                  <div className="flex items-baseline justify-between mb-1.5">
                    <span className="text-sm font-black font-mono tabular-nums text-slate-100">
                      {actual.toLocaleString('es-PE')} <span className="text-[10px] text-slate-400 font-normal">/ {total.toLocaleString('es-PE')} {unidad}</span>
                    </span>
                    <span className="text-xs font-bold font-mono tabular-nums text-teal-400">
                      {pct}%
                    </span>
                  </div>

                  {/* Barra de progreso con indicador de rescate */}
                  <div className="relative w-full bg-slate-800 h-2 rounded-full overflow-hidden mb-1.5">
                    <div
                      className="bg-gradient-to-r from-teal-500 to-emerald-400 h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${pct}%` }}
                    />
                    {rescatePct !== null && rescatePct > 0 && (
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-amber-400 z-10"
                        style={{ left: `${rescatePct}%` }}
                        title={`Nivel de Rescate Mínimo: ${rescate} ${unidad}`}
                      />
                    )}
                  </div>

                  {/* Leyenda de rescate */}
                  {rescate > 0 && (
                    <div className="flex items-center gap-1 text-[9.5px] text-slate-400 font-medium mb-3">
                      <ShieldCheck className="w-3 h-3 text-amber-500 shrink-0" strokeWidth={1.75} />
                      <span>Rescate mínimo: <span className="font-mono font-bold text-amber-400">{rescate} {unidad}</span></span>
                    </div>
                  )}
                </div>

                {/* Acciones rápidas de avance */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/60 mt-1">
                  <span className="text-[10px] text-slate-400">Sumar avance:</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={loadingId === m.id}
                      onClick={() => handleSumarAvance(m, 1)}
                      className="min-h-[36px] sm:min-h-[24px] px-2.5 sm:px-2 py-0.5 rounded-md bg-[#0D1526] border border-slate-800/60 hover:bg-teal-600 hover:border-teal-500 hover:text-white text-slate-300 font-mono text-[10px] font-bold transition cursor-pointer"
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      disabled={loadingId === m.id}
                      onClick={() => handleSumarAvance(m, 5)}
                      className="min-h-[36px] sm:min-h-[24px] px-2.5 sm:px-2 py-0.5 rounded-md bg-[#0D1526] border border-slate-800/60 hover:bg-teal-600 hover:border-teal-500 hover:text-white text-slate-300 font-mono text-[10px] font-bold transition cursor-pointer"
                    >
                      +5
                    </button>
                    <button
                      type="button"
                      disabled={loadingId === m.id}
                      onClick={() => handlePromptAvance(m)}
                      className="min-h-[36px] sm:min-h-[24px] px-2.5 sm:px-2 py-0.5 rounded-md bg-teal-600/20 text-teal-400 hover:bg-teal-600 hover:text-white text-[10px] font-bold transition cursor-pointer flex items-center gap-1"
                    >
                      <span>Otro</span>
                      <ChevronRight className="w-3 h-3" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Declarativo Bento para Avance Cuantitativo (Zero Swal, montado para animación exit) */}
      <ModalRegistroAvanceHabito
        isOpen={Boolean(itemParaAvance)}
        titulo={itemParaAvance?.nombre || 'Meta cuantitativa'}
        unidadMedida={itemParaAvance?.unidad_medida || 'unidades'}
        valorActual={itemParaAvance?.valor_acumulado_actual || 0}
        metaTotal={itemParaAvance?.meta_objetivo_total || 0}
        rescateMinimo={itemParaAvance?.nivel_rescate_minimo || 0}
        onRegistrar={async (cantidad) => {
          if (itemParaAvance) {
            await handleSumarAvance(itemParaAvance, cantidad);
          }
        }}
        onClose={() => setItemParaAvance(null)}
      />
    </div>
  );
};

export const MetasCuantitativas = React.memo(MetasCuantitativasComponent);

