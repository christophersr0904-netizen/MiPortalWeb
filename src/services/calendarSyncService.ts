/**
 * ============================================================================
 * ARCHIVO: src/services/calendarSyncService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-UI-39-GCAL-REAL-SYNC
 * DESCRIPCIÓN: Integración real CREATE / UPDATE / DELETE con Google Calendar
 *              REST API v3 (OAuth2 GIS + Supabase provider_token) y mapeo
 *              persistente `pmo_gcal_event_map` sobre estándar RFC-5545.
 * ============================================================================
 */

import { db } from '../db/db';
import type { ActividadPersonal, AlcanceRecurrencia, TareaRecord, HitoWbsRecord, GastoRecord, IngresoRecord, CuotaRecord, DesktopWidgetBridge } from '../types';
import { syncManager } from './syncManager';
import { esElementoArchivado } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import {
  construirEventoGoogleCalendarV3,
  construirRRuleRFC5545,
  construirUrlGoogleCalendar,
  extraerCountDeRegla,
  generarArchivoICS,
  normalizarFechaIso,
  normalizarHora24,
  type ActividadRecurrenciaInput,
  type EventoGoogleCalendarV3
} from '../utils/recurrenceEngine';
import { formatFechaIsoLocal } from '../utils/timeFormatters';

export const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
export const GCAL_EVENT_MAP_KEY = 'pmo_gcal_event_map';
export const GCAL_TOKEN_STORAGE_KEY = 'pmo_gcal_access_token';
export const GCAL_EXPIRES_STORAGE_KEY = 'pmo_gcal_expires_at';
export const GCAL_HINT_STORAGE_KEY = 'pmo_gcal_user_hint';
export const GCAL_BACKEND_LINKED_KEY = 'pmo_gcal_backend_linked';
export const GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar';

export interface EntidadAgendable {
  id?: string;
  user_id?: string;
  codigo_legado?: string;
  nombre?: string;
  nombre_actividad?: string;
  nombre_tarea_actividad?: string;
  descripcion_gasto?: string;
  descripcion_ingreso?: string;
  titulo?: string;
  fecha_programada?: string;
  fecha_gasto?: string;
  fecha_ingreso?: string;
  fecha_vencimiento?: string;
  hora_inicio?: string;
  duracion_horas?: number;
  horas_estimadas?: number;
  agendado_calendar?: 'Sí' | 'No' | string;
  agendado_en_calendar?: 'Sí' | 'No' | string;
  id_evento_calendar?: string;
  notas_impedimentos?: string;
  notas_checklist?: string;
  tipo_entidad?: 'ACTIVIDAD' | 'TAREA' | 'GASTO' | 'INGRESO' | 'CUOTA' | 'HITO' | string;
  categoria_vida?: string;
  meta_macro_nombre?: string;
  proyecto_codigo?: string;
  hito_codigo?: string;
  frecuencia_ciclo?: string;
  regla_repeticion?: string;
  tipo_compromiso?: string;
  excepciones_fechas?: string[];
  [key: string]: unknown;
}

export type AgendableCalendarInput =
  | EntidadAgendable
  | ActividadPersonal
  | TareaRecord
  | HitoWbsRecord
  | GastoRecord
  | IngresoRecord
  | CuotaRecord
  | Record<string, unknown>;

interface GoogleCodeResponse {
  code?: string;
  state?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}

interface GoogleAuthError {
  message?: string;
  error?: string;
}

interface GoogleCodeClientConfig {
  client_id: string;
  scope: string;
  ux_mode?: 'popup' | 'redirect';
  state?: string;
  callback: (resp: GoogleCodeResponse) => Promise<void> | void;
  error_callback?: (err: GoogleAuthError) => void;
}

interface GoogleCodeClient {
  requestCode: () => void;
}

