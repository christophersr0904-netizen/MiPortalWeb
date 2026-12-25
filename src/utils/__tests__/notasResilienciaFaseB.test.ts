import { describe, it, expect, vi } from 'vitest';
import {
  esIdeaIncubacion,
  clasificarContadoresIdeas,
  filtrarIdeasPanel
} from '../panelIdeasHelpers';
import { detectarQueryMencionEnCursor } from '../mencionesNotasHelpers';
import {
  calcularFechaCuotaMesSeguro,
  obtenerFechaLocalIsoHoy
} from '../wishlistFinanzasHelpers';
import {
  mergeCuadernosEliminados,
  mergeCuadernosMeta,
  mergePlantillasNotasPorId
} from '../notasPlantillasHelpers';
import { UndoDeleteManager } from '../../context/UndoDeleteContext';
import type { IdeaRecord } from '../../types';

const crearIdeaMock = (id: string, estado: string): IdeaRecord => ({
  id,
  user_id: '00000000-0000-0000-0000-000000000001',
  codigo_legado: `IDE-261225-${id}`,
  enunciado_idea: `Idea ${id}`,
  tipo_captura: 'TEXTO',
  estado,
  fecha_captura: '2026-12-25T10:00:00.000Z',
  updated_at: '2026-12-25T10:00:00.000Z',
  sync_status: 'synced'
});

describe('REQ-NOTAS-09 (Fase B) — Resiliencia, Concurrencia y Datos en Notas e Ideas', () => {
  it('esIdeaIncubacion, clasificarContadoresIdeas y filtrarIdeasPanel unifican INCUBACION e INCUBANDO', () => {
    expect(esIdeaIncubacion('INCUBACION')).toBe(true);
    expect(esIdeaIncubacion('INCUBANDO')).toBe(true);
    expect(esIdeaIncubacion('CAPTURA')).toBe(false);

    const lista: IdeaRecord[] = [
      crearIdeaMock('1', 'CAPTURA'),
      crearIdeaMock('2', 'INCUBACION'),
      crearIdeaMock('3', 'INCUBANDO'),
      crearIdeaMock('4', 'CONVERTIDA')
    ];

    const contadores = clasificarContadoresIdeas(lista);
    expect(contadores).toEqual({ inbox: 1, incubacion: 2, procesadas: 1 });

    const incubadas = filtrarIdeasPanel(lista, 'INCUBACION', '');
    expect(incubadas.map((i) => i.id).sort()).toEqual(['2', '3']);
  });

  it('detectarQueryMencionEnCursor ignora edición en medio de token y soporta delimitadores y tildes/ñ', () => {
    // Cursor en medio de "@PRO|Y-001" -> no debe activarse
    const enMedio = detectarQueryMencionEnCursor('Revisar @PROY-001 hoy', 12);
    expect(enMedio.activo).toBe(false);

    // Delimitadores "[", "\"", ":" y caracteres latinos
    const conCorchete = detectarQueryMencionEnCursor('[@reunión', 9);
    expect(conCorchete).toEqual({ activo: true, query: 'reunión', startIndex: 1 });

    const conComillas = detectarQueryMencionEnCursor('"@diseño', 8);
    expect(conComillas).toEqual({ activo: true, query: 'diseño', startIndex: 1 });

    const conDosPuntos = detectarQueryMencionEnCursor('Ref:@PROY-01', 12);
    expect(conDosPuntos).toEqual({ activo: true, query: 'PROY-01', startIndex: 4 });

    // Correo electrónico no debe activar mención
    const correo = detectarQueryMencionEnCursor('user@mail.com', 9);
    expect(correo.activo).toBe(false);
  });

  it('calcularFechaCuotaMesSeguro hace clamping al último día válido de febrero (no bisiesto y bisiesto)', () => {
    const ene31NoBisiesto = new Date(2026, 0, 31, 12, 0, 0);
    const feb2026 = calcularFechaCuotaMesSeguro(ene31NoBisiesto, 1);
    expect(obtenerFechaLocalIsoHoy(feb2026)).toBe('2026-02-28');

    const ene31Bisiesto = new Date(2028, 0, 31, 12, 0, 0);
    const feb2028 = calcularFechaCuotaMesSeguro(ene31Bisiesto, 1);
    expect(obtenerFechaLocalIsoHoy(feb2028)).toBe('2028-02-29');
  });

  it('UndoDeleteManager.pausar() es idempotente y flushTodos() cancela timers antes de await evitando doble commit', async () => {
    vi.useFakeTimers();
    try {
      const manager = new UndoDeleteManager();
      const commitA = vi.fn(async () => {});
      const commitB = vi.fn(async () => {});

      const itemA = manager.programarEliminacion({
        tabla: 'notas',
        id: 'nota-a',
        etiqueta: 'Nota A',
        tipo: 'NOTA',
        duracionMs: 4000,
        commit: commitA
      });
      manager.programarEliminacion({
        tabla: 'notas',
        id: 'nota-b',
        etiqueta: 'Nota B',
        tipo: 'NOTA',
        duracionMs: 4000,
        commit: commitB
      });

      vi.advanceTimersByTime(1000);
      manager.pausar(itemA.key);
      const restanteTrasPrimeraPausa = itemA.tiempoRestanteMs;
      vi.advanceTimersByTime(1500);
      manager.pausar(itemA.key);
      expect(itemA.tiempoRestanteMs).toBe(restanteTrasPrimeraPausa);

      await manager.flushTodos();
      vi.advanceTimersByTime(10_000);

      expect(commitA).toHaveBeenCalledTimes(1);
      expect(commitB).toHaveBeenCalledTimes(1);
      manager.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('merge KV de Notas conserva elementos de ambos dispositivos y respeta cuadernos eliminados', () => {
    const eliminados = mergeCuadernosEliminados(['Antiguo'], ['Borrador', 'Antiguo']);
    expect(eliminados).toEqual(['Antiguo', 'Borrador']);

    const meta = mergeCuadernosMeta(
      { General: { nombre: 'General' }, Antiguo: { nombre: 'Antiguo' } },
      { Personal: { nombre: 'Personal' } },
      new Set(eliminados)
    );
    expect(Object.keys(meta).sort()).toEqual(['General', 'Personal']);

    const plantillas = mergePlantillasNotasPorId(
      [{ id: 'p1', nombre: 'Remota vieja', updated_at: '2026-12-01T00:00:00Z' }],
      [
        { id: 'p1', nombre: 'Local nueva', updated_at: '2026-12-25T00:00:00Z' },
        { id: 'p2', nombre: 'Solo local', updated_at: '2026-12-25T00:00:00Z' }
      ]
    );
    expect(plantillas).toHaveLength(2);
    expect(plantillas.find((p) => p.id === 'p1')?.nombre).toBe('Local nueva');
  });
});
