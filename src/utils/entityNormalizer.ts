/**
 * ============================================================================
 * ARCHIVO: src/utils/entityNormalizer.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-1TO1-001 (Adaptador Universal Coalescente Canónico)
 * DESCRIPCIÓN: Mapeador polimórfico tolerante a fallos para armonizar
 *              las propiedades legacy (PascalCase / ID_*) y canónicas (snake_case)
 * ============================================================================
 */

import type { NotaRecord, ChecklistItem, WishlistMeta, AdjuntoDrive, VinculoEntidad, SyncStatus, TipoEntidadVinculable } from '../types';
import { formatFechaIsoLocal } from './timeFormatters';
import { generateSafeUUID } from './uuidGenerator';

/**
 * Extractor tolerante a fallos multillave
 */
export function getProp<T = unknown>(obj: unknown, ...keys: string[]): T {
  if (!obj || typeof obj !== 'object') return undefined as unknown as T;
  const rec = obj as Record<string, unknown>;
  for (const k of keys) {
    if (rec[k] !== undefined && rec[k] !== null && rec[k] !== '') {
      return rec[k] as T;
    }
  }
  return undefined as unknown as T;
}

// ============================================================================
// CONTRATOS E INTERFACES CANÓNICAS
// ============================================================================

export interface CanonicalRawProyecto {
  id?: string;
  ID_Proyecto?: string;
  codigo_legado?: string;
  nombre_proyecto?: string;
  health_status?: string;
  Health_Status?: string;
  [key: string]: unknown;
}

export interface CanonicalRawTarea {
  id?: string;
  proyecto_id?: string;
  hito_id?: string;
  Prioridad_Eisenhower?: string;
  Nivel_Energia_Requerido?: string;
  id_dependencia?: string;
  ID_Dependencia?: string;
  dependencia_tarea_id?: string;
  costo_real_pen?: number;
  Costo_Real_PEN?: number;
  tipo_tarea?: string;
  Tipo_Tarea?: string;
  agendado_calendar?: string;
  id_evento_calendar?: string;
  hora_inicio?: string;
  fecha_programada?: string;
  [key: string]: unknown;
}

export interface CanonicalRawHito {
  id?: string;
  ID_Hito?: string;
  codigo_legado?: string;
  nombre_hito?: string;
  nombre_elemento?: string;
  [key: string]: unknown;
}

export interface CanonicalRawActividad {
  id?: string;
  ID_Actividad?: string;
  codigo_legado?: string;
  nombre_actividad?: string;
  [key: string]: unknown;
}

export interface CanonicalProyecto {
  id: string;
  codigo_legado: string;
  nombre: string;
  tipo_iniciativa: string;
  arquetipo: string;
  estado: string;
  avance_pct: number; // Escala unificada 0 a 100 entero (ej. 65)
  presupuesto: number;
  costo_real: number;
  costo_real_usd: number;
  health_status: string;
  health_motivo?: string;
  spi: number;
  cpi: number;
  fecha_inicio?: string;
  fecha_fin?: string;
  ultima_revision?: string;
  north_star_okr?: string;
  criterios_dod?: string;
  raw: CanonicalRawProyecto;
}

export interface CanonicalTarea {
  id: string;
  codigo_legado: string;
  nombre: string;
  estado: '01_Backlog' | '02_Por_Hacer' | '03_En_Proceso' | '04_Completado' | string;
  estado_label: string;
  prioridad: string;
  proyecto_codigo: string;
  hito_codigo?: string;
  nivel_energia?: string;
  horas_estimadas: number;
  horas_reales: number;
  fecha_programada?: string;
  es_mav: boolean;
  costo_real: number;
  responsable?: string;
  notas?: string;
  id_dependencia?: string;
  raw: CanonicalRawTarea;
}

export interface CanonicalHito {
  id: string;
  codigo_legado: string;
  proyecto_id: string;
  nombre: string;
  tipo_wbs: string;
  wbs_code: string;
  fase: string;
  estado: string;
  peso_pct: number;
  fecha_limite: string;
  fecha_real_fin?: string;
  presupuesto: number;
  duracion_dias: number;
  criterio_dod?: string;
  dependencia_hito_id?: string;
  entregable_link?: string;
  raw: CanonicalRawHito;
}

export interface CanonicalActividad {
  id: string;
  codigo_legado: string;
  nombre: string;
  tipo_compromiso: string;
  categoria_vida: string;
  racha_actual: number;
  valor_acumulado: number;
  meta_diaria: number;
  meta_objetivo_total: number;
  nivel_rescate_minimo: number;
  estado: string;
  fecha_programada: string;
  hora_inicio?: string;
  duracion_horas: number;
  agendado_calendar: string;
  monto_gasto: number;
  raw: CanonicalRawActividad;
}

// ============================================================================
// FUNCIONES NORMALIZADORAS COALESCENTES
// ============================================================================

/**
 * Normaliza cualquier objeto de Proyecto (legacy Sheets o IndexedDB snake_case)
 */
export function normalizeProyecto(raw: unknown): CanonicalProyecto {
  if (!raw) {
    return {
      id: '',
      codigo_legado: '',
      nombre: 'Sin Proyecto',
      tipo_iniciativa: 'Personal',
      arquetipo: '1_Infraestructura',
      estado: '03_En_Ejecucion',
      avance_pct: 0,
      presupuesto: 0,
      costo_real: 0,
      costo_real_usd: 0,
      health_status: 'Saludable',
      spi: 1.0,
      cpi: 1.0,
      raw: (raw && typeof raw === "object" ? raw : {}) as CanonicalRawProyecto
    };
  }

  const rawAvance = Number(getProp(raw, 'avance_real_pct', 'Avance_Real_Pct', 'avance_pct') ?? 0);
  // Escalar si viene en rango decimal 0.0 - 1.0
  const avance_pct = rawAvance <= 1.0 && rawAvance > 0 ? Math.round(rawAvance * 100) : Math.round(rawAvance);

  return {
    id: String(getProp(raw, 'id', 'ID_Proyecto', 'codigo_legado') ?? generateSafeUUID()),
    codigo_legado: String(getProp(raw, 'codigo_legado', 'ID_Proyecto') ?? ''),
    nombre: String(getProp(raw, 'nombre_proyecto', 'Nombre_Proyecto', 'nombre') ?? 'Proyecto Sin Nombre'),
    tipo_iniciativa: String(getProp(raw, 'tipo_iniciativa', 'Tipo_Iniciativa') ?? 'Personal'),
    arquetipo: String(getProp(raw, 'arquetipo_proyecto', 'Arquetipo_Proyecto', 'arquetipo') ?? '1_Infraestructura'),
    estado: String(getProp(raw, 'estado_proyecto', 'Estado_Proyecto', 'estado') ?? '03_En_Ejecucion'),
    avance_pct,
    presupuesto: Number(getProp(raw, 'presupuesto_tope', 'Presupuesto_Tope', 'presupuesto_total', 'presupuesto') ?? 0),
    costo_real: Number(getProp(raw, 'costo_ejecutado_real_pen', 'Costo_Ejecutado_Real_PEN', 'costo_real_pen', 'costo_real') ?? 0),
    costo_real_usd: Number(getProp(raw, 'costo_ejecutado_real_usd', 'Costo_Ejecutado_Real_USD') ?? 0),
    health_status: String(getProp(raw, 'health_status', 'Health_Status') ?? 'Saludable'),
    health_motivo: getProp(raw, 'health_motivo', 'Health_Motivo'),
    spi: Number(getProp(raw, 'spi', 'SPI') ?? 1.0),
    cpi: Number(getProp(raw, 'cpi', 'CPI') ?? 1.0),
    fecha_inicio: getProp(raw, 'fecha_inicio_plan', 'Fecha_Inicio_Plan'),
    fecha_fin: getProp(raw, 'fecha_fin_plan', 'Fecha_Fin_Plan'),
    ultima_revision: getProp(raw, 'ultima_revision', 'Ultima_Revision'),
    north_star_okr: getProp(raw, 'north_star_okr', 'North_Star_OKR'),
    criterios_dod: getProp(raw, 'criterios_aceptacion_dod', 'Criterios_Aceptacion_DoD', 'Criterios_DoD'),
    raw: (raw && typeof raw === "object" ? raw : {}) as CanonicalRawProyecto
  };
}

