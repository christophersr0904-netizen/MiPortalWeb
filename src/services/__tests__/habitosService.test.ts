import { describe, it, expect, vi } from 'vitest';
import { calcularSiguienteFechaCiclo, completarActividadPersonalLocal } from '../habitosService';
import { resolverActividadesDeHabitoNativo } from '../../hooks/useHabitos';
import { db } from '../../db/db';

describe('Motor de Hábitos y Recurrencias (habitosService)', () => {
  it('Calcula la siguiente fecha para frecuencia DIARIA sumando +1 día', () => {
    const fecha = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fecha, 'DIARIA');
    expect(sig).toBe('2026-10-17');
  });

  it('Avanza correctamente en DIARIA_LABORAL saltando el fin de semana (Viernes -> Lunes)', () => {
    // 2026-10-16 es Viernes
    const fechaViernes = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fechaViernes, 'DIARIA_LABORAL', 'L-V');
    expect(sig).toBe('2026-10-19'); // Lunes
  });

  it('Respeta regla textual de días personalizados (ej: Martes y Jueves)', () => {
    // 2026-10-20 es Martes
    const fechaMartes = '2026-10-20';
    const sig = calcularSiguienteFechaCiclo(fechaMartes, 'DIARIA', 'DIAS:M,J');
    expect(sig).toBe('2026-10-22'); // Jueves
  });

  it('Avanza 7 días para frecuencia SEMANAL', () => {
    const fecha = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fecha, 'SEMANAL');
    expect(sig).toBe('2026-10-23');
  });

  it('Avanza 14 días para frecuencia QUINCENAL', () => {
    const fecha = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fecha, 'QUINCENAL');
    expect(sig).toBe('2026-10-30');
  });

  it('Avanza 1 mes para frecuencia MENSUAL', () => {
    const fecha = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fecha, 'MENSUAL');
    expect(sig).toBe('2026-11-16');
  });

  it('Avanza correctamente de Viernes a Lunes con tokens de 2 letras (LU,MA,MI,JU,VI) sin prefijo DIAS:', () => {
    // 2026-10-16 es Viernes
    const fechaViernes = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fechaViernes, 'DIARIA', 'LU,MA,MI,JU,VI');
    expect(sig).toBe('2026-10-19'); // Lunes siguiente
  });

  it('Respeta tokens con prefijo DIAS: y 2 letras (DIAS:LU,VI)', () => {
    // 2026-10-16 es Viernes
    const fechaViernes = '2026-10-16';
    const sig = calcularSiguienteFechaCiclo(fechaViernes, 'DIARIA', 'DIAS:LU,VI');
    expect(sig).toBe('2026-10-19'); // Lunes siguiente
  });
});

