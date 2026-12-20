import { getProp } from '../../utils/entityNormalizer';
import type { DailyScheduleItem } from '../../hooks/useDailySchedule';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IdentificadoresWbsItem {
  codigo: string;
  hito?: string;
  proyecto?: string;
  textoLinea: string;
}

/** Limpia códigos WBS omitiendo UUIDs crudos o etiquetas redundantes. */
function limpiarCodigoWbs(valor: unknown): string {
  const txt = String(valor ?? '').trim();
  if (!txt || UUID_REGEX.test(txt)) return '';
  return txt;
}

/** Extrae jerarquía técnica monoespaciada (TAR-XXX · HIT-XXX · PRO-XXX) desde un item de agenda. */
export function obtenerIdentificadoresWbs(item: DailyScheduleItem): IdentificadoresWbsItem {
  const rawRecord = item.raw as unknown as Record<string, unknown> | undefined;
  const codigo = limpiarCodigoWbs(item.codigoLegado) || item.tipo;
  const hito = limpiarCodigoWbs(
    getProp(rawRecord, 'hito_codigo', 'Hito_Codigo', 'codigo_hito', 'wp_codigo', 'hito_legado')
  );
  const proyectoRaw = limpiarCodigoWbs(
    item.proyectoCodigo ?? getProp(rawRecord, 'proyecto_codigo', 'ID_Proyecto', 'idProyecto')
  );
  const proyecto = proyectoRaw && proyectoRaw !== codigo && proyectoRaw !== hito ? proyectoRaw : '';

  const partes = [codigo];
  if (hito && !partes.includes(hito)) partes.push(hito);
  if (proyecto && !partes.includes(proyecto)) partes.push(proyecto);

  return {
    codigo,
    hito: hito || undefined,
    proyecto: proyecto || undefined,
    textoLinea: partes.join(' · ')
  };
}

/** Selecciona el siguiente item pendiente para alternar el bloque de foco sin repetir el actual si hay alternativas. */
export function resolverSiguienteTareaFoco(
  pendientes: DailyScheduleItem[],
  idActual: string | null
): DailyScheduleItem | null {
  if (!pendientes || pendientes.length === 0) return null;
  if (!idActual) return pendientes[0];
  const idxActual = pendientes.findIndex((i) => i.id === idActual);
  if (idxActual === -1) return pendientes[0];
  return pendientes[(idxActual + 1) % pendientes.length];
}