interface GoogleTokenClientConfig {
  client_id: string;
  scope: string;
  hint?: string;
  callback: (resp: GoogleTokenResponse) => void;
  error_callback?: (err: GoogleAuthError) => void;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

declare global {
  interface Window {
    IS_DESKTOP_WIDGET?: boolean;
    desktopWidget?: DesktopWidgetBridge;
    google?: {
      accounts?: {
        oauth2?: {
          initCodeClient?: (config: GoogleCodeClientConfig) => GoogleCodeClient;
          initTokenClient?: (config: GoogleTokenClientConfig) => GoogleTokenClient;
        };
      };
    };
  }
}

export interface OpcionesAlcanceCalendar {
  alcance?: AlcanceRecurrencia | string;
  fechaRef?: string;
}

export interface ResultadoCalendarSync {
  success: boolean;
  mode?: 'API_V3' | 'AUTH_REQUIRED' | 'SKIPPED' | 'OFFLINE';
  requiereAuth?: boolean;
  requiereConfigClientId?: boolean;
  eventId?: string;
  rrule?: string | null;
  eventoV3?: EventoGoogleCalendarV3;
  googleCalendarUrl?: string;
  icsContent?: string;
  message?: string;
  error?: string;
}

export interface EstadoConexionGoogleCalendar {
  conectado: boolean;
  tieneClientId: boolean;
  expiraEn?: number;
  email?: string | null;
}

let accessTokenMemoria: string | null = null;
let expiresAtMemoria = 0;
let backendDesconectadoEnSesion = false;
const listenersEstado = new Set<(estado: EstadoConexionGoogleCalendar) => void>();
const operacionesCalendarEnVuelo = new Map<string, Promise<ResultadoCalendarSync>>();

const CLAVES_SUBCALENDARIOS_LEGACY = [
  'pmo_cal_id_MiPortalWeb - Hábitos',
  'pmo_cal_id_MiPortalWeb - Finanzas',
  'pmo_cal_id_MiPortalWeb - Proyectos'
] as const;

export function resolverTipoEntidadCalendar(
  act: AgendableCalendarInput
): 'GASTO' | 'INGRESO' | 'CUOTA' | 'HITO' | 'TAREA' | 'ACTIVIDAD' {
  const ent = act as unknown as EntidadAgendable;
  const tipoEntidad = String(ent.tipo_entidad || '').toUpperCase();
  const cod = String(ent.codigo_legado || '').toUpperCase();
  if (tipoEntidad === 'GASTO' || Boolean(ent.descripcion_gasto) || cod.startsWith('GAS')) {
    return 'GASTO';
  }
  if (tipoEntidad === 'INGRESO' || Boolean(ent.descripcion_ingreso) || cod.startsWith('ING')) {
    return 'INGRESO';
  }
  if (tipoEntidad === 'CUOTA' || Boolean(ent.entidad_financiera) || cod.startsWith('CUO')) {
    return 'CUOTA';
  }
  // GUARDIA ANTI-COLISIÓN POLIMÓRFICA (REQ-PORTAFOLIO-08):
  // Evaluar 'HITO' estrictamente ANTES que 'TAREA' para que un HitoWbsRecord con proyecto_codigo nunca se clasifique como TAREA.
  if (
    tipoEntidad === 'HITO' ||
    'nombre_elemento' in ent ||
    'tipo_elemento_wbs' in ent ||
    'wbs_code' in ent ||
    cod.startsWith('HIT') ||
    cod.startsWith('WP-')
  ) {
    return 'HITO';
  }
  if (
    tipoEntidad === 'TAREA' ||
    Boolean(
      ent.nombre_tarea_actividad ||
        ent.proyecto_codigo ||
        ent.hito_codigo ||
        cod.startsWith('TAR')
    )
  ) {
    return 'TAREA';
  }
  return 'ACTIVIDAD';
}

function resolverClaveSingleFlight(actividad: AgendableCalendarInput): string | null {
  const act = actividad as unknown as EntidadAgendable;
  const idBase = String(act.id || act.codigo_legado || '').trim();
  if (!idBase) return null;
  return `${resolverTipoEntidadCalendar(act)}:${idBase}`;
}

async function leerEventIdDesdeDexie(actividad: AgendableCalendarInput): Promise<string | undefined> {
  const act = actividad as unknown as EntidadAgendable;
  const actividadId = act?.id;
  if (!actividadId) return undefined;
  try {
    const tipo = resolverTipoEntidadCalendar(act);
    let rec: { id_evento_calendar?: string } | undefined;
    if (tipo === 'GASTO' && db.gastos && typeof db.gastos.get === 'function') {
      rec = (await db.gastos.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    } else if (tipo === 'INGRESO' && db.ingresos && typeof db.ingresos.get === 'function') {
      rec = (await db.ingresos.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    } else if (tipo === 'CUOTA' && db.cuotas && typeof db.cuotas.get === 'function') {
      rec = (await db.cuotas.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    } else if (tipo === 'HITO' && db.hitos_wbs && typeof db.hitos_wbs.get === 'function') {
      rec = (await db.hitos_wbs.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    } else if (tipo === 'TAREA' && db.tareas && typeof db.tareas.get === 'function') {
      rec = (await db.tareas.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    } else if (tipo === 'ACTIVIDAD' && db.actividades_personales && typeof db.actividades_personales.get === 'function') {
      rec = (await db.actividades_personales.get(actividadId)) as { id_evento_calendar?: string } | undefined;
    }
    const eid = rec?.id_evento_calendar ? String(rec.id_evento_calendar).trim() : '';
    return eid || undefined;
  } catch {
    return undefined;
  }
}

async function limpiarEventoEnSubcalendariosLegacy(eventId: string, token: string): Promise<void> {
  if (!eventId || !token) return;
  const idsLegacy = new Set<string>();
  for (const key of CLAVES_SUBCALENDARIOS_LEGACY) {
    const calId = leerLocalStorage(key);
    if (calId && calId.trim() && calId.trim() !== 'primary') {
      idsLegacy.add(calId.trim());
    }
  }
  for (const calId of idsLegacy) {
    try {
      await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(eventId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` }
        }
      );
    } catch {
      // Tolerar fallos de red o 404 en limpieza defensiva de subcalendarios legacy
    }
  }
}

export function obtenerUrlGcalAuth(): string | null {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!supabaseUrl || supabaseUrl.includes('mock')) return null;
  return `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/gcal-auth`;
}

async function obtenerHeadersGcalAuth(): Promise<Record<string, string>> {
  const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  let token = supabaseAnonKey;
  try {
    const supabase = syncManager.getSupabaseClient();
    if (supabase?.auth && typeof supabase.auth.getSession === 'function') {
      const { data } = await supabase.auth.getSession();
      if (data?.session?.access_token) {
        token = data.session.access_token;
      }
    }
  } catch {
    // Usar anonKey como fallback
  }
  return {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
    Authorization: `Bearer ${token}`
  };
}

function emitirCambioEstado() {
  const est = obtenerEstadoConexionGoogleCalendar();
  listenersEstado.forEach((cb) => {
    try {
      cb(est);
    } catch {
      // No propagar errores de listeners UI
    }
  });
}

function leerLocalStorage(key: string): string | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
  } catch {
    // Ignorar en entornos restringidos
  }
  return null;
}

function escribirLocalStorage(key: string, value: string | null): void {
  try {
    if (typeof localStorage !== 'undefined') {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  } catch {
    // Ignorar en entornos restringidos
  }
}

function leerSessionStorage(key: string): string | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(key);
    }
  } catch {
    // Ignorar en entornos restringidos
  }
  return null;
}

function escribirSessionStorage(key: string, value: string | null): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignorar en entornos restringidos
  }
}

export function setGoogleCalendarAccessToken(token: string | null, expiresInSeconds = 3500): void {
  // Limpiar siempre claves heredadas de localStorage para reducir superficie ante XSS persistente
  escribirLocalStorage(GCAL_TOKEN_STORAGE_KEY, null);
  escribirLocalStorage(GCAL_EXPIRES_STORAGE_KEY, null);
  if (!token) {
    accessTokenMemoria = null;
    expiresAtMemoria = 0;
    escribirSessionStorage(GCAL_TOKEN_STORAGE_KEY, null);
    escribirSessionStorage(GCAL_EXPIRES_STORAGE_KEY, null);
    emitirCambioEstado();
    return;
  }
  const exp = Date.now() + Math.max(60, expiresInSeconds) * 1000;
  accessTokenMemoria = token;
  expiresAtMemoria = exp;
  escribirSessionStorage(GCAL_TOKEN_STORAGE_KEY, token);
  escribirSessionStorage(GCAL_EXPIRES_STORAGE_KEY, String(exp));
  emitirCambioEstado();
}

function resolverExpiresInSegundos(data: { expires_in?: unknown; expires_at?: unknown }): number {
  const rawIn = Number(data?.expires_in);
  if (Number.isFinite(rawIn) && rawIn > 0) {
    return rawIn;
  }
  if (typeof data?.expires_at === 'string' && data.expires_at.trim()) {
    const msRestantes = new Date(data.expires_at).getTime() - Date.now();
    if (Number.isFinite(msRestantes) && msRestantes > 0) {
      return Math.max(60, Math.floor(msRestantes / 1000));
    }
  }
  return 3500;
}

export function limpiarTokenGoogleCalendar(limpiarHint = false): void {
  setGoogleCalendarAccessToken(null);
  if (limpiarHint) {
    backendDesconectadoEnSesion = true;
    escribirLocalStorage(GCAL_HINT_STORAGE_KEY, null);
    escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, null);
  }
}

function obtenerTokenSincrono(): string | null {
  const margenMs = 15000;
  if (accessTokenMemoria && (expiresAtMemoria === 0 || Date.now() + margenMs < expiresAtMemoria)) {
    return accessTokenMemoria;
  }

  // Limpiar defensivamente cualquier token heredado en localStorage
  if (leerLocalStorage(GCAL_TOKEN_STORAGE_KEY) !== null || leerLocalStorage(GCAL_EXPIRES_STORAGE_KEY) !== null) {
    escribirLocalStorage(GCAL_TOKEN_STORAGE_KEY, null);
    escribirLocalStorage(GCAL_EXPIRES_STORAGE_KEY, null);
  }

  const tokenStorage = leerSessionStorage(GCAL_TOKEN_STORAGE_KEY);
  const expRaw = leerSessionStorage(GCAL_EXPIRES_STORAGE_KEY);
  const expStorage = expRaw ? parseInt(expRaw, 10) : 0;
  if (tokenStorage && (!expStorage || Date.now() + margenMs < expStorage)) {
    accessTokenMemoria = tokenStorage;
    expiresAtMemoria = expStorage;
    return tokenStorage;
  }

  return null;
}

export function obtenerEstadoConexionGoogleCalendar(): EstadoConexionGoogleCalendar {
  const token = obtenerTokenSincrono();
  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const email = leerLocalStorage(GCAL_HINT_STORAGE_KEY) || null;
  return {
    conectado: Boolean(token),
    tieneClientId: Boolean(clientId),
    expiraEn: expiresAtMemoria || undefined,
    email
  };
}

export function suscribirEstadoGoogleCalendar(
  listener: (estado: EstadoConexionGoogleCalendar) => void
): () => void {
  listenersEstado.add(listener);
  return () => {
    listenersEstado.delete(listener);
  };
}

/**
 * REQ-GCAL-BACKEND-02: Consulta el estado de vinculación offline en Supabase Edge Function (`gcal-auth`).
 * Si el backend tiene un refresh_token válido, obtiene de forma transparente un access_token fresco
 * y actualiza el estado de la aplicación sin abrir ninguna ventana emergente.
 */
export async function consultarEstadoGoogleCalendarBackend(): Promise<{ conectado: boolean; email?: string | null }> {
  const url = obtenerUrlGcalAuth();
  if (!url) {
    const est = obtenerEstadoConexionGoogleCalendar();
    return { conectado: est.conectado, email: est.email };
  }

  try {
    const headers = await obtenerHeadersGcalAuth();
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ action: 'status' })
    });

    if (res.ok) {
      const data = await res.json();
      if (data?.connected) {
        backendDesconectadoEnSesion = false;
        escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, '1');
        if (data.email) {
          escribirLocalStorage(GCAL_HINT_STORAGE_KEY, data.email);
        }
        let tokenLocal = obtenerTokenSincrono();
        if (!tokenLocal) {
          tokenLocal = await obtenerTokenGoogleCalendar({ forzarBackend: true });
        } else {
          emitirCambioEstado();
        }
        if (tokenLocal && !leerLocalStorage(GCAL_HINT_STORAGE_KEY)) {
          void resolverYGuardarHint(tokenLocal);
        }
        return { conectado: Boolean(tokenLocal), email: data.email || leerLocalStorage(GCAL_HINT_STORAGE_KEY) };
      } else {
        backendDesconectadoEnSesion = true;
        escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, null);
        const tokenLocal = obtenerTokenSincrono();
        if (!tokenLocal) {
          limpiarTokenGoogleCalendar(false);
        }
        return { conectado: Boolean(tokenLocal), email: leerLocalStorage(GCAL_HINT_STORAGE_KEY) };
      }
    }
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[CalendarSync] Error al consultar estado en Edge Function:', err);
    }
  }

  const est = obtenerEstadoConexionGoogleCalendar();
  return { conectado: est.conectado, email: est.email };
}

/**
 * REQ-GCAL-BACKEND-02: Desconecta Google Calendar revocando credenciales tanto en backend
 * como en el almacenamiento local.
 */
export async function desconectarGoogleCalendar(): Promise<{ success: boolean; error?: string }> {
  limpiarTokenGoogleCalendar(true);

  const url = obtenerUrlGcalAuth();
  if (url) {
    try {
      const headers = await obtenerHeadersGcalAuth();
      await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'disconnect' })
      });
    } catch (err) {
      if (import.meta.env.DEV) {
        console.warn('[CalendarSync] Error al desconectar en backend:', err);
      }
    }
  }

  emitirCambioEstado();
  return { success: true };
}

/**
 * REQ-ELECTRON-COCKPIT-02: Determina si el entorno actual corresponde al widget nativo de escritorio de Electron.
 */
export function esWidgetElectron(): boolean {
  return typeof window !== 'undefined' && Boolean(window.IS_DESKTOP_WIDGET || window.desktopWidget?.isNative);
}

/**
 * REQ-GCAL-AUTH-01-FIX / REQ-GCAL-BACKEND-02: Renovación proactiva al volver a la pestaña activa.
 * Consulta silenciosamente al backend o renueva vía refresh_token sin popups.
 */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (esWidgetElectron()) return;
    if (document.visibilityState === 'visible') {
      const expRaw = leerLocalStorage(GCAL_EXPIRES_STORAGE_KEY);
      const exp = expRaw ? parseInt(expRaw, 10) : 0;
      const diezMinMs = 10 * 60 * 1000;
      if (!exp || Date.now() + diezMinMs >= exp) {
        void consultarEstadoGoogleCalendarBackend();
      }
    }
  });
}

// Lock single-flight para deduplicar refreshes concurrentes de token contra gcal-auth (REQ-CALENDARIO-12)
let promesaRefreshBackendEnCurso: Promise<string | null> | null = null;

/**
 * REQ-GCAL-BACKEND-02: Obtiene un Bearer access_token vigente.
 * Prioriza token en memoria/sessionStorage. Si ha vencido o expira en menos de 5 min,
 * solicita silenciosamente uno nuevo a la Edge Function usando el refresh_token persistido (CERO popups).
 */
export async function obtenerTokenGoogleCalendar(
  opciones?: { forzarBackend?: boolean; forceRefresh?: boolean }
): Promise<string | null> {
  const tokenLocal = opciones?.forceRefresh ? null : obtenerTokenSincrono();
  const expRaw = leerSessionStorage(GCAL_EXPIRES_STORAGE_KEY);
  const expStorage = expRaw ? parseInt(expRaw, 10) : 0;
  const cincoMinutosMs = 5 * 60 * 1000;

  // 1. Token válido en memoria/sessionStorage con más de 5 minutos de vigencia
  if (tokenLocal && (!expStorage || Date.now() + cincoMinutosMs < expStorage)) {
    return tokenLocal;
  }

  // 2. Intentar renovación silenciosa contra Edge Function con refresh_token si existe cuenta vinculada
  const url = obtenerUrlGcalAuth();
  const hintStorage = leerLocalStorage(GCAL_HINT_STORAGE_KEY);
  const backendVinculado = leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1';
  const esEntornoTest =
    import.meta.env.MODE === 'test' ||
    Boolean((import.meta.env as Record<string, unknown>).VITEST);
  const puedeConsultarBackend =
    Boolean(opciones?.forzarBackend) ||
    backendVinculado ||
    Boolean(tokenLocal) ||
    Boolean(hintStorage) ||
    Boolean(expStorage) ||
    (!esEntornoTest && !backendDesconectadoEnSesion);

  if (url && puedeConsultarBackend) {
    if (promesaRefreshBackendEnCurso) {
      const tokenCompartido = await promesaRefreshBackendEnCurso;
      if (tokenCompartido) return tokenCompartido;
    } else {
      const ejecutarRefreshBackend = async (): Promise<string | null> => {
        try {
          const headers = await obtenerHeadersGcalAuth();
          const res = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              action: 'token',
              ...(opciones?.forceRefresh ? { force_refresh: true } : {})
            })
          });

          if (res && res.ok) {
            const data = await res.json();
            if (data?.access_token) {
              backendDesconectadoEnSesion = false;
              escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, '1');
              const expiresIn = resolverExpiresInSegundos(data);
              setGoogleCalendarAccessToken(data.access_token, expiresIn);
              if (data.email) {
                escribirLocalStorage(GCAL_HINT_STORAGE_KEY, data.email);
              } else if (!hintStorage) {
                void resolverYGuardarHint(data.access_token);
              }
              return data.access_token;
            }
            if (data?.connected === false) {
              backendDesconectadoEnSesion = true;
              escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, null);
            }
          }
        } catch (err) {
          if (import.meta.env.DEV) {
            console.warn('[CalendarSync] Error al renovar token desde backend:', err);
          }
        }
        return null;
      };

      promesaRefreshBackendEnCurso = ejecutarRefreshBackend();
      try {
        const tokenBackend = await promesaRefreshBackendEnCurso;
        if (tokenBackend) return tokenBackend;
      } finally {
        promesaRefreshBackendEnCurso = null;
      }
    }
  }

  // 3. Fallback a provider_token de Supabase Auth
  try {
    const supabase = syncManager.getSupabaseClient();
    if (supabase?.auth && typeof supabase.auth.getSession === 'function') {
      const { data } = await supabase.auth.getSession();
      const sessionObj = data?.session as { provider_token?: string } | null;
      const providerToken = sessionObj?.provider_token;
      if (providerToken && typeof providerToken === 'string') {
        setGoogleCalendarAccessToken(providerToken, 3000);
        return providerToken;
      }
    }
  } catch {
    // Continuar sin token
  }

  if (tokenLocal) {
    return tokenLocal;
  }

  return null;
}

async function cargarScriptGIS(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    throw new Error('Entorno sin navegador para Google Identity Services');
  }
  if (window.google?.accounts?.oauth2) return;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Timeout al cargar Google Identity Services'));
    }, 4000);

    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
      existing.addEventListener('error', () => { clearTimeout(timer); reject(new Error('No se pudo cargar Google Identity Services')); }, { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => { clearTimeout(timer); resolve(); };
    script.onerror = () => { clearTimeout(timer); reject(new Error('No se pudo cargar Google Identity Services')); };
    document.head.appendChild(script);
  });
}

/**
 * REQ-GCAL-AUTH-01-FIX: Resuelve y persiste en localStorage el correo principal
 * de la cuenta Google autorizada (usado como `hint` en renovaciones silenciosas).
 */
async function resolverYGuardarHint(token: string): Promise<void> {
  try {
    const existente = leerLocalStorage(GCAL_HINT_STORAGE_KEY);
    if (existente && existente.trim()) return;
    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const data = await res.json();
      const email = String(data?.id || '').trim();
      if (email && email.includes('@')) {
        escribirLocalStorage(GCAL_HINT_STORAGE_KEY, email);
      }
    }
  } catch (err) {
    if (import.meta.env.DEV) {
      console.warn('[CalendarSync] No se pudo resolver hint de email:', err);
    }
  }
}

// Single-flight lock para colapsar múltiples llamadas concurrentes de renovación silenciosa
let promesaRenovacionEnCurso: Promise<{
  success: boolean;
  token?: string;
  requiereConfigClientId?: boolean;
  error?: string;
}> | null = null;

/**
 * REQ-GCAL-BACKEND-02: Inicia autorización OAuth2.
 * Si hay Edge Function disponible y llamada interactiva, utiliza `initCodeClient` para intercambiar
 * código por `refresh_token` permanente en Supabase (multi-dispositivo).
 * Si no hay Edge Function o en tests/fallback, utiliza `initTokenClient`.
 */
export async function autorizarGoogleCalendarOAuth(silencioso = false): Promise<{
  success: boolean;
  token?: string;
  requiereConfigClientId?: boolean;
  error?: string;
}> {
  if (esWidgetElectron()) {
    return {
      success: false,
      error: 'OAuth deshabilitado en widget de escritorio; sincronizar desde el portal web.'
    };
  }

  const clientId = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    return {
      success: false,
      requiereConfigClientId: true,
      error: 'Configura VITE_GOOGLE_CLIENT_ID en .env para habilitar OAuth automático con Google Calendar.'
    };
  }

  if (silencioso && promesaRenovacionEnCurso) {
    return promesaRenovacionEnCurso;
  }

  const ejecutarAuth = async () => {

    try {
      await cargarScriptGIS();
      const win = window;
      const gcalAuthUrl = obtenerUrlGcalAuth();

      // Camino 1: Edge Function + initCodeClient para OAuth offline persistente
      if (gcalAuthUrl && !silencioso && win.google?.accounts?.oauth2?.initCodeClient) {
        return await new Promise<{
          success: boolean;
          token?: string;
          requiereConfigClientId?: boolean;
          error?: string;
        }>((resolve) => {
          const expectedState = generateSafeUUID();
          const codeClient = win.google!.accounts!.oauth2!.initCodeClient!({
            client_id: clientId,
            scope: GCAL_SCOPE,
            ux_mode: 'popup',
            state: expectedState,
            callback: async (resp: GoogleCodeResponse) => {
              if (resp?.error || !resp?.code) {
                resolve({
                  success: false,
                  error: resp?.error_description || resp?.error || 'Autorización denegada por el usuario.'
                });
                return;
              }
              if (resp.state && resp.state !== expectedState) {
                resolve({
                  success: false,
                  error: 'Validación de seguridad OAuth (state) fallida. Intenta nuevamente.'
                });
                return;
              }

              try {
                const headers = await obtenerHeadersGcalAuth();
                const exchangeRes = await fetch(gcalAuthUrl, {
                  method: 'POST',
                  headers,
                  body: JSON.stringify({ action: 'exchange', code: resp.code })
                });

                if (!exchangeRes.ok) {
                  const errText = await exchangeRes.text().catch(() => '');
                  resolve({
                    success: false,
                    error: `Fallo al intercambiar código en backend: ${exchangeRes.status} ${errText.slice(0, 100)}`
                  });
                  return;
                }

                const data = await exchangeRes.json();
                if (data?.access_token) {
                  backendDesconectadoEnSesion = false;
                  escribirLocalStorage(GCAL_BACKEND_LINKED_KEY, '1');
                  const expiresIn = resolverExpiresInSegundos(data);
                  setGoogleCalendarAccessToken(data.access_token, expiresIn);
                  if (data.email) {
                    escribirLocalStorage(GCAL_HINT_STORAGE_KEY, data.email);
                  } else {
                    void resolverYGuardarHint(data.access_token);
                  }
                  emitirCambioEstado();
                  resolve({ success: true, token: data.access_token });
                } else {
                  resolve({
                    success: false,
                    error: data?.error || 'No se recibió access_token del backend.'
                  });
                }
              } catch (exchangeErr: unknown) {
                resolve({
                  success: false,
                  error: (exchangeErr as Error)?.message || 'Error de conexión al intercambiar código OAuth.'
                });
              }
            },
            error_callback: (err: GoogleAuthError) => {
              resolve({
                success: false,
                error: err?.message || 'Ventana de autorización Google cerrada o bloqueada.'
              });
            }
          });
          codeClient.requestCode();
        });
      }

      // Camino 2 (Fallback estándar o tests): initTokenClient
      if (!win.google?.accounts?.oauth2?.initTokenClient) {
        return {
          success: false,
          error: 'Google Identity Services no inicializó el cliente OAuth2.'
        };
      }

      const hint = leerLocalStorage(GCAL_HINT_STORAGE_KEY) || undefined;

      return await new Promise<{
        success: boolean;
        token?: string;
        requiereConfigClientId?: boolean;
        error?: string;
      }>((resolve) => {
        const tokenClient = win.google!.accounts!.oauth2!.initTokenClient!({
          client_id: clientId,
          scope: GCAL_SCOPE,
          ...(hint ? { hint } : {}),
          callback: (resp: GoogleTokenResponse) => {
            if (resp?.error || !resp?.access_token) {
              resolve({
                success: false,
                error: resp?.error_description || resp?.error || 'Autorización denegada por el usuario.'
              });
              return;
            }
            const expiresIn = Number(resp.expires_in) || 3500;
            setGoogleCalendarAccessToken(resp.access_token, expiresIn);
            void resolverYGuardarHint(resp.access_token);
            resolve({ success: true, token: resp.access_token });
          },
          error_callback: (err: GoogleAuthError) => {
            resolve({
              success: false,
              error: err?.message || 'Ventana de autorización Google cerrada o bloqueada.'
            });
          }
        });
        tokenClient.requestAccessToken({
          prompt: silencioso ? 'none' : 'consent',
          ...(hint ? { hint } : {})
        });
      });
    } catch (err: unknown) {
      return {
        success: false,
        error: (err as Error)?.message || 'Error al iniciar autorización OAuth con Google Calendar.'
      };
    }
  };

  if (silencioso) {
    promesaRenovacionEnCurso = ejecutarAuth().finally(() => {
      promesaRenovacionEnCurso = null;
    });
    return promesaRenovacionEnCurso;
  }

  return ejecutarAuth();
}

// ============================================================================
// MAPEO PERSISTENTE `actividadId <-> googleEventId` EN localStorage
// ============================================================================

export function obtenerMapaEventosGoogleCalendar(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(GCAL_EVENT_MAP_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function guardarMapaEventosGoogleCalendar(mapa: Record<string, string>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GCAL_EVENT_MAP_KEY, JSON.stringify(mapa));
    }
  } catch {
    // Ignorar error de almacenamiento
  }
}

/**
 * Obtiene el ID del evento de Google Calendar.
 * Prioriza estrictamente la columna canónica `id_evento_calendar` de la base de datos.
 * El mapa local en localStorage queda deprecado únicamente como fallback de lectura retrocompatible.
 */
export function obtenerGoogleEventId(actividad: AgendableCalendarInput): string | undefined {
  const act = actividad as unknown as EntidadAgendable;
  if (act.id_evento_calendar && String(act.id_evento_calendar).trim()) {
    return String(act.id_evento_calendar).trim();
  }
  const mapa = obtenerMapaEventosGoogleCalendar();
  if (act.id && mapa[act.id]) return mapa[act.id];
  if (act.codigo_legado && mapa[act.codigo_legado]) return mapa[act.codigo_legado];
  return undefined;
}

/**
 * Búsqueda estricta por identidad (UUID o columna `id_evento_calendar`) usada en CREATE
 * para evitar colisiones silenciosas con códigos legados reciclados en `pmo_gcal_event_map`
 * (REQ-UX-RECURRENCIA-07).
 */
function obtenerGoogleEventIdParaCreacion(actividad: AgendableCalendarInput): string | undefined {
  const act = actividad as unknown as EntidadAgendable;
  if (act.id_evento_calendar && String(act.id_evento_calendar).trim()) {
    return String(act.id_evento_calendar).trim();
  }
  const mapa = obtenerMapaEventosGoogleCalendar();
  if (act.id && mapa[act.id]) return mapa[act.id];
  if (!act.id && act.codigo_legado && mapa[act.codigo_legado]) return mapa[act.codigo_legado];
  return undefined;
}

export function guardarGoogleEventId(actividad: AgendableCalendarInput, eventId: string): void {
  if (!eventId) return;
  const act = actividad as unknown as EntidadAgendable;
  const mapa = obtenerMapaEventosGoogleCalendar();
  if (act.id) mapa[act.id] = eventId;
  if (act.codigo_legado) mapa[act.codigo_legado] = eventId;
  guardarMapaEventosGoogleCalendar(mapa);
}

export function eliminarGoogleEventId(actividad: AgendableCalendarInput): void {
  const act = actividad as unknown as EntidadAgendable;
  const mapa = obtenerMapaEventosGoogleCalendar();
  let changed = false;
  if (act.id && act.id in mapa) {
    delete mapa[act.id];
    changed = true;
  }
  if (act.codigo_legado && act.codigo_legado in mapa) {
    delete mapa[act.codigo_legado];
    changed = true;
  }
  if (changed) guardarMapaEventosGoogleCalendar(mapa);
}

async function persistirEventIdEnDexie(actividad: AgendableCalendarInput, eventId: string | null): Promise<void> {
  const act = actividad as unknown as EntidadAgendable;
  const actividadId = act?.id;
  if (!actividadId) return;
  try {
    const eid = eventId ?? undefined;
    const now = new Date().toISOString();
    const tipo = resolverTipoEntidadCalendar(act);

    if (tipo === 'GASTO' && db.gastos && typeof db.gastos.update === 'function') {
      await db.gastos.update(actividadId, {
        id_evento_calendar: eid,
        agendado_calendar: eventId ? 'Sí' : 'No',
        updated_at: now,
        sync_status: 'pending'
      } as unknown as Partial<GastoRecord>);
    } else if (tipo === 'INGRESO' && db.ingresos && typeof db.ingresos.update === 'function') {
      await db.ingresos.update(actividadId, {
        id_evento_calendar: eid,
        agendado_calendar: eventId ? 'Sí' : 'No',
        updated_at: now,
        sync_status: 'pending'
      } as unknown as Partial<IngresoRecord>);
    } else if (tipo === 'CUOTA' && db.cuotas && typeof db.cuotas.update === 'function') {
      await db.cuotas.update(actividadId, {
        id_evento_calendar: eid,
        updated_at: now,
        sync_status: 'pending'
      });
    } else if (tipo === 'HITO' && db.hitos_wbs && typeof db.hitos_wbs.update === 'function') {
      await db.hitos_wbs.update(actividadId, {
        id_evento_calendar: eid,
        agendado_calendar: eventId ? 'Sí' : 'No',
        updated_at: now,
        sync_status: 'pending'
      });
    } else if (tipo === 'TAREA' && db.tareas && typeof db.tareas.update === 'function') {
      await db.tareas.update(actividadId, {
        id_evento_calendar: eid,
        agendado_calendar: eventId ? 'Sí' : 'No',
        updated_at: now,
        sync_status: 'pending'
      });
    } else if (db.actividades_personales && typeof db.actividades_personales.update === 'function') {
      await db.actividades_personales.update(actividadId, {
        id_evento_calendar: eid,
        updated_at: now,
        sync_status: 'pending'
      });
    }
  } catch {
    // Tolerar entorno de test donde IndexedDB no está disponible
  }
}

function construirResultadoAuthRequerida(
  actividad: AgendableCalendarInput,
  rrule: string | null,
  eventoV3: EventoGoogleCalendarV3
): ResultadoCalendarSync {
  const act = actividad as unknown as EntidadAgendable;
  const tieneClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  return {
    success: false,
    requiereAuth: true,
    requiereConfigClientId: !tieneClientId,
    mode: 'AUTH_REQUIRED',
    rrule,
    eventoV3,
    googleCalendarUrl: construirUrlGoogleCalendar(act as unknown as ActividadRecurrenciaInput),
    icsContent: generarArchivoICS(act as unknown as ActividadRecurrenciaInput),
    message: tieneClientId
      ? 'Conecta tu cuenta Google Calendar para sincronizar automáticamente'
      : 'Google Calendar no configurado en este entorno (falta VITE_GOOGLE_CLIENT_ID)',
    error: !tieneClientId ? 'Falta configurar VITE_GOOGLE_CLIENT_ID en variables de entorno' : undefined
  };
}

// ============================================================================
// OPERACIONES REALES CONTRA GOOGLE CALENDAR REST API V3 (ROUTER DINÁMICO)
// ============================================================================

/**
 * REQ-FIX-CALENDARIO-GCAL-01: Enrutamiento determinista unificado hacia `'primary'`.
 * Garantiza visibilidad inmediata de todas las entidades (Actividades puntuales/vinculadas a metas,
 * Hábitos, Tareas, Gastos, Ingresos y Cuotas) en el calendario principal de Google Calendar,
 * paridad exacta entre CREATE/UPDATE/DELETE y deduplicación consistente vía `pmoId`.
 */
export async function obtenerIdCalendarioParaEntidad(
  _entidad: AgendableCalendarInput,
  _token: string
): Promise<string> {
  return 'primary';
}

/**
 * CREATE: Crea un evento puntual o serie recurrente (RRULE RFC-5545) en Google Calendar API v3.
 * Blindado contra duplicados mediante lock single-flight por `${tipoEntidad}:${id}` y verificación
 * previa de `id_evento_calendar` en objeto, localStorage y Dexie (REQ-FIX-CALENDARIO-GCAL-02).
 */
export async function sincronizarCreacionCalendar(
  actividad: AgendableCalendarInput
): Promise<ResultadoCalendarSync> {
  const act = actividad as unknown as EntidadAgendable;
  const agendadoVal = act.agendado_calendar || act.agendado_en_calendar;
  if (agendadoVal !== 'Sí') {
    return { success: true, mode: 'SKIPPED' };
  }

  const claveLock = resolverClaveSingleFlight(actividad);
  if (claveLock) {
    const enVuelo = operacionesCalendarEnVuelo.get(claveLock);
    if (enVuelo) {
      return enVuelo;
    }
  }

  const ejecutarCreacion = async (): Promise<ResultadoCalendarSync> => {
    const existingEventId =
      obtenerGoogleEventIdParaCreacion(actividad) || (await leerEventIdDesdeDexie(actividad));
    if (existingEventId) {
      return ejecutarActualizacionSinLock(
        { ...act, id_evento_calendar: existingEventId },
        existingEventId
      );
    }

    const recInput = actividad as unknown as ActividadRecurrenciaInput;
    const eventoV3 = construirEventoGoogleCalendarV3(recInput);
    const rrule = construirRRuleRFC5545(recInput);
    const googleCalendarUrl = construirUrlGoogleCalendar(recInput);
    const icsContent = generarArchivoICS(recInput);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        success: false,
        mode: 'OFFLINE',
        rrule,
        eventoV3,
        googleCalendarUrl,
        icsContent,
        error: 'Dispositivo sin conexión a internet'
      };
    }

    const token = await obtenerTokenGoogleCalendar();
    if (!token) {
      return construirResultadoAuthRequerida(actividad, rrule, eventoV3);
    }

    const calendarId = await obtenerIdCalendarioParaEntidad(actividad, token);
    const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

    try {
      let tokenActivo = token;
      const ejecutarPost = (bearer: string) =>
        fetch(eventsUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(eventoV3)
        });

      let response = await ejecutarPost(tokenActivo);

      // Si el access_token caducó (401) y existe vínculo persistido en backend, reintentar 1 vez con renovación forzada
      if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
        limpiarTokenGoogleCalendar(false);
        const tokenRenovado = await obtenerTokenGoogleCalendar({
          forzarBackend: true,
          forceRefresh: true
        });
        if (tokenRenovado && tokenRenovado !== tokenActivo) {
          tokenActivo = tokenRenovado;
          response = await ejecutarPost(tokenActivo);
        }
      }

      if (response.status === 401 || response.status === 403) {
        limpiarTokenGoogleCalendar(false);
        if (import.meta.env.DEV) {
          console.warn(`[CalendarSync] HTTP ${response.status} al crear evento en Google Calendar; sesión expirada o revocada.`);
        }
        return {
          ...construirResultadoAuthRequerida(actividad, rrule, eventoV3),
          error: 'Sesión de Google Calendar expirada o sin permisos. Vuelve a conectar.'
        };
      }

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        if (import.meta.env.DEV) {
          console.warn(`[CalendarSync] HTTP ${response.status} al crear evento en Google Calendar:`, errBody.slice(0, 200));
        }
        return {
          success: false,
          mode: 'API_V3',
          rrule,
          eventoV3,
          googleCalendarUrl,
          icsContent,
          error: `Google Calendar HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
        };
      }

      const data = await response.json();
      const eventId = String(data?.id || '').trim();
      if (eventId) {
        guardarGoogleEventId(actividad, eventId);
        await persistirEventIdEnDexie(actividad, eventId);
      }

      return {
        success: true,
        mode: 'API_V3',
        eventId: eventId || undefined,
        rrule,
        eventoV3,
        googleCalendarUrl,
        icsContent,
        message: 'Sincronizado en Google Calendar'
      };
    } catch (err: unknown) {
      return {
        success: false,
        mode: 'API_V3',
        rrule,
        eventoV3,
        googleCalendarUrl,
        icsContent,
        error: err instanceof Error ? err.message : String(err || 'Error de red al crear evento en Google Calendar')
      };
    }
  };

  const promesa = ejecutarCreacion();
  if (claveLock) {
    operacionesCalendarEnVuelo.set(claveLock, promesa);
    try {
      return await promesa;
    } finally {
      if (operacionesCalendarEnVuelo.get(claveLock) === promesa) {
        operacionesCalendarEnVuelo.delete(claveLock);
      }
    }
  }
  return promesa;
}

async function ejecutarActualizacionSinLock(
  actividad: AgendableCalendarInput,
  eventId: string
): Promise<ResultadoCalendarSync> {
  const recInput = actividad as unknown as ActividadRecurrenciaInput;
  const eventoV3 = construirEventoGoogleCalendarV3(recInput);
  const rrule = construirRRuleRFC5545(recInput);
  const googleCalendarUrl = construirUrlGoogleCalendar(recInput);
  const icsContent = generarArchivoICS(recInput);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      success: false,
      mode: 'OFFLINE',
      eventId,
      rrule,
      eventoV3,
      googleCalendarUrl,
      icsContent,
      error: 'Dispositivo sin conexión a internet'
    };
  }

  const token = await obtenerTokenGoogleCalendar();
  if (!token) {
    return construirResultadoAuthRequerida(actividad, rrule, eventoV3);
  }

  const calendarId = await obtenerIdCalendarioParaEntidad(actividad, token);
  const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

  try {
    let tokenActivo = token;
    const ejecutarPatch = (bearer: string) =>
      fetch(`${eventsUrl}/${encodeURIComponent(eventId)}`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(eventoV3)
      });

    let response = await ejecutarPatch(tokenActivo);

    if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
      limpiarTokenGoogleCalendar(false);
      const tokenRenovado = await obtenerTokenGoogleCalendar({
        forzarBackend: true,
        forceRefresh: true
      });
      if (tokenRenovado && tokenRenovado !== tokenActivo) {
        tokenActivo = tokenRenovado;
        response = await ejecutarPatch(tokenActivo);
      }
    }

    if (response.status === 401 || response.status === 403) {
      limpiarTokenGoogleCalendar(false);
      if (import.meta.env.DEV) {
        console.warn(`[CalendarSync] HTTP ${response.status} al actualizar evento en Google Calendar; sesión expirada o revocada.`);
      }
      return {
        ...construirResultadoAuthRequerida(actividad, rrule, eventoV3),
        error: 'Sesión de Google Calendar expirada o sin permisos. Vuelve a conectar.'
      };
    }

    if (response.status === 404 || response.status === 410) {
      // Limpiar defensivamente posibles clones en subcalendarios legacy cacheados antes de recrear en primary
      await limpiarEventoEnSubcalendariosLegacy(eventId, tokenActivo);
      eliminarGoogleEventId(actividad);
      await persistirEventIdEnDexie(actividad, null);
      const actSinId: EntidadAgendable = {
        ...(actividad as unknown as EntidadAgendable),
        id_evento_calendar: undefined
      };
      const postRes = await fetch(eventsUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenActivo}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(eventoV3)
      });
      if (!postRes.ok) {
        const errBody = await postRes.text().catch(() => '');
        return {
          success: false,
          mode: 'API_V3',
          rrule,
          eventoV3,
          googleCalendarUrl,
          icsContent,
          error: `Google Calendar HTTP ${postRes.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
        };
      }
      const postData = await postRes.json();
      const newEventId = String(postData?.id || '').trim();
      if (newEventId) {
        guardarGoogleEventId(actSinId, newEventId);
        await persistirEventIdEnDexie(actSinId, newEventId);
      }
      return {
        success: true,
        mode: 'API_V3',
        eventId: newEventId || undefined,
        rrule,
        eventoV3,
        googleCalendarUrl,
        icsContent,
        message: 'Sincronizado en Google Calendar'
      };
    }

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        success: false,
        mode: 'API_V3',
        eventId,
        rrule,
        eventoV3,
        googleCalendarUrl,
        icsContent,
        error: `Google Calendar HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
      };
    }

    const data = await response.json();
    const returnedId = String(data?.id || eventId);
    guardarGoogleEventId(actividad, returnedId);

    return {
      success: true,
      mode: 'API_V3',
      eventId: returnedId,
      rrule,
      eventoV3,
      googleCalendarUrl,
      icsContent,
      message: 'Actualizado en Google Calendar'
    };
  } catch (err: unknown) {
    return {
      success: false,
      mode: 'API_V3',
      eventId,
      rrule,
      eventoV3,
      googleCalendarUrl,
      icsContent,
      error: err instanceof Error ? err.message : String(err || 'Error de red al actualizar Google Calendar')
    };
  }
}

