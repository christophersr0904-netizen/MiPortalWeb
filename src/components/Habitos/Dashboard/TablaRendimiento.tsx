import React, { useState, useMemo } from 'react';
import type { ActividadPersonal } from '../../../types';
import { CATEGORIAS_VIDA_MAP, type CategoriaVida } from '../../../types';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import {
  ListFilter,
  Search,
  Flame,
  CheckCircle2,
  Clock,
  Repeat,
  Target
} from 'lucide-react';

interface TablaRendimientoProps {
  actividades: ActividadPersonal[];
}

type OrdenColumna = 'RACHA' | 'NOMBRE' | 'CATEGORIA' | 'FECHA';

function leerTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

export const resolverTituloHabito = (a: unknown): string =>
  leerTextoExtra(a, 'nombre_actividad') ||
  leerTextoExtra(a, 'nombre') ||
  leerTextoExtra(a, 'Nombre_Actividad') ||
  leerTextoExtra(a, 'Nombre') ||
  leerTextoExtra(a, 'titulo') ||
  leerTextoExtra(a, 'Titulo') ||
  leerTextoExtra(a, 'actividad') ||
  leerTextoExtra(a, 'descripcion') ||
  leerTextoExtra(a, 'nombre_tarea_actividad') ||
  'Hábito sin título';