/** Formatea minutos invertidos en foco con precisión compacta para métricas tabulares. */
export function formatearTiempoInvertido(minutosTotal: number): string {
  const mins = Math.max(0, Math.round(Number(minutosTotal) || 0));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Type-guard puro (0 `any`) para detectar eventos virtuales de corte/pago de Tarjeta de Crédito
 * proyectados en `useDailySchedule` sin respaldo de fila en `db.cuotas`.
 */
export function esEventoTarjetaSintetico(item: DailyScheduleItem | null | undefined): boolean {
  if (!item) return false;
  const rawObj = item.raw as unknown as Record<string, unknown> | undefined;
  if (rawObj && typeof rawObj === 'object') {
    const tipoEv = rawObj.tipoEvento;
    if (tipoEv === 'CORTE_TC' || tipoEv === 'PAGO_TC') return true;
  }
  return typeof item.id === 'string' && (item.id.startsWith('tc-corte-') || item.id.startsWith('tc-pago-'));
}

function esTareaEnProceso(item: DailyScheduleItem): boolean {
  if (item.estadoEntidad === '03_En_Proceso') return true;
  const rawObj = item.raw as unknown as Record<string, unknown> | undefined;
  const estadoRaw = String(getProp(rawObj, 'estado_tarea', 'Estado_Tarea') ?? '');
  return estadoRaw === '03_En_Proceso';
}

function esTareaMav(item: DailyScheduleItem): boolean {
  const rawObj = item.raw as unknown as Record<string, unknown> | undefined;
  return Boolean(rawObj && rawObj.es_mav === true);
}

function rankPrioridadEisenhower(item: DailyScheduleItem): number {
  const rawObj = item.raw as unknown as Record<string, unknown> | undefined;
  const texto = String(
    item.prioridad || getProp(rawObj, 'prioridad_eisenhower', 'Prioridad_Eisenhower', 'prioridad') || ''
  ).toUpperCase();
  if (texto.includes('P1') || texto.includes('ALTA') || texto.includes('HACER_YA')) return 1;
  if (texto.includes('P2') || texto.includes('MEDIA') || texto.includes('PLANIFICAR')) return 2;
  if (texto.includes('P3') || texto.includes('DELEGAR')) return 3;
  if (texto.includes('P4') || texto.includes('BAJA') || texto.includes('ELIMINAR')) return 4;
  return 5;
}

/**
 * Selecciona el Top 3 inteligente del Foco Diario excluyendo completadas y priorizando:
 * 1) 03_En_Proceso → 2) VENCIDO_PASADO → 3) es_mav === true → 4) P1..P4 → 5) horaInicio / fecha.
 */
export function seleccionarTop3FocoDiario(tareas: DailyScheduleItem[]): DailyScheduleItem[] {
  if (!Array.isArray(tareas) || tareas.length === 0) return [];

  return tareas
    .filter((t) => Boolean(t && !t.completado))
    .sort((a, b) => {
      const enProcDiff = Number(esTareaEnProceso(b)) - Number(esTareaEnProceso(a));
      if (enProcDiff !== 0) return enProcDiff;

      const vencDiff =
        Number(b.estadoRitmo === 'VENCIDO_PASADO') - Number(a.estadoRitmo === 'VENCIDO_PASADO');
      if (vencDiff !== 0) return vencDiff;

      const mavDiff = Number(esTareaMav(b)) - Number(esTareaMav(a));
      if (mavDiff !== 0) return mavDiff;

      const prioDiff = rankPrioridadEisenhower(a) - rankPrioridadEisenhower(b);
      if (prioDiff !== 0) return prioDiff;

      const horaDiff = (a.horaInicio || '23:59').localeCompare(b.horaInicio || '23:59');
      if (horaDiff !== 0) return horaDiff;

      return (a.fecha || '').localeCompare(b.fecha || '');
    })
    .slice(0, 3);
}

const HORA_HH_MM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Calcula un rango horario seguro `{ horaInicio, horaFin }` para ítems financieros,
 * respetando `hora_inicio` si es `HH:MM` válida o cayendo al `fallbackInicio`.
 */
export function calcularRangoHoraFinanciera(
  horaInicioRaw: string | undefined | null,
  fallbackInicio: string,
  duracionMin: number = 30
): { horaInicio: string; horaFin: string } {
  const candidato = typeof horaInicioRaw === 'string' ? horaInicioRaw.trim() : '';
  const base = HORA_HH_MM_REGEX.test(candidato)
    ? candidato
    : HORA_HH_MM_REGEX.test(fallbackInicio.trim())
    ? fallbackInicio.trim()
    : '08:00';

  const [hStr, mStr] = base.split(':');
  const startTotal = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
  const durSegura = Math.max(1, Math.round(Number.isFinite(duracionMin) ? duracionMin : 30));
  const endTotal = Math.min(23 * 60 + 59, startTotal + durSegura);
  const finH = Math.floor(endTotal / 60);
  const finM = endTotal % 60;

  return {
    horaInicio: base,
    horaFin: `${String(finH).padStart(2, '0')}:${String(finM).padStart(2, '0')}`
  };
}

export interface DiaRielSemana {
  fecha: string;
  etiqueta: string;
  cantidad: number;
}

const DIAS_CORTOS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] as const;

/**
 * Construye la tira de 7 días corridos desde `hoyIso` con conteo exacto de bloques por fecha
 * para el Riel Horario 24H en horizonte SEMANA.
 */
export function obtenerDiasRielSemana(
  items: DailyScheduleItem[],
  hoyIso: string
): DiaRielSemana[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((hoyIso || '').trim());
  const baseDate = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
    : new Date();

  const conteoPorFecha = new Map<string, number>();
  for (const it of items || []) {
    if (!it?.fecha) continue;
    conteoPorFecha.set(it.fecha, (conteoPorFecha.get(it.fecha) || 0) + 1);
  }

  const dias: DiaRielSemana[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() + i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const fecha = `${y}-${m}-${dd}`;
    const diaNombre = DIAS_CORTOS_ES[d.getDay()];
    dias.push({
      fecha,
      etiqueta: `${diaNombre} ${dd}`,
      cantidad: conteoPorFecha.get(fecha) || 0
    });
  }
  return dias;
}

