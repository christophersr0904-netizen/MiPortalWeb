import { describe, it, expect, vi, beforeEach } from 'vitest';
import { acreditarHorasFocoEnTareaPorId } from '../../hooks/useCockpitPomodoro';
import { formatearSegundosMMSS } from '../PomodoroGlobalContext';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';

vi.mock('../../db/db', () => ({
  db: {
    tareas: {
      get: vi.fn(),
      update: vi.fn()
    }
  }
}));

vi.mock('../../services/syncManager', () => ({
  syncManager: {
    syncPendingRecords: vi.fn().mockResolvedValue(undefined),
    guardarSnapshotEnPuenteLocal: vi.fn().mockResolvedValue(undefined)
  }
}));

describe('PomodoroGlobalContext & acreditarHorasFocoEnTareaPorId (REQ-KANBAN-08)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('formatea segundos en MM:SS de forma determinista', () => {
    expect(formatearSegundosMMSS(1500)).toBe('25:00');
    expect(formatearSegundosMMSS(65)).toBe('01:05');
    expect(formatearSegundosMMSS(0)).toBe('00:00');
    expect(formatearSegundosMMSS(-12)).toBe('00:00');
  });

  it('acredita horas_reales en Dexie con sync_status pending y dispara syncPendingRecords', async () => {
    vi.mocked(db.tareas.get).mockResolvedValueOnce({
      id: 'tar-uuid-01',
      codigo_legado: 'TAR-001',
      nombre_tarea_actividad: 'Implementar Pomodoro Global',
      horas_reales: 1.25
    } as never);
    vi.mocked(db.tareas.update).mockResolvedValueOnce(1);

    // 1800 segundos = 0.50h -> 1.25 + 0.50 = 1.75h
    const resultado = await acreditarHorasFocoEnTareaPorId('tar-uuid-01', 1800);

    expect(resultado).toBe(1.75);
    expect(db.tareas.update).toHaveBeenCalledTimes(1);
    expect(db.tareas.update).toHaveBeenCalledWith(
      'tar-uuid-01',
      expect.objectContaining({
        horas_reales: 1.75,
        sync_status: 'pending',
        updated_at: expect.any(String)
      })
    );
    expect(syncManager.syncPendingRecords).toHaveBeenCalledTimes(1);
    expect(syncManager.guardarSnapshotEnPuenteLocal).toHaveBeenCalledTimes(1);
  });

  it('omite escritura si la duración no suma al menos 0.01h o si el ID está vacío', async () => {
    expect(await acreditarHorasFocoEnTareaPorId('', 1500)).toBeNull();
    expect(await acreditarHorasFocoEnTareaPorId('tar-uuid-01', 0)).toBeNull();
    expect(await acreditarHorasFocoEnTareaPorId('tar-uuid-01', 5)).toBeNull();
    expect(db.tareas.update).not.toHaveBeenCalled();
  });

  it('retorna null sin fallar si la tarea no existe en Dexie', async () => {
    vi.mocked(db.tareas.get).mockResolvedValueOnce(undefined);

    const resultado = await acreditarHorasFocoEnTareaPorId('tar-inexistente', 1500);

    expect(resultado).toBeNull();
    expect(db.tareas.update).not.toHaveBeenCalled();
  });
});