/**
 * Normaliza cualquier objeto de Tarea (legacy Sheets o IndexedDB snake_case)
 */
export function normalizeTarea(raw: unknown): CanonicalTarea {
  if (!raw) {
    return {
      id: '',
      codigo_legado: '',
      nombre: 'Sin Tarea',
      estado: '01_Backlog',
      estado_label: 'Backlog',
      prioridad: '02_P2_Media',
      proyecto_codigo: 'PRO-001',
      horas_estimadas: 0,
      horas_reales: 0,
      es_mav: false,
      costo_real: 0,
      raw: {} as CanonicalRawTarea
    };
  }

  const rawEstado = String(getProp(raw, 'estado_tarea', 'Estado_Tarea', 'estado') ?? '01_Backlog').trim();
  let estado: '01_Backlog' | '02_Por_Hacer' | '03_En_Proceso' | '04_Completado' = '01_Backlog';
  let estado_label = 'Backlog';

  if (rawEstado.includes('Completado') || rawEstado.includes('Terminado') || rawEstado === '04_Completado') {
    estado = '04_Completado';
    estado_label = 'Completado';
  } else if (rawEstado.includes('Proceso') || rawEstado.includes('Curso') || rawEstado === '03_En_Proceso') {
    estado = '03_En_Proceso';
    estado_label = 'En Proceso';
  } else if (rawEstado.includes('Hacer') || rawEstado.includes('Planificado') || rawEstado === '02_Por_Hacer') {
    estado = '02_Por_Hacer';
    estado_label = 'Por Hacer';
  } else {
    estado = '01_Backlog';
    estado_label = 'Backlog';
  }

  return {
    id: String(getProp(raw, 'id', 'ID_Tarea', 'idTarea', 'codigo_legado') ?? generateSafeUUID()),
    codigo_legado: String(getProp(raw, 'codigo_legado', 'ID_Tarea', 'idTarea') ?? ''),
    nombre: String(getProp(raw, 'nombre_tarea_actividad', 'Nombre_Tarea_Actividad', 'nombre_tarea', 'nombre') ?? 'Tarea Sin Nombre'),
    estado,
    estado_label,
    prioridad: String(getProp(raw, 'prioridad_eisenhower', 'Prioridad_Eisenhower', 'prioridad') ?? '02_P2_Media'),
    proyecto_codigo: String(getProp(raw, 'proyecto_codigo', 'ID_Proyecto', 'idProyecto', 'proyecto_id') ?? ''),
    hito_codigo: getProp(raw, 'hito_codigo', 'ID_Hito', 'idHito', 'hito_id'),
    nivel_energia: getProp(raw, 'nivel_energia_requerido', 'Nivel_Energia_Requerido'),
    horas_estimadas: Number(getProp(raw, 'horas_estimadas', 'Horas_Estimadas') ?? 0),
    horas_reales: Number(getProp(raw, 'horas_reales', 'Horas_Reales') ?? 0),
    fecha_programada: getProp(raw, 'fecha_programada', 'Fecha_Programada'),
    es_mav: Boolean(getProp(raw, 'es_mav', 'Es_MAV')),
    costo_real: Number(getProp(raw, 'costo_real_pen', 'Costo_Real_PEN') ?? 0),
    responsable: getProp(raw, 'responsable_ejecutor', 'Responsable_Ejecutor'),
    notas: getProp(raw, 'notas_impedimentos', 'Notas_Impedimentos'),
    id_dependencia: sanitizarDependenciaRaw(getProp(raw, 'id_dependencia', 'ID_Dependencia', 'dependencia_tarea_id')),
    raw: (raw && typeof raw === "object" ? raw : {}) as CanonicalRawTarea
  };
}

/**
 * Normaliza cualquier objeto de Hito/WBS (legacy Sheets o IndexedDB snake_case)
 */
export function normalizeHito(raw: unknown): CanonicalHito {
  if (!raw) {
    return {
      id: '',
      codigo_legado: '',
      proyecto_id: '',
      nombre: 'Sin Hito',
      tipo_wbs: 'PAQUETE_TRABAJO',
      wbs_code: '1.1',
      fase: '01_INICIACION',
      estado: '01_Pendiente',
      peso_pct: 0,
      fecha_limite: '',
      presupuesto: 0,
      duracion_dias: 0,
      raw: {} as CanonicalRawHito
    };
  }

  const rawPeso = Number(getProp(raw, 'peso_pct', 'Peso_Ponderado_Pct', 'pesoPonderadoPct') ?? 0);
  const peso_pct = rawPeso <= 1.0 ? rawPeso : rawPeso / 100;

  return {
    id: String(getProp(raw, 'id', 'ID_Hito', 'ID_Elemento_WBS', 'idHito') ?? generateSafeUUID()),
    codigo_legado: String(getProp(raw, 'codigo_legado', 'ID_Hito', 'ID_Elemento_WBS', 'idHito') ?? ''),
    proyecto_id: String(getProp(raw, 'proyecto_id', 'ID_Proyecto', 'idProyecto') ?? ''),
    nombre: String(getProp(raw, 'nombre_elemento', 'Nombre_Elemento', 'Nombre_Hito', 'nombre_hito') ?? 'Hito Sin Nombre'),
    tipo_wbs: String(getProp(raw, 'tipo_elemento_wbs', 'Tipo_Elemento_WBS', 'tipoElementoWbs') ?? 'PAQUETE_TRABAJO'),
    wbs_code: String(getProp(raw, 'wbs_code', 'WBS_Code', 'wbsCode') ?? '1.1'),
    fase: String(getProp(raw, 'fase_asociada', 'Fase_Asociada', 'faseAsociada') ?? '01_INICIACION'),
    estado: String(getProp(raw, 'estado', 'Estado', 'Estado_Hito', 'estadoHito') ?? '01_Pendiente'),
    peso_pct,
    fecha_limite: String(getProp(raw, 'fecha_limite', 'Fecha_Limite_Plan', 'Fecha_Limite', 'fechaLimite') ?? ''),
    fecha_real_fin: getProp(raw, 'fecha_real_fin', 'Fecha_Real_Fin', 'fechaRealFin'),
    presupuesto: Number(getProp(raw, 'presupuesto_asignado', 'Presupuesto_Asignado', 'presupuestoAsignado') ?? 0),
    duracion_dias: Number(getProp(raw, 'duracion_estimada_dias', 'Duracion_Dias', 'duracionDias') ?? 0),
    criterio_dod: getProp(raw, 'criterio_dod', 'Criterio_Aceptacion_DoD', 'Criterios_DoD', 'criterioDod'),
    dependencia_hito_id: getProp(raw, 'dependencia_hito_id', 'Dependencia_Predecesora', 'Dependencia_ID_Hito'),
    entregable_link: getProp(raw, 'entregable_link', 'Entregable_Link', 'Entregable_Verificable_Link'),
    raw: (raw && typeof raw === "object" ? raw : {}) as CanonicalRawHito
  };
}

/**
 * Normaliza cualquier objeto de Actividad / Hábito (legacy Sheets o IndexedDB snake_case)
 */
