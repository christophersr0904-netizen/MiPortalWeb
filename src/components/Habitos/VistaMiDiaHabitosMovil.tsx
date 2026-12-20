import React, { useMemo, useState } from 'react';
import { CollapsibleMotion } from '../UI/CollapsibleMotion';
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  Moon,
  Sun,
  Sunrise
} from 'lucide-react';
import type { ActividadPersonal } from '../../types';
import { esActividadCompletadaHoy } from '../../services/habitosService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';

export interface ClasificacionMiDiaHabitos {
  manana: ActividadPersonal[];
  tarde: ActividadPersonal[];
  noche: ActividadPersonal[];
  cualquierHora: ActividadPersonal[];
  completadosHoy: ActividadPersonal[];
  total: number;
  completados: number;
  porcentaje: number;
}

function parsearHoraInicioMinutos(horaInicio?: string | null): number | null {
  if (!horaInicio || typeof horaInicio !== 'string') return null;
  const match = horaInicio.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const horas = parseInt(match[1], 10);
  const minutos = parseInt(match[2], 10);
  if (isNaN(horas) || isNaN(minutos) || horas < 0 || horas > 23 || minutos < 0 || minutos > 59) {
    return null;
  }
  return horas * 60 + minutos;
}

/**
 * REQ-HABITOS-04: Clasifica las actividades visibles en 5 franjas mutuamente excluyentes
 * para la vista móvil "Mi Día" (<768px).
 */
export function clasificarHabitosMiDia(
  actividades: ActividadPersonal[],
  hoyIso: string = formatFechaIsoLocal(),
  optimisticCompletados?: Record<string, boolean>
): ClasificacionMiDiaHabitos {
  const manana: ActividadPersonal[] = [];
  const tarde: ActividadPersonal[] = [];
  const noche: ActividadPersonal[] = [];
  const cualquierHora: ActividadPersonal[] = [];
  const completadosHoy: ActividadPersonal[] = [];

  for (const act of actividades) {
    const estadoOptimista = optimisticCompletados?.[act.id];
    const completada =
      typeof estadoOptimista === 'boolean'
        ? estadoOptimista
        : esActividadCompletadaHoy(act, hoyIso);

    if (completada) {
      completadosHoy.push(act);
      continue;
    }

    const minutos = parsearHoraInicioMinutos(act.hora_inicio);
    if (minutos === null) {
      cualquierHora.push(act);
      continue;
    }

    const hora = Math.floor(minutos / 60);
    if (hora >= 5 && hora < 12) {
      manana.push(act);
    } else if (hora >= 12 && hora < 18) {
      tarde.push(act);
    } else {
      // 18:00–23:59 y 00:00–04:59
      noche.push(act);
    }
  }

  const ordenarPorHora = (a: ActividadPersonal, b: ActividadPersonal) => {
    const mA = parsearHoraInicioMinutos(a.hora_inicio) ?? 9999;
    const mB = parsearHoraInicioMinutos(b.hora_inicio) ?? 9999;
    if (mA !== mB) return mA - mB;
    return (a.nombre_actividad || '').localeCompare(b.nombre_actividad || '');
  };

  manana.sort(ordenarPorHora);
  tarde.sort(ordenarPorHora);
  noche.sort(ordenarPorHora);
  cualquierHora.sort((a, b) =>
    (a.nombre_actividad || '').localeCompare(b.nombre_actividad || '')
  );

  const total = actividades.length;
  const completados = completadosHoy.length;
  const porcentaje = total > 0 ? Math.round((completados / total) * 100) : 0;

  return {
    manana,
    tarde,
    noche,
    cualquierHora,
    completadosHoy,
    total,
    completados,
    porcentaje
  };
}

type SeccionMiDiaKey = 'manana' | 'tarde' | 'noche' | 'cualquierHora' | 'completadosHoy';

export interface VistaMiDiaHabitosMovilProps {
  actividades: ActividadPersonal[];
  hoyIso?: string;
  optimisticCompletados?: Record<string, boolean>;
  renderTarjeta: (actividad: ActividadPersonal) => React.ReactNode;
}

