import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { triggerHaptic } from '../haptics';

function mockWindowEnv(opts: {
  coarse: boolean;
  reducedMotion: boolean;
  vibrate?: ReturnType<typeof vi.fn>;
}) {
  const matchMediaMock = vi.fn((query: string) => ({
    matches:
      query === '(pointer: coarse)'
        ? opts.coarse
        : query === '(prefers-reduced-motion: reduce)'
        ? opts.reducedMotion
        : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }));

  vi.stubGlobal('window', {
    matchMedia: matchMediaMock
  });

  vi.stubGlobal('navigator', {
    ...(opts.vibrate ? { vibrate: opts.vibrate } : {})
  });

  return { matchMediaMock };
}

describe('REQ-UX-MOTION-IOS-F1: Helper de Micro-Feedback Háptico (triggerHaptic)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('ejecuta navigator.vibrate con los 4 patrones iOS sobrios en dispositivos táctiles (pointer: coarse)', () => {
    const vibrateMock = vi.fn(() => true);
    mockWindowEnv({ coarse: true, reducedMotion: false, vibrate: vibrateMock });

    triggerHaptic('light');
    triggerHaptic('medium');
    triggerHaptic('success');
    triggerHaptic('warning');

    expect(vibrateMock).toHaveBeenNthCalledWith(1, 8);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, 14);
    expect(vibrateMock).toHaveBeenNthCalledWith(3, [10, 30, 12]);
    expect(vibrateMock).toHaveBeenNthCalledWith(4, [16, 40, 16]);
  });

  it('permanece en silencio en entorno desktop (pointer: coarse = false)', () => {
    const vibrateMock = vi.fn(() => true);
    mockWindowEnv({ coarse: false, reducedMotion: false, vibrate: vibrateMock });

    triggerHaptic('light');
    triggerHaptic('success');

    expect(vibrateMock).not.toHaveBeenCalled();
  });

  it('respeta estrictamente prefers-reduced-motion: reduce incluso en dispositivos táctiles', () => {
    const vibrateMock = vi.fn(() => true);
    mockWindowEnv({ coarse: true, reducedMotion: true, vibrate: vibrateMock });

    triggerHaptic('medium');
    triggerHaptic('warning');

    expect(vibrateMock).not.toHaveBeenCalled();
  });

  it('degrada en silencio si navigator.vibrate no existe o lanza una excepción', () => {
    mockWindowEnv({ coarse: true, reducedMotion: false });
    expect(() => triggerHaptic('light')).not.toThrow();

    const throwingVibrate = vi.fn(() => {
      throw new Error('Blocked by browser');
    });
    mockWindowEnv({ coarse: true, reducedMotion: false, vibrate: throwingVibrate });
    expect(() => triggerHaptic('success')).not.toThrow();
  });
});