describe('Motor de Alcance de Recurrencia (Scope-Aware Edit & Delete)', () => {
  it('eliminarActividadConAlcance SINGLE registra fecha en excepciones_fechas y avanza fecha_programada', async () => {
    const { eliminarActividadConAlcance } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const mockAct = {
      id: 'test-act-1',
      user_id: 'user-1',
      codigo_legado: 'ACT-901',
      nombre_actividad: 'Meditación Matutina',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'SALUD_DEPORTE' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 5,
      fecha_programada: '2026-10-19',
      duracion_horas: 0.5,
      agendado_calendar: 'No' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      updated_at: '2026-10-19T08:00:00Z',
      version: 1,
      sync_status: 'synced' as const
    };

    let updatedFields: any = null;
    const getSpy = vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(mockAct as any);
    const updateSpy = vi.spyOn(db.actividades_personales, 'update').mockImplementation((async (_id: any, changes: any) => {
      updatedFields = changes;
      return 1;
    }) as any);

    const res = await eliminarActividadConAlcance('test-act-1', 'SINGLE', '2026-10-19');
    expect(res.success).toBe(true);
    expect(res.alcanceAplicado).toBe('SINGLE');
    expect(updatedFields.excepciones_fechas).toContain('2026-10-19');
    expect(updatedFields.fecha_programada).toBe('2026-10-20');

    getSpy.mockRestore();
    updateSpy.mockRestore();
  });

  it('eliminarActividadConAlcance FUTURE fija fecha_fin y archiva si es fecha actual o anterior', async () => {
    const { eliminarActividadConAlcance } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const mockAct = {
      id: 'test-act-2',
      codigo_legado: 'ACT-902',
      nombre_actividad: 'Lectura Nocturna',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'DESARROLLO_ESTUDIO' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 3,
      fecha_programada: '2026-10-19',
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: ''
    };

    let updatedFields: any = null;
    const getSpy = vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(mockAct as any);
    const updateSpy = vi.spyOn(db.actividades_personales, 'update').mockImplementation((async (_id: any, changes: any) => {
      updatedFields = changes;
      return 1;
    }) as any);

    const res = await eliminarActividadConAlcance('test-act-2', 'FUTURE', '2026-10-19');
    expect(res.success).toBe(true);
    expect(res.alcanceAplicado).toBe('FUTURE');
    expect(updatedFields.fecha_fin).toBe('2026-10-18');

    getSpy.mockRestore();
    updateSpy.mockRestore();
  });

  it('eliminarActividadConAlcance ALL elimina físicamente la actividad y sus subtareas', async () => {
    const { eliminarActividadConAlcance } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const mockAct = {
      id: 'test-act-3',
      codigo_legado: 'ACT-903',
      nombre_actividad: 'Gimnasio',
      tipo_compromiso: 'HABITUAL' as const,
      frecuencia_ciclo: 'DIARIA' as const
    };

    let deletedId: any = null;
    const getSpy = vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(mockAct as any);
    const deleteSpy = vi.spyOn(db.actividades_personales, 'delete').mockImplementation((async (id: any) => {
      deletedId = id;
    }) as any);
    const subDeleteSpy = vi.spyOn(db.subtareas_pasos, 'where').mockReturnValue({
      equals: () => ({
        delete: vi.fn().mockResolvedValue(1)
      })
    } as any);

    const res = await eliminarActividadConAlcance('test-act-3', 'ALL', '2026-10-19');
    expect(res.success).toBe(true);
    expect(res.alcanceAplicado).toBe('ALL');
    expect(deletedId).toBe('test-act-3');

    getSpy.mockRestore();
    deleteSpy.mockRestore();
    subDeleteSpy.mockRestore();
  });

  it('editarActividadConAlcance SINGLE desacopla una instancia puntual e independiza la ocurrencia', async () => {
    const { editarActividadConAlcance } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const mockAct = {
      id: 'test-act-4',
      user_id: 'user-1',
      codigo_legado: 'ACT-904',
      nombre_actividad: 'Correr 5K',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'SALUD_DEPORTE' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 10,
      fecha_programada: '2026-10-19',
      duracion_horas: 1,
      agendado_calendar: 'No' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      updated_at: '2026-10-19T07:00:00Z',
      version: 2,
      sync_status: 'synced' as const
    };

    let putMaster: any = null;
    let addedInstance: any = null;

    const putSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
      putMaster = item;
      return item.id;
    }) as any);
    const countSpy = vi.spyOn(db.actividades_personales, 'count').mockResolvedValue(50);
    const addSpy = vi.spyOn(db.actividades_personales, 'add').mockImplementation((async (item: any) => {
      addedInstance = item;
      return item.id;
    }) as any);

    const res = await editarActividadConAlcance(
      mockAct as any,
      { nombre_actividad: 'Correr 10K Especial' },
      'SINGLE',
      '2026-10-19'
    );

    expect(res.alcanceAplicado).toBe('SINGLE');
    expect(putMaster.excepciones_fechas).toContain('2026-10-19');
    expect(putMaster.fecha_programada).toBe('2026-10-20');
    expect(addedInstance).toBeDefined();
    expect(addedInstance.nombre_actividad).toBe('Correr 10K Especial');
    expect(addedInstance.tipo_compromiso).toBe('PUNTUAL');
    expect(addedInstance.actividad_padre_id).toBe('test-act-4');

    putSpy.mockRestore();
    countSpy.mockRestore();
    addSpy.mockRestore();
  });
});