/**
 * UPDATE: Actualiza un evento existente en Google Calendar (`PATCH /events/{eventId}`) o lo crea si no existía.
 * Espera operaciones en vuelo del mismo `${tipoEntidad}:${id}` para evitar duplicados por race condition.
 */
export async function sincronizarActualizacionCalendar(
  actividad: AgendableCalendarInput
): Promise<ResultadoCalendarSync> {
  const act = actividad as unknown as EntidadAgendable;
  const claveLock = resolverClaveSingleFlight(actividad);
  if (claveLock) {
    const enVuelo = operacionesCalendarEnVuelo.get(claveLock);
    if (enVuelo) {
      await enVuelo.catch(() => undefined);
    }
  }

  const eventId = obtenerGoogleEventId(actividad) || (await leerEventIdDesdeDexie(actividad));
  const agendadoVal = act.agendado_calendar || act.agendado_en_calendar;

  if (agendadoVal !== 'Sí') {
    if (eventId) {
      return sincronizarEliminacionCalendar(actividad, 'ALL');
    }
    return { success: true, mode: 'SKIPPED' };
  }

  if (!eventId) {
    return sincronizarCreacionCalendar(actividad);
  }

  const promesa = ejecutarActualizacionSinLock(actividad, eventId);
  if (claveLock) {
    operacionesCalendarEnVuelo.set(claveLock, promesa);
    try {
      return await promesa;
    } finally {
      if (operacionesCalendarEnVuelo.get(claveLock) === promesa) {
        operacionesCalendarEnVuelo.delete(claveLock);
      }
    }
  }
  return promesa;
}

