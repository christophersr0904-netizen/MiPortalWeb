import { describe, it, expect } from 'vitest';
import {
  normalizarPesosPaquetesWP,
  parsearPropuestaArquitectoIA
} from '../arquitectoProyectoIaParser';

describe('arquitectoProyectoIaParser', () => {
  const contextoBase = {
    fechaInicio: '2026-06-01',
    fechaFin: '2026-07-31',
    presupuestoTope: 4000
  };

  it('extrae JSON limpio envuelto en fences Markdown y prosa circundante', () => {
    const raw = `
Aquí tienes la propuesta WBS para tu proyecto:

\`\`\`json
{
  "north_star_okr": "Lanzar MVP validado con 20 clientes piloto",
  "criterios_aceptacion_dod": "Deploy estable en producción y cero bugs críticos",
  "hitos": [
    {
      "id_temp": "WP-1",
      "fase_asociada": "Fase 1: Diseño",
      "tipo_elemento_wbs": "PAQUETE_TRABAJO",
      "nombre_elemento": "Arquitectura y prototipo",
      "peso_pct": 40,
      "presupuesto_asignado": 1500,
      "duracion_dias": 10,
      "fecha_limite": "2026-06-20"
    },
    {
      "id_temp": "WP-2",
      "fase_asociada": "Fase 2: Construcción",
      "tipo_elemento_wbs": "PAQUETE_TRABAJO",
      "nombre_elemento": "Desarrollo y despliegue",
      "peso_pct": 60,
      "presupuesto_asignado": 2500,
      "duracion_dias": 20,
      "fecha_limite": "2026-07-25"
    }
  ],
  "tareas": [
    {
      "id_temp": "TAR-1",
      "hito_temp_id": "WP-1",
      "nombre_tarea": "Definir arquitectura de datos",
      "prioridad_eisenhower": "P1_Hacer_Ya",
      "horas_estimadas": 4,
      "fecha_programada": "2026-06-10"
    }
  ],
  "gastos_estimados": [
    {
      "id_temp": "GAS-1",
      "concepto": "Hosting cloud inicial",
      "categoria": "Infraestructura",
      "monto": 500
    }
  ]
}
\`\`\`

Espero que te resulte útil.
`;

    const res = parsearPropuestaArquitectoIA(raw, contextoBase);
    expect(res).not.toBeNull();
    expect(res?.north_star_okr).toBe('Lanzar MVP validado con 20 clientes piloto');
    expect(res?.hitos).toHaveLength(2);
    expect(res?.tareas).toHaveLength(1);
    expect(res?.gastos_estimados).toHaveLength(1);
    expect(res?.hitos.every((h) => h.seleccionado)).toBe(true);
  });

  it('normaliza pesos de PAQUETE_TRABAJO para sumar exactamente 100 y fuerza HITO_MARCADOR a 0', () => {
    const raw = JSON.stringify({
      north_star_okr: 'Completar remodelación',
      criterios_aceptacion_dod: 'Inspección aprobada',
      hitos: [
        {
          id_temp: 'WP-1',
          fase_asociada: 'Fase 1',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Planos',
          peso_pct: 15,
          presupuesto_asignado: 800,
          duracion_dias: 5,
          fecha_limite: '2026-06-10'
        },
        {
          id_temp: 'HIT-1',
          fase_asociada: 'Fase 1',
          tipo_elemento_wbs: 'HITO_MARCADOR',
          nombre_elemento: 'Aprobación municipal',
          peso_pct: 25,
          presupuesto_asignado: 500,
          duracion_dias: 3,
          fecha_limite: '2026-06-15'
        },
        {
          id_temp: 'WP-2',
          fase_asociada: 'Fase 2',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Obra gruesa',
          peso_pct: 35,
          presupuesto_asignado: 2200,
          duracion_dias: 15,
          fecha_limite: '2026-07-10'
        },
        {
          id_temp: 'WP-3',
          fase_asociada: 'Fase 3',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Acabados',
          peso_pct: 20,
          presupuesto_asignado: 1000,
          duracion_dias: 10,
          fecha_limite: '2026-07-30'
        }
      ],
      tareas: []
    });

    const res = parsearPropuestaArquitectoIA(raw, contextoBase);
    expect(res).not.toBeNull();

    const marcador = res?.hitos.find((h) => h.id_temp === 'HIT-1');
    expect(marcador?.peso_pct).toBe(0);
    expect(marcador?.presupuesto_asignado).toBe(0);
    expect(marcador?.duracion_dias).toBe(0);

    const sumaWP = (res?.hitos || [])
      .filter((h) => h.tipo_elemento_wbs === 'PAQUETE_TRABAJO')
      .reduce((acc, h) => acc + h.peso_pct, 0);
    expect(sumaWP).toBe(100);

    // Al desmarcar un WP, normalizarPesosPaquetesWP recalcula los seleccionados a 100%
    const conUnoDesmarcado = (res?.hitos || []).map((h) =>
      h.id_temp === 'WP-3' ? { ...h, seleccionado: false } : h
    );
    const renormalizados = normalizarPesosPaquetesWP(conUnoDesmarcado, true);
    const sumaSeleccionados = renormalizados
      .filter((h) => h.seleccionado && h.tipo_elemento_wbs === 'PAQUETE_TRABAJO')
      .reduce((acc, h) => acc + h.peso_pct, 0);
    expect(sumaSeleccionados).toBe(100);
    expect(renormalizados.find((h) => h.id_temp === 'WP-3')?.peso_pct).toBe(0);
  });

  it('reasigna tareas que apuntan a un HITO_MARCADOR hacia el PAQUETE_TRABAJO más cercano', () => {
    const raw = JSON.stringify({
      north_star_okr: 'OKR',
      criterios_aceptacion_dod: 'DoD',
      hitos: [
        {
          id_temp: 'WP-1',
          fase_asociada: 'Fase 1: Inicio',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Diagnóstico',
          peso_pct: 40,
          presupuesto_asignado: 1000,
          duracion_dias: 7,
          fecha_limite: '2026-06-15'
        },
        {
          id_temp: 'HIT-1',
          fase_asociada: 'Fase 1: Inicio',
          tipo_elemento_wbs: 'HITO_MARCADOR',
          nombre_elemento: 'Kickoff firmado',
          peso_pct: 0,
          presupuesto_asignado: 0,
          duracion_dias: 0,
          fecha_limite: '2026-06-16'
        },
        {
          id_temp: 'WP-2',
          fase_asociada: 'Fase 2: Ejecución',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Implementación',
          peso_pct: 60,
          presupuesto_asignado: 3000,
          duracion_dias: 20,
          fecha_limite: '2026-07-25'
        }
      ],
      tareas: [
        {
          id_temp: 'TAR-MARCADOR',
          hito_temp_id: 'HIT-1',
          nombre_tarea: 'Preparar acta de kickoff',
          prioridad_eisenhower: 'P1_Hacer_Ya',
          horas_estimadas: 2,
          fecha_programada: '2026-06-14'
        },
        {
          id_temp: 'TAR-HUERFANA',
          hito_temp_id: 'NO-EXISTE',
          nombre_tarea: 'Revisar dependencias',
          prioridad_eisenhower: 'P2_Planificar',
          horas_estimadas: 1.5,
          fecha_programada: '2026-06-20'
        }
      ]
    });

    const res = parsearPropuestaArquitectoIA(raw, contextoBase);
    expect(res).not.toBeNull();
    const tareaMarcador = res?.tareas.find((t) => t.id_temp === 'TAR-MARCADOR');
    const tareaHuerfana = res?.tareas.find((t) => t.id_temp === 'TAR-HUERFANA');
    expect(tareaMarcador?.hito_temp_id).toBe('WP-1');
    expect(tareaHuerfana?.hito_temp_id).toBe('WP-1');
  });

  it('acota fechas vacías o fuera de rango dentro de [fechaInicio, fechaFin]', () => {
    const raw = JSON.stringify({
      north_star_okr: 'OKR',
      criterios_aceptacion_dod: 'DoD',
      hitos: [
        {
          id_temp: 'WP-1',
          fase_asociada: 'Fase 1',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Inicio adelantado',
          peso_pct: 50,
          presupuesto_asignado: 2000,
          duracion_dias: 7,
          fecha_limite: '2025-01-01'
        },
        {
          id_temp: 'WP-2',
          fase_asociada: 'Fase 2',
          tipo_elemento_wbs: 'PAQUETE_TRABAJO',
          nombre_elemento: 'Cierre tardío',
          peso_pct: 50,
          presupuesto_asignado: 2000,
          duracion_dias: 10,
          fecha_limite: '2027-12-31'
        }
      ],
      tareas: [
        {
          id_temp: 'TAR-1',
          hito_temp_id: 'WP-1',
          nombre_tarea: 'Tarea fuera de rango pasado',
          prioridad_eisenhower: 'P1_Hacer_Ya',
          horas_estimadas: 2,
          fecha_programada: '2024-05-01'
        },
        {
          id_temp: 'TAR-2',
          hito_temp_id: 'WP-2',
          nombre_tarea: 'Tarea sin fecha',
          prioridad_eisenhower: 'P2_Planificar',
          horas_estimadas: 3,
          fecha_programada: ''
        }
      ]
    });

    const res = parsearPropuestaArquitectoIA(raw, contextoBase);
    expect(res).not.toBeNull();
    expect(res?.hitos[0].fecha_limite).toBe('2026-06-01');
    expect(res?.hitos[1].fecha_limite).toBe('2026-07-31');
    expect(res?.tareas[0].fecha_programada).toBe('2026-06-01');
    expect(res?.tareas[1].fecha_programada).toBe('2026-07-31');
  });

  it('retorna null cuando el texto no contiene JSON válido', () => {
    expect(parsearPropuestaArquitectoIA('Texto plano sin estructura', contextoBase)).toBeNull();
    expect(parsearPropuestaArquitectoIA('{"hitos": []}', contextoBase)).toBeNull();
  });
});