export const VistaMiDiaHabitosMovil: React.FC<VistaMiDiaHabitosMovilProps> = ({
  actividades,
  hoyIso,
  optimisticCompletados,
  renderTarjeta
}) => {
  const fechaEfectiva = hoyIso || formatFechaIsoLocal();
  const [abiertas, setAbiertas] = useState<Record<SeccionMiDiaKey, boolean>>({
    manana: true,
    tarde: true,
    noche: true,
    cualquierHora: true,
    completadosHoy: false
  });

  const grupos = useMemo(
    () => clasificarHabitosMiDia(actividades, fechaEfectiva, optimisticCompletados),
    [actividades, fechaEfectiva, optimisticCompletados]
  );

  const toggleSeccion = (key: SeccionMiDiaKey) => {
    triggerHaptic('light');
    setAbiertas((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const secciones: Array<{
    key: SeccionMiDiaKey;
    titulo: string;
    rango: string;
    items: ActividadPersonal[];
    Icono: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    colorIcono: string;
  }> = [
    {
      key: 'manana',
      titulo: 'Mañana',
      rango: '05:00 – 11:59',
      items: grupos.manana,
      Icono: Sunrise,
      colorIcono: 'text-amber-300'
    },
    {
      key: 'tarde',
      titulo: 'Tarde',
      rango: '12:00 – 17:59',
      items: grupos.tarde,
      Icono: Sun,
      colorIcono: 'text-sky-300'
    },
    {
      key: 'noche',
      titulo: 'Noche',
      rango: '18:00 – 04:59',
      items: grupos.noche,
      Icono: Moon,
      colorIcono: 'text-indigo-300'
    },
    {
      key: 'cualquierHora',
      titulo: 'Cualquier Hora',
      rango: 'Flexible',
      items: grupos.cualquierHora,
      Icono: Clock,
      colorIcono: 'text-slate-300'
    },
    {
      key: 'completadosHoy',
      titulo: 'Completados Hoy',
      rango: 'Logrados',
      items: grupos.completadosHoy,
      Icono: CheckCircle2,
      colorIcono: 'text-emerald-400'
    }
  ];

  return (
    <div
      id="vista-mi-dia-habitos-movil"
      className="md:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain pb-24 space-y-3 custom-scrollbar"
    >
      {/* Micro-barra de Progreso Diario */}
      <div className="portal-surface bg-[#0D1526] border border-slate-800/40 rounded-xl px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-slate-300">Progreso de Mi Día</span>
          <span className="font-mono tabular-nums font-bold text-sky-300">
            {grupos.completados}/{grupos.total} · {grupos.porcentaje}%
          </span>
        </div>
        <div className="w-full h-1.5 rounded-full bg-[#040711] overflow-hidden border border-slate-800/60">
          <div
            className={`h-full rounded-full transition-[width] duration-300 ease-out ${
              grupos.porcentaje >= 100 ? 'bg-emerald-400' : 'bg-sky-500'
            }`}
            style={{ width: `${grupos.porcentaje}%` }}
          />
        </div>
      </div>

      {/* Bloques Colapsables por Franja Horaria */}
      {secciones.map(({ key, titulo, rango, items, Icono, colorIcono }) => {
        if (items.length === 0) return null;
        const estaAbierta = abiertas[key];
        return (
          <section
            key={key}
            className="portal-surface bg-[#0D1526]/90 border border-slate-800/40 rounded-xl overflow-hidden"
          >
            <button
              type="button"
              onClick={() => toggleSeccion(key)}
              aria-expanded={estaAbierta}
              className="w-full min-h-[44px] px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Icono className={`w-4 h-4 shrink-0 ${colorIcono}`} strokeWidth={1.75} />
                <span className="text-xs font-bold text-slate-100 truncate">{titulo}</span>
                <span className="text-[10px] font-mono tabular-nums text-slate-500 hidden xs:inline">
                  {rango}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10.5px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full bg-[#040711]/80 border border-slate-800 text-slate-300">
                  {items.length}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform duration-150 ${
                    estaAbierta ? 'rotate-180' : ''
                  }`}
                  strokeWidth={1.75}
                />
              </div>
            </button>

            <CollapsibleMotion isOpen={estaAbierta} id={`franja-habitos-${key}`}>
              <div className="px-2.5 pb-2.5 pt-1 space-y-2 border-t border-slate-800/40">
                {items.map((act) => (
                  <div key={act.id} className="cv-auto">{renderTarjeta(act)}</div>
                ))}
              </div>
            </CollapsibleMotion>
          </section>
        );
      })}
    </div>
  );
};
