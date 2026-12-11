import { describe, it, expect } from 'vitest';
import { resolverTipoEntidadCalendar } from '../calendarSyncService';
import type { HitoWbsRecord, TareaRecord } from '../../types';

describe('calendarSyncService — Guardia anti-colisión HITO vs TAREA (REQ-PORTAFOLIO-08)', () => {
  it('clasifica un HitoWbsRecord con proyecto_codigo poblado como HITO y nunca como TAREA', () => {
    const hitoConProyectoCodigo: HitoWbsRecord = {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'WP-001',
      proyecto_id: '22222222-2222-4222-8222-222222222222',
      proyecto_codigo: 'PRO-001',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      wbs_code: '1.1',
      fase_asociada: '01_INICIACION',
      nombre_elemento: 'Entrega de planos aprobados',
      estado: '01_Pendiente',
      peso_pct: 0.5,
      fecha_limite: '2026-12-20',
      presupuesto_asignado: 1500,
      agendado_calendar: 'Si',
      updated_at: '2026-12-11T16:00:00.000Z',
      version: 1,
      sync_status: 'pending'
    };

    expect(resolverTipoEntidadCalendar(hitoConProyectoCodigo)).toBe('HITO');
  });

  it('clasifica un HITO_MARCADOR con prefijo HIT- y proyecto_codigo como HITO', () => {
    const hitoMarcador = {
      id: '33333333-3333-4333-8333-333333333333',
      codigo_legado: 'HIT-003',
      proyecto_codigo: 'PRO-002',
      nombre_elemento: 'Cierre de Fase 1',
      tipo_elemento_wbs: 'HITO_MARCADOR',
      fecha_limite: '2026-12-25'
    };

    expect(resolverTipoEntidadCalendar(hitoMarcador)).toBe('HITO');
  });

  it('mantiene la clasificación de una TareaRecord con proyecto_codigo y hito_codigo como TAREA', () => {
    const tarea: TareaRecord = {
      id: '44444444-4444-4444-8444-444444444444',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'TAR-010',
      proyecto_codigo: 'PRO-001',
      hito_codigo: 'WP-001',
      nombre_tarea_actividad: 'Revisar planos estructurales',
      estado_tarea: '02_Por_Hacer',
      updated_at: '2026-12-11T16:00:00.000Z',
      sync_status: 'pending'
    };

    expect(resolverTipoEntidadCalendar(tarea)).toBe('TAREA');
  });
});