export function normalizeActividad(raw: unknown): CanonicalActividad {
  if (!raw) {
    return {
      id: '',
      codigo_legado: '',
      nombre: 'Sin Actividad',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: 'SALUD_DEPORTE',
      racha_actual: 0,
      valor_acumulado: 0,
      meta_diaria: 1,
      meta_objetivo_total: 0,
      nivel_rescate_minimo: 1,
      estado: '02_Por_Hacer',
      fecha_programada: '',
      duracion_horas: 1,
      agendado_calendar: 'No',
      monto_gasto: 0,
      raw: {} as CanonicalRawActividad
    };
  }

  return {
    id: String(getProp(raw, 'id', 'ID_Actividad', 'codigo_legado') ?? generateSafeUUID()),
    codigo_legado: String(getProp(raw, 'codigo_legado', 'ID_Actividad') ?? ''),
    nombre: String(getProp(raw, 'nombre_actividad', 'Nombre_Actividad', 'Nombre', 'nombre') ?? 'Actividad Sin Nombre'),
    tipo_compromiso: String(getProp(raw, 'tipo_compromiso', 'Tipo_Compromiso', 'Tipo_Registro') ?? 'HABITUAL'),
    categoria_vida: String(getProp(raw, 'categoria_vida', 'Categoria_Vida') ?? 'SALUD_DEPORTE'),
    racha_actual: Number(getProp(raw, 'racha_actual', 'Racha_Actual') ?? 0),
    valor_acumulado: Number(getProp(raw, 'valor_acumulado_actual', 'valor_acumulado', 'Valor_Acumulado_Actual') ?? 0),
    meta_diaria: Number(getProp(raw, 'meta_diaria_estandar', 'meta_diaria', 'Meta_Diaria_Estandar') ?? 1),
    meta_objetivo_total: Number(getProp(raw, 'meta_objetivo_total', 'Meta_Objetivo_Total') ?? 0),
    nivel_rescate_minimo: Number(getProp(raw, 'nivel_rescate_minimo', 'Nivel_Rescate_Minimo') ?? 1),
    estado: String(getProp(raw, 'estado', 'Estado') ?? '02_Por_Hacer'),
    fecha_programada: String(getProp(raw, 'fecha_programada', 'Fecha_Programada') ?? ''),
    hora_inicio: getProp(raw, 'hora_inicio', 'Hora_Inicio'),
    duracion_horas: Number(getProp(raw, 'duracion_horas', 'Duracion_Horas') ?? 1),
    agendado_calendar: String(getProp(raw, 'agendado_calendar', 'Agendado_Calendar') ?? 'No'),
    monto_gasto: Number(getProp(raw, 'monto_gasto_asociado', 'Monto_Gasto_Asociado') ?? 0),
    raw: (raw && typeof raw === "object" ? raw : {}) as CanonicalRawActividad
  };
}

// ============================================================================
// REGLA DE NEGOCIO CANÓNICA: BÓVEDA DE ARCHIVADOS (+10 DÍAS)
// ============================================================================

/**
 * Calcula la antigüedad en días transcurridos desde la fecha del evento terminal
 * hasta la fecha de referencia (por defecto: medianoche de hoy).
 */
export function calcularDiasArchivado(param: unknown, fechaReferencia?: Date): number {
  if (!param) return 0;
  if (param && typeof param === 'object' && (param as Record<string, unknown>)._desarchivado === true) return 0;

  try {
    let fVal: unknown = null;
    if (typeof param === 'string' || param instanceof Date) {
      fVal = param;
    } else if (typeof param === 'object') {
      fVal = getProp(
        param,
        'fecha_completado',
        'Fecha_Completado',
        'ultima_fecha_completado',
        'Ultima_Fecha_Completado',
        'fecha_ejecucion_real',
        'Fecha_Ejecucion_Real',
        'fecha_conciliacion',
        'Fecha_Conciliacion',
        'fecha_fin_real',
        'Fecha_Fin_Real',
        'fecha_gasto',
        'Fecha_Gasto',
        'fecha_ingreso',
        'Fecha_Ingreso',
        'fecha_programada',
        'Fecha_Programada',
        'fecha_fin_plan',
        'Fecha_Fin_Plan',
        'fecha_actualizacion',
        'Fecha_Actualizacion',
        'updated_at',
        'fecha',
        'Fecha'
      );
    }

    if (!fVal) return 0;

    let d: Date;
    if (fVal instanceof Date) {
      d = new Date(fVal.getFullYear(), fVal.getMonth(), fVal.getDate());
    } else {
      const rawStr = String(fVal).trim();
      const tieneTimestampConZona =
        rawStr.includes('T') && (rawStr.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(rawStr));
      const clean = tieneTimestampConZona
        ? formatFechaIsoLocal(new Date(rawStr))
        : rawStr.split('T')[0].split(' ')[0].trim();
      const parts = clean.split('-');
      if (parts.length === 3) {
        d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      } else {
        d = new Date(rawStr);
        d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      }
    }

    if (isNaN(d.getTime())) return 0;

    const ref = fechaReferencia ? new Date(fechaReferencia) : new Date();
    const refMedianoche = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    const diffMs = refMedianoche.getTime() - d.getTime();
    return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  } catch {
    return 0;
  }
}

/**
 * Evalúa si una entidad cumple estrictamente con el criterio canónico para ingresar a la
 * Bóveda de Archivados:
 * 1. Pertenecer a un estado terminal/completado/conciliado/archivado según su tipo.
 * 2. Tener una antigüedad mayor a 10 días desde su fecha terminal (diffDias > 10).
 * 3. No haber sido reactivada en caliente mediante la bandera _desarchivado === true.
 */
export function esElementoArchivado(
  item: unknown,
  coleccion?: 'tareas' | 'proyectos' | 'actividades' | 'gastos' | 'ingresos' | 'ideas' | string,
  fechaReferencia?: Date
): boolean {
  if (!item || typeof item !== 'object') return false;
  const itemRec = item as Record<string, unknown>;
  if (itemRec._desarchivado === true) return false;

  let esTerminal = false;

  // Detección automática de colección si no viene explícita
  const col = coleccion?.toLowerCase() || (
    itemRec.estado_tarea !== undefined || itemRec.ID_Tarea !== undefined ? 'tareas' :
    itemRec.estado_proyecto !== undefined || itemRec.ID_Proyecto !== undefined ? 'proyectos' :
    itemRec.tipo_compromiso !== undefined || itemRec.ID_Actividad !== undefined ? 'actividades' :
    itemRec.estado_pago !== undefined || itemRec.ID_Gasto !== undefined ? 'gastos' :
    itemRec.estado_cobro !== undefined || itemRec.ID_Ingreso !== undefined ? 'ingresos' :
    itemRec.ID_Idea !== undefined ? 'ideas' : 'desconocido'
  );

  switch (col) {
    case 'tareas': {
      const est = String(getProp(item, 'estado_tarea', 'Estado_Tarea', 'estado', 'Estado') ?? '').trim();
      esTerminal =
        est === '04_Completado' ||
        est === '05_Archivado' ||
        est === '04_Hecho' ||
        est.includes('04_Completad') ||
        itemRec.completado === true ||
        itemRec.Completado === true;
      break;
    }

    case 'proyectos': {
      const est = String(getProp(item, 'estado_proyecto', 'Estado_Proyecto', 'estado', 'Estado') ?? '').trim();
      const avance = Number(getProp(item, 'avance_real_pct', 'avance_pct', 'Avance_Real_Pct') ?? 0);
      const avanceNormalizado = avance <= 1 && avance > 0 ? avance * 100 : avance;
      esTerminal =
        est === '04_Cerrado' ||
        est === '05_Archivado' ||
        est === '06_Cerrado' ||
        est === '04_Completado' ||
        avanceNormalizado >= 100;
      break;
    }

    case 'actividades': {
      const est = String(getProp(item, 'estado', 'Estado', 'estado_actividad') ?? '').trim();
      esTerminal =
        est === '04_Completado' ||
        est === '05_Archivado' ||
        est === '04_Hecho' ||
        est === 'Completado';
      break;
    }

    case 'gastos': {
      const est = String(getProp(item, 'estado_pago', 'Estado_Pago', 'estado') ?? '').toUpperCase();
      const conc = getProp(item, 'conciliado', 'Conciliado');
      esTerminal = est === 'PAGADO' || est === '05_ARCHIVADO' || conc === true;
      break;
    }

    case 'ingresos': {
      const est = String(getProp(item, 'estado_cobro', 'Estado_Cobro', 'estado') ?? '').toUpperCase();
      const conc = getProp(item, 'conciliado', 'Conciliado');
      esTerminal = est === 'COBRADO' || est === '05_ARCHIVADO' || conc === true;
      break;
    }

    case 'ideas': {
      const est = String(getProp(item, 'estado', 'Estado') ?? '').toUpperCase();
      esTerminal = est === 'PROCESADA' || est === 'ARCHIVADA';
      break;
    }

    default: {
      const estGen = String(getProp(item, 'estado_tarea', 'estado_proyecto', 'estado', 'Estado') ?? '').trim();
      esTerminal =
        estGen === '04_Completado' ||
        estGen === '05_Archivado' ||
        estGen === '04_Cerrado' ||
        itemRec.completado === true;
    }
  }

  if (!esTerminal) return false;

  const dias = calcularDiasArchivado(item, fechaReferencia);
  return dias > 10;
}

/**
 * REQ-1TO1-003: Validación Definition of Done (DoD) de Subtareas
 * Verifica si todas las subtareas asociadas a un elemento padre están completas.
 */
