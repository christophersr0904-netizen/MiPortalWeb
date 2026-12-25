import type { SupabaseClient, RealtimeChannel } from '@supabase/supabase-js';
import type { Table } from 'dexie';
import { getSupabase } from './supabaseClient';
import {
  db,
  sanearDuplicadosDexie,
  esIdSemillaSintetico,
  purgarRegistrosSemillaSinteticos,
  marcarCuentaSincronizadaSinSemilla
} from '../db/db';
export { esIdSemillaSintetico };
import { extraerCodigoCanonico, fusionarRegistrosDuplicados } from '../utils/entityNormalizer';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import {
  PLANTILLAS_GASTO_CONFIG_KEY,
  GASTOS_POR_DETALLAR_CONFIG_KEY,
  mergePlantillasGastoPorId,
  mergeGastosPorDetallar
} from '../utils/plantillasGastoHelpers';
import {
  NOTAS_CUADERNOS_ELIMINADOS_KEY,
  NOTAS_CUADERNOS_META_KEY,
  NOTAS_PLANTILLAS_CUSTOM_KEY,
  mergeCuadernosEliminados,
  mergeCuadernosMeta,
  mergePlantillasNotasPorId
} from '../utils/notasPlantillasHelpers';
import {
  DEFAULT_USER_ID,
  isUuid,
  sanitizarProyectoPayload,
  sanitizarHitoPayload,
  sanitizarTareaPayload,
  sanitizarNotaPayload,
  sanitizarActividadPayload,
  sanitizarSubtareaPayload,
  sanitizarGastoPayload,
  sanitizarIngresoPayload,
  sanitizarCuotaPayload,
  sanitizarMetaPlanPayload,
  sanitizarHitoPlanPayload,
  sanitizarVinculoPayload,
  sanitizarHabitoLogPayload,
  sanitizarHabitoLogInbound,
  sanitizarActividadInbound,
  sanitizarSubtareaInbound,
  sanitizarHitoInbound,
  sanitizarTareaInbound,
  sanitizarNotaInbound,
  sanitizarIdeaPayload,
  sanitizarIdeaInbound,
  sanitizarCuentaFinancieraPayload,
  sanitizarTransferenciaFinancieraPayload,
  sanitizarReglaRecurrenciaFinancieraPayload,
  resolverUserIdFinanzas,
  sanitizarRegistroSuenoPayload,
  sanitizarRegistroSuenoInbound,
  sanitizarDecisionTradeOffPayload,
  sanitizarRiesgoProyectoPayload,
  sanitizarProyectoRelacionPayload,
  sanitizarTareaProyectoVinculoPayload
} from './syncPayloadSanitizer';
import type {
  TombstoneRecord,
  DesktopWidgetBridge,
  IdeaRecord,
  ProyectoRecord,
  HitoWbsRecord,
  TareaRecord,
  ActividadPersonal,
  SubtareaPaso,
  MetaPlanRecord,
  HitoPlanRecord,
  HabitoMetaVinculo,
  HabitoLogRecord,
  NotaRecord,
  ConfiguracionUsuarioRecord,
  DecisionTradeOffRecord,
  RiesgoProyectoRecord,
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord,
  RegistroSuenoRecord
} from '../types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatearErrorSync(err: unknown): unknown {
  return import.meta.env.DEV ? err : err instanceof Error ? err.message : 'Error de sincronización';
}

/**
 * Valida estrictamente si una cadena tiene formato UUID (RFC 4122 / PostgreSQL `uuid`)
 * (REQ-FIX-SYNC-TOMBSTONE-UUID-01).
 */
export function esUuidValido(valor: string): boolean {
  if (!valor || typeof valor !== 'string') return false;
  return UUID_REGEX.test(valor.trim());
}

/**
 * Tablas remotas en Supabase que disponen de columna `codigo_legado` para borrado seguro
 * cuando un tombstone local contiene un código legado (ej. `ACT-021`) en lugar de UUID.
 */
export const TABLAS_CON_CODIGO_LEGADO: ReadonlySet<string> = new Set([
  'proyectos',
  'hitos_wbs',
  'tareas',
  'notas',
  'actividades_personales',
  'subtareas_pasos',
  'gastos',
  'ingresos',
  'cuotas',
  'metas_planes',
  'planes_accion_hitos',
  'ideas',
  'decisiones_tradeoff',
  'riesgos_proyecto',
  'cuentas_financieras',
  'transferencias_financieras',
  'reglas_recurrencia_financiera'
]);

export type SyncState = 'synced' | 'syncing' | 'offline' | 'error' | 'reconnecting';

export interface SyncResult {
  success: number;
  failed: number;
}

export interface SupabaseErrorLike {
  code?: string;
  status?: number;
  statusCode?: number;
  message?: string;
  details?: string;
  hint?: string;
}

interface WindowWithDesktopFlags extends Window {
  IS_DESKTOP_WIDGET?: boolean;
  IS_ELECTRON_COCKPIT?: boolean;
  desktopWidget?: DesktopWidgetBridge;
  electronAPI?: unknown;
}

/**
 * Diffing en memoria para sincronización silenciosa (REQ-FIX-10).
 * Compara un registro inbound ya sanitizado contra el registro local previo en Dexie.
 * Retorna true si ambos registros son idénticos en valores significativos,
 * evitando escrituras redundantes en Dexie que despierten useLiveQuery innecesariamente.
 */
function sonRegistrosIdenticos(
  remoto: Record<string, unknown> | null | undefined,
  local: Record<string, unknown> | null | undefined
): boolean {
  if (!local || !remoto) return false;
  if (String(remoto.id) !== String(local.id)) return false;

  // Si ambos tienen updated_at, comparar timestamp ISO con tolerancia de 2s (REQ-FIX-SYNC-CALENDAR-02)
  // para absorber el redondeo de microsegundos de PostgreSQL frente a milisegundos de JS/Dexie
  if (remoto.updated_at && local.updated_at) {
    const tRemoto = new Date(String(remoto.updated_at)).getTime();
    const tLocal = new Date(String(local.updated_at)).getTime();
    if (!isNaN(tRemoto) && !isNaN(tLocal) && Math.abs(tRemoto - tLocal) > 2000) {
      return false;
    }
  }

  // Comparar campos significativos
  const keys = Object.keys(remoto);
  for (const k of keys) {
    if (k === 'sync_status' || k === 'updated_at') continue;
    const valR = remoto[k];
    const valL = local[k];
    if (valR === valL) continue;

    // Normalizar null, undefined y string vacío como equivalentes
    const rFalsy = valR === null || valR === undefined || valR === '';
    const lFalsy = valL === null || valL === undefined || valL === '';
    if (rFalsy && lFalsy) continue;

    // Comparar tolerancias numéricas para decimales/porcentajes
    if (typeof valR === 'number' && typeof valL === 'number' && Math.abs(valR - valL) < 0.0001) continue;

    // Normalizar version por defecto (1) frente a registros locales legacy sin versión explícita
    if (k === 'version' && (valR === 1 || valR === undefined) && (valL === 1 || valL === undefined)) continue;

    return false;
  }

  return true;
}

/**
 * REQ-SYNC-40-EXEC: Determina si el entorno actual corresponde a desarrollo local o runtime de escritorio.
 * Retorna true exclusivamente si hostname es 'localhost' o '127.0.0.1', o si existe bandera de runtime Electron/Desktop.
 * En dominios web remotos (Cloudflare Pages *.pages.dev, Vercel, etc.) retorna false para suprimir llamadas infructuosas a 127.0.0.1:48123.
 */
export function esEntornoEscritorioLocal(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const hostname = window.location?.hostname || '';
    const isLocalhost = hostname === 'localhost' || hostname === '127.0.0.1';
    const w = window as unknown as WindowWithDesktopFlags;
    const isElectron = Boolean(
      w.IS_DESKTOP_WIDGET === true ||
      w.IS_ELECTRON_COCKPIT === true ||
      w.desktopWidget ||
      w.electronAPI
    );
    return isLocalhost || isElectron;
  } catch {
    return false;
  }
}

class SyncManager {
  private supabase: SupabaseClient | null = null;
  private isSyncing = false;
  private syncRequestedWhileRunning = false;
  private syncState: SyncState = 'synced';
  private listeners: Array<(state: SyncState) => void> = [];
  private currentUserId: string = DEFAULT_USER_ID;
  public currentUserUUID: string | null = DEFAULT_USER_ID;
  public authResuelto: boolean = true;
  private inicializacionPromise: Promise<void> | null = null;

  // Realtime & Anti-Eco (TTL 10s & Debounce 800ms)
  private recentlyPushedIds = new Map<string, number>();
  private realtimeChannel: RealtimeChannel | null = null;
  private realtimeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private tablasPendientesRealtime = new Set<string>();

  // Cuarentena en memoria para registros con fallos irrecuperables de Foreign Key (23503 / 409 / user_id ausente)
  // Impide bucles infinitos de reintento que saturen la red y congelen el event loop de React (REQ-DESKTOP-11)
  private registrosFkCuarentena = new Set<string>();
  private cuarentenaLiberadaEnSesion = false;

  // Circuit Breaker de Reintentos en Memoria (REQ-HARDENING-P0-01)
  // Limita a 3 reintentos consecutivos los fallos individuales por registro para evitar bucles infinitos de red
  public static readonly MAX_RETRY_COUNT = 3;
  private recordRetryCount = new Map<string, number>();

  // Cooldown de sincronización por ciclo de vida (focus / visibilitychange) para erradicar micro-parpadeos (REQ-FIX-SYNC-CALENDAR-02)
  private ultimaSyncPorFocoMs = 0;
  private readonly COOLDOWN_FOCO_MS = 60_000;

  constructor() {
    this.initSupabaseClient();
    this.setupNetworkListeners();
    this.setupRealtimeSubscriptions();
    this.inicializacionPromise = this.resolverUsuarioActivo()
      .then(() => this.migrarIdeasLocalesAPending())
      .catch(() => { });
  }