const TablaRendimientoComponent: React.FC<TablaRendimientoProps> = ({ actividades }) => {
  const [busqueda, setBusqueda] = useState('');
  const [filtroCategoria, setFiltroCategoria] = useState<CategoriaVida | 'TODOS'>('TODOS');
  const [orden, setOrden] = useState<OrdenColumna>('RACHA');

  const hoyStr = formatFechaIsoLocal();

  const actividadesFiltradas = useMemo(() => {
    return actividades
      .filter((a) => {
        if (filtroCategoria !== 'TODOS' && a.categoria_vida !== filtroCategoria) return false;
        if (busqueda.trim()) {
          const q = busqueda.trim().toLowerCase();
          const titulo = resolverTituloHabito(a).toLowerCase();
          const meta = String(a.meta_macro_nombre || '').toLowerCase();
          const codigo = String(a.codigo_legado || leerTextoExtra(a, 'codigo')).toLowerCase();
          const desc = leerTextoExtra(a, 'descripcion').toLowerCase();
          if (!titulo.includes(q) && !meta.includes(q) && !codigo.includes(q) && !desc.includes(q)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (orden === 'RACHA') {
          return (b.racha_actual || 0) - (a.racha_actual || 0);
        }
        if (orden === 'NOMBRE') {
          const nomA = resolverTituloHabito(a);
          const nomB = resolverTituloHabito(b);
          return nomA.localeCompare(nomB);
        }
        if (orden === 'CATEGORIA') {
          return (a.categoria_vida || '').localeCompare(b.categoria_vida || '');
        }
        if (orden === 'FECHA') {
          return (a.fecha_programada || '').localeCompare(b.fecha_programada || '');
        }
        return 0;
      });
  }, [actividades, filtroCategoria, busqueda, orden]);

  return (
    <div className="portal-surface bg-[#0D1526]/90 p-4 sm:p-5 rounded-xl border border-slate-800/80 flex flex-col justify-between">
      {/* CABECERA WIDGET Y CONTROLES */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
            <ListFilter className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100">
              Desglose Analítico por Hábito
            </h3>
            <p className="text-[11px] text-slate-400 font-medium">
              Rendimiento individual y estado de racha
            </p>
          </div>
        </div>

        {/* BUSCADOR Y FILTROS RÁPIDOS */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {/* Input de Búsqueda */}
          <div className="relative">
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar hábito..."
              className="w-32 sm:w-40 h-8 pl-8 pr-2.5 rounded-lg border border-slate-800/80 bg-[#040711]/70 text-slate-100 placeholder-slate-400 text-xs focus:outline-none focus:border-sky-500/50 transition"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.75} />
          </div>

          {/* Selector de Categoría */}
          <select
            value={filtroCategoria}
            onChange={(e) => setFiltroCategoria(e.target.value as CategoriaVida | 'TODOS')}
            className="h-8 px-2 rounded-lg border border-slate-800/80 bg-[#040711]/70 text-slate-300 text-xs font-medium focus:outline-none focus:border-sky-500/50 transition cursor-pointer"
          >
            <option value="TODOS">Todas las Dimensiones</option>
            {Object.entries(CATEGORIAS_VIDA_MAP).map(([key, cfg]) => (
              <option key={key} value={key}>
                {cfg.nombre}
              </option>
            ))}
          </select>

          {/* Selector de Orden */}
          <div className="flex items-center gap-1 bg-[#040711]/70 p-0.5 rounded-lg border border-slate-800/80">
            <button
              type="button"
              onClick={() => setOrden('RACHA')}
              className={`h-7 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer ${
                orden === 'RACHA'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              Racha
            </button>
            <button
              type="button"
              onClick={() => setOrden('NOMBRE')}
              className={`h-7 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer ${
                orden === 'NOMBRE'
                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              Nombre
            </button>
          </div>
        </div>
      </div>

      {/* VISTA DE TARJETAS APILADAS MÓVIL (<640px — Cero Scroll Horizontal) */}
      <div className="block sm:hidden space-y-2.5">
        {actividadesFiltradas.length === 0 ? (
          <div className="py-8 px-4 text-center text-slate-400 text-xs rounded-xl bg-[#040711]/60 border border-slate-800/60 space-y-3">
            <p>No se encontraron hábitos con los criterios de búsqueda.</p>
            {(busqueda.trim() !== '' || filtroCategoria !== 'TODOS') && (
              <button
                type="button"
                onClick={() => {
                  setBusqueda('');
                  setFiltroCategoria('TODOS');
                }}
                className="min-h-[40px] px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          actividadesFiltradas.map((a) => {
            const titulo = resolverTituloHabito(a);
            const cfg = a.categoria_vida ? CATEGORIAS_VIDA_MAP[a.categoria_vida] : undefined;
            const racha = a.racha_actual || 0;
            const completadaHoy =
              a.estado === '04_Completado' ||
              a.ultima_fecha_completado === hoyStr ||
              (a.tipo_compromiso === 'HABITUAL' && a.fecha_programada > hoyStr && racha > 0);
            const metaTotal = Number(a.meta_objetivo_total || 0);
            const valorAcum = Number(a.valor_acumulado_actual || 0);
            const pctCumplimiento =
              metaTotal > 0 ? Math.min(100, Math.round((valorAcum / metaTotal) * 100)) : completadaHoy ? 100 : 0;

            return (
              <div
                key={a.id}
                className="bg-[#0D1526] border border-slate-800/40 rounded-xl p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-slate-100 truncate">{titulo}</p>
                    {cfg && (
                      <span
                        className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${cfg.badgeClase}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${cfg.colorBarra}`} />
                        <span>{cfg.nombre.split(' ')[0]}</span>
                      </span>
                    )}
                  </div>
                  {completadaHoy ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold shrink-0">
                      <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                      <span>Cumplido</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/60 text-[10px] font-medium shrink-0">
                      Pendiente
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/50 text-[11px] font-mono tabular-nums text-slate-300">
                  <span className="inline-flex items-center gap-1 font-bold text-amber-400">
                    <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>{racha}d</span>
                  </span>
                  <span className="text-sky-300 font-semibold">{pctCumplimiento}%</span>
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    <Clock className="w-3 h-3" strokeWidth={1.75} />
                    <span>{Number(a.duracion_horas || 0)}h</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* TABLA DE RENDIMIENTO DESKTOP (>=640px) */}
      <div className="hidden sm:block w-full overflow-x-auto rounded-xl bg-[#040711]/60 border border-slate-800/80">
        <table className="w-full text-left border-collapse min-w-[620px]">
          <thead>
            <tr className="border-b border-slate-800/80 text-[10.5px] uppercase font-bold text-slate-400">
              <th className="py-2.5 px-3">Hábito / Compromiso</th>
              <th className="py-2.5 px-3">Dimensión</th>
              <th className="py-2.5 px-3">Tipo</th>
              <th className="py-2.5 px-3 text-center">Racha Actual</th>
              <th className="py-2.5 px-3">Próx. Programación</th>
              <th className="py-2.5 px-3 text-right">Estado Hoy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/40 text-xs">
            {actividadesFiltradas.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400 text-xs">
                  <div className="flex flex-col items-center gap-3">
                    <span>No se encontraron hábitos con los criterios de búsqueda.</span>
                    {(busqueda.trim() !== '' || filtroCategoria !== 'TODOS') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBusqueda('');
                          setFiltroCategoria('TODOS');
                        }}
                        className="min-h-[40px] px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                      >
                        Limpiar filtros
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              actividadesFiltradas.map((a) => {
                const titulo = resolverTituloHabito(a);
                const cfg = a.categoria_vida ? CATEGORIAS_VIDA_MAP[a.categoria_vida] : undefined;
                const racha = a.racha_actual || 0;
                const completadaHoy =
                  a.estado === '04_Completado' ||
                  a.ultima_fecha_completado === hoyStr ||
                  (a.tipo_compromiso === 'HABITUAL' && a.fecha_programada > hoyStr && racha > 0);

                return (
                  <tr
                    key={a.id}
                    className="hover:bg-slate-900/40 transition-colors group"
                  >
                    {/* HÁBITO */}
                    <td className="py-2.5 px-3 min-w-[200px]">
                      <div className="flex flex-col">
                        <span className="font-bold text-slate-200 group-hover:text-emerald-400 transition-colors truncate max-w-[220px]" title={titulo}>
                          {titulo}
                        </span>
                        {a.meta_macro_nombre && (
                          <span className="text-[10px] text-slate-400 truncate max-w-[200px]">
                            {a.meta_macro_nombre}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* DIMENSIÓN */}
                    <td className="py-2.5 px-3 min-w-[120px]">
                      {cfg ? (
                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${cfg.badgeClase}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${cfg.colorBarra}`} />
                          <span>{cfg.nombre.split(' ')[0]}</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10px]">{a.categoria_vida || 'Sin pilar'}</span>
                      )}
                    </td>

                    {/* TIPO */}
                    <td className="py-2.5 px-3 min-w-[90px]">
                      {a.tipo_compromiso === 'HABITUAL' ? (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-sky-400 font-medium">
                          <Repeat className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                          <span>{a.frecuencia_ciclo || 'Diario'}</span>
                        </span>
                      ) : a.tipo_compromiso === 'META' ? (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-teal-400 font-medium">
                          <Target className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                          <span>Meta</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-[10.5px]">Puntual</span>
                      )}
                    </td>

                    {/* RACHA ACTUAL */}
                    <td className="py-2.5 px-3 text-center min-w-[90px]">
                      <div className="inline-flex items-center gap-1 font-mono tabular-nums font-bold text-xs">
                        {racha > 0 ? (
                          <>
                            <Flame className="w-3.5 h-3.5 text-amber-500" strokeWidth={1.75} />
                            <span className="text-amber-500">{racha}d</span>
                          </>
                        ) : (
                          <span className="text-slate-500 text-[11px] font-normal">0d</span>
                        )}
                      </div>
                    </td>

                    {/* PRÓXIMA PROGRAMACIÓN */}
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 min-w-[130px]">
                      <div className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.75} />
                        <span>{a.fecha_programada || 'Sin programar'}</span>
                        {a.hora_inicio && <span className="text-slate-500">({a.hora_inicio})</span>}
                      </div>
                    </td>

                    {/* ESTADO HOY */}
                    <td className="py-2.5 px-3 text-right min-w-[90px]">
                      {completadaHoy ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                          <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} />
                          <span>Cumplido</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700/60 text-[10px] font-medium">
                          <span>Pendiente</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const TablaRendimiento = React.memo(TablaRendimientoComponent);

