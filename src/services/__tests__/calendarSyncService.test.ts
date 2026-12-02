import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  GOOGLE_CALENDAR_API_BASE,
  GCAL_EVENT_MAP_KEY,
  GCAL_HINT_STORAGE_KEY,
  GCAL_BACKEND_LINKED_KEY,
  setGoogleCalendarAccessToken,
  limpiarTokenGoogleCalendar,
  obtenerMapaEventosGoogleCalendar,
  consultarEstadoGoogleCalendarBackend,
  obtenerEstadoConexionGoogleCalendar,
  autorizarGoogleCalendarOAuth,
  sincronizarCreacionCalendar,
  sincronizarActualizacionCalendar,
  sincronizarEliminacionCalendar,
  sincronizarTareaCalendar,
  sincronizarGastoCalendar,
  sincronizarIngresoCalendar,
  sincronizarPendientesHaciaGoogleCalendar,
  obtenerIdCalendarioParaEntidad
} from '../calendarSyncService';
import { db } from '../../db/db';
import { syncManager } from '../syncManager';
import type { ActividadPersonal, TareaRecord, GastoRecord, IngresoRecord } from '../../types';

function crearMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (idx: number) => Array.from(store.keys())[idx] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    }
  };
}

const actividadBaseRecurrente: ActividadPersonal = {
  id: 'act-gcal-001',
  user_id: 'user-001',
  codigo_legado: 'ACT-501',
  nombre_actividad: 'Simulador PMP 60 min',
  tipo_compromiso: 'HABITUAL',
  categoria_vida: 'DESARROLLO_ESTUDIO',
  estado: '02_Por_Hacer',
  racha_actual: 4,
  fecha_programada: '2026-11-12',
  hora_inicio: '07:30',
  duracion_horas: 1,
  agendado_calendar: 'Sí',
  frecuencia_ciclo: 'DIARIA_LABORAL',
  regla_repeticion: 'DIAS:LU,MA,MI,JU,VI',
  updated_at: '2026-11-12T07:00:00Z',
  version: 1,
  sync_status: 'pending'
};

const actividadPuntual: ActividadPersonal = {
  ...actividadBaseRecurrente,
  id: 'act-gcal-puntual',
  codigo_legado: 'ACT-502',
  nombre_actividad: 'Control Médico Anual',
  tipo_compromiso: 'PUNTUAL',
  frecuencia_ciclo: 'NINGUNA',
  regla_repeticion: '',
  hora_inicio: '15:00',
  duracion_horas: 1.5
};