  /**
   * REQ-FIX-IDEAS-SYNC-01: Migración defensiva única para marcar ideas locales existentes como 'pending'
   * evitando que se queden en silencio como 'synced' sin haberse enviado a Supabase.
   */
  private async migrarIdeasLocalesAPending(): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const key = 'pmo_ideas_sync_migrated_v1';
    if (window.localStorage.getItem(key)) return;
    try {
      if (!db.ideas || typeof db.ideas.toArray !== 'function') return;
      const ideas = await db.ideas.toArray();
      const updates: IdeaRecord[] = [];
      for (const i of ideas) {
        if (i.codigo_legado && i.codigo_legado.startsWith('IDE-20261015-')) continue;
        if (i.sync_status !== 'pending') {
          updates.push({ ...i, sync_status: 'pending' });
        }
      }
      if (updates.length > 0) {
        await db.ideas.bulkPut(updates);
        console.info(`[SyncManager] Migración v1: ${updates.length} ideas locales marcadas como 'pending' para sincronización`);
      }
      window.localStorage.setItem(key, 'true');
    } catch (err) {
      console.warn('[SyncManager] Error defensivo en migrarIdeasLocalesAPending:', err);
    }
  }

  /**
   * REQ-SYNC-PROD-14-FIX: Bypass Absoluto de Auth (Modo Local-First).
   * Asigna y retorna de forma síncrona el UUID dummy '00000000-0000-0000-0000-000000000001'
   * a this.currentUserUUID y this.currentUserId, resolviendo true inmediatamente sin bloquear con getSession().
   */
  public async resolverUsuarioActivo(_force: boolean = false): Promise<string> {
    const dummyId = DEFAULT_USER_ID;
    this.currentUserUUID = dummyId;
    this.currentUserId = dummyId;
    this.authResuelto = true;
    return dummyId;
  }

  /**
   * REQ-SYNC-40-EXEC: Espera de forma no bloqueante a que concluya la resolución inicial de autenticación
   * y cualquier sincronización o descarga en vuelo antes de hidratar o auto-promover metas.
   */
  public async esperarSincronizacionInicial(timeoutMs: number = 2000): Promise<void> {
    const inicio = Date.now();
    if (this.inicializacionPromise) {
      try {
        await Promise.race([
          this.inicializacionPromise,
          new Promise((resolve) => setTimeout(resolve, timeoutMs))
        ]);
      } catch (err) {
        console.debug('[SyncManager] Timeout o excepción esperando sincronización inicial:', err);
      }
    }
    while (this.isSyncing && Date.now() - inicio < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
  }

  /**
   * Registra un ID en la caché temporal anti-eco con un TTL de 10 segundos por defecto.
   */
  public registrarPushedId(id: string | undefined | null, ttlMs: number = 10000): void {
    if (!id) return;
    this.recentlyPushedIds.set(String(id), Date.now() + ttlMs);
  }

  /**
   * Evalúa si un ID recibido por WebSocket corresponde a un eco reciente de un push local.
   */
  public esEcoLocal(id: string | undefined | null): boolean {
    if (!id) return false;
    const expiracion = this.recentlyPushedIds.get(String(id));
    if (!expiracion) return false;
    if (Date.now() > expiracion) {
      this.recentlyPushedIds.delete(String(id));
      return false;
    }
    return true;
  }

  public setUserId(userId: string) {
    if (isUuid(userId)) {
      this.currentUserUUID = userId;
      this.authResuelto = true;
      if (this.currentUserId !== userId) {
        this.currentUserId = userId;
        this.registrosFkCuarentena.clear();
      }
    }
  }

  public getUserId(): string {
    return this.currentUserId;
  }

  /**
   * Evalúa si un error retornado por Supabase corresponde a una violación de Foreign Key no recuperable (código 23503 o 409)
   */
  public esErrorFkNoRecuperable(error: unknown): boolean {
    if (!error) return false;
    const err = error as SupabaseErrorLike;
    const code = String(err.code || '');
    const status = Number(err.status || err.statusCode || 0);
    const msg = String(err.message || '').toLowerCase();
    const details = String(err.details || '').toLowerCase();
    const hint = String(err.hint || '').toLowerCase();
    return (
      code === '23503' ||
      code === '409' ||
      status === 409 ||
      msg.includes('23503') ||
      msg.includes('409') ||
      msg.includes('foreign key') ||
      msg.includes('violates foreign key constraint') ||
      msg.includes('user_id') ||
      msg.includes('is not present in table') ||
      msg.includes('conflict') ||
      details.includes('is not present in table') ||
      details.includes('foreign key') ||
      details.includes('violates foreign key') ||
      hint.includes('foreign key')
    );
  }

  /**
   * REQ-SYNC-PROD-17-FIX: Manejo unificado de errores Foreign Key (23503 / 409).
   * Si el error contiene _id_fkey y no es user_id_fkey, significa que el registro local es un huérfano
   * que apunta a un padre inexistente en la nube.
   * En lugar de retenerlo en 'quarantined', ejecuta una eliminación física de Dexie.
   */
  public async gestionarFkError(
    tabla: string,
    registroId: string,
    codigoLegado: string,
    error: unknown
  ): Promise<void> {
    const err = error as SupabaseErrorLike | null | undefined;
    const errorStr = `${err?.code || ''} ${err?.message || ''} ${err?.details || ''} ${err?.hint || ''}`.toLowerCase();
    const esHuerfano = !errorStr.includes('user_id_fkey') && errorStr.includes('_id_fkey');

    if (esHuerfano) {
      console.warn(`[SyncManager] Registro huérfano purgado automáticamente en tabla ${tabla}`);
      const tableRef = (db as unknown as Record<string, { delete?: (id: string) => Promise<unknown> }>)[tabla];
      if (tableRef && typeof tableRef.delete === 'function') {
        try {
          await tableRef.delete(registroId);
        } catch (delErr) {
          console.error(`[SyncManager] Error purgando registro huérfano en ${tabla}:`, delErr);
        }
      }
      this.registrosFkCuarentena.delete(registroId);
    } else {
      console.warn(`[SyncManager] Violación FK/409 en ${tabla} ${codigoLegado}. Cuarentena definitiva en Dexie:`, err?.message || err);
      this.registrosFkCuarentena.add(registroId);
      const tableRef = (db as unknown as Record<string, { update?: (id: string, changes: Record<string, unknown>) => Promise<unknown> }>)[tabla];
      if (tableRef && typeof tableRef.update === 'function') {
        try {
          await tableRef.update(registroId, { sync_status: 'quarantined' });
        } catch (updErr) {
          console.error(`[SyncManager] Error marcando cuarentena en ${tabla}:`, updErr);
        }
      }
    }
  }

  // Bandera de seguridad para tablas financieras en Supabase (REQ-FIX-FINANZAS-SYNC-PARIDAD-01)
  // Activa por defecto con auto-fallback ante HTTP 404 / PGRST205 si la migración SQL aún no se aplicó.
  public static readonly LS_FINANZAS_CLOUD_MIGRATED_KEY = 'pmo_finanzas_cloud_migrated_v1';
  public syncFinanzasRemotoHabilitado: boolean = true;
  private tablasInexistentesSupabase: Set<string> = new Set<string>();

  public estaBootstrapFinanzasCompletado(): boolean {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(SyncManager.LS_FINANZAS_CLOUD_MIGRATED_KEY) === 'true';
      }
    } catch {
      // Entorno sin localStorage
    }
    return false;
  }

  public marcarBootstrapFinanzasCompletado(valor: boolean = true): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        if (valor) {
          window.localStorage.setItem(SyncManager.LS_FINANZAS_CLOUD_MIGRATED_KEY, 'true');
        } else {
          window.localStorage.removeItem(SyncManager.LS_FINANZAS_CLOUD_MIGRATED_KEY);
        }
      }
    } catch {
      // Entorno sin localStorage
    }
  }

  /**
   * REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Bootstrap Push-First Anti-Pérdida.
   * Antes del primer pull de Finanzas, purga semillas sintéticas, marca los registros reales
   * locales como 'pending' y los sube a Supabase para evitar cualquier pérdida al recibir 0 filas.
   */
  public async ejecutarBootstrapFinanzasPushFirst(): Promise<boolean> {
    if (this.estaBootstrapFinanzasCompletado()) return true;
    if (!this.syncFinanzasRemotoHabilitado || !this.supabase) return false;

    await purgarRegistrosSemillaSinteticos().catch(() => 0);

    const tablasFinanzas: Array<Table<{ id?: string; sync_status?: string }, string>> = [
      db.gastos as unknown as Table<{ id?: string; sync_status?: string }, string>,
      db.ingresos as unknown as Table<{ id?: string; sync_status?: string }, string>,
      db.cuotas as unknown as Table<{ id?: string; sync_status?: string }, string>
    ];

    for (const tablaRef of tablasFinanzas) {
      try {
        if (!tablaRef || typeof tablaRef.toArray !== 'function' || typeof tablaRef.update !== 'function') continue;
        const registros = await tablaRef.toArray();
        if (!Array.isArray(registros) || registros.length === 0) continue;

        for (const reg of registros) {
          if (!reg?.id || esIdSemillaSintetico(reg.id)) continue;
          if (reg.sync_status !== 'pending') {
            await tablaRef.update(String(reg.id), { sync_status: 'pending' });
          }
        }
      } catch {
        // Tolerancia en entornos mock/test
      }
    }

    const resGastos = await this.sincronizarGastos();
    const resIngresos = await this.sincronizarIngresos();
    const resCuotas = await this.sincronizarCuotas();

    const tablasDisponibles =
      this.syncFinanzasRemotoHabilitado &&
      !this.esTablaInexistenteSupabase('gastos') &&
      !this.esTablaInexistenteSupabase('ingresos') &&
      !this.esTablaInexistenteSupabase('cuotas');

    const sinErrores =
      resGastos.failed === 0 &&
      resIngresos.failed === 0 &&
      resCuotas.failed === 0;

    if (tablasDisponibles && sinErrores) {
      this.marcarBootstrapFinanzasCompletado(true);
      return true;
    }

    return false;
  }

  public habilitarSyncFinanzasRemoto(habilitar: boolean = true): void {
    this.syncFinanzasRemotoHabilitado = habilitar;
    if (habilitar) {
      this.tablasInexistentesSupabase.delete('gastos');
      this.tablasInexistentesSupabase.delete('ingresos');
      this.tablasInexistentesSupabase.delete('cuotas');
    } else {
      this.tablasInexistentesSupabase.add('gastos');
      this.tablasInexistentesSupabase.add('ingresos');
      this.tablasInexistentesSupabase.add('cuotas');
    }
  }

  public esTablaInexistenteSupabase(tabla: string): boolean {
    return this.tablasInexistentesSupabase.has(tabla);
  }

  /**
   * Detecta errores 404 / PGRST205 de PostgREST cuando una tabla no está desplegada en el schema remoto.
   */
  public esErrorTablaInexistente(error: unknown): boolean {
    if (!error) return false;
    const err = error as SupabaseErrorLike;
    const status = Number(err.status || err.statusCode || 0);
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || '').toLowerCase();
    const details = String(err.details || '').toLowerCase();
    // PGRST204 ("Could not find the '...' column ... in the schema cache") es columna inexistente, NO tabla inexistente
    if (code === 'PGRST204' || msg.includes('column')) {
      return false;
    }
    return (
      status === 404 ||
      code === 'PGRST205' ||
      msg.includes('schema cache') ||
      msg.includes('could not find the table') ||
      details.includes('could not find the table')
    );
  }

  public limpiarTablasInexistentes(): void {
    this.tablasInexistentesSupabase.clear();
    if (!this.syncFinanzasRemotoHabilitado) {
      this.tablasInexistentesSupabase.add('gastos');
      this.tablasInexistentesSupabase.add('ingresos');
      this.tablasInexistentesSupabase.add('cuotas');
    }
  }

  private registrarTablaInexistente(tabla: string): void {
    if (tabla === 'configuracion_usuario' || tabla === 'proyectos' || tabla === 'hitos_wbs' || tabla === 'tareas' || tabla === 'notas') {
      // REQ-SYNC-PROD-11-FIX: Las tablas canónicas de la suite PMO no se bloquean permanentemente en caliente
      return;
    }
    this.tablasInexistentesSupabase.add(tabla);
    if (tabla === 'gastos' || tabla === 'ingresos' || tabla === 'cuotas') {
      this.syncFinanzasRemotoHabilitado = false;
    }
  }

  private debeOmitirTablaRemota(tabla: string): boolean {
    if (tabla === 'configuracion_usuario') {
      return false;
    }
    if (tabla === 'gastos' || tabla === 'ingresos' || tabla === 'cuotas') {
      return !this.syncFinanzasRemotoHabilitado && this.tablasInexistentesSupabase.has(tabla);
    }
    return this.tablasInexistentesSupabase.has(tabla);
  }

  public limpiarCuarentenaFk(): void {
    this.registrosFkCuarentena.clear();
  }

  /**
   * REQ-SYNC-PROD-15-FIX: Auto-Recuperación de Cuarentena FK.
   * Rescata registros bloqueados previamente por errores 23503/409 en Dexie,
   * restaurando su sync_status a 'pending' para reintentar su sincronización en Supabase.
   */
  public async liberarRegistrosCuarentena(): Promise<void> {
    const tablas = [
      'metas_planes',
      'proyectos',
      'hitos_wbs',
      'tareas',
      'notas',
      'gastos',
      'ingresos',
      'cuotas',
      'actividades_personales',
      'subtareas',
      'subtareas_pasos',
      'planes_accion_hitos',
      'habitos_metas_vinculos',
      'habito_cumplimiento_logs',
      'decisiones_tradeoff',
      'riesgos_proyecto',
      'proyectos_relaciones',
      'tareas_proyectos_vinculos',
      'cuentas_financieras',
      'transferencias_financieras',
      'reglas_recurrencia_financiera',
      'registros_sueno',
      'configuracion_usuario'
    ];
    for (const t of tablas) {
      try {
        const tableRef = (db as unknown as Record<string, { where?: (idx: string) => { equals?: (val: string) => { modify?: (c: Record<string, unknown>) => Promise<number> } } }>)[t];
        if (tableRef && typeof tableRef.where === 'function') {
          const query = tableRef.where('sync_status');
          if (query && typeof query.equals === 'function') {
            const eq = query.equals('quarantined');
            if (eq && typeof eq.modify === 'function') {
              await eq.modify({ sync_status: 'pending' });
            }
          }
        }
      } catch {
        // Ignorar si la tabla o índice no está listo en el entorno
      }
    }
    this.registrosFkCuarentena.clear();
  }

  public estaEnCuarentenaFk(id: string): boolean {
    return this.registrosFkCuarentena.has(id);
  }

  /**
   * REQ-ARCH-75-EXEC: Detecta fallos de conectividad, caída de sockets o timeouts de red
   */
  public esErrorDeRed(error: unknown): boolean {
    if (!error) return false;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const err = error as SupabaseErrorLike | Error | string;
    const msg = String((err as Error)?.message || err || '').toLowerCase();
    const details = String((err as SupabaseErrorLike)?.details || '').toLowerCase();
    return (
      msg.includes('network') ||
      msg.includes('failed to fetch') ||
      msg.includes('connection_closed') ||
      msg.includes('err_connection') ||
      msg.includes('timeout') ||
      msg.includes('abort') ||
      details.includes('network') ||
      details.includes('connection')
    );
  }

  private initSupabaseClient() {
    try {
      this.supabase = getSupabase();
      if (this.supabase?.auth && typeof this.supabase.auth.onAuthStateChange === 'function') {
        try {
          this.supabase.auth.onAuthStateChange((_event, session) => {
            if (session?.user?.id && isUuid(session.user.id)) {
              this.setUserId(session.user.id);
            }
          });
        } catch (err) {
          console.warn('[SyncManager] Error al suscribir onAuthStateChange:', err);
        }
      }
    } catch (err) {
      console.warn('[SyncManager] Error al inicializar cliente Supabase:', err);
    }
  }

  public getSupabaseClient(): SupabaseClient | null {
    return this.supabase;
  }

  private setupNetworkListeners() {
    if (typeof window === 'undefined') return;

    // Reconexión Bidireccional Atómica: PULL primero y continuación a PUSH con aislamiento de fallos parciales (REQ-SYNC-PROD-08-FIX)
    window.addEventListener('online', async () => {
      console.log('[SyncManager] Conexión restablecida. Disparando sincronización bidireccional...');
      this.limpiarTablasInexistentes();
      this.setSyncState('syncing');
      this.reconectarRealtimeSiEsNecesario();
      try {
        const pullResult = await this.descargarDatosDescendientes();
        if (pullResult.fallidos > 0) {
          console.warn(`[SyncManager] Pull de reconexión registró ${pullResult.fallidos} tabla(s) fallida(s). Continuando hacia push pendiente.`);
        }
        await this.syncPendingRecords();
      } catch (err) {
        console.error('[SyncManager] Error en sincronización de reconexión:', err);
      }
    });

    window.addEventListener('offline', () => {
      console.log('[SyncManager] Sin conexión. Modo offline activo.');
      this.setSyncState('offline');
    });

    // Sincronización periódica cada 45 segundos si hay conexión (Blindaje contra pestañas en segundo plano REQ-FIX-08 y REQ-SYNC-PROD-08-FIX)
    setInterval(async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine && !this.isSyncing) {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          return;
        }
        try {
          const pullResult = await this.descargarDatosDescendientes();
          if (pullResult.fallidos > 0) {
            console.warn(`[SyncManager] Pull periódico registró ${pullResult.fallidos} tabla(s) fallida(s). Continuando hacia push pendiente.`);
          }
          await this.syncPendingRecords();
        } catch (err) {
          console.warn('[SyncManager] Error en intervalo periódico:', err);
        }
      }
    }, 45000);

    // REQ-ARCH-75-EXEC / REQ-FIX-SYNC-CALENDAR-02: Refresco por Ciclo de Vida con Throttle (Cooldown de 60s)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          const ahora = Date.now();
          if (ahora - this.ultimaSyncPorFocoMs >= this.COOLDOWN_FOCO_MS) {
            this.ultimaSyncPorFocoMs = ahora;
            this.reconectarRealtimeSiEsNecesario();
            this.sincronizarTodo().catch((err) => {
              console.warn('[SyncManager] Error al sincronizar en visibilitychange:', err);
            });
          }
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', () => {
        const ahora = Date.now();
        if (ahora - this.ultimaSyncPorFocoMs >= this.COOLDOWN_FOCO_MS) {
          this.ultimaSyncPorFocoMs = ahora;
          this.reconectarRealtimeSiEsNecesario();
          this.sincronizarTodo().catch((err) => {
            console.warn('[SyncManager] Error al sincronizar en window focus:', err);
          });
        }
      });
    }
  }

  /**
   * Configura las suscripciones WebSocket selectivas (Supabase Realtime)
   * REQ-SYNC-41-EXEC: Monitorea las 12 entidades operativas para paridad multi-dispositivo en tiempo real.
   */
  public setupRealtimeSubscriptions() {
    if (!this.supabase || typeof this.supabase.channel !== 'function') return;
    if (import.meta.env.VITE_SUPABASE_URL?.includes('mock')) return;

    try {
      // REQ-FIX-SYNC-CONSOLE-3X-01: Limpiar cualquier canal previo 'pmo-realtime-channel'
      // (ej. tras HMR de Vite o reconexiones por visibilitychange) antes de registrar callbacks postgres_changes.
      if (this.realtimeChannel) {
        this.destroyRealtimeSubscriptions();
      }
      if (typeof this.supabase.getChannels === 'function') {
        const canalesPrevios = this.supabase.getChannels() || [];
        for (const ch of canalesPrevios) {
          const topic = String((ch as { topic?: string })?.topic || '');
          if (topic === 'realtime:pmo-realtime-channel' || topic === 'pmo-realtime-channel') {
            if (typeof this.supabase.removeChannel === 'function') {
              void Promise.resolve(this.supabase.removeChannel(ch)).catch(() => {});
            } else if (typeof ch.unsubscribe === 'function') {
              try {
                ch.unsubscribe();
              } catch {
                // Silencioso
              }
            }
          }
        }
      }

      const tablasMonitoreadas = [
        'proyectos',
        'hitos_wbs',
        'tareas',
        'actividades_personales',
        'subtareas_pasos',
        'notas',
        'metas_planes',
        'planes_accion_hitos',
        'habitos_metas_vinculos',
        'habito_cumplimiento_logs',
        'gastos',
        'ingresos',
        'cuotas',
        'cuentas_financieras',
        'transferencias_financieras',
        'reglas_recurrencia_financiera',
        'registros_sueno',
        'ideas',
        'configuracion_usuario'
      ];
      let channel = this.supabase.channel('pmo-realtime-channel');
      const estadoCanal = String((channel as { state?: string })?.state || '');
      if (estadoCanal === 'joined' || estadoCanal === 'joining') {
        this.realtimeChannel = channel;
        return;
      }

      tablasMonitoreadas.forEach((tabla) => {
        channel = channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table: tabla },
          (payload: { eventType?: string; event?: string; new?: Record<string, unknown>; old?: Record<string, unknown>; table?: string }) => {
            this.handleRealtimeChange(tabla, payload);
          }
        );
      });

      channel.subscribe((status: string) => {
        this.handleRealtimeStatusChange(status);
      });

      this.realtimeChannel = channel;
    } catch (err) {
      console.warn('[SyncManager] Error al configurar suscripción Realtime:', err);
    }
  }

  /**
   * Manejador de eventos entrantes de Realtime con Filtro Anti-Eco, Inyección Inmediata Zero-Delay (REQ-SYNC-PROD-11-FIX),
   * Borrado Físico Propagado y Trailing-Edge Debounce secundario para integridad relacional.
   */
  public handleRealtimeChange(
    tabla: string,
    payload: { eventType?: string; event?: string; new?: Record<string, unknown>; old?: Record<string, unknown>; table?: string }
  ) {
    const recordId = String(payload?.new?.id || payload?.old?.id || '');

    // 1. Filtro Anti-Eco: si el registro fue empujado recientemente por este cliente, se ignora
    if (this.esEcoLocal(recordId)) {
      return;
    }

    const targetTable = payload?.table || tabla;
    const eventType = payload?.eventType || payload?.event;

    // REQ-SYNC-41-EXEC / REQ-SYNC-PROD-11-FIX: Propagación inmediata de DELETE para erradicar registros fantasma en todos los nodos
    if (eventType === 'DELETE') {
      const delId = String(payload?.old?.id || payload?.new?.id || '');
      if (delId) {
        const tblDelete = (db as unknown as Record<string, { delete?: (id: string) => Promise<unknown> }>)[targetTable];
        if (tblDelete && typeof tblDelete.delete === 'function') {
          tblDelete.delete(delId).catch(() => { });
        }
        const nowIso = new Date().toISOString();
        if (db.tombstones && typeof db.tombstones.put === 'function') {
          db.tombstones.put({
            id: delId,
            tabla: targetTable,
            tabla_afectada: targetTable,
            deleted_at: nowIso,
            fecha_eliminacion: nowIso,
            sync_status: 'synced'
          } as unknown as TombstoneRecord).catch(() => { });
        }
        if (db.sync_deletions && typeof db.sync_deletions.put === 'function') {
          db.sync_deletions.put({
            id: delId,
            tabla: targetTable,
            deleted_at: nowIso,
            sync_status: 'synced'
          } as unknown as TombstoneRecord).catch(() => { });
        }
      }
      return;
    }

    // PASO 1 - Inyección Inmediata en Dexie (Zero-Delay) ante INSERT o UPDATE
    if (payload?.new && (eventType === 'INSERT' || eventType === 'UPDATE')) {
      const rawNew = payload.new;
      const refDexie = (db as unknown as Record<string, { put?: (record: unknown) => Promise<unknown> }>)[targetTable];
      if (refDexie && typeof refDexie.put === 'function') {
        try {
          let registroSanitizado: unknown = {
            ...rawNew,
            sync_status: 'synced' as const
          };

          if (targetTable === 'notas') {
            registroSanitizado = sanitizarNotaInbound(rawNew);
          } else if (targetTable === 'actividades_personales') {
            registroSanitizado = sanitizarActividadInbound(rawNew);
          } else if (targetTable === 'subtareas_pasos') {
            registroSanitizado = sanitizarSubtareaInbound(rawNew);
          } else if (targetTable === 'hitos_wbs') {
            registroSanitizado = sanitizarHitoInbound(rawNew);
          } else if (targetTable === 'tareas') {
            registroSanitizado = sanitizarTareaInbound(rawNew);
          } else if (targetTable === 'ideas') {
            registroSanitizado = sanitizarIdeaInbound(rawNew);
          } else if (targetTable === 'registros_sueno') {
            registroSanitizado = sanitizarRegistroSuenoInbound(rawNew);
          } else if (targetTable === 'habito_cumplimiento_logs') {
            registroSanitizado = sanitizarHabitoLogInbound(rawNew);
          } else if (targetTable === 'metas_planes') {
            registroSanitizado = {
              ...rawNew,
              tipo_enfoque: rawNew.tipo_enfoque === 'PLAN_PROGRESIVO' ? 'PLAN_PROGRESIVO' : 'META_FINITA',
              sync_status: 'synced' as const
            };
          } else if (targetTable === 'configuracion_usuario') {
            registroSanitizado = {
              id: String(rawNew.id),
              codigo_legado: rawNew.codigo_legado ? String(rawNew.codigo_legado) : String(rawNew.id),
              valor: rawNew.valor !== undefined && rawNew.valor !== null ? rawNew.valor : {},
              updated_at: rawNew.updated_at || new Date().toISOString(),
              sync_status: 'synced' as const
            };
          }

          // Ejecución segura en Dexie: respetar tombstones locales y cambios offline 'pending'
          // (en entorno sin IndexedDB como Node/tests unitarios, mantener inyección síncrona Zero-Delay)
          const refConGet = refDexie as {
            get?: (id: string) => Promise<Record<string, unknown> | undefined>;
            put: (record: unknown) => Promise<unknown>;
          };
          const idEntrante = String(rawNew.id || '');
          const esTablaFinancieraCore =
            targetTable === 'gastos' || targetTable === 'ingresos' || targetTable === 'cuotas';

          if (typeof indexedDB === 'undefined') {
            const payloadInmediato = esTablaFinancieraCore
              ? this.preservarCamposLocalesFinanzas(targetTable, rawNew, undefined)
              : registroSanitizado;
            refConGet.put(payloadInmediato as Parameters<typeof refDexie.put>[0]).catch((putErr: unknown) => {
              console.warn(`[SyncManager] Aviso al inyectar realtime ${targetTable}:`, formatearErrorSync(putErr));
            });
          } else {
            const inyectarSeguro = async () => {
              if (idEntrante && db.tombstones && typeof db.tombstones.get === 'function') {
                const lapida = await db.tombstones.get(idEntrante).catch(() => undefined);
                if (lapida) return;
              }
              let localPrevio: Record<string, unknown> | undefined;
              if (idEntrante && typeof refConGet.get === 'function') {
                localPrevio = await refConGet.get(idEntrante).catch(() => undefined);
                if (localPrevio && localPrevio.sync_status === 'pending') {
                  return;
                }
                if (targetTable === 'metas_planes' && localPrevio && !rawNew.tipo_enfoque && localPrevio.tipo_enfoque) {
                  registroSanitizado = {
                    ...(registroSanitizado as Record<string, unknown>),
                    tipo_enfoque: localPrevio.tipo_enfoque
                  };
                }
              }
              if (targetTable === 'notas') {
                registroSanitizado = sanitizarNotaInbound(rawNew, localPrevio);
              } else if (targetTable === 'ideas') {
                registroSanitizado = sanitizarIdeaInbound(rawNew, localPrevio);
              } else if (esTablaFinancieraCore) {
                registroSanitizado = this.preservarCamposLocalesFinanzas(targetTable, rawNew, localPrevio);
              }
              await refConGet.put(registroSanitizado as Parameters<typeof refDexie.put>[0]);
            };
            inyectarSeguro().catch((putErr: unknown) => {
              console.warn(`[SyncManager] Aviso al inyectar realtime ${targetTable}:`, formatearErrorSync(putErr));
            });
          }
        } catch (prepErr) {
          console.warn(`[SyncManager] Error preparando registro realtime ${targetTable}:`, prepErr);
        }
      }
    }

    // 2. Acumular la tabla afectada para pull de INSERT / UPDATE (Fallback secundario para integridad)
    this.tablasPendientesRealtime.add(targetTable);

    // 3. Trailing-Edge Debounce (800ms) para amortiguar ráfagas concurrentes (Thundering Herd)
    if (this.realtimeDebounceTimer) {
      clearTimeout(this.realtimeDebounceTimer);
    }

    this.realtimeDebounceTimer = setTimeout(async () => {
      this.realtimeDebounceTimer = null;
      const tablasParaPull = Array.from(this.tablasPendientesRealtime);
      this.tablasPendientesRealtime.clear();

      if (tablasParaPull.length > 0) {
        try {
          await this.descargarDatosSelectivos(tablasParaPull);
        } catch (err) {
          console.error('[SyncManager] Error en pull selectivo Realtime:', err);
        }
      }
    }, 800);
  }

  /**
   * Telemetría de conexión WebSocket: actualiza el estado si el canal se degrada o reconecta
   */
  public handleRealtimeStatusChange(status: string) {
    if (status === 'SUBSCRIBED') {
      if (this.syncState === 'reconnecting' || this.syncState === 'error') {
        this.setSyncState('synced');
      }
    } else if (status === 'CHANNEL_ERROR' || status === 'CLOSED' || status === 'TIMED_OUT') {
      const isExplicitOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      if (!this.isSyncing && !isExplicitOffline) {
        this.setSyncState('reconnecting');
      }
    }
  }

  /**
   * Limpieza defensiva de suscripciones y timers
   */
  public destroyRealtimeSubscriptions() {
    if (this.realtimeDebounceTimer) {
      clearTimeout(this.realtimeDebounceTimer);
      this.realtimeDebounceTimer = null;
    }
    if (this.realtimeChannel) {
      const canalPrevio = this.realtimeChannel;
      this.realtimeChannel = null;
      try {
        if (this.supabase && typeof this.supabase.removeChannel === 'function') {
          void Promise.resolve(this.supabase.removeChannel(canalPrevio)).catch(() => {});
        } else if (typeof canalPrevio.unsubscribe === 'function') {
          canalPrevio.unsubscribe();
        }
      } catch (err) {
        console.debug('[SyncManager] Excepción al desuscribir canal Realtime:', err);
      }
    }
  }

  /**
   * REQ-MOBILE-47-EXEC: Reconecta proactivamente las suscripciones de Supabase Realtime
   * si el canal se cerró silenciosamente por suspensión de pestañas en móvil, timeout o reconexión de red.
   */
  public reconectarRealtimeSiEsNecesario(): void {
    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) return;
    const channelState = this.realtimeChannel?.state;
    if (!this.realtimeChannel || channelState !== 'joined') {
      if (import.meta.env.DEV) {
        console.log(`[SyncManager] Canal Realtime en estado "${channelState || 'null'}". Reconectando suscripciones...`);
      }
      this.destroyRealtimeSubscriptions();
      this.setupRealtimeSubscriptions();
    }
  }

  public subscribe(listener: (state: SyncState) => void): () => void {
    this.listeners.push(listener);
    listener(this.syncState);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private setSyncState(newState: SyncState) {
    this.syncState = newState;
    this.listeners.forEach((l) => l(newState));
  }

  public getStatus(): SyncState {
    return this.syncState;
  }

  // ============================================================================
  // HELPERS DE TOLERANCIA Y RESOLUCIÓN LWW (LAST-WRITE-WINS)
  // ============================================================================

  /**
   * Obtiene la cantidad de reintentos consecutivos acumulados por un registro en la sesión.
   */
  public getRecordRetryCount(id: string): number {
    return this.recordRetryCount.get(String(id)) || 0;
  }

  /**
   * Reinicia el conteo de reintentos de un registro (o de todos si no se pasa id).
   */
  public resetRecordRetryCount(id?: string): void {
    if (id) {
      this.recordRetryCount.delete(String(id));
    } else {
      this.recordRetryCount.clear();
    }
  }

  /**
   * Registra un fallo de sincronización por registro e incrementa su contador de reintentos.
   * Si alcanza MAX_RETRY_COUNT (3), activa el circuit breaker y loguea una advertencia.
   */
  public registrarFalloRegistro(id: string, tabla?: string, _err?: unknown): void {
    if (!id) return;
    const key = String(id);
    const count = (this.recordRetryCount.get(key) || 0) + 1;
    this.recordRetryCount.set(key, count);
    if (count >= SyncManager.MAX_RETRY_COUNT) {
      console.warn(
        `[SyncManager] Circuit Breaker: El registro ${tabla || 'entidad'} (${key}) alcanzó ` +
        `${count} reintentos fallidos consecutivos. Se omite temporalmente del ciclo automático.`
      );
    }
  }

  /**
   * Limpia el contador de reintentos al tener éxito la sincronización de un registro.
   */
  public registrarExitoRegistro(id: string): void {
    if (!id) return;
    this.recordRetryCount.delete(String(id));
  }

  /**
   * Resuelve registros en cola de sincronización ('pending' o 'error' para reintentos con backoff).
   * Compatible con mocks de pruebas unitarias que sólo implementen .equals().
   * Descarta permanentemente registros en estado 'quarantined' (REQ-WEB-01), en registrosFkCuarentena
   * o que hayan alcanzado el umbral MAX_RETRY_COUNT (3) del Circuit Breaker (REQ-HARDENING-P0-01).
   */
  public async obtenerRegistrosPendientes<T extends { id?: string; sync_status?: string } = { id?: string; sync_status?: string }>(
    tableRef: Table<T, string> | {
      where: (col: string) => {
        anyOf?: (values: string[]) => { toArray: () => Promise<T[]> };
        equals?: (value: string) => { toArray: () => Promise<T[]> };
      };
      toArray?: () => Promise<T[]>;
    }
  ): Promise<T[]> {
    let records: T[] = [];
    try {
      const w = tableRef.where('sync_status');
      if (typeof w.anyOf === 'function') {
        records = await w.anyOf(['pending', 'error']).toArray();
      } else if (typeof w.equals === 'function') {
        records = await w.equals('pending').toArray();
      } else if (typeof tableRef.toArray === 'function') {
        records = (await tableRef.toArray()).filter(
          (r: T) => r.sync_status === 'pending' || r.sync_status === 'error'
        );
      }
    } catch {
      try {
        const w = tableRef.where('sync_status');
        if (w && typeof w.equals === 'function') {
          records = await w.equals('pending').toArray();
        }
      } catch {
        records = [];
      }
    }

    return records.filter((r: T) => {
      if (!r) return false;
      if (r.sync_status === 'quarantined' || r.sync_status === 'synced') return false;
      if (r.id && this.registrosFkCuarentena.has(String(r.id))) return false;
      if (r.id && (this.recordRetryCount.get(String(r.id)) || 0) >= SyncManager.MAX_RETRY_COUNT) {
        return false;
      }
      return true;
    });
  }

  /**
   * Conteo seguro de registros pendientes o en error (excluye registros en cuarentena)
   */
  public async contarPendientes(
    tableRef: Table<{ id?: string; sync_status?: string }, string> | {
      where: (col: string) => {
        anyOf?: (values: string[]) => { toArray: () => Promise<{ id?: string; sync_status?: string }[]> };
        equals?: (value: string) => { toArray: () => Promise<{ id?: string; sync_status?: string }[]> };
      };
      toArray?: () => Promise<{ id?: string; sync_status?: string }[]>;
    }
  ): Promise<number> {
    try {
      const pending = await this.obtenerRegistrosPendientes(tableRef);
      return pending.length;
    } catch {
      return 0;
    }
  }

  /**
   * REQ-SYNC-PROD-06-FIX: Reconcilia el Primary Key 'id' (UUID) con la fila remota en Supabase
   * antes de ejecutar .upsert(..., { onConflict: 'codigo_legado' }).
   * Si el registro ya existe en la nube con un UUID distinto, conserva el UUID remoto
   * para evitar errores 409 Conflict / 23503 por intento de sobrescribir una Primary Key existente.
   */
  private async reconciliarPayloadIdRemoto<T extends { id?: string; codigo_legado?: string }>(
    tabla: string,
    payload: T
  ): Promise<T> {
    if (!this.supabase || !payload?.codigo_legado) return payload;
    if (import.meta.env.VITE_SUPABASE_URL?.includes('mock')) return payload;
    if (this.debeOmitirTablaRemota(tabla)) return payload;

    try {
      const tableQuery = this.supabase.from(tabla);
      if (typeof tableQuery.select !== 'function') return payload;

      const selectBuilder = tableQuery.select('id');
      if (!selectBuilder || typeof selectBuilder.eq !== 'function') return payload;

      const eqBuilder = selectBuilder.eq('codigo_legado', payload.codigo_legado);
      if (!eqBuilder || typeof eqBuilder.maybeSingle !== 'function') return payload;

      const { data: remoto, error } = await eqBuilder.maybeSingle();
      if (error) {
        if (this.esErrorTablaInexistente(error)) {
          this.registrarTablaInexistente(tabla);
        }
        return payload;
      }

      if (remoto?.id && isUuid(remoto.id)) {
        return { ...payload, id: remoto.id };
      }
    } catch {
      // Tolerar mocks de pruebas unitarias que solo implementan .upsert()
    }
    return payload;
  }

  // ============================================================================
  // MÉTODOS MODULARES DE REPLICACIÓN PUSH (13 ENTIDADES OPERATIVAS)
  // ============================================================================

  /**
   * Detecta errores irrecuperables de sintaxis UUID en PostgreSQL (`22P02` / HTTP `400`)
   * para purgar tombstones huérfanos en lugar de disparar el Circuit Breaker (REQ-FIX-SYNC-TOMBSTONE-UUID-01).
   */
  public esErrorSintaxisUuid(error: unknown): boolean {
    if (!error) return false;
    const err = error as SupabaseErrorLike;
    const code = String(err.code || '').toUpperCase();
    const status = Number(err.status || err.statusCode || 0);
    const msg = `${err.message || ''} ${err.details || ''} ${err.hint || ''}`.toLowerCase();
    return (
      code === '22P02' ||
      msg.includes('22p02') ||
      msg.includes('invalid input syntax for type uuid') ||
      (status === 400 && msg.includes('uuid'))
    );
  }

  /**
   * 0. Sincroniza lápidas de registros eliminados hacia Supabase (Tombstones Push / sync_deletions)
   * Previene resurrección remota y garantiza la consistencia del borrado físico (REQ-BUGFIX-74-EXEC / REQ-FIX-SYNC-TOMBSTONE-UUID-01).
   */
  public async sincronizarTombstones(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    if (!db.tombstones && !db.sync_deletions) return result;

    const pendingMap = new Map<string, TombstoneRecord>();

    if (db.tombstones && typeof db.tombstones.toArray === 'function') {
      const pendingTomb = await this.obtenerRegistrosPendientes<TombstoneRecord>(db.tombstones);
      pendingTomb.forEach((t) => pendingMap.set(t.id, t));
    }

    if (db.sync_deletions && typeof db.sync_deletions.toArray === 'function') {
      const pendingDels = await this.obtenerRegistrosPendientes<TombstoneRecord>(db.sync_deletions);
      pendingDels.forEach((t) => {
        if (!pendingMap.has(t.id)) {
          pendingMap.set(t.id, t);
        }
      });
    }

    const pending = Array.from(pendingMap.values());
    if (pending.length === 0) return result;

    const limpiarColaLocal = async (id: string) => {
      if (db.sync_deletions && typeof db.sync_deletions.delete === 'function') {
        await db.sync_deletions.delete(id).catch(() => { });
      }
    };

    const purgarTombstoneHuerfano = async (tombstone: TombstoneRecord, motivo: string) => {
      console.warn(
        `[SyncManager] Purgando tombstone no-UUID huérfano (${tombstone.tabla}:${tombstone.id}) — ${motivo}`
      );
      if (db.tombstones && typeof db.tombstones.delete === 'function') {
        await db.tombstones.delete(tombstone.id).catch(async () => {
          if (typeof db.tombstones.update === 'function') {
            await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
          }
        });
      } else if (db.tombstones && typeof db.tombstones.update === 'function') {
        await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
      }
      await limpiarColaLocal(tombstone.id);
      this.registrarExitoRegistro(tombstone.id);
    };

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all([
        ...pending.map((t) => (db.tombstones && typeof db.tombstones.update === 'function' ? db.tombstones.update(t.id, { sync_status: 'synced' }).catch(() => { }) : Promise.resolve())),
        ...pending.map((t) => limpiarColaLocal(t.id))
      ]);
      result.success = pending.length;
      return result;
    }

    for (const tombstone of pending) {
      if (this.debeOmitirTablaRemota(tombstone.tabla)) {
        if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
        await limpiarColaLocal(tombstone.id);
        result.success++;
        continue;
      }

      const registroId = String(tombstone.id || '').trim();
      if (!registroId) {
        await purgarTombstoneHuerfano(tombstone, 'ID vacío');
        result.success++;
        continue;
      }

      const esUuid = esUuidValido(registroId);
      let columnaFiltro: 'id' | 'codigo_legado' = 'id';

      if (!esUuid) {
        if (TABLAS_CON_CODIGO_LEGADO.has(tombstone.tabla)) {
          columnaFiltro = 'codigo_legado';
        } else {
          await purgarTombstoneHuerfano(
            tombstone,
            `tabla "${tombstone.tabla}" no soporta columna codigo_legado para ID no-UUID`
          );
          result.success++;
          continue;
        }
      }

      try {
        this.registrarPushedId(registroId);
        const { error } = await this.supabase
          .from(tombstone.tabla)
          .delete()
          .eq(columnaFiltro, registroId);

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tombstone.tabla);
            if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
            await limpiarColaLocal(tombstone.id);
            result.success++;
          } else if (this.esErrorSintaxisUuid(error)) {
            await purgarTombstoneHuerfano(tombstone, 'error PostgreSQL 22P02 / sintaxis UUID inválida');
            result.success++;
          } else {
            console.error(
              `[SyncManager] Error al sincronizar tombstone en Supabase (${tombstone.tabla}:${tombstone.id}):`,
              error
            );
            if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'error' }).catch(() => { });
            this.registrarFalloRegistro(tombstone.id, 'tombstones', error);
            result.failed++;
          }
        } else {
          this.registrarExitoRegistro(tombstone.id);
          if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
          await limpiarColaLocal(tombstone.id);
          result.success++;
        }
      } catch (err) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tombstone.tabla);
          if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'synced' }).catch(() => { });
          await limpiarColaLocal(tombstone.id);
          result.success++;
        } else if (this.esErrorSintaxisUuid(err)) {
          await purgarTombstoneHuerfano(tombstone, 'excepción PostgreSQL 22P02 / sintaxis UUID inválida');
          result.success++;
        } else {
          console.error(
            `[SyncManager] Excepción al sincronizar tombstone (${tombstone.tabla}:${tombstone.id}):`,
            err
          );
          if (db.tombstones && typeof db.tombstones.update === 'function') await db.tombstones.update(tombstone.id, { sync_status: 'error' }).catch(() => { });
          this.registrarFalloRegistro(tombstone.id, 'tombstones', err);
          result.failed++;
        }
      }
    }

    return result;
  }

  /**
   * 1. Sincroniza proyectos pendientes aplicando sanitización, LWW e idempotencia
   */
  public async sincronizarProyectos(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<ProyectoRecord>(db.proyectos);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((p) => db.proyectos.update(p.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const proy of pending) {
      if (this.registrosFkCuarentena.has(proy.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarProyectoPayload(proy, this.currentUserId);
        const payload = await this.reconciliarPayloadIdRemoto('proyectos', rawPayload);
        this.registrarPushedId(proy.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('proyectos')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('proyectos', proy.id, proy.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar proyecto:', proy.codigo_legado, formatearErrorSync(error));
            await db.proyectos.update(proy.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(proy.id, 'proyectos', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(proy.id);
          await db.proyectos.update(proy.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('proyectos', proy.id, proy.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar proyecto:', proy.codigo_legado, formatearErrorSync(err));
          await db.proyectos.update(proy.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(proy.id, 'proyectos', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 2. Sincroniza hitos WBS pendientes resolviendo la FK de proyecto_id y LWW
   */
  public async sincronizarHitos(proyectoMap?: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<HitoWbsRecord>(db.hitos_wbs);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((h) => db.hitos_wbs.update(h.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const map = proyectoMap || (await this.construirMapaProyectos());

    for (const hito of pending) {
      if (this.registrosFkCuarentena.has(hito.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarHitoPayload(hito, map, this.currentUserId);
        if (!rawPayload.proyecto_id) {
          console.warn('[SyncManager] Hito sin proyecto_id UUID resuelto, cuarentena en Dexie:', hito.codigo_legado);
          this.registrosFkCuarentena.add(hito.id);
          await db.hitos_wbs.update(hito.id, { sync_status: 'quarantined' });
          result.failed++;
          continue;
        }

        const payload = await this.reconciliarPayloadIdRemoto('hitos_wbs', rawPayload);
        this.registrarPushedId(hito.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('hitos_wbs')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('hitos_wbs', hito.id, hito.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar hito:', hito.codigo_legado, formatearErrorSync(error));
            await db.hitos_wbs.update(hito.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(hito.id, 'hitos_wbs', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(hito.id);
          await db.hitos_wbs.update(hito.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('hitos_wbs', hito.id, hito.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar hito:', hito.codigo_legado, formatearErrorSync(err));
          await db.hitos_wbs.update(hito.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(hito.id, 'hitos_wbs', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 3. Sincroniza tareas WBS y tareas sueltas pendientes resolviendo FKs opcionales de proyecto_id e hito_id y LWW
   * REQ-FIX-SYNC-TAREAS-CUARENTENA-01: Soporta tareas sueltas (proyecto_id: null, hito_id: null)
   * y sanea tareas semilla/huérfanas sin provocar bucles de cuarentena ni ruido en consola.
   */
  public async sincronizarTareas(
    proyectoMap?: Map<string, string>,
    hitoMap?: Map<string, string>
  ): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<TareaRecord>(db.tareas);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((t) => db.tareas.update(t.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const pMap = proyectoMap || (await this.construirMapaProyectos());
    const hMap = hitoMap || (await this.construirMapaHitos());
    const tMap = await this.construirMapaTareas().catch(() => new Map<string, string>());

    // Mapa auxiliar de códigos de proyectos locales reales (no semilla sintética) para distinguir
    // proyectos pendientes de resolución vs. proyectos eliminados/huérfanos.
    const proyectosLocalesReales = new Set<string>();
    try {
      const todosProy = await db.proyectos.toArray();
      for (const p of todosProy) {
        if (p?.codigo_legado && !esIdSemillaSintetico(p.id)) {
          proyectosLocalesReales.add(String(p.codigo_legado).trim().toUpperCase());
        }
      }
    } catch {
      // Fallback seguro en entornos mockeados sin toArray
    }

    const tareasHuerfanasPurgadas: string[] = [];
    const tareasPendientesFk: string[] = [];
    const tareasBloqueadasNotNull: string[] = [];

    for (const tarea of pending) {
      if (this.registrosFkCuarentena.has(tarea.id)) {
        continue;
      }
      try {
        const proyCod = String(tarea.proyecto_codigo || '').trim();
        const hitoCod = String(tarea.hito_codigo || '').trim();
        const esSemillaSintetica = esIdSemillaSintetico(tarea.id);
        const esTerminal =
          tarea.estado_tarea === '05_Archivado' ||
          tarea.archivado === true ||
          tarea.estado_tarea === '04_Completado';

        const rawPayload = sanitizarTareaPayload(tarea, pMap, hMap, this.currentUserId, tMap);

        const faltaProyRequerido = proyCod !== '' && !rawPayload.proyecto_id;
        const faltaHitoRequerido = hitoCod !== '' && !rawPayload.hito_id;

        // Caso 1: Registro semilla sintético (t0000000-...) cuyo padre proyecto/hito no existe en Supabase
        if (esSemillaSintetica && (faltaProyRequerido || faltaHitoRequerido)) {
          await db.tareas.delete(tarea.id).catch(() => { });
          this.registrosFkCuarentena.delete(tarea.id);
          tareasHuerfanasPurgadas.push(tarea.codigo_legado || tarea.id);
          continue;
        }

        // Caso 2: Tarea con proyecto_codigo que ya no tiene UUID resuelto en pMap
        if (faltaProyRequerido) {
          const existeProyRealLocal = proyectosLocalesReales.has(proyCod.toUpperCase());
          if (existeProyRealLocal) {
            this.registrosFkCuarentena.add(tarea.id);
            await db.tareas.update(tarea.id, { sync_status: 'quarantined' });
            tareasPendientesFk.push(tarea.codigo_legado || tarea.id);
            result.failed++;
            continue;
          }

          // Proyecto padre eliminado: si es terminal/archivada se purga; si es activa se desvincula a tarea suelta
          if (esTerminal) {
            await db.tareas.delete(tarea.id).catch(() => { });
            this.registrosFkCuarentena.delete(tarea.id);
            tareasHuerfanasPurgadas.push(tarea.codigo_legado || tarea.id);
            continue;
          }

          await db.tareas.update(tarea.id, {
            proyecto_codigo: '',
            proyecto_id: undefined,
            hito_codigo: '',
            hito_id: undefined
          }).catch(() => { });
          rawPayload.proyecto_id = null;
          rawPayload.hito_id = null;
        } else if (faltaHitoRequerido) {
          // Caso 3: Hito WBS eliminado/inexistente -> desvincular hito y sincronizar con hito_id: null
          await db.tareas.update(tarea.id, {
            hito_codigo: '',
            hito_id: undefined
          }).catch(() => { });
          rawPayload.hito_id = null;
        }

        const payload = await this.reconciliarPayloadIdRemoto('tareas', rawPayload);
        this.registrarPushedId(tarea.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('tareas')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          const errObj = error as SupabaseErrorLike;
          const errMsgLower = `${errObj.message || ''} ${errObj.details || ''}`.toLowerCase();
          const esNotNullProyectoOHito =
            errObj.code === '23502' &&
            (errMsgLower.includes('proyecto_id') || errMsgLower.includes('hito_id'));

          if (esNotNullProyectoOHito) {
            this.registrosFkCuarentena.add(tarea.id);
            await db.tareas.update(tarea.id, { sync_status: 'quarantined' });
            tareasBloqueadasNotNull.push(tarea.codigo_legado || tarea.id);
          } else if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('tareas', tarea.id, tarea.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar tarea:', tarea.codigo_legado, error);
            await db.tareas.update(tarea.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(tarea.id, 'tareas', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(tarea.id);
          await db.tareas.update(tarea.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('tareas', tarea.id, tarea.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar tarea:', tarea.codigo_legado, err);
          await db.tareas.update(tarea.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(tarea.id, 'tareas', err);
        result.failed++;
      }
    }

    if (tareasHuerfanasPurgadas.length > 0) {
      console.warn(
        `[SyncManager] ${tareasHuerfanasPurgadas.length} tarea(s) huérfana(s)/semilla purgadas de Dexie: ${tareasHuerfanasPurgadas.join(', ')}`
      );
    }
    if (tareasPendientesFk.length > 0) {
      console.warn(
        `[SyncManager] ${tareasPendientesFk.length} tarea(s) en cuarentena esperando UUID de proyecto: ${tareasPendientesFk.join(', ')}`
      );
    }
    if (tareasBloqueadasNotNull.length > 0) {
      console.warn(
        `[SyncManager] ${tareasBloqueadasNotNull.length} tarea(s) suelta(s) rechazadas por NOT NULL en Supabase (aplica migración 20261211000001_tareas_nullable_proyecto_hito.sql): ${tareasBloqueadasNotNull.join(', ')}`
      );
    }

    return result;
  }

  /**
   * 4. Sincroniza actividades personales (hábitos y rutinas) con LWW
   */
  public async sincronizarActividades(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<ActividadPersonal>(db.actividades_personales);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((a) => db.actividades_personales.update(a.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const act of pending) {
      if (this.registrosFkCuarentena.has(act.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarActividadPayload(act, this.currentUserId);
        const payload = await this.reconciliarPayloadIdRemoto('actividades_personales', rawPayload);
        this.registrarPushedId(act.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('actividades_personales')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('actividades_personales', act.id, act.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar actividad:', act.codigo_legado, formatearErrorSync(error));
            await db.actividades_personales.update(act.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(act.id, 'actividades_personales', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(act.id);
          await db.actividades_personales.update(act.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('actividades_personales', act.id, act.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar actividad:', act.codigo_legado, formatearErrorSync(err));
          await db.actividades_personales.update(act.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(act.id, 'actividades_personales', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 5. Sincroniza subtareas y pasos enlazando tarea_id o actividad_id con LWW
   */
  public async sincronizarSubtareas(
    tareaMap?: Map<string, string>,
    actividadMap?: Map<string, string>
  ): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<SubtareaPaso>(db.subtareas_pasos);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((s) => db.subtareas_pasos.update(s.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const tMap = tareaMap || (await this.construirMapaTareas());
    const aMap = actividadMap || (await this.construirMapaActividades());

    for (const sub of pending) {
      if (this.registrosFkCuarentena.has(sub.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarSubtareaPayload(sub, tMap, aMap, this.currentUserId);
        if (!rawPayload.tarea_id && !rawPayload.actividad_id) {
          console.warn('[SyncManager] Subtarea sin padre UUID resuelto, cuarentena en Dexie:', sub.codigo_legado);
          this.registrosFkCuarentena.add(sub.id);
          await db.subtareas_pasos.update(sub.id, { sync_status: 'quarantined' });
          result.failed++;
          continue;
        }

        const payload = await this.reconciliarPayloadIdRemoto('subtareas_pasos', rawPayload);
        this.registrarPushedId(sub.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('subtareas_pasos')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('subtareas_pasos', sub.id, sub.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar subtarea:', sub.codigo_legado, formatearErrorSync(error));
            await db.subtareas_pasos.update(sub.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(sub.id, 'subtareas_pasos', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(sub.id);
          await db.subtareas_pasos.update(sub.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('subtareas_pasos', sub.id, sub.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar subtarea:', sub.codigo_legado, formatearErrorSync(err));
          await db.subtareas_pasos.update(sub.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(sub.id, 'subtareas_pasos', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 6. Sincroniza metas y planes cuantitativos/cualitativos con LWW
   */
  public async sincronizarMetasPlanes(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<MetaPlanRecord>(db.metas_planes);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((m) => db.metas_planes.update(m.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const meta of pending) {
      if (this.registrosFkCuarentena.has(meta.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarMetaPlanPayload(meta, this.currentUserId);
        const payload = await this.reconciliarPayloadIdRemoto('metas_planes', rawPayload);
        this.registrarPushedId(meta.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('metas_planes')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('metas_planes', meta.id, meta.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar meta:', meta.codigo_legado, formatearErrorSync(error));
            await db.metas_planes.update(meta.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(meta.id, 'metas_planes', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(meta.id);
          await db.metas_planes.update(meta.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('metas_planes', meta.id, meta.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar meta:', meta.codigo_legado, formatearErrorSync(err));
          await db.metas_planes.update(meta.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(meta.id, 'metas_planes', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 7. Sincroniza hitos del plan de acción secuenciales con LWW
   */
  public async sincronizarHitosPlan(metaMap?: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<HitoPlanRecord>(db.planes_accion_hitos);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((h) => db.planes_accion_hitos.update(h.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const mMap = metaMap || (await this.construirMapaMetas());

    for (const hito of pending) {
      if (this.registrosFkCuarentena.has(hito.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarHitoPlanPayload(hito, mMap, this.currentUserId);
        if (!rawPayload.meta_id) {
          console.warn('[SyncManager] Hito de plan sin meta_id UUID resuelto, cuarentena en Dexie:', hito.codigo_legado);
          this.registrosFkCuarentena.add(hito.id);
          await db.planes_accion_hitos.update(hito.id, { sync_status: 'quarantined' });
          result.failed++;
          continue;
        }

        const payload = await this.reconciliarPayloadIdRemoto('planes_accion_hitos', rawPayload);
        this.registrarPushedId(hito.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('planes_accion_hitos')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('planes_accion_hitos', hito.id, hito.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar hito de plan:', hito.codigo_legado, formatearErrorSync(error));
            await db.planes_accion_hitos.update(hito.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(hito.id, 'planes_accion_hitos', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(hito.id);
          await db.planes_accion_hitos.update(hito.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('planes_accion_hitos', hito.id, hito.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar hito de plan:', hito.codigo_legado, formatearErrorSync(err));
          await db.planes_accion_hitos.update(hito.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(hito.id, 'planes_accion_hitos', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 8. Sincroniza vínculos N:M entre hábitos y metas
   */
  public async sincronizarVinculosMeta(
    actividadMap?: Map<string, string>,
    metaMap?: Map<string, string>
  ): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<HabitoMetaVinculo>(db.habitos_metas_vinculos);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((v) => db.habitos_metas_vinculos.update(v.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const aMap = actividadMap || (await this.construirMapaActividades());
    const mMap = metaMap || (await this.construirMapaMetas());

    for (const vinculo of pending) {
      if (this.registrosFkCuarentena.has(vinculo.id)) {
        continue;
      }
      try {
        const payload = sanitizarVinculoPayload(vinculo, aMap, mMap, this.currentUserId);
        if (!payload.habito_id || !payload.meta_id) {
          console.warn('[SyncManager] Vínculo hábito-meta sin UUIDs resueltos, cuarentena en Dexie:', vinculo.id);
          this.registrosFkCuarentena.add(vinculo.id);
          await db.habitos_metas_vinculos.update(vinculo.id, { sync_status: 'quarantined' });
          result.failed++;
          continue;
        }

        this.registrarPushedId(vinculo.id);
        const { error } = await this.supabase
          .from('habitos_metas_vinculos')
          .upsert(payload, { onConflict: 'habito_id,meta_id' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('habitos_metas_vinculos', vinculo.id, vinculo.id, error);
          } else {
            console.error('[SyncManager] Error al sincronizar vínculo hábito-meta:', vinculo.id, formatearErrorSync(error));
            await db.habitos_metas_vinculos.update(vinculo.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(vinculo.id, 'habitos_metas_vinculos', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(vinculo.id);
          await db.habitos_metas_vinculos.update(vinculo.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('habitos_metas_vinculos', vinculo.id, vinculo.id, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar vínculo hábito-meta:', vinculo.id, formatearErrorSync(err));
          await db.habitos_metas_vinculos.update(vinculo.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(vinculo.id, 'habitos_metas_vinculos', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 8b. Sincroniza logs de cumplimiento de hábitos (REQ-HABITOS-06)
   */
  public async sincronizarLogsHabito(actividadMap: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    if (this.debeOmitirTablaRemota('habito_cumplimiento_logs')) return result;
    if (!db.habito_cumplimiento_logs) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      const pendingMock = await this.obtenerRegistrosPendientes<HabitoLogRecord>(db.habito_cumplimiento_logs);
      if (pendingMock.length === 0) return result;
      await Promise.all(
        pendingMock.map((l) => db.habito_cumplimiento_logs.update(l.id, { sync_status: 'synced' }))
      );
      result.success = pendingMock.length;
      return result;
    }

    // REQ-HABITOS-11: Desbloqueo Local-First respaldado por migración RLS/FK
    // (20261224000002_habitos_metas_logs_rls_local_first.sql) y debeOmitirTablaRemota.
    const activeUserId = (await this.resolverUsuarioActivo()) || DEFAULT_USER_ID;

    // Rescatar logs que hubieran quedado en 'quarantined' por FK user_id en ciclos previos
    try {
      const q = db.habito_cumplimiento_logs.where('sync_status');
      if (q && typeof q.equals === 'function') {
        const eq = q.equals('quarantined');
        if (eq && typeof eq.modify === 'function') {
          await eq.modify({ sync_status: 'pending' });
        }
      }
    } catch {
      // Tolerancia en entornos mock/test
    }

    const pending = await this.obtenerRegistrosPendientes<HabitoLogRecord>(db.habito_cumplimiento_logs);
    if (pending.length === 0) return result;

    for (const log of pending) {
      if (this.registrosFkCuarentena.has(log.id)) continue;

      try {
        const habitoIdRemoto =
          actividadMap.get(log.habito_id) ||
          actividadMap.get(String(log.habito_id).toUpperCase()) ||
          (isUuid(log.habito_id) ? log.habito_id : '');

        if (!habitoIdRemoto || !isUuid(habitoIdRemoto)) {
          await db.habito_cumplimiento_logs.update(log.id, { sync_status: 'quarantined' });
          result.failed++;
          continue;
        }

        const payload = sanitizarHabitoLogPayload(log, habitoIdRemoto, activeUserId);
        const { error } = await this.supabase
          .from('habito_cumplimiento_logs')
          .upsert(payload, { onConflict: 'id' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente('habito_cumplimiento_logs');
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('habito_cumplimiento_logs', log.id, log.id, error);
          } else {
            console.error('[SyncManager] Error al sincronizar log de hábito:', log.id, formatearErrorSync(error));
            await db.habito_cumplimiento_logs.update(log.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(log.id, 'habito_cumplimiento_logs', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(log.id);
          this.registrarPushedId(log.id);
          await db.habito_cumplimiento_logs.update(log.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente('habito_cumplimiento_logs');
          break;
        }
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('habito_cumplimiento_logs', log.id, log.id, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar log de hábito:', log.id, formatearErrorSync(err));
          await db.habito_cumplimiento_logs.update(log.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(log.id, 'habito_cumplimiento_logs', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * Helper compartido para tablas financieras opcionales ('gastos', 'ingresos', 'cuotas')
   * con aislamiento automático ante 404 / PGRST205 y preservación local-first en Dexie.
   */
  private async sincronizarTablaFinancieraOpcional<T extends { id: string; codigo_legado?: string; sync_status?: string }>(
    tabla:
      | 'gastos'
      | 'ingresos'
      | 'cuotas'
      | 'cuentas_financieras'
      | 'transferencias_financieras'
      | 'reglas_recurrencia_financiera',
    etiquetaSingular: string,
    refDexie: {
      update: (id: string, changes: Record<string, unknown>) => Promise<number>;
      where: (col: string) => { anyOf?: (v: string[]) => { toArray: () => Promise<T[]> }; equals?: (v: string) => { toArray: () => Promise<T[]> } };
      toArray?: () => Promise<T[]>;
    },
    sanitizar: (item: T, userId: string) => Record<string, unknown> | null
  ): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    if (this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<T>(refDexie);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((item) => refDexie.update(item.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const item of pending) {
      if (this.registrosFkCuarentena.has(item.id)) {
        continue;
      }
      try {
        const activeUserId = await this.resolverUsuarioActivo();
        const rawPayload = sanitizar(item, activeUserId);
        if (!rawPayload) {
          if (import.meta.env.DEV) {
            console.warn(`[SyncManager] Payload inválido omitido en ${tabla}:`, item.codigo_legado || item.id);
          }
          result.failed++;
          continue;
        }
        const payload = await this.reconciliarPayloadIdRemoto(tabla, rawPayload);
        const idFinal = isUuid(payload?.id) ? String(payload.id) : (isUuid(item.id) ? item.id : undefined);
        const payloadFinal = idFinal ? { ...payload, id: idFinal } : payload;
        this.registrarPushedId(item.id);
        if (idFinal) this.registrarPushedId(idFinal);
        // REQ-FIX-SYNC-CONSOLE-3X-01: Tablas canónicas (gastos, ingresos, cuotas) tienen PRIMARY KEY (id)
        const { error } = await this.supabase
          .from(tabla)
          .upsert(payloadFinal, { onConflict: 'id' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tabla);
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError(tabla, item.id, item.codigo_legado || item.id, error);
          } else {
            console.error(`[SyncManager] Error al sincronizar ${etiquetaSingular}:`, item.codigo_legado || item.id, formatearErrorSync(error));
            await refDexie.update(item.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(item.id, tabla, error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(item.id);
          await refDexie.update(item.id, {
            ...(typeof payloadFinal.user_id === 'string' && payloadFinal.user_id
              ? { user_id: payloadFinal.user_id }
              : {}),
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError(tabla, item.id, item.codigo_legado || item.id, err);
        } else {
          console.error(`[SyncManager] Excepción al sincronizar ${etiquetaSingular}:`, item.codigo_legado || item.id, formatearErrorSync(err));
          await refDexie.update(item.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(item.id, tabla, err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * REQ-FINANZAS-01: Preserva campos locales de Finanzas sin columna remota en Supabase
   * (hora_inicio, id_proyecto, agendado_calendar, id_tarea, id_evento_calendar) durante Pull/Realtime.
   */
  private preservarCamposLocalesFinanzas(
    tabla: 'gastos' | 'ingresos' | 'cuotas',
    item: Record<string, unknown>,
    localPrevio?: Record<string, unknown> | null
  ): Record<string, unknown> {
    const camposPorTabla: Record<'gastos' | 'ingresos' | 'cuotas', readonly string[]> = {
      gastos: ['hora_inicio', 'id_proyecto', 'agendado_calendar', 'id_tarea', 'cuenta_id', 'recurrencia_id', 'fecha_ocurrencia_original'],
      ingresos: ['hora_inicio', 'id_proyecto', 'agendado_calendar', 'cuenta_id', 'recurrencia_id', 'fecha_ocurrencia_original'],
      cuotas: ['id_evento_calendar', 'agendado_calendar', 'cuenta_id']
    };
    const resultado: Record<string, unknown> = {
      ...item,
      sync_status: 'synced' as const
    };
    if (localPrevio) {
      for (const campo of camposPorTabla[tabla]) {
        if (resultado[campo] === undefined && localPrevio[campo] !== undefined) {
          resultado[campo] = localPrevio[campo];
        }
      }
    }
    return resultado;
  }

  /**
   * 9. Sincroniza gastos financieros con LWW
   */
  public sincronizarGastos(): Promise<SyncResult> {
    return this.sincronizarTablaFinancieraOpcional('gastos', 'gasto', db.gastos, sanitizarGastoPayload);
  }

  /**
   * 10. Sincroniza ingresos financieros con LWW
   */
  public sincronizarIngresos(): Promise<SyncResult> {
    return this.sincronizarTablaFinancieraOpcional('ingresos', 'ingreso', db.ingresos, sanitizarIngresoPayload);
  }

  /**
   * 11. Sincroniza cuotas y compromisos de financiamiento con LWW
   */
  public sincronizarCuotas(): Promise<SyncResult> {
    return this.sincronizarTablaFinancieraOpcional('cuotas', 'cuota', db.cuotas, sanitizarCuotaPayload);
  }

  /**
   * 11a. Sincroniza cuentas financieras y tarjetas de crédito (REQ-FINANZAS-03)
   */
  public sincronizarCuentasFinancieras(): Promise<SyncResult> {
    if (!db.cuentas_financieras) return Promise.resolve({ success: 0, failed: 0 });
    return this.sincronizarTablaFinancieraOpcional(
      'cuentas_financieras',
      'cuenta financiera',
      db.cuentas_financieras,
      sanitizarCuentaFinancieraPayload
    );
  }

  /**
   * 11b. Sincroniza transferencias internas y pagos de tarjeta (REQ-FINANZAS-03)
   */
  public sincronizarTransferenciasFinancieras(): Promise<SyncResult> {
    if (!db.transferencias_financieras) return Promise.resolve({ success: 0, failed: 0 });
    return this.sincronizarTablaFinancieraOpcional(
      'transferencias_financieras',
      'transferencia financiera',
      db.transferencias_financieras,
      sanitizarTransferenciaFinancieraPayload
    );
  }

  /**
   * 11c. Sincroniza reglas de recurrencia financiera (REQ-FINANZAS-04)
   */
  public sincronizarReglasRecurrenciaFinanciera(): Promise<SyncResult> {
    if (!db.reglas_recurrencia_financiera) return Promise.resolve({ success: 0, failed: 0 });
    return this.sincronizarTablaFinancieraOpcional(
      'reglas_recurrencia_financiera',
      'regla de recurrencia financiera',
      db.reglas_recurrencia_financiera,
      sanitizarReglaRecurrenciaFinancieraPayload
    );
  }

  /**
   * 11d. Sincroniza registros de sueño y siestas (REQ-SUENO-01)
   */
  public async sincronizarRegistrosSueno(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const tabla = 'registros_sueno';
    if (!db.registros_sueno || this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<RegistroSuenoRecord>(db.registros_sueno);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((r) => db.registros_sueno.update(r.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    const userIdActivo = await this.resolverUsuarioActivo();

    for (const reg of pending) {
      if (this.registrosFkCuarentena.has(reg.id)) {
        continue;
      }

      const payload = sanitizarRegistroSuenoPayload(reg, userIdActivo);
      if (!payload.id) {
        this.registrarFalloRegistro(reg.id, tabla, { message: 'UUID inválido en registros_sueno' });
        result.failed++;
        continue;
      }

      this.registrarPushedId(reg.id);
      const { error } = await this.supabase
        .from(tabla)
        .upsert(payload, { onConflict: 'id' });

      if (error) {
        if (this.esErrorTablaInexistente(error)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        console.warn(`[SyncManager] Error sincronizando registro de sueño ${reg.fecha_clave}:`, error.message);
        await db.registros_sueno.update(reg.id, { sync_status: 'error' });
        this.registrarFalloRegistro(reg.id, tabla, error);
        result.failed++;
      } else {
        this.registrarExitoRegistro(reg.id);
        await db.registros_sueno.update(reg.id, {
          user_id: payload.user_id,
          sync_status: 'synced'
        });
        result.success++;
      }
    }

    return result;
  }

  /**
   * 11b. Sincroniza decisiones Trade-Off vinculadas a proyectos (REQ-PORTAFOLIO-06)
   */
  public async sincronizarDecisionesTradeOff(proyectoMap: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const tabla = 'decisiones_tradeoff';
    if (!db.decisiones_tradeoff || this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<DecisionTradeOffRecord>(db.decisiones_tradeoff);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((d) => db.decisiones_tradeoff.update(d.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const dec of pending) {
      if (this.registrosFkCuarentena.has(dec.id)) continue;
      try {
        const proyectoUuid =
          proyectoMap.get(dec.proyecto_id) ||
          proyectoMap.get(dec.proyecto_id.toUpperCase()) ||
          (isUuid(dec.proyecto_id) ? dec.proyecto_id : null);

        if (!proyectoUuid) {
          continue;
        }

        const rawPayload = sanitizarDecisionTradeOffPayload(dec, proyectoUuid, this.currentUserId);

        const payload = await this.reconciliarPayloadIdRemoto(tabla, rawPayload);
        this.registrarPushedId(dec.id);
        if (payload?.id) this.registrarPushedId(String(payload.id));

        const { error } = await this.supabase
          .from(tabla)
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tabla);
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError(tabla, dec.id, dec.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar decisión Trade-Off:', dec.codigo_legado, formatearErrorSync(error));
            await db.decisiones_tradeoff.update(dec.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(dec.id, tabla, error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(dec.id);
          await db.decisiones_tradeoff.update(dec.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError(tabla, dec.id, dec.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar decisión Trade-Off:', dec.codigo_legado, formatearErrorSync(err));
          await db.decisiones_tradeoff.update(dec.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(dec.id, tabla, err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 11c. Sincroniza riesgos e impedimentos del proyecto (REQ-PORTAFOLIO-06)
   * Protegido con `debeOmitirTablaRemota` / `esErrorTablaInexistente` para tolerar
   * entornos donde la migración SQL de `riesgos_proyecto` aún no se ha aplicado.
   */
  public async sincronizarRiesgosProyecto(proyectoMap: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const tabla = 'riesgos_proyecto';
    if (!db.riesgos_proyecto || this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<RiesgoProyectoRecord>(db.riesgos_proyecto);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((r) => db.riesgos_proyecto.update(r.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const riesgo of pending) {
      if (this.registrosFkCuarentena.has(riesgo.id)) continue;
      try {
        const proyectoUuid =
          proyectoMap.get(riesgo.proyecto_id) ||
          proyectoMap.get(riesgo.proyecto_id.toUpperCase()) ||
          (isUuid(riesgo.proyecto_id) ? riesgo.proyecto_id : null);

        if (!proyectoUuid) {
          continue;
        }

        const rawPayload = sanitizarRiesgoProyectoPayload(riesgo, proyectoUuid, this.currentUserId);

        const payload = await this.reconciliarPayloadIdRemoto(tabla, rawPayload);
        this.registrarPushedId(riesgo.id);
        if (payload?.id) this.registrarPushedId(String(payload.id));

        const { error } = await this.supabase
          .from(tabla)
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tabla);
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError(tabla, riesgo.id, riesgo.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar riesgo_proyecto:', riesgo.codigo_legado, formatearErrorSync(error));
            await db.riesgos_proyecto.update(riesgo.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(riesgo.id, tabla, error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(riesgo.id);
          await db.riesgos_proyecto.update(riesgo.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError(tabla, riesgo.id, riesgo.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar riesgo_proyecto:', riesgo.codigo_legado, formatearErrorSync(err));
          await db.riesgos_proyecto.update(riesgo.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(riesgo.id, tabla, err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 11d. Sincroniza relaciones Proyecto <-> Proyecto (REQ-PORTAFOLIO-07)
   * Protegida con debeOmitirTablaRemota / esErrorTablaInexistente para cero bloqueos.
   */
  public async sincronizarProyectosRelaciones(proyectoMap: Map<string, string>): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const tabla = 'proyectos_relaciones';
    if (!db.proyectos_relaciones || this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<ProyectoRelacionRecord>(db.proyectos_relaciones);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((r) => db.proyectos_relaciones.update(r.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const rel of pending) {
      if (this.registrosFkCuarentena.has(rel.id)) continue;
      try {
        const origenUuid =
          proyectoMap.get(rel.proyecto_origen_id) ||
          proyectoMap.get(rel.proyecto_origen_id.toUpperCase()) ||
          (isUuid(rel.proyecto_origen_id) ? rel.proyecto_origen_id : null);
        const destinoUuid =
          proyectoMap.get(rel.proyecto_destino_id) ||
          proyectoMap.get(rel.proyecto_destino_id.toUpperCase()) ||
          (isUuid(rel.proyecto_destino_id) ? rel.proyecto_destino_id : null);

        if (!origenUuid || !destinoUuid || origenUuid === destinoUuid) {
          continue;
        }

        const payload = sanitizarProyectoRelacionPayload(rel, origenUuid, destinoUuid, this.currentUserId);

        this.registrarPushedId(rel.id);
        const { error } = await this.supabase
          .from(tabla)
          .upsert(payload, { onConflict: 'id' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tabla);
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError(tabla, rel.id, rel.id, error);
          } else {
            console.error('[SyncManager] Error al sincronizar proyectos_relaciones:', rel.id, formatearErrorSync(error));
            await db.proyectos_relaciones.update(rel.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(rel.id, tabla, error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(rel.id);
          await db.proyectos_relaciones.update(rel.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        console.error('[SyncManager] Excepción al sincronizar proyectos_relaciones:', rel.id, formatearErrorSync(err));
        await db.proyectos_relaciones.update(rel.id, { sync_status: 'error' });
        this.registrarFalloRegistro(rel.id, tabla, err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 11e. Sincroniza vínculos multi-proyecto de tareas (REQ-PORTAFOLIO-07)
   * Protegida con debeOmitirTablaRemota / esErrorTablaInexistente para cero bloqueos.
   */
  public async sincronizarTareasProyectosVinculos(
    proyectoMap: Map<string, string>,
    tareaMap: Map<string, string>
  ): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const tabla = 'tareas_proyectos_vinculos';
    if (!db.tareas_proyectos_vinculos || this.debeOmitirTablaRemota(tabla)) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<TareaProyectoVinculoRecord>(
      db.tareas_proyectos_vinculos
    );
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(
        pending.map((v) => db.tareas_proyectos_vinculos.update(v.id, { sync_status: 'synced' }))
      );
      result.success = pending.length;
      return result;
    }

    for (const vinc of pending) {
      if (this.registrosFkCuarentena.has(vinc.id)) continue;
      try {
        const tareaUuid =
          tareaMap.get(vinc.tarea_id) ||
          tareaMap.get(vinc.tarea_id.toUpperCase()) ||
          (isUuid(vinc.tarea_id) ? vinc.tarea_id : null);
        const proyectoUuid =
          proyectoMap.get(vinc.proyecto_id) ||
          proyectoMap.get(vinc.proyecto_codigo) ||
          proyectoMap.get(vinc.proyecto_codigo.toUpperCase()) ||
          (isUuid(vinc.proyecto_id) ? vinc.proyecto_id : null);

        if (!tareaUuid || !proyectoUuid) {
          continue;
        }

        const payload = sanitizarTareaProyectoVinculoPayload(vinc, tareaUuid, proyectoUuid, this.currentUserId);

        this.registrarPushedId(vinc.id);
        const { error } = await this.supabase
          .from(tabla)
          .upsert(payload, { onConflict: 'id' });

        if (error) {
          if (this.esErrorTablaInexistente(error)) {
            this.registrarTablaInexistente(tabla);
            break;
          }
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError(tabla, vinc.id, vinc.id, error);
          } else {
            console.error('[SyncManager] Error al sincronizar tareas_proyectos_vinculos:', vinc.id, formatearErrorSync(error));
            await db.tareas_proyectos_vinculos.update(vinc.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(vinc.id, tabla, error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(vinc.id);
          await db.tareas_proyectos_vinculos.update(vinc.id, {
            sync_status: 'synced',
            user_id: String(payload.user_id || this.currentUserId),
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
          break;
        }
        console.error('[SyncManager] Excepción al sincronizar tareas_proyectos_vinculos:', vinc.id, formatearErrorSync(err));
        await db.tareas_proyectos_vinculos.update(vinc.id, { sync_status: 'error' });
        this.registrarFalloRegistro(vinc.id, tabla, err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 12. Sincroniza notas pendientes asegurando arrays/objetos JSONB sin campos virtuales y LWW
   */
  public async sincronizarNotas(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    const pending = await this.obtenerRegistrosPendientes<NotaRecord>(db.notas);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((n) => db.notas.update(n.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const nota of pending) {
      if (this.registrosFkCuarentena.has(nota.id)) {
        continue;
      }
      try {
        const rawPayload = sanitizarNotaPayload(nota, this.currentUserId);
        const payload = await this.reconciliarPayloadIdRemoto('notas', rawPayload);
        this.registrarPushedId(nota.id);
        if (payload.id) this.registrarPushedId(payload.id);
        const { error } = await this.supabase
          .from('notas')
          .upsert(payload, { onConflict: 'codigo_legado' });

        if (error) {
          if (this.esErrorFkNoRecuperable(error)) {
            await this.gestionarFkError('notas', nota.id, nota.codigo_legado, error);
          } else {
            console.error('[SyncManager] Error al sincronizar nota:', nota.codigo_legado, error);
            await db.notas.update(nota.id, { sync_status: 'error' });
          }
          this.registrarFalloRegistro(nota.id, 'notas', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(nota.id);
          await db.notas.update(nota.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        if (this.esErrorFkNoRecuperable(err)) {
          await this.gestionarFkError('notas', nota.id, nota.codigo_legado, err);
        } else {
          console.error('[SyncManager] Excepción al sincronizar nota:', nota.codigo_legado, err);
          await db.notas.update(nota.id, { sync_status: 'error' });
        }
        this.registrarFalloRegistro(nota.id, 'notas', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 12b. Sincroniza ideas pendientes con Supabase y auto-rescata colisiones de código legado (23505)
   */
  public async sincronizarIdeas(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    if (!db.ideas) return result;

    const pending = await this.obtenerRegistrosPendientes<IdeaRecord>(db.ideas);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(pending.map((i) => db.ideas.update(i.id, { sync_status: 'synced' })));
      result.success = pending.length;
      return result;
    }

    for (const idea of pending) {
      if (this.registrosFkCuarentena.has(idea.id)) {
        continue;
      }
      try {
        let currentIdea = idea;
        let payload = sanitizarIdeaPayload(currentIdea, this.currentUserId);
        this.registrarPushedId(currentIdea.id);

        let { error } = await this.supabase
          .from('ideas')
          .upsert(payload, { onConflict: 'id' });

        // Auto-rescate si hay colisión de código legado único (PostgreSQL error 23505)
        if (error && (error as SupabaseErrorLike).code === '23505') {
          console.warn(`[SyncManager] Colisión de código único detectada en idea ${currentIdea.codigo_legado}. Auto-rescatando con código anti-colisión...`);
          const now = new Date();
          const yy = String(now.getFullYear()).slice(-2);
          const mm = String(now.getMonth() + 1).padStart(2, '0');
          const dd = String(now.getDate()).padStart(2, '0');
          const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
          const nuevoCodigo = `IDE-${yy}${mm}${dd}-${rand}`;

          await db.ideas.update(currentIdea.id, {
            codigo_legado: nuevoCodigo,
            updated_at: new Date().toISOString()
          });
          currentIdea = { ...currentIdea, codigo_legado: nuevoCodigo };
          payload = sanitizarIdeaPayload(currentIdea, this.currentUserId);

          const retryRes = await this.supabase
            .from('ideas')
            .upsert(payload, { onConflict: 'id' });
          error = retryRes.error;
        }

        if (error) {
          console.error('[SyncManager] Error al sincronizar idea:', currentIdea.codigo_legado, error);
          await db.ideas.update(currentIdea.id, { sync_status: 'error' });
          this.registrarFalloRegistro(currentIdea.id, 'ideas', error);
          result.failed++;
        } else {
          this.registrarExitoRegistro(currentIdea.id);
          await db.ideas.update(currentIdea.id, {
            sync_status: 'synced',
            updated_at: new Date().toISOString()
          });
          result.success++;
        }
      } catch (err: unknown) {
        console.error('[SyncManager] Excepción al sincronizar idea:', idea.codigo_legado, err);
        await db.ideas.update(idea.id, { sync_status: 'error' });
        this.registrarFalloRegistro(idea.id, 'ideas', err);
        result.failed++;
      }
    }

    return result;
  }

  /**
   * 13. Sincroniza configuración de usuario (cuadernos, metadatos, techos) hacia Supabase
   */
  public async sincronizarConfiguracion(): Promise<SyncResult> {
    const result: SyncResult = { success: 0, failed: 0 };
    if (!db.configuracion_usuario || this.debeOmitirTablaRemota('configuracion_usuario')) {
      return result;
    }

    const pending = await this.obtenerRegistrosPendientes<ConfiguracionUsuarioRecord>(db.configuracion_usuario);
    if (pending.length === 0) return result;

    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      await Promise.all(
        pending.map((c) => db.configuracion_usuario.update(c.id, { sync_status: 'synced' }).catch(() => { }))
      );
      result.success = pending.length;
      return result;
    }

    const pendientes = pending.filter((item) => !this.registrosFkCuarentena.has(item.id));
    if (pendientes.length === 0) return result;

    try {
      const activeUserId = await this.resolverUsuarioActivo();
      // REQ-FINANZAS-12 / REQ-NOTAS-09: Merge por elemento en claves KV antes de push para evitar lost updates
      const clavesMergeables = new Set<string>([
        PLANTILLAS_GASTO_CONFIG_KEY,
        GASTOS_POR_DETALLAR_CONFIG_KEY,
        NOTAS_CUADERNOS_ELIMINADOS_KEY,
        NOTAS_CUADERNOS_META_KEY,
        NOTAS_PLANTILLAS_CUSTOM_KEY
      ]);
      const clavesArrayPresentes = Array.from(
        new Set(
          pendientes
            .map((p) => String(p.id))
            .filter((k) => clavesMergeables.has(k))
        )
      );
      if (
        clavesArrayPresentes.includes(NOTAS_CUADERNOS_META_KEY) &&
        !clavesArrayPresentes.includes(NOTAS_CUADERNOS_ELIMINADOS_KEY)
      ) {
        clavesArrayPresentes.push(NOTAS_CUADERNOS_ELIMINADOS_KEY);
      }
      const remotoKvMap = new Map<string, unknown>();
      let idsGastosLocales: Set<string> | undefined;
      let cuadernosEliminadosSet: Set<string> | undefined;

      if (clavesArrayPresentes.length > 0) {
        try {
          const { data: remRows } = await this.supabase
            .from('configuracion_usuario')
            .select('id, valor')
            .in('id', clavesArrayPresentes);
          if (Array.isArray(remRows)) {
            for (const row of remRows as Array<{ id?: unknown; valor?: unknown }>) {
              if (row?.id) remotoKvMap.set(String(row.id), row.valor);
            }
          }
        } catch {
          // Continuar con valor local si falla lectura previa
        }
        if (clavesArrayPresentes.includes(GASTOS_POR_DETALLAR_CONFIG_KEY) && db.gastos && typeof db.gastos.toArray === 'function') {
          try {
            const gastosLocales = await db.gastos.toArray();
            if (Array.isArray(gastosLocales) && gastosLocales.length > 0) {
              idsGastosLocales = new Set(gastosLocales.map((g) => String(g.id)));
            }
          } catch {
            // Sin filtrado en entorno mock
          }
        }
        if (clavesArrayPresentes.includes(NOTAS_CUADERNOS_META_KEY)) {
          const pendElim = pendientes.find((p) => String(p.id) === NOTAS_CUADERNOS_ELIMINADOS_KEY);
          let localElimValor: unknown = pendElim?.valor;
          if (localElimValor === undefined && db.configuracion_usuario && typeof db.configuracion_usuario.get === 'function') {
            try {
              const localElimRec = await db.configuracion_usuario.get(NOTAS_CUADERNOS_ELIMINADOS_KEY);
              localElimValor = localElimRec?.valor;
            } catch {
              // Ignorar en entorno mock
            }
          }
          cuadernosEliminadosSet = new Set(
            mergeCuadernosEliminados(remotoKvMap.get(NOTAS_CUADERNOS_ELIMINADOS_KEY), localElimValor)
          );
        }
      }

      const payloads = pendientes.map((p) => {
        const keyStr = String(p.id);
        let valorFinal: unknown = p.valor !== undefined && p.valor !== null ? p.valor : {};
        if (keyStr === PLANTILLAS_GASTO_CONFIG_KEY && remotoKvMap.has(keyStr)) {
          valorFinal = mergePlantillasGastoPorId(remotoKvMap.get(keyStr), valorFinal);
        } else if (keyStr === GASTOS_POR_DETALLAR_CONFIG_KEY) {
          valorFinal = mergeGastosPorDetallar(remotoKvMap.get(keyStr), valorFinal, idsGastosLocales);
        } else if (keyStr === NOTAS_CUADERNOS_ELIMINADOS_KEY && remotoKvMap.has(keyStr)) {
          valorFinal = mergeCuadernosEliminados(remotoKvMap.get(keyStr), valorFinal);
        } else if (keyStr === NOTAS_CUADERNOS_META_KEY) {
          valorFinal = mergeCuadernosMeta(remotoKvMap.get(keyStr), valorFinal, cuadernosEliminadosSet);
        } else if (keyStr === NOTAS_PLANTILLAS_CUSTOM_KEY && remotoKvMap.has(keyStr)) {
          valorFinal = mergePlantillasNotasPorId(remotoKvMap.get(keyStr), valorFinal);
        }
        return {
          id: keyStr,
          user_id: resolverUserIdFinanzas(p.user_id, activeUserId),
          codigo_legado: p.codigo_legado ? String(p.codigo_legado) : keyStr,
          valor: valorFinal,
          updated_at: p.updated_at || new Date().toISOString()
        };
      });

      pendientes.forEach((p) => this.registrarPushedId(p.id));

      const { error } = await this.supabase
        .from('configuracion_usuario')
        .upsert(payloads, { onConflict: 'id' });

      if (error) {
        if (import.meta.env.DEV) {
          const errCfg = error as SupabaseErrorLike;
          console.error('Error 400 Supabase (Config):', error.message, errCfg.details, errCfg.hint);
        } else {
          console.error('[SyncManager] Error al sincronizar configuracion_usuario:', formatearErrorSync(error));
        }
        if (this.esErrorTablaInexistente(error)) {
          this.registrarTablaInexistente('configuracion_usuario');
          return result;
        }
        if (this.esErrorFkNoRecuperable(error)) {
          for (const item of pendientes) {
            this.registrosFkCuarentena.add(item.id);
            await db.configuracion_usuario.update(item.id, { sync_status: 'quarantined' }).catch(() => { });
          }
        } else {
          for (const item of pendientes) {
            this.registrarFalloRegistro(item.id, 'configuracion_usuario', error);
            await db.configuracion_usuario.update(item.id, { sync_status: 'error' }).catch(() => { });
          }
        }
        result.failed += pendientes.length;
      } else {
        for (const item of pendientes) {
          this.registrarExitoRegistro(item.id);
          const matchedPayload = payloads.find((x) => x.id === String(item.id));
          await db.configuracion_usuario.update(item.id, {
            sync_status: 'synced',
            updated_at: matchedPayload?.updated_at || new Date().toISOString()
          }).catch(() => { });
        }
        result.success += pendientes.length;
      }
    } catch (err: unknown) {
      if (this.esErrorTablaInexistente(err)) {
        this.registrarTablaInexistente('configuracion_usuario');
        return result;
      }
      console.error('[SyncManager] Excepción al sincronizar configuracion_usuario:', formatearErrorSync(err));
      for (const item of pendientes) {
        if (this.esErrorFkNoRecuperable(err)) {
          this.registrosFkCuarentena.add(item.id);
          await db.configuracion_usuario.update(item.id, { sync_status: 'quarantined' }).catch(() => { });
        } else {
          this.registrarFalloRegistro(item.id, 'configuracion_usuario', err);
          await db.configuracion_usuario.update(item.id, { sync_status: 'error' }).catch(() => { });
        }
      }
      result.failed += pendientes.length;
    }

    return result;
  }

  // ============================================================================
  // RESOLUTORES TOPOLÓGICOS DE MAPAS EN MEMORIA
  // ============================================================================

  public async construirMapaProyectos(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const proyectos = await db.proyectos.toArray();
    for (const p of proyectos) {
      if (p.codigo_legado && isUuid(p.id)) {
        map.set(p.codigo_legado, p.id);
        map.set(p.id, p.id);
      }
    }
    return map;
  }

  public async construirMapaHitos(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const hitos = await db.hitos_wbs.toArray();
    for (const h of hitos) {
      if (h.codigo_legado && isUuid(h.id)) {
        map.set(h.codigo_legado, h.id);
        map.set(h.id, h.id);
      }
    }
    return map;
  }

  public async construirMapaTareas(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const tareas = await db.tareas.toArray();
    for (const t of tareas) {
      if (t.codigo_legado && isUuid(t.id)) {
        map.set(t.codigo_legado, t.id);
        map.set(t.codigo_legado.toUpperCase(), t.id);
        map.set(t.id, t.id);
      }
    }
    return map;
  }

  public async construirMapaActividades(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const acts = await db.actividades_personales.toArray();
    for (const a of acts) {
      if (a.codigo_legado && isUuid(a.id)) {
        map.set(a.codigo_legado, a.id);
        map.set(a.id, a.id);
      }
    }
    return map;
  }

  public async construirMapaMetas(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    const metas = await db.metas_planes.toArray();
    for (const m of metas) {
      if (m.codigo_legado && isUuid(m.id)) {
        map.set(m.codigo_legado, m.id);
        map.set(m.id, m.id);
      }
    }
    return map;
  }

  /**
   * REQ-BUGFIX-72-EXEC + REQ-FIX-SYNC-TAREAS-CUARENTENA-01:
   * Resolución O(n) in-memory de Tareas en Cuarentena o con UUIDs faltantes.
   * Rescata tareas sueltas (sin proyecto/hito) y purga tareas semilla sintéticas huérfanas.
   */
  public async resolverTareasEnCuarentena(
    proyectosMap?: Map<string, string>,
    hitosMap?: Map<string, string>
  ): Promise<number> {
    try {
      if (!db.tareas || typeof db.tareas.toArray !== 'function') return 0;

      const pMap = proyectosMap || (await this.construirMapaProyectos());
      const hMap = hitosMap || (await this.construirMapaHitos());

      const todasTareas = await db.tareas.toArray().catch(() => []);
      if (!Array.isArray(todasTareas) || todasTareas.length === 0) return 0;

      const tareasResueltas: (typeof todasTareas)[number][] = [];
      const idsSemillaHuerfanas: string[] = [];

      for (const t of todasTareas) {
        if (!t) continue;
        const estaCuarentenada = t.sync_status === 'quarantined' || this.registrosFkCuarentena.has(String(t.id));
        const proyCod = String(t.proyecto_codigo || '').trim();
        const hitoCod = String(t.hito_codigo || '').trim();
        const faltaProyUuid = proyCod !== '' && (!t.proyecto_id || !isUuid(t.proyecto_id));
        const faltaHitoUuid = hitoCod !== '' && (!t.hito_id || !isUuid(t.hito_id));

        if (!estaCuarentenada && !faltaProyUuid && !faltaHitoUuid) {
          continue;
        }

        let mutado = false;
        let proyId = t.proyecto_id;
        let hitoId = t.hito_id;

        if (faltaProyUuid && proyCod) {
          const resP = pMap.get(proyCod) || pMap.get(proyCod.toUpperCase());
          if (resP && isUuid(resP)) {
            proyId = resP;
            mutado = true;
          }
        }

        if (faltaHitoUuid && hitoCod) {
          const resH = hMap.get(hitoCod) || hMap.get(hitoCod.toUpperCase());
          if (resH && isUuid(resH)) {
            hitoId = resH;
            mutado = true;
          }
        }

        const proyOk = proyCod === '' || Boolean(proyId && isUuid(proyId));
        const hitoOk = hitoCod === '' || Boolean(hitoId && isUuid(hitoId));

        if (esIdSemillaSintetico(t.id) && estaCuarentenada && (!proyOk || !hitoOk)) {
          idsSemillaHuerfanas.push(String(t.id));
          this.registrosFkCuarentena.delete(String(t.id));
          continue;
        }

        // Si las FKs requeridas están completas (o es tarea suelta válida), rescatar de cuarentena
        if (proyOk && hitoOk) {
          const resuelto = {
            ...t,
            proyecto_id: proyId,
            hito_id: hitoId,
            sync_status: (t.sync_status === 'quarantined' ? 'pending' : t.sync_status) as 'pending' | 'synced' | 'error' | 'quarantined'
          };
          this.registrosFkCuarentena.delete(String(t.id));
          tareasResueltas.push(resuelto);
        } else if (mutado) {
          tareasResueltas.push({
            ...t,
            proyecto_id: proyId,
            hito_id: hitoId
          });
        }
      }

      if (idsSemillaHuerfanas.length > 0) {
        if (typeof db.tareas.bulkDelete === 'function') {
          await db.tareas.bulkDelete(idsSemillaHuerfanas).catch(() => { });
        } else {
          await Promise.all(idsSemillaHuerfanas.map((id) => db.tareas.delete(id).catch(() => { })));
        }
      }

      if (tareasResueltas.length > 0) {
        if (typeof db.tareas.bulkPut === 'function') {
          await db.tareas.bulkPut(tareasResueltas);
        } else {
          await Promise.all(tareasResueltas.map((t) => db.tareas.update(t.id, t)));
        }
      }

      return tareasResueltas.length + idsSemillaHuerfanas.length;
    } catch (err) {
      console.warn('[SyncManager] Error al resolver tareas en cuarentena en lote:', err);
      return 0;
    }
  }

  /**
   * REQ-BUGFIX-72-EXEC: Resolución O(n) in-memory de Hitos WBS en Cuarentena
   */
  public async resolverHitosEnCuarentena(
    proyectosMap?: Map<string, string>
  ): Promise<number> {
    try {
      if (!db.hitos_wbs || typeof db.hitos_wbs.toArray !== 'function') return 0;
      const pMap = proyectosMap || (await this.construirMapaProyectos());
      if (pMap.size === 0) return 0;

      const todosHitos = await db.hitos_wbs.toArray().catch(() => []);
      if (!Array.isArray(todosHitos) || todosHitos.length === 0) return 0;

      const hitosResueltos: (typeof todosHitos)[number][] = [];

      for (const h of todosHitos) {
        if (!h) continue;
        const estaCuarentenado = h.sync_status === 'quarantined' || this.registrosFkCuarentena.has(String(h.id));
        const faltaProyUuid = !h.proyecto_id || !isUuid(h.proyecto_id);

        if (!estaCuarentenado && !faltaProyUuid) continue;

        let proyId = h.proyecto_id;
        if (faltaProyUuid && h.proyecto_codigo) {
          const resP = pMap.get(h.proyecto_codigo) || pMap.get(h.proyecto_codigo.toUpperCase());
          if (resP && isUuid(resP)) {
            proyId = resP;
          }
        }

        if (proyId && isUuid(proyId)) {
          hitosResueltos.push({
            ...h,
            proyecto_id: proyId,
            sync_status: (h.sync_status === 'quarantined' ? 'pending' : h.sync_status) as 'pending' | 'synced' | 'error' | 'quarantined'
          });
          this.registrosFkCuarentena.delete(String(h.id));
        }
      }

      if (hitosResueltos.length > 0) {
        if (typeof db.hitos_wbs.bulkPut === 'function') {
          await db.hitos_wbs.bulkPut(hitosResueltos);
        } else {
          await Promise.all(hitosResueltos.map((h) => db.hitos_wbs.update(h.id, h)));
        }
      }
      return hitosResueltos.length;
    } catch (err) {
      console.warn('[SyncManager] Error al resolver hitos en cuarentena en lote:', err);
      return 0;
    }
  }

  // ============================================================================
  // ORQUESTADOR TOPOLÓGICO CANÓNICO (12 ENTIDADES)
  // ============================================================================

  /**
   * Procesa la cola de registros con sync_status 'pending' o 'error' respetando el
   * orden topológico de llaves foráneas para evitar violaciones de integridad referencial:
   * 1. Proyectos (Raíz WBS)
   * 2. Hitos WBS (depende de Proyectos)
   * 3. Tareas WBS & Actividades Personales (Hábitos)
   * 4. Subtareas / Pasos (depende de Tareas y Actividades)
   * 5. Metas y Planes
   * 6. Hitos del Plan (depende de Metas)
   * 7. Vínculos Hábito-Meta (depende de Actividades y Metas)
   * 8. Gastos Financieros
   * 9. Ingresos Financieros
   * 10. Cuotas Bancarias
   * 11. Notas (Bóveda híbrida desacoplada)
   */
  /**
   * Orquestador maestro de sincronización Outbound (Push local -> remoto)
   * Protegido por Web Lock API (miportalweb_sync_mutex) para evitar colisiones entre múltiples pestañas.
   */
  public async syncPendingRecords(): Promise<void> {
    const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { locks?: { request: (name: string, opt: { ifAvailable?: boolean }, cb: (lock: unknown) => Promise<void>) => Promise<void> } }) : undefined;
    if (nav?.locks && typeof nav.locks.request === 'function') {
      try {
        await nav.locks.request('miportalweb_sync_mutex', { ifAvailable: true }, async (lock: unknown) => {
          if (!lock) {
            console.info('[SyncManager] Otra pestaña está ejecutando la sincronización activa (Web Lock adquirido). Omitiendo ciclo duplicado.');
            return;
          }
          await this.ejecutarSyncPendingRecords();
        });
        return;
      } catch (lockErr) {
        console.warn('[SyncManager] Web Lock no disponible o falló; recurriendo a lock en memoria:', lockErr);
      }
    }

    // Fallback estándar en entornos sin Web Locks (Vitest, JSDOM, Node o navegadores legacy)
    await this.ejecutarSyncPendingRecords();
  }

  private async ejecutarSyncPendingRecords(): Promise<void> {
    if (this.isSyncing) {
      this.syncRequestedWhileRunning = true;
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.setSyncState('offline');
      return;
    }

    // REQ-BUGFIX-73-EXEC: Bypass de autenticación (Zero-Login Sync Local-First).
    // Proceder incondicionalmente a sincronizar con la API de Supabase vía Anon Key.
    await this.resolverUsuarioActivo().catch(() => { });

    // REQ-SYNC-PROD-15-FIX + REQ-FIX-SYNC-TAREAS-CUARENTENA-01:
    // Auto-recuperación única por sesión de cuarentena FK (evita bucles infinitos de re-cuarentena)
    if (!this.cuarentenaLiberadaEnSesion) {
      this.cuarentenaLiberadaEnSesion = true;
      await this.liberarRegistrosCuarentena().catch(() => { });
    }

    try {
      // 1. Verificar registros pendientes en IndexedDB a través de las 13 entidades (incluyendo tombstones / sync_deletions)
      const pendingCounts = await Promise.all([
        this.contarPendientes(db.tombstones),
        db.sync_deletions ? this.contarPendientes(db.sync_deletions) : Promise.resolve(0),
        this.contarPendientes(db.proyectos),
        this.contarPendientes(db.hitos_wbs),
        this.contarPendientes(db.tareas),
        this.contarPendientes(db.actividades_personales),
        this.contarPendientes(db.subtareas_pasos),
        this.contarPendientes(db.metas_planes),
        this.contarPendientes(db.planes_accion_hitos),
        this.contarPendientes(db.habitos_metas_vinculos),
        db.habito_cumplimiento_logs && !this.debeOmitirTablaRemota('habito_cumplimiento_logs')
          ? this.contarPendientes(db.habito_cumplimiento_logs)
          : Promise.resolve(0),
        this.debeOmitirTablaRemota('gastos') ? Promise.resolve(0) : this.contarPendientes(db.gastos),
        this.debeOmitirTablaRemota('ingresos') ? Promise.resolve(0) : this.contarPendientes(db.ingresos),
        this.debeOmitirTablaRemota('cuotas') ? Promise.resolve(0) : this.contarPendientes(db.cuotas),
        this.contarPendientes(db.notas),
        db.ideas ? this.contarPendientes(db.ideas) : Promise.resolve(0),
        db.decisiones_tradeoff && !this.debeOmitirTablaRemota('decisiones_tradeoff')
          ? this.contarPendientes(db.decisiones_tradeoff)
          : Promise.resolve(0),
        db.riesgos_proyecto && !this.debeOmitirTablaRemota('riesgos_proyecto')
          ? this.contarPendientes(db.riesgos_proyecto)
          : Promise.resolve(0),
        db.proyectos_relaciones && !this.debeOmitirTablaRemota('proyectos_relaciones')
          ? this.contarPendientes(db.proyectos_relaciones)
          : Promise.resolve(0),
        db.tareas_proyectos_vinculos && !this.debeOmitirTablaRemota('tareas_proyectos_vinculos')
          ? this.contarPendientes(db.tareas_proyectos_vinculos)
          : Promise.resolve(0),
        db.cuentas_financieras && !this.debeOmitirTablaRemota('cuentas_financieras')
          ? this.contarPendientes(db.cuentas_financieras)
          : Promise.resolve(0),
        db.transferencias_financieras && !this.debeOmitirTablaRemota('transferencias_financieras')
          ? this.contarPendientes(db.transferencias_financieras)
          : Promise.resolve(0),
        db.reglas_recurrencia_financiera && !this.debeOmitirTablaRemota('reglas_recurrencia_financiera')
          ? this.contarPendientes(db.reglas_recurrencia_financiera)
          : Promise.resolve(0),
        db.registros_sueno && !this.debeOmitirTablaRemota('registros_sueno')
          ? this.contarPendientes(db.registros_sueno)
          : Promise.resolve(0),
        db.configuracion_usuario && !this.debeOmitirTablaRemota('configuracion_usuario')
          ? this.contarPendientes(db.configuracion_usuario)
          : Promise.resolve(0)
      ]);

      const totalPendientes = pendingCounts.reduce((acc, c) => acc + c, 0);

      if (totalPendientes === 0) {
        if (this.syncState !== 'synced') {
          this.setSyncState('synced');
        }
        return;
      }

      this.isSyncing = true;
      this.setSyncState('syncing');

      // 1. Construir mapas topológicos iniciales
      const proyectoMap = await this.construirMapaProyectos();

      // PASO 1: Subir/Sincronizar Proyectos (Padres) - REQ-ARCH-75-EXEC / REQ-SYNC-PROD-05-FIX
      const resProy = await this.sincronizarProyectos();
      if (resProy.failed > 0) {
        console.warn('[SyncManager] Subida de Proyectos registró fallos. Continuando hacia Hitos, Tareas, Notas y Tombstones.');
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.setSyncState('offline');
          return;
        }
      }
      if (resProy.success > 0) {
        const updatedPMap = await this.construirMapaProyectos();
        updatedPMap.forEach((v, k) => proyectoMap.set(k, v));
      }

      // PASO 1b: Decisiones Trade-Off, Riesgos y Relaciones dependientes de Proyectos (REQ-PORTAFOLIO-06 / 07)
      const resTradeOff = await this.sincronizarDecisionesTradeOff(proyectoMap);
      const resRiesgos = await this.sincronizarRiesgosProyecto(proyectoMap);
      const resRelProy = await this.sincronizarProyectosRelaciones(proyectoMap);

      // PASO 2: Subir/Sincronizar Hitos y Metas (Hijos directos) - REQ-ARCH-75-EXEC / REQ-SYNC-PROD-05-FIX
      const resHit = await this.sincronizarHitos(proyectoMap);
      if (resHit.failed > 0) {
        console.warn('[SyncManager] Subida de Hitos registró fallos. Continuando hacia Tareas, Notas, Gastos y Tombstones.');
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          this.setSyncState('offline');
          return;
        }
      }
      const hitoMap = await this.construirMapaHitos();

      // REQ-BUGFIX-72-EXEC: Resolver en lote O(n) tareas e hitos en cuarentena con los mapas actualizados
      await this.resolverHitosEnCuarentena(proyectoMap);
      await this.resolverTareasEnCuarentena(proyectoMap, hitoMap);

      const resMet = await this.sincronizarMetasPlanes();
      const metaMap = await this.construirMapaMetas();
      const resHitPln = await this.sincronizarHitosPlan(metaMap);
      const resAct = await this.sincronizarActividades();

      // PASO 3: Subir/Sincronizar Tareas, Gastos, Ingresos, Notas (Dependientes) - REQ-ARCH-75-EXEC
      const resTar = await this.sincronizarTareas(proyectoMap, hitoMap);
      const tareaMap = await this.construirMapaTareas();
      const resTarProyVin = await this.sincronizarTareasProyectosVinculos(proyectoMap, tareaMap);
      const actividadMap = await this.construirMapaActividades();

      const resSub = await this.sincronizarSubtareas(tareaMap, actividadMap);
      const resVin = await this.sincronizarVinculosMeta(actividadMap, metaMap);
      const resLogsHab = await this.sincronizarLogsHabito(actividadMap);
      const resCuentas = await this.sincronizarCuentasFinancieras();
      const resRecFin = await this.sincronizarReglasRecurrenciaFinanciera();
      const resGas = await this.sincronizarGastos();
      const resIng = await this.sincronizarIngresos();
      const resCuo = await this.sincronizarCuotas();
      const resTrf = await this.sincronizarTransferenciasFinancieras();
      const resNot = await this.sincronizarNotas();
      const resIde = await this.sincronizarIdeas();
      const resSueno = await this.sincronizarRegistrosSueno();
      const resCfg = await this.sincronizarConfiguracion();

      // PASO 4: Subir Lápidas (sync_deletions / Tombstones) - REQ-ARCH-75-EXEC
      const resTomb = await this.sincronizarTombstones();

      const totalFallidos =
        resTomb.failed +
        resProy.failed +
        resHit.failed +
        resTar.failed +
        resAct.failed +
        resSub.failed +
        resMet.failed +
        resHitPln.failed +
        resVin.failed +
        resLogsHab.failed +
        resGas.failed +
        resIng.failed +
        resCuo.failed +
        resCuentas.failed +
        resRecFin.failed +
        resTrf.failed +
        resNot.failed +
        resIde.failed +
        resTradeOff.failed +
        resRiesgos.failed +
        resRelProy.failed +
        resTarProyVin.failed +
        resSueno.failed +
        resCfg.failed;

      if (totalFallidos > 0) {
        this.setSyncState('error');
      } else {
        this.setSyncState('synced');
      }

      this.guardarSnapshotEnPuenteLocal().catch(() => { });
    } catch (err) {
      console.error('[SyncManager] Error general en orquestación de sincronización:', err);
      this.setSyncState('error');
    } finally {
      this.isSyncing = false;
      if (this.syncRequestedWhileRunning) {
        this.syncRequestedWhileRunning = false;
        this.syncPendingRecords().catch((err) => {
          console.warn('[SyncManager] Error en re-disparo encolado de syncPendingRecords:', err);
        });
      }
    }
  }

  /**
   * Descarga selectiva en caliente para eventos Realtime acotados a tablas específicas.
   * Excluye automáticamente tablas inexistentes o locales ('gastos', 'ingresos', 'cuotas') salvo habilitación explícita.
   */
  public async descargarDatosSelectivos(tablas: string[]): Promise<{ descargados: number; fallidos: number }> {
    const tablasActivas = tablas.filter((t) => !this.debeOmitirTablaRemota(t));
    if (tablasActivas.length === 0) {
      return { descargados: 0, fallidos: 0 };
    }
    return this.descargarDatosDescendientes(tablasActivas);
  }

  /**
   * Descarga registros desde Supabase hacia Dexie (Inbound Pull)
   * preservando y sin sobreescribir datos locales con sync_status 'pending' o 'error'.
   * Si se especifica `tablasFiltro`, procesa únicamente las entidades indicadas.
   */
  public async descargarDatosDescendientes(tablasFiltro?: string[]): Promise<{ descargados: number; fallidos: number }> {
    const summary = { descargados: 0, fallidos: 0 };
    if (!this.supabase || import.meta.env.VITE_SUPABASE_URL?.includes('mock')) {
      return summary;
    }

    // Pre-cargar en memoria un Set con los IDs de todos los tombstones locales para evitar resurrección
    const tombstonesLocalesSet = new Set<string>();
    try {
      if (db.tombstones && typeof db.tombstones.toArray === 'function') {
        const todasLapidas = (await db.tombstones.toArray().catch(() => [])) || [];
        todasLapidas.forEach((t) => {
          if (t.id) tombstonesLocalesSet.add(String(t.id));
        });
      }
      if (db.sync_deletions && typeof db.sync_deletions.toArray === 'function') {
        const todasDeletions = (await db.sync_deletions.toArray().catch(() => [])) || [];
        todasDeletions.forEach((t) => {
          if (t.id) tombstonesLocalesSet.add(String(t.id));
        });
      }
    } catch {
      // Tolerancia defensiva ante entornos sin IndexedDB
    }

    // Pre-cargar mapas UUID -> Código y Código -> UUID de Proyectos, Hitos, Tareas y Actividades (REQ-FIX-10 / REQ-BUGFIX-72)
    const proyUuidToCod = new Map<string, string>();
    const hitoUuidToCod = new Map<string, string>();
    const tareaUuidToCod = new Map<string, string>();
    const actividadUuidToCod = new Map<string, string>();
    const proyCodToUuid = new Map<string, string>();
    const hitoCodToUuid = new Map<string, string>();
    try {
      if (db.proyectos && typeof db.proyectos.toArray === 'function') {
        const locProys = (await db.proyectos.toArray().catch(() => [])) || [];
        if (Array.isArray(locProys)) {
          locProys.forEach((p) => {
            const cod = extraerCodigoCanonico(p);
            if (cod) {
              if (p.id) {
                proyUuidToCod.set(String(p.id), cod);
                proyUuidToCod.set(String(p.id).toUpperCase(), cod);
                proyCodToUuid.set(cod, String(p.id));
                proyCodToUuid.set(cod.toUpperCase(), String(p.id));
              }
              proyUuidToCod.set(cod, cod);
            }
            if (p.id && isUuid(p.id)) {
              proyCodToUuid.set(String(p.id), String(p.id));
            }
          });
        }
      }
      if (db.hitos_wbs && typeof db.hitos_wbs.toArray === 'function') {
        const locHitos = (await db.hitos_wbs.toArray().catch(() => [])) || [];
        if (Array.isArray(locHitos)) {
          locHitos.forEach((h) => {
            const cod = extraerCodigoCanonico(h);
            if (cod) {
              if (h.id) {
                hitoUuidToCod.set(String(h.id), cod);
                hitoUuidToCod.set(String(h.id).toUpperCase(), cod);
                hitoCodToUuid.set(cod, String(h.id));
                hitoCodToUuid.set(cod.toUpperCase(), String(h.id));
              }
              hitoUuidToCod.set(cod, cod);
            }
            if (h.id && isUuid(h.id)) {
              hitoCodToUuid.set(String(h.id), String(h.id));
            }
          });
        }
      }
      if (db.tareas && typeof db.tareas.toArray === 'function') {
        const locTareas = (await db.tareas.toArray().catch(() => [])) || [];
        if (Array.isArray(locTareas)) {
          locTareas.forEach((t) => {
            const cod = extraerCodigoCanonico(t);
            if (cod) {
              if (t.id) {
                tareaUuidToCod.set(String(t.id), cod);
                tareaUuidToCod.set(String(t.id).toUpperCase(), cod);
              }
              tareaUuidToCod.set(cod, cod);
            }
          });
        }
      }
      if (db.actividades_personales && typeof db.actividades_personales.toArray === 'function') {
        const locActs = (await db.actividades_personales.toArray().catch(() => [])) || [];
        if (Array.isArray(locActs)) {
          locActs.forEach((a) => {
            const cod = extraerCodigoCanonico(a);
            if (cod) {
              if (a.id) {
                actividadUuidToCod.set(String(a.id), cod);
                actividadUuidToCod.set(String(a.id).toUpperCase(), cod);
              }
              actividadUuidToCod.set(cod, cod);
            }
          });
        }
      }
    } catch {
      // Fallback defensivo ante entornos sin IndexedDB
    }

    const configuraciones = [
      { tabla: 'proyectos', refDexie: db.proyectos },
      { tabla: 'hitos_wbs', refDexie: db.hitos_wbs },
      { tabla: 'tareas', refDexie: db.tareas },
      { tabla: 'actividades_personales', refDexie: db.actividades_personales },
      { tabla: 'subtareas_pasos', refDexie: db.subtareas_pasos },
      { tabla: 'metas_planes', refDexie: db.metas_planes },
      { tabla: 'planes_accion_hitos', refDexie: db.planes_accion_hitos },
      { tabla: 'habitos_metas_vinculos', refDexie: db.habitos_metas_vinculos },
      ...(db.habito_cumplimiento_logs
        ? [{ tabla: 'habito_cumplimiento_logs', refDexie: db.habito_cumplimiento_logs }]
        : []),
      { tabla: 'gastos', refDexie: db.gastos },
      { tabla: 'ingresos', refDexie: db.ingresos },
      { tabla: 'cuotas', refDexie: db.cuotas },
      ...(db.cuentas_financieras
        ? [{ tabla: 'cuentas_financieras', refDexie: db.cuentas_financieras }]
        : []),
      ...(db.transferencias_financieras
        ? [{ tabla: 'transferencias_financieras', refDexie: db.transferencias_financieras }]
        : []),
      ...(db.reglas_recurrencia_financiera
        ? [{ tabla: 'reglas_recurrencia_financiera', refDexie: db.reglas_recurrencia_financiera }]
        : []),
      { tabla: 'notas', refDexie: db.notas },
      { tabla: 'ideas', refDexie: db.ideas },
      ...(db.decisiones_tradeoff
        ? [{ tabla: 'decisiones_tradeoff', refDexie: db.decisiones_tradeoff }]
        : []),
      ...(db.riesgos_proyecto
        ? [{ tabla: 'riesgos_proyecto', refDexie: db.riesgos_proyecto }]
        : []),
      ...(db.proyectos_relaciones
        ? [{ tabla: 'proyectos_relaciones', refDexie: db.proyectos_relaciones }]
        : []),
      ...(db.tareas_proyectos_vinculos
        ? [{ tabla: 'tareas_proyectos_vinculos', refDexie: db.tareas_proyectos_vinculos }]
        : []),
      ...(db.registros_sueno
        ? [{ tabla: 'registros_sueno', refDexie: db.registros_sueno }]
        : []),
      ...(db.configuracion_usuario
        ? [{ tabla: 'configuracion_usuario', refDexie: db.configuracion_usuario }]
        : [])
    ] as const;

    const configuracionesFiltradas = configuraciones.filter((c) => {
      if (tablasFiltro && tablasFiltro.length > 0) {
        return tablasFiltro.includes(c.tabla);
      }
      // REQ-WEB-01 / REQ-FIX-16: Suprimir peticiones a tablas inexistentes en Supabase ('gastos', 'ingresos', 'cuotas' 404)
      return !this.debeOmitirTablaRemota(c.tabla);
    });

    for (const { tabla, refDexie } of configuracionesFiltradas) {
      if (!tablasFiltro?.includes(tabla) && this.debeOmitirTablaRemota(tabla)) {
        continue;
      }

      try {
        // REQ-SYNC-PROD-08-FIX: Paginación en bloques de 250 filas con persistencia aislada por tabla
        // para prevenir saturación de frames HTTP/2 (ERR_CONNECTION_CLOSED) y efecto dominó entre tablas.
        const PAGE_SIZE = 250;
        let offset = 0;
        let hasMore = true;
        let data: (Record<string, unknown> & { id?: string; codigo_legado?: string; created_at?: string; fecha_gasto?: string; fecha_ingreso?: string; updated_at?: string })[] = [];
        let descargaCompleta = true;

        // REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Retirar 'gastos' e 'ingresos' del recorte de 90 días
        // para garantizar paridad histórica completa entre Producción, localhost y móvil.
        const tablasAltoVolumen = ['habitos_registros', 'habito_cumplimiento_logs'];
        const cutoffIso = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

        while (hasMore) {
          let query = this.supabase.from(tabla).select('*');
          if (tablasAltoVolumen.includes(tabla) && typeof query?.gte === 'function') {
            query = query.gte('created_at', cutoffIso);
          }

          const to = offset + PAGE_SIZE - 1;
          const chunkPromise = typeof query?.range === 'function'
            ? query.range(offset, to)
            : (typeof query?.limit === 'function' ? query.limit(PAGE_SIZE) : query);

          const chunkRes = await chunkPromise;
          const { data: chunk, error } = chunkRes || {};

          if (error) {
            descargaCompleta = false;
            hasMore = false;
            if (this.esErrorTablaInexistente(error)) {
              this.registrarTablaInexistente(tabla);
            } else {
              console.warn(`[SyncManager] Aviso al descargar tabla remota ${tabla} (offset ${offset}):`, error.message);
              summary.fallidos++;
            }
            break;
          }

          const records = Array.isArray(chunk) ? chunk : (Array.isArray(chunkRes) ? chunkRes : []);

          if (!records || records.length === 0) {
            hasMore = false;
            break;
          }

          data.push(...records);

          if (typeof query?.range !== 'function' || records.length < PAGE_SIZE) {
            hasMore = false;
          } else {
            offset += PAGE_SIZE;
          }
        }

        if (!descargaCompleta) {
          continue;
        }

        // Enriquecer mapas UUID -> Código y Código -> UUID con datos remotos frescos (REQ-FIX-10 / REQ-BUGFIX-72)
        if (tabla === 'proyectos') {
          for (const item of data) {
            const cod = item.codigo_legado || extraerCodigoCanonico(item);
            if (item.id) {
              if (cod) {
                proyUuidToCod.set(String(item.id), cod);
                proyUuidToCod.set(String(item.id).toUpperCase(), cod);
                proyCodToUuid.set(cod, String(item.id));
                proyCodToUuid.set(cod.toUpperCase(), String(item.id));
              }
              proyCodToUuid.set(String(item.id), String(item.id));
            }
          }
        } else if (tabla === 'hitos_wbs') {
          for (const item of data) {
            const cod = item.codigo_legado || extraerCodigoCanonico(item);
            if (item.id) {
              if (cod) {
                hitoUuidToCod.set(String(item.id), cod);
                hitoUuidToCod.set(String(item.id).toUpperCase(), cod);
                hitoCodToUuid.set(cod, String(item.id));
                hitoCodToUuid.set(cod.toUpperCase(), String(item.id));
              }
              hitoCodToUuid.set(String(item.id), String(item.id));
            }
          }
        } else if (tabla === 'tareas') {
          for (const item of data) {
            const cod = extraerCodigoCanonico(item);
            if (item.id && cod) {
              tareaUuidToCod.set(String(item.id), cod);
              tareaUuidToCod.set(String(item.id).toUpperCase(), cod);
            }
          }
        } else if (tabla === 'actividades_personales') {
          for (const item of data) {
            const cod = extraerCodigoCanonico(item);
            if (item.id && cod) {
              actividadUuidToCod.set(String(item.id), cod);
              actividadUuidToCod.set(String(item.id).toUpperCase(), cod);
            }
          }
        }

        // Recuperar IDs pendientes en local para proteger cambios sin sincronizar (permitir que la nube reconcilie 'error')
        const tableCast = refDexie as unknown as Table<Record<string, unknown>, string>;
        const idsPendientesLocales = new Set<string>();
        try {
          const w = tableCast.where('sync_status');
          const keys = typeof w.equals === 'function'
            ? await w.equals('pending').primaryKeys()
            : typeof w.anyOf === 'function'
              ? await w.anyOf(['pending']).primaryKeys()
              : [];
          keys.forEach((k: unknown) => idsPendientesLocales.add(String(k)));
        } catch {
          // Fallback defensivo
        }

        // Indexar registros locales actuales por código canónico (codigo_legado) y por ID para evitar duplicar semillas
        const mapaLocalPorCodigo = new Map<string, Record<string, unknown>>();
        const mapaLocalPorId = new Map<string, Record<string, unknown>>();
        let actuales: Record<string, unknown>[] = [];
        try {
          if (typeof tableCast.toArray === 'function') {
            actuales = (await tableCast.toArray()) || [];
            if (Array.isArray(actuales)) {
              for (const loc of actuales) {
                if (loc.id) mapaLocalPorId.set(String(loc.id), loc);
                const cod = extraerCodigoCanonico(loc);
                if (cod) mapaLocalPorCodigo.set(cod, loc);
              }
            }
          }
        } catch {
          // Tolerancia ante mocks parciales en pruebas unitarias
        }

        const idsObsoletosAEliminar: string[] = [];
        const registrosParaActualizar: Record<string, unknown>[] = [];

        // REQ-BUGFIX-74-EXEC: Diffing de eliminaciones remotas (Hard-Deletes en Dispositivo B - Sprint 1)
        // Si un registro local está 'synced' pero ya no existe en el catálogo remoto de Supabase,
        // fue eliminado en la nube (ej. desde Dispositivo A) y debe eliminarse de Dexie localmente.
        // REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Candado extra para Finanzas — jamás borrar registros locales
        // si el bootstrap Push-First no ha cerrado o aún quedan registros locales en 'pending'.
        const esTablaFinanciera =
          tabla === 'gastos' ||
          tabla === 'ingresos' ||
          tabla === 'cuotas' ||
          tabla === 'cuentas_financieras' ||
          tabla === 'transferencias_financieras' ||
          tabla === 'reglas_recurrencia_financiera';
        const permitirDiffDeleteLocal =
          !esTablaFinanciera || (this.estaBootstrapFinanzasCompletado() && idsPendientesLocales.size === 0);

        if (descargaCompleta && permitirDiffDeleteLocal && Array.isArray(actuales) && actuales.length > 0) {
          const idsRemotosDescargados = new Set<string>();
          const codigosRemotosDescargados = new Set<string>();
          for (const item of data) {
            if (item?.id) {
              idsRemotosDescargados.add(String(item.id));
              idsRemotosDescargados.add(String(item.id).toLowerCase());
            }
            const cod = item?.codigo_legado || extraerCodigoCanonico(item);
            if (cod) {
              codigosRemotosDescargados.add(cod);
              codigosRemotosDescargados.add(cod.toUpperCase());
            }
          }

          for (const loc of actuales) {
            if (!loc || !loc.id) continue;
            const locId = String(loc.id);

            // Proteger estrictamente registros locales creados o modificados que aún no se han subido
            if (loc.sync_status !== 'synced') continue;

            // Omitir si ya tiene lápida local o ya está encolado para eliminar
            if (tombstonesLocalesSet.has(locId) || idsObsoletosAEliminar.includes(locId)) continue;

            // Para tablas con límite de ventana de fecha (90 días), sólo comparar si el registro está dentro de la ventana
            if (tablasAltoVolumen.includes(tabla)) {
              const fRef = String(loc.created_at || loc.fecha_gasto || loc.fecha_ingreso || loc.updated_at || '');
              if (fRef && new Date(fRef).getTime() < new Date(cutoffIso).getTime()) {
                continue;
              }
            }

            const locCod = extraerCodigoCanonico(loc);
            const existeEnRemoto = idsRemotosDescargados.has(locId) ||
              idsRemotosDescargados.has(locId.toLowerCase()) ||
              (locCod && (codigosRemotosDescargados.has(locCod) || codigosRemotosDescargados.has(locCod.toUpperCase())));

            if (!existeEnRemoto) {
              idsObsoletosAEliminar.push(locId);
            }
          }
        }

        for (const item of data) {
          if (!item || !item.id) continue;
          const idStr = String(item.id);
          const codRemoto = extraerCodigoCanonico(item);

          // REQ-ARCH-75-EXEC Regla Anti-Resurrección (Sprint 2):
          // Antes de insertar un registro descargado de Supabase en Dexie, cruzar su ID contra sync_deletions / tombstones.
          // Si el ID está en la cola de borrado, IGNORAR la actualización remota (el borrado local gana).
          if (
            tombstonesLocalesSet.has(idStr) ||
            tombstonesLocalesSet.has(idStr.toLowerCase()) ||
            (codRemoto && (tombstonesLocalesSet.has(codRemoto) || tombstonesLocalesSet.has(codRemoto.toLowerCase())))
          ) {
            continue;
          }

          if (idsPendientesLocales.has(idStr)) continue;

          const existentePorCodigo = (tabla !== 'ideas' && codRemoto) ? mapaLocalPorCodigo.get(codRemoto) : undefined;
          const existentePorId = mapaLocalPorId.get(idStr);
          const localPrevio = existentePorCodigo || existentePorId;

          if (localPrevio && localPrevio.sync_status === 'pending') {
            continue;
          }

          let registroFinal: unknown = {
            ...item,
            sync_status: 'synced' as const
          };

          if (tabla === 'actividades_personales') {
            registroFinal = sanitizarActividadInbound(item, localPrevio);
          } else if (tabla === 'metas_planes') {
            const enfoqueRemoto =
              item.tipo_enfoque === 'PLAN_PROGRESIVO' || localPrevio?.tipo_enfoque === 'PLAN_PROGRESIVO'
                ? 'PLAN_PROGRESIVO'
                : 'META_FINITA';
            registroFinal = {
              ...item,
              tipo_enfoque: enfoqueRemoto,
              sync_status: 'synced' as const
            };
          } else if (tabla === 'habito_cumplimiento_logs') {
            registroFinal = sanitizarHabitoLogInbound(item, localPrevio);
          } else if (tabla === 'gastos' || tabla === 'ingresos' || tabla === 'cuotas') {
            registroFinal = this.preservarCamposLocalesFinanzas(tabla, item, localPrevio);
          } else if (tabla === 'configuracion_usuario') {
            let valorFusionado: unknown = item.valor !== undefined && item.valor !== null ? item.valor : {};
            if (localPrevio) {
              if (idStr === PLANTILLAS_GASTO_CONFIG_KEY) {
                valorFusionado = mergePlantillasGastoPorId(valorFusionado, localPrevio.valor);
              } else if (idStr === GASTOS_POR_DETALLAR_CONFIG_KEY) {
                valorFusionado = mergeGastosPorDetallar(valorFusionado, localPrevio.valor);
              } else if (idStr === NOTAS_CUADERNOS_ELIMINADOS_KEY) {
                valorFusionado = mergeCuadernosEliminados(valorFusionado, localPrevio.valor);
              } else if (idStr === NOTAS_CUADERNOS_META_KEY) {
                valorFusionado = mergeCuadernosMeta(valorFusionado, localPrevio.valor);
              } else if (idStr === NOTAS_PLANTILLAS_CUSTOM_KEY) {
                valorFusionado = mergePlantillasNotasPorId(valorFusionado, localPrevio.valor);
              }
            }
            registroFinal = {
              ...item,
              valor: valorFusionado,
              sync_status: 'synced' as const
            };
          } else if (tabla === 'subtareas_pasos') {
            registroFinal = sanitizarSubtareaInbound(item, localPrevio, tareaUuidToCod, actividadUuidToCod);
          } else if (tabla === 'hitos_wbs') {
            registroFinal = sanitizarHitoInbound(item, localPrevio, proyUuidToCod, proyCodToUuid);
          } else if (tabla === 'tareas') {
            registroFinal = sanitizarTareaInbound(item, localPrevio, proyUuidToCod, hitoUuidToCod, tareaUuidToCod, proyCodToUuid, hitoCodToUuid);
          } else if (tabla === 'decisiones_tradeoff') {
            const matrizObj =
              item.matriz_evaluacion_json && typeof item.matriz_evaluacion_json === 'object'
                ? (item.matriz_evaluacion_json as Record<string, unknown>)
                : {};
            const fechaReg = String(item.fecha_registro || item.created_at || new Date().toISOString());
            const fechaRegDate = new Date(fechaReg);
            const fechaDecisionLocal = Number.isNaN(fechaRegDate.getTime())
              ? fechaReg.slice(0, 10)
              : formatFechaIsoLocal(fechaRegDate);
            const alts = Array.isArray(item.alternativas_json) ? item.alternativas_json : [];
            registroFinal = {
              ...item,
              alternativas_json: alts,
              opciones_json: alts,
              opcion_ganadora: typeof item.alternativa_recomendada === 'string' ? item.alternativa_recomendada : '',
              puntaje_ganador: typeof item.score_ganador === 'number' ? item.score_ganador : Number(item.score_ganador) || 0,
              justificacion: typeof matrizObj.justificacion === 'string' ? matrizObj.justificacion : undefined,
              fecha_decision: fechaDecisionLocal,
              sync_status: 'synced' as const
            };
          } else if (tabla === 'notas') {
            registroFinal = sanitizarNotaInbound(item, localPrevio);
          } else if (tabla === 'ideas') {
            registroFinal = sanitizarIdeaInbound(item, localPrevio);
          } else if (tabla === 'registros_sueno') {
            registroFinal = sanitizarRegistroSuenoInbound(item, localPrevio);
          } else if (existentePorCodigo && existentePorCodigo.id && existentePorCodigo.id !== item.id) {
            registroFinal = {
              ...fusionarRegistrosDuplicados(existentePorCodigo, registroFinal as Record<string, unknown>),
              id: item.id,
              sync_status: 'synced' as const
            };
          }

          if (tabla !== 'ideas' && existentePorCodigo && existentePorCodigo.id && existentePorCodigo.id !== item.id) {
            idsObsoletosAEliminar.push(String(existentePorCodigo.id));
          }

          // REQ-SYNC-PROD-06-FIX: El estado proveniente de Supabase (Single Source of Truth)
          // prevalece sobre registros locales ('synced' / 'error') siempre que difiera en valores (!sonRegistrosIdenticos),
          // sin descartarse por desfase de reloj (clock skew) entre dispositivos.
          if (localPrevio && !idsObsoletosAEliminar.includes(String(localPrevio.id))) {
            if (sonRegistrosIdenticos(registroFinal as Record<string, unknown>, localPrevio)) {
              continue;
            }
          }

          registrosParaActualizar.push(registroFinal as Record<string, unknown>);
        }

        if (idsObsoletosAEliminar.length > 0 || registrosParaActualizar.length > 0) {
          this.setSyncState('syncing');

          const persistirTablaLocal = async () => {
            if (idsObsoletosAEliminar.length > 0 && typeof tableCast?.bulkDelete === 'function') {
              await tableCast.bulkDelete(idsObsoletosAEliminar);
            }
            if (registrosParaActualizar.length > 0 && typeof tableCast?.bulkPut === 'function') {
              await tableCast.bulkPut(registrosParaActualizar);
              summary.descargados += registrosParaActualizar.length;
            }
          };

          try {
            if (typeof db.transaction === 'function' && tableCast && typeof tableCast.bulkPut === 'function') {
              await db.transaction('rw', [tableCast], persistirTablaLocal);
            } else {
              await persistirTablaLocal();
            }
          } catch (txErr) {
            console.warn(`[SyncManager] Fallback a escrituras directas en tabla ${tabla} tras error en transacción:`, txErr);
            await persistirTablaLocal();
          }
        }
      } catch (err) {
        if (this.esErrorTablaInexistente(err)) {
          this.registrarTablaInexistente(tabla);
        } else {
          console.warn(`[SyncManager] Error al sincronizar tabla descendente ${tabla}:`, err);
          summary.fallidos++;
        }
        continue;
      }
    }

    if (summary.descargados > 0) {
      await sanearDuplicadosDexie();
      this.setSyncState('synced');
    }

    // REQ-FIX-SEED-FLASH-01: Tras pull real contra Supabase, marcar cuenta sincronizada
    // para inhibir futura auto-siembra y purgar cualquier remanente semilla sintético en Dexie.
    marcarCuentaSincronizadaSinSemilla();
    await purgarRegistrosSemillaSinteticos().catch(() => 0);

    // REQ-BUGFIX-72-EXEC: Resolver en lote tareas e hitos en cuarentena tras el pull usando los mapas en memoria
    await this.resolverHitosEnCuarentena(proyCodToUuid);
    await this.resolverTareasEnCuarentena(proyCodToUuid, hitoCodToUuid);

    return summary;
  }

  /**
   * Procesa la cola de cambios locales pendientes hacia Supabase (Push Outbox)
   */
  public async procesarColaPendiente(): Promise<void> {
    await this.syncPendingRecords();
  }

  /**
   * Sincronización bidireccional completa (REQ-SYNC-PROD-08-FIX):
   * 1. Pull nube -> local (descargarDatosDescendientes) con aislamiento de errores por tabla
   * 2. Push local -> nube (procesarColaPendiente) garantizado para no bloquear cambios pendientes
   * 3. Sincronización de fallback con el puente HTTP local 127.0.0.1:48123
   */
  public async sincronizarTodo(): Promise<void> {
    await this.resolverUsuarioActivo().catch(() => { });

    // REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Bootstrap Push-First antes del primer pull financiero
    if (!this.estaBootstrapFinanzasCompletado()) {
      await this.ejecutarBootstrapFinanzasPushFirst().catch(() => false);
    }

    const pullResult = await this.descargarDatosDescendientes();
    if (pullResult.fallidos > 0) {
      console.warn(`[SyncManager] Pull remoto registró ${pullResult.fallidos} tabla(s) fallida(s). Continuando hacia ciclo push.`);
    }

    await this.procesarColaPendiente();

    // Si Supabase es mock o no hubo datos remotos, hidratar desde el almacén local en disco
    if (pullResult.descargados === 0) {
      await this.cargarSnapshotDesdePuenteLocal();
    }
    // Publicar snapshot en el puente local para que la otra instancia (Electron o Web) lo reciba
    await this.guardarSnapshotEnPuenteLocal();
  }

  /**
   * Guarda un snapshot completo de las tablas operativas en el puente local HTTP 127.0.0.1:48123
   */
  public async guardarSnapshotEnPuenteLocal(): Promise<boolean> {
    if (!esEntornoEscritorioLocal()) return false;
    if (typeof fetch === 'undefined') return false;

    try {
      const [
        tareas,
        actividades,
        gastos,
        ingresos,
        cuotas,
        cuentasFinancieras,
        transferenciasFinancieras,
        reglasRecurrenciaFinanciera,
        proyectos,
        hitos,
        metas,
        hitosPlan,
        vinculosMeta,
        ideas,
        notas,
        registrosSueno,
        configuracionUsuario
      ] = await Promise.all([
        db.tareas.toArray(),
        db.actividades_personales.toArray(),
        db.gastos.toArray(),
        db.ingresos.toArray(),
        db.cuotas.toArray(),
        db.cuentas_financieras ? db.cuentas_financieras.toArray() : Promise.resolve([]),
        db.transferencias_financieras ? db.transferencias_financieras.toArray() : Promise.resolve([]),
        db.reglas_recurrencia_financiera ? db.reglas_recurrencia_financiera.toArray() : Promise.resolve([]),
        db.proyectos.toArray(),
        db.hitos_wbs.toArray(),
        db.metas_planes.toArray(),
        db.planes_accion_hitos.toArray(),
        db.habitos_metas_vinculos.toArray(),
        db.ideas.toArray(),
        db.notas.toArray(),
        db.registros_sueno ? db.registros_sueno.toArray() : Promise.resolve([]),
        db.configuracion_usuario ? db.configuracion_usuario.toArray() : Promise.resolve([])
      ]);

      const payload = {
        version: 1,
        timestamp: Date.now(),
        data: {
          tareas: tareas.filter((t) => !esIdSemillaSintetico(t?.id)),
          actividades: actividades.filter((a) => !esIdSemillaSintetico(a?.id)),
          gastos: gastos.filter((g) => !esIdSemillaSintetico(g?.id)),
          ingresos: ingresos.filter((i) => !esIdSemillaSintetico(i?.id)),
          cuotas: cuotas.filter((c) => !esIdSemillaSintetico(c?.id)),
          cuentas_financieras: cuentasFinancieras,
          transferencias_financieras: transferenciasFinancieras,
          reglas_recurrencia_financiera: reglasRecurrenciaFinanciera,
          proyectos: proyectos.filter((p) => !esIdSemillaSintetico(p?.id)),
          hitos: hitos.filter((h) => !esIdSemillaSintetico(h?.id)),
          metas: metas.filter((m) => !esIdSemillaSintetico(m?.id)),
          hitosPlan,
          vinculosMeta,
          ideas: ideas.filter((idRec) => !esIdSemillaSintetico(idRec?.id)),
          notas: notas.filter((n) => !esIdSemillaSintetico(n?.id)),
          registros_sueno: registrosSueno,
          configuracion_usuario: configuracionUsuario
        }
      };

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 600);

      const res = await fetch('http://127.0.0.1:48123/api/sync-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      return res.ok;
    } catch {
      // Silencioso si Electron o el socket local no están corriendo
      return false;
    }
  }

  /**
   * Descarga e hidrata un snapshot desde el puente local HTTP 127.0.0.1:48123 hacia Dexie
   */
  public async cargarSnapshotDesdePuenteLocal(): Promise<boolean> {
    if (!esEntornoEscritorioLocal()) return false;
    if (typeof fetch === 'undefined') return false;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 600);

      const res = await fetch('http://127.0.0.1:48123/api/sync-data', {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (!res.ok) return false;
      const json = await res.json();
      if (!json || !json.data) return false;

      const {
        tareas,
        actividades,
        gastos,
        ingresos,
        cuotas,
        cuentas_financieras: cuentasFinancieras,
        transferencias_financieras: transferenciasFinancieras,
        reglas_recurrencia_financiera: reglasRecurrenciaFinanciera,
        proyectos,
        hitos,
        metas,
        hitosPlan,
        vinculosMeta,
        ideas,
        notas,
        registros_sueno: registrosSueno,
        configuracion_usuario: configuracionUsuario
      } = json.data;

      // REQ-FIX-FINANZAS-SYNC-PARIDAD-01: Cargar tombstones locales por tabla para impedir resurrecciones desde el puente local
      const tombstonesPorTabla = new Map<string, Set<string>>();
      try {
        if (db.tombstones && typeof db.tombstones.toArray === 'function') {
          const allTombstones = await db.tombstones.toArray();
          for (const tb of allTombstones || []) {
            if (!tb?.id || !tb?.tabla) continue;
            const setTabla = tombstonesPorTabla.get(tb.tabla) || new Set<string>();
            setTabla.add(String(tb.id));
            setTabla.add(String(tb.id).toLowerCase());
            tombstonesPorTabla.set(tb.tabla, setTabla);
          }
        }
      } catch {
        // Tolerancia en entornos mock/test
      }

      const esBloqueadoPorTombstone = (tabla: string, id: unknown): boolean => {
        if (!id) return false;
        const setTabla = tombstonesPorTabla.get(tabla);
        if (!setTabla) return false;
        const idStr = String(id);
        return setTabla.has(idStr) || setTabla.has(idStr.toLowerCase());
      };

      const obtenerKeysPendientes = async (table: Table<unknown, string> | { where: (col: string) => { anyOf?: (v: string[]) => { primaryKeys: () => Promise<unknown[]> }; equals?: (v: string) => { primaryKeys: () => Promise<unknown[]> } } }) => {
        try {
          const w = table.where('sync_status');
          const keys = typeof w.anyOf === 'function'
            ? await w.anyOf(['pending', 'error']).primaryKeys()
            : (typeof w.equals === 'function' ? await w.equals('pending').primaryKeys() : []);
          return new Set((keys || []).map((k: unknown) => String(k)));
        } catch {
          return new Set<string>();
        }
      };

      const tablasTransaccion: Table<unknown, string>[] = [
        db.tareas as unknown as Table<unknown, string>,
        db.actividades_personales as unknown as Table<unknown, string>,
        db.gastos as unknown as Table<unknown, string>,
        db.ingresos as unknown as Table<unknown, string>,
        db.cuotas as unknown as Table<unknown, string>,
        ...(db.cuentas_financieras ? [db.cuentas_financieras as unknown as Table<unknown, string>] : []),
        ...(db.transferencias_financieras ? [db.transferencias_financieras as unknown as Table<unknown, string>] : []),
        ...(db.reglas_recurrencia_financiera ? [db.reglas_recurrencia_financiera as unknown as Table<unknown, string>] : []),
        db.proyectos as unknown as Table<unknown, string>,
        db.hitos_wbs as unknown as Table<unknown, string>,
        db.metas_planes as unknown as Table<unknown, string>,
        db.planes_accion_hitos as unknown as Table<unknown, string>,
        db.habitos_metas_vinculos as unknown as Table<unknown, string>,
        db.ideas as unknown as Table<unknown, string>,
        db.notas as unknown as Table<unknown, string>,
        ...(db.registros_sueno ? [db.registros_sueno as unknown as Table<unknown, string>] : []),
        ...(db.configuracion_usuario ? [db.configuracion_usuario as unknown as Table<unknown, string>] : [])
      ];

      await db.transaction('rw', tablasTransaccion, async () => {
        if (Array.isArray(tareas) && tareas.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.tareas);
          const toPut = tareas.filter(
            (t) => t.id && !esIdSemillaSintetico(t.id) && !esBloqueadoPorTombstone('tareas', t.id) && !pendingIds.has(String(t.id))
          );
          if (toPut.length > 0) await db.tareas.bulkPut(toPut);
        }
        if (Array.isArray(actividades) && actividades.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.actividades_personales);
          const toPut = actividades.filter(
            (a) => a.id && !esIdSemillaSintetico(a.id) && !esBloqueadoPorTombstone('actividades_personales', a.id) && !pendingIds.has(String(a.id))
          );
          if (toPut.length > 0) await db.actividades_personales.bulkPut(toPut);
        }
        if (Array.isArray(gastos) && gastos.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.gastos);
          const toPut = gastos.filter(
            (g) => g.id && !esIdSemillaSintetico(g.id) && !esBloqueadoPorTombstone('gastos', g.id) && !pendingIds.has(String(g.id))
          );
          if (toPut.length > 0) await db.gastos.bulkPut(toPut);
        }
        if (Array.isArray(ingresos) && ingresos.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.ingresos);
          const toPut = ingresos.filter(
            (i) => i.id && !esIdSemillaSintetico(i.id) && !esBloqueadoPorTombstone('ingresos', i.id) && !pendingIds.has(String(i.id))
          );
          if (toPut.length > 0) await db.ingresos.bulkPut(toPut);
        }
        if (Array.isArray(cuotas) && cuotas.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.cuotas);
          const toPut = cuotas.filter(
            (c) => c.id && !esIdSemillaSintetico(c.id) && !esBloqueadoPorTombstone('cuotas', c.id) && !pendingIds.has(String(c.id))
          );
          if (toPut.length > 0) await db.cuotas.bulkPut(toPut);
        }
        if (Array.isArray(proyectos) && proyectos.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.proyectos);
          const toPut = proyectos.filter(
            (p) => p.id && !esIdSemillaSintetico(p.id) && !esBloqueadoPorTombstone('proyectos', p.id) && !pendingIds.has(String(p.id))
          );
          if (toPut.length > 0) await db.proyectos.bulkPut(toPut);
        }
        if (Array.isArray(hitos) && hitos.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.hitos_wbs);
          const toPut = hitos.filter(
            (h) => h.id && !esIdSemillaSintetico(h.id) && !esBloqueadoPorTombstone('hitos_wbs', h.id) && !pendingIds.has(String(h.id))
          );
          if (toPut.length > 0) await db.hitos_wbs.bulkPut(toPut);
        }
        if (Array.isArray(metas) && metas.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.metas_planes);
          const toPut = metas.filter(
            (m) => m.id && !esIdSemillaSintetico(m.id) && !esBloqueadoPorTombstone('metas_planes', m.id) && !pendingIds.has(String(m.id))
          );
          if (toPut.length > 0) await db.metas_planes.bulkPut(toPut);
        }
        if (Array.isArray(hitosPlan) && hitosPlan.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.planes_accion_hitos);
          const toPut = hitosPlan.filter(
            (hp) => hp.id && !esBloqueadoPorTombstone('planes_accion_hitos', hp.id) && !pendingIds.has(String(hp.id))
          );
          if (toPut.length > 0) await db.planes_accion_hitos.bulkPut(toPut);
        }
        if (Array.isArray(vinculosMeta) && vinculosMeta.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.habitos_metas_vinculos);
          const toPut = vinculosMeta.filter(
            (vm) => vm.id && !esBloqueadoPorTombstone('habitos_metas_vinculos', vm.id) && !pendingIds.has(String(vm.id))
          );
          if (toPut.length > 0) await db.habitos_metas_vinculos.bulkPut(toPut);
        }
        if (Array.isArray(ideas) && ideas.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.ideas);
          const toPut = ideas.filter(
            (i) => i.id && !esIdSemillaSintetico(i.id) && !esBloqueadoPorTombstone('ideas', i.id) && !pendingIds.has(String(i.id))
          );
          if (toPut.length > 0) await db.ideas.bulkPut(toPut);
        }
        if (Array.isArray(notas) && notas.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.notas);
          const toPut = notas.filter(
            (n) => n.id && !esIdSemillaSintetico(n.id) && !esBloqueadoPorTombstone('notas', n.id) && !pendingIds.has(String(n.id))
          );
          if (toPut.length > 0) await db.notas.bulkPut(toPut);
        }
        if (db.registros_sueno && Array.isArray(registrosSueno) && registrosSueno.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.registros_sueno);
          const toPut = registrosSueno.filter(
            (rs) => rs.id && !esBloqueadoPorTombstone('registros_sueno', rs.id) && !pendingIds.has(String(rs.id))
          );
          if (toPut.length > 0) await db.registros_sueno.bulkPut(toPut);
        }
        if (db.configuracion_usuario && Array.isArray(configuracionUsuario) && configuracionUsuario.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.configuracion_usuario);
          const toPut = configuracionUsuario.filter(
            (cfg) => cfg.id && !esBloqueadoPorTombstone('configuracion_usuario', cfg.id) && !pendingIds.has(String(cfg.id))
          );
          if (toPut.length > 0) await db.configuracion_usuario.bulkPut(toPut);
        }
        if (db.cuentas_financieras && Array.isArray(cuentasFinancieras) && cuentasFinancieras.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.cuentas_financieras);
          const toPut = cuentasFinancieras.filter(
            (c) => c.id && !esBloqueadoPorTombstone('cuentas_financieras', c.id) && !pendingIds.has(String(c.id))
          );
          if (toPut.length > 0) await db.cuentas_financieras.bulkPut(toPut);
        }
        if (db.transferencias_financieras && Array.isArray(transferenciasFinancieras) && transferenciasFinancieras.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.transferencias_financieras);
          const toPut = transferenciasFinancieras.filter(
            (tr) => tr.id && !esBloqueadoPorTombstone('transferencias_financieras', tr.id) && !pendingIds.has(String(tr.id))
          );
          if (toPut.length > 0) await db.transferencias_financieras.bulkPut(toPut);
        }
        if (db.reglas_recurrencia_financiera && Array.isArray(reglasRecurrenciaFinanciera) && reglasRecurrenciaFinanciera.length > 0) {
          const pendingIds = await obtenerKeysPendientes(db.reglas_recurrencia_financiera);
          const toPut = reglasRecurrenciaFinanciera.filter(
            (rr) => rr.id && !esBloqueadoPorTombstone('reglas_recurrencia_financiera', rr.id) && !pendingIds.has(String(rr.id))
          );
          if (toPut.length > 0) await db.reglas_recurrencia_financiera.bulkPut(toPut);
        }
      });

      await sanearDuplicadosDexie();
      return true;
    } catch {
      return false;
    }
  }
}

export const syncManager = new SyncManager();