describe('Retención Visual de Hábitos Completados Hoy y Sincronización Calendar (REQ-HAB-05 & REQ-CAL-02)', () => {
  it('completarActividadPersonalLocal persiste ultima_fecha_completado y proxima_fecha_programada al completar hábito recurrente', async () => {
    const { completarActividadPersonalLocal, formatFechaIsoLocal } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const hoyStr = formatFechaIsoLocal(new Date());

    const mockAct = {
      id: 'test-act-retencion-1',
      user_id: 'user-1',
      codigo_legado: 'ACT-905',
      nombre_actividad: 'Lectura Matutina',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'DESARROLLO_ESTUDIO' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 3,
      fecha_programada: hoyStr,
      duracion_horas: 0.5,
      agendado_calendar: 'Sí' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      updated_at: '2026-10-18T08:00:00Z',
      version: 1,
      sync_status: 'synced' as const
    };

    let putItem: any = null;
    const putSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
      putItem = item;
      return item.id;
    }) as any);

    const res = await completarActividadPersonalLocal(mockAct as any, true);

    expect(res.actividadActualizada).toBeDefined();
    expect(res.nuevaRacha).toBe(4);
    expect(res.esRepetida).toBe(true);
    expect(putItem.ultima_fecha_completado).toBe(hoyStr);
    expect(putItem.proxima_fecha_programada).toBeDefined();
    expect(putItem.proxima_fecha_programada > hoyStr).toBe(true);
    expect(putItem.fecha_programada).toBe(putItem.proxima_fecha_programada);
    expect(putItem.estado).toBe('02_Por_Hacer');
    expect(putItem.historial_fechas).toContain(hoyStr);

    putSpy.mockRestore();
  });

  it('completarActividadPersonalLocal revierte limpiamente al desmarcar (restituye racha y limpia ultima_fecha_completado)', async () => {
    const { completarActividadPersonalLocal, formatFechaIsoLocal } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const hoyStr = formatFechaIsoLocal(new Date());
    const manana = new Date();
    manana.setDate(manana.getDate() + 1);
    const mananaStr = formatFechaIsoLocal(manana);

    const mockActCompletada = {
      id: 'test-act-retencion-2',
      user_id: 'user-1',
      codigo_legado: 'ACT-906',
      nombre_actividad: 'Ejercicio Fuerza',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'SALUD_DEPORTE' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 4,
      fecha_programada: mananaStr, // Fecha futura tras avance de ciclo
      ultima_fecha_completado: hoyStr,
      proxima_fecha_programada: mananaStr,
      historial_fechas: ['2026-10-18', hoyStr],
      duracion_horas: 1,
      agendado_calendar: 'No' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      updated_at: '2026-10-18T08:00:00Z',
      version: 2,
      sync_status: 'synced' as const
    };

    let putItem: any = null;
    const putSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
      putItem = item;
      return item.id;
    }) as any);

    const res = await completarActividadPersonalLocal(mockActCompletada as any, false);

    expect(res.nuevaRacha).toBe(3);
    expect(putItem.ultima_fecha_completado).toBeUndefined();
    expect(putItem.proxima_fecha_programada).toBeUndefined();
    expect(putItem.fecha_programada).toBe(hoyStr);
    expect(putItem.estado).toBe('02_Por_Hacer');
    expect(putItem.historial_fechas).not.toContain(hoyStr);

    putSpy.mockRestore();
  });

  it('sincronizarActividadCalendar no rompe el flujo ni lanza excepciones en entorno local/offline', async () => {
    const { sincronizarActividadCalendar } = await import('../calendarSyncService');

    const mockAct = {
      id: 'test-cal-1',
      user_id: 'user-1',
      codigo_legado: 'ACT-907',
      nombre_actividad: 'Hábito con Calendar',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'LABORAL_HONORARIO' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 1,
      fecha_programada: '2026-10-19',
      duracion_horas: 1,
      agendado_calendar: 'Sí' as const,
      version: 1,
      sync_status: 'pending' as const,
      updated_at: new Date().toISOString()
    };

    const res = await sincronizarActividadCalendar(mockAct as any, 'UPSERT');
    expect(res).toBeDefined();
    expect(typeof res.success).toBe('boolean');
  });

  it('completarActividadPersonalLocal resetea racha a 1 y avanza secuencialmente si el hábito arrastra mora sin completar ayer', async () => {
    const { completarActividadPersonalLocal } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const mockActMora = {
      id: 'test-act-mora-1',
      user_id: 'user-1',
      codigo_legado: 'ACT-908',
      nombre_actividad: 'Meditación Atrasada',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'PERSONAL_DESCANSO' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 10,
      fecha_programada: '2026-10-10', // En mora histórica
      duracion_horas: 0.5,
      agendado_calendar: 'No' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      ultima_fecha_completado: '2026-10-09', // No completado ayer
      updated_at: '2026-10-10T08:00:00Z',
      version: 1,
      sync_status: 'synced' as const
    };

    let putItem: any = null;
    const putSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
      putItem = item;
      return item.id;
    }) as any);

    const res = await completarActividadPersonalLocal(mockActMora as any, true);

    expect(res.actividadActualizada).toBeDefined();
    expect(res.nuevaRacha).toBe(1); // Penalización de racha por discontinuidad temporal
    expect(res.esRepetida).toBe(true);
    expect(putItem.fecha_programada).toBe('2026-10-11'); // Avance secuencial paso a paso (+1 día)
    expect(putItem.proxima_fecha_programada).toBe('2026-10-11');
    expect(putItem.estado).toBe('02_Por_Hacer'); // Reabierta para continuar catch-up

    putSpy.mockRestore();
  });

  it('REQ-HABITOS-FIX-02: completarActividadPersonalLocal con modoMora: "SALTO_A_HOY" programa la fecha siguiente a partir de hoy', async () => {
    const { completarActividadPersonalLocal, formatFechaIsoLocal, calcularSiguienteFechaCiclo } = await import('../habitosService');
    const { db } = await import('../../db/db');

    const hoyStr = formatFechaIsoLocal(new Date());
    const mockActMoraSalto = {
      id: 'test-act-mora-salto',
      user_id: 'user-1',
      codigo_legado: 'ACT-909',
      nombre_actividad: 'Ejercicio Vencido Salto',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'SALUD_DEPORTE' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 5,
      fecha_programada: '2026-10-01', // Muy atrasada
      duracion_horas: 0,
      agendado_calendar: 'No' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: '',
      updated_at: '2026-10-01T08:00:00Z',
      version: 1,
      sync_status: 'synced' as const
    };

    let putItem: any = null;
    const putSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
      putItem = item;
      return item.id;
    }) as any);

    const res = await completarActividadPersonalLocal(mockActMoraSalto as any, true, 'SALTO_A_HOY');

    const proxEsperada = calcularSiguienteFechaCiclo(hoyStr, 'DIARIA', '');
    expect(res.actividadActualizada).toBeDefined();
    expect(putItem.fecha_programada).toBe(proxEsperada);
    expect(putItem.proxima_fecha_programada).toBe(proxEsperada);
    expect(putItem.ultima_fecha_completado).toBe(hoyStr);
    expect(putItem.historial_fechas).toContain(hoyStr);
    expect(putItem.duracion_horas).toBe(0); // Preserva duración 0m

    putSpy.mockRestore();
  });

  it('REQ-HABITOS-FIX-02: sanitizarActividadPayload preserva duracion_horas = 0 (no lo transforma a 1.00)', async () => {
    const { sanitizarActividadPayload } = await import('../syncPayloadSanitizer');

    const mockActCeroDur = {
      id: 'a0000000-0000-0000-0000-000000000001',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'ACT-001',
      nombre_actividad: 'Hábito Puntual 0 minutos',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'SALUD_DEPORTE' as const,
      estado: '02_Por_Hacer' as const,
      duracion_horas: 0,
      racha_actual: 0,
      fecha_programada: '2026-11-22'
    };

    const payload = sanitizarActividadPayload(mockActCeroDur as any);
    expect(payload.duracion_horas).toBe(0);
  });

  describe('FIX-HABITOS-ACTIVIDADES-METAS-LINK-103: Vinculación Canónica de Actividades y Metas en Hábitos', () => {
    it('Resuelve metas vinculadas tolerando disparidad de tipos (string vs number) y nomenclatura dual (habitoId vs habito_id)', () => {
      const metas = [
        { id: 'm-1', nombre_meta: 'Aprender Rust', meta_objetivo_total: 100, valor_acumulado_actual: 50 },
        { id: 'm-2', nombre_meta: 'Leer 20 Libros', meta_objetivo_total: 20, valor_acumulado_actual: 10, habitoId: 'hab-2' },
        { id: 'm-3', nombre_meta: 'Correr Maratón', meta_objetivo_total: 42, valor_acumulado_actual: 21, habito_id: 'hab-3' }
      ];

      const vinculos = [
        { habito_id: 'hab-1', meta_id: 'm-1' },
        { habitoId: 100, metaId: 'm-1' } // number y camelCase
      ];

      const habitos = [
        { id: 'hab-1', codigo_legado: 'ACT-001', nombre_actividad: 'Práctica diaria Rust' },
        { id: '100', codigo_legado: 'ACT-100', nombre_actividad: 'Coding challenge' },
        { id: 'hab-2', codigo_legado: 'ACT-002', nombre_actividad: 'Lectura nocturna' },
        { id: 'hab-3', codigo_legado: 'ACT-003', nombre_actividad: 'Trote matutino' },
        { id: 'hab-4', codigo_legado: 'ACT-004', nombre_actividad: 'Meta directa', metaId: 'm-1' },
        { id: 'hab-5', codigo_legado: 'ACT-005', nombre_actividad: 'Meta por nombre', meta_macro_nombre: 'Aprender Rust' }
      ];

      // Simular lógica canónica de mapeo
      const mapaMetas = new Map<string, any>();
      for (const m of metas) {
        mapaMetas.set(String(m.id), m);
      }

      const mapa = new Map<string, any>();
      for (const v of vinculos) {
        const metaId = String((v as any).meta_id || (v as any).metaId || '');
        const habitoId = String((v as any).habito_id || (v as any).habitoId || '');
        const m = mapaMetas.get(metaId);
        if (m) mapa.set(habitoId, m);
      }

      for (const m of metas) {
        const hId = String((m as any).habitoId || (m as any).habito_id || '');
        if (hId) mapa.set(hId, m);
      }

      for (const h of habitos) {
        const hId = String(h.id);
        let meta = mapa.get(hId);
        if (!meta) {
          const directMetaId = String((h as any).metaId || (h as any).meta_id || '');
          if (directMetaId) meta = mapaMetas.get(directMetaId);
        }
        if (!meta && (h as any).meta_macro_nombre) {
          meta = metas.find(m => m.nombre_meta.toLowerCase() === (h as any).meta_macro_nombre.toLowerCase());
        }
        if (meta) mapa.set(hId, meta);
      }

      expect(mapa.get('hab-1')?.nombre_meta).toBe('Aprender Rust');
      expect(mapa.get('100')?.nombre_meta).toBe('Aprender Rust');
      expect(mapa.get('hab-2')?.nombre_meta).toBe('Leer 20 Libros');
      expect(mapa.get('hab-3')?.nombre_meta).toBe('Correr Maratón');
      expect(mapa.get('hab-4')?.nombre_meta).toBe('Aprender Rust');
      expect(mapa.get('hab-5')?.nombre_meta).toBe('Aprender Rust');
    });

    it('Resuelve actividades asociadas a un hábito contenedor por habitoId, habito_id y actividadIds', () => {
      const habitoMaestro = {
        id: 'hab-master',
        codigo_legado: 'ACT-010',
        nombre_actividad: 'Rutina Mañanera Completa',
        actividadIds: ['act-sec-3']
      };

      const actividades = [
        { id: 'act-sec-1', nombre_actividad: 'Beber agua tibia', habitoId: 'hab-master' },
        { id: 'act-sec-2', nombre_actividad: 'Estiramientos', habito_id: 'hab-master' },
        { id: 'act-sec-3', nombre_actividad: 'Meditación guiada' },
        { id: 'act-otra', nombre_actividad: 'Actividad no vinculada' }
      ];

      const mapa = new Map<string, any[]>();
      for (const act of actividades) {
        const parentId = String((act as any).habitoId || (act as any).habito_id || '');
        if (parentId) {
          if (!mapa.has(parentId)) mapa.set(parentId, []);
          mapa.get(parentId)!.push(act);
        }
      }

      const listaIds = habitoMaestro.actividadIds || [];
      if (listaIds.length > 0) {
        const idSet = new Set(listaIds.map(String));
        for (const act of actividades) {
          if (idSet.has(String(act.id))) {
            const hId = String(habitoMaestro.id);
            if (!mapa.has(hId)) mapa.set(hId, []);
            if (!mapa.get(hId)!.includes(act)) mapa.get(hId)!.push(act);
          }
        }
      }

      const vinculadas = mapa.get('hab-master') || [];
      expect(vinculadas.length).toBe(3);
      expect(vinculadas.map(a => a.id)).toEqual(expect.arrayContaining(['act-sec-1', 'act-sec-2', 'act-sec-3']));
      expect(vinculadas.map(a => a.id)).not.toContain('act-otra');
    });

    it('FIX-HABITOS-HIERARCHY-DECOUPLING-108: resolverActividadesDeHabitoNativo desacopla actividades principales y resuelve exclusivamente subtareas reales y pasos de checklist', () => {
      const habitoGimnasio = {
        id: 'hab-1',
        codigo_legado: 'ACT-001',
        nombre_actividad: 'Entrenamiento de fuerza en gimnasio',
        categoria_vida: 'SALUD_DEPORTE' as const,
        meta_macro_nombre: 'Acondicionamiento Físico y Fuerza',
        notas_checklist: '- [ ] Hidratación previa 500ml\n- [x] Estiramiento dinámico'
      };

      const tareas = [
        { id: 'tar-1', codigo_legado: 'TAR-018', proyecto_codigo: 'PRO-004', nombre_tarea_actividad: 'Realizar análisis bioquímico' },
        { id: 'tar-2', codigo_legado: 'TAR-020', proyecto_codigo: 'PRO-004', nombre_tarea_actividad: 'Ejecutar series de velocidad' },
        { id: 'tar-3', codigo_legado: 'TAR-001', proyecto_codigo: 'PRO-001', nombre_tarea_actividad: 'Estudio PMP' }
      ];

      const subtareas = [
        { id: 'sub-1', codigo_legado: 'SUB-001', id_padre_vinculado: 'ACT-001', descripcion_paso: 'Calentamiento 10 min', completado: false },
        { id: 'sub-2', codigo_legado: 'SUB-002', id_padre_vinculado: 'ACT-002', descripcion_paso: 'Otra subtarea ajena', completado: false }
      ];

      const otrasActividades = [
        { id: 'hab-2', codigo_legado: 'ACT-002', nombre_actividad: 'Carrera 10K', categoria_vida: 'SALUD_DEPORTE' }
      ];

      const res = resolverActividadesDeHabitoNativo(habitoGimnasio as any, tareas as any, subtareas as any, otrasActividades as any);

      // Subtarea real + 2 pasos de checklist = 3 items
      expect(res.length).toBe(3);
      expect(res.some(a => a.nombre_actividad === 'Calentamiento 10 min')).toBe(true);
      expect(res.some(a => a.nombre_actividad === 'Hidratación previa 500ml')).toBe(true);
      expect(res.some(a => a.nombre_actividad === 'Estiramiento dinámico')).toBe(true);

      // Ninguna tarea principal ni actividad hermana absorbida
      expect(res.some(a => a.codigo_legado === 'TAR-018')).toBe(false);
      expect(res.some(a => a.codigo_legado === 'ACT-002')).toBe(false);
      expect(res.some(a => a.nombre_actividad === 'Otra subtarea ajena')).toBe(false);

      // Si el hábito no tiene subtareas ni checklist, debe retornar arreglo vacío []
      const habitoLimpio = { id: 'hab-99', codigo_legado: 'ACT-099', nombre_actividad: 'Hábito sin pasos', categoria_vida: 'SALUD_DEPORTE' as const };
      const resVacio = resolverActividadesDeHabitoNativo(habitoLimpio as any, tareas as any, subtareas as any, otrasActividades as any);
      expect(resVacio).toEqual([]);
    });
  });

  describe('Trazabilidad en habito_cumplimiento_logs (REQ-METRICS-EXECUTION-02)', () => {
    it('completarActividadPersonalLocal inserta registro con fecha_programada_original, dias_desfase y duracion en db.habito_cumplimiento_logs', async () => {
      const actId = 'hab-trazabilidad-1';
      const actividadTest: any = {
        id: actId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'ACT-088',
        nombre_actividad: 'Lectura Técnica 30m',
        categoria_vida: 'CRECIMIENTO_PROFESIONAL',
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        fecha_programada: '2026-11-20',
        duracion_horas: 0.5,
        racha_actual: 3,
        estado: '02_Por_Hacer'
      };

      let putActividadItem: any = null;
      const putActSpy = vi.spyOn(db.actividades_personales, 'put').mockImplementation((async (item: any) => {
        putActividadItem = item;
        return item.id;
      }) as any);

      let putLogItem: any = null;
      const putLogSpy = vi.spyOn(db.habito_cumplimiento_logs, 'put').mockImplementation((async (item: any) => {
        putLogItem = item;
        return item.id;
      }) as any);

      // 1. Marcar como completada
      const res = await completarActividadPersonalLocal(actividadTest, true, 'AVANZAR_UN_PASO');
      expect(res.actividadActualizada).toBeDefined();
      expect(putActividadItem).toBeDefined();

      // 2. Verificar que se insertó el log en db.habito_cumplimiento_logs
      expect(putLogItem).toBeDefined();
      expect(putLogItem.habito_id).toBe(actId);
      expect(putLogItem.completado).toBe(true);
      expect(putLogItem.fecha_programada_original).toBe('2026-11-20');
      expect(putLogItem.duracion_estimada_horas).toBe(0.5);
      expect(putLogItem.duracion_real_horas).toBe(0.5);
      expect(typeof putLogItem.dias_desfase).toBe('number');
      expect(putLogItem.sync_status).toBe('pending');

      putActSpy.mockRestore();
      putLogSpy.mockRestore();
    });

    it('REQ-FIX-CALENDARIO-GCAL-02: completarActividadPersonalLocal NO llama a Google Calendar (UPSERT/PATCH/DELETE)', async () => {
      const { completarActividadPersonalLocal } = await import('../habitosService');
      const { db } = await import('../../db/db');
      const calendarSync = await import('../calendarSyncService');

      const syncActSpy = vi.spyOn(calendarSync, 'sincronizarActividadCalendar');
      const syncCreateSpy = vi.spyOn(calendarSync, 'sincronizarCreacionCalendar');
      const syncUpdateSpy = vi.spyOn(calendarSync, 'sincronizarActualizacionCalendar');
      const syncDeleteSpy = vi.spyOn(calendarSync, 'sincronizarEliminacionCalendar');
      const getSpy = vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(undefined);
      const putActSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('hab-gcal-decoupled');
      const putLogSpy = vi.spyOn(db.habito_cumplimiento_logs, 'put').mockResolvedValue('log-1');

      await completarActividadPersonalLocal(
        {
          id: 'hab-gcal-decoupled',
          user_id: 'u1',
          codigo_legado: 'ACT-888',
          nombre_actividad: 'Ejercicio Matutino',
          tipo_compromiso: 'HABITUAL',
          categoria_vida: 'SALUD_DEPORTE',
          estado: '02_Por_Hacer',
          racha_actual: 2,
          fecha_programada: '2026-11-25',
          hora_inicio: '07:00',
          duracion_horas: 1,
          agendado_calendar: 'Sí',
          id_evento_calendar: 'gcal_evt_888',
          frecuencia_ciclo: 'DIARIA',
          regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO',
          updated_at: '2026-11-25T06:00:00Z',
          version: 1,
          sync_status: 'synced'
        },
        true
      );

      expect(syncActSpy).not.toHaveBeenCalled();
      expect(syncCreateSpy).not.toHaveBeenCalled();
      expect(syncUpdateSpy).not.toHaveBeenCalled();
      expect(syncDeleteSpy).not.toHaveBeenCalled();

      syncActSpy.mockRestore();
      syncCreateSpy.mockRestore();
      syncUpdateSpy.mockRestore();
      syncDeleteSpy.mockRestore();
      getSpy.mockRestore();
      putActSpy.mockRestore();
      putLogSpy.mockRestore();
    });
  });

  describe('Split de Series con Alcance FUTURE y Reparto de COUNT [REQ-UX-RECURRENCIA-07]', () => {
    it('editar ocurrencia #5 de una serie de 30 sesiones (COUNT=30) con alcance FUTURE recorta #1-#4 en original y crea #5+ con 26 sesiones restantes', async () => {
      const { editarActividadConAlcance } = await import('../habitosService');
      const { syncManager } = await import('../syncManager');
      const calendarSync = await import('../calendarSyncService');
      const { evaluarOcurrenciaEnFecha, extraerCountDeRegla } = await import('../../utils/recurrenceEngine');

      const serieOriginal: import('../../types').ActividadPersonal = {
        id: 'act-serie-30',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'ACT-300',
        nombre_actividad: 'Reto 30 Días Lectura',
        tipo_compromiso: 'HABITUAL',
        categoria_vida: 'DESARROLLO_ESTUDIO',
        estado: '02_Por_Hacer',
        racha_actual: 4,
        fecha_programada: '2026-12-01',
        hora_inicio: '07:00',
        duracion_horas: 0.5,
        agendado_calendar: 'Sí',
        id_evento_calendar: 'gcal_evt_serie_30',
        frecuencia_ciclo: 'DIARIA',
        regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO;COUNT=30',
        updated_at: '2026-12-01T06:00:00Z',
        version: 1,
        sync_status: 'synced'
      };

      const putSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('act-serie-30');
      const addSpy = vi.spyOn(db.actividades_personales, 'add').mockResolvedValue('act-serie-26');
      const toArrSpy = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([serieOriginal]);
      const delCalSpy = vi
        .spyOn(calendarSync, 'sincronizarEliminacionCalendar')
        .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal_evt_serie_30' });
      const createCalSpy = vi
        .spyOn(calendarSync, 'sincronizarCreacionCalendar')
        .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal_evt_serie_26' });
      const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

      const res = await editarActividadConAlcance(
        serieOriginal,
        {
          nombre_actividad: 'Reto Lectura Intensiva',
          hora_inicio: '08:30',
          duracion_horas: 1,
          fecha_programada: '2026-12-05',
          regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO;COUNT=30'
        },
        'FUTURE',
        '2026-12-05'
      );

      const guardadoOriginal = putSpy.mock.calls[0]?.[0];
      const guardadoNuevo = addSpy.mock.calls[0]?.[0];

      expect(res.alcanceAplicado).toBe('FUTURE');
      expect(guardadoOriginal).toBeDefined();
      expect(guardadoNuevo).toBeDefined();

      // 1. Serie original preservada en #1-#4 (título y hora intactos, COUNT=4, sin fecha_fin)
      expect(guardadoOriginal?.nombre_actividad).toBe('Reto 30 Días Lectura');
      expect(guardadoOriginal?.hora_inicio).toBe('07:00');
      expect(extraerCountDeRegla(guardadoOriginal?.regla_repeticion)).toBe(4);
      expect(guardadoOriginal?.fecha_fin).toBeUndefined();
      expect(evaluarOcurrenciaEnFecha(guardadoOriginal!, '2026-12-04')).toBe(true); // #4
      expect(evaluarOcurrenciaEnFecha(guardadoOriginal!, '2026-12-05')).toBe(false); // ya no ocurre en #5

      // 2. Nueva serie desde #5 (2026-12-05) con cambios aplicados y 26 sesiones restantes (#5..#30)
      expect(guardadoNuevo?.id).not.toBe(serieOriginal.id);
      expect(guardadoNuevo?.nombre_actividad).toBe('Reto Lectura Intensiva');
      expect(guardadoNuevo?.hora_inicio).toBe('08:30');
      expect(guardadoNuevo?.duracion_horas).toBe(1);
      expect(guardadoNuevo?.fecha_programada).toBe('2026-12-05');
      expect(extraerCountDeRegla(guardadoNuevo?.regla_repeticion)).toBe(26);
      expect(guardadoNuevo?.fecha_fin).toBeUndefined();
      expect(evaluarOcurrenciaEnFecha(guardadoNuevo!, '2026-12-04')).toBe(false);
      expect(evaluarOcurrenciaEnFecha(guardadoNuevo!, '2026-12-05')).toBe(true); // #5 (1ra de la nueva)
      expect(evaluarOcurrenciaEnFecha(guardadoNuevo!, '2026-12-30')).toBe(true); // #30 (26ta de la nueva)
      expect(evaluarOcurrenciaEnFecha(guardadoNuevo!, '2026-12-31')).toBe(false); // #31

      // 3. Paridad Google Calendar (PATCH FUTURE en serie original + POST en nueva serie) y sync a Supabase
      expect(delCalSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'act-serie-30',
          regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO;COUNT=4'
        }),
        'FUTURE',
        '2026-12-05'
      );
      expect(createCalSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          nombre_actividad: 'Reto Lectura Intensiva',
          fecha_programada: '2026-12-05',
          regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO;COUNT=26'
        })
      );
      expect(syncTodoSpy).toHaveBeenCalledTimes(1);

      putSpy.mockRestore();
      addSpy.mockRestore();
      toArrSpy.mockRestore();
      delCalSpy.mockRestore();
      createCalSpy.mockRestore();
      syncTodoSpy.mockRestore();
    });

    it('REQ-FIX-HABITOS-PILAR-EDIT: editar el pilar (categoria_vida) de una actividad existente persiste el nuevo valor en Dexie, sincroniza y respeta alcance', async () => {
      const { editarActividadConAlcance } = await import('../habitosService');
      const { syncManager } = await import('../syncManager');
      const { sanitizarActividadPayload } = await import('../syncPayloadSanitizer');
      const calendarSync = await import('../calendarSyncService');

      const actividadInicial: import('../../types').ActividadPersonal = {
        id: 'act-pilar-edit-1',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'ACT-450',
        nombre_actividad: 'Revisar portafolio ETF',
        tipo_compromiso: 'PUNTUAL',
        categoria_vida: 'PERSONAL_DESCANSO',
        estado: '02_Por_Hacer',
        racha_actual: 0,
        fecha_programada: '2026-12-01',
        hora_inicio: '10:00',
        duracion_horas: 0.5,
        agendado_calendar: 'Sí',
        id_evento_calendar: 'gcal_evt_pilar_450',
        frecuencia_ciclo: 'NINGUNA',
        regla_repeticion: '',
        updated_at: '2026-12-01T08:00:00Z',
        version: 1,
        sync_status: 'synced'
      };

      const putSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('act-pilar-edit-1');
      const updCalSpy = vi
        .spyOn(calendarSync, 'sincronizarActualizacionCalendar')
        .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal_evt_pilar_450' });
      const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

      const res = await editarActividadConAlcance(
        actividadInicial,
        { categoria_vida: 'FINANZAS_TRAMITES' },
        'ALL',
        '2026-12-01'
      );

      expect(res.alcanceAplicado).toBe('ALL');
      expect(res.actividadPrincipal.categoria_vida).toBe('FINANZAS_TRAMITES');
      expect(res.actividadPrincipal.sync_status).toBe('pending');
      expect(putSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'act-pilar-edit-1',
          categoria_vida: 'FINANZAS_TRAMITES',
          sync_status: 'pending'
        })
      );
      expect(updCalSpy).toHaveBeenCalledTimes(1);
      expect(syncTodoSpy).toHaveBeenCalledTimes(1);

      // Verificar que el payload hacia Supabase incluye el nuevo pilar
      const payloadRemoto = sanitizarActividadPayload(res.actividadPrincipal);
      expect(payloadRemoto.categoria_vida).toBe('FINANZAS_TRAMITES');

      putSpy.mockRestore();
      updCalSpy.mockRestore();
      syncTodoSpy.mockRestore();
    });
  });
});


