import { describe, it, expect } from 'vitest';
import { debeCerrarSheetPorDrag } from '../../components/UI/ModalMotionShell';

describe('debeCerrarSheetPorDrag (REQ-FLUIDEZ-02)', () => {
  it('no cierra ante drag corto y lento hacia abajo', () => {
    expect(debeCerrarSheetPorDrag(40, 120)).toBe(false);
    expect(debeCerrarSheetPorDrag(96, 520)).toBe(false);
  });

  it('cierra ante drag largo y lento (offsetY > 96)', () => {
    expect(debeCerrarSheetPorDrag(110, 50)).toBe(true);
    expect(debeCerrarSheetPorDrag(97, 0)).toBe(true);
  });

  it('cierra ante flick rápido corto hacia abajo (velocityY > 520)', () => {
    expect(debeCerrarSheetPorDrag(24, 650)).toBe(true);
    expect(debeCerrarSheetPorDrag(0, 521)).toBe(true);
  });

  it('nunca cierra ante drag hacia arriba (offsetY < 0)', () => {
    expect(debeCerrarSheetPorDrag(-20, -600)).toBe(false);
    expect(debeCerrarSheetPorDrag(-150, 900)).toBe(false);
    expect(debeCerrarSheetPorDrag(Number.NaN, 600)).toBe(false);
  });
});
