import { describe, it, expect } from 'vitest';
import { esUrlHttpsSegura } from '../calendarConfigHelpers';
import {
  sanitizarHitoPayload,
  sanitizarTareaPayload
} from '../../services/syncPayloadSanitizer';
import type { HitoWbsRecord, TareaRecord } from '../../types';

describe('REQ-CALENDARIO-11 (Fase A) — Seguridad HTTPS y Sanitizers Calendar', () => {
  describe('esUrlHttpsSegura', () => {
    it('acepta enlaces HTTPS válidos de Google Meet y Google Calendar', () => {
      expect(esUrlHttpsSegura('https://meet.google.com/abc-defg-hij')).toBe(true);
      expect(esUrlHttpsSegura('https://calendar.google.com/calendar/event?eid=123')).toBe(true);
      expect(esUrlHttpsSegura('  https://calendar.google.com/r  ')).toBe(true);
    });

    it('rechaza javascript:, data:, http:, vacíos y URLs malformadas', () => {
      expect(esUrlHttpsSegura('javascript:alert(1)')).toBe(false);
      expect(esUrlHttpsSegura('JAVASCRIPT:alert(1)')).toBe(false);
      expect(esUrlHttpsSegura('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(esUrlHttpsSegura('http://meet.google.com/abc-defg-hij')).toBe(false);
      expect(esUrlHttpsSegura('')).toBe(false);
      expect(esUrlHttpsSegura('   ')).toBe(false);
      expect(esUrlHttpsSegura(null)).toBe(false);
      expect(esUrlHttpsSegura(undefined)).toBe(false);
      expect(esUrlHttpsSegura('no-es-una-url')).toBe(false);
    });
  });

  describe('sanitizarHitoPayload', () => {
    it('preserva agendado_calendar (normalizado a Sí/No) e id_evento_calendar', () => {
      const hito: HitoWbsRecord = {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'HIT-001',
        proyecto_id: '22222222-2222-4222-8222-222222222222',
        tipo_elemento_wbs: 'HITO_MARCADOR',
        wbs_code: '1.1',
        fase_asociada: '01_Planificacion',
        nombre_elemento: 'Entrega Fase A',
        estado: '01_Pendiente',
        peso_pct: 20,
        fecha_limite: '2026-12-30',
        presupuesto_asignado: 0,
        agendado_calendar: 'Si',
        id_evento_calendar: 'gcal_hito_evt_001',
        sync_status: 'pending',
        updated_at: '2026-12-25T12:00:00.000Z',
        created_at: '2026-12-25T12:00:00.000Z',
        version: 1
      };

      const payload = sanitizarHitoPayload(hito, new Map());
      expect(payload.agendado_calendar).toBe('Sí');
      expect(payload.id_evento_calendar).toBe('gcal_hito_evt_001');
    });
  });

  describe('sanitizarTareaPayload', () => {
    it('excluye hora_completado local para evitar HTTP 400 / PGRST204', () => {
      const tarea: TareaRecord = {
        id: '33333333-3333-4333-8333-333333333333',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'TAR-001',
        nombre_tarea_actividad: 'Verificar sanitizer tarea',
        estado_tarea: '04_Completado',
        prioridad_eisenhower: '02_Alta',
        horas_estimadas: 1,
        fecha_programada: '2026-12-25',
        hora_inicio: '10:00',
        fecha_completado: '2026-12-25',
        hora_completado: '11:45',
        sync_status: 'pending',
        updated_at: '2026-12-25T16:45:00.000Z',
        version: 2
      };

      const payload = sanitizarTareaPayload(tarea, new Map(), new Map());
      expect('hora_completado' in payload).toBe(false);
    });
  });
});