export type ModoReprogramacionRapida = 'MAS_1H' | 'MANANA';

function sumarDiasIsoLocal(fechaIso: string, dias: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((fechaIso || '').trim());
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
    : new Date();
  base.setDate(base.getDate() + dias);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calcula nueva `{ fecha, horaInicio }` para reprogramación rápida (+1h o Mañana) sin deriva UTC.
 * - `MANANA`: suma 1 día calendario exacto conservando `horaInicio` válida (fallback `'09:00'`).
 * - `MAS_1H`: suma 60 min a `horaInicio`; si cruza medianoche (`>= 24:00`), avanza 1 día y ajusta la hora.
 *   Si `horaInicio` viene vacía/inválida, redondea la hora local actual hacia la siguiente hora entera.
 */
export function calcularReprogramacionRapida(
  fechaIso: string,
  horaInicio: string | undefined | null,
  modo: ModoReprogramacionRapida,
  ahoraRef?: Date
): { fecha: string; horaInicio: string } {
  const fechaBase = /^\d{4}-\d{2}-\d{2}$/.test((fechaIso || '').trim())
    ? fechaIso.trim()
    : sumarDiasIsoLocal('', 0);
  const horaLimpia = typeof horaInicio === 'string' ? horaInicio.trim() : '';
  const tieneHoraValida = HORA_HH_MM_REGEX.test(horaLimpia);

  if (modo === 'MANANA') {
    return {
      fecha: sumarDiasIsoLocal(fechaBase, 1),
      horaInicio: tieneHoraValida ? horaLimpia : '09:00'
    };
  }

  // Modo 'MAS_1H'
  if (tieneHoraValida) {
    const [hStr, mStr] = horaLimpia.split(':');
    const totalMin = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0) + 60;
    if (totalMin >= 24 * 60) {
      const rem = totalMin - 24 * 60;
      const nh = Math.floor(rem / 60);
      const nm = rem % 60;
      return {
        fecha: sumarDiasIsoLocal(fechaBase, 1),
        horaInicio: `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
      };
    }
    const nh = Math.floor(totalMin / 60);
    const nm = totalMin % 60;
    return {
      fecha: fechaBase,
      horaInicio: `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`
    };
  }

  // Sin hora válida: siguiente hora entera local (ej. 14:20 -> 15:00; 23:20 -> 00:00 del día siguiente)
  const ahora = ahoraRef ?? new Date();
  const siguienteHora = ahora.getHours() + 1;
  if (siguienteHora >= 24) {
    return {
      fecha: sumarDiasIsoLocal(fechaBase, 1),
      horaInicio: '00:00'
    };
  }
  return {
    fecha: fechaBase,
    horaInicio: `${String(siguienteHora).padStart(2, '0')}:00`
  };
}

/**
 * Extrae una descripción limpia y un monto decimal válido (> 0) desde texto libre
 * (ej. "Taxi 18.50", "Almuerzo S/ 25,5", "Café PEN 12").
 * Si no detecta un monto válido > 0 o la descripción queda vacía, retorna `{ descripcion: texto.trim(), monto: null }`.
 */
export function parsearGastoRapidoCockpit(texto: string): {
  descripcion: string;
  monto: number | null;
} {
  const limpio = (texto || '').trim();
  if (!limpio) return { descripcion: '', monto: null };

  const regex = /(?:^|\s)(?:(?:s\/\.?|pen)\s*)?(\d+(?:[.,]\d{1,2})?)(?=\s|$)/gi;
  let ultimoMatch: { index: number; length: number; monto: number } | null = null;

  let m: RegExpExecArray | null = regex.exec(limpio);
  while (m !== null) {
    const rawNum = (m[1] || '').replace(',', '.');
    const parsed = Number.parseFloat(rawNum);
    if (Number.isFinite(parsed) && parsed > 0) {
      ultimoMatch = {
        index: m.index,
        length: m[0].length,
        monto: Number(parsed.toFixed(2))
      };
    }
    m = regex.exec(limpio);
  }

  if (!ultimoMatch) {
    return { descripcion: limpio, monto: null };
  }

  const antes = limpio.slice(0, ultimoMatch.index);
  const despues = limpio.slice(ultimoMatch.index + ultimoMatch.length);
  const descripcion = `${antes} ${despues}`
    .replace(/\s+/g, ' ')
    .replace(/^[-–—·:,]+\s*|\s*[-–—·:,]+$/g, '')
    .trim();

  if (!descripcion) {
    return { descripcion: limpio, monto: null };
  }

  return {
    descripcion,
    monto: ultimoMatch.monto
  };
}

export type FasePomodoro = 'TRABAJO' | 'DESCANSO_CORTO' | 'DESCANSO_LARGO';

export interface MetricaPomodoroDia {
  bloques: number;
  minutos: number;
  updatedAt: string;
}

export interface ConfigCiclosPomodoro {
  trabajoMin: number;
  descansoCortoMin: number;
  descansoLargoMin: number;
  ciclosParaLargo: number;
}

const DEFAULT_CONFIG_CICLOS_POMODORO: ConfigCiclosPomodoro = {
  trabajoMin: 25,
  descansoCortoMin: 5,
  descansoLargoMin: 15,
  ciclosParaLargo: 4
};

/**
 * Calcula la transición de fase para el Motor Pomodoro 2.0:
 * - TRABAJO → incrementa ciclos completados; cada múltiplo de `ciclosParaLargo` pasa a DESCANSO_LARGO, si no a DESCANSO_CORTO.
 * - DESCANSO_CORTO | DESCANSO_LARGO → vuelve a TRABAJO conservando el contador de ciclos.
 */
export function calcularSiguienteFasePomodoro(
  faseActual: FasePomodoro,
  ciclosTrabajoCompletados: number,
  config?: Partial<ConfigCiclosPomodoro>
): { siguienteFase: FasePomodoro; minutos: number; nuevosCiclosCompletados: number } {
  const trabajoMin = Math.max(1, Math.round(config?.trabajoMin ?? DEFAULT_CONFIG_CICLOS_POMODORO.trabajoMin));
  const descansoCortoMin = Math.max(
    1,
    Math.round(config?.descansoCortoMin ?? DEFAULT_CONFIG_CICLOS_POMODORO.descansoCortoMin)
  );
  const descansoLargoMin = Math.max(
    1,
    Math.round(config?.descansoLargoMin ?? DEFAULT_CONFIG_CICLOS_POMODORO.descansoLargoMin)
  );
  const ciclosParaLargo = Math.max(
    1,
    Math.round(config?.ciclosParaLargo ?? DEFAULT_CONFIG_CICLOS_POMODORO.ciclosParaLargo)
  );
  const ciclosBase = Math.max(0, Math.floor(Number(ciclosTrabajoCompletados) || 0));

  if (faseActual === 'TRABAJO') {
    const nuevosCiclosCompletados = ciclosBase + 1;
    const tocaLargo = nuevosCiclosCompletados % ciclosParaLargo === 0;
    return {
      siguienteFase: tocaLargo ? 'DESCANSO_LARGO' : 'DESCANSO_CORTO',
      minutos: tocaLargo ? descansoLargoMin : descansoCortoMin,
      nuevosCiclosCompletados
    };
  }

  return {
    siguienteFase: 'TRABAJO',
    minutos: trabajoMin,
    nuevosCiclosCompletados: ciclosBase
  };
}

/**
 * Fusiona historiales diarios de Pomodoro (local vs remoto) tomando el máximo de bloques y minutos
 * por fecha `YYYY-MM-DD` (anti-pérdida multi-dispositivo) y recorta a los últimos `maxDias` días.
 */
export function fusionarHistorialPomodoroDiario(
  localMap: Record<string, MetricaPomodoroDia>,
  remotoMap: Record<string, MetricaPomodoroDia>,
  maxDias: number = 90
): Record<string, MetricaPomodoroDia> {
  const combinado = new Map<string, MetricaPomodoroDia>();
  const incorporar = (mapa: Record<string, MetricaPomodoroDia> | null | undefined) => {
    if (!mapa || typeof mapa !== 'object') return;
    for (const [fecha, entry] of Object.entries(mapa)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !entry) continue;
      const bloques = Math.max(0, Math.floor(Number(entry.bloques) || 0));
      const minutos = Math.max(0, Math.floor(Number(entry.minutos) || 0));
      const updatedAt = typeof entry.updatedAt === 'string' && entry.updatedAt ? entry.updatedAt : '';
      const previo = combinado.get(fecha);
      if (!previo) {
        combinado.set(fecha, { bloques, minutos, updatedAt });
      } else {
        combinado.set(fecha, {
          bloques: Math.max(previo.bloques, bloques),
          minutos: Math.max(previo.minutos, minutos),
          updatedAt: updatedAt > previo.updatedAt ? updatedAt : previo.updatedAt
        });
      }
    }
  };

  incorporar(localMap);
  incorporar(remotoMap);

  const limite = Math.max(1, Math.floor(Number(maxDias) || 90));
  const fechasOrdenadas = Array.from(combinado.keys())
    .sort((a, b) => b.localeCompare(a))
    .slice(0, limite);

  const resultado: Record<string, MetricaPomodoroDia> = {};
  for (const fecha of fechasOrdenadas) {
    const val = combinado.get(fecha);
    if (val) resultado[fecha] = val;
  }
  return resultado;
}

export type NivelCargaDiaria = 'HOLGADO' | 'AJUSTADO' | 'SOBRECARGA';

export interface EvaluacionCargaDiaria {
  horasPendientes: number;
  horasRestantesUtiles: number;
  nivel: NivelCargaDiaria;
  sugerenciasDiferir: DailyScheduleItem[];
}

function esActividadPuntualDiferible(item: DailyScheduleItem): boolean {
  if (esEventoTarjetaSintetico(item)) return false;
  const tipoStr = String(item.tipo || '');
  if (tipoStr === 'TAREA') return true;
  if (tipoStr === 'HABITO' || tipoStr === 'ACTIVIDAD') {
    const rawObj = item.raw as unknown as Record<string, unknown> | undefined;
    const tipoComp = String(rawObj?.tipo_compromiso || '');
    const freq = String(rawObj?.frecuencia_ciclo || '');
    return tipoComp === 'PUNTUAL' || !freq || freq === 'NINGUNA';
  }
  return false;
}

/**
 * Evalúa la carga horaria pendiente de hoy contra el tiempo útil restante hasta `finJornadaHora` (default 22:00).
 * En estado `SOBRECARGA`, sugiere hasta 2 ítems diferibles de menor prioridad (excluyendo `03_En_Proceso` y `es_mav`).
 */
export function evaluarCargaDiariaCockpit(
  itemsHoy: DailyScheduleItem[],
  horaActualMinutos: number,
  finJornadaHora: number = 22
): EvaluacionCargaDiaria {
  const elegibles = (itemsHoy || []).filter((item) => {
    if (!item || item.completado) return false;
    const t = String(item.tipo || '');
    return t === 'TAREA' || t === 'HABITO' || t === 'ACTIVIDAD';
  });

  const minutosPendientes = elegibles.reduce((acc, item) => {
    const dur = Number(item.duracionMinutos);
    return acc + (Number.isFinite(dur) && dur > 0 ? dur : 30);
  }, 0);

  const finMin = Math.max(0, Math.min(24, Number.isFinite(finJornadaHora) ? finJornadaHora : 22)) * 60;
  const actualSeg = Math.max(0, Math.min(24 * 60, Number.isFinite(horaActualMinutos) ? horaActualMinutos : 0));
  const minutosUtiles = Math.max(0, finMin - actualSeg);

  const horasPendientes = Number((minutosPendientes / 60).toFixed(1));
  const horasRestantesUtiles = Number((minutosUtiles / 60).toFixed(1));

  let nivel: NivelCargaDiaria = 'HOLGADO';
  if (minutosPendientes > 0 && minutosPendientes > minutosUtiles) {
    nivel = 'SOBRECARGA';
  } else if (minutosPendientes > 0 && minutosPendientes >= minutosUtiles * 0.8) {
    nivel = 'AJUSTADO';
  }

  let sugerenciasDiferir: DailyScheduleItem[] = [];
  if (nivel === 'SOBRECARGA') {
    sugerenciasDiferir = elegibles
      .filter(
        (item) =>
          esActividadPuntualDiferible(item) && !esTareaEnProceso(item) && !esTareaMav(item)
      )
      .sort((a, b) => {
        // Menor prioridad primero (P4 -> P3 -> P2 -> P1)
        const rankA = rankPrioridadEisenhower(a);
        const rankB = rankPrioridadEisenhower(b);
        const prioA = rankA === 5 ? 4.5 : rankA;
        const prioB = rankB === 5 ? 4.5 : rankB;
        if (prioB !== prioA) return prioB - prioA;
        return (b.horaInicio || '00:00').localeCompare(a.horaInicio || '00:00');
      })
      .slice(0, 2);
  }

  return {
    horasPendientes,
    horasRestantesUtiles,
    nivel,
    sugerenciasDiferir
  };
}

/**
 * Detecta el próximo ítem pendiente de hoy cuyo inicio esté entre 0 y 15 minutos desde `horaActualMinutos`.
 */
export function detectarProximoEventoCritico15m(
  itemsHoy: DailyScheduleItem[],
  horaActualMinutos: number
): { item: DailyScheduleItem; minutosFaltantes: number } | null {
  if (!Array.isArray(itemsHoy) || itemsHoy.length === 0) return null;
  const actual = Number.isFinite(horaActualMinutos) ? horaActualMinutos : 0;

  let mejor: { item: DailyScheduleItem; minutosFaltantes: number } | null = null;
  for (const item of itemsHoy) {
    if (!item || item.completado) continue;
    const horaStr = typeof item.horaInicio === 'string' ? item.horaInicio.trim() : '';
    if (!HORA_HH_MM_REGEX.test(horaStr)) continue;
    const [hStr, mStr] = horaStr.split(':');
    const inicioMin = (parseInt(hStr, 10) || 0) * 60 + (parseInt(mStr, 10) || 0);
    const diff = inicioMin - actual;
    if (diff >= 0 && diff <= 15) {
      if (!mejor || diff < mejor.minutosFaltantes) {
        mejor = { item, minutosFaltantes: diff };
      }
    }
  }
  return mejor;
}

export type TipoDeepLinkPortal = 'TAREA' | 'HABITO' | 'GASTO' | 'INGRESO' | 'CUOTA' | 'CALENDARIO';

/**
 * Construye una URL determinista con query params de deep-link hacia el Portal Web.
 */
export function construirUrlDeepLinkPortal(
  baseUrl: string,
  destino: { tipo: TipoDeepLinkPortal; codigo?: string; fecha?: string }
): string {
  const baseLimpia = (baseUrl || '').trim().replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('openTipo', destino.tipo);
  const codigoLimpio = (destino.codigo || '').trim();
  if (codigoLimpio) params.set('openCodigo', codigoLimpio);
  const fechaLimpia = (destino.fecha || '').trim();
  if (fechaLimpia) params.set('openFecha', fechaLimpia);
  const qs = params.toString();
  return qs ? `${baseLimpia}?${qs}` : baseLimpia;
}

/**
 * Calcula el intervalo de polling (en ms) hacia el puente loopback local (`127.0.0.1:48123`)
 * con backoff exponencial acotado para evitar tráfico redundante cuando el widget nativo
 * de escritorio no está corriendo:
 * - 0 fallos (activo o recién recuperado): 3 000 ms
 * - 1 fallo consecutivo: 10 000 ms
 * - >= 2 fallos consecutivos: 30 000 ms
 */
export function calcularIntervaloPollingLocalMs(fallosConsecutivos: number): number {
  const fallos = Math.max(0, Math.floor(Number(fallosConsecutivos) || 0));
  if (fallos === 0) return 3000;
  if (fallos === 1) return 10000;
  return 30000;
}

/**
 * Duración de espera (ms) para reproducir el cierre GPU-only del Dock antes de contraer
 * los bounds nativos de Electron (`380×620 -> 320×44`) sin parpadeo DWM.
 */
export const ELECTRON_COLLAPSE_MORPH_MS = 130;

/**
 * Determina si corresponde aplicar la coreografía de morph GPU-only en el HUD nativo de Electron.
 * En modo web/móvil (`/?mode=hud`) o bajo `prefers-reduced-motion: reduce`, retorna `false`
 * para alternar de inmediato sin esperas.
 */
export function debeAplicarMorphElectron(
  esElectronNativoConBridge: boolean,
  prefersReducedMotion: boolean | null | undefined
): boolean {
  return Boolean(esElectronNativoConBridge) && !prefersReducedMotion;
}