export function validarDoDSubtareas(
  idPadre: string,
  subtareas: unknown[]
): { valido: boolean; total: number; completadas: number; pendientes: number } {
  if (!idPadre || !Array.isArray(subtareas)) return { valido: true, total: 0, completadas: 0, pendientes: 0 };
  const idNorm = String(idPadre).trim().toUpperCase();
  const items = subtareas.filter((s) => {
    const idP = String(
      getProp(s, 'id_padre_vinculado', 'ID_Padre_Vinculado', 'id_padre', 'ID_Padre', 'idPadre') ?? ''
    ).trim().toUpperCase();
    return idP === idNorm;
  });

  if (items.length === 0) return { valido: true, total: 0, completadas: 0, pendientes: 0 };

  const completadas = items.filter((s) => {
    const comp = getProp(s, 'completado', 'Completado');
    return comp === true || comp === 1 || String(comp).toLowerCase() === 'true' || String(comp).toLowerCase() === 'sí';
  }).length;

  const pendientes = items.length - completadas;
  return {
    valido: pendientes === 0,
    total: items.length,
    completadas,
    pendientes
  };
}

/**
 * REQ-1TO1-003: Evaluación de horizonte temporal (TODO, HOY, SEMANA, MES)
 */
export function evaluarFiltroTemporal(
  fechaIso: string | undefined | null,
  filtro: 'TODO' | 'HOY' | 'SEMANA' | 'MES',
  fechaRef: Date = new Date()
): boolean {
  if (filtro === 'TODO' || !filtro) return true;
  if (!fechaIso) return false;

  const fechaLimpia = String(fechaIso).split('T')[0].split(' ')[0];
  const refIso = formatFechaIsoLocal(fechaRef);

  if (filtro === 'HOY') {
    return fechaLimpia === refIso;
  }

  if (filtro === 'MES') {
    return fechaLimpia.substring(0, 7) === refIso.substring(0, 7);
  }

  if (filtro === 'SEMANA') {
    const d = new Date(fechaRef);
    const day = d.getDay();
    const diffToMonday = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d.setDate(diffToMonday));
    monday.setHours(0, 0, 0, 0);

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    sunday.setHours(23, 59, 59, 999);

    const targetDate = new Date(`${fechaLimpia}T12:00:00`);
    return targetDate >= monday && targetDate <= sunday;
  }

  return true;
}

/**
 * REQ-HABITS-FILTER-BY-META-16: Evaluación de filtro por meta estratégica en actividades
 */
export function evaluarFiltroMeta(
  actividad: { id: string; meta_macro_nombre?: string | null },
  filtroMetaId: string,
  metasPorHabitoId: Map<string, { id: string; nombre_meta?: string }>,
  metasPlanes: Array<{ id: string; nombre_meta?: string }> = []
): boolean {
  if (filtroMetaId === 'TODAS' || !filtroMetaId) return true;

  if (filtroMetaId === '__SIN_META__') {
    return !metasPorHabitoId.has(actividad.id) && (!actividad.meta_macro_nombre || actividad.meta_macro_nombre.trim() === '');
  }

  const metaAsociada = metasPorHabitoId.get(actividad.id);
  if (metaAsociada?.id === filtroMetaId) {
    return true;
  }

  if (actividad.meta_macro_nombre && actividad.meta_macro_nombre.trim() !== '') {
    const metaElegida = metasPlanes.find((m) => m.id === filtroMetaId);
    if (
      metaElegida &&
      metaElegida.nombre_meta &&
      actividad.meta_macro_nombre.trim().toLowerCase() === metaElegida.nombre_meta.trim().toLowerCase()
    ) {
      return true;
    }
  }

  return false;
}

/**
 * REQ-1TO1-003: Evaluación de filtro de plazo y vencimiento
 */
export function evaluarFiltroPlazo(
  fechaIso: string | undefined | null,
  plazo: string,
  estado?: string,
  fechaRef: Date = new Date()
): boolean {
  if (!plazo) return true;
  if (plazo === 'sin_fecha') return !fechaIso;
  if (!fechaIso) return false;

  const fechaLimpia = String(fechaIso).split('T')[0].split(' ')[0];
  const refIso = formatFechaIsoLocal(fechaRef);

  if (plazo === 'hoy') {
    return fechaLimpia === refIso;
  }

  if (plazo === 'vencidas') {
    const esCompletado = estado && (estado.includes('Completado') || estado === '04_Completado');
    return fechaLimpia < refIso && !esCompletado;
  }

  if (plazo === '7dias') {
    const dRef = new Date(`${refIso}T00:00:00`);
    const dMax = new Date(dRef);
    dMax.setDate(dRef.getDate() + 7);
    const target = new Date(`${fechaLimpia}T12:00:00`);
    return target >= dRef && target <= dMax;
  }

  return true;
}

/**
 * REQ-1TO1-003E: Motor Jerárquico Canónico de Avance Real y % Meta (EVM Proyectado)
 * Pondera Paquetes de Trabajo (WP) e Hitos WBS según su peso (Peso_Ponderado_Pct)
 * o esfuerzo (horas estimadas) o cronograma planificado (Fecha_Inicio_Plan a Fecha_Fin_Plan).
 */
