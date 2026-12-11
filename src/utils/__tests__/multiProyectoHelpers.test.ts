import { describe, it, expect } from 'vitest';
import {
  calcularPosicionEnLineaTiempo,
  combinarTareasDeProyecto,
  detectarCicloRelacionProyecto
} from '../multiProyectoHelpers';
import type {
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord,
  TareaRecord
} from '../../types';

const nowIso = '2026-12-11T16:00:00.000Z';

function crearTareaMock(overrides: Partial<TareaRecord>): TareaRecord {
  return {
    id: 'tar-1',
    user_id: '00000000-0000-0000-0000-000000000001',
    codigo_legado: 'TAR-001',
    proyecto_codigo: 'PRO-001',
    nombre_tarea_actividad: 'Tarea de prueba',
    estado_tarea: '02_Por_Hacer',
    updated_at: nowIso,
    sync_status: 'synced',
    ...overrides
  };
}

describe('multiProyectoHelpers (REQ-PORTAFOLIO-07)', () => {
  describe('detectarCicloRelacionProyecto', () => {
    const relacionesBase: ProyectoRelacionRecord[] = [
      {
        id: 'rel-1',
        proyecto_origen_id: 'pro-A',
        proyecto_destino_id: 'pro-B',
        tipo_relacion: 'DEPENDE_DE',
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'rel-2',
        proyecto_origen_id: 'pro-B',
        proyecto_destino_id: 'pro-C',
        tipo_relacion: 'DEPENDE_DE',
        created_at: nowIso,
        updated_at: nowIso
      }
    ];

    it('bloquea auto-vínculos (A -> A) para cualquier tipo de relación', () => {
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-A', 'pro-A', 'DEPENDE_DE')
      ).toBe(true);
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-A', 'pro-A', 'RELACIONADO_CON')
      ).toBe(true);
    });

    it('detecta ciclos directos (B -> A) y transitivos (C -> A) en relaciones dirigidas', () => {
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-B', 'pro-A', 'DEPENDE_DE')
      ).toBe(true);
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-C', 'pro-A', 'DEPENDE_DE')
      ).toBe(true);
    });

    it('permite relaciones acíclicas válidas y asociaciones simétricas RELACIONADO_CON', () => {
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-A', 'pro-C', 'DEPENDE_DE')
      ).toBe(false);
      expect(
        detectarCicloRelacionProyecto(relacionesBase, 'pro-C', 'pro-A', 'RELACIONADO_CON')
      ).toBe(false);
    });
  });

  describe('combinarTareasDeProyecto', () => {
    it('une tareas primarias y compartidas sin duplicar por id y etiqueta el proyecto origen', () => {
      const tarPropia = crearTareaMock({ id: 't-1', codigo_legado: 'TAR-001', proyecto_codigo: 'PRO-002' });
      const tarCompartida = crearTareaMock({ id: 't-2', codigo_legado: 'TAR-002', proyecto_codigo: 'PRO-001' });
      const tarArchivada = crearTareaMock({
        id: 't-3',
        codigo_legado: 'TAR-003',
        proyecto_codigo: 'PRO-001',
        estado_tarea: '05_Archivado',
        archivado: true
      });

      const vinculos: TareaProyectoVinculoRecord[] = [
        // Vínculo duplicado hacia una tarea que ya es primaria
        {
          id: 'v-dup',
          tarea_id: 't-1',
          proyecto_id: 'pro-2',
          proyecto_codigo: 'PRO-002',
          created_at: nowIso,
          updated_at: nowIso
        },
        // Vínculo compartido real desde PRO-001
        {
          id: 'v-comp',
          tarea_id: 't-2',
          proyecto_id: 'pro-2',
          proyecto_codigo: 'PRO-002',
          created_at: nowIso,
          updated_at: nowIso
        },
        // Vínculo hacia tarea archivada (debe excluirse)
        {
          id: 'v-arch',
          tarea_id: 't-3',
          proyecto_id: 'pro-2',
          proyecto_codigo: 'PRO-002',
          created_at: nowIso,
          updated_at: nowIso
        }
      ];

      const combinadas = combinarTareasDeProyecto(
        [tarPropia],
        vinculos,
        [tarPropia, tarCompartida, tarArchivada]
      );

      expect(combinadas).toHaveLength(2);
      expect(combinadas[0]).toMatchObject({
        tarea: tarPropia,
        esCompartida: false,
        proyectoOrigenCodigo: 'PRO-002'
      });
      expect(combinadas[1]).toMatchObject({
        tarea: tarCompartida,
        esCompartida: true,
        proyectoOrigenCodigo: 'PRO-001'
      });
    });
  });

  describe('calcularPosicionEnLineaTiempo', () => {
    it('calcula porcentajes exactos y los acota estrictamente entre 0 y 100', () => {
      expect(calcularPosicionEnLineaTiempo('2026-06-01', '2026-06-01', '2026-06-11')).toBe(0);
      expect(calcularPosicionEnLineaTiempo('2026-06-06', '2026-06-01', '2026-06-11')).toBe(50);
      expect(calcularPosicionEnLineaTiempo('2026-06-11', '2026-06-01', '2026-06-11')).toBe(100);
      expect(calcularPosicionEnLineaTiempo('2025-01-01', '2026-06-01', '2026-06-11')).toBe(0);
      expect(calcularPosicionEnLineaTiempo('2028-01-01', '2026-06-01', '2026-06-11')).toBe(100);
      expect(calcularPosicionEnLineaTiempo('', '2026-06-01', '2026-06-11')).toBe(0);
    });
  });
});
