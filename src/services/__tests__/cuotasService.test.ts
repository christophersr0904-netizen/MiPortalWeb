import { describe, it, expect, vi, afterEach } from 'vitest';
import { db } from '../../db/db';
import { actualizarCuota, eliminarCuota } from '../cuotasService';
import { syncManager } from '../syncManager';
import * as calendarSyncService from '../calendarSyncService';
import type { CuotaRecord } from '../../types';

describe('REQ-FIX-SYNC-3WAY-01: Sincronización 3 vías en cuotasService', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const cuotaVinculada: CuotaRecord = {
    id: 'cuo-3way-1',
    user_id: 'u1',
    codigo_legado: 'CUO-010',
    entidad_financiera: 'BCP Visa',
    numero_cuota: 2,
    total_cuotas: 6,
    monto_cuota: 450,
    moneda: 'PEN',
    fecha_vencimiento: '2026-12-05',
    estado_cuota: 'PENDIENTE',
    id_evento_calendar: 'gcal-cuo-010',
    updated_at: '2026-11-25T10:00:00Z',
    sync_status: 'synced'
  };

  it('eliminarCuota registra tombstone, elimina en Dexie y dispara DELETE en Google Calendar sin dejar huérfanos', async () => {
    const getSpy = vi.spyOn(db.cuotas, 'get').mockResolvedValue(cuotaVinculada);
    const deleteSpy = vi.spyOn(db.cuotas, 'delete').mockResolvedValue(undefined);
    const tombstonePutSpy = vi.spyOn(db.tombstones, 'put').mockResolvedValue('cuo-3way-1');
    const syncDelPutSpy = vi.spyOn(db.sync_deletions, 'put').mockResolvedValue('cuo-3way-1');
    const delGcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarEliminacionCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3' });
    const syncSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);

    const ok = await eliminarCuota('cuo-3way-1');
    expect(ok).toBe(true);
    expect(getSpy).toHaveBeenCalledWith('cuo-3way-1');
    expect(tombstonePutSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cuo-3way-1',
        tabla: 'cuotas'
      })
    );
    expect(syncDelPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cuo-3way-1',
        tabla_afectada: 'cuotas'
      })
    );
    expect(deleteSpy).toHaveBeenCalledWith('cuo-3way-1');
    expect(delGcalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cuo-3way-1',
        codigo_legado: 'CUO-010',
        id_evento_calendar: 'gcal-cuo-010',
        tipo_entidad: 'CUOTA'
      }),
      'ALL'
    );
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });

  it('actualizarCuota despacha PATCH a Google Calendar cuando cambia fecha/monto y omite GCal si solo concilia estado_cuota', async () => {
    vi.spyOn(db.cuotas, 'get').mockResolvedValue(cuotaVinculada);
    vi.spyOn(db.cuotas, 'update').mockResolvedValue(1);
    const syncCuotaGcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarCuotaCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-cuo-010' });
    const syncSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);

    // 1. Solo conciliación (estado_cuota): NO debe tocar Google Calendar
    await actualizarCuota('cuo-3way-1', { estado_cuota: 'PAGADO' });
    expect(syncCuotaGcalSpy).not.toHaveBeenCalled();

    // 2. Cambio de fecha_vencimiento o monto_cuota: SÍ debe disparar PATCH (UPSERT)
    await actualizarCuota('cuo-3way-1', { fecha_vencimiento: '2026-12-10', monto_cuota: 480 });
    expect(syncCuotaGcalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cuo-3way-1',
        fecha_vencimiento: '2026-12-10',
        monto_cuota: 480,
        id_evento_calendar: 'gcal-cuo-010'
      }),
      'UPSERT'
    );
    expect(syncSpy).toHaveBeenCalledTimes(2);
  });
});