export function calcularAvancesProyectoCanonica(
  proyecto: CanonicalProyecto | unknown,
  hitos: unknown[] = [],
  tareas: unknown[] = []
): { avanceReal: number; avanceTotalProyectado: number } {
  if (!proyecto) return { avanceReal: 0, avanceTotalProyectado: 0 };
  const proyRec = (typeof proyecto === 'object' && proyecto !== null) ? (proyecto as Record<string, unknown>) : {};
  const proyCode = String(proyRec.codigo_legado || proyRec.id || proyRec.ID_Proyecto || '').trim().toUpperCase();
  const proyId = String(proyRec.id || '').trim().toUpperCase();

  // Filtrar hitos del proyecto (resolución biunívoca código legado + UUID)
  const hitosProy = hitos.map((h) => (typeof h === 'object' && h !== null ? (h as Record<string, unknown>) : {})).filter((h) => {
    const pCode = String(h.proyecto_codigo || h.proyecto_id || h.id_proyecto || h.ID_Proyecto || '').trim().toUpperCase();
    return pCode === proyCode || (proyId !== '' && pCode === proyId);
  });

  const hitosIds = new Set(hitosProy.map((h) => String(h.codigo_legado || h.id || h.ID_Hito || '').trim().toUpperCase()));

  // Filtrar tareas del proyecto (resolución biunívoca código legado + UUID + hitos asociados)
  const tareasProy = tareas.map((t) => (typeof t === 'object' && t !== null ? (t as Record<string, unknown>) : {})).filter((t) => {
    const tProy = String(t.proyecto_codigo || t.proyecto_id || t.id_proyecto || t.ID_Proyecto || '').trim().toUpperCase();
    const tHito = String(t.hito_codigo || t.id_hito || t.ID_Hito || '').trim().toUpperCase();
    return tProy === proyCode || (proyId !== '' && tProy === proyId) || hitosIds.has(tHito) || (tHito && tHito.startsWith(proyCode));
  });

  // Caso 1: Proyecto con Hitos WBS
  if (hitosProy.length > 0) {
    // 1. Determinar pesos de hitos
    let totalManual = 0;
    let hasManual = false;
    const manualWeights: Record<string, number> = {};

    hitosProy.forEach((h) => {
      const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
      const val = parseFloat(String(h.peso_pct || h.peso_ponderado_pct || h.Peso_Ponderado_Pct || 0));
      if (!isNaN(val) && val > 0) {
        manualWeights[hId] = val;
        totalManual += val;
        hasManual = true;
      } else {
        manualWeights[hId] = 0;
      }
    });

    const pesos: Record<string, number> = {};
    if (hasManual && totalManual > 0) {
      hitosProy.forEach((h) => {
        const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
        pesos[hId] = manualWeights[hId] / totalManual;
      });
    } else {
      // Criterio A: Por esfuerzo de tareas asociadas
      const horasPorHito: Record<string, number> = {};
      let totalHoras = 0;
      hitosProy.forEach((h) => {
        const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
        const tareasHito = tareasProy.filter((t) => {
          const tH = String(t.hito_codigo || t.id_hito || t.ID_Hito || '').trim();
          return tH === hId;
        });
        const sumHoras = tareasHito.reduce((acc, t) => {
          const hEst = parseFloat(String(t.horas_estimadas || t.Horas_Estimadas || 0));
          return acc + (!isNaN(hEst) && hEst > 0 ? hEst : 0);
        }, 0);
        horasPorHito[hId] = sumHoras;
        totalHoras += sumHoras;
      });

      if (totalHoras > 0) {
        hitosProy.forEach((h) => {
          const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
          pesos[hId] = horasPorHito[hId] / totalHoras;
        });
      } else {
        // Criterio B: Equitativo 1 / N
        const pesoEq = 1 / hitosProy.length;
        hitosProy.forEach((h) => {
          const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
          pesos[hId] = pesoEq;
        });
      }
    }

    let avanceRealSuma = 0;
    let pesoCompletados = 0;
    let hitoActivo: { hito: Record<string, unknown>; peso: number; avance: number } | null = null;

    hitosProy.forEach((h) => {
      const hId = String(h.codigo_legado || h.id || h.ID_Hito || '').trim();
      const pesoH = pesos[hId] || 0;

      // Avance del hito
      const tareasHito = tareasProy.filter((t) => {
        const tH = String(t.hito_codigo || t.id_hito || t.ID_Hito || '').trim();
        return tH === hId;
      });

      let avH = 0;
      if (h.estado === '04_Completado' || h.estado === 'Completado' || h.Estado === '04_Completado') {
        avH = 100;
      } else if (tareasHito.length > 0) {
        const sumTar = tareasHito.reduce((acc, t) => {
          const isComp = t.estado === '04_Completado' || t.estado_tarea === '04_Completado';
          return acc + (isComp ? 100 : (t.estado === '03_En_Proceso' ? 50 : 0));
        }, 0);
        avH = Math.round(sumTar / tareasHito.length);
      } else {
        avH = parseFloat(String(h.avance_real_pct || h.Avance_Real_Pct || 0));
        if (avH > 0 && avH <= 1) avH *= 100;
      }

      avanceRealSuma += (avH * pesoH);

      if (avH >= 100) {
        pesoCompletados += (pesoH * 100);
      } else if (!hitoActivo) {
        hitoActivo = { hito: h, peso: pesoH, avance: avH };
      }
    });

    let metaCalculada = 0;
    if (hitoActivo !== null) {
      const hActivo: { hito: Record<string, unknown>; peso: number; avance: number } = hitoActivo;
      metaCalculada = pesoCompletados + (hActivo.peso * 100);
    } else {
      metaCalculada = 100;
    }

    const avRealFinal = Math.min(Math.max(Math.round(avanceRealSuma), 0), 100);
    const avMetaFinal = Math.min(Math.max(Math.round(metaCalculada), avRealFinal), 100);

    return {
      avanceReal: avRealFinal,
      avanceTotalProyectado: avMetaFinal
    };
  }

  // Caso 2: Sin Hitos pero con Tareas directas
  if (tareasProy.length > 0) {
    const tareasComp = tareasProy.filter((t) => t.estado === '04_Completado' || t.estado_tarea === '04_Completado').length;
    const tareasProc = tareasProy.filter((t) => t.estado === '03_En_Proceso' || t.estado_tarea === '03_En_Proceso').length;
    const sumaTar = (tareasComp * 100) + (tareasProc * 50);
    const avTarReal = Math.round(sumaTar / tareasProy.length);
    const metaTasks = (tareasComp === tareasProy.length)
      ? 100
      : Math.round(((tareasComp + 1) / tareasProy.length) * 100);

    const realFinal = Math.min(Math.max(avTarReal, 0), 100);
    const metaFinal = Math.min(Math.max(metaTasks, realFinal), 100);

    return {
      avanceReal: realFinal,
      avanceTotalProyectado: metaFinal
    };
  }

  // Caso 3: Sin hitos ni tareas - Proyección según cronograma planificado (Fecha_Inicio_Plan a Fecha_Fin_Plan)
  const fIni = String(proyRec.fecha_inicio || proyRec.Fecha_Inicio_Plan || '');
  const fFin = String(proyRec.fecha_fin || proyRec.Fecha_Fin_Plan || '');
  let metaCronograma = 0;
  if (fIni && fFin) {
    const tIni = new Date(fIni).getTime();
    const tFin = new Date(fFin).getTime();
    const tNow = Date.now();
    if (!isNaN(tIni) && !isNaN(tFin) && tFin > tIni) {
      const diasTotales = tFin - tIni;
      const diasPasados = Math.max(0, Math.min(tNow - tIni, diasTotales));
      metaCronograma = Math.round((diasPasados / diasTotales) * 100);
    }
  }

  const rawAvance = parseFloat(String(proyRec.avance_pct || proyRec.Avance_Real_Pct || 0));
  const avDirecto = Math.min(Math.max(Math.round(rawAvance > 1 ? rawAvance : rawAvance * 100), 0), 100);
  const metaFinal = Math.min(Math.max(metaCronograma || avDirecto, avDirecto), 100);

  return {
    avanceReal: avDirecto,
    avanceTotalProyectado: metaFinal
  };
}

/**
 * Normaliza cualquier objeto de Nota (legacy Sheets o IndexedDB snake_case)
 * Garantiza nota modular compuesta (texto + checklist + wishlist simultáneos),
 * soporte de blocks dinámicos y tolerancia a fallos en strings JSON.
 */
