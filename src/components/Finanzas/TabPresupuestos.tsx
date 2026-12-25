/**
 * ============================================================================
 * ARCHIVO: src/components/Finanzas/TabPresupuestos.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F5 / REQ-SYS-001-F8
 * DESCRIPCIÓN: Submódulo memoizado de Gobernanza Presupuestal, Techos de Gasto,
 *              Inversión en Hábitos y Matriz Burn Rate por Proyecto.
 * ============================================================================
 */

import React, { memo, useMemo, useState, useEffect } from 'react';
import { Target, Flame, Building, SlidersHorizontal } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { getProp } from '../../utils/entityNormalizer';
import {
  coincideFechaConPeriodo,
  resolverCostoEjecutadoProyecto,
  convertirAPen,
  type PeriodoFinanzas
} from '../../utils/finanzasHelpers';
import type {
  ActividadPersonal,
  ProyectoRecord,
  GastoRecord,
  IngresoRecord,
  HitoWbsRecord,
  TareaRecord
} from '../../types';

const EMPTY_GASTOS_PRES: GastoRecord[] = [];
const EMPTY_INGRESOS_PRES: IngresoRecord[] = [];
const EMPTY_PRESUPUESTOS_WBS: { hitos: HitoWbsRecord[]; tareas: TareaRecord[] } = {
  hitos: [],
  tareas: []
};
import {
  obtenerTechosConfigurados,
  obtenerTechosConfiguradosAsync,
  EVENT_TECHOS_UPDATED,
  type TechoPresupuestoItem
} from '../Modals/ModalTechosPresupuesto';

export function obtenerEtiquetaPeriodoPresupuesto(periodo: PeriodoFinanzas): string {
  switch (periodo) {
    case 'MES_ACTUAL':
      return 'Mes Actual';
    case 'MES_ANTERIOR':
      return 'Mes Anterior';
    case 'ULTIMOS_3_MESES':
      return 'Últimos 3 Meses';
    case 'ANIO_ACTUAL':
      return 'Año Actual';
    case 'TODOS':
      return 'Todos los Periodos';
    default:
      return 'Mes Actual';
  }
}

export interface TabPresupuestosProps {
  actividadesRaw: ActividadPersonal[];
  proyectosRaw: ProyectoRecord[];
  gastosRaw?: GastoRecord[];
  ingresosRaw?: IngresoRecord[];
  tipoCambioUsd?: number;
  tipoCambioEur?: number;
  periodo?: PeriodoFinanzas;
  onConfigurarTechos: () => void;
}

function leerCampoStr(obj: unknown, ...keys: string[]): string {
  if (!obj || typeof obj !== 'object') return '';
  const rec = obj as Record<string, unknown>;
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return '';
}

function getBurnRateTokens(pct: number): {
  barra: string;
  badge: string;
  progreso: string;
} {
  if (pct > 100) {
    return {
      barra: 'bg-rose-500',
      badge: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
      progreso: 'bg-rose-500'
    };
  }
  if (pct >= 85) {
    return {
      barra: 'bg-amber-500',
      badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
      progreso: 'bg-amber-500'
    };
  }
  return {
    barra: 'bg-emerald-400',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    progreso: 'bg-emerald-400'
  };
}

function coincideCategoria(catPresupuesto: string, catGasto?: string): boolean {
  if (!catGasto) return false;
  const p = catPresupuesto.toLowerCase();
  const g = catGasto.toLowerCase();
  if (p === g) return true;
  if (p.includes('vivienda') && (g.includes('alquiler') || g.includes('servicio'))) return true;
  if (p.includes('alimentación') && (g.includes('aliment') || g.includes('supermercado'))) return true;
  if (p.includes('transporte') && (g.includes('transporte') || g.includes('logística') || g.includes('movilidad'))) return true;
  if (p.includes('materiales') && (g.includes('material') || g.includes('equipo') || g.includes('hardware'))) return true;
  if (p.includes('licencias') && (g.includes('licencia') || g.includes('software'))) return true;
  if (p.includes('educación') && (g.includes('educa') || g.includes('libro') || g.includes('curso'))) return true;
  if (p.includes('salud') && (g.includes('salud') || g.includes('gym') || g.includes('gimnasio') || g.includes('médic'))) return true;
  if (p.includes('ocio') && (g.includes('ocio') || g.includes('restaurante') || g.includes('suscrip'))) return true;
  return p.includes(g) || g.includes(p);
}

