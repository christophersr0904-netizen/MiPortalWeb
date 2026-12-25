import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { calcularDiasArchivado } from '../../utils/entityNormalizer';
import {
  obtenerTokenGoogleCalendar,
  setGoogleCalendarAccessToken,
  limpiarTokenGoogleCalendar,
  sincronizarEliminacionCalendar,
  actualizarEventoExternoGoogleCalendar
} from '../calendarSyncService';
import { db } from '../../db/db';

describe('REQ-CALENDARIO-12 (Fase B) — Resiliencia, Sync GCal y UTC-5', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.stubGlobal('navigator', { onLine: true });
    limpiarTokenGoogleCalendar(true);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    limpiarTokenGoogleCalendar(true);
    vi.unstubAllGlobals();
  });

  it('calcularDiasArchivado convierte timestamps UTC nocturnos a fecha local sin desplazar a D+1', () => {
    const refLocal = new Date(2026, 11, 26, 12, 0, 0);
    const fechaUtcNocturna = new Date(2026, 11, 25, 21, 30, 0).toISOString();
    const dias = calcularDiasArchivado({ updated_at: fechaUtcNocturna }, refLocal);
    expect(dias).toBe(1);

    const refMismoDia = new Date(2026, 11, 25, 23, 30, 0);
    const diasMismoDia = calcularDiasArchivado({ updated_at: fechaUtcNocturna }, refMismoDia);
    expect(diasMismoDia).toBe(0);
  });

  it('obtenerTokenGoogleCalendar({ forzarBackend: true, forceRefresh: true }) deduplica llamadas concurrentes (single-flight)', async () => {
    let llamadasBackend = 0;
    globalThis.fetch = vi.fn(async () => {
      llamadasBackend++;
      await new Promise((r) => setTimeout(r, 25));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          connected: true,
          access_token: 'tok-single-flight-123',
          expires_in: 3600,
          email: 'user@example.com'
        })
      } as unknown as Response;
    }) as typeof fetch;

    const [t1, t2, t3] = await Promise.all([
      obtenerTokenGoogleCalendar({ forzarBackend: true, forceRefresh: true }),
      obtenerTokenGoogleCalendar({ forzarBackend: true, forceRefresh: true }),
      obtenerTokenGoogleCalendar({ forzarBackend: true, forceRefresh: true })
    ]);

    expect(t1).toBe('tok-single-flight-123');
    expect(t2).toBe('tok-single-flight-123');
    expect(t3).toBe('tok-single-flight-123');
    expect(llamadasBackend).toBe(1);
  });

  it('sincronizarEliminacionCalendar (ALL) trata HTTP 404 igual que 410 y limpia id_evento_calendar en Dexie', async () => {
    setGoogleCalendarAccessToken('tok-delete-404', 3600);
    const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);

    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 404,
      text: async () => 'Not Found'
    } as unknown as Response)) as typeof fetch;

    const res = await sincronizarEliminacionCalendar(
      {
        id: '11111111-1111-4111-8111-111111111111',
        codigo_legado: 'TAR-404',
        nombre_tarea_actividad: 'Tarea borrada en GCal',
        id_evento_calendar: 'gcal_evt_404'
      },
      'ALL'
    );

    expect(res.success).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      expect.objectContaining({
        id_evento_calendar: undefined,
        agendado_calendar: 'No'
      })
    );
  });

  it('actualizarEventoExternoGoogleCalendar reintenta sin If-Match obsoleto ante HTTP 412 Precondition Failed', async () => {
    setGoogleCalendarAccessToken('tok-patch-412', 3600);
    let intento = 0;

    globalThis.fetch = vi.fn(async (_url, init) => {
      intento++;
      const headers = (init?.headers || {}) as Record<string, string>;
      if (intento === 1) {
        expect(headers['If-Match']).toBe('"etag-viejo"');
        return {
          ok: false,
          status: 412,
          text: async () => 'Precondition Failed'
        } as unknown as Response;
      }
      expect(headers['If-Match']).toBeUndefined();
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 'gcal_ext_412',
          etag: '"etag-nuevo"',
          summary: 'Reunión actualizada',
          start: { dateTime: '2026-12-26T15:00:00.000Z' },
          end: { dateTime: '2026-12-26T16:00:00.000Z' }
        })
      } as unknown as Response;
    }) as typeof fetch;

    const updated = await actualizarEventoExternoGoogleCalendar('gcal_ext_412', {
      titulo: 'Reunión actualizada',
      fecha: '2026-12-26',
      horaInicio: '10:00',
      duracionMinutos: 60,
      etag: '"etag-viejo"'
    });

    expect(intento).toBe(2);
    expect(updated).not.toBeNull();
    expect(updated?.id).toBe('gcal_ext_412');
    expect(updated?.etag).toBe('"etag-nuevo"');
  });
});