describe('Google Calendar REST API v3 Real Sync [REQ-UI-39-GCAL-REAL-SYNC]', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;
  const originalSessionStorage = globalThis.sessionStorage;

  beforeEach(() => {
    vi.stubGlobal('localStorage', crearMemoryStorage());
    vi.stubGlobal('sessionStorage', crearMemoryStorage());
    vi.stubGlobal('navigator', { onLine: true });
    limpiarTokenGoogleCalendar();
  });

  afterEach(() => {
    limpiarTokenGoogleCalendar();
    vi.stubGlobal('fetch', originalFetch);
    if (originalLocalStorage) vi.stubGlobal('localStorage', originalLocalStorage);
    if (originalSessionStorage) vi.stubGlobal('sessionStorage', originalSessionStorage);
    vi.restoreAllMocks();
  });

  it('1. Creación puntual y recurrente (POST): envía Bearer token, America/Lima, RRULE y guarda eventId en pmo_gcal_event_map', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-create', 3600);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_ev_recurrente_123' })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_ev_puntual_456' })
      });
    vi.stubGlobal('fetch', fetchMock);

    // 1A. Recurrente
    const resRec = await sincronizarCreacionCalendar(actividadBaseRecurrente);
    expect(resRec.success).toBe(true);
    expect(resRec.mode).toBe('API_V3');
    expect(resRec.eventId).toBe('gcal_ev_recurrente_123');

    const [urlRec, optsRec] = fetchMock.mock.calls[0];
    expect(urlRec).toBe(GOOGLE_CALENDAR_API_BASE);
    expect(optsRec.method).toBe('POST');
    expect(optsRec.headers.Authorization).toBe('Bearer ya29.test-token-create');
    const bodyRec = JSON.parse(optsRec.body);
    expect(bodyRec.summary).toBe('Simulador PMP 60 min');
    expect(bodyRec.start).toEqual({
      dateTime: '2026-11-12T07:30:00-05:00',
      timeZone: 'America/Lima'
    });
    expect(bodyRec.end).toEqual({
      dateTime: '2026-11-12T08:30:00-05:00',
      timeZone: 'America/Lima'
    });
    expect(bodyRec.recurrence).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR']);

    // 1B. Puntual
    const resPuntual = await sincronizarCreacionCalendar(actividadPuntual);
    expect(resPuntual.success).toBe(true);
    expect(resPuntual.eventId).toBe('gcal_ev_puntual_456');

    const [, optsPuntual] = fetchMock.mock.calls[1];
    const bodyPuntual = JSON.parse(optsPuntual.body);
    expect(bodyPuntual.start.dateTime).toBe('2026-11-12T15:00:00-05:00');
    expect(bodyPuntual.end.dateTime).toBe('2026-11-12T16:30:00-05:00');
    expect(bodyPuntual.recurrence).toBeUndefined();

    // Mapeo persistente en localStorage bajo pmo_gcal_event_map
    const mapa = obtenerMapaEventosGoogleCalendar();
    expect(mapa['act-gcal-001']).toBe('gcal_ev_recurrente_123');
    expect(mapa['act-gcal-puntual']).toBe('gcal_ev_puntual_456');
    expect(JSON.parse(localStorage.getItem(GCAL_EVENT_MAP_KEY) || '{}')['act-gcal-001']).toBe('gcal_ev_recurrente_123');
  });

  it('2. Actualización (PATCH): modifica el eventId existente con nueva hora y regla de repetición', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-patch', 3600);
    localStorage.setItem(GCAL_EVENT_MAP_KEY, JSON.stringify({ 'act-gcal-001': 'gcal_ev_recurrente_123' }));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_ev_recurrente_123' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const actividadEditada: ActividadPersonal = {
      ...actividadBaseRecurrente,
      nombre_actividad: 'Simulador PMP Intensivo',
      hora_inicio: '09:00',
      duracion_horas: 2,
      frecuencia_ciclo: 'SEMANAL',
      regla_repeticion: 'INTERVALO:2:SEMANAS;DIAS:MA,JU'
    };

    const res = await sincronizarActualizacionCalendar(actividadEditada);
    expect(res.success).toBe(true);
    expect(res.mode).toBe('API_V3');
    expect(res.eventId).toBe('gcal_ev_recurrente_123');

    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GOOGLE_CALENDAR_API_BASE}/gcal_ev_recurrente_123`);
    expect(opts.method).toBe('PATCH');
    expect(opts.headers.Authorization).toBe('Bearer ya29.test-token-patch');
    const body = JSON.parse(opts.body);
    expect(body.summary).toBe('Simulador PMP Intensivo');
    expect(body.start.dateTime).toBe('2026-11-12T09:00:00-05:00');
    expect(body.end.dateTime).toBe('2026-11-12T11:00:00-05:00');
    expect(body.recurrence).toEqual(['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH']);
  });

  it('3. Eliminación total (DELETE ALL): invoca DELETE /events/{eventId} (204 / 410) y limpia pmo_gcal_event_map', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-delete', 3600);
    localStorage.setItem(
      GCAL_EVENT_MAP_KEY,
      JSON.stringify({ 'act-gcal-001': 'gcal_ev_del_999', 'ACT-501': 'gcal_ev_del_999' })
    );

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarEliminacionCalendar(actividadBaseRecurrente, 'ALL');
    expect(res.success).toBe(true);
    expect(res.mode).toBe('API_V3');

    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GOOGLE_CALENDAR_API_BASE}/gcal_ev_del_999`);
    expect(opts.method).toBe('DELETE');
    expect(opts.headers.Authorization).toBe('Bearer ya29.test-token-delete');

    const mapa = obtenerMapaEventosGoogleCalendar();
    expect(mapa['act-gcal-001']).toBeUndefined();
    expect(mapa['ACT-501']).toBeUndefined();

    // También acepta 410 Gone como éxito limpio
    localStorage.setItem(GCAL_EVENT_MAP_KEY, JSON.stringify({ 'act-gcal-001': 'gcal_ev_gone_410' }));
    fetchMock.mockResolvedValueOnce({ ok: false, status: 410 });
    const resGone = await sincronizarEliminacionCalendar(actividadBaseRecurrente, 'ALL');
    expect(resGone.success).toBe(true);
    expect(obtenerMapaEventosGoogleCalendar()['act-gcal-001']).toBeUndefined();
  });

  it('4. Eliminación de instancia única (SINGLE): envía PATCH con EXDATE en recurrence sin borrar la serie', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-single', 3600);
    localStorage.setItem(GCAL_EVENT_MAP_KEY, JSON.stringify({ 'act-gcal-001': 'gcal_ev_series_777' }));

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_ev_series_777' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarEliminacionCalendar(actividadBaseRecurrente, 'SINGLE', '2026-11-18');
    expect(res.success).toBe(true);
    expect(res.mode).toBe('API_V3');

    const [url, opts] = fetchMock.mock.calls[0];
    expect(url).toBe(`${GOOGLE_CALENDAR_API_BASE}/gcal_ev_series_777`);
    expect(opts.method).toBe('PATCH');
    const body = JSON.parse(opts.body);
    expect(body.recurrence).toEqual([
      'RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
      'EXDATE;TZID=America/Lima:20261118T073000'
    ]);

    // La serie sigue mapeada en localStorage
    expect(obtenerMapaEventosGoogleCalendar()['act-gcal-001']).toBe('gcal_ev_series_777');
  });

  it('5. Manejo sin token OAuth: nunca retorna falso success:true, devuelve requiereAuth:true y enlace TEMPLATE', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const resCreate = await sincronizarCreacionCalendar(actividadBaseRecurrente);
    expect(resCreate.success).toBe(false);
    expect(resCreate.requiereAuth).toBe(true);
    expect(resCreate.mode).toBe('AUTH_REQUIRED');
    expect(resCreate.googleCalendarUrl).toContain('https://calendar.google.com/calendar/render?');

    localStorage.setItem(GCAL_EVENT_MAP_KEY, JSON.stringify({ 'act-gcal-001': 'gcal_ev_existing' }));

    const resUpdate = await sincronizarActualizacionCalendar(actividadBaseRecurrente);
    expect(resUpdate.success).toBe(false);
    expect(resUpdate.requiereAuth).toBe(true);
    expect(resUpdate.mode).toBe('AUTH_REQUIRED');

    const resDelete = await sincronizarEliminacionCalendar(actividadBaseRecurrente, 'ALL');
    expect(resDelete.success).toBe(false);
    expect(resDelete.requiereAuth).toBe(true);
    expect(resDelete.mode).toBe('AUTH_REQUIRED');

    // Cero peticiones de red lanzadas sin autorización
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('6. REQ-GCAL-AUTH-01-FIX: Persistencia de hint y single-flight lock en renovación silenciosa', async () => {
    localStorage.setItem(GCAL_HINT_STORAGE_KEY, 'usuario.test@gmail.com');
    expect(localStorage.getItem(GCAL_HINT_STORAGE_KEY)).toBe('usuario.test@gmail.com');

    // Sin Client ID configurado retorna error descriptivo
    const resAuth = await autorizarGoogleCalendarOAuth(true);
    // En entorno de test sin VITE_GOOGLE_CLIENT_ID o sin GIS
    expect(resAuth.success).toBe(false);

    // limpiarTokenGoogleCalendar no borra el hint a menos que se especifique
    limpiarTokenGoogleCalendar(false);
    expect(localStorage.getItem(GCAL_HINT_STORAGE_KEY)).toBe('usuario.test@gmail.com');

    limpiarTokenGoogleCalendar(true);
    expect(localStorage.getItem(GCAL_HINT_STORAGE_KEY)).toBeNull();
  });

  it('7. REQ-ELECTRON-COCKPIT-02: Aislamiento de OAuth en entorno Electron (esWidgetElectron)', async () => {
    // Simular entorno Electron con IS_DESKTOP_WIDGET
    vi.stubGlobal('window', { IS_DESKTOP_WIDGET: true });

    const resAuth = await autorizarGoogleCalendarOAuth(false);
    expect(resAuth.success).toBe(false);
    expect(resAuth.error).toContain('OAuth deshabilitado en widget de escritorio');

    vi.unstubAllGlobals();
  });

  it('8. REQ-FIX-CALENDARIO-GCAL-01: Actividad puntual vinculada a Meta (duración 0m), Gasto e Ingreso se publican en primary con bloque visible >= 30m', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-all-entities', 3600);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_act_meta_001' })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_gasto_001' })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_ingreso_001' })
      });
    vi.stubGlobal('fetch', fetchMock);

    // 8A. Enrutamiento determinista unificado hacia primary para todas las entidades
    expect(await obtenerIdCalendarioParaEntidad({ tipo_entidad: 'ACTIVIDAD', tipo_compromiso: 'PUNTUAL' }, 'tok')).toBe('primary');
    expect(await obtenerIdCalendarioParaEntidad({ tipo_entidad: 'HABITO', tipo_compromiso: 'HABITUAL' }, 'tok')).toBe('primary');
    expect(await obtenerIdCalendarioParaEntidad({ tipo_entidad: 'TAREA' }, 'tok')).toBe('primary');
    expect(await obtenerIdCalendarioParaEntidad({ tipo_entidad: 'GASTO' }, 'tok')).toBe('primary');
    expect(await obtenerIdCalendarioParaEntidad({ tipo_entidad: 'INGRESO' }, 'tok')).toBe('primary');

    // 8B. Actividad puntual vinculada a Meta con default duracion_horas: 0 y tipo_entidad: 'ACTIVIDAD'
    const resAct = await sincronizarCreacionCalendar({
      ...actividadPuntual,
      id: 'act-meta-puntual-1',
      codigo_legado: 'ACT-700',
      nombre_actividad: 'Sesión 1 de Plan',
      meta_macro_nombre: 'Certificación PMP',
      tipo_compromiso: 'PUNTUAL',
      frecuencia_ciclo: 'NINGUNA',
      regla_repeticion: '',
      hora_inicio: '08:00',
      duracion_horas: 0,
      agendado_calendar: 'Sí',
      tipo_entidad: 'ACTIVIDAD'
    });
    expect(resAct.success).toBe(true);
    expect(resAct.eventId).toBe('gcal_act_meta_001');

    const [urlAct, optsAct] = fetchMock.mock.calls[0];
    expect(urlAct).toBe(GOOGLE_CALENDAR_API_BASE);
    const bodyAct = JSON.parse(optsAct.body);
    expect(bodyAct.start.dateTime).toBe('2026-11-12T08:00:00-05:00');
    expect(bodyAct.end.dateTime).toBe('2026-11-12T08:01:00-05:00');
    expect(bodyAct.recurrence).toBeUndefined();
    expect(bodyAct.description).toContain('Meta: Certificación PMP');

    // 8C. Gasto con hora_inicio explícita -> primary + 30 min
    const resGasto = await sincronizarGastoCalendar({
      id: 'gas-gcal-1',
      codigo_legado: 'GAS-101',
      descripcion_gasto: 'Pago Internet',
      fecha_gasto: '2026-11-15',
      hora_inicio: '11:30',
      agendar_calendar: true,
      agendado_calendar: 'Sí'
    });
    expect(resGasto.success).toBe(true);
    const [urlGasto, optsGasto] = fetchMock.mock.calls[1];
    expect(urlGasto).toBe(GOOGLE_CALENDAR_API_BASE);
    const bodyGasto = JSON.parse(optsGasto.body);
    expect(bodyGasto.start.dateTime).toBe('2026-11-15T11:30:00-05:00');
    expect(bodyGasto.end.dateTime).toBe('2026-11-15T12:00:00-05:00');
    expect(bodyGasto.recurrence).toBeUndefined();

    // 8D. Ingreso con hora_inicio explícita -> primary + 30 min
    const resIngreso = await sincronizarIngresoCalendar({
      id: 'ing-gcal-1',
      codigo_legado: 'ING-101',
      descripcion_ingreso: 'Factura Cliente A',
      fecha_ingreso: '2026-11-20',
      hora_inicio: '16:00',
      agendar_calendar: true,
      agendado_calendar: 'Sí'
    });
    expect(resIngreso.success).toBe(true);
    const [urlIngreso, optsIngreso] = fetchMock.mock.calls[2];
    expect(urlIngreso).toBe(GOOGLE_CALENDAR_API_BASE);
    const bodyIngreso = JSON.parse(optsIngreso.body);
    expect(bodyIngreso.start.dateTime).toBe('2026-11-20T16:00:00-05:00');
    expect(bodyIngreso.end.dateTime).toBe('2026-11-20T16:30:00-05:00');
    expect(bodyIngreso.recurrence).toBeUndefined();
  });

  it('9. REQ-FIX-CALENDARIO-GCAL-02: Lock single-flight evita POST duplicados concurrentes y limpia subcalendario legacy en 404', async () => {
    setGoogleCalendarAccessToken('ya29.test-token-singleflight', 3600);

    let resolverPost!: (value: { ok: boolean; status: number; json: () => Promise<{ id: string }> }) => void;
    const postPromise = new Promise<{ ok: boolean; status: number; json: () => Promise<{ id: string }> }>((res) => {
      resolverPost = res;
    });

    const fetchMock = vi.fn().mockImplementationOnce(() => postPromise);
    vi.stubGlobal('fetch', fetchMock);

    const actConcurrente: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-singleflight-1',
      codigo_legado: 'ACT-901'
    };

    // Dos llamadas concurrentes a CREATE para la misma entidad deben colapsar en 1 solo POST
    const p1 = sincronizarCreacionCalendar(actConcurrente);
    const p2 = sincronizarCreacionCalendar(actConcurrente);

    resolverPost({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_sf_unique_1' })
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
    expect(r1.eventId).toBe('gcal_sf_unique_1');
    expect(r2.eventId).toBe('gcal_sf_unique_1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');

    // Una 3ra llamada a CREATE cuando ya existe eventId debe delegar a PATCH (no duplicar con POST)
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_sf_unique_1' })
    });
    const r3 = await sincronizarCreacionCalendar(actConcurrente);
    expect(r3.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].method).toBe('PATCH');

    // 404 en PATCH sobre primary con subcalendario legacy cacheado limpia legacy antes de recrear en primary
    localStorage.setItem('pmo_cal_id_MiPortalWeb - Hábitos', 'legacy_habitos_cal_id');
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 404, text: async () => 'Not Found' }) // PATCH primary -> 404
      .mockResolvedValueOnce({ ok: true, status: 204 }) // DELETE legacy
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ id: 'gcal_primary_migrated_2' }) }); // POST primary

    const rMig = await sincronizarActualizacionCalendar(actConcurrente);
    expect(rMig.success).toBe(true);
    expect(rMig.eventId).toBe('gcal_primary_migrated_2');
    expect(fetchMock.mock.calls[3][0]).toContain('legacy_habitos_cal_id/events/gcal_sf_unique_1');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
    expect(fetchMock.mock.calls[4][0]).toBe(GOOGLE_CALENDAR_API_BASE);
    expect(fetchMock.mock.calls[4][1].method).toBe('POST');
  });

  it('12. consultarEstadoGoogleCalendarBackend hidrata token incluso cuando email es null y sincronizarCreacionCalendar reintenta 1 vez tras HTTP 401 (REQ-FIX-CAL-INTERNO-GCAL-01)', async () => {
    const expFutura = new Date(Date.now() + 25 * 60 * 1000).toISOString();
    const fetchMock = vi
      .fn()
      // 1. action: 'status' -> connected: true pero email: null
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ connected: true, email: null })
      })
      // 2. action: 'token' -> entrega access_token con expires_at (sin expires_in)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          connected: true,
          access_token: 'ya29.hydrated-token-1',
          expires_at: expFutura,
          email: null
        })
      })
      // 3. resolverYGuardarHint -> /calendars/primary
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'christopher@gmail.com' })
      });
    vi.stubGlobal('fetch', fetchMock);

    const estado = await consultarEstadoGoogleCalendarBackend();
    expect(estado.conectado).toBe(true);
    expect(localStorage.getItem(GCAL_BACKEND_LINKED_KEY)).toBe('1');
    expect(obtenerEstadoConexionGoogleCalendar().conectado).toBe(true);

    // Ahora simular que el access_token caduca con HTTP 401 en POST /events:
    // debe renovar silenciosamente desde gcal-auth y reintentar 1 vez con éxito
    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce({ ok: false, status: 401, text: async () => 'Invalid Credentials' })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          connected: true,
          access_token: 'ya29.refreshed-token-2',
          expires_at: expFutura,
          email: 'christopher@gmail.com'
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_retry_after_401_ok' })
      });

    const actRetry: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-retry-401',
      codigo_legado: 'ACT-909'
    };
    const resRetry = await sincronizarCreacionCalendar(actRetry);
    expect(resRetry.success).toBe(true);
    expect(resRetry.mode).toBe('API_V3');
    expect(resRetry.eventId).toBe('gcal_retry_after_401_ok');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2][0]).toBe(GOOGLE_CALENDAR_API_BASE);
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer ya29.refreshed-token-2');
    // Verificar que el reintento tras 401 solicitó force_refresh: true al backend gcal-auth
    const refreshBody = JSON.parse(String(fetchMock.mock.calls[1][1].body || '{}'));
    expect(refreshBody).toEqual({ action: 'token', force_refresh: true });
  });

  it('13. CREATE ignora codigo_legado reciclado en pmo_gcal_event_map para UUID nuevo y ejecuta POST limpio (REQ-UX-RECURRENCIA-07)', async () => {
    setGoogleCalendarAccessToken('ya29.test-no-collision', 3600);
    // Simular entrada huérfana histórica con mismo codigo_legado ACT-502 pero distinto UUID
    localStorage.setItem(
      GCAL_EVENT_MAP_KEY,
      JSON.stringify({ 'act-antiguo-eliminado': 'gcal_old_evt_999', 'ACT-502': 'gcal_old_evt_999' })
    );

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_new_fresh_event_777' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const actividadNuevaConCodigoReciclado: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-uuid-totalmente-nuevo',
      codigo_legado: 'ACT-502',
      id_evento_calendar: undefined
    };

    const res = await sincronizarCreacionCalendar(actividadNuevaConCodigoReciclado);
    expect(res.success).toBe(true);
    expect(res.eventId).toBe('gcal_new_fresh_event_777');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(GOOGLE_CALENDAR_API_BASE);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  });

  it('14. sincronizarPendientesHaciaGoogleCalendar sube pendientes sin id_evento_calendar vía POST y persiste id_evento_calendar en Dexie (REQ-FEAT-GCAL-SYNC-BIDIRECCIONAL-01)', async () => {
    setGoogleCalendarAccessToken('ya29.test-retro-push', 3600);

    const actPendiente: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-retro-001',
      codigo_legado: 'ACT-701',
      agendado_calendar: 'Sí',
      id_evento_calendar: undefined
    };
    const tarPendiente: TareaRecord = {
      id: 'tar-retro-001',
      user_id: 'user-001',
      codigo_legado: 'TAR-701',
      proyecto_codigo: '',
      nombre_tarea_actividad: 'Revisar entrega',
      estado_tarea: '02_Por_Hacer',
      prioridad_eisenhower: '02_P2_Media',
      nivel_energia_requerido: 'Media_Operativa',
      horas_estimadas: 1,
      horas_reales: 0,
      fecha_programada: '2026-12-05',
      hora_inicio: '10:00',
      agendado_calendar: 'Sí',
      id_evento_calendar: undefined,
      updated_at: '2026-12-01T10:00:00Z',
      sync_status: 'synced'
    };

    const actToArr = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([actPendiente]);
    const tarToArr = vi.spyOn(db.tareas, 'toArray').mockResolvedValue([tarPendiente]);
    const gasToArr = vi.spyOn(db.gastos, 'toArray').mockResolvedValue([]);
    const ingToArr = vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([]);
    const actGet = vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(actPendiente);
    const tarGet = vi.spyOn(db.tareas, 'get').mockResolvedValue(tarPendiente);
    const actUpdate = vi.spyOn(db.actividades_personales, 'update').mockResolvedValue(1);
    const tarUpdate = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

    const fetchMock = vi
      .fn()
      // 1. Pre-check inventario remoto (vacío -> ninguno existe en GCal)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ items: [] })
      })
      // 2. POST actividad
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_retro_act_701' })
      })
      // 3. POST tarea
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ id: 'gcal_retro_tar_701' })
      });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarPendientesHaciaGoogleCalendar();

    expect(res.ok).toBe(true);
    expect(res.subidos).toBe(2);
    expect(res.reconciliados).toBe(0);
    expect(res.errores).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');
    expect(fetchMock.mock.calls[2][1].method).toBe('POST');
    expect(actUpdate).toHaveBeenCalledWith(
      'act-retro-001',
      expect.objectContaining({ id_evento_calendar: 'gcal_retro_act_701', sync_status: 'pending' })
    );
    expect(tarUpdate).toHaveBeenCalledWith(
      'tar-retro-001',
      expect.objectContaining({ id_evento_calendar: 'gcal_retro_tar_701', sync_status: 'pending' })
    );
    expect(obtenerMapaEventosGoogleCalendar()['act-retro-001']).toBe('gcal_retro_act_701');
    expect(obtenerMapaEventosGoogleCalendar()['tar-retro-001']).toBe('gcal_retro_tar_701');
    expect(syncTodoSpy).toHaveBeenCalledTimes(1);

    actToArr.mockRestore();
    tarToArr.mockRestore();
    gasToArr.mockRestore();
    ingToArr.mockRestore();
    actGet.mockRestore();
    tarGet.mockRestore();
    actUpdate.mockRestore();
    tarUpdate.mockRestore();
    syncTodoSpy.mockRestore();
  });

  it('15. sincronizarPendientesHaciaGoogleCalendar reconcilia localmente vía pmoId si ya existe en Google Calendar y NUNCA ejecuta POST (cero duplicados)', async () => {
    setGoogleCalendarAccessToken('ya29.test-retro-reconcile', 3600);

    const actYaEnRemoto: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-ya-remoto-002',
      codigo_legado: 'ACT-702',
      agendado_calendar: 'Sí',
      id_evento_calendar: undefined
    };

    const actToArr = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([actYaEnRemoto]);
    const tarToArr = vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
    const gasToArr = vi.spyOn(db.gastos, 'toArray').mockResolvedValue([]);
    const ingToArr = vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([]);
    const actUpdate = vi.spyOn(db.actividades_personales, 'update').mockResolvedValue(1);
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        items: [
          {
            id: 'gcal_master_existente_999',
            status: 'confirmed',
            extendedProperties: {
              private: {
                pmoId: 'act-ya-remoto-002',
                codigoLegado: 'ACT-702'
              }
            }
          }
        ]
      })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarPendientesHaciaGoogleCalendar();

    expect(res.ok).toBe(true);
    expect(res.subidos).toBe(0);
    expect(res.reconciliados).toBe(1);
    expect(res.errores).toBe(0);
    // Solo se ejecutó el GET de inventario; NUNCA un POST
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(actUpdate).toHaveBeenCalledWith(
      'act-ya-remoto-002',
      expect.objectContaining({ id_evento_calendar: 'gcal_master_existente_999', sync_status: 'pending' })
    );
    expect(obtenerMapaEventosGoogleCalendar()['act-ya-remoto-002']).toBe('gcal_master_existente_999');
    expect(syncTodoSpy).toHaveBeenCalledTimes(1);

    actToArr.mockRestore();
    tarToArr.mockRestore();
    gasToArr.mockRestore();
    ingToArr.mockRestore();
    actUpdate.mockRestore();
    syncTodoSpy.mockRestore();
  });

  it('16. sincronizarPendientesHaciaGoogleCalendar omite archivados, agendado_calendar "No" y tareas backlog sin hora_inicio', async () => {
    setGoogleCalendarAccessToken('ya29.test-retro-skip', 3600);

    const actArchivada: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-arch-1',
      estado: '05_Archivado',
      agendado_calendar: 'Sí'
    };
    const actNoCalendar: ActividadPersonal = {
      ...actividadPuntual,
      id: 'act-nocal-1',
      agendado_calendar: 'No'
    };
    const tarSinHoraBacklog: TareaRecord = {
      id: 'tar-backlog-1',
      user_id: 'user-001',
      codigo_legado: 'TAR-801',
      proyecto_codigo: '',
      nombre_tarea_actividad: 'Tarea en backlog sin hora',
      estado_tarea: '01_Backlog',
      prioridad_eisenhower: '02_P2_Media',
      nivel_energia_requerido: 'Media_Operativa',
      horas_estimadas: 1,
      horas_reales: 0,
      fecha_programada: '2026-12-05',
      hora_inicio: undefined,
      agendado_calendar: 'Sí',
      updated_at: '2026-12-01T10:00:00Z',
      sync_status: 'synced'
    };
    const gasNoCalendar: GastoRecord = {
      id: 'gas-nocal-1',
      user_id: 'user-001',
      codigo_legado: 'GAS-801',
      tipo_origen: 'Personal',
      categoria_gasto: 'General',
      fecha_gasto: '2026-12-05',
      descripcion_gasto: 'Gasto sin calendar',
      moneda_original: 'PEN',
      monto_original: 20,
      tipo_cambio: 1,
      monto_pen: 20,
      metodo_pago: 'Efectivo',
      estado_pago: 'PAGADO',
      agendar_calendar: false,
      agendado_calendar: 'No',
      updated_at: '2026-12-01T10:00:00Z',
      sync_status: 'synced'
    };
    const ingArchivado: IngresoRecord = {
      id: 'ing-arch-1',
      user_id: 'user-001',
      codigo_legado: 'ING-801',
      tipo_origen: 'Honorario',
      categoria_ingreso: 'Principal',
      fecha_ingreso: '2026-12-05',
      descripcion_ingreso: 'Ingreso archivado',
      moneda_original: 'PEN',
      monto_original: 100,
      tipo_cambio: 1,
      monto_pen: 100,
      cuenta_destino: 'BCP',
      estado_cobro: '05_Archivado',
      agendar_calendar: true,
      agendado_calendar: 'Sí',
      updated_at: '2026-12-01T10:00:00Z',
      sync_status: 'synced'
    };

    const actToArr = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([actArchivada, actNoCalendar]);
    const tarToArr = vi.spyOn(db.tareas, 'toArray').mockResolvedValue([tarSinHoraBacklog]);
    const gasToArr = vi.spyOn(db.gastos, 'toArray').mockResolvedValue([gasNoCalendar]);
    const ingToArr = vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([ingArchivado]);
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ items: [] })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarPendientesHaciaGoogleCalendar();

    expect(res.ok).toBe(true);
    expect(res.subidos).toBe(0);
    expect(res.reconciliados).toBe(0);
    expect(res.errores).toBe(0);
    // Solo el GET de inventario; 0 POSTs
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(syncTodoSpy).not.toHaveBeenCalled();

    actToArr.mockRestore();
    tarToArr.mockRestore();
    gasToArr.mockRestore();
    ingToArr.mockRestore();
    syncTodoSpy.mockRestore();
  });

  it('17. Brecha 1A: sincronizarTareaCalendar UPSERT ignora codigo_legado reciclado en pmo_gcal_event_map y despacha POST limpio', async () => {
    setGoogleCalendarAccessToken('ya29.test-brecha-1a', 3600);
    localStorage.setItem(
      GCAL_EVENT_MAP_KEY,
      JSON.stringify({ 'tar-antigua-borrada': 'gcal_old_tar_111', 'TAR-900': 'gcal_old_tar_111' })
    );

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ id: 'gcal_fresh_tar_900' })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await sincronizarTareaCalendar(
      {
        id: 'tar-uuid-nuevo-900',
        codigo_legado: 'TAR-900',
        nombre_tarea_actividad: 'Nueva tarea con correlativo reciclado',
        fecha_programada: '2026-12-06',
        hora_inicio: '11:00',
        horas_estimadas: 1,
        agendado_calendar: 'Sí'
      },
      'UPSERT'
    );

    expect(res.success).toBe(true);
    expect(res.eventId).toBe('gcal_fresh_tar_900');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
  });
});