/**
 * DELETE: Elimina la serie completa (`DELETE`) o excluye una ocurrencia (`SINGLE` -> `PATCH` con `EXDATE`),
 * o recorta la serie (`FUTURE` -> `PATCH` con `UNTIL`).
 */
export async function sincronizarEliminacionCalendar(
  actividad: AgendableCalendarInput,
  alcance: AlcanceRecurrencia | string = 'ALL',
  fechaReferencia?: string
): Promise<ResultadoCalendarSync> {
  const eventId = obtenerGoogleEventId(actividad);
  if (!eventId) {
    eliminarGoogleEventId(actividad);
    return { success: true, mode: 'SKIPPED' };
  }

  const alcanceNorm = String(alcance || 'ALL').toUpperCase();

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      success: false,
      mode: 'OFFLINE',
      eventId,
      error: 'Dispositivo sin conexión a internet'
    };
  }

  let token = await obtenerTokenGoogleCalendar();
  if (!token) {
    const recInput = actividad as unknown as ActividadRecurrenciaInput;
    const eventoFallback = construirEventoGoogleCalendarV3(recInput);
    return {
      ...construirResultadoAuthRequerida(recInput, construirRRuleRFC5545(recInput), eventoFallback),
      eventId
    };
  }

  const calendarId = await obtenerIdCalendarioParaEntidad(actividad, token);
  const eventsUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;

  // Eliminación de una única instancia ('SINGLE'): actualizar recurrence con EXDATE
  if (alcanceNorm === 'SINGLE') {
    const act = actividad as unknown as EntidadAgendable;
    const fechaExc = normalizarFechaIso(fechaReferencia || (typeof act.fecha_programada === 'string' ? act.fecha_programada : undefined));
    const prevExcepciones = Array.isArray(act.excepciones_fechas) ? [...act.excepciones_fechas] : [];
    if (fechaExc && !prevExcepciones.some((f) => normalizarFechaIso(f) === fechaExc)) {
      prevExcepciones.push(fechaExc);
    }

    const actConExcepcion = {
      ...act,
      excepciones_fechas: prevExcepciones
    } as unknown as ActividadRecurrenciaInput;
    const eventoConExdate = construirEventoGoogleCalendarV3(actConExcepcion);
    const rrule = construirRRuleRFC5545(actConExcepcion);

    try {
      const ejecutarPatchSingle = (bearer: string) =>
        fetch(`${eventsUrl}/${encodeURIComponent(eventId)}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ recurrence: eventoConExdate.recurrence || [] })
        });

      let response = await ejecutarPatchSingle(token);
      if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
        limpiarTokenGoogleCalendar(false);
        const tokenRenovado = await obtenerTokenGoogleCalendar({
          forzarBackend: true,
          forceRefresh: true
        });
        if (tokenRenovado && tokenRenovado !== token) {
          token = tokenRenovado;
          response = await ejecutarPatchSingle(token);
        }
      }

      if (response.status === 401 || response.status === 403) {
        limpiarTokenGoogleCalendar();
        return {
          ...construirResultadoAuthRequerida(actConExcepcion, rrule, eventoConExdate),
          eventId,
          error: 'Sesión de Google Calendar expirada o sin permisos. Vuelve a conectar.'
        };
      }

      if (response.status === 410 || response.status === 404) {
        eliminarGoogleEventId(actividad);
        await persistirEventIdEnDexie(actividad, null);
        return { success: true, mode: 'API_V3', eventId };
      }

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        return {
          success: false,
          mode: 'API_V3',
          eventId,
          rrule,
          eventoV3: eventoConExdate,
          error: `Google Calendar HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
        };
      }

      return {
        success: true,
        mode: 'API_V3',
        eventId,
        rrule,
        eventoV3: eventoConExdate,
        message: 'Ocurrencia excluida en Google Calendar'
      };
    } catch (err: unknown) {
      return {
        success: false,
        mode: 'API_V3',
        eventId,
        error: err instanceof Error ? err.message : String(err || 'Error de red al excluir ocurrencia en Google Calendar')
      };
    }
  }

  // Corte de serie desde fechaReferencia ('FUTURE'): actualizar COUNT o UNTIL en Google Calendar
  if (alcanceNorm === 'FUTURE') {
    const act = actividad as unknown as EntidadAgendable;
    const tieneCount =
      extraerCountDeRegla(typeof act.regla_repeticion === 'string' ? act.regla_repeticion : undefined) !== null;
    let fechaFinCorte = tieneCount
      ? ''
      : normalizarFechaIso(typeof act.fecha_fin === 'string' ? act.fecha_fin : undefined);
    const fRefNorm = normalizarFechaIso(fechaReferencia || formatFechaIsoLocal());
    if (!tieneCount && !fechaFinCorte && fRefNorm) {
      const dAnterior = new Date(`${fRefNorm}T12:00:00`);
      dAnterior.setDate(dAnterior.getDate() - 1);
      fechaFinCorte = formatFechaIsoLocal(dAnterior);
    }

    const actRecortada = {
      ...act,
      fecha_fin: tieneCount ? undefined : (fechaFinCorte || undefined)
    } as unknown as ActividadRecurrenciaInput;
    const eventoRecortado = construirEventoGoogleCalendarV3(actRecortada);
    const rrule = construirRRuleRFC5545(actRecortada);

    try {
      let tokenActivo = token;
      const ejecutarPatchFuture = (bearer: string) =>
        fetch(`${eventsUrl}/${encodeURIComponent(eventId)}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ recurrence: eventoRecortado.recurrence || [] })
        });

      let response = await ejecutarPatchFuture(tokenActivo);
      if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
        limpiarTokenGoogleCalendar(false);
        const tokenRenovado = await obtenerTokenGoogleCalendar({
          forzarBackend: true,
          forceRefresh: true
        });
        if (tokenRenovado && tokenRenovado !== tokenActivo) {
          tokenActivo = tokenRenovado;
          response = await ejecutarPatchFuture(tokenActivo);
        }
      }

      if (response.status === 401 || response.status === 403) {
        limpiarTokenGoogleCalendar();
        return {
          ...construirResultadoAuthRequerida(actRecortada, rrule, eventoRecortado),
          eventId
        };
      }

      if (!response.ok && response.status !== 410 && response.status !== 404) {
        return {
          success: false,
          mode: 'API_V3',
          eventId,
          error: `Google Calendar HTTP ${response.status}`
        };
      }

      return {
        success: true,
        mode: 'API_V3',
        eventId,
        rrule,
        eventoV3: eventoRecortado,
        message: 'Serie recortada en Google Calendar'
      };
    } catch (err: unknown) {
      return {
        success: false,
        mode: 'API_V3',
        eventId,
        error: err instanceof Error ? err.message : String(err || 'Error de red al recortar serie en Google Calendar')
      };
    }
  }

  // Eliminación total de evento o serie ('ALL')
  try {
    const ejecutarDeleteAll = (bearer: string) =>
      fetch(`${eventsUrl}/${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${bearer}`
        }
      });

    let response = await ejecutarDeleteAll(token);
    if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
      limpiarTokenGoogleCalendar(false);
      const tokenRenovado = await obtenerTokenGoogleCalendar({
        forzarBackend: true,
        forceRefresh: true
      });
      if (tokenRenovado && tokenRenovado !== token) {
        token = tokenRenovado;
        response = await ejecutarDeleteAll(token);
      }
    }

    if (response.status === 401 || response.status === 403) {
      limpiarTokenGoogleCalendar();
      const recInput = actividad as unknown as ActividadRecurrenciaInput;
      const eventoFallback = construirEventoGoogleCalendarV3(recInput);
      return {
        ...construirResultadoAuthRequerida(recInput, construirRRuleRFC5545(recInput), eventoFallback),
        eventId,
        error: 'Sesión de Google Calendar expirada o sin permisos. Vuelve a conectar.'
      };
    }

    // 200, 204, 404 Not Found o 410 Gone se consideran eliminación exitosa
    if (response.ok || response.status === 204 || response.status === 410 || response.status === 404) {
      eliminarGoogleEventId(actividad);
      await persistirEventIdEnDexie(actividad, null);
      return {
        success: true,
        mode: 'API_V3',
        eventId,
        message: 'Eliminado de Google Calendar'
      };
    }

    const errBody = await response.text().catch(() => '');
    return {
      success: false,
      mode: 'API_V3',
      eventId,
      error: `Google Calendar HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`
    };
  } catch (err: unknown) {
    return {
      success: false,
      mode: 'API_V3',
      eventId,
      error: err instanceof Error ? err.message : String(err || 'Error de red al eliminar de Google Calendar')
    };
  }
}

/**
 * Facade unificado para despachar CREATE / UPDATE / DELETE hacia Google Calendar API v3.
 */
export async function sincronizarActividadCalendar(
  actividad: AgendableCalendarInput,
  accion: 'UPSERT' | 'DELETE',
  opcionesAlcance?: OpcionesAlcanceCalendar
): Promise<ResultadoCalendarSync> {
  if (accion === 'DELETE') {
    return sincronizarEliminacionCalendar(actividad, opcionesAlcance?.alcance || 'ALL', opcionesAlcance?.fechaRef);
  }
  // REQ-FEAT-GCAL-SYNC-BIDIRECCIONAL-01 (Brecha 1A): búsqueda estricta por UUID/id_evento_calendar
  // para evitar colisión con correlativos reciclados en pmo_gcal_event_map en Tareas, Gastos e Ingresos.
  const existente = obtenerGoogleEventIdParaCreacion(actividad);
  if (existente) {
    return sincronizarActualizacionCalendar(actividad);
  }
  return sincronizarCreacionCalendar(actividad);
}

/**
 * Facade polimórfico universal para despachar Tareas hacia Google Calendar API v3.
 */
export async function sincronizarTareaCalendar(
  tarea: AgendableCalendarInput,
  accion: 'UPSERT' | 'DELETE' = 'UPSERT',
  opcionesAlcance?: OpcionesAlcanceCalendar
): Promise<ResultadoCalendarSync> {
  return sincronizarActividadCalendar(tarea, accion, opcionesAlcance);
}

/**
 * Facade polimórfico opcional para despachar Hitos / Entregables WBS hacia Google Calendar
 * como eventos de día completo (REQ-PORTAFOLIO-08).
 */
export async function sincronizarHitoCalendar(
  hito: HitoWbsRecord,
  accion: 'UPSERT' | 'DELETE' = 'UPSERT'
): Promise<ResultadoCalendarSync> {
  try {
    const fechaLimite = String(hito.fecha_limite || hito.fecha_limite_plan || '')
      .trim()
      .slice(0, 10);
    if (!fechaLimite && accion === 'UPSERT') {
      return { success: false, mode: 'SKIPPED', message: 'Hito sin fecha límite válida' };
    }
    const agendado = hito.agendado_calendar === 'No' ? 'No' : 'Sí';
    const tituloEvento = `[Hito ${hito.codigo_legado}] ${hito.nombre_elemento || hito.nombre_hito || 'Entregable WBS'}`;
    return await sincronizarActividadCalendar(
      {
        ...hito,
        tipo_entidad: 'HITO',
        tipo_compromiso: 'PUNTUAL',
        frecuencia_ciclo: 'NINGUNA',
        nombre: tituloEvento,
        fecha_programada: fechaLimite,
        hora_inicio: '',
        allDay: true,
        agendado_calendar: agendado,
        notas_impedimentos: hito.criterio_dod || ''
      },
      accion
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Error al sincronizar hito con Google Calendar';
    return { success: false, mode: 'OFFLINE', error: msg };
  }
}

/**
 * Facade polimórfico universal para despachar Gastos hacia Google Calendar API v3.
 */
export async function sincronizarGastoCalendar(
  gasto: (Record<string, unknown> & { id?: string; agendar_calendar?: boolean; agendado_calendar?: string; nombre?: string; descripcion_gasto?: string; fecha_programada?: string; fecha_gasto?: string; hora_inicio?: string; duracion_horas?: number }) | GastoRecord,
  accion: 'UPSERT' | 'DELETE' = 'UPSERT'
): Promise<ResultadoCalendarSync> {
  const gRec = gasto as Record<string, unknown>;
  const agendado = gRec.agendar_calendar !== false && gRec.agendado_calendar !== 'No' ? 'Sí' : 'No';
  const horaGasto = String(gRec.hora_inicio || gRec.hora || '09:00');
  const durGasto = Number(gRec.duracion_horas) > 0 ? Number(gRec.duracion_horas) : 0.5;
  return sincronizarActividadCalendar(
    {
      ...gRec,
      tipo_entidad: 'GASTO',
      tipo_compromiso: 'PUNTUAL',
      frecuencia_ciclo: 'NINGUNA',
      nombre: String(gRec.nombre || gRec.descripcion_gasto || ''),
      fecha_programada: String(gRec.fecha_programada || gRec.fecha_gasto || ''),
      hora_inicio: horaGasto,
      duracion_horas: durGasto,
      agendado_calendar: agendado
    },
    accion
  );
}

/**
 * Facade polimórfico universal para despachar Ingresos hacia Google Calendar API v3.
 */
export async function sincronizarIngresoCalendar(
  ingreso: (Record<string, unknown> & { id?: string; agendar_calendar?: boolean; agendado_calendar?: string; nombre?: string; descripcion_ingreso?: string; fecha_programada?: string; fecha_ingreso?: string; hora_inicio?: string; duracion_horas?: number }) | IngresoRecord,
  accion: 'UPSERT' | 'DELETE' = 'UPSERT'
): Promise<ResultadoCalendarSync> {
  const iRec = ingreso as Record<string, unknown>;
  const agendado = iRec.agendar_calendar !== false && iRec.agendado_calendar !== 'No' ? 'Sí' : 'No';
  const horaIngreso = String(iRec.hora_inicio || iRec.hora || '09:00');
  const durIngreso = Number(iRec.duracion_horas) > 0 ? Number(iRec.duracion_horas) : 0.5;
  return sincronizarActividadCalendar(
    {
      ...iRec,
      tipo_entidad: 'INGRESO',
      tipo_compromiso: 'PUNTUAL',
      frecuencia_ciclo: 'NINGUNA',
      nombre: String(iRec.nombre || iRec.descripcion_ingreso || ''),
      fecha_programada: String(iRec.fecha_programada || iRec.fecha_ingreso || ''),
      hora_inicio: horaIngreso,
      duracion_horas: durIngreso,
      agendado_calendar: agendado
    },
    accion
  );
}

/**
 * Facade polimórfico universal para despachar Cuotas Financieras hacia Google Calendar API v3
 * (REQ-FIX-SYNC-3WAY-01).
 */
export async function sincronizarCuotaCalendar(
  cuota:
    | CuotaRecord
    | (Record<string, unknown> & {
        id?: string;
        codigo_legado?: string;
        entidad_financiera?: string;
        numero_cuota?: number;
        total_cuotas?: number;
        monto_cuota?: number;
        moneda?: string;
        fecha_vencimiento?: string;
        id_evento_calendar?: string;
      }),
  accion: 'UPSERT' | 'DELETE' = 'UPSERT'
): Promise<ResultadoCalendarSync> {
  const cRec = cuota as unknown as Record<string, unknown>;
  const entidad = String(cRec.entidad_financiera || 'Crédito').trim();
  const num = Number(cRec.numero_cuota) || 1;
  const total = Number(cRec.total_cuotas) || 1;
  const monto = Number(cRec.monto_cuota) || 0;
  const moneda = String(cRec.moneda || 'PEN');
  const tituloCuota = `Vencimiento Cuota ${num}/${total} - ${entidad}`;
  const notasCuota = monto > 0 ? `Monto: ${moneda} ${monto.toFixed(2)}` : undefined;

  return sincronizarActividadCalendar(
    {
      ...cRec,
      tipo_entidad: 'CUOTA',
      tipo_compromiso: 'PUNTUAL',
      frecuencia_ciclo: 'NINGUNA',
      categoria_vida: 'Finanzas',
      nombre_actividad: tituloCuota,
      nombre: tituloCuota,
      fecha_programada: String(cRec.fecha_vencimiento || cRec.fecha_programada || ''),
      hora_inicio: '09:00',
      duracion_horas: 0.5,
      notas_checklist: notasCuota,
      agendado_calendar: 'Sí'
    },
    accion
  );
}

/**
 * Abre la plantilla estándar de Google Calendar con fecha, hora, zona America/Lima y RRULE precargados.
 */
export function abrirGoogleCalendarActividad(actividad: ActividadRecurrenciaInput): string {
  const url = construirUrlGoogleCalendar(actividad);
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return url;
}

/**
 * Descarga un evento RFC-5545 (.ics) listo para importar en Google Calendar / Apple Calendar / Outlook.
 */
export function descargarICSActividad(actividad: ActividadRecurrenciaInput): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const ics = generarArchivoICS(actividad);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = `${(actividad.codigo_legado || 'actividad').toLowerCase()}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(blobUrl);
}

// ============================================================================
// LECTURA DE EVENTOS EXTERNOS GOOGLE CALENDAR (REQ-FEAT-CAL-03)
// ============================================================================

export interface GoogleCalendarApiEventItem {
  id?: string;
  etag?: string;
  updated?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end?: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  extendedProperties?: {
    private?: Record<string, string>;
    shared?: Record<string, string>;
  };
}

export interface GoogleCalendarExternalEvent {
  id: string;
  etag?: string;
  updated?: string;
  summary: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  fecha: string; // YYYY-MM-DD local
  horaInicio?: string; // HH:mm local
  horaFin?: string; // HH:mm local
  duracionMinutos?: number;
  allDay: boolean;
  status?: string;
}

export type EventoExternoGCalNormalizado = GoogleCalendarExternalEvent;

function formatearFechaHoraLocalDesdeDate(d: Date): { fecha: string; hora: string } {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return {
    fecha: `${y}-${m}-${day}`,
    hora: `${h}:${min}`
  };
}

/**
 * Normaliza y deduplica eventos crudos de Google Calendar API v3:
 * - Excluye eventos cancelados (`status === 'cancelled'`).
 * - Excluye eventos que ya pertenecen a MiPortalWeb (`extendedProperties.private.pmoId`).
 * - Normaliza eventos `dateTime` (a fecha/hora local) y eventos `allDay` (`start.date`).
 */
export function normalizarEventosExternosGoogleCalendar(
  items: GoogleCalendarApiEventItem[]
): GoogleCalendarExternalEvent[] {
  const resultado: GoogleCalendarExternalEvent[] = [];

  for (const item of items) {
    if (!item || !item.id || !item.start) continue;
    if (item.status === 'cancelled') continue;

    // Deduplicación estricta contra entidades gestionadas por MiPortalWeb
    const pmoId = item.extendedProperties?.private?.pmoId;
    if (pmoId && String(pmoId).trim() !== '') continue;

    const summary = (item.summary || 'Evento sin título').trim();

    if (item.start.dateTime) {
      const dInicio = new Date(item.start.dateTime);
      if (isNaN(dInicio.getTime())) continue;
      const inicioLocal = formatearFechaHoraLocalDesdeDate(dInicio);

      let duracionMinutos = 60;
      let horaFin: string | undefined;

      if (item.end?.dateTime) {
        const dFin = new Date(item.end.dateTime);
        if (!isNaN(dFin.getTime())) {
          const diffMin = Math.round((dFin.getTime() - dInicio.getTime()) / 60000);
          duracionMinutos = Math.max(15, diffMin > 0 ? diffMin : 60);
          horaFin = formatearFechaHoraLocalDesdeDate(dFin).hora;
        }
      }

      if (!horaFin) {
        const dFinFallback = new Date(dInicio.getTime() + duracionMinutos * 60000);
        horaFin = formatearFechaHoraLocalDesdeDate(dFinFallback).hora;
      }

      resultado.push({
        id: item.id,
        etag: item.etag,
        updated: item.updated,
        summary,
        description: item.description,
        location: item.location,
        htmlLink: item.htmlLink,
        hangoutLink: item.hangoutLink,
        fecha: inicioLocal.fecha,
        horaInicio: inicioLocal.hora,
        horaFin,
        duracionMinutos,
        allDay: false,
        status: item.status
      });
    } else if (item.start.date) {
      const fechaSolo = String(item.start.date).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaSolo)) continue;

      resultado.push({
        id: item.id,
        etag: item.etag,
        updated: item.updated,
        summary,
        description: item.description,
        location: item.location,
        htmlLink: item.htmlLink,
        hangoutLink: item.hangoutLink,
        fecha: fechaSolo,
        allDay: true,
        status: item.status
      });
    }
  }

  return resultado;
}

/**
 * Consulta eventos externos de Google Calendar (`primary`) dentro del rango visible
 * sin disparar popups intrusivos de login. Degrada silenciosamente a `[]` si está
 * offline o sin token activo.
 */
export async function listarEventosExternosGoogleCalendar(
  fechaInicioIso: string,
  fechaFinIso: string,
  signal?: AbortSignal
): Promise<GoogleCalendarExternalEvent[]> {
  if (!fechaInicioIso || !fechaFinIso) return [];
  if (signal?.aborted) return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];

  try {
    let token = await obtenerTokenGoogleCalendar();
    if (!token || signal?.aborted) return [];

    const timeMinDate = new Date(`${fechaInicioIso}T00:00:00`);
    const timeMaxDate = new Date(`${fechaFinIso}T23:59:59`);
    if (isNaN(timeMinDate.getTime()) || isNaN(timeMaxDate.getTime())) return [];

    const todosItems: GoogleCalendarApiEventItem[] = [];
    let pageToken: string | undefined;
    const MAX_PAGES = 10;

    for (let pagina = 0; pagina < MAX_PAGES; pagina++) {
      if (signal?.aborted) return [];
      const params = new URLSearchParams({
        timeMin: timeMinDate.toISOString(),
        timeMax: timeMaxDate.toISOString(),
        singleEvents: 'true',
        orderBy: 'startTime',
        maxResults: '250'
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`;
      const ejecutarGet = (bearer: string) =>
        fetch(endpoint, {
          method: 'GET',
          signal,
          headers: {
            Authorization: `Bearer ${bearer}`,
            Accept: 'application/json'
          }
        });

      let response = await ejecutarGet(token);

      // REQ-FEAT-GCAL-SYNC-BIDIRECCIONAL-01 (Brecha 1B): reintento único con forceRefresh tras 401
      if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
        limpiarTokenGoogleCalendar(false);
        const tokenRenovado = await obtenerTokenGoogleCalendar({
          forzarBackend: true,
          forceRefresh: true
        });
        if (tokenRenovado && tokenRenovado !== token) {
          token = tokenRenovado;
          response = await ejecutarGet(token);
        }
      }

      if (response.status === 401 || response.status === 403) {
        // Invalidar inmediatamente el token expirado/revocado para cortar cualquier bucle de 401
        limpiarTokenGoogleCalendar(false);
        return [];
      }

      if (!response.ok) {
        break;
      }

      const data = (await response.json()) as {
        items?: GoogleCalendarApiEventItem[];
        nextPageToken?: string;
      };
      if (Array.isArray(data.items) && data.items.length > 0) {
        todosItems.push(...data.items);
      }

      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }

    return normalizarEventosExternosGoogleCalendar(todosItems);
  } catch {
    return [];
  }
}

// ============================================================================
// PUSH RETROACTIVO ANTI-DUPLICADOS CON RECONCILIACIÓN pmoId
// (REQ-FEAT-GCAL-SYNC-BIDIRECCIONAL-01)
// ============================================================================

export interface ResultadoPushRetroactivoGcal {
  ok: boolean;
  subidos: number;
  reconciliados: number;
  errores: number;
  requiereAuth?: boolean;
  offline?: boolean;
  rateLimited?: boolean;
}

interface InventarioRemotoPmoResult {
  mapa: Map<string, string>;
  requiereAuth: boolean;
  rateLimited: boolean;
}

let pushRetroactivoEnVuelo: Promise<ResultadoPushRetroactivoGcal> | null = null;

async function obtenerInventarioRemotoPmoEventos(
  tokenInicial: string
): Promise<InventarioRemotoPmoResult> {
  const mapa = new Map<string, string>();
  let tokenActivo = tokenInicial;
  let pageToken: string | undefined = undefined;
  const MAX_PAGINAS = 10;

  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const params = new URLSearchParams({
      showDeleted: 'false',
      maxResults: '250',
      fields: 'items(id,status,extendedProperties/private),nextPageToken'
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`;
    const ejecutarGet = (bearer: string) =>
      fetch(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${bearer}`,
          Accept: 'application/json'
        }
      });

    let response = await ejecutarGet(tokenActivo);

    if (response.status === 401 && pagina === 0 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
      limpiarTokenGoogleCalendar(false);
      const tokenRenovado = await obtenerTokenGoogleCalendar({
        forzarBackend: true,
        forceRefresh: true
      });
      if (tokenRenovado && tokenRenovado !== tokenActivo) {
        tokenActivo = tokenRenovado;
        response = await ejecutarGet(tokenActivo);
      }
    }

    if (response.status === 401 || response.status === 403) {
      limpiarTokenGoogleCalendar(false);
      return { mapa, requiereAuth: true, rateLimited: false };
    }

    if (response.status === 429) {
      return { mapa, requiereAuth: false, rateLimited: true };
    }

    if (!response.ok) {
      return { mapa, requiereAuth: false, rateLimited: false };
    }

    const data = (await response.json()) as {
      items?: GoogleCalendarApiEventItem[];
      nextPageToken?: string;
    };
    const items = Array.isArray(data.items) ? data.items : [];
    for (const item of items) {
      if (!item || !item.id || item.status === 'cancelled') continue;
      const pmoId = item.extendedProperties?.private?.pmoId;
      if (pmoId && String(pmoId).trim() !== '') {
        mapa.set(String(pmoId).trim(), String(item.id).trim());
      }
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return { mapa, requiereAuth: false, rateLimited: false };
}

/**
 * Push retroactivo seguro con reconciliación previa vía `extendedProperties.private.pmoId`:
 * - Inspecciona primero Google Calendar (`primary`, sin `singleEvents`) para detectar IDs maestros
 *   ya existentes y reconciliarlos en Dexie sin ejecutar `POST` (cero duplicados).
 * - Sube únicamente registros activos (no archivados, `agendado_calendar !== 'No'`, fecha válida,
 *   y `hora_inicio` obligatoria en tareas para excluir backlog) que carezcan de `id_evento_calendar`
 *   tanto en Dexie como en `pmo_gcal_event_map` por UUID.
 * - Protegido con lock single-flight global (`pushRetroactivoEnVuelo`).
 */
export async function sincronizarPendientesHaciaGoogleCalendar(): Promise<ResultadoPushRetroactivoGcal> {
  if (pushRetroactivoEnVuelo) {
    return pushRetroactivoEnVuelo;
  }

  const ejecutar = async (): Promise<ResultadoPushRetroactivoGcal> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, subidos: 0, reconciliados: 0, errores: 0, offline: true };
    }

    const estadoPrevio = obtenerEstadoConexionGoogleCalendar();
    if (!estadoPrevio.conectado) {
      await consultarEstadoGoogleCalendarBackend().catch(() => {});
    }

    const token = await obtenerTokenGoogleCalendar();
    if (!token) {
      return { ok: false, subidos: 0, reconciliados: 0, errores: 0, requiereAuth: true };
    }

    // Paso 1: Pre-check remoto anti-duplicados (mapa pmoId -> googleEventId)
    const inventario = await obtenerInventarioRemotoPmoEventos(token);
    if (inventario.requiereAuth) {
      return { ok: false, subidos: 0, reconciliados: 0, errores: 0, requiereAuth: true };
    }
    if (inventario.rateLimited) {
      return { ok: false, subidos: 0, reconciliados: 0, errores: 1, rateLimited: true };
    }

    // Paso 2: Selección segura de candidatos locales en Dexie
    const leerTablaSegura = <T,>(tabla?: { toArray?: () => Promise<T[]> }): Promise<T[]> =>
      Promise.resolve()
        .then(() => (tabla?.toArray ? tabla.toArray() : ([] as T[])))
        .catch(() => [] as T[]);

    const [actividades, tareas, gastos, ingresos, cuotas, hitosWbs] = await Promise.all([
      leerTablaSegura<ActividadPersonal>(db.actividades_personales),
      leerTablaSegura<TareaRecord>(db.tareas),
      leerTablaSegura<GastoRecord>(db.gastos),
      leerTablaSegura<IngresoRecord>(db.ingresos),
      leerTablaSegura<CuotaRecord>(db.cuotas),
      leerTablaSegura<HitoWbsRecord>(db.hitos_wbs)
    ]);

    const mapaLocal = obtenerMapaEventosGoogleCalendar();
    const candidatos: Array<{ id: string; payload: AgendableCalendarInput }> = [];

    for (const act of actividades) {
      if (!act?.id) continue;
      if (act.estado === '05_Archivado' || esElementoArchivado(act, 'actividades_personales')) continue;
      if (act.agendado_calendar === 'No') continue;
      if (!normalizarFechaIso(act.fecha_programada)) continue;
      if ((act.id_evento_calendar && act.id_evento_calendar.trim()) || mapaLocal[act.id]) continue;

      candidatos.push({
        id: act.id,
        payload: {
          ...act,
          tipo_entidad: 'ACTIVIDAD',
          agendado_calendar: 'Sí'
        }
      });
    }

    for (const t of tareas) {
      if (!t?.id) continue;
      if (t.estado_tarea === '05_Archivado' || Boolean(t.archivado) || esElementoArchivado(t, 'tareas')) continue;
      if (t.agendado_calendar === 'No') continue;
      if (!normalizarFechaIso(t.fecha_programada)) continue;
      // Excluir backlog sin hora programada
      if (!t.hora_inicio || !t.hora_inicio.trim()) continue;
      if ((t.id_evento_calendar && t.id_evento_calendar.trim()) || mapaLocal[t.id]) continue;

      candidatos.push({
        id: t.id,
        payload: {
          ...t,
          tipo_entidad: 'TAREA',
          agendado_calendar: 'Sí'
        }
      });
    }

    for (const g of gastos) {
      if (!g?.id) continue;
      if (String(g.estado_pago || '').toUpperCase() === '05_ARCHIVADO' || esElementoArchivado(g, 'gastos')) continue;
      if (g.agendar_calendar === false || g.agendado_calendar === 'No') continue;
      if (!normalizarFechaIso(g.fecha_gasto)) continue;
      if ((g.id_evento_calendar && g.id_evento_calendar.trim()) || mapaLocal[g.id]) continue;

      candidatos.push({
        id: g.id,
        payload: {
          ...g,
          tipo_entidad: 'GASTO',
          tipo_compromiso: 'PUNTUAL',
          frecuencia_ciclo: 'NINGUNA',
          nombre: g.descripcion_gasto || 'Gasto',
          fecha_programada: g.fecha_gasto,
          hora_inicio: g.hora_inicio?.trim() || '09:00',
          duracion_horas: 0.5,
          agendado_calendar: 'Sí'
        }
      });
    }

    for (const ing of ingresos) {
      if (!ing?.id) continue;
      if (String(ing.estado_cobro || '').toUpperCase() === '05_ARCHIVADO' || esElementoArchivado(ing, 'ingresos')) continue;
      if (ing.agendar_calendar === false || ing.agendado_calendar === 'No') continue;
      if (!normalizarFechaIso(ing.fecha_ingreso)) continue;
      if ((ing.id_evento_calendar && ing.id_evento_calendar.trim()) || mapaLocal[ing.id]) continue;

      candidatos.push({
        id: ing.id,
        payload: {
          ...ing,
          tipo_entidad: 'INGRESO',
          tipo_compromiso: 'PUNTUAL',
          frecuencia_ciclo: 'NINGUNA',
          nombre: ing.descripcion_ingreso || 'Ingreso',
          fecha_programada: ing.fecha_ingreso,
          hora_inicio: ing.hora_inicio?.trim() || '09:00',
          duracion_horas: 0.5,
          agendado_calendar: 'Sí'
        }
      });
    }

    // REQ-CALENDARIO-04: Barrido de Cuotas e Hitos WBS pendientes de subir a Google Calendar
    for (const c of cuotas) {
      if (!c?.id) continue;
      if (String(c.estado_cuota || '').toUpperCase() === '05_ARCHIVADO') continue;
      const agFlag = (c as unknown as Record<string, unknown>).agendado_calendar;
      const quiereAgendar = agFlag === true || agFlag === 'Sí' || agFlag === 'Si';
      if (!quiereAgendar) continue;
      if (!normalizarFechaIso(c.fecha_vencimiento)) continue;
      if ((c.id_evento_calendar && c.id_evento_calendar.trim()) || mapaLocal[c.id]) continue;

      const labelCuota = `[Cuota ${c.numero_cuota}/${c.total_cuotas}] ${c.entidad_financiera || 'Financiamiento'}`;
      candidatos.push({
        id: c.id,
        payload: {
          ...c,
          tipo_entidad: 'CUOTA',
          tipo_compromiso: 'PUNTUAL',
          frecuencia_ciclo: 'NINGUNA',
          nombre: labelCuota,
          fecha_programada: c.fecha_vencimiento,
          hora_inicio: '09:00',
          duracion_horas: 0.5,
          agendado_calendar: 'Sí'
        }
      });
    }

    for (const h of hitosWbs) {
      if (!h?.id) continue;
      const estadoHitoStr = String(h.estado || '');
      if (estadoHitoStr === '04_Archivado' || estadoHitoStr === '05_Archivado' || esElementoArchivado(h, 'hitos_wbs')) continue;
      const agFlag = (h as unknown as Record<string, unknown>).agendado_calendar;
      const quiereAgendar = agFlag === true || agFlag === 'Sí' || agFlag === 'Si';
      if (!quiereAgendar) continue;
      const fechaLimite = normalizarFechaIso(h.fecha_limite || h.fecha_limite_plan);
      if (!fechaLimite) continue;
      if ((h.id_evento_calendar && h.id_evento_calendar.trim()) || mapaLocal[h.id]) continue;

      const tituloHito = `[Hito ${h.codigo_legado}] ${h.nombre_elemento || h.nombre_hito || 'Entregable WBS'}`;
      candidatos.push({
        id: h.id,
        payload: {
          ...h,
          tipo_entidad: 'HITO',
          tipo_compromiso: 'PUNTUAL',
          frecuencia_ciclo: 'NINGUNA',
          nombre: tituloHito,
          fecha_programada: fechaLimite,
          hora_inicio: '',
          allDay: true,
          agendado_calendar: 'Sí',
          notas_impedimentos: h.criterio_dod || ''
        }
      });
    }

    // Paso 3: Reconciliar existentes en remoto o subir pendientes vía single-flight
    let subidos = 0;
    let reconciliados = 0;
    let errores = 0;
    let requiereAuth = false;
    let rateLimited = false;

    for (const cand of candidatos) {
      const remoteEventId = inventario.mapa.get(cand.id);
      if (remoteEventId) {
        guardarGoogleEventId(cand.payload, remoteEventId);
        await persistirEventIdEnDexie(cand.payload, remoteEventId);
        reconciliados++;
        continue;
      }

      const res = await sincronizarCreacionCalendar(cand.payload);
      if (res.requiereAuth || res.mode === 'AUTH_REQUIRED') {
        requiereAuth = true;
        break;
      }
      if (!res.success && res.error && res.error.includes('HTTP 429')) {
        rateLimited = true;
        errores++;
        break;
      }
      if (res.success && res.mode === 'API_V3') {
        subidos++;
      } else if (!res.success) {
        errores++;
      }
    }

    if (subidos + reconciliados > 0) {
      void syncManager.sincronizarTodo().catch(() => {});
    }

    return {
      ok: !requiereAuth && !rateLimited,
      subidos,
      reconciliados,
      errores,
      requiereAuth: requiereAuth || undefined,
      rateLimited: rateLimited || undefined
    };
  };

  pushRetroactivoEnVuelo = ejecutar();
  try {
    return await pushRetroactivoEnVuelo;
  } finally {
    pushRetroactivoEnVuelo = null;
  }
}

// ============================================================================
// CRUD REAL DE EVENTOS EXTERNOS GOOGLE CALENDAR + PULL LWW (REQ-CALENDARIO-04)
// ============================================================================

export interface PayloadCrearEventoExternoGCal {
  titulo: string;
  fecha: string;
  horaInicio?: string;
  duracionMinutos?: number;
  allDay?: boolean;
  descripcion?: string;
  ubicacion?: string;
}

export interface PayloadActualizarEventoExternoGCal {
  titulo?: string;
  fecha: string;
  horaInicio?: string;
  duracionMinutos?: number;
  allDay?: boolean;
  descripcion?: string;
  ubicacion?: string;
  etag?: string;
}

function sumarUnDiaFechaIsoGcal(fechaIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((fechaIso || '').trim());
  if (!match) return fechaIso;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function construirTiempoEventoExternoGcal(
  fecha: string,
  horaInicio?: string,
  duracionMinutos: number = 60,
  allDay: boolean = false
): { start: { date: string } | { dateTime: string }; end: { date: string } | { dateTime: string } } {
  const fechaNorm = normalizarFechaIso(fecha) || formatFechaIsoLocal();
  if (allDay || !horaInicio) {
    return {
      start: { date: fechaNorm },
      end: { date: sumarUnDiaFechaIsoGcal(fechaNorm) }
    };
  }
  const horaNorm = normalizarHora24(horaInicio, '09:00');
  const durSegura = Math.max(15, Math.min(720, Math.round(duracionMinutos || 60)));
  const dInicio = new Date(`${fechaNorm}T${horaNorm}:00`);
  const dFin = new Date(dInicio.getTime() + durSegura * 60_000);
  return {
    start: { dateTime: dInicio.toISOString() },
    end: { dateTime: dFin.toISOString() }
  };
}

async function fetchGoogleCalendarConRetry401(
  url: string,
  buildInit: (bearer: string) => RequestInit
): Promise<Response | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
  let token = await obtenerTokenGoogleCalendar();
  if (!token) return null;

  let response = await fetch(url, buildInit(token));
  if (response.status === 401 && leerLocalStorage(GCAL_BACKEND_LINKED_KEY) === '1') {
    limpiarTokenGoogleCalendar(false);
    const tokenRenovado = await obtenerTokenGoogleCalendar({
      forzarBackend: true,
      forceRefresh: true
    });
    if (tokenRenovado && tokenRenovado !== token) {
      token = tokenRenovado;
      response = await fetch(url, buildInit(token));
    }
  }

  // Backoff acotado ante HTTP 429 (máximo 1 reintento respetando Retry-After en 1000..5000ms)
  if (response.status === 429) {
    const retryAfterHeader = response.headers?.get?.('Retry-After');
    const retrySec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const delayMs = Number.isFinite(retrySec) && retrySec > 0
      ? Math.min(5000, Math.max(1000, Math.round(retrySec * 1000)))
      : 1500;
    await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    response = await fetch(url, buildInit(token));
  }

  if (response.status === 401 || response.status === 403) {
    limpiarTokenGoogleCalendar(false);
    return response;
  }

  return response;
}

/**
 * Crea un evento nativo externo en Google Calendar (`POST /calendars/primary/events`).
 */
export async function crearEventoExternoGoogleCalendar(
  payload: PayloadCrearEventoExternoGCal
): Promise<EventoExternoGCalNormalizado | null> {
  const tituloLimpio = (payload.titulo || '').trim();
  const fechaNorm = normalizarFechaIso(payload.fecha);
  if (!tituloLimpio || !fechaNorm) return null;

  const { start, end } = construirTiempoEventoExternoGcal(
    fechaNorm,
    payload.horaInicio,
    payload.duracionMinutos ?? 60,
    Boolean(payload.allDay)
  );

  const body = {
    summary: tituloLimpio,
    ...(payload.descripcion !== undefined ? { description: payload.descripcion } : {}),
    ...(payload.ubicacion !== undefined && payload.ubicacion.trim() !== ''
      ? { location: payload.ubicacion.trim() }
      : {}),
    start,
    end
  };

  try {
    const response = await fetchGoogleCalendarConRetry401(
      'https://www.googleapis.com/calendar/v3/calendars/primary/events',
      (bearer) => ({
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(body)
      })
    );

    if (!response || !response.ok) return null;
    const created = (await response.json()) as GoogleCalendarApiEventItem;
    const normalizados = normalizarEventosExternosGoogleCalendar([created]);
    return normalizados[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Actualiza un evento nativo externo en Google Calendar (`PATCH /calendars/primary/events/{eventId}`).
 */
export async function actualizarEventoExternoGoogleCalendar(
  eventId: string,
  payload: PayloadActualizarEventoExternoGCal
): Promise<EventoExternoGCalNormalizado | null> {
  if (!eventId) return null;
  const fechaNorm = normalizarFechaIso(payload.fecha);
  if (!fechaNorm) return null;

  const { start, end } = construirTiempoEventoExternoGcal(
    fechaNorm,
    payload.horaInicio,
    payload.duracionMinutos ?? 60,
    Boolean(payload.allDay)
  );

  const body: Record<string, unknown> = { start, end };
  if (payload.titulo !== undefined && payload.titulo.trim() !== '') {
    body.summary = payload.titulo.trim();
  }
  if (payload.descripcion !== undefined) {
    body.description = payload.descripcion;
  }
  if (payload.ubicacion !== undefined) {
    body.location = payload.ubicacion.trim();
  }

  try {
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
    let response = await fetchGoogleCalendarConRetry401(
      endpoint,
      (bearer) => ({
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(payload.etag ? { 'If-Match': payload.etag } : {})
        },
        body: JSON.stringify(body)
      })
    );

    // Si hay conflicto de etag (HTTP 412 Precondition Failed), reintentar 1 vez sin If-Match obsoleto
    if (response && response.status === 412 && payload.etag) {
      response = await fetchGoogleCalendarConRetry401(
        endpoint,
        (bearer) => ({
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${bearer}`,
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          body: JSON.stringify(body)
        })
      );
    }

    if (!response || !response.ok) return null;
    const updated = (await response.json()) as GoogleCalendarApiEventItem;
    const normalizados = normalizarEventosExternosGoogleCalendar([updated]);
    return normalizados[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * Elimina un evento nativo externo en Google Calendar (`DELETE /calendars/primary/events/{eventId}`).
 */
export async function eliminarEventoExternoGoogleCalendar(eventId: string): Promise<boolean> {
  if (!eventId) return false;

  try {
    const response = await fetchGoogleCalendarConRetry401(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`,
      (bearer) => ({
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${bearer}`
        }
      })
    );

    if (!response) return false;
    return response.ok || response.status === 204 || response.status === 410;
  } catch {
    return false;
  }
}

