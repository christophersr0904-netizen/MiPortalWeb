import React, { useMemo, useState } from 'react';
import type { ActividadPersonal } from '../../../types';
import { Calendar, Flame } from 'lucide-react';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import { triggerHaptic } from '../../../utils/haptics';

interface HeatmapConsistenciaProps {
  actividades: ActividadPersonal[];
}

const DIAS_SEMANA_CORTO = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const HeatmapConsistenciaComponent: React.FC<HeatmapConsistenciaProps> = ({ actividades }) => {
  const [diaInspeccionado, setDiaInspeccionado] = useState<{
    fecha: string;
    count: number;
    esHoy: boolean;
  } | null>(null);

  // Generar la matriz de 16 semanas (112 días) finalizando el próximo domingo
  const { matrizSemanas, conteoFechas } = useMemo(() => {
    const mapaConteo: Record<string, number> = {};
    const hoy = new Date();
    const hoyIso = formatFechaIsoLocal(hoy);

    // 1. Mapear compleciones reales de todas las actividades
    for (const act of actividades) {
      // Fuente A: historial_fechas persistido
      if (Array.isArray(act.historial_fechas)) {
        for (const f of act.historial_fechas) {
          mapaConteo[f] = (mapaConteo[f] || 0) + 1;
        }
      }

      // Fuente B: última fecha completado directa
      if (act.ultima_fecha_completado) {
        if (!mapaConteo[act.ultima_fecha_completado]) {
          mapaConteo[act.ultima_fecha_completado] = 1;
        }
      }

      // Fuente C: Proyección de racha activa hacia atrás desde última fecha completada o hoy
      const racha = act.racha_actual || 0;
      if (racha > 1 && (act.ultima_fecha_completado || act.estado === '04_Completado')) {
        const fechaBaseStr = act.ultima_fecha_completado || act.fecha_programada;
        const [y, m, d] = fechaBaseStr.split('-').map(Number);
        if (y && m && d) {
          const fechaRef = new Date(y, m - 1, d, 12, 0, 0);
          for (let i = 1; i < Math.min(racha, 30); i++) {
            const fechaAnt = new Date(fechaRef);
            fechaAnt.setDate(fechaRef.getDate() - i);
            const iso = formatFechaIsoLocal(fechaAnt);
            // Solo proyectar si no estaba explícitamente ya registrado
            if (!act.historial_fechas || !act.historial_fechas.includes(iso)) {
              mapaConteo[iso] = (mapaConteo[iso] || 0) + 1;
            }
          }
        }
      }
    }

    // 2. Construir matriz de 16 columnas x 7 filas (Lunes a Domingo)
    // Encontrar el último domingo que cierre la semana en curso
    const diaHoySemana = hoy.getDay(); // 0 es Domingo, 1 es Lunes...
    const diasHastaDomingo = diaHoySemana === 0 ? 0 : 7 - diaHoySemana;
    const finSemana = new Date(hoy);
    finSemana.setDate(hoy.getDate() + diasHastaDomingo);

    const totalDias = 16 * 7; // 112 días
    const inicio = new Date(finSemana);
    inicio.setDate(finSemana.getDate() - totalDias + 1);

    const semanas: Array<Array<{ fecha: string; count: number; esHoy: boolean; enFuturo: boolean }>> = [];

    let cursor = new Date(inicio);
    let maxNum = 1;

    for (let w = 0; w < 16; w++) {
      const semanaCol: Array<{ fecha: string; count: number; esHoy: boolean; enFuturo: boolean }> = [];
      for (let d = 0; d < 7; d++) {
        const iso = formatFechaIsoLocal(cursor);
        const count = mapaConteo[iso] || 0;
        if (count > maxNum) maxNum = count;
        const esHoy = iso === hoyIso;
        const enFuturo = iso > hoyIso;

        semanaCol.push({
          fecha: iso,
          count: enFuturo ? 0 : count,
          esHoy,
          enFuturo
        });

        cursor.setDate(cursor.getDate() + 1);
      }
      semanas.push(semanaCol);
    }

    return {
      matrizSemanas: semanas,
      conteoFechas: mapaConteo,
      maxCompletados: maxNum
    };
  }, [actividades]);

  // Obtener clase de intensidad con contraste nítido y anillo Cobalt para HOY (REQ-UX-HABITOS-03)
  const getIntensidadClase = (count: number, enFuturo: boolean, esHoy: boolean) => {
    const hoyRing = esHoy ? ' ring-1 ring-sky-400/70 ring-offset-1 ring-offset-[#040711]' : '';
    if (enFuturo) return 'bg-slate-900/35 border border-slate-800/30 opacity-35';
    if (count === 0) {
      return `bg-slate-900/80 border border-slate-800/70 hover:border-slate-500${hoyRing}`;
    }
    if (count === 1) return `bg-emerald-950/90 border border-emerald-700/70 hover:border-emerald-500${hoyRing}`;
    if (count === 2) return `bg-emerald-800/90 border border-emerald-500/70 hover:border-emerald-400${hoyRing}`;
    if (count === 3) return `bg-emerald-500/85 border border-emerald-400/80 hover:border-emerald-300${hoyRing}`;
    return `bg-sky-400 border border-sky-300 text-slate-950 shadow-xs shadow-sky-500/30${hoyRing}`;
  };

  const formatearFechaTooltip = (fechaIso: string) => {
    const [y, m, d] = fechaIso.split('-').map(Number);
    if (!y || !m || !d) return fechaIso;
    const fecha = new Date(y, m - 1, d, 12, 0, 0);
    return fecha.toLocaleDateString('es-ES', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  };

  const totalCompletadosPeriodo = useMemo(() => {
    return Object.values(conteoFechas).reduce((acc, c) => acc + c, 0);
  }, [conteoFechas]);

  return (
    <div className="portal-surface bg-[#0D1526]/90 p-4 sm:p-5 rounded-xl border border-slate-800/80 flex flex-col justify-between relative overflow-hidden">
      {/* CABECERA WIDGET */}
      <div className="flex items-center justify-between flex-wrap gap-2 pb-3 border-b border-slate-800/80 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
            <Calendar className="w-4 h-4" strokeWidth={1.75} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2 flex-wrap">
              <span>Mapa de Consistencia (Heatmap)</span>
              <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                16 semanas
              </span>
            </h3>
            <p className="text-[11px] text-slate-400 font-medium">
              Trazabilidad continua de hábitos y rutinas completadas
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#040711]/70 border border-slate-800/80 text-slate-200 font-mono tabular-nums flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.75} />
            <span>{totalCompletadosPeriodo} completados</span>
          </span>
        </div>
      </div>

      {/* MATRIZ VISUAL DE CALOR EN SUB-CAJA PROFUNDA (Zero Layout Shifts, Tooltips Nativos O(1)) */}
      <div className="w-full overflow-x-auto p-3 rounded-xl bg-[#040711]/60 border border-slate-800/80 scrollbar-thin scrollbar-thumb-slate-800">
        <div className="min-w-[580px] flex gap-2">
          {/* Etiquetas días de la semana (L, M, X, J, V, S, D) */}
          <div className="flex flex-col gap-1.5 text-[9.5px] font-bold text-slate-500 pt-0.5 select-none shrink-0 w-3">
            {DIAS_SEMANA_CORTO.map((d, i) => (
              <div key={i} className="h-3 flex items-center justify-center">
                {d}
              </div>
            ))}
          </div>

          {/* Columnas de Semanas (16 semanas) */}
          <div className="flex gap-1.5 flex-1">
            {matrizSemanas.map((semana, wIdx) => (
              <div key={wIdx} className="flex flex-col gap-1.5 flex-1">
                {semana.map((dia) => {
                  const seleccionado = diaInspeccionado?.fecha === dia.fecha;
                  return (
                    <button
                      type="button"
                      key={dia.fecha}
                      disabled={dia.enFuturo}
                      onClick={() => {
                        if (dia.enFuturo) return;
                        triggerHaptic('light');
                        setDiaInspeccionado((prev) =>
                          prev?.fecha === dia.fecha
                            ? null
                            : { fecha: dia.fecha, count: dia.count, esHoy: dia.esHoy }
                        );
                      }}
                      aria-label={`${formatearFechaTooltip(dia.fecha)}: ${dia.count} completados`}
                      title={`${formatearFechaTooltip(dia.fecha)}${dia.esHoy ? ' (Hoy)' : ''} · ${
                        dia.count === 0
                          ? 'Sin actividades completadas'
                          : `${dia.count} actividad${dia.count > 1 ? 'es' : ''} completada${dia.count > 1 ? 's' : ''}`
                      }`}
                      className={`h-3 w-full rounded-[3px] transition-[border-color,transform] duration-150 ${
                        dia.enFuturo ? 'cursor-default' : 'cursor-pointer hover:scale-110'
                      } ${
                        seleccionado ? 'ring-2 ring-sky-400 ring-offset-1 ring-offset-[#040711] scale-110' : ''
                      } ${getIntensidadClase(dia.count, dia.enFuturo, dia.esHoy)}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* BARRA TÁCTIL TAP-TO-INSPECT (MÓVIL Y DESKTOP) */}
      {diaInspeccionado && (
        <div
          id="heatmap-dia-inspeccionado"
          className="mt-2.5 px-3 py-2 rounded-xl bg-[#040711]/85 border border-sky-500/30 flex items-center justify-between gap-2 text-xs"
        >
          <span className="font-medium text-slate-200 truncate">
            {formatearFechaTooltip(diaInspeccionado.fecha)}
            {diaInspeccionado.esHoy ? ' (Hoy)' : ''}
          </span>
          <span className="font-mono tabular-nums font-bold text-sky-300 shrink-0">
            {diaInspeccionado.count === 0
              ? '0 check-ins'
              : `${diaInspeccionado.count} check-in${diaInspeccionado.count > 1 ? 's' : ''}`}
          </span>
        </div>
      )}

      {/* LEYENDA INFERIOR DE INTENSIDAD */}
      <div className="flex items-center justify-between pt-3 border-t border-slate-800/80 mt-3 text-[10.5px] text-slate-400 font-medium">
        <span>Menos activo</span>
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-[2.5px] bg-slate-900/80 border border-slate-800/70" title="0 hábitos" />
          <span className="w-2.5 h-2.5 rounded-[2.5px] bg-emerald-950/90 border border-emerald-700/70" title="1 hábito" />
          <span className="w-2.5 h-2.5 rounded-[2.5px] bg-emerald-800/90 border border-emerald-500/70" title="2 hábitos" />
          <span className="w-2.5 h-2.5 rounded-[2.5px] bg-emerald-500/85 border border-emerald-400/80" title="3 hábitos" />
          <span className="w-2.5 h-2.5 rounded-[2.5px] bg-sky-400 border border-sky-300" title="4+ hábitos" />
          <span
            className="w-2.5 h-2.5 rounded-[2.5px] bg-slate-900/80 border border-slate-800/70 ring-1 ring-sky-400/70 ml-1"
            title="Hoy"
          />
        </div>
        <span>Más activo</span>
      </div>
    </div>
  );
};

export const HeatmapConsistencia = React.memo(HeatmapConsistenciaComponent);
