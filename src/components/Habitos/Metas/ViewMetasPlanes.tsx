import React, { useState, useMemo, useEffect } from 'react';
import { CollapsibleMotion } from '../../UI/CollapsibleMotion';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../db/db';
import {
  Target,
  Plus,
  Layers,
  Activity,
  CheckCircle2,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit3,
  Trash2,
  Flame,
  CheckSquare,
  Square,
  ShieldCheck,
  Compass,
  RotateCcw,
  FolderKanban
} from 'lucide-react';
import {
  deduplicarPorCodigoCanonico,
  deduplicarMetasPlanes,
  deduplicarHitosPlan,
  deduplicarVinculosMeta
} from '../../../utils/entityNormalizer';
import { ModalDetalleMeta360 } from './ModalDetalleMeta360';
import { HistogramaSeguimientoTemporal } from '../HistogramaSeguimientoTemporal';
import {
  CATEGORIAS_VIDA_MAP,
  type CategoriaVida,
  type MetaPlanRecord,
  type HitoPlanRecord,
  type HabitoMetaVinculo,
  type ActividadPersonal,
  type HabitoLogRecord,
  type ProyectoRecord
} from '../../../types';
import {
  conmutarHitoPlanLocal,
  eliminarMetaPlanLocal,
  calcularProgresoBimodal,
  calcularProyeccionMeta,
  resolverEnfoqueMeta,
  calcularRitmoMetaFinita,
  calcularResumenPlanProgresivo,
  type MetaConDetalle
} from '../../../services/metasService';
import { ModalMetaPlanFlow } from '../../Modals/ModalMetaPlanFlow';
import { BadgeNotasVinculadas } from '../../Notas/BadgeNotasVinculadas';
import { useUndoDelete } from '../../../hooks/useUndoDelete';

interface ViewMetasPlanesProps {
  onCrearMeta?: () => void;
  solicitudCrearMetaTick?: number;
}

const EMPTY_METAS_PLAN: MetaPlanRecord[] = [];
const EMPTY_HITOS_PLAN: HitoPlanRecord[] = [];
const EMPTY_VINCULOS_META: HabitoMetaVinculo[] = [];
const EMPTY_ACTIVIDADES_METAS: ActividadPersonal[] = [];
const EMPTY_PROYECTOS_METAS: ProyectoRecord[] = [];
const EMPTY_LOGS_METAS: HabitoLogRecord[] = [];

