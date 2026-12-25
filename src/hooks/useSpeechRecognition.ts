import { useState, useEffect, useCallback } from 'react';

interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence?: number;
}

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  readonly [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  readonly length: number;
  readonly [index: number]: SpeechRecognitionResultLike;
}

export interface SpeechRecognitionEventLike {
  readonly results: SpeechRecognitionResultListLike;
  readonly resultIndex?: number;
}

export interface SpeechRecognitionErrorEventLike {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructorLike = new () => SpeechRecognitionLike;

interface WindowWithSpeechRecognition extends Window {
  SpeechRecognition?: SpeechRecognitionConstructorLike;
  webkitSpeechRecognition?: SpeechRecognitionConstructorLike;
}

export interface UseSpeechRecognitionOptions {
  onTranscript: (texto: string, esFinal: boolean) => void;
  onError?: (error: string) => void;
  /** Callback opcional invocado cuando se detecta inactividad vocal prolongada (VAD). Si es undefined, el dictado es continuo. */
  onSilenceTimeout?: () => void;
  /** Tiempo en milisegundos de silencio continuo antes de auto-detener (default: 2500ms) */
  silenceTimeoutMs?: number;
}

export interface UseSpeechRecognitionReturn {
  isListening: boolean;
  isSupported: boolean;
  interimTranscript: string;
  startListening: () => void;
  stopListening: () => void;
  toggleListening: () => void;
}

function obtenerSpeechRecognitionCtor(): SpeechRecognitionConstructorLike | null {
  if (typeof window === 'undefined') return null;
  const win = window as WindowWithSpeechRecognition;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

/**
 * Controlador de orquestación de la Web Speech API (0 `any`)
 */
export class SpeechRecognitionController {
  private recognition: SpeechRecognitionLike | null = null;
  private onTranscript: (texto: string, esFinal: boolean) => void;
  private onError?: (error: string) => void;
  private onStateChange?: (isListening: boolean) => void;
  private onInterimChange?: (interim: string) => void;
  private onSilenceTimeout?: () => void;
  private silenceTimeoutMs: number;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  public isListening = false;

  constructor(options: {
    onTranscript: (texto: string, esFinal: boolean) => void;
    onError?: (error: string) => void;
    onStateChange?: (isListening: boolean) => void;
    onInterimChange?: (interim: string) => void;
    onSilenceTimeout?: () => void;
    silenceTimeoutMs?: number;
  }) {
    this.onTranscript = options.onTranscript;
    this.onError = options.onError;
    this.onStateChange = options.onStateChange;
    this.onInterimChange = options.onInterimChange;
    this.onSilenceTimeout = options.onSilenceTimeout;
    this.silenceTimeoutMs = options.silenceTimeoutMs ?? 2500;
  }

  private resetSilenceTimer(): void {
    this.clearSilenceTimer();
    if (!this.onSilenceTimeout || this.silenceTimeoutMs <= 0) return;

    this.silenceTimer = setTimeout(() => {
      if (this.isListening) {
        this.stop();
        if (this.onSilenceTimeout) {
          this.onSilenceTimeout();
        }
      }
    }, this.silenceTimeoutMs);
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  public isSupported(): boolean {
    return obtenerSpeechRecognitionCtor() !== null;
  }

  public start(): void {
    const SpeechRecognitionClass = obtenerSpeechRecognitionCtor();
    if (!SpeechRecognitionClass) {
      if (this.onError) {
        this.onError('Reconocimiento de voz no soportado en este navegador.');
      }
      return;
    }

    // Coordinador singleton: detener cualquier otra instancia activa (EditorNotaModal vs WidgetIdeasBubble)
    if (activeSpeechController && activeSpeechController !== this) {
      activeSpeechController.abort();
    }
    activeSpeechController = this;

    this.clearSilenceTimer();

    if (this.recognition) {
      const prevRec = this.recognition;
      this.recognition = null;
      try {
        prevRec.abort();
      } catch {
        // Tolerado
      }
    }

    try {
      const rec = new SpeechRecognitionClass();

      rec.continuous = true;
      rec.interimResults = true;

      const langNav = typeof navigator !== 'undefined' ? navigator.language : 'es-PE';
      rec.lang = langNav.startsWith('es') ? langNav : 'es-PE';

      rec.onstart = () => {
        if (this.recognition !== rec) return;
        this.isListening = true;
        if (this.onInterimChange) this.onInterimChange('');
        if (this.onStateChange) this.onStateChange(true);
        this.resetSilenceTimer();
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        if (this.recognition !== rec) return;
        this.resetSilenceTimer();

        let finalTranscript = '';
        let interimTranscript = '';

        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const fragmento = res[0]?.transcript?.trim() || '';
          if (!fragmento) continue;
          if (res.isFinal) {
            finalTranscript += (finalTranscript ? ' ' : '') + fragmento;
          } else {
            interimTranscript += (interimTranscript ? ' ' : '') + fragmento;
          }
        }

        if (this.onInterimChange) {
          this.onInterimChange(interimTranscript);
        }

        const textoCompleto = (finalTranscript + (interimTranscript ? ' ' + interimTranscript : '')).trim();
        const esFinal = !interimTranscript && Boolean(finalTranscript);

        if (textoCompleto && this.onTranscript) {
          this.onTranscript(textoCompleto, esFinal);
        }
      };

      rec.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (this.recognition !== rec) return;
        this.clearSilenceTimer();

        let mensaje = 'Error en el reconocimiento de voz.';
        if (event.error === 'not-allowed') {
          mensaje = 'Permiso de micrófono denegado. Habilita el acceso en tu navegador.';
        } else if (event.error === 'no-speech') {
          mensaje = 'No se detectó voz. Intenta hablar más cerca del micrófono.';
        } else if (event.error === 'audio-capture') {
          mensaje = 'No se detectó hardware de micrófono disponible.';
        } else if (event.error === 'network') {
          mensaje = 'Error de red en el servicio de transcripción.';
        }

        if (this.onError) {
          this.onError(mensaje);
        }
        this.isListening = false;
        this.recognition = null;
        if (activeSpeechController === this) {
          activeSpeechController = null;
        }
        if (this.onInterimChange) this.onInterimChange('');
        if (this.onStateChange) this.onStateChange(false);
      };

      rec.onend = () => {
        if (this.recognition !== rec) return;
        this.clearSilenceTimer();
        this.isListening = false;
        this.recognition = null;
        if (activeSpeechController === this) {
          activeSpeechController = null;
        }
        if (this.onInterimChange) this.onInterimChange('');
        if (this.onStateChange) this.onStateChange(false);
      };

      this.recognition = rec;
      rec.start();
    } catch (err: unknown) {
      this.clearSilenceTimer();
      this.isListening = false;
      this.recognition = null;
      if (activeSpeechController === this) {
        activeSpeechController = null;
      }
      if (this.onInterimChange) this.onInterimChange('');
      if (this.onStateChange) this.onStateChange(false);
      if (this.onError) {
        const msg = err instanceof Error ? err.message : 'No se pudo activar el micrófono.';
        this.onError(msg || 'No se pudo activar el micrófono.');
      }
    }
  }

  public stop(): void {
    this.clearSilenceTimer();
    const rec = this.recognition;
    this.recognition = null;
    if (activeSpeechController === this) {
      activeSpeechController = null;
    }
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Tolerado
      }
    }
    this.isListening = false;
    if (this.onInterimChange) this.onInterimChange('');
    if (this.onStateChange) this.onStateChange(false);
  }

  public abort(): void {
    this.clearSilenceTimer();
    const rec = this.recognition;
    this.recognition = null;
    if (activeSpeechController === this) {
      activeSpeechController = null;
    }
    if (rec) {
      try {
        rec.abort();
      } catch {
        // Tolerado
      }
    }
    this.isListening = false;
    if (this.onInterimChange) this.onInterimChange('');
    if (this.onStateChange) this.onStateChange(false);
  }

  public toggle(): void {
    if (this.isListening) {
      this.stop();
    } else {
      this.start();
    }
  }

  public updateCallbacks(
    onTranscript: (t: string, f: boolean) => void,
    onError?: (e: string) => void,
    onSilenceTimeout?: () => void,
    silenceTimeoutMs?: number
  ): void {
    this.onTranscript = onTranscript;
    this.onError = onError;
    this.onSilenceTimeout = onSilenceTimeout;
    if (silenceTimeoutMs !== undefined) {
      this.silenceTimeoutMs = silenceTimeoutMs;
    }
  }
}