export interface DeltaRemotoPmo {
  aplicar: boolean;
  titulo?: string;
  fecha?: string;
  horaInicio?: string;
  duracionHoras?: number;
}

const MARGEN_ANTI_ECO_MS = 3000;

/**
 * Helper puro testeable que evalúa si un evento remoto de Google Calendar
 * con `extendedProperties.private.pmoId` contiene un cambio más reciente que el
 * registro local (respetando margen anti-eco de 3000ms).
 */
export function evaluarDeltaRemotoPmo(
  itemRemoto: GoogleCalendarApiEventItem,
  registroLocal: {
    titulo?: string;
    fecha?: string;
    horaInicio?: string;
    duracionHoras?: number;
    updated_at?: string;
  }
): DeltaRemotoPmo {
  if (!itemRemoto || itemRemoto.status === 'cancelled' || !itemRemoto.updated) {
    return { aplicar: false };
  }
  const tsRemoto = Date.parse(itemRemoto.updated);
  const tsLocal = registroLocal.updated_at ? Date.parse(registroLocal.updated_at) : 0;
  if (!Number.isFinite(tsRemoto)) return { aplicar: false };
  if (Number.isFinite(tsLocal) && tsRemoto - tsLocal <= MARGEN_ANTI_ECO_MS) {
    return { aplicar: false };
  }

  let fechaRemota: string | undefined;
  let horaRemota: string | undefined;
  let duracionRemotaHoras: number | undefined;

  if (itemRemoto.start?.dateTime) {
    const dInicio = new Date(itemRemoto.start.dateTime);
    if (!isNaN(dInicio.getTime())) {
      const loc = formatearFechaHoraLocalDesdeDate(dInicio);
      fechaRemota = loc.fecha;
      horaRemota = loc.hora;
      if (itemRemoto.end?.dateTime) {
        const dFin = new Date(itemRemoto.end.dateTime);
        if (!isNaN(dFin.getTime())) {
          const diffMin = Math.round((dFin.getTime() - dInicio.getTime()) / 60_000);
          if (diffMin > 0) {
            duracionRemotaHoras = Number((diffMin / 60).toFixed(2));
          }
        }
      }
    }
  } else if (itemRemoto.start?.date) {
    const fechaSolo = String(itemRemoto.start.date).slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fechaSolo)) {
      fechaRemota = fechaSolo;
    }
  }

  const tituloRemoto = itemRemoto.summary ? itemRemoto.summary.trim() : undefined;
  const cambioTitulo = Boolean(tituloRemoto && tituloRemoto !== (registroLocal.titulo || '').trim());
  const cambioFecha = Boolean(fechaRemota && fechaRemota !== normalizarFechaIso(registroLocal.fecha));
  const cambioHora = Boolean(horaRemota && horaRemota !== (registroLocal.horaInicio || '').trim());
  const cambioDur = Boolean(
    duracionRemotaHoras !== undefined &&
      Math.abs(duracionRemotaHoras - (Number(registroLocal.duracionHoras) || 0)) >= 0.05
  );

  if (!cambioTitulo && !cambioFecha && !cambioHora && !cambioDur) {
    return { aplicar: false };
  }

  return {
    aplicar: true,
    ...(cambioTitulo ? { titulo: tituloRemoto } : {}),
    ...(cambioFecha ? { fecha: fechaRemota } : {}),
    ...(cambioHora ? { horaInicio: horaRemota } : {}),
    ...(cambioDur ? { duracionHoras: duracionRemotaHoras } : {})
  };
}