export const ViewMetasPlanes: React.FC<ViewMetasPlanesProps> = ({ solicitudCrearMetaTick = 0 }) => {
  const { programarEliminacion, estaOculto } = useUndoDelete();
  const [filtroCategoria, setFiltroCategoria] = useState<CategoriaVida | 'TODAS'>('TODAS');
  const [modalFlowAbierto, setModalFlowAbierto] = useState(false);
  const [metaParaEditar, setMetaParaEditar] = useState<MetaPlanRecord | null>(null);
  const [metaSeleccionada360Id, setMetaSeleccionada360Id] = useState<string | null>(null);
  const [hitosExpandidosMap, setHitosExpandidosMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (solicitudCrearMetaTick > 0) {
      setMetaParaEditar(null);
      setModalFlowAbierto(true);
    }
  }, [solicitudCrearMetaTick]);

  // Consulta reactiva consolidada Dexie (1 único useLiveQuery con Promise.all síncrono)
  const metasLiveData = useLiveQuery(
    async () => {
      const [metasArr, hitosArr, vinculosArr, actividadesArr, proyectosArr, logsArr] = await Promise.all([
        db.metas_planes.toArray(),
        db.planes_accion_hitos.toArray(),
        db.habitos_metas_vinculos.toArray(),
        db.actividades_personales.toArray(),
        db.proyectos.toArray(),
        db.habito_cumplimiento_logs.toArray()
      ]);
      return { metasArr, hitosArr, vinculosArr, actividadesArr, proyectosArr, logsArr };
    },
    []
  );

  const rawTodasLasMetas = metasLiveData?.metasArr ?? EMPTY_METAS_PLAN;
  const rawTodosLosHitos = metasLiveData?.hitosArr ?? EMPTY_HITOS_PLAN;
  const rawTodosLosVinculos = metasLiveData?.vinculosArr ?? EMPTY_VINCULOS_META;
  const rawTodasLasActividades = metasLiveData?.actividadesArr ?? EMPTY_ACTIVIDADES_METAS;
  const rawTodosLosProyectos = metasLiveData?.proyectosArr ?? EMPTY_PROYECTOS_METAS;
  const logs = metasLiveData?.logsArr ?? EMPTY_LOGS_METAS;

  const proyectosPorId = useMemo(
    () => new Map<string, ProyectoRecord>(rawTodosLosProyectos.map((p) => [p.id, p])),
    [rawTodosLosProyectos]
  );

  const todasLasMetas = useMemo(() => deduplicarMetasPlanes(rawTodasLasMetas), [rawTodasLasMetas]);
  const todosLosHitos = useMemo(() => deduplicarHitosPlan(rawTodosLosHitos), [rawTodosLosHitos]);
  const todosLosVinculos = useMemo(() => deduplicarVinculosMeta(rawTodosLosVinculos), [rawTodosLosVinculos]);
  const todasLasActividades = useMemo(() => deduplicarPorCodigoCanonico(rawTodasLasActividades), [rawTodasLasActividades]);

  // Mapeo en memoria O(1) de logs por habito_id
  const logsPorHabito = useMemo(() => {
    const map = new Map<string, HabitoLogRecord[]>();
    for (const l of logs) {
      if (!map.has(l.habito_id)) {
        map.set(l.habito_id, []);
      }
      map.get(l.habito_id)!.push(l);
    }
    return map;
  }, [logs]);

  // Consolidación en memoria O(N) con cálculo de progreso bimodal
  const metasDetalladas: MetaConDetalle[] = useMemo(() => {
    const mapAct = new Map<string, ActividadPersonal>(todasLasActividades.map((a) => [a.id, a]));
    const mapHitos = new Map<string, HitoPlanRecord[]>();
    for (const h of todosLosHitos) {
      if (!mapHitos.has(h.meta_id)) mapHitos.set(h.meta_id, []);
      mapHitos.get(h.meta_id)!.push(h);
    }

    const mapVin = new Map<string, (HabitoMetaVinculo & { habito?: ActividadPersonal })[]>();
    for (const v of todosLosVinculos) {
      if (!mapVin.has(v.meta_id)) mapVin.set(v.meta_id, []);
      mapVin.get(v.meta_id)!.push({
        ...v,
        habito: mapAct.get(v.habito_id)
      });
    }

    return todasLasMetas
      .filter((m) => !estaOculto(m.id))
      .map((m) => {
        const hitosMeta = (mapHitos.get(m.id) || []).sort(
          (a, b) => (a.orden_secuencia || 0) - (b.orden_secuencia || 0)
        );
        const vinculosMeta = mapVin.get(m.id) || [];
        const calculo = calcularProgresoBimodal(m, hitosMeta, vinculosMeta);

        return {
          ...m,
          hitos: hitosMeta,
          vinculos: vinculosMeta,
          ...calculo
        };
      });
  }, [todasLasMetas, todosLosHitos, todosLosVinculos, todasLasActividades, estaOculto]);

  // Filtrado reactivo por categoría
  const metasFiltradas = useMemo(() => {
    if (filtroCategoria === 'TODAS') return metasDetalladas;
    return metasDetalladas.filter((m) => m.categoria_vida === filtroCategoria);
  }, [metasDetalladas, filtroCategoria]);

  // KPIs Bento Globales
  const kpis = useMemo(() => {
    const totalMetas = metasDetalladas.length;
    let totalHitos = 0;
    let hitosCumplidos = 0;
    let sumaProgreso = 0;
    let vinculosActivos = 0;

    for (const m of metasDetalladas) {
      totalHitos += m.hitos.length;
      hitosCumplidos += m.hitos.filter((h) => h.completado).length;
      sumaProgreso += m.progresoGlobalPct;
      vinculosActivos += m.vinculos.length;
    }

    const avancePromedio = totalMetas > 0 ? Math.round(sumaProgreso / totalMetas) : 0;
    const hitosPct = totalHitos > 0 ? Math.round((hitosCumplidos / totalHitos) * 100) : 0;

    return {
      totalMetas,
      totalHitos,
      hitosCumplidos,
      hitosPct,
      avancePromedio,
      vinculosActivos
    };
  }, [metasDetalladas]);

  // Diccionario O(1) de conteo de metas por categoría para filtros rápidos
  const conteoMetasPorCategoria = useMemo(() => {
    const mapa: Record<string, number> = {};
    for (const m of metasDetalladas) {
      mapa[m.categoria_vida] = (mapa[m.categoria_vida] || 0) + 1;
    }
    return mapa;
  }, [metasDetalladas]);

  const toggleExpandirHitos = (metaId: string) => {
    setHitosExpandidosMap((prev) => ({
      ...prev,
      [metaId]: !prev[metaId]
    }));
  };

  const handleToggleHito = async (hito: HitoPlanRecord) => {
    try {
      await conmutarHitoPlanLocal(hito.id, !hito.completado);
    } catch (e) {
      console.error('Error al conmutar hito:', import.meta.env.DEV ? e : (e instanceof Error ? e.message : 'Error interno'));
    }
  };

  const handleEditarMeta = (meta: MetaPlanRecord) => {
    setMetaParaEditar(meta);
    setModalFlowAbierto(true);
  };

  const handleEliminarMeta = async (meta: MetaPlanRecord) => {
    programarEliminacion({
      tabla: 'metas_planes',
      id: meta.id,
      etiqueta: meta.nombre_meta,
      tipo: 'META',
      commit: async () => {
        await eliminarMetaPlanLocal(meta.id);
      }
    });
  };

  return (
    <div
      id="view-metas-planes-container"
      className="flex-1 flex flex-col min-h-0 overflow-y-auto overscroll-contain p-4 lg:p-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 bg-[#040711] transition-colors duration-200 space-y-4 lg:space-y-5 scrollbar-thin scrollbar-thumb-slate-800"
    >
      {/* 1. HERO BENTO CARDS DE MÉTRICAS GLOBALES */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
        {/* Card 1: Total Metas */}
        <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Metas Estratégicas</span>
            <div className="w-8 h-8 rounded-xl bg-teal-950/60 flex items-center justify-center text-teal-500">
              <Target className="w-4 h-4" strokeWidth={1.75} />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black font-mono tabular-nums text-white">
              {kpis.totalMetas}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Objetivos macro activos
            </p>
          </div>
        </div>

        {/* Card 2: Hitos Cumplidos */}
        <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Hitos de Plan</span>
            <div className="w-8 h-8 rounded-xl bg-sky-950/60 flex items-center justify-center text-sky-400">
              <Layers className="w-4 h-4" strokeWidth={1.75} />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black font-mono tabular-nums text-white">
              {kpis.hitosCumplidos} <span className="text-sm font-normal text-slate-400">/ {kpis.totalHitos}</span>
            </div>
            <p className="text-[11px] text-sky-400 font-semibold font-mono tabular-nums mt-0.5">
              {kpis.hitosPct}% completitud procedural
            </p>
          </div>
        </div>

        {/* Card 3: Avance Global Bimodal */}
        <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Avance Global</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-950/60 flex items-center justify-center text-emerald-400">
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black font-mono tabular-nums text-emerald-400">
              {kpis.avancePromedio}%
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Promedio bimodal consolidado
            </p>
          </div>
        </div>

        {/* Card 4: Hábitos Motores */}
        <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider">Hábitos Motores</span>
            <div className="w-8 h-8 rounded-xl bg-amber-950/60 flex items-center justify-center text-amber-400">
              <Activity className="w-4 h-4" strokeWidth={1.75} />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black font-mono tabular-nums text-white">
              {kpis.vinculosActivos}
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Vínculos N:M con consistencia
            </p>
          </div>
        </div>
      </div>

      {/* 1.5. HISTOGRAMA TEMPORAL DE SEGUIMIENTO POR META Y UNIDAD DE MEDIDA */}
      <HistogramaSeguimientoTemporal
        metasDisponibles={todasLasMetas}
        actividades={todasLasActividades}
        vinculos={todosLosVinculos}
        logs={logs}
        onAbrirMeta360={(m) => setMetaSeleccionada360Id(m.id)}
      />

      {/* 2. BARRA DE CONTROL, FILTROS GHOST Y ACCIÓN PRIMARIA */}
      <div className="portal-surface p-3 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {/* Filtros por Categoría de Vida (Ghost Controls) */}
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-none py-0.5">
          <button
            type="button"
            onClick={() => setFiltroCategoria('TODAS')}
            className={`h-9 text-xs transition-colors px-3 rounded-lg cursor-pointer inline-flex items-center ${filtroCategoria === 'TODAS'
                ? 'text-sky-300 font-semibold bg-sky-950/40 border border-sky-500/40'
                : 'text-slate-400 font-medium hover:text-sky-300 border border-transparent'
              }`}
          >
            Todas ({metasDetalladas.length})
          </button>

          {(Object.keys(CATEGORIAS_VIDA_MAP) as CategoriaVida[]).map((catKey) => {
            const cfg = CATEGORIAS_VIDA_MAP[catKey];
            const activa = filtroCategoria === catKey;
            const count = conteoMetasPorCategoria[catKey] || 0;
            if (count === 0 && !activa) return null;

            return (
              <button
                key={catKey}
                type="button"
                onClick={() => setFiltroCategoria(catKey)}
                className={`h-9 text-xs transition-colors px-3 rounded-lg cursor-pointer flex items-center gap-1.5 shrink-0 ${activa
                    ? 'text-sky-300 font-semibold bg-sky-950/40 border border-sky-500/40'
                    : 'text-slate-400 font-medium hover:text-sky-300 border border-transparent'
                  }`}
              >
                <span>{cfg.nombre.split(' ')[0]}</span>
                <span className="font-mono tabular-nums text-[10px] text-slate-500">({count})</span>
              </button>
            );
          })}
        </div>

        {/* Botón Primario: Nueva Meta */}
        <button
          type="button"
          onClick={() => {
            setMetaParaEditar(null);
            setModalFlowAbierto(true);
          }}
          className="h-10 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" strokeWidth={1.75} />
          <span>Nueva Meta & Plan</span>
        </button>
      </div>

      {/* 3. GRID DE TARJETAS DE METAS ESTRATÉGICAS */}
      {metasFiltradas.length === 0 ? (
        <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full my-4">
          <Target className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
          <h4 className="text-sm font-semibold text-slate-200 mb-1">
            {filtroCategoria !== 'TODAS'
              ? 'Sin metas en esta categoría'
              : 'No hay metas ni planes configurados'}
          </h4>
          <p className="text-xs text-slate-400 leading-relaxed mb-4">
            {filtroCategoria !== 'TODAS'
              ? 'No se encontraron metas bajo el pilar seleccionado. Limpia el filtro para ver todas tus metas.'
              : 'Crea una meta bimodal para articular objetivos cuantitativos con hitos secuenciales y hábitos motores de vida.'}
          </p>
          {filtroCategoria !== 'TODAS' ? (
            <button
              type="button"
              onClick={() => setFiltroCategoria('TODAS')}
              className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Limpiar filtros</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMetaParaEditar(null);
                setModalFlowAbierto(true);
              }}
              className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              <span>Nueva Meta</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {metasFiltradas.map((meta) => {
            const cfg = CATEGORIAS_VIDA_MAP[meta.categoria_vida];
            const expandido = Boolean(hitosExpandidosMap[meta.id]);
            const totalHitos = meta.hitos.length;
            const hitosHechos = meta.hitos.filter((h) => h.completado).length;

            const habitosIds = meta.vinculos.map((v) => v.habito_id);
            const logsMeta: HabitoLogRecord[] = [];
            for (const id of habitosIds) {
              const list = logsPorHabito.get(id);
              if (list) logsMeta.push(...list);
            }
            const proyeccion = calcularProyeccionMeta(meta, logsMeta, meta.hitos);
            const enfoque = resolverEnfoqueMeta(meta);
            const esPlanProgresivo = enfoque === 'PLAN_PROGRESIVO';
            const ritmoFinito = calcularRitmoMetaFinita(meta);
            const resumenPlan = calcularResumenPlanProgresivo(meta, meta.hitos, meta.vinculos.length);
            const proximoHitoPendiente = meta.hitos.find((h) => !h.completado) ?? null;
            const proyectoVinculado = meta.proyecto_id ? proyectosPorId.get(meta.proyecto_id) : undefined;

            const barraLateralMeta =
              proyeccion.estadoSalud === 'CRITICO'
                ? 'bg-rose-500'
                : proyeccion.estadoSalud === 'RIESGO'
                  ? 'bg-amber-500'
                  : proyeccion.estadoSalud === 'ADELANTADO' || meta.estado === '03_Logrado'
                    ? 'bg-emerald-400'
                    : cfg?.colorBarra || 'bg-sky-500';

            return (
              <div
                key={meta.id}
                className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 pl-4 relative group transition-colors duration-200 flex flex-col justify-between"
              >
                {/* Barra lateral absoluta según estado/categoría (ADN TarjetaProyecto) */}
                <div
                  className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraLateralMeta} pointer-events-none`}
                />

                <div>
                  {/* Encabezado de la Tarjeta */}
                  <div className="flex items-start justify-between gap-2.5 mb-2">
                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                      {/* Badge Dual Cobalt: META vs PLAN */}
                      <span
                        className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md border inline-flex items-center gap-1 shrink-0 ${
                          esPlanProgresivo
                            ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35'
                            : 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                        }`}
                      >
                        {esPlanProgresivo ? (
                          <Layers className="w-3 h-3" strokeWidth={1.75} />
                        ) : (
                          <Target className="w-3 h-3" strokeWidth={1.75} />
                        )}
                        <span>{esPlanProgresivo ? 'PLAN' : 'META'}</span>
                      </span>
                      {/* Código en pill violeta canónica */}
                      {meta.codigo_legado && (
                        <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
                          {meta.codigo_legado}
                        </span>
                      )}
                      {proyectoVinculado && (
                        <span
                          className="text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-300 border border-sky-500/30 inline-flex items-center gap-1 shrink-0"
                          title={`Proyecto vinculado: ${proyectoVinculado.nombre_proyecto}`}
                        >
                          <FolderKanban className="w-3 h-3" strokeWidth={1.75} />
                          <span>{proyectoVinculado.codigo_legado}</span>
                        </span>
                      )}
                      {cfg && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${cfg.badgeClase}`}>
                          {cfg.nombre}
                        </span>
                      )}
                      <span className="text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-[#040711]/70 text-slate-300 border border-slate-800/80">
                        {meta.estado.replace(/^\d+_/, '').replace(/_/g, ' ')}
                      </span>
                      {/* Badge de Proyección y Velocidad Real */}
                      <span
                        className={`text-[10px] font-semibold font-mono tabular-nums px-2 py-0.5 rounded-md border flex items-center gap-1 ${proyeccion.estadoSalud === 'ADELANTADO'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : proyeccion.estadoSalud === 'A_TIEMPO'
                              ? 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                              : proyeccion.estadoSalud === 'RIESGO'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                : proyeccion.estadoSalud === 'CRITICO'
                                  ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                  : 'bg-[#040711]/70 text-slate-400 border-slate-800/80'
                          }`}
                        title={`Ritmo: ${proyeccion.velocidadDiaria.toFixed(1)} ${meta.unidad_medida || 'unid'}/día · Proyectado: ${proyeccion.fechaProyectada || 'Indeterminado'}`}
                      >
                        {proyeccion.mensajeBadge}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {/* Acciones Secundarias: hover puro desktop, accesibles en móvil */}
                      <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
                        <button
                          type="button"
                          onClick={() => handleEditarMeta(meta)}
                          className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-sky-300 p-1.5 rounded-lg hover:bg-slate-800/70 transition cursor-pointer"
                          title="Editar Meta & Plan"
                          aria-label="Editar Meta"
                        >
                          <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminarMeta(meta)}
                          className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-rose-400 p-1.5 rounded-lg hover:bg-rose-500/10 transition cursor-pointer"
                          title="Eliminar Meta"
                          aria-label="Eliminar Meta"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setMetaSeleccionada360Id(meta.id)}
                        className="min-h-[36px] sm:min-h-0 sm:h-7 px-2.5 sm:px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[10.5px] font-mono tabular-nums font-bold flex items-center gap-1 transition cursor-pointer"
                        title="Abrir Vista Detallada 360° de la Meta y Plan"
                      >
                        <Compass className="w-3 h-3" strokeWidth={1.75} />
                        <span>360°</span>
                      </button>
                    </div>
                  </div>

                  {/* Título y Descripción */}
                  <h4
                    role="button"
                    tabIndex={0}
                    onClick={() => setMetaSeleccionada360Id(meta.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setMetaSeleccionada360Id(meta.id);
                      }
                    }}
                    className="text-sm font-bold text-slate-100 group-hover:text-sky-300 transition-colors mb-1 cursor-pointer break-words"
                    title="Clic para abrir la Vista Detallada 360°"
                  >
                    {meta.nombre_meta}
                  </h4>
                  {meta.descripcion && (
                    <p className="text-xs text-slate-400 line-clamp-2 mb-3 leading-relaxed">
                      {meta.descripcion}
                    </p>
                  )}

                  {/* Bloque Principal de Primer Pantallazo: META_FINITA vs PLAN_PROGRESIVO */}
                  {esPlanProgresivo ? (
                    <div className="p-3 rounded-xl bg-[#040711]/60 border border-indigo-500/25 mb-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.75} />
                          <span>Plan Progresivo · Nivel <span className="font-mono tabular-nums">{resumenPlan.nivelActual}</span></span>
                        </span>
                        <span className="text-xs font-bold font-mono tabular-nums text-slate-200 px-2 py-0.5 rounded-md bg-indigo-500/15 border border-indigo-500/30">
                          Hitos {resumenPlan.hitosCompletados}/{resumenPlan.hitosTotal}
                        </span>
                      </div>

                      <div className="flex items-center justify-between flex-wrap gap-2 text-[11px] font-mono tabular-nums text-slate-300">
                        <span className="inline-flex items-center gap-1.5 text-emerald-300">
                          <Activity className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                          <span>{resumenPlan.habitosMotoresActivos} hábitos motores</span>
                        </span>
                        {resumenPlan.acumuladoContinuo > 0 && (
                          <span className="text-slate-300">
                            Acumulado: <strong className="text-white">{resumenPlan.acumuladoContinuo.toLocaleString('es-PE')} {meta.unidad_medida || 'u'}</strong>
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-[#040711]/60 border border-slate-800/80 mb-3.5">
                      <div className="flex items-baseline justify-between mb-1.5">
                        <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                          <Flame className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                          <span>Progreso Bimodal</span>
                        </span>
                        <span className="text-sm font-bold font-mono tabular-nums text-emerald-400">
                          {meta.progresoGlobalPct}%
                        </span>
                      </div>

                      <div className="w-full bg-slate-800/70 h-2 rounded-full overflow-hidden mb-2">
                        <div
                          className={`h-full rounded-full transition-[width] duration-500 ease-out ${meta.progresoGlobalPct >= 80 ? 'bg-emerald-400' : 'bg-sky-500'}`}
                          style={{ width: `${meta.progresoGlobalPct}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between text-[10.5px] text-slate-400 font-mono tabular-nums">
                        <span>Hitos: <strong className="text-slate-200 font-bold">{meta.avanceHitosPct}%</strong> ({meta.peso_hitos_pct}%)</span>
                        <span>Hábitos: <strong className="text-slate-200 font-bold">{meta.avanceHabitosPct}%</strong> ({meta.peso_habitos_pct}%)</span>
                      </div>

                      {/* Píldora de Ritmo Diario Requerido y Proyección */}
                      <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between flex-wrap gap-1.5 text-[10.5px] font-mono tabular-nums">
                        <span className="px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-300 font-semibold">
                          {ritmoFinito.etiquetaRitmo}
                        </span>
                        <span className="text-slate-400">
                          Proy: <strong className="text-slate-200 font-bold">{proyeccion.fechaProyectada || 'Indeterminado'}</strong>
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Acumulado Cuantitativo (META_FINITA) */}
                  {!esPlanProgresivo && meta.meta_objetivo_total > 0 && (
                    <div className="flex items-center justify-between text-xs mb-3 px-2.5 py-1.5 rounded-lg bg-[#040711]/70 border border-slate-800/80 font-mono tabular-nums">
                      <span className="text-slate-400 font-sans font-medium">Volumen acumulado:</span>
                      <span className="text-slate-200 font-bold">
                        {meta.valor_acumulado_actual.toLocaleString('es-PE')} / {meta.meta_objetivo_total.toLocaleString('es-PE')} {meta.unidad_medida}
                      </span>
                    </div>
                  )}

                  {/* Próximo Hito Pendiente con Check 1-Toque */}
                  {proximoHitoPendiente && (
                    <div className="mb-3 px-2.5 py-1.5 rounded-xl bg-[#040711]/75 border border-slate-800/80 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleHito(proximoHitoPendiente);
                          }}
                          className="min-h-[40px] min-w-[40px] -ml-1 rounded-lg flex items-center justify-center text-slate-400 hover:text-emerald-300 hover:bg-emerald-500/10 transition cursor-pointer shrink-0"
                          title={`Completar próximo hito: ${proximoHitoPendiente.titulo_hito}`}
                          aria-label={`Completar próximo hito: ${proximoHitoPendiente.titulo_hito}`}
                        >
                          <Square className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <div className="min-w-0">
                          <span className="block text-[9.5px] font-bold uppercase tracking-wider text-sky-400/90">
                            Próximo hito
                          </span>
                          <span className="block text-xs font-medium text-slate-200 truncate">
                            {proximoHitoPendiente.titulo_hito}
                          </span>
                        </div>
                      </div>
                      {proximoHitoPendiente.fecha_objetivo && (
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                          {proximoHitoPendiente.fecha_objetivo}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Desglose de Hitos del Plan (Acordeón interactivo) */}
                  <div className="border-t border-slate-800/80 pt-2.5">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-expanded={expandido}
                      onClick={() => toggleExpandirHitos(meta.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleExpandirHitos(meta.id);
                        }
                      }}
                      className="flex items-center justify-between py-1.5 min-h-[36px] sm:min-h-0 sm:py-1 cursor-pointer select-none text-xs text-slate-300 hover:text-white"
                    >
                      <span className="font-bold flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                        <span>Hitos del Plan <span className="font-mono tabular-nums text-slate-400">({hitosHechos}/{totalHitos})</span></span>
                      </span>
                      {expandido ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
                      )}
                    </div>

                    {/* Lista desplegable de hitos */}
                    <CollapsibleMotion isOpen={expandido} id={`meta-hitos-${meta.id}`}>
                      <div className="mt-2 space-y-1.5">
                        {meta.hitos.length === 0 ? (
                          <p className="text-[11px] text-slate-500 py-1">Sin hitos registrados para este plan.</p>
                        ) : (
                          meta.hitos.map((h) => (
                            <div
                              key={h.id}
                              className="p-2 rounded-lg bg-[#040711]/70 border border-slate-800/80 flex items-center justify-between gap-2 hover:border-slate-700 transition"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHito(h)}
                                  aria-label={h.completado ? `Desmarcar hito ${h.titulo_hito}` : `Completar hito ${h.titulo_hito}`}
                                  className={`min-w-[36px] min-h-[36px] -ml-1.5 sm:ml-0 sm:min-w-0 sm:min-h-0 sm:w-4 sm:h-4 rounded-md sm:rounded-sm flex items-center justify-center transition cursor-pointer shrink-0 ${h.completado
                                      ? 'bg-emerald-500/20 sm:bg-emerald-500 text-emerald-300 sm:text-white'
                                      : 'border border-slate-600 text-slate-400 hover:border-sky-400'
                                    }`}
                                >
                                  {h.completado ? (
                                    <CheckSquare className="w-3.5 h-3.5" strokeWidth={2} />
                                  ) : (
                                    <Square className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  )}
                                </button>
                                <span
                                  className={`text-xs truncate ${h.completado ? 'line-through text-slate-500' : 'text-slate-200'
                                    }`}
                                >
                                  {h.titulo_hito}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono tabular-nums shrink-0">
                                {h.fecha_objetivo && (
                                  <span className="flex items-center gap-0.5">
                                    <Calendar className="w-2.5 h-2.5" strokeWidth={1.75} />
                                    {h.fecha_objetivo}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </CollapsibleMotion>
                  </div>

                  {/* Píldoras de Hábitos Motores Vinculados */}
                  {meta.vinculos.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-2.5 mt-2">
                      <span className="text-[11px] font-bold text-slate-400 mb-1.5 flex items-center gap-1">
                        <Activity className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                        <span>Hábitos Motores Vinculados:</span>
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {meta.vinculos.map((v, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-emerald-300 font-mono tabular-nums font-medium"
                          >
                            <ShieldCheck className="w-3 h-3 text-emerald-400 shrink-0" strokeWidth={1.75} />
                            <span className="font-sans">{v.habito?.nombre_actividad || 'Hábito'}</span>
                            <span className="text-[9.5px] text-emerald-400/80">
                              ({v.factor_conversion}x)
                            </span>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer de Tarjeta con Fechas en Sub-Chips, Notas Vinculadas y Acceso Directo a Vista 360° */}
                <div className="pt-3 border-t border-slate-800/80 mt-3 flex items-center justify-between flex-wrap gap-2 text-[10.5px] font-mono tabular-nums">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-slate-400">
                      Inicio: {meta.fecha_inicio || 'Hoy'}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-slate-300">
                      Límite: {meta.fecha_fin || 'Sin límite'}
                    </span>
                    {meta.codigo_legado && (
                      <div onClick={(e) => e.stopPropagation()}>
                        <BadgeNotasVinculadas
                          codigo={meta.codigo_legado}
                          tipo="META"
                          tituloEntidad={meta.nombre_meta}
                        />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setMetaSeleccionada360Id(meta.id)}
                    className="h-8 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-sans font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Vista Detallada 360°</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Meta & Plan Flow (siempre montado para animación exit) */}
      <ModalMetaPlanFlow
        isOpen={modalFlowAbierto}
        onClose={() => {
          setModalFlowAbierto(false);
          setMetaParaEditar(null);
        }}
        metaParaEditar={metaParaEditar}
      />

      {/* Vista Detallada 360° de Meta / Plan (Pantalla Completa) */}
      {metaSeleccionada360Id && (() => {
        const metaActiva360 = metasDetalladas.find((m) => m.id === metaSeleccionada360Id);
        if (!metaActiva360) return null;
        return (
          <ModalDetalleMeta360
            meta={metaActiva360}
            todasLasActividades={todasLasActividades}
            todosLosVinculos={todosLosVinculos}
            logs={logs}
            onClose={() => setMetaSeleccionada360Id(null)}
            onAbrirModalEdicionCompleta={(m) => {
              setMetaSeleccionada360Id(null);
              handleEditarMeta(m);
            }}
          />
        );
      })()}
    </div>
  );
};
