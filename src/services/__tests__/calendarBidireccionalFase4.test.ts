import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { construirEventoGoogleCalendarV3 } from '../../utils/recurrenceEngine';
import {
  evaluarDeltaRemotoPmo,
  listarEventosExternosGoogleCalendar,
  crearEventoExternoGoogleCalendar,
  actualizarEventoExternoGoogleCalendar,
  eliminarEventoExternoGoogleCalendar,
  setGoogleCalendarAccessToken,
  limpiarTokenGoogleCalendar,
  type GoogleCalendarApiEventItem
} from '../calendarSyncService';

function crearStorageMock(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    }
  };
}

beforeEach(() => {
  vi.stubGlobal('localStorage', crearStorageMock());
  vi.stubGlobal('navigator', { onLine: true });
  limpiarTokenGoogleCalendar(false);
});

afterEach(() => {
  limpiarTokenGoogleCalendar(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('REQ-CALENDARIO-04 (Fase 4): Google Calendar Bidireccional Completo', () => {
  it('1. construirEventoGoogleCalendarV3 genera start.date y end.date (+1 día) para Hitos WBS / eventos allDay', () => {
    const eventoHito = construirEventoGoogleCalendarV3({
      id: 'hito-1',
      codigo_legado: 'HIT-001',
      tipo_entidad: 'HITO',
      nombre: '[Hito HIT-001] Entrega de planos',
      fecha_programada: '2026-12-31',
      hora_inicio: '',
      allDay: true
    } as unknown as Parameters<typeof construirEventoGoogleCalendarV3>[0]);

    expect(eventoHito.start).toEqual({ date: '2026-12-31' });
    expect(eventoHito.end).toEqual({ date: '2027-01-01' });

    // Actividad normal con hora sigue usando dateTime
    const eventoNormal = construirEventoGoogleCalendarV3({
      id: 'act-1',
      codigo_legado: 'ACT-001',
      nombre_actividad: 'Sesión técnica',
      fecha_programada: '2026-12-15',
      hora_inicio: '10:00',
      duracion_horas: 1
    });
    expect('dateTime' in eventoNormal.start).toBe(true);
    expect('dateTime' in eventoNormal.end).toBe(true);
  });

  it('2. evaluarDeltaRemotoPmo detecta cambios remotos más recientes (>3s) e ignora ecos o registros antiguos', () => {
    const remotoMasReciente: GoogleCalendarApiEventItem = {
      id: 'gcal-ev-1',
      status: 'confirmed',
      summary: 'Revisar arquitectura v2',
      updated: '2026-12-13T12:10:00.000Z',
      start: { dateTime: '2026-12-16T14:30:00' },
      end: { dateTime: '2026-12-16T16:00:00' },
      extendedProperties: { private: { pmoId: 'tar-1' } }
    };

    const delta = evaluarDeltaRemotoPmo(remotoMasReciente, {
      titulo: 'Revisar arquitectura',
      fecha: '2026-12-15',
      horaInicio: '10:00',
      duracionHoras: 1,
      updated_at: '2026-12-13T12:00:00.000Z'
    });
    expect(delta.aplicar).toBe(true);
    expect(delta.titulo).toBe('Revisar arquitectura v2');
    expect(delta.fecha).toBe('2026-12-16');
    expect(delta.horaInicio).toBe('14:30');
    expect(delta.duracionHoras).toBe(1.5);

    // Margen anti-eco (<= 3000ms) -> NO aplica
    const deltaEco = evaluarDeltaRemotoPmo(
      { ...remotoMasReciente, updated: '2026-12-13T12:00:02.000Z' },
      {
        titulo: 'Revisar arquitectura',
        fecha: '2026-12-15',
        horaInicio: '10:00',
        duracionHoras: 1,
        updated_at: '2026-12-13T12:00:00.000Z'
      }
    );
    expect(deltaEco.aplicar).toBe(false);

    // Sin cambios reales en los campos -> NO aplica
    const deltaSinCambio = evaluarDeltaRemotoPmo(remotoMasReciente, {
      titulo: 'Revisar arquitectura v2',
      fecha: '2026-12-16',
      horaInicio: '14:30',
      duracionHoras: 1.5,
      updated_at: '2026-12-13T12:00:00.000Z'
    });
    expect(deltaSinCambio.aplicar).toBe(false);
  });

  it('3. listarEventosExternosGoogleCalendar pagina con nextPageToken y preserva etag y updated', async () => {
    setGoogleCalendarAccessToken('tok-valid', 3600);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'ext-p1',
                etag: '"etag-1"',
                updated: '2026-12-13T10:00:00Z',
                status: 'confirmed',
                summary: 'Reunión Página 1',
                start: { dateTime: '2026-12-15T09:00:00' },
                end: { dateTime: '2026-12-15T10:00:00' }
              }
            ],
            nextPageToken: 'PAGE_2_TOKEN'
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            items: [
              {
                id: 'ext-p2',
                etag: '"etag-2"',
                updated: '2026-12-13T11:00:00Z',
                status: 'confirmed',
                summary: 'Evento Página 2',
                start: { date: '2026-12-16' },
                end: { date: '2026-12-17' }
              }
            ]
          }),
          { status: 200 }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const eventos = await listarEventosExternosGoogleCalendar('2026-12-01', '2026-12-31');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('pageToken=PAGE_2_TOKEN');
    expect(eventos).toHaveLength(2);
    expect(eventos[0]).toMatchObject({
      id: 'ext-p1',
      etag: '"etag-1"',
      updated: '2026-12-13T10:00:00Z'
    });
    expect(eventos[1]).toMatchObject({
      id: 'ext-p2',
      etag: '"etag-2"',
      allDay: true
    });
  });

  it('4. CRUD externo (POST, PATCH, DELETE) usa endpoints/métodos API v3 y reintenta ante HTTP 401', async () => {
    setGoogleCalendarAccessToken('tok-inicial', 3600);
    localStorage.setItem('pmo_gcal_backend_linked', '1');

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const urlStr = String(url);
      // Simular endpoint gcal-auth devolviendo nuevo token al refrescar tras 401
      if (urlStr.includes('/functions/v1/gcal-auth')) {
        return new Response(
          JSON.stringify({ access_token: 'tok-renovado', expires_in: 3600 }),
          { status: 200 }
        );
      }

      const method = init?.method || 'GET';
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization || '';

      // POST crear: 1er intento 401 -> 2do intento con tok-renovado 200
      if (method === 'POST' && urlStr.endsWith('/calendars/primary/events')) {
        if (authHeader === 'Bearer tok-inicial') {
          return new Response('Unauthorized', { status: 401 });
        }
        return new Response(
          JSON.stringify({
            id: 'ext-new-1',
            etag: '"e-new"',
            status: 'confirmed',
            summary: 'Almuerzo cliente',
            location: 'Miraflores',
            start: { dateTime: '2026-12-18T13:00:00' },
            end: { dateTime: '2026-12-18T14:00:00' }
          }),
          { status: 200 }
        );
      }

      // PATCH actualizar
      if (method === 'PATCH' && urlStr.includes('/events/ext-new-1')) {
        return new Response(
          JSON.stringify({
            id: 'ext-new-1',
            etag: '"e-upd"',
            status: 'confirmed',
            summary: 'Almuerzo cliente actualizado',
            start: { dateTime: '2026-12-18T14:00:00' },
            end: { dateTime: '2026-12-18T15:00:00' }
          }),
          { status: 200 }
        );
      }

      // DELETE eliminar
      if (method === 'DELETE' && urlStr.includes('/events/ext-new-1')) {
        return new Response(null, { status: 204 });
      }

      return new Response('Not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const creado = await crearEventoExternoGoogleCalendar({
      titulo: 'Almuerzo cliente',
      fecha: '2026-12-18',
      horaInicio: '13:00',
      duracionMinutos: 60,
      ubicacion: 'Miraflores'
    });
    expect(creado?.id).toBe('ext-new-1');
    expect(creado?.location).toBe('Miraflores');

    const actualizado = await actualizarEventoExternoGoogleCalendar('ext-new-1', {
      titulo: 'Almuerzo cliente actualizado',
      fecha: '2026-12-18',
      horaInicio: '14:00',
      duracionMinutos: 60,
      etag: '"e-new"'
    });
    expect(actualizado?.summary).toBe('Almuerzo cliente actualizado');
    expect(actualizado?.etag).toBe('"e-upd"');

    const eliminado = await eliminarEventoExternoGoogleCalendar('ext-new-1');
    expect(eliminado).toBe(true);
  });
});
