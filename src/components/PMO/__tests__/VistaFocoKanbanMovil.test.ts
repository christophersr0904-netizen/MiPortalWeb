import { describe, it, expect } from 'vitest';
import { clasificarTareasFocoHoy } from '../VistaFocoKanbanMovil';
import type { BloqueoDependenciaInfo } from '../../../hooks/useKanbanBoard';
import type { CanonicalRawTarea, CanonicalTarea } from '../../../utils/entityNormalizer';

function crearTareaMock(overrides: Partial<CanonicalTarea> & { hora_inicio?: string }): CanonicalTarea {
  const { hora_inicio, ...rest } = overrides;
  return {
    id: rest.id || 'tar-1',
    codigo_legado: rest.codigo_legado || 'TAR-001',
    nombre: rest.nombre || 'Tarea de prueba',
    estado: rest.estado || '02_Por_Hacer',
    estado_label: 'Por Hacer',
    prioridad: rest.prioridad || '02_P2_Media',
    proyecto_codigo: rest.proyecto_codigo ?? 'PRO-001',
    horas_estimadas: 1,
    horas_reales: 0,
    es_mav: rest.es_mav ?? false,
    costo_real: 0,
    fecha_programada: rest.fecha_programada,
    raw: (hora_inicio ? { hora_inicio } : {}) as CanonicalRawTarea
  };
}

describe('REQ-KANBAN-04: clasificarTareasFocoHoy (Modo Foco Hoy Móvil)', () => {
  const HOY = '2026-12-11';

  it('clasifica tareas sin duplicados respetando precedencia En Curso > Vencidas > Para Hoy > Backlog', () => {
    const tareas: CanonicalTarea[] = [
      // En Curso aunque esté vencida -> solo en enCurso
      crearTareaMock({ id: 't1', estado: '03_En_Proceso', fecha_programada: '2026-12-01' }),
      // Vencida en Por Hacer -> solo en vencidas
      crearTareaMock({ id: 't2', estado: '02_Por_Hacer', fecha_programada: '2026-12-10' }),
      // Para Hoy -> solo en paraHoy
      crearTareaMock({ id: 't3', estado: '02_Por_Hacer', fecha_programada: HOY }),
      // Sin fecha en Backlog -> solo en sinFechaBacklog
      crearTareaMock({ id: 't4', estado: '01_Backlog', fecha_programada: undefined }),
      // Futura en Por Hacer -> solo en sinFechaBacklog
      crearTareaMock({ id: 't5', estado: '02_Por_Hacer', fecha_programada: '2026-12-20' }),
      // Completada -> excluida de todas las secciones
      crearTareaMock({ id: 't6', estado: '04_Completado', fecha_programada: HOY })
    ];

    const res = clasificarTareasFocoHoy(tareas, HOY);

    expect(res.enCurso.map((t) => t.id)).toEqual(['t1']);
    expect(res.vencidas.map((t) => t.id)).toEqual(['t2']);
    expect(res.paraHoy.map((t) => t.id)).toEqual(['t3']);
    expect(res.sinFechaBacklog.map((t) => t.id)).toEqual(['t4', 't5']);

    // Verificar 0 duplicados globales
    const todosIds = [
      ...res.enCurso,
      ...res.vencidas,
      ...res.paraHoy,
      ...res.sinFechaBacklog
    ].map((t) => t.id);
    expect(new Set(todosIds).size).toBe(todosIds.length);
    expect(todosIds).not.toContain('t6');
  });

  it('ordena Para Hoy por es_mav primero, luego prioridad P1..P4, luego hora_inicio ascendente (sin hora al final)', () => {
    const tareas: CanonicalTarea[] = [
      crearTareaMock({ id: 'p2-sin-hora', fecha_programada: HOY, es_mav: false, prioridad: '02_P2_Media' }),
      crearTareaMock({ id: 'p1-tarde', fecha_programada: HOY, es_mav: false, prioridad: '01_P1_Alta', hora_inicio: '15:00' }),
      crearTareaMock({ id: 'p1-temprano', fecha_programada: HOY, es_mav: false, prioridad: '01_P1_Alta', hora_inicio: '08:30' }),
      crearTareaMock({ id: 'mav-p2', fecha_programada: HOY, es_mav: true, prioridad: '02_P2_Media', hora_inicio: '11:00' }),
      crearTareaMock({ id: 'mav-p1', fecha_programada: HOY, es_mav: true, prioridad: '01_P1_Alta', hora_inicio: '14:00' }),
      crearTareaMock({ id: 'p2-manana', fecha_programada: HOY, es_mav: false, prioridad: '02_P2_Media', hora_inicio: '09:00' })
    ];

    const res = clasificarTareasFocoHoy(tareas, HOY);

    expect(res.paraHoy.map((t) => t.id)).toEqual([
      'mav-p1',
      'mav-p2',
      'p1-temprano',
      'p1-tarde',
      'p2-manana',
      'p2-sin-hora'
    ]);
  });

  it('REQ-KANBAN-06: incluye tareas bloqueadas en Vencidas y Bloqueadas sin duplicarlas en Para Hoy ni desplazar En Curso', () => {
    const tareas: CanonicalTarea[] = [
      crearTareaMock({ id: 't-bloqueada-hoy', estado: '02_Por_Hacer', fecha_programada: HOY }),
      crearTareaMock({ id: 't-bloqueada-curso', estado: '03_En_Proceso', fecha_programada: HOY }),
      crearTareaMock({ id: 't-libre-hoy', estado: '02_Por_Hacer', fecha_programada: HOY })
    ];

    const bloqueos = new Map<string, BloqueoDependenciaInfo>([
      [
        't-bloqueada-hoy',
        {
          bloqueada: true,
          predecesoraVencida: true,
          predecesorasBloqueantes: [
            { id: 'pred-1', codigo: 'TAR-010', nombre: 'Predecesora', vencida: true }
          ]
        }
      ],
      [
        't-bloqueada-curso',
        {
          bloqueada: true,
          predecesoraVencida: false,
          predecesorasBloqueantes: [
            { id: 'pred-2', codigo: 'TAR-011', nombre: 'Otra', vencida: false }
          ]
        }
      ]
    ]);

    const res = clasificarTareasFocoHoy(tareas, HOY, bloqueos);

    expect(res.enCurso.map((t) => t.id)).toEqual(['t-bloqueada-curso']);
    expect(res.vencidas.map((t) => t.id)).toEqual(['t-bloqueada-hoy']);
    expect(res.paraHoy.map((t) => t.id)).toEqual(['t-libre-hoy']);
    expect(res.sinFechaBacklog).toHaveLength(0);
  });
});