let activeSpeechController: SpeechRecognitionController | null = null;

/**
 * REQ-IDEAS-VOICE-RECOGNITION-19 / REQ-NOTAS-03 / REQ-NOTAS-09:
 * Hook de Reconocimiento de Voz Nativo (Web Speech API, 0 `any`).
 * Provee transcripción en tiempo real con coordinador singleton y pureza React 19.
 */
export function useSpeechRecognition({
  onTranscript,
  onError,
  onSilenceTimeout,
  silenceTimeoutMs = 2500
}: UseSpeechRecognitionOptions): UseSpeechRecognitionReturn {
  const [isListening, setIsListening] = useState<boolean>(false);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [controller] = useState<SpeechRecognitionController>(
    () =>
      new SpeechRecognitionController({
        onTranscript,
        onError,
        onSilenceTimeout,
        silenceTimeoutMs,
        onStateChange: (listening) => setIsListening(listening),
        onInterimChange: (interim) => setInterimTranscript(interim)
      })
  );

  useEffect(() => {
    controller.updateCallbacks(onTranscript, onError, onSilenceTimeout, silenceTimeoutMs);
  }, [controller, onTranscript, onError, onSilenceTimeout, silenceTimeoutMs]);

  const isSupported = controller.isSupported();

  const startListening = useCallback(() => {
    controller.start();
  }, [controller]);

  const stopListening = useCallback(() => {
    controller.stop();
  }, [controller]);

  const toggleListening = useCallback(() => {
    controller.toggle();
  }, [controller]);

  useEffect(() => {
    return () => {
      controller.abort();
    };
  }, [controller]);

  return {
    isListening,
    isSupported,
    interimTranscript,
    startListening,
    stopListening,
    toggleListening
  };
}