/**
 * Pull bidireccional LWW (Google Calendar → Dexie): reconcilia cambios hechos
 * directamente en Google Calendar sobre eventos con `extendedProperties.private.pmoId`
 * sin provocar bucle de re-push.
 */
export async function reconciliarCambiosRemotosPmoDesdeGoogleCalendar(
  rangoInicio: string,
  rangoFin: string
): Promise<{ actualizados: number }> {
  if (!rangoInicio || !rangoFin) return { actualizados: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { actualizados: 0 };

  try {
    const timeMinDate = new Date(`${rangoInicio}T00:00:00`);
    const timeMaxDate = new Date(`${rangoFin}T23:59:59`);
    if (isNaN(timeMinDate.getTime()) || isNaN(timeMaxDate.getTime())) return { actualizados: 0 };

    const itemsPmo: GoogleCalendarApiEventItem[] = [];
    let pageToken: string | undefined;
    const MAX_PAGES = 5;

    for (let pagina = 0; pagina < MAX_PAGES; pagina++) {
      const params = new URLSearchParams({
        timeMin: timeMinDate.toISOString(),
        timeMax: timeMaxDate.toISOString(),
        singleEvents: 'false',
        maxResults: '250',
        fields: 'items(id,etag,updated,status,summary,start,end,extendedProperties/private),nextPageToken'
      });
      if (pageToken) params.set('pageToken', pageToken);

      const response = await fetchGoogleCalendarConRetry401(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
        (bearer) => ({
          method: 'GET',
          headers: {
            Authorization: `Bearer ${bearer}`,
            Accept: 'application/json'
          }
        })
      );

      if (!response || !response.ok) break;
      const data = (await response.json()) as {
        items?: GoogleCalendarApiEventItem[];
        nextPageToken?: string;
      };
      for (const item of data.items || []) {
        const pmoId = item.extendedProperties?.private?.pmoId;
        if (pmoId && String(pmoId).trim() !== '') {
          itemsPmo.push(item);
        }
      }
      pageToken = data.nextPageToken;
      if (!pageToken) break;
    }

    if (itemsPmo.length === 0) return { actualizados: 0 };

    let actualizados = 0;
    const { actualizarTarea } = await import('./tareasService');

    for (const item of itemsPmo) {
      const pmoId = String(item.extendedProperties?.private?.pmoId || '').trim();
      if (!pmoId) continue;

      // 1. Buscar en tareas
      const tarea = await db.tareas.get(pmoId).catch(() => undefined);
      if (tarea) {
        const delta = evaluarDeltaRemotoPmo(item, {
          titulo: tarea.nombre_tarea_actividad,
          fecha: tarea.fecha_programada,
          horaInicio: tarea.hora_inicio,
          duracionHoras: tarea.horas_estimadas,
          updated_at: tarea.updated_at
        });
        if (delta.aplicar) {
          await actualizarTarea(
            tarea.id,
            {
              ...(delta.titulo ? { nombre_tarea_actividad: delta.titulo } : {}),
              ...(delta.fecha ? { fecha_programada: delta.fecha } : {}),
              ...(delta.horaInicio ? { hora_inicio: delta.horaInicio } : {}),
              ...(delta.duracionHoras !== undefined ? { horas_estimadas: delta.duracionHoras } : {})
            },
            { omitirSyncCalendar: true }
          );
          actualizados++;
        }
        continue;
      }

      // 2. Buscar en actividades_personales
      const act = await db.actividades_personales.get(pmoId).catch(() => undefined);
      if (act) {
        const delta = evaluarDeltaRemotoPmo(item, {
          titulo: act.nombre_actividad,
          fecha: act.fecha_programada,
          horaInicio: act.hora_inicio,
          duracionHoras: act.duracion_horas,
          updated_at: act.updated_at
        });
        if (delta.aplicar) {
          await db.actividades_personales.update(act.id, {
            ...(delta.titulo ? { nombre_actividad: delta.titulo } : {}),
            ...(delta.fecha ? { fecha_programada: delta.fecha } : {}),
            ...(delta.horaInicio ? { hora_inicio: delta.horaInicio } : {}),
            ...(delta.duracionHoras !== undefined ? { duracion_horas: delta.duracionHoras } : {}),
            updated_at: item.updated || new Date().toISOString(),
            version: (act.version || 1) + 1,
            sync_status: 'pending'
          });
          actualizados++;
        }
        continue;
      }

      // 3. Buscar en gastos
      const gasto = await db.gastos.get(pmoId).catch(() => undefined);
      if (gasto) {
        const delta = evaluarDeltaRemotoPmo(item, {
          titulo: gasto.descripcion_gasto,
          fecha: gasto.fecha_gasto,
          horaInicio: gasto.hora_inicio,
          updated_at: gasto.updated_at
        });
        if (delta.aplicar) {
          await db.gastos.update(gasto.id, {
            ...(delta.titulo ? { descripcion_gasto: delta.titulo } : {}),
            ...(delta.fecha ? { fecha_gasto: delta.fecha } : {}),
            ...(delta.horaInicio ? { hora_inicio: delta.horaInicio } : {}),
            updated_at: item.updated || new Date().toISOString(),
            version: (gasto.version || 1) + 1,
            sync_status: 'pending'
          });
          actualizados++;
        }
        continue;
      }

      // 4. Buscar en ingresos
      const ingreso = await db.ingresos.get(pmoId).catch(() => undefined);
      if (ingreso) {
        const delta = evaluarDeltaRemotoPmo(item, {
          titulo: ingreso.descripcion_ingreso,
          fecha: ingreso.fecha_ingreso,
          horaInicio: ingreso.hora_inicio,
          updated_at: ingreso.updated_at
        });
        if (delta.aplicar) {
          await db.ingresos.update(ingreso.id, {
            ...(delta.titulo ? { descripcion_ingreso: delta.titulo } : {}),
            ...(delta.fecha ? { fecha_ingreso: delta.fecha } : {}),
            ...(delta.horaInicio ? { hora_inicio: delta.horaInicio } : {}),
            updated_at: item.updated || new Date().toISOString(),
            version: (ingreso.version || 1) + 1,
            sync_status: 'pending'
          });
          actualizados++;
        }
        continue;
      }

      // 5. Buscar en hitos_wbs (REQ-CALENDARIO-12)
      const hito = await db.hitos_wbs.get(pmoId).catch(() => undefined);
      if (hito) {
        const delta = evaluarDeltaRemotoPmo(item, {
          titulo: hito.nombre_elemento,
          fecha: hito.fecha_limite,
          updated_at: hito.updated_at
        });
        if (delta.aplicar) {
          await db.hitos_wbs.update(hito.id, {
            ...(delta.titulo ? { nombre_elemento: delta.titulo } : {}),
            ...(delta.fecha ? { fecha_limite: delta.fecha } : {}),
            updated_at: item.updated || new Date().toISOString(),
            version: (hito.version || 1) + 1,
            sync_status: 'pending'
          });
          actualizados++;
        }
        continue;
      }

      // 6. Buscar en cuotas (REQ-CALENDARIO-12)
      const cuota = await db.cuotas.get(pmoId).catch(() => undefined);
      if (cuota) {
        const delta = evaluarDeltaRemotoPmo(item, {
          fecha: cuota.fecha_vencimiento,
          updated_at: cuota.updated_at
        });
        if (delta.aplicar && delta.fecha) {
          await db.cuotas.update(cuota.id, {
            fecha_vencimiento: delta.fecha,
            updated_at: item.updated || new Date().toISOString(),
            version: (cuota.version || 1) + 1,
            sync_status: 'pending'
          });
          actualizados++;
        }
      }
    }

    if (actualizados > 0) {
      void syncManager.syncPendingRecords().catch(() => {});
    }

    return { actualizados };
  } catch {
    return { actualizados: 0 };
  }
}