const TabPresupuestosComponent: React.FC<TabPresupuestosProps> = ({
  actividadesRaw,
  proyectosRaw,
  gastosRaw = EMPTY_GASTOS_PRES,
  ingresosRaw = EMPTY_INGRESOS_PRES,
  tipoCambioUsd = 3.75,
  tipoCambioEur = 4.10,
  periodo = 'MES_ACTUAL',
  onConfigurarTechos
}) => {
  const [techosConfig, setTechosConfig] = useState<TechoPresupuestoItem[]>(() =>
    obtenerTechosConfigurados()
  );

  useEffect(() => {
    let cancelled = false;
    obtenerTechosConfiguradosAsync()
      .then((t) => {
        if (!cancelled) setTechosConfig(t);
      })
      .catch(() => {});
    const handleUpdated = () => {
      if (!cancelled) setTechosConfig(obtenerTechosConfigurados());
    };
    window.addEventListener(EVENT_TECHOS_UPDATED, handleUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT_TECHOS_UPDATED, handleUpdated);
    };
  }, []);

  // Gastos filtrados por el periodo financiero activo (inmune a UTC)
  const gastosPeriodo = useMemo(() => {
    const hoy = new Date();
    const mesHoy = hoy.getMonth();
    const anioHoy = hoy.getFullYear();
    const mesAnt = mesHoy === 0 ? 11 : mesHoy - 1;
    const anioAnt = mesHoy === 0 ? anioHoy - 1 : anioHoy;
    return (gastosRaw || []).filter((g) =>
      coincideFechaConPeriodo(g.fecha_gasto, periodo, mesHoy, anioHoy, mesAnt, anioAnt)
    );
  }, [gastosRaw, periodo]);

  // Consumo real calculado dinámicamente según el periodo activo
  const categoriasCalculadas = useMemo(() => {
    return techosConfig.map((item) => {
      const consumido = gastosPeriodo
        .filter((g) => coincideCategoria(item.categoria, g.categoria_gasto))
        .reduce((sum, g) => sum + (Number(g.monto_pen) || 0), 0);

      const asignado = item.asignado > 0 ? item.asignado : 1;
      const pct = Math.round((consumido / asignado) * 100);
      return {
        cat: item.categoria,
        asignado: item.asignado,
        consumido,
        pct
      };
    });
  }, [techosConfig, gastosPeriodo]);

  // Presupuesto por Hábito Real: cruza db.gastos del periodo con actividades_personales (cero hardcodeo)
  const habitosPresupuestos = useMemo(() => {
    const gastoPorHabitoRef = new Map<string, number>();
    for (const g of gastosPeriodo) {
      const origen = String(g.tipo_origen || '').toUpperCase();
      const vinc = String(g.id_origen_vinculado || '').trim().toUpperCase();
      if (
        origen === 'ACTIVIDAD' ||
        origen === 'ACTIVIDAD_PERSONAL' ||
        vinc.startsWith('ACT-') ||
        vinc.startsWith('HAB-')
      ) {
        if (vinc) {
          gastoPorHabitoRef.set(vinc, (gastoPorHabitoRef.get(vinc) || 0) + (Number(g.monto_pen) || 0));
        }
      }
    }

    return actividadesRaw
      .map((act) => {
        const idUpper = String(act.id || '').trim().toUpperCase();
        const codUpper = String(act.codigo_legado || '').trim().toUpperCase();
        const costoEstimado = Number(
          act.monto_gasto_asociado ?? getProp(act, 'costo_estimado', 'Costo_Estimado') ?? 0
        );
        const costoReal =
          (idUpper ? gastoPorHabitoRef.get(idUpper) || 0 : 0) +
          (codUpper && codUpper !== idUpper ? gastoPorHabitoRef.get(codUpper) || 0 : 0);
        const pct = costoEstimado > 0 ? Math.round((costoReal / costoEstimado) * 100) : 0;
        return {
          id: act.id,
          nombre: act.nombre_actividad || 'Actividad',
          codigo: act.codigo_legado || 'ACT',
          costoEstimado,
          costoReal,
          pct
        };
      })
      .filter((h) => h.costoEstimado > 0 || h.costoReal > 0)
      .slice(0, 6);
  }, [actividadesRaw, gastosPeriodo]);

  // Suscripción reactiva consolidada a hitos y tareas para imputación relacional (REQ-FINANZAS-13)
  const wbsLive =
    useLiveQuery(
      async () => {
        const [hitos, tareas] = await Promise.all([db.hitos_wbs.toArray(), db.tareas.toArray()]);
        return { hitos, tareas };
      },
      [],
      EMPTY_PRESUPUESTOS_WBS
    ) ?? EMPTY_PRESUPUESTOS_WBS;
  const rawHitosLive = wbsLive.hitos;
  const rawTareasLive = wbsLive.tareas;

  // Mapeos relacionales para imputar gastos a proyectos de forma reactiva
  const { tareasAProyectoMap, hitosAProyectoMap } = useMemo(() => {
    const tMap = new Map<string, string>();
    const hMap = new Map<string, string>();

    rawHitosLive.forEach((h) => {
      const pCod = leerCampoStr(h, 'proyecto_codigo', 'proyecto_id', 'ID_Proyecto').toUpperCase();
      if (pCod) {
        const codLegado = leerCampoStr(h, 'codigo_legado').toUpperCase();
        const idStr = leerCampoStr(h, 'id').toUpperCase();
        const idHitoMay = leerCampoStr(h, 'ID_Hito').toUpperCase();
        const idHitoMin = leerCampoStr(h, 'id_hito').toUpperCase();
        if (codLegado) hMap.set(codLegado, pCod);
        if (idStr) hMap.set(idStr, pCod);
        if (idHitoMay) hMap.set(idHitoMay, pCod);
        if (idHitoMin) hMap.set(idHitoMin, pCod);
      }
    });

    rawTareasLive.forEach((t) => {
      let pCod = leerCampoStr(t, 'proyecto_codigo', 'proyecto_id').toUpperCase();
      if (!pCod) {
        const hCod = leerCampoStr(t, 'hito_codigo', 'id_hito', 'ID_Hito').toUpperCase();
        if (hCod && hMap.has(hCod)) {
          pCod = hMap.get(hCod)!;
        }
      }
      if (pCod) {
        const codLegado = leerCampoStr(t, 'codigo_legado').toUpperCase();
        const idStr = leerCampoStr(t, 'id').toUpperCase();
        const idTareaMay = leerCampoStr(t, 'ID_Tarea').toUpperCase();
        const idTareaMin = leerCampoStr(t, 'id_tarea').toUpperCase();
        if (codLegado) tMap.set(codLegado, pCod);
        if (idStr) tMap.set(idStr, pCod);
        if (idTareaMay) tMap.set(idTareaMay, pCod);
        if (idTareaMin) tMap.set(idTareaMin, pCod);
      }
    });

    return { tareasAProyectoMap: tMap, hitosAProyectoMap: hMap };
  }, [rawHitosLive, rawTareasLive]);

  // Memoización de matriz de proyectos (Burn Rate + Rentabilidad e Ingresos reales vinculados)
  const proyectosBurnRate = useMemo(() => {
    return proyectosRaw.map((p) => {
      const bac = Number(p.presupuesto_tope || 0);
      const { ac, cantidadGastos } = resolverCostoEjecutadoProyecto(p, gastosRaw, tareasAProyectoMap, hitosAProyectoMap);
      const burnRate = bac > 0 ? Math.round((ac / bac) * 100) : 0;
      const remanente = bac > 0 ? Number((bac - ac).toFixed(2)) : 0;

      const pIdUpper = String(p.id || '').trim().toUpperCase();
      const pCodUpper = String(p.codigo_legado || '').trim().toUpperCase();
      let ingresosProyectoPen = 0;

      for (const ing of ingresosRaw) {
        const est = (ing.estado_cobro || '').toUpperCase();
        if (est !== 'COBRADO' && est !== 'REAL') continue;
        const idProy = String(ing.id_proyecto || '').trim().toUpperCase();
        const idOrig = String(ing.id_origen_vinculado || ing.ID_Origen_Vinculado || '').trim().toUpperCase();
        const tipoOrig = String(ing.tipo_origen || '').trim().toUpperCase();
        const coincide =
          (idProy && (idProy === pIdUpper || idProy === pCodUpper)) ||
          (tipoOrig === 'PROYECTO' && idOrig && (idOrig === pIdUpper || idOrig === pCodUpper));
        if (!coincide) continue;
        const montoPen =
          Number.isFinite(Number(ing.monto_pen)) && Number(ing.monto_pen) > 0
            ? Number(ing.monto_pen)
            : convertirAPen(Number(ing.monto_original || 0), ing.moneda_original || 'PEN', tipoCambioUsd, tipoCambioEur);
        ingresosProyectoPen += montoPen;
      }

      ingresosProyectoPen = Number(ingresosProyectoPen.toFixed(2));
      const balanceNeto = Number((ingresosProyectoPen - ac).toFixed(2));
      const roiPct = ac > 0 ? Number((((ingresosProyectoPen - ac) / ac) * 100).toFixed(1)) : ingresosProyectoPen > 0 ? 100 : 0;

      return {
        id: p.id,
        codigo: p.codigo_legado || 'PROY',
        nombre: p.nombre_proyecto || 'Proyecto',
        bac,
        ac,
        burnRate,
        remanente,
        cantidadGastos,
        ingresosProyectoPen,
        balanceNeto,
        roiPct
      };
    });
  }, [proyectosRaw, gastosRaw, ingresosRaw, tareasAProyectoMap, hitosAProyectoMap, tipoCambioUsd, tipoCambioEur]);

  const diasRestantesMes = useMemo(() => {
    const hoy = new Date();
    const ultimoDiaMes = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
    return Math.max(1, ultimoDiaMes - hoy.getDate() + 1);
  }, []);

  return (
    <div id="vista-fin-tab-presupuesto" className="tab-fin-view p-4 md:p-6 space-y-5 flex-1 motion-ios-backdrop">
      {/* HEADER PRESUPUESTOS */}
      <div className="portal-surface p-4 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-100 text-sm flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Techos de Gasto Presupuestal por Categoría</span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Compara la ejecución real de tus gastos versus el límite mensual fijado para evitar sobrecostos.
          </p>
        </div>
        <button
          type="button"
          id="btn-configurar-techos-presupuesto"
          onClick={onConfigurarTechos}
          className="min-h-[44px] sm:min-h-[36px] px-3.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 self-start sm:self-auto cursor-pointer shrink-0"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>Configurar Techos</span>
        </button>
      </div>

      {/* SECCIÓN 4.1: TECHOS DE GASTO POR CATEGORÍA */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider">
            Categorías de Vida & Gastos Corrientes
          </h4>
          <span
            id="label-periodo-presupuesto"
            className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-slate-300"
          >
            {obtenerEtiquetaPeriodoPresupuesto(periodo)}
          </span>
        </div>
        <div id="lista-presupuestos-categorias" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {categoriasCalculadas.map((pItem) => {
            const tokens = getBurnRateTokens(pItem.pct);
            const disponible = pItem.asignado - pItem.consumido;
            const ritmoDiarioPermitido = disponible / diasRestantesMes;

            return (
              <div
                key={pItem.cat}
                className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 pl-5 relative group space-y-2.5 transition-colors duration-200"
              >
                {/* Barra lateral absoluta según burn-rate */}
                <div
                  className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${tokens.barra} pointer-events-none`}
                />

                <div className="flex justify-between items-start gap-2 text-xs">
                  <span className="font-bold text-slate-100 truncate">{pItem.cat}</span>
                  <span className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border shrink-0 ${tokens.badge}`}>
                    {pItem.pct}%
                  </span>
                </div>

                {/* Sub-caja Financiera Interna (Tope vs Gastado vs Disponible + Ritmo Diario) */}
                <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 font-mono tabular-nums space-y-2">
                  <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-[width] duration-500 ease-out ${tokens.progreso}`}
                      style={{ width: `${Math.min(pItem.pct, 100)}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                    <div>
                      <span className="text-[9.5px] font-sans text-slate-400 block">Tope</span>
                      <span className="text-slate-200 font-semibold">S/ {pItem.asignado.toFixed(0)}</span>
                    </div>
                    <div className="text-center">
                      <span className="text-[9.5px] font-sans text-slate-400 block">Gastado</span>
                      <span className="text-slate-100 font-bold">S/ {pItem.consumido.toFixed(2)}</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[9.5px] font-sans text-slate-400 block">Disponible</span>
                      <span className={`font-semibold ${disponible < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        S/ {disponible.toFixed(0)}
                      </span>
                    </div>
                  </div>
                  {periodo === 'MES_ACTUAL' && pItem.asignado > 0 && (
                    <div className="pt-1.5 border-t border-slate-800/70 flex items-center justify-between text-[10.5px]">
                      <span className="font-sans text-slate-400">Ritmo diario</span>
                      {disponible < 0 ? (
                        <span className="text-rose-400 font-bold">
                          Excedido en S/ {Math.abs(disponible).toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-sky-300 font-semibold">
                          Te quedan S/ {ritmoDiarioPermitido.toFixed(2)}/día
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECCIÓN 4.2: PRESUPUESTO POR TIPO DE HÁBITO (INVERSIÓN BIENESTAR & LIFE OS) */}
      <div className="pt-4 border-t border-slate-800/80">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div>
            <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-teal-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Presupuesto por Tipo de Hábito (Inversión Bienestar)</span>
            </h4>
            <p className="text-[11px] text-slate-400">
              Presupuesto Asignado | Gasto Real Ejecutado | Saldo Restante vinculado a actividades personales (ACT-)
            </p>
          </div>
        </div>
        <div id="lista-presupuestos-habitos" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {habitosPresupuestos.length === 0 ? (
            <div className="col-span-full portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-8 px-6 text-center max-w-md mx-auto w-full">
              <Flame className="w-6 h-6 text-slate-400 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
              <div className="text-xs font-semibold text-slate-200 mb-1">
                Sin presupuestos de hábitos vinculados
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                Asigna costo estimado a tus hábitos en el módulo correspondiente para monitorear su inversión.
              </p>
              <button
                type="button"
                onClick={onConfigurarTechos}
                className="min-h-[36px] px-3 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 text-[11px] font-semibold transition cursor-pointer"
              >
                Ajustar Techos Mensuales
              </button>
            </div>
          ) : (
            habitosPresupuestos.map((act) => {
              const tokens = getBurnRateTokens(act.pct);
              const disponible = act.costoEstimado - act.costoReal;

              return (
                <div
                  key={act.id}
                  className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 pl-5 relative group space-y-2.5 transition-colors duration-200"
                >
                  <div
                    className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${tokens.barra} pointer-events-none`}
                  />

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
                        {act.codigo}
                      </span>
                      <span className="font-bold text-slate-100 truncate">
                        {act.nombre}
                      </span>
                    </div>
                    <span className={`text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded border shrink-0 ${tokens.badge}`}>
                      {act.pct}%
                    </span>
                  </div>

                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 font-mono tabular-nums space-y-2">
                    <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ease-out ${tokens.progreso}`}
                        style={{ width: `${Math.min(act.pct, 100)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-1 text-[10px]">
                      <div>
                        <span className="text-[9.5px] font-sans text-slate-400 block">Tope</span>
                        <span className="text-slate-200 font-semibold">S/ {act.costoEstimado.toFixed(0)}</span>
                      </div>
                      <div className="text-center">
                        <span className="text-[9.5px] font-sans text-slate-400 block">Gastado</span>
                        <span className="text-slate-100 font-bold">S/ {act.costoReal.toFixed(2)}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[9.5px] font-sans text-slate-400 block">Disponible</span>
                        <span className={`font-semibold ${disponible < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                          S/ {disponible.toFixed(0)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* SECCIÓN 4.3: MATRIZ DE PRESUPUESTO POR PROYECTO (BURN RATE MATRIX) */}
      <div className="pt-4 border-t border-slate-800/80">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h4 className="font-bold text-xs text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
            <Building className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>Control Presupuestario por Proyecto (Burn Rate Matrix)</span>
          </h4>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            Presupuesto Tope (BAC) vs Costo Real Imputado (AC)
          </span>
        </div>
        <div id="lista-fin-presupuesto-proyectos" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pb-8">
          {proyectosBurnRate.length === 0 ? (
            <div className="col-span-full portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-8 px-6 text-center max-w-md mx-auto w-full">
              <Building className="w-6 h-6 text-slate-400 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
              <div className="text-xs font-semibold text-slate-200 mb-1">
                No hay proyectos registrados
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-3">
                Crea proyectos con presupuesto tope (BAC) para monitorear la tasa de consumo de fondos.
              </p>
              <button
                type="button"
                onClick={onConfigurarTechos}
                className="min-h-[36px] px-3 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 text-[11px] font-semibold transition cursor-pointer"
              >
                Configurar Techos
              </button>
            </div>
          ) : (
            proyectosBurnRate.map((p) => {
              const tokens = getBurnRateTokens(p.burnRate);

              return (
                <div
                  key={p.id}
                  className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-4 pl-5 relative group space-y-3 transition-colors duration-200"
                >
                  <div
                    className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${tokens.barra} pointer-events-none`}
                  />

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
                          {p.codigo}
                        </span>
                        {p.cantidadGastos > 0 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#040711]/70 border border-slate-800/80 text-slate-400 font-mono tabular-nums">
                            {p.cantidadGastos} {p.cantidadGastos === 1 ? 'gasto' : 'gastos'}
                          </span>
                        )}
                      </div>
                      <h5 className="text-xs font-bold text-slate-100 line-clamp-1">{p.nombre}</h5>
                    </div>
                    <span className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded border shrink-0 ${tokens.badge}`}>
                      {p.bac > 0 ? `${p.burnRate}% BAC` : 'Sin tope'}
                    </span>
                  </div>

                  {/* Sub-caja Financiera Interna (Tope BAC vs Gastado AC vs Disponible) */}
                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 font-mono tabular-nums space-y-2">
                    <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-[width] duration-500 ease-out ${tokens.progreso}`}
                        style={{ width: `${Math.min(p.burnRate, 100)}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
                      <div>
                        <span className="text-slate-400 font-sans block text-[9.5px]">Tope (BAC)</span>
                        <strong className="text-slate-200 font-semibold">
                          {p.bac > 0 ? `S/ ${p.bac.toFixed(0)}` : 'Sin tope'}
                        </strong>
                      </div>
                      <div className="text-center">
                        <span className="text-slate-400 font-sans block text-[9.5px]">Gastado (AC)</span>
                        <strong className="text-slate-100 font-bold">S/ {p.ac.toFixed(2)}</strong>
                      </div>
                      <div className="text-right">
                        <span className="text-slate-400 font-sans block text-[9.5px]">Disponible</span>
                        <strong className={p.remanente < 0 ? 'text-rose-400' : 'text-emerald-400'}>
                          {p.bac > 0
                            ? `${p.remanente < 0 ? '-S/ ' : 'S/ '}${Math.abs(p.remanente).toFixed(0)}`
                            : '—'}
                        </strong>
                      </div>
                    </div>

                    {p.ingresosProyectoPen > 0 && (
                      <div className="grid grid-cols-3 gap-1.5 text-[10.5px] pt-2 border-t border-slate-800/70">
                        <div>
                          <span className="text-slate-400 font-sans block text-[9.5px]">Ingresos</span>
                          <strong className="text-emerald-400 font-semibold">
                            S/ {p.ingresosProyectoPen.toFixed(0)}
                          </strong>
                        </div>
                        <div className="text-center">
                          <span className="text-slate-400 font-sans block text-[9.5px]">Balance Neto</span>
                          <strong className={p.balanceNeto >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                            {p.balanceNeto >= 0 ? '+' : '-'}S/ {Math.abs(p.balanceNeto).toFixed(0)}
                          </strong>
                        </div>
                        <div className="text-right">
                          <span className="text-slate-400 font-sans block text-[9.5px]">ROI</span>
                          <strong className={p.roiPct >= 0 ? 'text-sky-300' : 'text-rose-400'}>
                            {p.roiPct >= 0 ? '+' : ''}{p.roiPct}%
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export const TabPresupuestos = memo(TabPresupuestosComponent);

