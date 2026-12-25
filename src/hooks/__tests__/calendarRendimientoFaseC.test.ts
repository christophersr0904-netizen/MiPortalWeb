import { describe, it, expect } from 'vitest';
import { EMPTY_NOTAS_VINCULADAS } from '../useNotasVinculadas';
import { CalendarTimeGrid } from '../../components/Calendario/CalendarTimeGrid';
import { CalendarMobileTimeline } from '../../components/Calendario/CalendarMobileTimeline';
import { CalendarMobileAgenda } from '../../components/Calendario/CalendarMobileAgenda';
import { CalendarMonthGrid } from '../../components/Calendario/CalendarMonthGrid';
import { CalendarBacklogPanel } from '../../components/Calendario/CalendarBacklogPanel';
import { CalendarCapacityBar } from '../../components/Calendario/CalendarCapacityBar';

const REACT_MEMO_SYMBOL = Symbol.for('react.memo');

function obtenerTypeOf(componente: unknown): symbol | undefined {
  if (!componente || typeof componente !== 'object') return undefined;
  return (componente as { $$typeof?: symbol }).$$typeof;
}

describe('REQ-CALENDARIO-13 (Fase C) — Rendimiento React 19 y Memoización', () => {
  it('EMPTY_NOTAS_VINCULADAS mantiene una referencia de arreglo vacío estable', () => {
    expect(Array.isArray(EMPTY_NOTAS_VINCULADAS)).toBe(true);
    expect(EMPTY_NOTAS_VINCULADAS.length).toBe(0);
    expect(EMPTY_NOTAS_VINCULADAS).toBe(EMPTY_NOTAS_VINCULADAS);
  });

  it('todas las subvistas pesadas de Calendario están envueltas en React.memo', () => {
    expect(obtenerTypeOf(CalendarTimeGrid)).toBe(REACT_MEMO_SYMBOL);
    expect(obtenerTypeOf(CalendarMobileTimeline)).toBe(REACT_MEMO_SYMBOL);
    expect(obtenerTypeOf(CalendarMobileAgenda)).toBe(REACT_MEMO_SYMBOL);
    expect(obtenerTypeOf(CalendarMonthGrid)).toBe(REACT_MEMO_SYMBOL);
    expect(obtenerTypeOf(CalendarBacklogPanel)).toBe(REACT_MEMO_SYMBOL);
    expect(obtenerTypeOf(CalendarCapacityBar)).toBe(REACT_MEMO_SYMBOL);
  });
});
