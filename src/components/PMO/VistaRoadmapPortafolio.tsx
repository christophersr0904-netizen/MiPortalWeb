import React, { useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Flag,
  Link2,
  ListTodo,
  Network,
  ExternalLink,
  X
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import {
  calcularPosicionEnLineaTiempo,
  combinarTareasDeProyecto
} from '../../utils/multiProyectoHelpers';
import type { CanonicalProyecto } from '../../utils/entityNormalizer';
import type {
  HitoWbsRecord,
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord,
  TareaRecord
} from '../../types';

type HorizonteRoadmap = 'MES' | 'TRIMESTRE' | 'ANIO';

const EMPTY_HITOS: HitoWbsRecord[] = [];
const EMPTY_TAREAS: TareaRecord[] = [];
const EMPTY_RELACIONES: ProyectoRelacionRecord[] = [];
const EMPTY_VINCULOS: TareaProyectoVinculoRecord[] = [];

interface VistaRoadmapPortafolioProps {
  proyectos: CanonicalProyecto[];
  tareasPreloaded?: TareaRecord[];
  onSeleccionarProyecto: (proyectoId: string) => void;
  onAbrirTarea: (tareaId: string) => void;
  onLimpiarFiltros?: () => void;
}

function sumarDiasIso(fechaIso: string, dias: number): string {
  const dt = new Date(`${fechaIso}T00:00:00`);
  dt.setDate(dt.getDate() + dias);
  return formatFechaIsoLocal(dt);
}

function formatearEtiquetaFechaCorta(fechaIso: string): string {
  const dt = new Date(`${fechaIso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return fechaIso;
  return dt.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
}

function obtenerDotSalud(healthRaw?: string): string {
  const lower = String(healthRaw || '').toLowerCase();
  if (lower.includes('rojo') || lower.includes('crit') || lower.includes('bloq')) {
    return 'bg-rose-500';
  }
  if (lower.includes('ambar') || lower.includes('ámbar') || lower.includes('riesgo') || lower.includes('alerta')) {
    return 'bg-amber-400';
  }
  return 'bg-emerald-400';
}

export const VistaRoadmapPortafolio: React.FC<VistaRoadmapPortafolioProps> = ({
  proyectos,
  tareasPreloaded,
  onSeleccionarProyecto,
  onAbrirTarea,
  onLimpiarFiltros
}) => {
  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const [horizonte, setHorizonte] = useState<HorizonteRoadmap>('TRIMESTRE');
  const [fechaAncla, setFechaAncla] = useState<string>(hoyIso);
  const [soloInterrelacionados, setSoloInterrelacionados] = useState(false);
  const [mostrarHitos, setMostrarHitos] = useState(true);
  const [mostrarTareas, setMostrarTareas] = useState(true);
  const [tareaCompartidaActivaId, setTareaCompartidaActivaId] = useState<string | null>(null);

  const usarTareasPreloaded = tareasPreloaded !== undefined;

  const roadmapLive = useLiveQuery(
    async () => {
      const [hitosArr, tareasRaw, relacionesArr, vinculosArr] = await Promise.all([
        db.hitos_wbs ? db.hitos_wbs.toArray() : Promise.resolve(EMPTY_HITOS),
        usarTareasPreloaded
          ? Promise.resolve(EMPTY_TAREAS)
          : db.tareas
            ? db.tareas.toArray()
            : Promise.resolve(EMPTY_TAREAS),
        db.proyectos_relaciones ? db.proyectos_relaciones.toArray() : Promise.resolve(EMPTY_RELACIONES),
        db.tareas_proyectos_vinculos ? db.tareas_proyectos_vinculos.toArray() : Promise.resolve(EMPTY_VINCULOS)
      ]);
      return {
        hitosArr,
        tareasArr: usarTareasPreloaded
          ? EMPTY_TAREAS
          : tareasRaw.filter((t) => t.estado_tarea !== '05_Archivado' && !t.archivado),
        relacionesArr,
        vinculosArr
      };
    },
    [usarTareasPreloaded]
  );

  const todosHitos = roadmapLive?.hitosArr ?? EMPTY_HITOS;
  const todasTareas = useMemo(
    () =>
      tareasPreloaded !== undefined
        ? tareasPreloaded.filter((t) => t.estado_tarea !== '05_Archivado' && !t.archivado)
        : (roadmapLive?.tareasArr ?? EMPTY_TAREAS),
    [tareasPreloaded, roadmapLive?.tareasArr]
  );
  const todasRelaciones = roadmapLive?.relacionesArr ?? EMPTY_RELACIONES;
  const todosVinculosTareas = roadmapLive?.vinculosArr ?? EMPTY_VINCULOS;

  // Calcular ventana temporal [inicioRango, finRango] y marcas de escala
  const { inicioRango, finRango, marcasEscala, pasoDiasNav } = useMemo(() => {
    const diasAntes = horizonte === 'MES' ? 7 : horizonte === 'TRIMESTRE' ? 15 : 45;
    const duracionTotal = horizonte === 'MES' ? 35 : horizonte === 'TRIMESTRE' ? 95 : 365;
    const inicio = sumarDiasIso(fechaAncla, -diasAntes);
    const fin = sumarDiasIso(inicio, duracionTotal);
    const numTicks = horizonte === 'MES' ? 5 : horizonte === 'TRIMESTRE' ? 6 : 6;
    const ticks: Array<{ pct: number; label: string }> = [];
    for (let i = 0; i <= numTicks; i++) {
      const ratio = i / numTicks;
      const fechaTick = sumarDiasIso(inicio, Math.round(duracionTotal * ratio));
      ticks.push({
        pct: Math.round(ratio * 100),
        label: formatearEtiquetaFechaCorta(fechaTick)
      });
    }
    return {
      inicioRango: inicio,
      finRango: fin,
      marcasEscala: ticks,
      pasoDiasNav: horizonte === 'MES' ? 15 : horizonte === 'TRIMESTRE' ? 45 : 90
    };
  }, [horizonte, fechaAncla]);

  const posicionHoyPct = useMemo(() => {
    if (hoyIso < inicioRango || hoyIso > finRango) return null;
    return calcularPosicionEnLineaTiempo(hoyIso, inicioRango, finRango);
  }, [hoyIso, inicioRango, finRango]);

  // Mapa global de tareas compartidas: tarea_id -> Set<proyectoId | proyectoCodigo>
  const proyectosPorTareaCompartida = useMemo(() => {
    const mapa = new Map<string, Set<string>>();
    const tareasPorId = new Map<string, TareaRecord>(todasTareas.map((t) => [t.id, t]));

    for (const v of todosVinculosTareas) {
      const tarea = tareasPorId.get(v.tarea_id);
      if (!tarea) continue;
      const set = mapa.get(v.tarea_id) ?? new Set<string>();
      if (tarea.proyecto_codigo) set.add(tarea.proyecto_codigo.toUpperCase());
      if (tarea.proyecto_id) set.add(tarea.proyecto_id.toUpperCase());
      if (v.proyecto_codigo) set.add(v.proyecto_codigo.toUpperCase());
      if (v.proyecto_id) set.add(v.proyecto_id.toUpperCase());
      mapa.set(v.tarea_id, set);
    }
    return mapa;
  }, [todasTareas, todosVinculosTareas]);

  const mapaProyectosById = useMemo(
    () => new Map<string, CanonicalProyecto>(proyectos.map((p) => [p.id, p])),
    [proyectos]
  );

  // Construir filas enriquecidas para el Roadmap
  const filasRoadmap = useMemo(() => {
    return proyectos
      .map((proy) => {
        const codUpper = String(proy.codigo_legado || '').toUpperCase();
        const idUpper = String(proy.id || '').toUpperCase();

        // Relaciones proyecto <-> proyecto
        const relacionesProy = todasRelaciones.filter(
          (r) => r.proyecto_origen_id === proy.id || r.proyecto_destino_id === proy.id
        );
        const proyectosVinculadosChips = relacionesProy
          .map((r) => {
            const otroId =
              r.proyecto_origen_id === proy.id ? r.proyecto_destino_id : r.proyecto_origen_id;
            const otro = mapaProyectosById.get(otroId);
            return otro
              ? { id: otro.id, codigo: otro.codigo_legado, nombre: otro.nombre }
              : null;
          })
          .filter((v): v is { id: string; codigo: string; nombre: string } => v !== null);

        // Hitos del proyecto
        const hitosProy = todosHitos.filter((h) => {
          const pRef = String(h.proyecto_id || '').toUpperCase();
          return (codUpper && pRef === codUpper) || (idUpper && pRef === idUpper);
        });

        // Tareas propias + compartidas (sin duplicados)
        const tareasPrimarias = todasTareas.filter((t) => {
          const tProy = String(t.proyecto_codigo || t.proyecto_id || '').toUpperCase();
          return (codUpper && tProy === codUpper) || (idUpper && tProy === idUpper);
        });
        const vinculosProy = todosVinculosTareas.filter((v) => {
          const vCod = String(v.proyecto_codigo || '').toUpperCase();
          const vId = String(v.proyecto_id || '').toUpperCase();
          return (codUpper && vCod === codUpper) || (idUpper && vId === idUpper);
        });
        const tareasCombinadas = combinarTareasDeProyecto(
          tareasPrimarias,
          vinculosProy,
          todasTareas
        ).map((item) => {
          const esMulti =
            item.esCompartida || proyectosPorTareaCompartida.has(item.tarea.id);
          return { ...item, esMultiProyecto: esMulti };
        });

        const tieneInterrelacion =
          relacionesProy.length > 0 || tareasCombinadas.some((t) => t.esMultiProyecto);

        const fechaIni = proy.fecha_inicio || hoyIso;
        const fechaFin =
          proy.fecha_fin && proy.fecha_fin >= fechaIni
            ? proy.fecha_fin
            : sumarDiasIso(fechaIni, 30);

        const barStartPct = calcularPosicionEnLineaTiempo(fechaIni, inicioRango, finRango);
        const barEndPct = calcularPosicionEnLineaTiempo(fechaFin, inicioRango, finRango);
        const barWidthPct = Math.max(2, barEndPct - barStartPct);
        const barraVisible = fechaFin >= inicioRango && fechaIni <= finRango;

        return {
          proy,
          codUpper,
          idUpper,
          proyectosVinculadosChips,
          hitosProy,
          tareasCombinadas,
          tieneInterrelacion,
          barStartPct,
          barWidthPct,
          barraVisible
        };
      })
      .filter((fila) => !soloInterrelacionados || fila.tieneInterrelacion);
  }, [
    proyectos,
    todasRelaciones,
    mapaProyectosById,
    todosHitos,
    todasTareas,
    todosVinculosTareas,
    proyectosPorTareaCompartida,
    soloInterrelacionados,
    hoyIso,
    inicioRango,
    finRango
  ]);

  const tareaCompartidaActiva = useMemo(
    () =>
      tareaCompartidaActivaId
        ? todasTareas.find((t) => t.id === tareaCompartidaActivaId) || null
        : null,
    [tareaCompartidaActivaId, todasTareas]
  );

  const clavesProyectosResaltados = useMemo(() => {
    if (!tareaCompartidaActivaId) return new Set<string>();
    return proyectosPorTareaCompartida.get(tareaCompartidaActivaId) ?? new Set<string>();
  }, [tareaCompartidaActivaId, proyectosPorTareaCompartida]);

  return (
    <div id="vista-roadmap-portafolio" className="space-y-4">
      {/* CONTROLES SUPERIORES DEL ROADMAP */}
      <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Horizonte Mes / Trimestre / Año */}
          <div
            role="group"
            aria-label="Horizonte temporal del Roadmap"
            className="inline-flex items-center p-0.5 rounded-xl bg-[#040711] border border-slate-800/70 gap-0.5"
          >
            {(
              [
                { id: 'MES' as const, label: 'Mes' },
                { id: 'TRIMESTRE' as const, label: 'Trimestre' },
                { id: 'ANIO' as const, label: 'Año' }
              ]
            ).map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setHorizonte(h.id)}
                className={`min-h-[36px] px-3 rounded-lg font-bold text-[11px] transition-colors cursor-pointer ${
                  horizonte === h.id
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {h.label}
              </button>
            ))}
          </div>

          {/* Navegación temporal + Hoy */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => setFechaAncla((prev) => sumarDiasIso(prev, -pasoDiasNav))}
              aria-label="Desplazar horizonte hacia atrás"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-[#040711] border border-slate-800/70 text-slate-300 hover:text-sky-300 inline-flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              id="btn-roadmap-hoy"
              onClick={() => setFechaAncla(hoyIso)}
              className="min-h-[36px] px-3 rounded-lg bg-[#040711] border border-slate-800/70 text-sky-300 hover:border-sky-500/40 font-bold text-[11px] cursor-pointer"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => setFechaAncla((prev) => sumarDiasIso(prev, pasoDiasNav))}
              aria-label="Desplazar horizonte hacia adelante"
              className="min-h-[36px] min-w-[36px] rounded-lg bg-[#040711] border border-slate-800/70 text-slate-300 hover:text-sky-300 inline-flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>

          <span className="font-mono tabular-nums text-[11px] text-slate-400 px-2">
            {inicioRango} → {finRango}
          </span>
        </div>

        {/* CAPAS Y FILTRO INTERRELACIONADOS */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="toggle-roadmap-interrelacionados"
            aria-pressed={soloInterrelacionados}
            onClick={() => setSoloInterrelacionados((v) => !v)}
            className={`min-h-[36px] px-3 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              soloInterrelacionados
                ? 'bg-sky-500/20 text-sky-300 border-sky-500/45'
                : 'bg-[#040711] text-slate-400 border-slate-800/70 hover:text-slate-200'
            }`}
          >
            <Network className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Solo interrelacionados</span>
          </button>

          <button
            type="button"
            aria-pressed={mostrarHitos}
            onClick={() => setMostrarHitos((v) => !v)}
            className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              mostrarHitos
                ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                : 'bg-[#040711] text-slate-500 border-slate-800/70'
            }`}
          >
            <Flag className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Hitos WBS</span>
          </button>

          <button
            type="button"
            aria-pressed={mostrarTareas}
            onClick={() => setMostrarTareas((v) => !v)}
            className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              mostrarTareas
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                : 'bg-[#040711] text-slate-500 border-slate-800/70'
            }`}
          >
            <ListTodo className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Tareas</span>
          </button>
        </div>
      </div>

      {/* BANNER ACTIVO AL SELECCIONAR UNA TAREA COMPARTIDA */}
      {tareaCompartidaActiva && (
        <div className="p-3 rounded-xl bg-sky-950/35 border border-sky-400/45 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
            <span className="text-sky-200 font-bold truncate">
              Tarea multi-proyecto resaltada: {tareaCompartidaActiva.codigo_legado} ·{' '}
              {tareaCompartidaActiva.nombre_tarea_actividad}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onAbrirTarea(tareaCompartidaActiva.id)}
              className="min-h-[34px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Abrir Tarea</span>
              <ExternalLink className="w-3 h-3" strokeWidth={2} />
            </button>
            <button
              type="button"
              onClick={() => setTareaCompartidaActivaId(null)}
              aria-label="Limpiar selección de tarea compartida"
              className="min-h-[36px] min-w-[36px] rounded-lg border border-sky-500/35 text-sky-300 hover:bg-sky-500/15 inline-flex items-center justify-center cursor-pointer"
              title="Limpiar selección"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* GRILLA TEMPORAL RESPONSIVA */}
      {filasRoadmap.length === 0 ? (
        <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl p-8 text-center space-y-3">
          <CalendarRange className="w-6 h-6 text-slate-400 mx-auto" strokeWidth={1.75} />
          <p className="text-xs font-bold text-slate-200">
            {soloInterrelacionados
              ? 'No hay proyectos con vínculos o tareas compartidas en el filtro actual'
              : 'No hay proyectos para mostrar en el Roadmap'}
          </p>
          <p className="text-[11px] text-slate-400">
            Vincula proyectos desde la pestaña Gobernanza en Detalle 360° o comparte tareas desde ModalTareaFlow.
          </p>
          {(soloInterrelacionados || onLimpiarFiltros) && (
            <button
              type="button"
              onClick={() => {
                setSoloInterrelacionados(false);
                onLimpiarFiltros?.();
              }}
              className="min-h-[40px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span>Limpiar filtros</span>
            </button>
          )}
        </div>
      ) : (
        <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto custom-scrollbar">
            <div className="min-w-[840px]">
              {/* CABECERA DE ESCALA TEMPORAL */}
              <div className="flex border-b border-slate-800/70 bg-[#0A101D] text-[10px] font-mono tabular-nums text-slate-400">
                <div className="sticky left-0 z-20 bg-[#0A101D] w-[180px] sm:w-[230px] shrink-0 px-3.5 py-2.5 border-r border-slate-800/70 font-sans font-bold uppercase tracking-wider text-slate-300">
                  Proyecto / Vínculos
                </div>
                <div className="flex-1 relative h-9">
                  {marcasEscala.map((m, idx) => (
                    <div
                      key={`${m.pct}-${idx}`}
                      style={{ left: `${m.pct}%` }}
                      className="absolute top-0 bottom-0 flex items-center -translate-x-1/2 first:translate-x-0 last:-translate-x-full px-1"
                    >
                      <span className="whitespace-nowrap">{m.label}</span>
                    </div>
                  ))}
                  {posicionHoyPct !== null && (
                    <div
                      style={{ left: `${posicionHoyPct}%` }}
                      className="absolute top-1 -translate-x-1/2 px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-[9px] font-bold text-sky-300 pointer-events-none"
                    >
                      HOY
                    </div>
                  )}
                </div>
              </div>

              {/* FILAS DE PROYECTOS */}
              <div className="divide-y divide-slate-800/60">
                {filasRoadmap.map((fila) => {
                  const estaResaltado =
                    clavesProyectosResaltados.has(fila.codUpper) ||
                    clavesProyectosResaltados.has(fila.idUpper);

                  const hitosEnRango = mostrarHitos
                    ? fila.hitosProy.filter((h) => {
                        const f = String(h.fecha_limite || '').slice(0, 10);
                        return Boolean(f) && f >= inicioRango && f <= finRango;
                      })
                    : [];

                  const tareasEnRango = mostrarTareas
                    ? fila.tareasCombinadas
                        .filter((item) => {
                          const f = String(item.tarea.fecha_programada || '').slice(0, 10);
                          return Boolean(f) && f >= inicioRango && f <= finRango;
                        })
                        .slice(0, 8)
                    : [];

                  return (
                    <div
                      key={fila.proy.id}
                      className={`flex transition-colors ${
                        estaResaltado ? 'bg-sky-950/30 ring-1 ring-inset ring-sky-400/50' : 'hover:bg-white/[0.015]'
                      }`}
                    >
                      {/* COLUMNA IZQUIERDA STICKY */}
                      <div
                        className={`sticky left-0 z-10 w-[180px] sm:w-[230px] shrink-0 p-3 border-r border-slate-800/70 space-y-1.5 ${
                          estaResaltado ? 'bg-[#0E1E38]' : 'bg-[#0D1526]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSeleccionarProyecto(fila.proy.id)}
                          className="w-full text-left group cursor-pointer space-y-0.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${obtenerDotSalud(
                                fila.proy.health_status
                              )}`}
                            />
                            <span className="font-mono tabular-nums text-[10px] font-bold text-violet-300">
                              {fila.proy.codigo_legado}
                            </span>
                            <span className="font-mono tabular-nums text-[10px] text-slate-400 ml-auto">
                              {fila.proy.avance_pct}%
                            </span>
                          </div>
                          <p className="text-xs font-bold text-slate-100 group-hover:text-sky-300 transition-colors truncate">
                            {fila.proy.nombre}
                          </p>
                        </button>

                        {fila.proyectosVinculadosChips.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {fila.proyectosVinculadosChips.slice(0, 3).map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                onClick={() => onSeleccionarProyecto(chip.id)}
                                title={`Ir a proyecto vinculado ${chip.codigo} · ${chip.nombre}`}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-[9.5px] font-mono tabular-nums text-sky-300 cursor-pointer"
                              >
                                <Link2 className="w-2.5 h-2.5 shrink-0" strokeWidth={1.75} />
                                <span>{chip.codigo}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* CARRIL TEMPORAL DERECHO */}
                      <div className="flex-1 relative py-3 px-2 min-h-[84px] flex flex-col justify-center gap-2">
                        {/* Guías verticales de escala */}
                        {marcasEscala.map((m, idx) => (
                          <div
                            key={`grid-${m.pct}-${idx}`}
                            style={{ left: `${m.pct}%` }}
                            className="absolute top-0 bottom-0 w-px bg-slate-800/45 pointer-events-none"
                          />
                        ))}

                        {/* Línea vertical de HOY */}
                        {posicionHoyPct !== null && (
                          <div
                            style={{ left: `${posicionHoyPct}%` }}
                            className="absolute top-0 bottom-0 w-[1.5px] bg-sky-400/75 z-10 pointer-events-none"
                          />
                        )}

                        {/* Pista 1: Barra temporal del proyecto + Hitos WBS */}
                        <div className="relative h-6 w-full">
                          {fila.barraVisible && (
                            <button
                              type="button"
                              onClick={() => onSeleccionarProyecto(fila.proy.id)}
                              style={{
                                left: `${fila.barStartPct}%`,
                                width: `${fila.barWidthPct}%`
                              }}
                              title={`${fila.proy.nombre} (${fila.proy.fecha_inicio || '-'} → ${fila.proy.fecha_fin || '-'})`}
                              className="absolute top-1 h-4 rounded-full bg-slate-800/90 border border-slate-700/80 overflow-hidden cursor-pointer hover:border-sky-400/60 transition-colors"
                            >
                              <div
                                className="h-full bg-gradient-to-r from-sky-600/80 to-sky-400/80"
                                style={{ width: `${Math.min(100, Math.max(4, fila.proy.avance_pct))}%` }}
                              />
                            </button>
                          )}

                          {/* Hitos WBS en su fecha_limite */}
                          {hitosEnRango.map((h) => {
                            const pos = calcularPosicionEnLineaTiempo(
                              h.fecha_limite,
                              inicioRango,
                              finRango
                            );
                            const esComp =
                              String(h.estado || '').toLowerCase().includes('complet') ||
                              String(h.estado || '').includes('03_');
                            return (
                              <button
                                key={h.id}
                                type="button"
                                onClick={() => onSeleccionarProyecto(fila.proy.id)}
                                style={{ left: `${pos}%` }}
                                title={`Hito: ${h.nombre_elemento} (${h.fecha_limite})`}
                                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rotate-45 rounded-[2px] border z-20 cursor-pointer transition-transform hover:scale-125 ${
                                  esComp
                                    ? 'bg-emerald-400 border-emerald-200'
                                    : 'bg-amber-400 border-amber-200'
                                }`}
                              />
                            );
                          })}
                        </div>

                        {/* Pista 2: Tarjetas compactas de Tareas en su fecha_programada */}
                        {tareasEnRango.length > 0 && (
                          <div className="relative flex flex-wrap gap-1.5 pt-0.5 z-10">
                            {tareasEnRango.map((item) => {
                              const pos = calcularPosicionEnLineaTiempo(
                                item.tarea.fecha_programada,
                                inicioRango,
                                finRango
                              );
                              const esSel = tareaCompartidaActivaId === item.tarea.id;
                              const esComp = item.tarea.estado_tarea === '04_Completado';
                              return (
                                <button
                                  key={`${fila.proy.id}-${item.tarea.id}`}
                                  type="button"
                                  onClick={() => {
                                    if (item.esMultiProyecto) {
                                      setTareaCompartidaActivaId((prev) =>
                                        prev === item.tarea.id ? null : item.tarea.id
                                      );
                                    } else {
                                      onAbrirTarea(item.tarea.id);
                                    }
                                  }}
                                  onDoubleClick={() => onAbrirTarea(item.tarea.id)}
                                  style={{ marginLeft: `${Math.min(60, Math.round(pos * 0.45))}%` }}
                                  title={`${item.tarea.codigo_legado} · ${item.tarea.nombre_tarea_actividad} (${item.tarea.fecha_programada})${
                                    item.esMultiProyecto ? ' · Tarea compartida entre proyectos' : ''
                                  }`}
                                  className={`max-w-[230px] px-2 py-1 rounded-lg border text-[10.5px] inline-flex items-center gap-1.5 transition-colors cursor-pointer truncate ${
                                    item.esMultiProyecto
                                      ? esSel
                                        ? 'border-sky-300 bg-sky-500/30 text-white shadow-sm'
                                        : 'border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                                      : esComp
                                        ? 'border-emerald-500/30 bg-emerald-950/30 text-emerald-300/80 line-through'
                                        : 'border-slate-700/70 bg-[#040711]/90 text-slate-200 hover:border-sky-500/40'
                                  }`}
                                >
                                  {item.esMultiProyecto && (
                                    <Link2 className="w-3 h-3 text-sky-300 shrink-0" strokeWidth={1.75} />
                                  )}
                                  <span className="truncate font-medium">
                                    {item.tarea.nombre_tarea_actividad}
                                  </span>
                                  <span className="font-mono tabular-nums text-[9.5px] opacity-75 shrink-0">
                                    {String(item.tarea.fecha_programada || '').slice(5, 10)}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
