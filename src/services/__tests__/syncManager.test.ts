import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  db,
  LS_SEED_DISABLED_KEY,
  inicializarDatosSemillaSiVacio,
  purgarRegistrosSemillaSinteticos
} from '../../db/db';
import { syncManager, esEntornoEscritorioLocal, esUuidValido, esIdSemillaSintetico } from '../syncManager';
import {
  sanitizarProyectoPayload,
  sanitizarHitoPayload,
  sanitizarTareaPayload,
  sanitizarNotaPayload,
  sanitizarActividadPayload,
  sanitizarSubtareaPayload,
  sanitizarActividadInbound,
  sanitizarSubtareaInbound,
  sanitizarHitoInbound,
  sanitizarTareaInbound,
  sanitizarIdeaPayload,
  sanitizarIdeaInbound,
  sanitizeDate,
  isUuid,
  DEFAULT_USER_ID,
  resolverUserIdSeguro
} from '../syncPayloadSanitizer';
import type {
  ProyectoRecord,
  HitoWbsRecord,
  TareaRecord,
  NotaRecord,
  ActividadPersonal,
  SubtareaPaso,
  IdeaRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  HabitoLogRecord,
  TombstoneRecord
} from '../../types';

describe('REQ-SYNC-02: syncPayloadSanitizer (Sanitización Pura de Payloads)', () => {
  const dummyUser = '00000000-0000-0000-0000-000000000001';

  describe('1. Sanitización de Fechas y Helpers', () => {
    it('convierte strings vacíos o inválidos a null', () => {
      expect(sanitizeDate('')).toBeNull();
      expect(sanitizeDate('   ')).toBeNull();
      expect(sanitizeDate(undefined)).toBeNull();
      expect(sanitizeDate(null)).toBeNull();
      expect(sanitizeDate('fecha_invalida')).toBeNull();
    });

    it('extrae YYYY-MM-DD limpiamente de strings ISO', () => {
      expect(sanitizeDate('2026-10-19T15:30:00.000Z')).toBe('2026-10-19');
      expect(sanitizeDate('2026-03-31')).toBe('2026-03-31');
    });

    it('valida UUIDs correctamente con isUuid', () => {
      expect(isUuid('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
      expect(isUuid('PRO-001')).toBe(false);
      expect(isUuid('tar-123456789')).toBe(false);
      expect(isUuid('')).toBe(false);
    });
  });

  describe('2. Sanitización de Proyectos (sanitizarProyectoPayload)', () => {
    const proyBase: ProyectoRecord = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      user_id: dummyUser,
      codigo_legado: 'PRO-001',
      nombre_proyecto: 'Proyecto Certificación PMP',
      tipo_iniciativa: 'Social', // Inválido en PG CHECK
      categoria_tshirt: 'Heavy',
      magnitud_complejidad: 'Heavy',
      arquetipo_proyecto: '4_Carrera',
      estado_proyecto: '04_Cerrado', // Inválido en PG CHECK
      avance_real_pct: 0.65, // Escala 0..1
      fecha_inicio_plan: '', // String vacío
      fecha_fin_plan: '2026-11-30',
      ultima_revision: '',
      moneda_base: 'PEN',
      presupuesto_tope: 12500,
      costo_ejecutado_real_pen: 1500,
      costo_ejecutado_real_usd: 0,
      north_star_okr: 'Aprobar examen PMP',
      criterios_aceptacion_dod: 'Certificado obtenido',
      entregable_tangible_objeto: 'Diploma',
      fase_ciclo_vida: 'Planificacion', // Columna inexistente en PG
      health_status: '🟢 Saludable',
      health_motivo: 'Evaluado', // Columna inexistente en PG
      spi: 1.05, // Columna inexistente en PG
      cpi: 0.98, // Columna inexistente en PG
      terceros_involucrados: 'PMI',
      alcance_detallado_url_drive: '',
      updated_at: '2026-10-19T00:00:00Z',
      sync_status: 'pending'
    };

    it('omite columnas no relacionales que provocarían error 400', () => {
      const payload = sanitizarProyectoPayload(proyBase, dummyUser);
      expect(payload).not.toHaveProperty('fase_ciclo_vida');
      expect(payload).not.toHaveProperty('health_motivo');
      expect(payload).not.toHaveProperty('spi');
      expect(payload).not.toHaveProperty('cpi');
      expect(payload).not.toHaveProperty('categoria_tshirt');
    });

    it('convierte fechas vacías a null', () => {
      const payload = sanitizarProyectoPayload(proyBase, dummyUser);
      expect(payload.fecha_inicio_plan).toBeNull();
      expect(payload.ultima_revision).toBeNull();
      expect(payload.fecha_fin_plan).toBe('2026-11-30');
    });

    it('escala avance_real_pct de 0..1 a 0..100 entero', () => {
      const payload = sanitizarProyectoPayload(proyBase, dummyUser);
      expect(payload.avance_real_pct).toBe(65);
    });

    it('normaliza tipo_iniciativa y estado_proyecto a valores válidos en PostgreSQL', () => {
      const payload = sanitizarProyectoPayload(proyBase, dummyUser);
      expect(payload.tipo_iniciativa).toBe('Personal'); // 'Social' se normaliza a 'Personal'
      expect(payload.estado_proyecto).toBe('06_Cerrado'); // '04_Cerrado' se mapea a '06_Cerrado'
    });
  });

  describe('3. Sanitización de Hitos WBS (sanitizarHitoPayload)', () => {
    const proyectoMap = new Map<string, string>([
      ['PRO-001', '550e8400-e29b-41d4-a716-446655440001']
    ]);

    const hitoPaquete: HitoWbsRecord = {
      id: '550e8400-e29b-41d4-a716-446655440010',
      user_id: dummyUser,
      codigo_legado: 'WP-001',
      proyecto_id: 'PRO-001', // Código legado a resolver
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      wbs_code: '1.1',
      fase_asociada: '01_INICIACION', // Inválido en PG CHECK
      nombre_elemento: 'Diagnóstico Curricular',
      estado: '03_Completado',
      peso_pct: 0.15, // Mapear a peso_ponderado_pct y escalar a 15
      fecha_limite: '2026-03-31', // Mapear a fecha_limite_plan
      fecha_real_fin: '', // String vacío -> null
      presupuesto_asignado: 1500,
      duracion_estimada_dias: 15, // Columna inexistente en PG
      criterio_dod: 'Aprobación del syllabus', // Mapear a criterio_aceptacion_dod
      dependencia_hito_id: 'Ninguno', // String no UUID -> null
      entregable_link: 'https://drive.google.com', // Mapear a entregable_verificable_link
      updated_at: '2026-10-19T00:00:00Z',
      version: 1, // Columna inexistente en PG
      sync_status: 'pending'
    };

    const hitoMarcador: HitoWbsRecord = {
      ...hitoPaquete,
      id: '550e8400-e29b-41d4-a716-446655440011',
      codigo_legado: 'HIT-001',
      tipo_elemento_wbs: 'HITO_MARCADOR',
      presupuesto_asignado: 500 // Inconsistente con marcador
    };

    it('mapea correctamente los nombres de columnas relacionales de Postgres', () => {
      const payload = sanitizarHitoPayload(hitoPaquete, proyectoMap, dummyUser);
      expect(payload.peso_ponderado_pct).toBe(15);
      expect(payload.fecha_limite_plan).toBe('2026-03-31');
      expect(payload.criterio_aceptacion_dod).toBe('Aprobación del syllabus');
      expect(payload.entregable_verificable_link).toBe('https://drive.google.com');
      expect(payload).not.toHaveProperty('peso_pct');
      expect(payload).not.toHaveProperty('fecha_limite');
      expect(payload).not.toHaveProperty('criterio_dod');
      expect(payload).not.toHaveProperty('entregable_link');
    });

    it('omite columnas inexistentes como duracion_estimada_dias y version', () => {
      const payload = sanitizarHitoPayload(hitoPaquete, proyectoMap, dummyUser);
      expect(payload).not.toHaveProperty('duracion_estimada_dias');
      expect(payload).not.toHaveProperty('version');
    });

    it('resuelve proyecto_id al UUID correspondiente del mapa', () => {
      const payload = sanitizarHitoPayload(hitoPaquete, proyectoMap, dummyUser);
      expect(payload.proyecto_id).toBe('550e8400-e29b-41d4-a716-446655440001');
    });

    it('fuerza presupuesto_asignado a 0.00 en HITO_MARCADOR para respetar CHECK', () => {
      const payload = sanitizarHitoPayload(hitoMarcador, proyectoMap, dummyUser);
      expect(payload.presupuesto_asignado).toBe(0.00);
      expect(payload.tipo_elemento_wbs).toBe('HITO_MARCADOR');
    });

    it('normaliza fase_asociada de 01_INICIACION a Iniciacion', () => {
      const payload = sanitizarHitoPayload(hitoPaquete, proyectoMap, dummyUser);
      expect(payload.fase_asociada).toBe('Iniciacion');
    });

    it('descarta strings no UUID en dependencia_hito_id convirtiéndolos a null', () => {
      const payload = sanitizarHitoPayload(hitoPaquete, proyectoMap, dummyUser);
      expect(payload.dependencia_hito_id).toBeNull();
    });
  });

  describe('4. Sanitización de Tareas WBS (sanitizarTareaPayload)', () => {
    const proyectoMap = new Map<string, string>([
      ['PRO-001', '550e8400-e29b-41d4-a716-446655440001']
    ]);
    const hitoMap = new Map<string, string>([
      ['WP-001', '550e8400-e29b-41d4-a716-446655440010']
    ]);

    const tareaBase: TareaRecord = {
      id: '550e8400-e29b-41d4-a716-446655440020',
      user_id: dummyUser,
      codigo_legado: 'TAR-001',
      proyecto_codigo: 'PRO-001',
      hito_codigo: 'WP-001',
      nombre_tarea_actividad: 'Revisar material de lectura',
      estado_tarea: '03_En_Curso', // Normalizar a 03_En_Proceso
      prioridad_eisenhower: '01_P1_Alta',
      nivel_energia_requerido: 'Alta_Cognitiva_DeepWork',
      horas_estimadas: 2.5,
      horas_reales: 2.0,
      fecha_programada: '2026-10-19T09:00:00Z',
      agendado_calendar: 'Sí', // Mapear a agendado_en_calendar
      id_dependencia: 'TAR-000', // No UUID -> null
      responsable_ejecutor: 'Christopher',
      notas_impedimentos: 'Sin bloqueos',
      es_mav: true, // Columna inexistente en PG
      costo_real_pen: 50, // Columna inexistente en PG
      updated_at: '2026-10-19T00:00:00Z',
      sync_status: 'pending'
    };

    it('resuelve proyecto_id e hito_id a los UUIDs de Supabase', () => {
      const payload = sanitizarTareaPayload(tareaBase, proyectoMap, hitoMap, dummyUser);
      expect(payload.proyecto_id).toBe('550e8400-e29b-41d4-a716-446655440001');
      expect(payload.hito_id).toBe('550e8400-e29b-41d4-a716-446655440010');
    });

    it('incluye campos operativos es_mav y costo_real_pen bajo paridad REQ-SYNC-41-EXEC', () => {
      const payload = sanitizarTareaPayload(tareaBase, proyectoMap, hitoMap, dummyUser);
      expect(payload).toHaveProperty('es_mav', true);
      expect(payload).toHaveProperty('costo_real_pen', 50);
    });

    it('mapea agendado_calendar a agendado_en_calendar y normaliza estado', () => {
      const payload = sanitizarTareaPayload(tareaBase, proyectoMap, hitoMap, dummyUser);
      expect(payload.agendado_en_calendar).toBe('Sí');
      expect(payload.estado_tarea).toBe('03_En_Proceso');
      expect(payload.fecha_programada).toBe('2026-10-19');
    });

    it('omite fecha_completado del payload outbound hacia Supabase para prevenir PGRST204 (REQ-FIX-CAL-06)', () => {
      const tareaConFechaComp = {
        ...tareaBase,
        estado_tarea: '04_Completado',
        fecha_completado: '2026-11-25'
      };
      const payload = sanitizarTareaPayload(tareaConFechaComp, proyectoMap, hitoMap, dummyUser);
      expect('fecha_completado' in payload).toBe(false);
    });
  });

  describe('5. Sanitización de Notas (sanitizarNotaPayload)', () => {
    const notaBase: NotaRecord = {
      id: '550e8400-e29b-41d4-a716-446655440030',
      user_id: dummyUser,
      codigo_legado: 'NOT-00001',
      titulo: 'Nota Estratégica',
      contenido_markdown: '# Resumen ejecutivo',
      tipo_nota: 'CHECKLIST', // Campo virtual - omitir
      checklists_json: [{ id: 'c1', texto: 'Comprar libro', completado: true }],
      wishlist_json: undefined, // Debe sanitizarse a {}
      color_tema: 'sky',
      es_fijada: true,
      adjuntos_drive_json: [],
      enlaces_entidades_json: [],
      etiquetas: ['estrategia', 'pmp'],
      created_at: '2026-10-19T00:00:00Z',
      updated_at: '2026-10-19T00:00:00Z',
      version: 1, // Columna inexistente en PG
      sync_status: 'pending'
    };

    it('incluye tipo_nota, block_nombre y version bajo paridad REQ-SYNC-41-EXEC', () => {
      const payload = sanitizarNotaPayload(notaBase, dummyUser);
      expect(payload).toHaveProperty('tipo_nota', 'CHECKLIST');
      expect(payload).toHaveProperty('version', 1);
    });

    it('garantiza objetos y arrays válidos en campos JSONB NOT NULL', () => {
      const payload = sanitizarNotaPayload(notaBase, dummyUser);
      expect(payload.wishlist_json).toEqual({});
      expect(Array.isArray(payload.checklists_json)).toBe(true);
      expect(Array.isArray(payload.adjuntos_drive_json)).toBe(true);
      expect(Array.isArray(payload.enlaces_entidades_json)).toBe(true);
      expect(Array.isArray(payload.etiquetas)).toBe(true);
    });
  });

  describe('5b. Sanitización de Ideas (sanitizarIdeaPayload y sanitizarIdeaInbound)', () => {
    const ideaBase: IdeaRecord = {
      id: '550e8400-e29b-41d4-a716-446655440099',
      user_id: dummyUser,
      codigo_legado: 'IDE-261124-ABCD',
      enunciado_idea: 'Rediseñar el módulo de finanzas con Tailwind',
      detalle_contexto: 'Usar componentes Bento con estética Cobalt A.2.2',
      tipo_captura: 'VOZ',
      estado: 'INCUBANDO',
      fecha_captura: '2026-11-24T10:00:00Z',
      updated_at: '2026-11-24T10:00:00Z',
      sync_status: 'pending'
    };

    it('mapea tipo_captura VOZ a AUDIO y estado INCUBANDO a Incubacion en outbound', () => {
      const payload = sanitizarIdeaPayload(ideaBase, dummyUser);
      expect(payload.tipo_captura).toBe('AUDIO');
      expect(payload.estado).toBe('Incubacion');
      expect(payload.sync_status).toBe('synced');
    });

    it('omite url_adjunto_drive superior a 500KB para evitar HTTP 413 Payload Too Large', () => {
      const ideaPesada: IdeaRecord = {
        ...ideaBase,
        url_adjunto_drive: 'data:image/png;base64,' + 'A'.repeat(600 * 1024)
      };
      const payload = sanitizarIdeaPayload(ideaPesada, dummyUser);
      expect(payload.url_adjunto_drive).toBeNull();
    });

    it('sanitizarIdeaInbound normaliza tipos remotos de regreso al modelo local', () => {
      const remoto = {
        id: '550e8400-e29b-41d4-a716-446655440099',
        user_id: dummyUser,
        codigo_legado: 'IDE-261124-ABCD',
        enunciado_idea: 'Rediseñar el módulo de finanzas',
        tipo_captura: 'AUDIO',
        estado: 'Incubacion',
        clarificacion_ia: { sugerencia: 'Crear hito' },
        updated_at: '2026-11-24T12:00:00Z'
      };
      const local = sanitizarIdeaInbound(remoto);
      expect(local.tipo_captura).toBe('VOZ');
      expect(local.estado).toBe('INCUBANDO');
      expect(local.clarificacion_ia).toContain('sugerencia');
      expect(local.sync_status).toBe('synced');
    });
  });

  describe('6. Sanitización de Actividades Personales (sanitizarActividadPayload)', () => {
    const actBase: ActividadPersonal = {
      id: '550e8400-e29b-41d4-a716-446655440040',
      user_id: dummyUser,
      codigo_legado: 'ACT-001',
      nombre_actividad: 'Meditación Matutina',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: 'PERSONAL_DESCANSO',
      estado: '03_En_Curso', // Normalizar a 03_En_Proceso
      racha_actual: 5,
      fecha_programada: '2026-10-19T07:00:00Z',
      duracion_horas: 0.5,
      agendado_calendar: 'Sí',
      updated_at: '2026-10-19T00:00:00Z',
      version: 1,
      sync_status: 'pending'
    };

    it('sanitiza tipos, normaliza estado y fechas limpiamente', () => {
      const payload = sanitizarActividadPayload(actBase, dummyUser);
      expect(payload.nombre).toBe('Meditación Matutina');
      expect(payload.estado).toBe('03_En_Proceso');
      expect(payload.fecha_programada).toBe('2026-10-19');
      expect(payload.tipo_registro).toBe('HABITUAL');
      expect(payload.meta_objetivo_total).toBe(0);
    });
  });

  describe('7. Sanitización de Subtareas (sanitizarSubtareaPayload)', () => {
    const tareaMap = new Map<string, string>([
      ['TAR-001', '550e8400-e29b-41d4-a716-446655440020']
    ]);
    const actividadMap = new Map<string, string>([
      ['ACT-001', '550e8400-e29b-41d4-a716-446655440040']
    ]);

    const subBase: SubtareaPaso = {
      id: '550e8400-e29b-41d4-a716-446655440050',
      user_id: dummyUser,
      codigo_legado: 'SUB-001',
      id_padre_vinculado: 'TAR-001',
      tipo_padre: 'TAREA',
      numero_paso: 1,
      descripcion_paso: 'Paso 1 del procedimiento',
      completado: true,
      fecha_completado: '2026-10-19T10:00:00Z',
      updated_at: '2026-10-19T00:00:00Z',
      version: 1,
      sync_status: 'pending'
    };

    it('resuelve tarea_id a UUID y mantiene actividad_id como null', () => {
      const payload = sanitizarSubtareaPayload(subBase, tareaMap, actividadMap, dummyUser);
      expect(payload.tarea_id).toBe('550e8400-e29b-41d4-a716-446655440020');
      expect(payload.actividad_id).toBeNull();
      expect(payload).not.toHaveProperty('id_padre_vinculado');
      expect(payload).not.toHaveProperty('tipo_padre');
    });

    it('resuelve actividad_id a UUID cuando el padre es ACT-XXX', () => {
      const subAct: SubtareaPaso = {
        ...subBase,
        id_padre_vinculado: 'ACT-001',
        tipo_padre: 'ACTIVIDAD'
      };
      const payload = sanitizarSubtareaPayload(subAct, tareaMap, actividadMap, dummyUser);
      expect(payload.actividad_id).toBe('550e8400-e29b-41d4-a716-446655440040');
      expect(payload.tarea_id).toBeNull();
    });
  });

  describe('8. Sanitización Inbound de Actividades (sanitizarActividadInbound) [REQ-FIX-01]', () => {
    it('mapea nombre a nombre_actividad y preserva campos locales críticos', () => {
      const remoto = {
        id: 'a0000000-0000-0000-0000-000000000001',
        user_id: dummyUser,
        codigo_legado: 'ACT-001',
        nombre: 'Entrenamiento de fuerza en gimnasio',
        tipo_registro: 'HABITUAL',
        categoria_vida: 'SALUD_DEPORTE',
        meta_macro_nombre: 'Acondicionamiento Físico',
        estado: '03_En_Proceso',
        racha_actual: 5,
        fecha_programada: '2026-11-06',
        hora_inicio: '06:30',
        duracion_horas: 1.0,
        agendado_calendar: 'Sí',
        updated_at: '2026-11-06T10:00:00Z'
      };

      const localPrevio = {
        id: 'a0000000-0000-0000-0000-000000000001',
        user_id: dummyUser,
        codigo_legado: 'ACT-001',
        nombre_actividad: 'Entrenamiento de fuerza en gimnasio',
        tipo_compromiso: 'HABITO_MANTENIMIENTO',
        categoria_vida: 'SALUD_DEPORTE',
        frecuencia_ciclo: 'DIARIA',
        regla_repeticion: 'L-V',
        notas_checklist: '- [x] Calentamiento\n- [ ] Series',
        icono: 'Dumbbell',
        monto_gasto_asociado: 50
      };

      const inbound = sanitizarActividadInbound(remoto, localPrevio);
      expect(inbound.nombre_actividad).toBe('Entrenamiento de fuerza en gimnasio');
      expect(inbound.tipo_compromiso).toBe('HABITO_MANTENIMIENTO'); // Preserva subtipo local específico
      expect(inbound.frecuencia_ciclo).toBe('DIARIA');
      expect(inbound.regla_repeticion).toBe('L-V');
      expect(inbound.notas_checklist).toBe('- [x] Calentamiento\n- [ ] Series');
      expect((inbound as any).icono).toBe('Dumbbell');
      expect(inbound.monto_gasto_asociado).toBe(50);
      expect(inbound.sync_status).toBe('synced');
    });

    it('genera defaults seguros si no existe registro previo local', () => {
      const remoto = {
        id: 'a0000000-0000-0000-0000-000000000002',
        nombre: 'Correr 5km',
        tipo_registro: 'HABITUAL',
        categoria_vida: 'SALUD_DEPORTE'
      };

      const inbound = sanitizarActividadInbound(remoto);
      expect(inbound.nombre_actividad).toBe('Correr 5km');
      expect(inbound.tipo_compromiso).toBe('HABITUAL');
      expect(inbound.frecuencia_ciclo).toBe('DIARIA');
      expect(inbound.regla_repeticion).toBe('');
      expect(inbound.sync_status).toBe('synced');
    });
  });

  describe('9. Sanitización Inbound de Subtareas (sanitizarSubtareaInbound) [REQ-FIX-01]', () => {
    it('reconstruye id_padre_vinculado y tipo_padre a partir de tarea_id o actividad_id', () => {
      const remotoTarea = {
        id: 's0000000-0000-0000-0000-000000000001',
        codigo_legado: 'SUB-001',
        tarea_id: '550e8400-e29b-41d4-a716-446655440020',
        actividad_id: null,
        numero_paso: 1,
        descripcion_paso: 'Paso 1',
        completado: true
      };

      const localPrevio = {
        id: 's0000000-0000-0000-0000-000000000001',
        id_padre_vinculado: 'TAR-002',
        tipo_padre: 'TAREA'
      };

      const inbound = sanitizarSubtareaInbound(remotoTarea, localPrevio);
      expect(inbound.tipo_padre).toBe('TAREA');
      expect(inbound.id_padre_vinculado).toBe('TAR-002');
      expect(inbound.descripcion_paso).toBe('Paso 1');
      expect(inbound.completado).toBe(true);
      expect(inbound.sync_status).toBe('synced');
    });

    it('asigna tipo_padre ACTIVIDAD cuando viene actividad_id', () => {
      const remotoAct = {
        id: 's0000000-0000-0000-0000-000000000002',
        codigo_legado: 'SUB-002',
        tarea_id: null,
        actividad_id: 'a0000000-0000-0000-0000-000000000001',
        numero_paso: 2,
        descripcion_paso: 'Paso 2 hábito',
        completado: false
      };

      const inbound = sanitizarSubtareaInbound(remotoAct);
      expect(inbound.tipo_padre).toBe('ACTIVIDAD');
      expect(inbound.id_padre_vinculado).toBe('a0000000-0000-0000-0000-000000000001');
      expect(inbound.completado).toBe(false);
    });
  });
});

describe('REQ-SYNC-02: SyncManager (Replicación y Despacho Topológico)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('inicializa y expone los métodos de sincronización requeridos', () => {
    expect(typeof syncManager.sincronizarProyectos).toBe('function');
    expect(typeof syncManager.sincronizarHitos).toBe('function');
    expect(typeof syncManager.sincronizarTareas).toBe('function');
    expect(typeof syncManager.sincronizarNotas).toBe('function');
    expect(typeof syncManager.sincronizarActividades).toBe('function');
    expect(typeof syncManager.sincronizarSubtareas).toBe('function');
    expect(typeof syncManager.syncPendingRecords).toBe('function');
    expect(typeof syncManager.descargarDatosDescendientes).toBe('function');
    expect(typeof syncManager.procesarColaPendiente).toBe('function');
    expect(typeof syncManager.sincronizarTodo).toBe('function');
  });

  it('construye mapas topológicos correctamente a partir de Dexie', async () => {
    vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([
      {
        id: '550e8400-e29b-41d4-a716-446655440001',
        codigo_legado: 'PRO-001'
      } as any
    ]);

    const mapaProy = await syncManager.construirMapaProyectos();
    expect(mapaProy.get('PRO-001')).toBe('550e8400-e29b-41d4-a716-446655440001');
  });

  it('en modo mock/local-first, sincronizarProyectos marca registros como synced', async () => {
    (syncManager as any).supabase = null;
    const mockPendingProy = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      codigo_legado: 'PRO-001',
      nombre_proyecto: 'Proyecto Mock',
      tipo_iniciativa: 'Personal',
      estado_proyecto: '03_En_Ejecucion',
      avance_real_pct: 0,
      moneda_base: 'PEN',
      presupuesto_tope: 1000,
      costo_ejecutado_real_pen: 0,
      costo_ejecutado_real_usd: 0,
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    };

    vi.spyOn(db.proyectos, 'where').mockReturnValue({
      equals: () => ({
        toArray: async () => [mockPendingProy],
        count: async () => 1
      })
    } as any);

    const updateSpy = vi.spyOn(db.proyectos, 'update').mockResolvedValue(1);

    const res = await syncManager.sincronizarProyectos();
    expect(res.success).toBe(1);
    expect(res.failed).toBe(0);
    expect(updateSpy).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440001', {
      sync_status: 'synced'
    });
  });

  it('despacha upsert con flag { onConflict: "codigo_legado" } cuando Supabase está activo', async () => {
    const mockPendingProy = {
      id: '550e8400-e29b-41d4-a716-446655440001',
      codigo_legado: 'PRO-001',
      nombre_proyecto: 'Proyecto Live',
      tipo_iniciativa: 'Personal',
      estado_proyecto: '03_En_Ejecucion',
      avance_real_pct: 0,
      moneda_base: 'PEN',
      presupuesto_tope: 1000,
      costo_ejecutado_real_pen: 0,
      costo_ejecutado_real_usd: 0,
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    };

    vi.spyOn(db.proyectos, 'where').mockReturnValue({
      equals: () => ({
        toArray: async () => [mockPendingProy],
        count: async () => 1
      })
    } as any);

    vi.spyOn(db.proyectos, 'update').mockResolvedValue(1);

    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const fromSpy = vi.fn().mockReturnValue({ upsert: upsertSpy });

    // Inyectar cliente Supabase activo
    (syncManager as any).supabase = { from: fromSpy };

    const res = await syncManager.sincronizarProyectos();

    expect(res.success).toBe(1);
    expect(res.failed).toBe(0);
    expect(fromSpy).toHaveBeenCalledWith('proyectos');
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ codigo_legado: 'PRO-001' }),
      { onConflict: 'codigo_legado' }
    );
  });

  it('aísla fallos por fila marcando sync_status = "error" en Dexie', async () => {
    const mockPendingNota = {
      id: '550e8400-e29b-41d4-a716-446655440030',
      codigo_legado: 'NOT-00001',
      titulo: 'Nota Fallida',
      contenido_markdown: 'Texto',
      tipo_nota: 'TEXTO',
      checklists_json: [],
      wishlist_json: {},
      color_tema: 'default',
      es_fijada: false,
      adjuntos_drive_json: [],
      enlaces_entidades_json: [],
      etiquetas: [],
      updated_at: new Date().toISOString(),
      version: 1,
      sync_status: 'pending'
    };

    vi.spyOn(db.notas, 'where').mockReturnValue({
      equals: () => ({
        toArray: async () => [mockPendingNota],
        count: async () => 1
      })
    } as any);

    const updateSpy = vi.spyOn(db.notas, 'update').mockResolvedValue(1);

    const upsertSpy = vi.fn().mockResolvedValue({
      error: { message: 'Database error simulated', code: '400' }
    });
    (syncManager as any).supabase = {
      from: vi.fn().mockReturnValue({ upsert: upsertSpy })
    };

    const res = await syncManager.sincronizarNotas();

    expect(res.success).toBe(0);
    expect(res.failed).toBe(1);
    expect(updateSpy).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440030', {
      sync_status: 'error'
    });
  });

  it('ejecuta syncPendingRecords en orden topológico sin lanzar excepciones', async () => {
    (syncManager as any).supabase = null;
    if (typeof navigator !== 'undefined') {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true, writable: true });
    }
    vi.spyOn(db.proyectos, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);
    vi.spyOn(db.hitos_wbs, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);
    vi.spyOn(db.tareas, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);
    vi.spyOn(db.actividades_personales, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);
    vi.spyOn(db.subtareas_pasos, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);
    vi.spyOn(db.notas, 'where').mockReturnValue({ equals: () => ({ count: async () => 0 }) } as any);

    await syncManager.syncPendingRecords();
    expect(syncManager.getStatus()).toBe('synced');
  });

  it('descargarDatosDescendientes omite registros si Supabase no está conectado o es mock', async () => {
    (syncManager as any).supabase = null;
    const res = await syncManager.descargarDatosDescendientes();
    expect(res.descargados).toBe(0);
    expect(res.fallidos).toBe(0);
  });

  it('descargarDatosDescendientes preserva registros con sync_status === pending', async () => {
    const mockRemoteTasks = [
      { id: 't1', nombre_tarea_actividad: 'Remota 1' },
      { id: 't2', nombre_tarea_actividad: 'Remota 2 Pendiente Local' }
    ];

    const fromSpy = vi.fn().mockImplementation((table: string) => ({
      select: vi.fn().mockResolvedValue({
        data: table === 'tareas' ? mockRemoteTasks : [],
        error: null
      })
    }));
    (syncManager as any).supabase = { from: fromSpy };

    // t2 está pendiente en Dexie
    vi.spyOn(db.tareas, 'where').mockReturnValue({
      equals: () => ({
        primaryKeys: async () => ['t2']
      })
    } as any);

    const bulkPutSpy = vi.spyOn(db.tareas, 'bulkPut').mockResolvedValue('t1' as any);

    const res = await syncManager.descargarDatosDescendientes();
    expect(res.descargados).toBe(1);
    expect(bulkPutSpy).toHaveBeenCalledWith([
      expect.objectContaining({ id: 't1', sync_status: 'synced' })
    ]);
  });

  it('sincronizarTodo orquesta procesarColaPendiente y descargarDatosDescendientes secuencialmente', async () => {
    const pushSpy = vi.spyOn(syncManager, 'procesarColaPendiente').mockResolvedValue(undefined);
    const pullSpy = vi.spyOn(syncManager, 'descargarDatosDescendientes').mockResolvedValue({ descargados: 2, fallidos: 0 });

    await syncManager.sincronizarTodo();
    expect(pushSpy).toHaveBeenCalled();
    expect(pullSpy).toHaveBeenCalled();
  });

  it('REQ-SYNC-PROD-06-FIX: ejecuta siempre el upsert en registros pending sin auto-bloqueo LWW y reconcilia el UUID remoto existente', async () => {
    const mockProyLocal = {
      id: '550e8400-e29b-41d4-a716-446655440099',
      codigo_legado: 'PRO-LWW-01',
      nombre_proyecto: 'Proyecto Modificado por Usuario',
      tipo_iniciativa: 'Personal',
      estado_proyecto: '01_Backlog',
      updated_at: '2026-11-03T10:00:00.000Z',
      sync_status: 'pending'
    };

    const uuidRemotoExistente = '11111111-2222-4333-8444-555555555555';

    vi.spyOn(db.proyectos, 'where').mockReturnValue({
      anyOf: () => ({
        toArray: async () => [mockProyLocal],
        count: async () => 1
      }),
      equals: () => ({
        toArray: async () => [mockProyLocal],
        count: async () => 1
      })
    } as any);

    const updateSpy = vi.spyOn(db.proyectos, 'update').mockResolvedValue(1);

    const upsertSpy = vi.fn().mockResolvedValue({ error: null });
    const selectSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: async () => ({
          data: { id: uuidRemotoExistente, updated_at: '2026-11-03T14:30:00.000Z' },
          error: null
        })
      })
    });

    (syncManager as any).supabase = {
      from: vi.fn().mockReturnValue({
        select: selectSpy,
        upsert: upsertSpy
      })
    };

    const res = await syncManager.sincronizarProyectos();

    expect(res.success).toBe(1);
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: uuidRemotoExistente,
        codigo_legado: 'PRO-LWW-01'
      }),
      { onConflict: 'codigo_legado' }
    );
    expect(updateSpy).toHaveBeenCalledWith(
      '550e8400-e29b-41d4-a716-446655440099',
      expect.objectContaining({
        sync_status: 'synced'
      })
    );
  });

  it('sincroniza entidades de metas, planes y finanzas en la cola de 12 entidades', async () => {
    const mockMeta = {
      id: '550e8400-e29b-41d4-a716-446655440077',
      codigo_legado: 'MET-001',
      nombre_meta: 'Correr Maratón 42k',
      categoria_vida: 'SALUD_DEPORTE',
      meta_objetivo_total: 42,
      valor_acumulado_actual: 10,
      nivel_rescate_minimo: 5,
      peso_hitos_pct: 50,
      peso_habitos_pct: 50,
      estado: '02_En_Progreso',
      updated_at: new Date().toISOString(),
      version: 1,
      sync_status: 'pending'
    };

    vi.spyOn(db.metas_planes, 'where').mockReturnValue({
      anyOf: () => ({
        toArray: async () => [mockMeta],
        count: async () => 1
      }),
      equals: () => ({
        toArray: async () => [mockMeta],
        count: async () => 1
      })
    } as any);

    const updateMetaSpy = vi.spyOn(db.metas_planes, 'update').mockResolvedValue(1);
    (syncManager as any).supabase = null; // Mock mode

    const resMetas = await syncManager.sincronizarMetasPlanes();
    expect(resMetas.success).toBe(1);
    expect(updateMetaSpy).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440077', {
      sync_status: 'synced'
    });
  });

  it('REQ-DESKTOP-11: aísla y pone en cuarentena errores de Foreign Key 23503 sin reintentos agresivos', async () => {
    syncManager.limpiarCuarentenaFk();
    syncManager.setUserId('550e8400-e29b-41d4-a716-446655440099');
    const mockMetaFkError = {
      id: '550e8400-e29b-41d4-a716-446655440099',
      codigo_legado: 'MET-FK-01',
      nombre_meta: 'Meta con FK Invalido',
      tipo_meta: 'CUANTITATIVA',
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    };

    vi.spyOn(db.metas_planes, 'where').mockReturnValue({
      anyOf: () => ({
        toArray: async () => [mockMetaFkError],
        count: async () => 1
      }),
      equals: () => ({
        toArray: async () => [mockMetaFkError],
        count: async () => 1
      })
    } as any);

    const updateMetaSpy = vi.spyOn(db.metas_planes, 'update').mockResolvedValue(1);

    const upsertSpy = vi.fn().mockResolvedValue({
      error: {
        code: '23503',
        message: 'insert or update on table "metas_planes" violates foreign key constraint "metas_planes_user_id_fkey"'
      }
    });

    (syncManager as any).supabase = {
      from: vi.fn().mockReturnValue({ upsert: upsertSpy })
    };

    // Primera ejecución: detecta el error 23503, actualiza Dexie y pone en cuarentena
    const res1 = await syncManager.sincronizarMetasPlanes();
    expect(res1.failed).toBe(1);
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    expect(syncManager.estaEnCuarentenaFk('550e8400-e29b-41d4-a716-446655440099')).toBe(true);
    expect(updateMetaSpy).toHaveBeenCalledWith('550e8400-e29b-41d4-a716-446655440099', {
      sync_status: 'quarantined'
    });

    // Segunda ejecución (siguiente ciclo de sincronización): omite reintento para evitar saturar la red y el event loop
    const res2 = await syncManager.sincronizarMetasPlanes();
    expect(res2.failed).toBe(0);
    expect(res2.success).toBe(0);
    // El spy de upsert NO debió llamarse de nuevo
    expect(upsertSpy).toHaveBeenCalledTimes(1);
  });

  it('REQ-WEB-01: suprime consultas a tablas inexistentes (gastos, ingresos, cuotas) en descargarDatosDescendientes para neutralizar 404', async () => {
    const fromSpy = vi.fn().mockImplementation((_table: string) => ({
      select: vi.fn().mockResolvedValue({ data: [], error: null })
    }));

    (syncManager as unknown as { supabase: unknown }).supabase = { from: fromSpy };
    syncManager.habilitarSyncFinanzasRemoto(false);

    try {
      await syncManager.descargarDatosDescendientes();

      // No debe consultar gastos, ingresos ni cuotas
      expect(fromSpy).not.toHaveBeenCalledWith('gastos');
      expect(fromSpy).not.toHaveBeenCalledWith('ingresos');
      expect(fromSpy).not.toHaveBeenCalledWith('cuotas');

      // Debe seguir consultando tablas existentes
      expect(fromSpy).toHaveBeenCalledWith('proyectos');
      expect(fromSpy).toHaveBeenCalledWith('tareas');
      expect(fromSpy).toHaveBeenCalledWith('notas');
    } finally {
      syncManager.habilitarSyncFinanzasRemoto(true);
    }
  });

  it('REQ-WEB-01: permite descargar tablas financieras si se especifican en tablasFiltro o se habilita la bandera', async () => {
    const fromSpy = vi.fn().mockImplementation((_table: string) => ({
      select: vi.fn().mockReturnValue({
        gte: vi.fn().mockResolvedValue({ data: [], error: null })
      })
    }));

    (syncManager as any).supabase = { from: fromSpy };

    // Con filtro explícito
    await syncManager.descargarDatosDescendientes(['gastos']);
    expect(fromSpy).toHaveBeenCalledWith('gastos');
    expect(fromSpy).not.toHaveBeenCalledWith('ingresos');

    // Con bandera habilitada
    fromSpy.mockClear();
    syncManager.habilitarSyncFinanzasRemoto(true);
    await syncManager.descargarDatosDescendientes();
    expect(fromSpy).toHaveBeenCalledWith('gastos');
    expect(fromSpy).toHaveBeenCalledWith('ingresos');
    expect(fromSpy).toHaveBeenCalledWith('cuotas');

    syncManager.habilitarSyncFinanzasRemoto(false);
  });

  it('REQ-WEB-01: obtenerRegistrosPendientes descarta registros con sync_status quarantined', async () => {
    const mockTable = {
      where: vi.fn().mockReturnValue({
        anyOf: () => ({
          toArray: async () => [
            { id: 'item-1', sync_status: 'pending' },
            { id: 'item-2', sync_status: 'quarantined' },
            { id: 'item-3', sync_status: 'error' }
          ]
        })
      })
    };

    const pendientes = await syncManager.obtenerRegistrosPendientes(mockTable);
    expect(pendientes.map((p: any) => p.id)).toEqual(['item-1', 'item-3']);
  });

  describe('REQ-FIX-10: Inbound Harmonization, Claves Canónicas y Diffing Silencioso', () => {
    it('sanitizarHitoInbound resuelve proyecto_codigo a partir del mapa proyUuidToCod', () => {
      const proyUuidMap = new Map<string, string>([
        ['550E8400-E29B-41D4-A716-446655440001', 'PRO-001']
      ]);

      const remoto = {
        id: '660e8400-e29b-41d4-a716-446655440002',
        codigo_legado: 'WP-001',
        proyecto_id: '550e8400-e29b-41d4-a716-446655440001',
        nombre_elemento: 'Entregable Arquitectura',
        tipo_elemento_wbs: 'PAQUETE_TRABAJO',
        peso_ponderado_pct: 25.0
      };

      const result = sanitizarHitoInbound(remoto, undefined, proyUuidMap);
      expect(result.proyecto_codigo).toBe('PRO-001');
      expect(result.peso_pct).toBe(0.25);
      expect(result.sync_status).toBe('synced');
    });

    it('sanitizarTareaInbound resuelve proyecto_codigo e hito_codigo desde mapas en memoria', () => {
      const proyUuidMap = new Map<string, string>([
        ['550E8400-E29B-41D4-A716-446655440001', 'PRO-001']
      ]);
      const hitoUuidMap = new Map<string, string>([
        ['660E8400-E29B-41D4-A716-446655440002', 'WP-001']
      ]);

      const remoto = {
        id: '770e8400-e29b-41d4-a716-446655440003',
        codigo_legado: 'TAR-001',
        proyecto_id: '550e8400-e29b-41d4-a716-446655440001',
        hito_id: '660e8400-e29b-41d4-a716-446655440002',
        nombre_tarea_actividad: 'Diseñar Diagrama C4',
        estado_tarea: '03_En_Proceso'
      };

      const result = sanitizarTareaInbound(remoto, undefined, proyUuidMap, hitoUuidMap);
      expect(result.proyecto_codigo).toBe('PRO-001');
      expect(result.hito_codigo).toBe('WP-001');
      expect(result.sync_status).toBe('synced');
    });

    it('sanitizarTareaInbound preserva proyecto_codigo e hito_codigo de localPrevio', () => {
      const localPrevio = {
        id: '770e8400-e29b-41d4-a716-446655440003',
        codigo_legado: 'TAR-001',
        proyecto_codigo: 'PRO-PREVIO',
        hito_codigo: 'WP-PREVIO',
        sync_status: 'synced'
      };

      const remoto = {
        id: '770e8400-e29b-41d4-a716-446655440003',
        codigo_legado: 'TAR-001',
        nombre_tarea_actividad: 'Actualizado'
      };

      const result = sanitizarTareaInbound(remoto, localPrevio);
      expect(result.proyecto_codigo).toBe('PRO-PREVIO');
      expect(result.hito_codigo).toBe('WP-PREVIO');
    });

    it('descargarDatosDescendientes aplica diffing silencioso y omite escrituras si datos locales son idénticos', async () => {
      const mockRecord = {
        id: 't-identical-1',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'TAR-IDEN-1',
        nombre_tarea_actividad: 'Tarea Idéntica',
        estado_tarea: '01_Backlog',
        prioridad_eisenhower: '02_P2_Media',
        nivel_energia_requerido: 'Media_Operativa',
        horas_estimadas: 1.0,
        horas_reales: 0.0,
        fecha_programada: null,
        hora_inicio: null,
        agendado_calendar: 'No' as const,
        id_dependencia: null,
        responsable_ejecutor: 'Christopher',
        notas_impedimentos: null,
        es_mav: false,
        costo_real_pen: 0,
        archivado: false,
        proyecto_id: '',
        hito_id: '',
        proyecto_codigo: '',
        hito_codigo: '',
        updated_at: '2026-11-01T10:00:00.000Z',
        sync_status: 'synced' as const
      };

      const fromSpy = vi.fn().mockImplementation((table: string) => ({
        select: vi.fn().mockResolvedValue({
          data: table === 'tareas' ? [mockRecord] : [],
          error: null
        })
      }));
      (syncManager as any).supabase = { from: fromSpy };

      // Local tiene exactamente los mismos datos
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue([mockRecord] as any);
      vi.spyOn(db.tareas, 'where').mockReturnValue({
        equals: () => ({ primaryKeys: async () => [] })
      } as any);

      const bulkPutSpy = vi.spyOn(db.tareas, 'bulkPut');

      const res = await syncManager.descargarDatosDescendientes(['tareas']);
      expect(res.descargados).toBe(0);
      expect(bulkPutSpy).not.toHaveBeenCalled();
    });
  });

  describe('REQ-FIX-16: Blindaje de Tablas Financieras y Captura 404 / PGRST205', () => {
    it('detecta correctamente errores 404 y PGRST205 en esErrorTablaInexistente', () => {
      expect(syncManager.esErrorTablaInexistente({ status: 404 })).toBe(true);
      expect(syncManager.esErrorTablaInexistente({ code: 'PGRST205', message: 'Not found' })).toBe(true);
      expect(
        syncManager.esErrorTablaInexistente({
          message: "Could not find the table 'public.gastos' in the schema cache"
        })
      ).toBe(true);
      expect(syncManager.esErrorTablaInexistente({ code: '23503', message: 'foreign key' })).toBe(false);
    });

    it('descargarDatosSelectivos omite tablas financieras locales (gastos, ingresos, cuotas) cuando no están habilitadas', async () => {
      syncManager.habilitarSyncFinanzasRemoto(false);
      const pullSpy = vi
        .spyOn(syncManager, 'descargarDatosDescendientes')
        .mockResolvedValue({ descargados: 0, fallidos: 0 });

      const resSoloFinanzas = await syncManager.descargarDatosSelectivos(['gastos', 'ingresos', 'cuotas']);
      expect(resSoloFinanzas).toEqual({ descargados: 0, fallidos: 0 });
      expect(pullSpy).not.toHaveBeenCalled();

      await syncManager.descargarDatosSelectivos(['tareas', 'gastos']);
      expect(pullSpy).toHaveBeenCalledWith(['tareas']);
    });

    it('sincronizarGastos captura 404/PGRST205 sin marcar error en Dexie y desactiva futuros intentos remotos', async () => {
      syncManager.habilitarSyncFinanzasRemoto(true);
      const mockGasto = {
        id: 'gas-404-01',
        codigo_legado: 'GAS-404',
        monto_pen: 50,
        updated_at: '2026-11-10T09:00:00.000Z',
        sync_status: 'pending'
      };

      vi.spyOn(db.gastos, 'where').mockReturnValue({
        anyOf: () => ({ toArray: async () => [mockGasto] }),
        equals: () => ({ toArray: async () => [mockGasto] })
      } as any);
      const updateSpy = vi.spyOn(db.gastos, 'update').mockResolvedValue(1);

      const upsertSpy = vi.fn().mockResolvedValue({
        error: {
          status: 404,
          code: 'PGRST205',
          message: "Could not find the table 'public.gastos' in the schema cache"
        }
      });
      (syncManager as any).supabase = {
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: async () => ({ data: null, error: null })
            })
          }),
          upsert: upsertSpy
        })
      };

      const res = await syncManager.sincronizarGastos();
      expect(res.failed).toBe(0);
      expect(syncManager.esTablaInexistenteSupabase('gastos')).toBe(true);
      expect(syncManager.syncFinanzasRemotoHabilitado).toBe(false);
      expect(updateSpy).not.toHaveBeenCalledWith('gas-404-01', { sync_status: 'error' });

      syncManager.habilitarSyncFinanzasRemoto(false);
    });

    it('sincronizarTombstones omite DELETE remoto en tablas locales (gastos, ingresos, cuotas) y marca synced localmente', async () => {
      syncManager.habilitarSyncFinanzasRemoto(false);
      const mockTomb = {
        id: 'gas-del-01',
        tabla: 'gastos',
        deleted_at: '2026-11-10T09:00:00.000Z',
        sync_status: 'pending'
      };

      vi.spyOn(db.tombstones, 'where').mockReturnValue({
        anyOf: () => ({ toArray: async () => [mockTomb] }),
        equals: () => ({ toArray: async () => [mockTomb] })
      } as any);
      const tombUpdateSpy = vi.spyOn(db.tombstones, 'update').mockResolvedValue(1);
      const deleteSpy = vi.fn();
      (syncManager as any).supabase = {
        from: vi.fn().mockReturnValue({ delete: deleteSpy })
      };

      const res = await syncManager.sincronizarTombstones();
      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(tombUpdateSpy).toHaveBeenCalledWith('gas-del-01', { sync_status: 'synced' });
    });
  });

  describe('REQ-FIX-17: Traducción UUID <-> TAR-XXX de dependencias de tareas en syncPayloadSanitizer', () => {
    it('sanitizarTareaInbound traduce dependencia_tarea_id UUID usando tareaUuidToCod', () => {
      const proyUuidMap = new Map<string, string>([
        ['550e8400-e29b-41d4-a716-446655440001', 'PRO-001'],
      ]);
      const hitoUuidMap = new Map<string, string>();
      const tareaUuidToCod = new Map<string, string>([
        ['84baab4f-dda8-45ca-aac8-d00000000014', 'TAR-014'],
      ]);

      const remoto = {
        id: '770e8400-e29b-41d4-a716-446655440020',
        codigo_legado: 'TAR-020',
        proyecto_id: '550e8400-e29b-41d4-a716-446655440001',
        nombre_tarea_actividad: 'Ejecutar deploy',
        estado_tarea: '02_Por_Hacer',
        dependencia_tarea_id: '84baab4f-dda8-45ca-aac8-d00000000014',
      };

      const res = sanitizarTareaInbound(remoto, undefined, proyUuidMap, hitoUuidMap, tareaUuidToCod);
      expect(res.id_dependencia).toBe('TAR-014');
      expect(res.proyecto_codigo).toBe('PRO-001');
    });

    it('sanitizarTareaInbound preserva localPrevio.id_dependencia legible y omite UUID huérfano sin fallback', () => {
      const remoto = {
        id: '770e8400-e29b-41d4-a716-446655440021',
        codigo_legado: 'TAR-021',
        nombre_tarea_actividad: 'Tarea con localPrevio',
        dependencia_tarea_id: '99999999-aaaa-4bbb-8ccc-111111111111',
      };
      const localPrevio = {
        id: '770e8400-e29b-41d4-a716-446655440021',
        codigo_legado: 'TAR-021',
        proyecto_codigo: 'PRO-001',
        id_dependencia: 'TAR-009',
      };

      const resPreservado = sanitizarTareaInbound(remoto, localPrevio);
      expect(resPreservado.id_dependencia).toBe('TAR-009');

      const resSinFallback = sanitizarTareaInbound(remoto, undefined, undefined, undefined, new Map());
      expect(resSinFallback.id_dependencia).toBeUndefined();
    });

    it('sanitizarTareaPayload resuelve TAR-XXX -> UUID en dependencia_tarea_id cuando recibe tareaUuidMap', () => {
      const dummyUser = '11111111-1111-1111-1111-111111111111';
      const proyMap = new Map<string, string>([
        ['PRO-001', '550e8400-e29b-41d4-a716-446655440001'],
      ]);
      const hitoMap = new Map<string, string>();
      const tareaUuidMap = new Map<string, string>([
        ['TAR-014', '84baab4f-dda8-45ca-aac8-d00000000014'],
      ]);

      const payload = sanitizarTareaPayload(
        {
          id: '770e8400-e29b-41d4-a716-446655440020',
          user_id: dummyUser,
          codigo_legado: 'TAR-020',
          proyecto_codigo: 'PRO-001',
          nombre_tarea_actividad: 'Desplegar servicio',
          estado_tarea: '02_Por_Hacer',
          prioridad_eisenhower: '01_P1_Alta',
          nivel_energia_requerido: 'Alta_Cognitiva_DeepWork',
          horas_estimadas: 2,
          horas_reales: 0,
          agendado_calendar: 'No',
          id_dependencia: 'tar-014, TAR-015',
          sync_status: 'pending',
          updated_at: '2026-11-10T10:00:00.000Z',
        },
        proyMap,
        hitoMap,
        dummyUser,
        tareaUuidMap
      );

      expect(payload.dependencia_tarea_id).toBe('84baab4f-dda8-45ca-aac8-d00000000014');
    });
  });

  describe('REQ-SYNC-40-EXEC: Blindaje Multi-Dispositivo, Guardas Loopback y Resolución de Auth', () => {
    it('esEntornoEscritorioLocal retorna false en dominio remoto pages.dev y suprime fetch loopback', async () => {
      const originalWindow = globalThis.window;
      // Simular dominio remoto de Cloudflare Pages
      (globalThis as any).window = {
        location: { hostname: 'miportalweb-aft.pages.dev' }
      };

      expect(esEntornoEscritorioLocal()).toBe(false);

      const fetchSpy = vi.fn();
      (globalThis as any).fetch = fetchSpy;

      const guardado = await syncManager.guardarSnapshotEnPuenteLocal();
      const cargado = await syncManager.cargarSnapshotDesdePuenteLocal();

      expect(guardado).toBe(false);
      expect(cargado).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();

      // Restaurar
      (globalThis as any).window = originalWindow;
    });

    it('esEntornoEscritorioLocal retorna true en localhost o con flag Electron', () => {
      const originalWindow = globalThis.window;

      (globalThis as any).window = {
        location: { hostname: 'localhost' }
      };
      expect(esEntornoEscritorioLocal()).toBe(true);

      (globalThis as any).window = {
        location: { hostname: '127.0.0.1' }
      };
      expect(esEntornoEscritorioLocal()).toBe(true);

      (globalThis as any).window = {
        location: { hostname: 'miportalweb-aft.pages.dev' },
        IS_DESKTOP_WIDGET: true
      };
      expect(esEntornoEscritorioLocal()).toBe(true);

      (globalThis as any).window = originalWindow;
    });

    it('REQ-SYNC-PROD-14-FIX: syncManager ejecuta push incondicionalmente en metas_planes con DEFAULT_USER_ID (Bypass Auth)', async () => {
      syncManager.setUserId(DEFAULT_USER_ID);
      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      (syncManager as any).supabase = {
        from: vi.fn().mockReturnValue({ upsert: upsertSpy })
      };

      vi.spyOn(syncManager as any, 'obtenerRegistrosPendientes').mockResolvedValue([
        { id: 'm1', codigo_legado: 'MET-001', titulo: 'Meta Test', sync_status: 'pending' }
      ]);
      vi.spyOn(db.metas_planes, 'update').mockResolvedValue(1 as any);

      const resMetas = await syncManager.sincronizarMetasPlanes();

      expect(resMetas.success).toBe(1);
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          codigo_legado: 'MET-001',
          user_id: DEFAULT_USER_ID
        }),
        expect.anything()
      );
    });

    it('resolverUserIdSeguro sustituye DEFAULT_USER_ID por el usuario autenticado real', () => {
      const authUser = '550e8400-e29b-41d4-a716-446655440001';
      expect(resolverUserIdSeguro(DEFAULT_USER_ID, authUser)).toBe(authUser);
      expect(resolverUserIdSeguro(null, authUser)).toBe(authUser);
      expect(resolverUserIdSeguro(undefined, authUser)).toBe(authUser);

      // Si no hay auth real (sigue DEFAULT_USER_ID), mantiene el raw o el fallback
      expect(resolverUserIdSeguro(DEFAULT_USER_ID, DEFAULT_USER_ID)).toBe(DEFAULT_USER_ID);

      // Si el registro ya tenía un UUID distinto legítimo, lo respeta
      const otherUser = '770e8400-e29b-41d4-a716-446655440002';
      expect(resolverUserIdSeguro(otherUser, authUser)).toBe(otherUser);
    });
  });

  describe('REQ-BUGFIX-72-EXEC: Reconstrucción del Motor Sync y Cold Start', () => {
    it('Sprint 1: resolverTareasEnCuarentena resuelve UUIDs en lote con bulkPut y rescata registros de cuarentena', async () => {
      const mockTareas = [
        {
          id: 'tar-q1',
          codigo_legado: 'TAR-101',
          proyecto_codigo: 'PRO-001',
          hito_codigo: 'WP-001',
          sync_status: 'quarantined'
        },
        {
          id: 'tar-q2',
          codigo_legado: 'TAR-102',
          proyecto_codigo: 'PRO-001',
          hito_codigo: 'WP-001',
          proyecto_id: '',
          hito_id: '',
          sync_status: 'pending'
        }
      ];

      vi.spyOn(db.tareas, 'toArray').mockResolvedValue(mockTareas as any);
      const bulkPutSpy = vi.spyOn(db.tareas, 'bulkPut').mockResolvedValue(undefined as any);

      const proyMap = new Map<string, string>([['PRO-001', '550e8400-e29b-41d4-a716-446655440001']]);
      const hitoMap = new Map<string, string>([['WP-001', '660e8400-e29b-41d4-a716-446655440002']]);

      const totalResueltas = await syncManager.resolverTareasEnCuarentena(proyMap, hitoMap);

      expect(totalResueltas).toBe(2);
      expect(bulkPutSpy).toHaveBeenCalledTimes(1);
      const itemsGuardados = bulkPutSpy.mock.calls[0][0];
      expect(itemsGuardados).toHaveLength(2);
      expect(itemsGuardados[0].proyecto_id).toBe('550e8400-e29b-41d4-a716-446655440001');
      expect(itemsGuardados[0].hito_id).toBe('660e8400-e29b-41d4-a716-446655440002');
      expect(itemsGuardados[0].sync_status).toBe('pending');
    });

    it('Sprint 1: resolverHitosEnCuarentena resuelve proyecto_id faltante en lote con bulkPut', async () => {
      const mockHitos = [
        {
          id: 'hit-q1',
          codigo_legado: 'WP-101',
          proyecto_codigo: 'PRO-001',
          sync_status: 'quarantined'
        }
      ];

      vi.spyOn(db.hitos_wbs, 'toArray').mockResolvedValue(mockHitos as any);
      const bulkPutSpy = vi.spyOn(db.hitos_wbs, 'bulkPut').mockResolvedValue(undefined as any);

      const proyMap = new Map<string, string>([['PRO-001', '550e8400-e29b-41d4-a716-446655440001']]);
      const res = await syncManager.resolverHitosEnCuarentena(proyMap);

      expect(res).toBe(1);
      expect(bulkPutSpy).toHaveBeenCalledWith([
        expect.objectContaining({
          id: 'hit-q1',
          proyecto_id: '550e8400-e29b-41d4-a716-446655440001',
          sync_status: 'pending'
        })
      ]);
    });

    it('Sprint 2 (FIX-73): syncPendingRecords ejecuta push incondicionalmente (Bypass Auth) aun sin sesión activa', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      (syncManager as any).supabase = {
        auth: {
          getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null })
        },
        from: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnThis(),
          upsert: vi.fn().mockResolvedValue({ data: [], error: null })
        })
      };

      await syncManager.syncPendingRecords();
      // No debe abortar con mensaje de requerir autenticación
      expect(consoleWarnSpy).not.toHaveBeenCalledWith('Sincronización pausada: Requiere autenticación');
      expect(syncManager.getStatus()).not.toBe('error');

      consoleWarnSpy.mockRestore();
    });

    it('Sprint 2 / REQ-SYNC-PROD-08-FIX: sincronizarTodo continúa hacia procesarColaPendiente aunque falle parcialmente el Pull de una tabla', async () => {
      const pullSpy = vi.spyOn(syncManager, 'descargarDatosDescendientes').mockResolvedValue({
        descargados: 0,
        fallidos: 1
      });
      const pushSpy = vi.spyOn(syncManager, 'procesarColaPendiente').mockResolvedValue(undefined);

      await syncManager.sincronizarTodo();

      expect(pullSpy).toHaveBeenCalled();
      expect(pushSpy).toHaveBeenCalled();
    });

    it('Sprint 2: descargarDatosDescendientes soporta fallback limit/range en peticiones GET (PAGE_SIZE = 250)', async () => {
      const limitSpy = vi.fn().mockResolvedValue({ data: [], error: null });
      const selectSpy = vi.fn().mockReturnValue({ limit: limitSpy });
      const fromSpy = vi.fn().mockReturnValue({ select: selectSpy });

      (syncManager as any).supabase = {
        from: fromSpy
      };

      await syncManager.descargarDatosDescendientes(['proyectos']);

      expect(fromSpy).toHaveBeenCalledWith('proyectos');
      expect(selectSpy).toHaveBeenCalledWith('*');
      expect(limitSpy).toHaveBeenCalledWith(250);
    });
  });

  describe('REQ-BUGFIX-74-EXEC: Tombstones y Paginación en SyncManager', () => {
    it('Sprint 1: sincronizarTombstones procesa sync_deletions, ejecuta .delete() en Supabase y limpia la cola local', async () => {
      const delUuidValido = '11111111-1111-4111-8111-111111111103';
      const mockDel = {
        id: delUuidValido,
        tabla: 'tareas',
        deleted_at: new Date().toISOString(),
        sync_status: 'pending' as const
      };

      vi.spyOn(db.tombstones, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.tombstones, 'update').mockResolvedValue(1);

      const syncDelDeleteSpy = vi.fn().mockResolvedValue(undefined);
      (db as any).sync_deletions = {
        toArray: vi.fn().mockResolvedValue([mockDel]),
        delete: syncDelDeleteSpy,
        where: vi.fn().mockReturnValue({
          equals: vi.fn().mockReturnValue({
            toArray: vi.fn().mockResolvedValue([mockDel])
          })
        })
      };

      const deleteEqSpy = vi.fn().mockResolvedValue({ error: null });
      const deleteSpy = vi.fn().mockReturnValue({ eq: deleteEqSpy });
      const fromSpy = vi.fn().mockReturnValue({ delete: deleteSpy });

      (syncManager as any).supabase = { from: fromSpy };

      const res = await syncManager.sincronizarTombstones();

      expect(res.success).toBe(1);
      expect(fromSpy).toHaveBeenCalledWith('tareas');
      expect(deleteEqSpy).toHaveBeenCalledWith('id', delUuidValido);
      expect(syncDelDeleteSpy).toHaveBeenCalledWith(delUuidValido);
    });

    it('Sprint 1: descargarDatosDescendientes ejecuta diffing y elimina registros locales synced ausentes en Supabase (Dispositivo B)', async () => {
      const localTareaRemanente = {
        id: 'tar-local-synced-01',
        codigo_legado: 'TAR-LOC-01',
        sync_status: 'synced',
        updated_at: new Date().toISOString()
      };

      const bulkDeleteSpy = vi.fn().mockResolvedValue(undefined);
      const bulkPutSpy = vi.fn().mockResolvedValue('ok');

      (db.tareas as any).toArray = vi.fn().mockResolvedValue([localTareaRemanente]);
      (db.tareas as any).bulkDelete = bulkDeleteSpy;
      (db.tareas as any).bulkPut = bulkPutSpy;
      (db.tareas as any).where = vi.fn().mockReturnValue({
        anyOf: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) }),
        equals: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) })
      });

      // La nube no tiene ninguna tarea (fue borrada en Supabase desde Dispositivo A)
      const rangeSpy = vi.fn().mockResolvedValue({ data: [], error: null });
      const selectSpy = vi.fn().mockReturnValue({ range: rangeSpy });
      const fromSpy = vi.fn().mockReturnValue({ select: selectSpy });

      (syncManager as any).supabase = { from: fromSpy };

      await syncManager.descargarDatosDescendientes(['tareas']);

      // El diffing debe haber encolado 'tar-local-synced-01' para bulkDelete
      expect(bulkDeleteSpy).toHaveBeenCalledWith(['tar-local-synced-01']);
    });

    it('Sprint 2: descargarDatosDescendientes pagina en bucle con .range(offset, to) acumulando bloques de 250 datos', async () => {
      const chunk1 = Array.from({ length: 250 }, (_, i) => ({
        id: `proy-p1-${i}`,
        codigo_legado: `PRO-P1-${i}`,
        updated_at: new Date().toISOString()
      }));
      const chunk2 = [
        { id: 'proy-p2-01', codigo_legado: 'PRO-P2-01', updated_at: new Date().toISOString() }
      ];

      let callCount = 0;
      const rangeSpy = vi.fn().mockImplementation((offset: number, _to: number) => {
        callCount++;
        if (offset === 0) {
          return Promise.resolve({ data: chunk1, error: null });
        }
        return Promise.resolve({ data: chunk2, error: null });
      });

      const selectSpy = vi.fn().mockReturnValue({ range: rangeSpy });
      const fromSpy = vi.fn().mockReturnValue({ select: selectSpy });

      (syncManager as any).supabase = { from: fromSpy };

      (db.proyectos as any).toArray = vi.fn().mockResolvedValue([]);
      (db.proyectos as any).where = vi.fn().mockReturnValue({
        anyOf: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) }),
        equals: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) })
      });
      const bulkPutSpy = vi.fn().mockResolvedValue('ok');
      (db.proyectos as any).bulkPut = bulkPutSpy;

      const res = await syncManager.descargarDatosDescendientes(['proyectos']);

      // Debe haber llamado a range dos veces (offset 0..249 y offset 250..499)
      expect(rangeSpy).toHaveBeenCalledWith(0, 249);
      expect(rangeSpy).toHaveBeenCalledWith(250, 499);
      expect(res.descargados).toBe(251);
      expect(bulkPutSpy).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ id: 'proy-p1-0' }),
        expect.objectContaining({ id: 'proy-p2-01' })
      ]));
    });

    it('REQ-SYNC-PROD-08-FIX: un fallo de red en proyectos no aborta la descarga ni persistencia de notas y configuracion_usuario', async () => {
      const fromSpy = vi.fn().mockImplementation((tabla: string) => ({
        select: vi.fn().mockReturnValue({
          range: vi.fn().mockImplementation(() => {
            if (tabla === 'proyectos') {
              return Promise.reject(new Error('net::ERR_CONNECTION_CLOSED'));
            }
            if (tabla === 'notas') {
              return Promise.resolve({
                data: [{ id: 'not-ok-01', codigo_legado: 'NOT-00001', titulo: 'Nota Resiliente', updated_at: new Date().toISOString() }],
                error: null
              });
            }
            return Promise.resolve({ data: [], error: null });
          })
        })
      }));

      (syncManager as any).supabase = { from: fromSpy };

      (db.notas as any).toArray = vi.fn().mockResolvedValue([]);
      (db.notas as any).where = vi.fn().mockReturnValue({
        anyOf: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) }),
        equals: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) })
      });
      const notasBulkPutSpy = vi.fn().mockResolvedValue('ok');
      (db.notas as any).bulkPut = notasBulkPutSpy;

      const res = await syncManager.descargarDatosDescendientes(['proyectos', 'notas']);

      expect(res.fallidos).toBe(1);
      expect(res.descargados).toBe(1);
      expect(notasBulkPutSpy).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ id: 'not-ok-01', titulo: 'Nota Resiliente' })
      ]));
    });
  });

  describe('REQ-ARCH-75-EXEC: LWW, Dependency Graph & App Lifecycle', () => {
    it('Sprint 1 / REQ-SYNC-PROD-05-FIX: syncPendingRecords continúa hacia Hitos, Tareas, Notas y Tombstones aunque un Proyecto falle', async () => {
      (syncManager as any).isSyncing = false;
      vi.spyOn(syncManager as any, 'contarPendientes').mockResolvedValue(1);
      vi.spyOn(syncManager as any, 'construirMapaProyectos').mockResolvedValue(new Map());
      vi.spyOn(syncManager as any, 'construirMapaHitos').mockResolvedValue(new Map());
      vi.spyOn(syncManager as any, 'construirMapaMetas').mockResolvedValue(new Map());
      vi.spyOn(syncManager as any, 'construirMapaTareas').mockResolvedValue(new Map());
      vi.spyOn(syncManager as any, 'construirMapaActividades').mockResolvedValue(new Map());

      const proySpy = vi.spyOn(syncManager, 'sincronizarProyectos').mockResolvedValue({ success: 0, failed: 1 });
      const hitSpy = vi.spyOn(syncManager, 'sincronizarHitos').mockResolvedValue({ success: 1, failed: 0 });
      const tarSpy = vi.spyOn(syncManager, 'sincronizarTareas').mockResolvedValue({ success: 1, failed: 0 });
      const notSpy = vi.spyOn(syncManager, 'sincronizarNotas').mockResolvedValue({ success: 1, failed: 0 });
      const tombSpy = vi.spyOn(syncManager, 'sincronizarTombstones').mockResolvedValue({ success: 1, failed: 0 });

      await syncManager.syncPendingRecords();

      expect(proySpy).toHaveBeenCalled();
      expect(hitSpy).toHaveBeenCalled();
      expect(tarSpy).toHaveBeenCalled();
      expect(notSpy).toHaveBeenCalled();
      expect(tombSpy).toHaveBeenCalled();
      expect(syncManager.getStatus()).toBe('error');
    });

    it('Sprint 2 / REQ-SYNC-PROD-06-FIX: descargarDatosDescendientes aplica el estado remoto de Supabase aunque haya desfase de reloj (remoto <= local)', async () => {
      const fechaLocalAdelantada = '2026-11-16T10:00:00.000Z';
      const fechaServidorRemoto = '2026-11-16T09:59:55.000Z';

      const localNota = {
        id: 'not-lww-01',
        codigo_legado: 'NOT-LWW-01',
        titulo: 'Título Antiguo en Laptop',
        sync_status: 'synced',
        updated_at: fechaLocalAdelantada
      };

      const remotaNota = {
        id: 'not-lww-01',
        codigo_legado: 'NOT-LWW-01',
        titulo: 'Título Actualizado desde PC',
        updated_at: fechaServidorRemoto
      };

      (db.notas as any).toArray = vi.fn().mockResolvedValue([localNota]);
      (db.notas as any).where = vi.fn().mockReturnValue({
        anyOf: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) }),
        equals: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) })
      });
      const bulkPutSpy = vi.fn().mockResolvedValue('ok');
      (db.notas as any).bulkPut = bulkPutSpy;

      const fromSpy = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          range: vi.fn().mockResolvedValue({ data: [remotaNota], error: null })
        })
      });
      (syncManager as any).supabase = { from: fromSpy };

      const res = await syncManager.descargarDatosDescendientes(['notas']);

      expect(bulkPutSpy).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ id: 'not-lww-01', titulo: 'Título Actualizado desde PC' })
      ]));
      expect(res.descargados).toBe(1);
    });

    it('Sprint 2: Regla Anti-Resurrección: ignora registros remotos si su ID está en sync_deletions (el borrado local gana)', async () => {
      (db as any).sync_deletions = {
        toArray: vi.fn().mockResolvedValue([
          { id: 'tar-fantasma-01', tabla: 'tareas', sync_status: 'pending' }
        ])
      };
      (db.tombstones as any).toArray = vi.fn().mockResolvedValue([]);

      const remotaFantasma = {
        id: 'tar-fantasma-01',
        codigo_legado: 'TAR-GHOST-01',
        updated_at: new Date().toISOString()
      };

      (db.tareas as any).toArray = vi.fn().mockResolvedValue([]);
      (db.tareas as any).where = vi.fn().mockReturnValue({
        anyOf: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) }),
        equals: vi.fn().mockReturnValue({ primaryKeys: vi.fn().mockResolvedValue([]) })
      });
      const bulkPutSpy = vi.fn().mockResolvedValue('ok');
      (db.tareas as any).bulkPut = bulkPutSpy;

      const fromSpy = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          range: vi.fn().mockResolvedValue({ data: [remotaFantasma], error: null })
        })
      });
      (syncManager as any).supabase = { from: fromSpy };

      const res = await syncManager.descargarDatosDescendientes(['tareas']);

      expect(bulkPutSpy).not.toHaveBeenCalled();
      expect(res.descargados).toBe(0);
    });

    it('Sprint 3: App Resume / Visibility API dispara sincronizarTodo al volver visible', async () => {
      const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

      const fakeListeners: Record<string, () => void> = {};
      const fakeDoc = {
        visibilityState: 'visible',
        addEventListener: vi.fn((event: string, cb: any) => { fakeListeners[event] = cb; }),
        removeEventListener: vi.fn()
      };
      const fakeWindow = {
        addEventListener: vi.fn((event: string, cb: any) => { fakeListeners[event] = cb; }),
        removeEventListener: vi.fn()
      };

      const originalDoc = (globalThis as any).document;
      const originalWin = (globalThis as any).window;

      (globalThis as any).document = fakeDoc;
      (globalThis as any).window = fakeWindow;

      try {
        (syncManager as any).setupNetworkListeners();

        // Disparar visibilitychange
        if (fakeListeners['visibilitychange']) {
          fakeListeners['visibilitychange']();
        }

        expect(syncTodoSpy).toHaveBeenCalled();

        // Disparar focus (reseteando cooldown para simular siguiente ventana de foco REQ-FIX-SYNC-CALENDAR-02)
        syncTodoSpy.mockClear();
        (syncManager as any).ultimaSyncPorFocoMs = 0;
        if (fakeListeners['focus']) {
          fakeListeners['focus']();
        }
        expect(syncTodoSpy).toHaveBeenCalled();
      } finally {
        (globalThis as any).document = originalDoc;
        (globalThis as any).window = originalWin;
      }
    });

    it('REQ-SYNC-PROD-15-FIX: liberarRegistrosCuarentena rescata registros bloqueados restableciendo sync_status a pending y limpiando el cache en memoria', async () => {
      const modifyProyectosSpy = vi.fn().mockResolvedValue(2);
      const modifyTareasSpy = vi.fn().mockResolvedValue(1);

      vi.spyOn(db.proyectos, 'where').mockReturnValue({
        equals: vi.fn().mockReturnValue({
          modify: modifyProyectosSpy
        })
      } as any);

      vi.spyOn(db.tareas, 'where').mockReturnValue({
        equals: vi.fn().mockReturnValue({
          modify: modifyTareasSpy
        })
      } as any);

      // Simular registro en caché en memoria
      (syncManager as any).registrosFkCuarentena.add('mock-fk-id-123');
      expect(syncManager.estaEnCuarentenaFk('mock-fk-id-123')).toBe(true);

      await syncManager.liberarRegistrosCuarentena();

      expect(modifyProyectosSpy).toHaveBeenCalledWith({ sync_status: 'pending' });
      expect(modifyTareasSpy).toHaveBeenCalledWith({ sync_status: 'pending' });
      expect(syncManager.estaEnCuarentenaFk('mock-fk-id-123')).toBe(false);
    });

    it('REQ-SYNC-PROD-17-FIX: purga automáticamente de Dexie registros huérfanos con violación FK (_id_fkey no user_id)', async () => {
      const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const deleteHitoSpy = vi.spyOn(db.planes_accion_hitos, 'delete').mockResolvedValue(undefined as any);
      const updateHitoSpy = vi.spyOn(db.planes_accion_hitos, 'update').mockResolvedValue(1);

      const mockHitoHuerfano = {
        id: 'hito-orphan-999',
        codigo_legado: 'HIT-PLN-999',
        meta_id: 'meta-inexistente-111',
        titulo_hito: 'Hito Huérfano',
        sync_status: 'pending'
      };

      vi.spyOn(db.planes_accion_hitos, 'where').mockReturnValue({
        anyOf: () => ({
          toArray: async () => [mockHitoHuerfano],
          count: async () => 1
        }),
        equals: () => ({
          toArray: async () => [mockHitoHuerfano],
          count: async () => 1
        })
      } as any);

      (syncManager as any).supabase = {
        from: vi.fn().mockReturnValue({
          upsert: vi.fn().mockResolvedValue({
            error: {
              code: '23503',
              message: 'insert or update on table "planes_accion_hitos" violates foreign key constraint "planes_accion_hitos_meta_id_fkey"'
            }
          })
        })
      };

      const metaMap = new Map<string, string>();
      metaMap.set('meta-inexistente-111', 'meta-inexistente-111');

      const res = await syncManager.sincronizarHitosPlan(metaMap);

      expect(res.failed).toBe(1);
      // Debe eliminar físicamente de Dexie
      expect(deleteHitoSpy).toHaveBeenCalledWith('hito-orphan-999');
      // NO debe actualizar a cuarentena
      expect(updateHitoSpy).not.toHaveBeenCalledWith('hito-orphan-999', { sync_status: 'quarantined' });
      // Debe emitir el log especificado
      expect(consoleWarnSpy).toHaveBeenCalledWith('[SyncManager] Registro huérfano purgado automáticamente en tabla planes_accion_hitos');

      consoleWarnSpy.mockRestore();
    });
  });

  describe('REQ-HARDENING-P0-01: Circuit Breaker de Reintentos y Web Lock Fallback en syncManager', () => {
    it('omite del ciclo automático registros que alcancen 3 fallos consecutivos y reinicia el conteo al tener éxito', async () => {
      syncManager.resetRecordRetryCount();

      const tableMock = {
        where: () => ({
          anyOf: () => ({
            toArray: async () => [
              { id: 'rec-fallido-1', sync_status: 'error' },
              { id: 'rec-sano-2', sync_status: 'pending' }
            ]
          })
        })
      };

      // Inicialmente ambos registros están incluidos
      let pendientes = await syncManager.obtenerRegistrosPendientes<any>(tableMock);
      expect(pendientes.map((r) => r.id)).toEqual(['rec-fallido-1', 'rec-sano-2']);

      // Simular 2 fallos consecutivos para rec-fallido-1
      syncManager.registrarFalloRegistro('rec-fallido-1', 'tareas', new Error('Fail 1'));
      syncManager.registrarFalloRegistro('rec-fallido-1', 'tareas', new Error('Fail 2'));
      expect(syncManager.getRecordRetryCount('rec-fallido-1')).toBe(2);

      // Aún no alcanza el umbral de 3, debe seguir incluido
      pendientes = await syncManager.obtenerRegistrosPendientes<any>(tableMock);
      expect(pendientes.map((r) => r.id)).toContain('rec-fallido-1');

      // 3er fallo consecutivo -> Circuit Breaker se activa
      syncManager.registrarFalloRegistro('rec-fallido-1', 'tareas', new Error('Fail 3'));
      expect(syncManager.getRecordRetryCount('rec-fallido-1')).toBe(3);

      // Ahora rec-fallido-1 debe ser excluido automáticamente de la cola
      pendientes = await syncManager.obtenerRegistrosPendientes<any>(tableMock);
      expect(pendientes.map((r) => r.id)).toEqual(['rec-sano-2']);

      // Al registrar éxito en rec-fallido-1, el contador se resetea y vuelve a ser elegible
      syncManager.registrarExitoRegistro('rec-fallido-1');
      expect(syncManager.getRecordRetryCount('rec-fallido-1')).toBe(0);
      pendientes = await syncManager.obtenerRegistrosPendientes<any>(tableMock);
      expect(pendientes.map((r) => r.id)).toContain('rec-fallido-1');
    });

    it('syncPendingRecords adquiere el mutex a través de navigator.locks si está disponible', async () => {
      let lockRequested = false;
      const originalDesc = Object.getOwnPropertyDescriptor(globalThis.navigator, 'locks') ||
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(globalThis.navigator), 'locks');

      try {
        Object.defineProperty(globalThis.navigator, 'locks', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: {
            request: vi.fn(async (name: string, _opts: any, callback: (lock: any) => Promise<void>) => {
              if (name === 'miportalweb_sync_mutex') {
                lockRequested = true;
                await callback({ name });
              }
            })
          }
        });

        await syncManager.syncPendingRecords();
        expect(lockRequested).toBe(true);
      } finally {
        if (originalDesc) {
          Object.defineProperty(globalThis.navigator, 'locks', originalDesc);
        } else {
          try {
            delete (globalThis.navigator as any).locks;
          } catch {
            // No-op si no es eliminable
          }
        }
      }
    });
  });

  describe('REQ-FIX-SYNC-TOMBSTONE-UUID-01: Saneamiento de Tombstones No-UUID en SyncManager', () => {
    it('esUuidValido valida UUIDs RFC 4122 y rechaza códigos legados (ACT-021, ACT-029, ACT-037)', () => {
      expect(esUuidValido('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
      expect(esUuidValido('550E8400-E29B-41D4-A716-446655440000')).toBe(true);
      expect(esUuidValido('ACT-021')).toBe(false);
      expect(esUuidValido('ACT-029')).toBe(false);
      expect(esUuidValido('ACT-037')).toBe(false);
      expect(esUuidValido('')).toBe(false);
    });

    it('enruta tombstone ACT-021 en actividades_personales por codigo_legado sin HTTP 400 ni Circuit Breaker', async () => {
      const mockTombstones = [
        {
          id: 'ACT-021',
          tabla: 'actividades_personales',
          deleted_at: new Date().toISOString(),
          sync_status: 'pending' as const
        }
      ];

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce(mockTombstones).mockResolvedValueOnce([]);
      const updateSpy = vi.spyOn(db.tombstones, 'update').mockResolvedValue(1);
      const falloSpy = vi.spyOn(syncManager, 'registrarFalloRegistro');
      const deleteEqSpy = vi.fn().mockResolvedValue({ error: null });
      const deleteSpy = vi.fn().mockReturnValue({ eq: deleteEqSpy });
      const fromSpy = vi.fn().mockReturnValue({ delete: deleteSpy });

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: fromSpy }
      });

      const res = await syncManager.sincronizarTombstones();

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(fromSpy).toHaveBeenCalledWith('actividades_personales');
      expect(deleteEqSpy).toHaveBeenCalledWith('codigo_legado', 'ACT-021');
      expect(deleteEqSpy).not.toHaveBeenCalledWith('id', 'ACT-021');
      expect(updateSpy).toHaveBeenCalledWith('ACT-021', { sync_status: 'synced' });
      expect(falloSpy).not.toHaveBeenCalled();
    });

    it('purga localmente tombstones no-UUID de tablas sin codigo_legado sin invocar Supabase ni Circuit Breaker', async () => {
      const mockTombstones = [
        {
          id: 'VINC-LEGADO-09',
          tabla: 'habitos_metas_vinculos',
          deleted_at: new Date().toISOString(),
          sync_status: 'pending' as const
        }
      ];

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce(mockTombstones).mockResolvedValueOnce([]);
      const deleteLocalSpy = vi.spyOn(db.tombstones, 'delete').mockResolvedValue(undefined);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const falloSpy = vi.spyOn(syncManager, 'registrarFalloRegistro');
      const fromSpy = vi.fn();

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: fromSpy }
      });

      const res = await syncManager.sincronizarTombstones();

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(fromSpy).not.toHaveBeenCalled();
      expect(deleteLocalSpy).toHaveBeenCalledWith('VINC-LEGADO-09');
      expect(warnSpy).toHaveBeenCalled();
      expect(falloSpy).not.toHaveBeenCalled();
    });

    it('si Supabase responde error 22P02 (400 UUID inválido), purga tombstone localmente sin activar Circuit Breaker', async () => {
      const uuidSospechoso = '22222222-2222-4222-8222-222222222222';
      const mockTombstones = [
        {
          id: uuidSospechoso,
          tabla: 'actividades_personales',
          deleted_at: new Date().toISOString(),
          sync_status: 'pending' as const
        }
      ];

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce(mockTombstones).mockResolvedValueOnce([]);
      const deleteLocalSpy = vi.spyOn(db.tombstones, 'delete').mockResolvedValue(undefined);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const falloSpy = vi.spyOn(syncManager, 'registrarFalloRegistro');

      const deleteEqSpy = vi.fn().mockResolvedValue({
        error: {
          code: '22P02',
          status: 400,
          message: 'invalid input syntax for type uuid: "ACT-029"'
        }
      });
      const deleteSpy = vi.fn().mockReturnValue({ eq: deleteEqSpy });
      const fromSpy = vi.fn().mockReturnValue({ delete: deleteSpy });

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: fromSpy }
      });

      const res = await syncManager.sincronizarTombstones();

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(deleteLocalSpy).toHaveBeenCalledWith(uuidSospechoso);
      expect(warnSpy).toHaveBeenCalled();
      expect(falloSpy).not.toHaveBeenCalled();
    });
  });

  describe('REQ-FIX-SYNC-TAREAS-CUARENTENA-01: Tareas Sueltas sin Proyecto/Hito y Saneamiento de Huérfanas', () => {
    afterEach(() => {
      syncManager.limpiarCuarentenaFk();
      vi.restoreAllMocks();
    });

    it('esIdSemillaSintetico distingue IDs semilla sintéticos (t0000...) de UUIDs válidos', () => {
      expect(esIdSemillaSintetico('t0000000-0000-0000-0000-000000000001')).toBe(true);
      expect(esIdSemillaSintetico('p0000000-0000-0000-0000-000000000001')).toBe(true);
      expect(esIdSemillaSintetico('550e8400-e29b-41d4-a716-446655440001')).toBe(false);
    });

    it('sanitizarTareaPayload conserva proyecto_id: null e hito_id: null para tarea suelta aunque existan otros proyectos/hitos', () => {
      const pMap = new Map<string, string>([['PRO-001', '550e8400-e29b-41d4-a716-446655440001']]);
      const hMap = new Map<string, string>([['WP-001', '550e8400-e29b-41d4-a716-446655440010']]);
      const tareaSuelta: TareaRecord = {
        id: '660e8400-e29b-41d4-a716-446655440099',
        user_id: DEFAULT_USER_ID,
        codigo_legado: 'TAR-901',
        proyecto_codigo: '',
        hito_codigo: '',
        nombre_tarea_actividad: 'Llamar al banco',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: '02_P2_Media',
        nivel_energia_requerido: 'Media_Operativa',
        horas_estimadas: 1,
        horas_reales: 0,
        fecha_programada: '2026-12-11',
        agendado_calendar: 'No',
        updated_at: '2026-12-11T10:00:00.000Z',
        sync_status: 'pending'
      };

      const payload = sanitizarTareaPayload(tareaSuelta, pMap, hMap, DEFAULT_USER_ID);
      expect(payload.proyecto_id).toBeNull();
      expect(payload.hito_id).toBeNull();
    });

    it('sincronizarTareas sincroniza una tarea suelta con proyecto_id: null e hito_id: null sin mandarla a cuarentena', async () => {
      const tareaSuelta: TareaRecord = {
        id: '660e8400-e29b-41d4-a716-446655440100',
        user_id: DEFAULT_USER_ID,
        codigo_legado: 'TAR-902',
        proyecto_codigo: '',
        hito_codigo: '',
        nombre_tarea_actividad: 'Tarea suelta desde Calendario',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: '02_P2_Media',
        nivel_energia_requerido: 'Media_Operativa',
        horas_estimadas: 1,
        horas_reales: 0,
        fecha_programada: '2026-12-11',
        agendado_calendar: 'No',
        updated_at: '2026-12-11T10:00:00.000Z',
        sync_status: 'pending'
      };

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce([tareaSuelta]);
      vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue([tareaSuelta]);
      const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const maybeSingleSpy = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqSpy = vi.fn().mockReturnValue({ maybeSingle: maybeSingleSpy });
      const selectSpy = vi.fn().mockReturnValue({ eq: eqSpy });
      const fromSpy = vi.fn().mockReturnValue({ select: selectSpy, upsert: upsertSpy });

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: fromSpy }
      });

      const res = await syncManager.sincronizarTareas(new Map(), new Map());

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(syncManager.estaEnCuarentenaFk(tareaSuelta.id)).toBe(false);
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      const payloadEnviado = upsertSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payloadEnviado.proyecto_id).toBeNull();
      expect(payloadEnviado.hito_id).toBeNull();
      expect(updateSpy).toHaveBeenCalledWith(
        tareaSuelta.id,
        expect.objectContaining({ sync_status: 'synced' })
      );
    });

    it('sincronizarTareas purga tareas semilla sintéticas huérfanas (TAR-001..TAR-058) con log agrupado y sin bucle de cuarentena', async () => {
      const tareasSemillaHuerfanas: TareaRecord[] = [
        {
          id: 't0000000-0000-0000-0000-000000000001',
          user_id: DEFAULT_USER_ID,
          codigo_legado: 'TAR-001',
          proyecto_codigo: 'PRO-001',
          hito_codigo: 'WP-001',
          nombre_tarea_actividad: 'Revisar temario PMP',
          estado_tarea: '04_Completado',
          prioridad_eisenhower: '01_P1_Alta',
          nivel_energia_requerido: 'Alta_Cognitiva_DeepWork',
          horas_estimadas: 4,
          horas_reales: 4,
          fecha_programada: '2026-03-04',
          agendado_calendar: 'No',
          updated_at: '2026-10-16T12:07:12.657Z',
          sync_status: 'pending'
        },
        {
          id: 't0000000-0000-0000-0000-000000000058',
          user_id: DEFAULT_USER_ID,
          codigo_legado: 'TAR-058',
          proyecto_codigo: 'PRO-012',
          hito_codigo: 'WP-027',
          nombre_tarea_actividad: 'Evaluar postulaciones',
          estado_tarea: '02_Por_Hacer',
          prioridad_eisenhower: '01_P1_Alta',
          nivel_energia_requerido: 'Alta_Cognitiva_DeepWork',
          horas_estimadas: 2,
          horas_reales: 0,
          fecha_programada: '2026-10-12',
          agendado_calendar: 'No',
          updated_at: '2026-10-16T12:07:12.657Z',
          sync_status: 'pending'
        }
      ];

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce(tareasSemillaHuerfanas);
      vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue(tareasSemillaHuerfanas);
      const deleteSpy = vi.spyOn(db.tareas, 'delete').mockResolvedValue(undefined);
      const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const upsertSpy = vi.fn();

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: vi.fn().mockReturnValue({ upsert: upsertSpy }) }
      });

      const res = await syncManager.sincronizarTareas(new Map(), new Map());

      expect(res.failed).toBe(0);
      expect(upsertSpy).not.toHaveBeenCalled();
      expect(deleteSpy).toHaveBeenCalledWith('t0000000-0000-0000-0000-000000000001');
      expect(deleteSpy).toHaveBeenCalledWith('t0000000-0000-0000-0000-000000000058');
      expect(updateSpy).not.toHaveBeenCalledWith(expect.any(String), { sync_status: 'quarantined' });
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0][0]).toContain('TAR-001, TAR-058');
    });

    it('sincronizarTareas desvincula proyecto eliminado de una tarea activa con UUID real y la sincroniza como tarea suelta', async () => {
      const tareaActivaHuerfana: TareaRecord = {
        id: '660e8400-e29b-41d4-a716-446655440200',
        user_id: DEFAULT_USER_ID,
        codigo_legado: 'TAR-910',
        proyecto_codigo: 'PRO-ELIMINADO',
        hito_codigo: 'WP-ELIMINADO',
        nombre_tarea_actividad: 'Tarea activa cuyo proyecto se borró',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: '01_P1_Alta',
        nivel_energia_requerido: 'Media_Operativa',
        horas_estimadas: 2,
        horas_reales: 0,
        fecha_programada: '2026-12-11',
        agendado_calendar: 'No',
        updated_at: '2026-12-11T10:00:00.000Z',
        sync_status: 'pending'
      };

      vi.spyOn(syncManager, 'obtenerRegistrosPendientes').mockResolvedValueOnce([tareaActivaHuerfana]);
      vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue([tareaActivaHuerfana]);
      const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const maybeSingleSpy = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqSpy = vi.fn().mockReturnValue({ maybeSingle: maybeSingleSpy });
      const selectSpy = vi.fn().mockReturnValue({ eq: eqSpy });

      Object.defineProperty(syncManager, 'supabase', {
        configurable: true,
        writable: true,
        value: { from: vi.fn().mockReturnValue({ select: selectSpy, upsert: upsertSpy }) }
      });

      const res = await syncManager.sincronizarTareas(new Map(), new Map());

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(updateSpy).toHaveBeenCalledWith(
        tareaActivaHuerfana.id,
        expect.objectContaining({ proyecto_codigo: '', hito_codigo: '' })
      );
      const payloadEnviado = upsertSpy.mock.calls[0][0] as Record<string, unknown>;
      expect(payloadEnviado.proyecto_id).toBeNull();
      expect(payloadEnviado.hito_id).toBeNull();
    });
  });

  describe('REQ-FIX-SEED-FLASH-01: Bloqueo de Re-Siembra y Purga de Semillas Sintéticas', () => {
    afterEach(() => {
      try {
        window?.localStorage?.removeItem(LS_SEED_DISABLED_KEY);
      } catch {
        // entorno sin localStorage
      }
      vi.restoreAllMocks();
    });

    it('purgarRegistrosSemillaSinteticos elimina p0000/h0000/t0000 preservando registros con UUID real', async () => {
      const uuidProyReal = '550e8400-e29b-41d4-a716-446655440001';
      const uuidHitoReal = '550e8400-e29b-41d4-a716-446655440002';
      const uuidTarReal = '550e8400-e29b-41d4-a716-446655440003';

      vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([
        { id: 'p0000000-0000-0000-0000-000000000001' } as ProyectoRecord,
        { id: uuidProyReal } as ProyectoRecord
      ]);
      vi.spyOn(db.hitos_wbs, 'toArray').mockResolvedValue([
        { id: 'h0000000-0000-0000-0000-000000000001' } as HitoWbsRecord,
        { id: uuidHitoReal } as HitoWbsRecord
      ]);
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue([
        { id: 't0000000-0000-0000-0000-000000000001' } as TareaRecord,
        { id: uuidTarReal } as TareaRecord
      ]);

      const delProySpy = vi.spyOn(db.proyectos, 'bulkDelete').mockResolvedValue(undefined);
      const delHitoSpy = vi.spyOn(db.hitos_wbs, 'bulkDelete').mockResolvedValue(undefined);
      const delTarSpy = vi.spyOn(db.tareas, 'bulkDelete').mockResolvedValue(undefined);

      const total = await purgarRegistrosSemillaSinteticos();

      expect(total).toBe(3);
      expect(delProySpy).toHaveBeenCalledWith(['p0000000-0000-0000-0000-000000000001']);
      expect(delHitoSpy).toHaveBeenCalledWith(['h0000000-0000-0000-0000-000000000001']);
      expect(delTarSpy).toHaveBeenCalledWith(['t0000000-0000-0000-0000-000000000001']);
    });

    it('inicializarDatosSemillaSiVacio omite siembra demo si la cuenta ya fue sincronizada y purga semillas remanentes', async () => {
      const storageMock = new Map<string, string>([[LS_SEED_DISABLED_KEY, 'true']]);
      const originalWindow = globalThis.window;
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: {
          ...(originalWindow || {}),
          localStorage: {
            getItem: (k: string) => storageMock.get(k) ?? null,
            setItem: (k: string, v: string) => {
              storageMock.set(k, v);
            },
            removeItem: (k: string) => {
              storageMock.delete(k);
            }
          }
        }
      });

      try {
        const bulkPutProySpy = vi.spyOn(db.proyectos, 'bulkPut').mockResolvedValue('' as never);
        const bulkPutTarSpy = vi.spyOn(db.tareas, 'bulkPut').mockResolvedValue('' as never);
        vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([
          { id: 'p0000000-0000-0000-0000-000000000001' } as ProyectoRecord
        ]);
        vi.spyOn(db.hitos_wbs, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.tareas, 'toArray').mockResolvedValue([
          { id: 't0000000-0000-0000-0000-000000000001' } as TareaRecord
        ]);
        const bulkDelProySpy = vi.spyOn(db.proyectos, 'bulkDelete').mockResolvedValue(undefined);
        const bulkDelTarSpy = vi.spyOn(db.tareas, 'bulkDelete').mockResolvedValue(undefined);

        await inicializarDatosSemillaSiVacio();

        expect(bulkPutProySpy).not.toHaveBeenCalled();
        expect(bulkPutTarSpy).not.toHaveBeenCalled();
        expect(bulkDelProySpy).toHaveBeenCalledWith(['p0000000-0000-0000-0000-000000000001']);
        expect(bulkDelTarSpy).toHaveBeenCalledWith(['t0000000-0000-0000-0000-000000000001']);
      } finally {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          writable: true,
          value: originalWindow
        });
      }
    });
  });

  describe('REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Purga Financiera, Puente con Tombstones y Bootstrap Push-First', () => {
    it('purgarRegistrosSemillaSinteticos elimina g0000... e i0000... conservando UUIDs reales', async () => {
      const uuidGastoReal = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
      const uuidIngresoReal = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

      vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.hitos_wbs, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.cuotas, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.metas_planes, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.ideas, 'toArray').mockResolvedValue([]);
      vi.spyOn(db.gastos, 'toArray').mockResolvedValue([
        { id: 'g0000000-0000-0000-0000-000000000001' } as GastoRecord,
        { id: uuidGastoReal } as GastoRecord
      ]);
      vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([
        { id: 'i0000000-0000-0000-0000-000000000001' } as IngresoRecord,
        { id: uuidIngresoReal } as IngresoRecord
      ]);

      const delGastosSpy = vi.spyOn(db.gastos, 'bulkDelete').mockResolvedValue(undefined);
      const delIngresosSpy = vi.spyOn(db.ingresos, 'bulkDelete').mockResolvedValue(undefined);

      const total = await purgarRegistrosSemillaSinteticos();

      expect(total).toBe(2);
      expect(delGastosSpy).toHaveBeenCalledWith(['g0000000-0000-0000-0000-000000000001']);
      expect(delIngresosSpy).toHaveBeenCalledWith(['i0000000-0000-0000-0000-000000000001']);
    });

    it('cargarSnapshotDesdePuenteLocal ignora ingresos sintéticos y cualquier ingreso en db.tombstones', async () => {
      const originalWindow = globalThis.window;
      const originalFetch = globalThis.fetch;

      const uuidTombstoned = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
      const uuidValido = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: {
          ...(originalWindow || {}),
          location: { hostname: 'localhost', protocol: 'http:' }
        }
      });

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: {
            ingresos: [
              { id: 'i0000000-0000-0000-0000-000000000001', codigo_legado: 'ING-032' },
              { id: uuidTombstoned, codigo_legado: 'ING-099' },
              { id: uuidValido, codigo_legado: 'ING-100' }
            ]
          }
        })
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      try {
        vi.spyOn(db.tombstones, 'toArray').mockResolvedValue([
          {
            id: uuidTombstoned,
            tabla: 'ingresos',
            deleted_at: '2026-12-11T00:00:00.000Z',
            sync_status: 'pending'
          } as TombstoneRecord
        ]);
        vi.spyOn(db, 'transaction').mockImplementation(
          (async (...args: unknown[]) => {
            const fn = args[args.length - 1] as () => Promise<void>;
            await fn();
          }) as unknown as typeof db.transaction
        );
        vi.spyOn(db.ingresos, 'where').mockReturnValue({
          anyOf: () => ({ primaryKeys: async () => [] }),
          equals: () => ({ primaryKeys: async () => [] })
        } as unknown as ReturnType<typeof db.ingresos.where>);
        const bulkPutIngresosSpy = vi.spyOn(db.ingresos, 'bulkPut').mockResolvedValue('' as never);

        const ok = await syncManager.cargarSnapshotDesdePuenteLocal();

        expect(ok).toBe(true);
        expect(bulkPutIngresosSpy).toHaveBeenCalledTimes(1);
        expect(bulkPutIngresosSpy).toHaveBeenCalledWith([
          { id: uuidValido, codigo_legado: 'ING-100' }
        ]);
      } finally {
        globalThis.fetch = originalFetch;
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          writable: true,
          value: originalWindow
        });
      }
    });

    it('Bootstrap Push-First: marca pending registros reales locales, los sube primero y no los borra si Supabase devuelve 0 filas', async () => {
      const storageMock = new Map<string, string>();
      const originalWindow = globalThis.window;
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: {
          ...(originalWindow || {}),
          localStorage: {
            getItem: (k: string) => storageMock.get(k) ?? null,
            setItem: (k: string, v: string) => {
              storageMock.set(k, v);
            },
            removeItem: (k: string) => {
              storageMock.delete(k);
            }
          }
        }
      });

      const gastoReal: GastoRecord = {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '22222222-2222-4222-8222-222222222222',
        codigo_legado: 'GAS-083',
        tipo_origen: 'PERSONAL',
        categoria_gasto: 'General',
        fecha_gasto: '2026-12-10',
        descripcion_gasto: 'Gasto real producción',
        moneda_original: 'PEN',
        monto_original: 120,
        tipo_cambio: 1,
        monto_pen: 120,
        modalidad: 'CONTADO',
        metodo_pago: 'EFECTIVO',
        estado_pago: 'PAGADO',
        updated_at: '2026-12-10T10:00:00.000Z',
        sync_status: 'synced'
      };

      try {
        syncManager.habilitarSyncFinanzasRemoto(true);
        (syncManager as unknown as { supabase: unknown }).supabase = {
          from: vi.fn().mockReturnValue({
            select: vi.fn().mockResolvedValue({ data: [], error: null })
          })
        };

        vi.spyOn(db.proyectos, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.hitos_wbs, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.metas_planes, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.ideas, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.gastos, 'toArray').mockResolvedValue([gastoReal]);
        vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.cuotas, 'toArray').mockResolvedValue([]);
        vi.spyOn(db.tombstones, 'toArray').mockResolvedValue([]);

        const updateGastoSpy = vi.spyOn(db.gastos, 'update').mockResolvedValue(1);
        const bulkDeleteGastosSpy = vi.spyOn(db.gastos, 'bulkDelete').mockResolvedValue(undefined);

        const pushGastosSpy = vi
          .spyOn(syncManager, 'sincronizarGastos')
          .mockResolvedValue({ success: 1, failed: 0 });
        const pushIngresosSpy = vi
          .spyOn(syncManager, 'sincronizarIngresos')
          .mockResolvedValue({ success: 0, failed: 0 });
        const pushCuotasSpy = vi
          .spyOn(syncManager, 'sincronizarCuotas')
          .mockResolvedValue({ success: 0, failed: 0 });

        // 1. Antes del bootstrap, un pull con 0 filas remotas JAMÁS borra el gasto real local
        await syncManager.descargarDatosDescendientes(['gastos']);
        expect(bulkDeleteGastosSpy).not.toHaveBeenCalled();

        // 2. Ejecutar Bootstrap Push-First: marca pending, sube primero y persiste flag de migración
        const migrado = await syncManager.ejecutarBootstrapFinanzasPushFirst();
        expect(migrado).toBe(true);
        expect(updateGastoSpy).toHaveBeenCalledWith(gastoReal.id, { sync_status: 'pending' });
        expect(pushGastosSpy).toHaveBeenCalledTimes(1);
        expect(pushIngresosSpy).toHaveBeenCalledTimes(1);
        expect(pushCuotasSpy).toHaveBeenCalledTimes(1);
        expect(storageMock.get('pmo_finanzas_cloud_migrated_v1')).toBe('true');
      } finally {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          writable: true,
          value: originalWindow
        });
      }
    });
  });

  describe('REQ-FIX-SYNC-CONSOLE-3X-01: Fix onConflict Cuotas, FK user_id Logs y Canal Realtime', () => {
    it('sincronizarCuotas usa { onConflict: "id" } con UUID válido', async () => {
      const uuidCuota = '11111111-1111-4111-8111-111111111199';
      const uuidUser = '22222222-2222-4222-8222-222222222299';
      const cuotaMock: CuotaRecord = {
        id: uuidCuota,
        user_id: uuidUser,
        codigo_legado: 'CUO-001',
        entidad_financiera: 'BCP',
        numero_cuota: 1,
        total_cuotas: 6,
        monto_cuota: 250,
        moneda: 'PEN',
        fecha_vencimiento: '2026-12-20',
        estado_cuota: 'PENDIENTE',
        updated_at: '2026-12-11T10:00:00.000Z',
        sync_status: 'pending'
      };

      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const fromSpy = vi.fn().mockReturnValue({
        upsert: upsertSpy,
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null })
          })
        })
      });

      syncManager.habilitarSyncFinanzasRemoto(true);
      (syncManager as unknown as { supabase: unknown }).supabase = { from: fromSpy };
      vi.spyOn(syncManager, 'resolverUsuarioActivo').mockResolvedValue(uuidUser);
      vi.spyOn(db.cuotas, 'where').mockReturnValue({
        anyOf: () => ({ toArray: async () => [cuotaMock] }),
        equals: () => ({ toArray: async () => [cuotaMock] })
      } as unknown as ReturnType<typeof db.cuotas.where>);
      const updateSpy = vi.spyOn(db.cuotas, 'update').mockResolvedValue(1);

      const res = await syncManager.sincronizarCuotas();

      expect(res.success).toBe(1);
      expect(res.failed).toBe(0);
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: uuidCuota, user_id: uuidUser }),
        { onConflict: 'id' }
      );
      expect(updateSpy).toHaveBeenCalledWith(
        uuidCuota,
        expect.objectContaining({ sync_status: 'synced' })
      );
    });

    it('sincronizarLogsHabito omite push sin cuarentenar sin sesión real y rescata/empuja con auth.uid() real', async () => {
      const uuidLog = '33333333-3333-4333-8333-333333333399';
      const uuidHab = '44444444-4444-4444-8444-444444444499';
      const uuidSession = '55555555-5555-4555-8555-555555555599';
      const logMock: HabitoLogRecord = {
        id: uuidLog,
        user_id: DEFAULT_USER_ID,
        habito_id: uuidHab,
        fecha_registro: '2026-12-11',
        completado: true,
        valor_cuantitativo_sumado: 1,
        updated_at: '2026-12-11T10:00:00.000Z',
        sync_status: 'pending'
      };

      const upsertSpy = vi.fn().mockResolvedValue({ error: null });
      const fromSpy = vi.fn().mockReturnValue({ upsert: upsertSpy });
      (syncManager as unknown as { supabase: unknown }).supabase = { from: fromSpy };

      // 1. Sin sesión real (DEFAULT_USER_ID): omite push sin cuarentenar
      vi.spyOn(syncManager, 'resolverUsuarioActivo').mockResolvedValue(DEFAULT_USER_ID);
      const resSinSesion = await syncManager.sincronizarLogsHabito(new Map([[uuidHab, uuidHab]]));
      expect(resSinSesion.success).toBe(0);
      expect(resSinSesion.failed).toBe(0);
      expect(upsertSpy).not.toHaveBeenCalled();

      // 2. Con sesión autenticada real: rescata quarantined y empuja con user_id de sesión
      vi.spyOn(syncManager, 'resolverUsuarioActivo').mockResolvedValue(uuidSession);
      const modifySpy = vi.fn().mockResolvedValue(1);
      vi.spyOn(db.habito_cumplimiento_logs, 'where').mockReturnValue({
        equals: () => ({ modify: modifySpy, toArray: async () => [logMock] }),
        anyOf: () => ({ toArray: async () => [logMock] })
      } as unknown as ReturnType<typeof db.habito_cumplimiento_logs.where>);
      const updateLogSpy = vi.spyOn(db.habito_cumplimiento_logs, 'update').mockResolvedValue(1);

      const resConSesion = await syncManager.sincronizarLogsHabito(new Map([[uuidHab, uuidHab]]));
      expect(modifySpy).toHaveBeenCalledWith({ sync_status: 'pending' });
      expect(resConSesion.success).toBe(1);
      expect(upsertSpy).toHaveBeenCalledWith(
        expect.objectContaining({ id: uuidLog, user_id: uuidSession, habito_id: uuidHab }),
        { onConflict: 'id' }
      );
      expect(updateLogSpy).toHaveBeenCalledWith(
        uuidLog,
        expect.objectContaining({ sync_status: 'synced' })
      );
    });

    it('setupRealtimeSubscriptions elimina canales previos pmo-realtime-channel antes de registrar postgres_changes', () => {
      const canalPrevio = { topic: 'realtime:pmo-realtime-channel', unsubscribe: vi.fn() };
      const removeChannelSpy = vi.fn().mockResolvedValue('ok');
      const getChannelsSpy = vi.fn().mockReturnValue([canalPrevio]);

      const onSpy = vi.fn();
      const subscribeSpy = vi.fn();
      const nuevoCanal = {
        state: 'closed',
        on: (...args: unknown[]) => {
          onSpy(...args);
          return nuevoCanal;
        },
        subscribe: subscribeSpy,
        unsubscribe: vi.fn()
      };
      const channelSpy = vi.fn().mockReturnValue(nuevoCanal);

      (syncManager as unknown as { realtimeChannel: unknown }).realtimeChannel = null;
      (syncManager as unknown as { supabase: unknown }).supabase = {
        getChannels: getChannelsSpy,
        removeChannel: removeChannelSpy,
        channel: channelSpy
      };

      syncManager.setupRealtimeSubscriptions();

      expect(getChannelsSpy).toHaveBeenCalledTimes(1);
      expect(removeChannelSpy).toHaveBeenCalledWith(canalPrevio);
      expect(channelSpy).toHaveBeenCalledWith('pmo-realtime-channel');
      expect(onSpy).toHaveBeenCalled();
      expect(subscribeSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('REQ-FIX-CONFIG-USER-ID-400: sincronizarConfiguracion() y Circuit Breaker', () => {
    it('activa Circuit Breaker tras 3 fallos 400 consecutivos y limpia el contador al sincronizar con éxito', async () => {
      syncManager.resetRecordRetryCount('CALENDARIO_PREFERENCIAS');
      syncManager.limpiarCuarentenaFk();

      const cfgMock = {
        id: 'CALENDARIO_PREFERENCIAS',
        codigo_legado: 'CALENDARIO_PREFERENCIAS',
        valor: { capacidadDiariaHoras: 8, monedaPredeterminada: 'PEN' },
        updated_at: '2026-12-19T12:00:00.000Z',
        sync_status: 'pending' as const
      };

      const whereSpy = vi.spyOn(db.configuracion_usuario, 'where').mockReturnValue({
        anyOf: () => ({ toArray: async () => [cfgMock] }),
        equals: () => ({ toArray: async () => [cfgMock] })
      } as unknown as ReturnType<typeof db.configuracion_usuario.where>);
      const updateSpy = vi.spyOn(db.configuracion_usuario, 'update').mockResolvedValue(1);

      const upsertFailSpy = vi.fn().mockResolvedValue({
        error: {
          code: '400',
          status: 400,
          message: 'Bad Request: payload temporalmente rechazado por el servidor'
        }
      });
      (syncManager as unknown as { supabase: unknown }).supabase = {
        from: vi.fn().mockReturnValue({ upsert: upsertFailSpy })
      };

      // 3 fallos consecutivos deben incrementar el contador y frenar el 4to intento
      const r1 = await syncManager.sincronizarConfiguracion();
      const r2 = await syncManager.sincronizarConfiguracion();
      const r3 = await syncManager.sincronizarConfiguracion();
      expect(r1.failed).toBe(1);
      expect(r2.failed).toBe(1);
      expect(r3.failed).toBe(1);
      expect(syncManager.getRecordRetryCount('CALENDARIO_PREFERENCIAS')).toBe(3);

      // 4to intento: Circuit Breaker omite el registro sin disparar red
      const r4 = await syncManager.sincronizarConfiguracion();
      expect(r4).toEqual({ success: 0, failed: 0 });
      expect(upsertFailSpy).toHaveBeenCalledTimes(3);

      // Al resetear y sincronizar con éxito tras aplicar la migración SQL, limpia el contador
      syncManager.resetRecordRetryCount('CALENDARIO_PREFERENCIAS');
      syncManager.registrarFalloRegistro('CALENDARIO_PREFERENCIAS', 'configuracion_usuario');
      expect(syncManager.getRecordRetryCount('CALENDARIO_PREFERENCIAS')).toBe(1);

      const upsertOkSpy = vi.fn().mockResolvedValue({ error: null });
      (syncManager as unknown as { supabase: unknown }).supabase = {
        from: vi.fn().mockReturnValue({ upsert: upsertOkSpy })
      };

      const rOk = await syncManager.sincronizarConfiguracion();
      expect(rOk).toEqual({ success: 1, failed: 0 });
      expect(syncManager.getRecordRetryCount('CALENDARIO_PREFERENCIAS')).toBe(0);
      expect(updateSpy).toHaveBeenCalledWith(
        'CALENDARIO_PREFERENCIAS',
        expect.objectContaining({ sync_status: 'synced' })
      );

      whereSpy.mockRestore();
      updateSpy.mockRestore();
    });
  });
});