export function normalizeNota(raw: unknown): NotaRecord {
  if (!raw || typeof raw !== 'object') {
    const now = new Date().toISOString();
    return {
      id: generateSafeUUID(),
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'NOT-00000',
      titulo: 'Nota sin título',
      contenido_markdown: '',
      tipo_nota: 'TEXTO',
      checklists_json: [],
      color_tema: 'default',
      es_fijada: false,
      block_nombre: undefined,
      adjuntos_drive_json: [],
      enlaces_entidades_json: [],
      etiquetas: [],
      created_at: now,
      updated_at: now,
      version: 1,
      sync_status: 'synced'
    };
  }

  // Deserializador seguro de arrays
  const parseArray = <T>(val: unknown): T[] => {
    if (Array.isArray(val)) return val;
    if (typeof val === 'string' && val.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(val);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return [];
  };

  // Checklists
  const rawChecklists = parseArray<Record<string, unknown>>(
    getProp(raw, 'checklists_json', 'Checklists_JSON', 'checklistsJson', 'Checklist', 'checklist')
  );
  const checklists_json: ChecklistItem[] = rawChecklists.map((c, idx) => ({
    id: String(c.id || `chk_${idx + 1}`),
    texto: String(c.texto || c.text || c.nombre || '').trim(),
    completado: Boolean(c.completado || c.completed || c.done)
  }));

  // Wishlist Meta
  let rawWishlist = getProp(raw, 'wishlist_json', 'Wishlist_JSON', 'wishlistJson', 'WishlistMeta', 'wishlistMeta');
  if (typeof rawWishlist === 'string' && rawWishlist.trim().startsWith('{')) {
    try {
      rawWishlist = JSON.parse(rawWishlist);
    } catch {
      rawWishlist = undefined;
    }
  }

  let wishlist_json: WishlistMeta | undefined = undefined;
  if (rawWishlist && typeof rawWishlist === 'object') {
    const rw = rawWishlist as Record<string, unknown>;
    const costoEstimado = Number(
      rw.costoEstimado ?? rw.costo_estimado ?? rw.Costo_Estimado ?? 0
    );
    const montoRealGastado = Number(
      rw.montoRealGastado ?? rw.monto_real_gastado ?? rw.Monto_Real_Gastado ?? 0
    );
    const tienePropiedadesRelevantes =
      costoEstimado > 0 ||
      montoRealGastado > 0 ||
      Boolean(rw.urlReferencia || rw.enlaceReferencia) ||
      Boolean(rw.estado || rw.estadoDeseo);

    if (tienePropiedadesRelevantes) {
      wishlist_json = {
        costoEstimado: isNaN(costoEstimado) ? 0 : costoEstimado,
        montoRealGastado: isNaN(montoRealGastado) ? 0 : montoRealGastado,
        moneda: (rw.moneda === 'USD' ? 'USD' : 'PEN') as 'PEN' | 'USD',
        prioridad: String(rw.prioridad || rw.nivelDeseo || 'MEDIA').toUpperCase() as WishlistMeta['prioridad'],
        comprado: Boolean(rw.comprado || rw.comprada || (montoRealGastado > 0 && montoRealGastado >= costoEstimado)),
        urlReferencia: String(rw.urlReferencia || rw.enlaceReferencia || rw.url_referencia || ''),
        tienda: String(rw.tienda || ''),
        estado: String(rw.estado || rw.estadoDeseo || 'DESEADO'),
        estadoDeseo: String(rw.estadoDeseo || rw.estado || 'DESEADO')
      };
    }
  }

  // Adjuntos Drive
  const rawAdjuntos = parseArray<Record<string, unknown>>(
    getProp(raw, 'adjuntos_drive_json', 'Adjuntos_Drive_JSON', 'adjuntosDriveJson', 'Adjuntos', 'adjuntos')
  );
  const adjuntos_drive_json: AdjuntoDrive[] = rawAdjuntos.map((a, idx) => {
    const rawTamano = Number(a.tamano_bytes);
    const base: AdjuntoDrive = {
      id: String(a.id || `adj_${idx + 1}`),
      nombre: String(a.nombre || a.name || 'Archivo Adjunto'),
      url: String(a.url || a.link || ''),
      mimeType: String(a.mimeType || a.mime_type || a.tipo || 'application/octet-stream')
    };
    if (a.tamano_bytes !== undefined && Number.isFinite(rawTamano) && rawTamano >= 0) {
      base.tamano_bytes = Math.trunc(rawTamano);
    }
    return base;
  });

  // Enlaces a entidades
  const rawEnlaces = parseArray<Record<string, unknown>>(
    getProp(raw, 'enlaces_entidades_json', 'Enlaces_Entidades_JSON', 'enlacesEntidadesJson', 'Vinculos_JSON', 'Vinculos', 'vinculos')
  );
  const enlaces_entidades_json: VinculoEntidad[] = rawEnlaces
    .map((e): VinculoEntidad | null => {
      if (!e || typeof e !== 'object') return null;
      const rawTipo = String(e.tipo || 'PROYECTO').toUpperCase();
      const tipo = (['PROYECTO', 'HITO', 'TAREA', 'ACTIVIDAD', 'HABITO', 'META', 'GASTO', 'INGRESO', 'CUOTA', 'EVENTO_GCAL', 'IDEA', 'FINANZAS', 'NOTA'].includes(rawTipo)
        ? rawTipo
        : 'PROYECTO') as TipoEntidadVinculable;
      const codigo = String(e.codigo || e.code || '').trim();
      const titulo = String(e.titulo || e.title || e.nombre || codigo || 'Sin Título').trim();
      const id_entidad = e.id_entidad ? String(e.id_entidad) : undefined;
      return codigo ? { tipo, codigo, titulo, id_entidad } : null;
    })
    .filter((e): e is VinculoEntidad => e !== null);

  // Etiquetas
  let rawEtiquetas = getProp<unknown>(raw, 'etiquetas', 'Etiquetas', 'etiquetasJson', 'Etiquetas_JSON', 'tags', 'Tags');
  let etiquetasArr: unknown[] = [];
  if (typeof rawEtiquetas === 'string') {
    try {
      const parsed = JSON.parse(rawEtiquetas);
      etiquetasArr = Array.isArray(parsed) ? parsed : rawEtiquetas.split(',');
    } catch {
      etiquetasArr = rawEtiquetas.split(',');
    }
  } else if (Array.isArray(rawEtiquetas)) {
    etiquetasArr = rawEtiquetas;
  }
  const etiquetas: string[] = etiquetasArr
    .map((t) => String(t).trim().toLowerCase().replace(/^#+/, ''))
    .filter((t) => t.length > 0);

  // Block / Cuaderno agrupador (usuario o inferencia limpia)
  let block_nombre: string | undefined = getProp(raw, 'block_nombre', 'Block_Nombre', 'cuaderno', 'categoria');
  if (typeof block_nombre === 'string') {
    block_nombre = block_nombre.trim() || undefined;
  }

  const nowIso = new Date().toISOString();
  const id = String(getProp(raw, 'id', 'ID_Nota', 'idNota', 'codigo_legado') ?? generateSafeUUID());
  const codigo_legado = String(getProp(raw, 'codigo_legado', 'ID_Nota', 'idNota') ?? 'NOT-00000');
  const titulo = String(getProp(raw, 'titulo', 'Titulo') ?? 'Nota sin título').trim() || 'Nota sin título';
  const contenido_markdown = String(getProp(raw, 'contenido_markdown', 'Contenido_Markdown', 'contenido', 'contenidoMarkdown') ?? '');
  const tipo_nota = String(getProp(raw, 'tipo_nota', 'Tipo_Nota', 'tipoNota') ?? 'TEXTO');
  const color_tema = String(getProp(raw, 'color_tema', 'Color_Tema', 'colorTema', 'color', 'Color') ?? 'default');
  const es_fijada = Boolean(getProp(raw, 'es_fijada', 'Es_Fijada', 'esFijada', 'fijada', 'Fijada'));
  const user_id = String(getProp(raw, 'user_id', 'user_Id', 'userId') ?? '00000000-0000-0000-0000-000000000001');
  const created_at = String(getProp(raw, 'created_at', 'Fecha_Creacion', 'fecha_creacion') ?? nowIso);
  const updated_at = String(getProp(raw, 'updated_at', 'Fecha_Actualizacion', 'fecha_actualizacion') ?? nowIso);
  const version = Number(getProp(raw, 'version', 'Version') ?? 1);
  const sync_status = (getProp(raw, 'sync_status', 'Sync_Status') ?? 'synced') as SyncStatus;

  return {
    id,
    user_id,
    codigo_legado,
    titulo,
    contenido_markdown,
    tipo_nota,
    checklists_json,
    wishlist_json,
    color_tema,
    color: color_tema,
    es_fijada,
    fijada: es_fijada,
    block_nombre,
    adjuntos_drive_json,
    enlaces_entidades_json,
    etiquetas,
    created_at,
    updated_at,
    version,
    sync_status
  };
}

// ============================================================================
// MOTOR DE DEDUPLICACIÓN Y FUSIÓN CANÓNICA (REQ-VISTA-360-DEDUPLICATION-AUDIT-89)
// ============================================================================

/**
 * Detecta si un ID primario corresponde al patrón determinista de semilla local
 * (ej. p0000000-0000-0000-0000-000000000001, h0000..., t0000..., etc.).
 */
export function esUuidSemilla(id: unknown): boolean {
  if (typeof id !== 'string') return false;
  return /^[a-z]0000000-0000-0000-0000-\d{12}$/i.test(id.trim());
}

/**
 * Extrae la clave de identidad canónica de negocio de cualquier entidad PMO / Life OS,
 * priorizando `codigo_legado` o los identificadores semánticos (`ID_Proyecto`, `ID_Hito`,
 * `ID_Elemento_WBS`, `ID_Tarea`, etc.) sobre el UUID técnico (`id`).
 */
export function extraerCodigoCanonico(entidad: unknown): string {
  if (!entidad || typeof entidad !== 'object') return '';
  const rawCode = getProp<string>(
    entidad,
    'codigo_legado',
    'ID_Proyecto',
    'ID_Elemento_WBS',
    'ID_Hito',
    'ID_Tarea',
    'ID_Subtarea',
    'ID_Actividad',
    'ID_Gasto',
    'ID_Ingreso',
    'ID_Nota',
    'ID_Idea',
    'ID_Cuota',
    'ID_Meta',
    'ID_Hito_Plan',
    'id'
  );
  return String(rawCode ?? '').trim().toUpperCase();
}

/**
 * Fusiona dos registros que representan la misma entidad canónica (`codigo_legado`),
 * preservando mutaciones locales pendientes (`sync_status === 'pending'`), el UUID real
 * de Supabase frente a UUIDs sintéticos de semilla, y enriqueciendo códigos relacionales
 * (`proyecto_codigo`, `hito_codigo`, `fase_asociada`, `wbs_code`) para evitar pérdida de vínculos.
 */
export function fusionarRegistrosDuplicados<T extends object>(a: T, b: T): T {
  if (!a) return b;
  if (!b) return a;

  const aRec = a as Record<string, unknown>;
  const bRec = b as Record<string, unknown>;

  const aPending = aRec.sync_status === 'pending';
  const bPending = bRec.sync_status === 'pending';

  const aEsSemilla = esUuidSemilla(String(aRec.id || ''));
  const bEsSemilla = esUuidSemilla(String(bRec.id || ''));

  let ganador: T = b;
  let secundario: T = a;

  if (aPending && !bPending) {
    ganador = a;
    secundario = b;
  } else if (bPending && !aPending) {
    ganador = b;
    secundario = a;
  } else if (!aEsSemilla && bEsSemilla) {
    ganador = a;
    secundario = b;
  } else if (!bEsSemilla && aEsSemilla) {
    ganador = b;
    secundario = a;
  } else {
    const aRec = a as Record<string, unknown>;
    const bRec = b as Record<string, unknown>;
    const tA = aRec.updated_at ? new Date(String(aRec.updated_at)).getTime() : 0;
    const tB = bRec.updated_at ? new Date(String(bRec.updated_at)).getTime() : 0;
    if (tA > tB) {
      ganador = a;
      secundario = b;
    }
  }

  const resultado: Record<string, unknown> = {
    ...(secundario as unknown as Record<string, unknown>),
    ...(ganador as unknown as Record<string, unknown>)
  };

  // Conservar propiedades no vacías del registro secundario cuando en el ganador vienen nulas o vacías
  const ganadorRec = ganador as Record<string, unknown>;
  const secundarioRec = secundario as Record<string, unknown>;
  for (const key of Object.keys(secundario)) {
    const valGanador = ganadorRec[key];
    const valSecundario = secundarioRec[key];
    if (
      (valGanador === undefined || valGanador === null || valGanador === '') &&
      valSecundario !== undefined &&
      valSecundario !== null &&
      valSecundario !== ''
    ) {
      resultado[key] = valSecundario;
    }
  }

  // Asegurar que prevalezca el UUID real de servidor sobre el UUID placeholder de semilla
  if (esUuidSemilla(String(resultado.id || ''))) {
    if (!aEsSemilla && aRec.id) resultado.id = aRec.id;
    else if (!bEsSemilla && bRec.id) resultado.id = bRec.id;
  }

  return resultado as T;
}

/**
 * Deduplica una colección de entidades por su código canónico (`codigo_legado` / `ID_*` / `id`),
 * fusionando de forma determinista cualquier par de registros con distinto UUID pero igual código.
 */
export function deduplicarPorCodigoCanonico<T extends object>(items: T[] | undefined | null): T[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const mapa = new Map<string, T>();

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const clave = extraerCodigoCanonico(item);
    if (!clave) {
      const fallbackKey = `__ANON_${mapa.size}`;
      mapa.set(fallbackKey, item);
      continue;
    }
    if (mapa.has(clave)) {
      const previo = mapa.get(clave)!;
      mapa.set(clave, fusionarRegistrosDuplicados(previo, item));
    } else {
      mapa.set(clave, item);
    }
  }

  return Array.from(mapa.values());
}

/**
 * Deduplica metas y planes estratégicos (`metas_planes`) tanto por `codigo_legado` (`MET-XXX`)
 * como por `nombre_meta` normalizado, evitando duplicaciones generadas por autopromoción
 * concurrente o sincronización con Supabase.
 */
export function deduplicarMetasPlanes<T extends object>(metas: T[] | undefined | null): T[] {
  if (!Array.isArray(metas) || metas.length === 0) return [];
  const porCodigo = deduplicarPorCodigoCanonico(metas);
  const porNombre = new Map<string, T>();

  for (const meta of porCodigo) {
    const metaRec = meta as Record<string, unknown>;
    const rawNombre = String(metaRec.nombre_meta || metaRec.nombre || '').trim().toUpperCase();
    const clave = rawNombre || extraerCodigoCanonico(meta) || String(metaRec.id || '');
    if (!clave) continue;

    if (porNombre.has(clave)) {
      const previo = porNombre.get(clave)!;
      const previoRec = previo as Record<string, unknown>;
      const fusionado = fusionarRegistrosDuplicados(previo, meta);
      // Preservar el código correlativo menor (ej. MET-001 frente a MET-015) y el mayor acumulado
      const codPrev = String(previoRec.codigo_legado || '').trim();
      const codAct = String(metaRec.codigo_legado || '').trim();
      if (codPrev && codAct && codPrev.localeCompare(codAct, undefined, { numeric: true }) < 0) {
        (fusionado as Record<string, unknown>).codigo_legado = codPrev;
      }
      const acumPrev = Number(previoRec.valor_acumulado_actual || 0);
      const acumAct = Number(metaRec.valor_acumulado_actual || 0);
      if (Math.max(acumPrev, acumAct) > 0) {
        (fusionado as Record<string, unknown>).valor_acumulado_actual = Math.max(acumPrev, acumAct);
      }
      porNombre.set(clave, fusionado);
    } else {
      porNombre.set(clave, meta);
    }
  }

  return Array.from(porNombre.values());
}

/**
 * Deduplica hitos de planes de acción (`planes_accion_hitos`) por clave compuesta
 * `meta_id::(titulo_hito || codigo_legado)`, ya que distintos planes pueden compartir `HIT-PLN-001`.
 */
export function deduplicarHitosPlan<T extends object>(hitos: T[] | undefined | null): T[] {
  if (!Array.isArray(hitos) || hitos.length === 0) return [];
  const mapa = new Map<string, T>();

  for (const h of hitos) {
    if (!h || typeof h !== 'object') continue;
    const hRec = h as Record<string, unknown>;
    const metaId = String(hRec.meta_id || '').trim().toUpperCase();
    const subKey = String(hRec.titulo_hito || hRec.codigo_legado || hRec.id || '').trim().toUpperCase();
    const clave = `${metaId}::${subKey}`;
    if (mapa.has(clave)) {
      mapa.set(clave, fusionarRegistrosDuplicados(mapa.get(clave)!, h));
    } else {
      mapa.set(clave, h);
    }
  }

  return Array.from(mapa.values());
}

/**
 * Deduplica vínculos N:M (`habitos_metas_vinculos`) por par único `meta_id::habito_id`.
 */
export function deduplicarVinculosMeta<T extends object>(vinculos: T[] | undefined | null): T[] {
  if (!Array.isArray(vinculos) || vinculos.length === 0) return [];
  const mapa = new Map<string, T>();

  for (const v of vinculos) {
    if (!v || typeof v !== 'object') continue;
    const vRec = v as Record<string, unknown>;
    const metaId = String(vRec.meta_id || '').trim().toUpperCase();
    const habitoId = String(vRec.habito_id || '').trim().toUpperCase();
    if (!metaId || !habitoId) continue;
    const clave = `${metaId}::${habitoId}`;
    if (mapa.has(clave)) {
      mapa.set(clave, fusionarRegistrosDuplicados(mapa.get(clave)!, v));
    } else {
      mapa.set(clave, v);
    }
  }

  return Array.from(mapa.values());
}

/**
 * REQ-SYS-004-NOTAS: Serializa una nota a texto plano limpio para el portapapeles.
 * Excluye IDs técnicos, UUIDs y metadatos de sincronización.
 * Parsea título, wishlist formateada, checklist como [x] / [ ], contenido Markdown y etiquetas como #tags.
 */
export function serializarNotaATextoPlano(nota: unknown): string {
  if (!nota || typeof nota !== 'object') return '';
  const notaRec = nota as Record<string, unknown>;
  if (!nota || typeof nota !== 'object') return '';
  const bloques: string[] = [];

  // 1. Título de la nota
  const titulo = String(notaRec.titulo || notaRec.Titulo || '').trim();
  if (titulo) bloques.push(titulo);

  // 2. Metadatos de Wishlist si existen
  const wish = (notaRec.wishlist_json || notaRec.WishlistMeta) as Record<string, unknown> | undefined;
  if (wish && typeof wish === 'object' && Number(wish.costoEstimado || 0) > 0) {
    const moneda = wish.moneda || 'PEN';
    const costo = Number(wish.costoEstimado || 0).toFixed(2);
    const estado = wish.estado || (wish.comprado ? 'Conseguido' : 'Pendiente');
    const lineasWish = [`Costo: ${moneda} ${costo} | Estado: ${estado}`];
    const enlace = wish.urlReferencia || wish.enlaceReferencia;
    if (enlace && String(enlace).trim()) {
      lineasWish.push(`Enlace: ${String(enlace).trim()}`);
    }
    bloques.push(lineasWish.join('\n'));
  }

  // 3. Ítems de Checklist marcados y pendientes
  const chks: Array<{ texto?: string; completado?: boolean }> = Array.isArray(notaRec.checklists_json)
    ? (notaRec.checklists_json as Array<{ texto?: string; completado?: boolean }>)
    : Array.isArray(notaRec.Checklist)
    ? (notaRec.Checklist as Array<{ texto?: string; completado?: boolean }>)
    : [];
  if (chks.length > 0) {
    const itemsList = chks
      .filter((c) => c && c.texto && String(c.texto).trim())
      .map((c) => `${c.completado ? '[x]' : '[ ]'} ${String(c.texto).trim()}`);
    if (itemsList.length > 0) {
      bloques.push(itemsList.join('\n'));
    }
  }

  // 4. Contenido Markdown o Texto Libre (omitiendo estructuras JSON internas)
  const contenido = String(notaRec.contenido_markdown || notaRec.Contenido || '').trim();
  if (contenido) {
    if (!contenido.startsWith('{') || !contenido.includes('"tipoEstructura"')) {
      bloques.push(contenido);
    }
  }

  // 5. Etiquetas formateadas con hashtag
  const tags: string[] = Array.isArray(notaRec.etiquetas)
    ? (notaRec.etiquetas as string[])
    : Array.isArray(notaRec.Etiquetas)
    ? (notaRec.Etiquetas as string[])
    : [];
  if (tags.length > 0) {
    const tagsLimpios = tags
      .filter((t) => typeof t === 'string' && t.trim())
      .map((t) => (t.trim().startsWith('#') ? t.trim() : `#${t.trim()}`));
    if (tagsLimpios.length > 0) {
      bloques.push(`Tags: ${tagsLimpios.join(' ')}`);
    }
  }

  return bloques.join('\n\n');
}

export interface DependenciaResuelta {
  codigo: string;
  nombre: string;
}

const UUID_DEPENDENCIA_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKENS_DEPENDENCIA_INVALIDOS = new Set([
  '',
  'NINGUNO',
  'NINGUNA',
  '0',
  '-',
  '—',
  'N/A',
  'NA',
  'NULL',
  'UNDEFINED',
  'NONE',
]);

function limpiarTokensDependencia(rawDep?: unknown): string[] {
  if (rawDep === null || rawDep === undefined) return [];
  const rawStr = String(rawDep).trim();
  if (!rawStr) return [];

  const tokens = rawStr
    .split(/[,;|]+/)
    .map((t) => t.trim())
    .filter((t) => {
      if (!t || t.includes('@')) return false;
      return !TOKENS_DEPENDENCIA_INVALIDOS.has(t.toUpperCase());
    });

  const vistos = new Set<string>();
  const unicos: string[] = [];
  for (const token of tokens) {
    const key = UUID_DEPENDENCIA_REGEX.test(token) ? token.toLowerCase() : token.toUpperCase();
    if (!vistos.has(key)) {
      vistos.add(key);
      unicos.push(UUID_DEPENDENCIA_REGEX.test(token) ? token.toLowerCase() : token.toUpperCase());
    }
  }
  return unicos;
}

function sanitizarDependenciaRaw(rawDep?: unknown): string | undefined {
  const tokens = limpiarTokensDependencia(rawDep);
  return tokens.length > 0 ? tokens.join(', ') : undefined;
}

/**
 * Resuelve tokens de dependencias (códigos TAR-XXX o UUIDs heredados) a objetos
 * canónicos { codigo, nombre }, filtrando ruido y suprimiendo UUIDs huérfanos.
 */
export function resolverDependenciasTarea(
  rawDep?: unknown,
  tareasLookupMap?: Map<string, { codigo: string; nombre: string }>
): DependenciaResuelta[] {
  const tokens = limpiarTokensDependencia(rawDep);
  if (tokens.length === 0) return [];

  const resueltas: DependenciaResuelta[] = [];
  const codigosVistos = new Set<string>();

  for (const token of tokens) {
    const esUuid = UUID_DEPENDENCIA_REGEX.test(token);
    const encontrado =
      tareasLookupMap?.get(token) ??
      tareasLookupMap?.get(token.toUpperCase()) ??
      tareasLookupMap?.get(token.toLowerCase());

    if (encontrado) {
      const codNorm = encontrado.codigo.trim().toUpperCase();
      if (codNorm && !codigosVistos.has(codNorm)) {
        codigosVistos.add(codNorm);
        resueltas.push({
          codigo: codNorm,
          nombre: encontrado.nombre || 'Tarea sin nombre',
        });
      }
      continue;
    }

    // Jamás exponer un UUID hexadecimal huérfano en la UI
    if (esUuid) continue;

    const codFallback = token.toUpperCase();
    if (!codigosVistos.has(codFallback)) {
      codigosVistos.add(codFallback);
      resueltas.push({
        codigo: codFallback,
        nombre: 'Tarea predecesora (no en vista activa)',
      });
    }
  }

  return resueltas;
}

/**
 * REQ-SYNC-41-EXEC: Generador de correlativo numérico anti-colisión seguro (MAX + 1).
 * Evita colisiones por conteos reducidos tras borrados o desfasajes entre múltiples dispositivos.
 */
export async function generarCodigoCorrelativoSeguro(
  tableRef:
    | {
        toArray?: () => Promise<Array<Record<string, unknown>>>;
        count?: () => Promise<number>;
        schema?: { idxByName?: Record<string, unknown> };
        orderBy?: (index: string) => { keys: () => Promise<unknown[]> };
      }
    | unknown,
  prefijo: string,
  padding: number = 3
): Promise<string> {
  try {
    const tRef = tableRef as
      | {
          toArray?: () => Promise<Array<Record<string, unknown>>>;
          count?: () => Promise<number>;
          schema?: { idxByName?: Record<string, unknown> };
          orderBy?: (index: string) => { keys: () => Promise<unknown[]> };
        }
      | null
      | undefined;

    const regex = new RegExp(`^${prefijo}-(\\d+)`, 'i');

    // REQ-NOTAS-11: Camino rápido indexado en navegador (evita deserializar Markdown/Base64 vía toArray)
    if (
      typeof indexedDB !== 'undefined' &&
      tRef &&
      typeof tRef.orderBy === 'function' &&
      Boolean(tRef.schema?.idxByName?.['codigo_legado'])
    ) {
      try {
        const keys = await tRef.orderBy('codigo_legado').keys();
        let maxNum = 0;
        for (const key of keys) {
          const cod = String(key ?? '');
          const m = cod.match(regex);
          if (m) {
            const num = parseInt(m[1], 10);
            if (!Number.isNaN(num) && num > maxNum) maxNum = num;
          }
        }
        return `${prefijo}-${String(maxNum + 1).padStart(padding, '0')}`;
      } catch {
        // Fallback seguro a toArray() si el índice no está disponible en el entorno actual
      }
    }

    if (!tRef || typeof tRef.toArray !== 'function') {
      const cnt = (await tRef?.count?.().catch(() => 0)) || 0;
      return `${prefijo}-${String(cnt + 1).padStart(padding, '0')}`;
    }
    const items = await tRef.toArray();
    let maxNum = 0;
    for (const item of items) {
      const cod = String(item.codigo_legado || item.codigo || item.id || '');
      const m = cod.match(regex);
      if (m) {
        const num = parseInt(m[1], 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
      }
    }
    return `${prefijo}-${String(maxNum + 1).padStart(padding, '0')}`;
  } catch {
    const cnt = (await (tableRef as { count?: () => Promise<number> })?.count?.().catch(() => 0)) || 0;
    return `${prefijo}-${String(cnt + 1).padStart(padding, '0')}`;
  }
}

/**
 * REQ-OPT-46-EXEC: Sanitizador estricto de URLs externas para enlaces <a href>.
 * Bloquea esquemas ejecutables o peligrosos (javascript:, data:, vbscript:, file:)
 * y garantiza protocolos web seguros (http://, https://, mailto:).
 */
export function sanitizarUrlExterna(url?: string | null): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;

  // Allowlist estricta de esquemas: https://, http://, mailto:
  if (/^mailto:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'mailto:' ? trimmed : undefined;
    } catch {
      return undefined;
    }
  }

  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    if (/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(\/.*)?$/i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return undefined;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return candidate;
    }
  } catch {
    return undefined;
  }

  return undefined;
}



