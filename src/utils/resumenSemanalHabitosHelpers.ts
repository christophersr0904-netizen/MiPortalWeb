import type { ActividadPersonal, HabitoLogRecord } from '../types';
import { formatFechaIsoLocal } from './timeFormatters';

export interface HabitoEnRiesgoItem {
  id: string;
  codigo_legado: string;
  nombre: string;
  checkins7d: number;
  rachaActual: number;
  actividad: ActividadPersonal;
}

export interface ResumenSemanalHabitos {
  consistenciaSemanalPct: number;
  totalCheckinsSemana: number;
  habitosEnRiesgo: HabitoEnRiesgoItem[];
  rachaMasFuerte: { nombre: string; racha: number } | null;
  tasaRecuperacionPct: number;
}

function sumarDiasIso(fechaIso: string, deltaDias: number): string {
  const [y, m, d] = fechaIso.split('T')[0].split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDias, 12, 0, 0);
  return formatFechaIsoLocal(dt);
}

/**
 * REQ-HABITOS-05: Calcula métricas semanales accionables para el bloque Hero del Dashboard de Hábitos.
 * Protegido contra división por cero y 100% libre de emojis.
 */
export function calcularResumenSemanalHabitos(
  actividades: ActividadPersonal[],
  logs: HabitoLogRecord[],
  hoyIso: string = formatFechaIsoLocal()
): ResumenSemanalHabitos {
  const soloHoy = hoyIso.split('T')[0];
  const inicio7d = sumarDiasIso(soloHoy, -6);

  // Filtrar hábitos activos (no archivados)
  const actividadesActivas = (actividades || []).filter(
    (a) => a.estado !== '05_Archivado'
  );

  if (actividadesActivas.length === 0) {
    return {
      consistenciaSemanalPct: 0,
      totalCheckinsSemana: 0,
      habitosEnRiesgo: [],
      rachaMasFuerte: null,
      tasaRecuperacionPct: 0
    };
  }

  // Ventana de 7 fechas YYYY-MM-DD (de hoy-6 hasta hoy inclusive)
  const ventana7d: string[] = [];
  for (let i = -6; i <= 0; i++) {
    ventana7d.push(sumarDiasIso(soloHoy, i));
  }
  const setVentana7d = new Set(ventana7d);

  // Indexar logs completados por habito_id dentro de los últimos 7 días
  const diasCompletadosPorHabito = new Map<string, Set<string>>();
  let totalCheckinsSemana = 0;

  for (const log of logs || []) {
    if (!log.completado || !log.fecha_registro) continue;
    const fLog = log.fecha_registro.split('T')[0];
    if (fLog < inicio7d || fLog > soloHoy || !setVentana7d.has(fLog)) continue;

    totalCheckinsSemana += 1;
    const setDias = diasCompletadosPorHabito.get(log.habito_id) || new Set<string>();
    setDias.add(fLog);
    diasCompletadosPorHabito.set(log.habito_id, setDias);
  }

  // Considerar hábitos recurrentes para consistencia y riesgo (fallback a todos los activos si no hay recurrentes)
  const recurrentes = actividadesActivas.filter(
    (a) =>
      a.tipo_compromiso === 'HABITUAL' ||
      (a.frecuencia_ciclo && a.frecuencia_ciclo !== 'NINGUNA')
  );
  const universoConsistencia = recurrentes.length > 0 ? recurrentes : actividadesActivas;

  let diasUnicosCumplidos = 0;
  for (const act of universoConsistencia) {
    diasUnicosCumplidos += diasCompletadosPorHabito.get(act.id)?.size || 0;
  }

  const denominadorSemanal = universoConsistencia.length * 7;
  const consistenciaSemanalPct =
    denominadorSemanal > 0
      ? Math.min(100, Math.round((diasUnicosCumplidos / denominadorSemanal) * 100))
      : 0;

  // Hábitos en riesgo de caída: activos/recurrentes con 0 o 1 check-in en los últimos 7 días
  const candidatosRiesgo: HabitoEnRiesgoItem[] = [];
  for (const act of universoConsistencia) {
    const checkins7d = diasCompletadosPorHabito.get(act.id)?.size || 0;
    if (checkins7d <= 1) {
      candidatosRiesgo.push({
        id: act.id,
        codigo_legado: act.codigo_legado || '',
        nombre: act.nombre_actividad || 'Hábito sin título',
        checkins7d,
        rachaActual: Number(act.racha_actual || 0),
        actividad: act
      });
    }
  }

  candidatosRiesgo.sort((a, b) => {
    if (a.checkins7d !== b.checkins7d) return a.checkins7d - b.checkins7d;
    if (b.rachaActual !== a.rachaActual) return b.rachaActual - a.rachaActual;
    return a.nombre.localeCompare(b.nombre);
  });

  const habitosEnRiesgo = candidatosRiesgo.slice(0, 3);

  // Racha más fuerte
  let rachaMasFuerte: { nombre: string; racha: number } | null = null;
  for (const act of actividadesActivas) {
    const r = Number(act.racha_actual || 0);
    if (r > 0 && (!rachaMasFuerte || r > rachaMasFuerte.racha)) {
      rachaMasFuerte = {
        nombre: act.nombre_actividad || 'Hábito sin título',
        racha: r
      };
    }
  }

  // Tasa de recuperación "Never Miss Twice" en la ventana de 7 días:
  // Oportunidad = un día sin check-in seguido de otro día en la ventana;
  // Recuperación = el día siguiente sí tiene check-in.
  let oportunidadesRecuperacion = 0;
  let recuperacionesLogradas = 0;

  for (const act of universoConsistencia) {
    const setDias = diasCompletadosPorHabito.get(act.id);
    if (!setDias || setDias.size === 0) continue;

    for (let i = 0; i < ventana7d.length - 1; i++) {
      const diaActual = ventana7d[i];
      const diaSiguiente = ventana7d[i + 1];
      if (!setDias.has(diaActual)) {
        oportunidadesRecuperacion += 1;
        if (setDias.has(diaSiguiente)) {
          recuperacionesLogradas += 1;
        }
      }
    }
  }

  const tasaRecuperacionPct =
    oportunidadesRecuperacion > 0
      ? Math.min(100, Math.round((recuperacionesLogradas / oportunidadesRecuperacion) * 100))
      : totalCheckinsSemana > 0
        ? 100
        : 0;

  return {
    consistenciaSemanalPct,
    totalCheckinsSemana,
    habitosEnRiesgo,
    rachaMasFuerte,
    tasaRecuperacionPct
  };
}
