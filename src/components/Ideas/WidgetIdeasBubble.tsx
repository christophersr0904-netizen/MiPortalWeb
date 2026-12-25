import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Plus,
  Lightbulb,
  X,
  Paperclip,
  Camera,
  CornerDownLeft,
  Sparkles,
  Minus,
  Maximize2,
  Minimize2,
  Search,
  CheckSquare,
  Square,
  ListTodo,
  FolderPlus,
  Activity,
  FileText,
  ArrowRight,
  GripVertical,
  Image as ImageIcon,
  Mic,
  Check,
  Trash2,
  Archive,
  Inbox
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, registrarTombstone } from '../../db/db';
import type { IdeaRecord, NotaRecord } from '../../types';
import { syncManager } from '../../services/syncManager';
import { generarCodigoCorrelativoSeguro } from '../../utils/entityNormalizer';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { obtenerAtajosHabilitados } from '../../hooks/useGlobalShortcuts';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { useIdeasBubbleWindow } from '../../hooks/useIdeasBubbleWindow';
import { marcarIdeaConvertida } from '../../utils/ideasConversionHelpers';
import { esIdeaIncubacion } from '../../utils/panelIdeasHelpers';
import { obtenerFechaLocalIsoHoy } from '../../utils/wishlistFinanzasHelpers';
import {
  procesarArchivoAdjunto,
  construirAdjuntoDesdeIdea
} from '../../utils/adjuntosHelpers';
import type { AdjuntoDrive } from '../../types';
import type { VistaGlobal } from '../Layout/HeaderMaestro';
import VoicePill from '../VoicePill';
import SpotlightCard from '../SpotlightCard';

const LightboxAdjuntoModal = lazy(() =>
  import('../Notas/LightboxAdjuntoModal').then((m) => ({ default: m.LightboxAdjuntoModal }))
);

const EMPTY_IDEAS_BUBBLE: IdeaRecord[] = [];

export { marcarIdeaConvertida };

interface WidgetIdeasBubbleProps {
  onAbrirAsistenteIA?: () => void;
  onConvertirATarea?: (idea: { id: string; enunciado: string; detalle: string }) => void;
  onConvertirAProyecto?: (idea: { id: string; enunciado: string; detalle: string }) => void;
  onConvertirAHabito?: (idea: { id: string; enunciado: string; detalle: string }) => void;
  onConvertirANota?: (idea: { id: string; enunciado: string; detalle: string }) => void;
  onNavegarVista?: (vista: VistaGlobal) => void;
}

type TabIdeasVentana = 'inbox' | 'incubacion' | 'procesadas';

interface AdjuntoCapturaRapida {
  nombre: string;
  pesoKb: number;
  tipoMime: string;
  esImagen: boolean;
  dataUri: string;
}

function acortarNombreArchivo(nombre: string, maxLen: number = 22): string {
  if (nombre.length <= maxLen) return nombre;
  const dotIdx = nombre.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < nombre.length - 1) {
    const ext = nombre.slice(dotIdx);
    const baseMax = Math.max(6, maxLen - ext.length - 3);
    return `${nombre.slice(0, baseMax)}...${ext}`;
  }
  return `${nombre.slice(0, maxLen - 3)}...`;
}

/**
 * REQ-FIX-IDEAS-SYNC-01: Generador Offline-First sin colisión para códigos de ideas.
 * Formato canónico: IDE-YYMMDD-XXXX (6 dígitos fecha + 4 alfanuméricos aleatorios)
 */
function generarCodigoIdeaOffline(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `IDE-${yy}${mm}${dd}-${rand}`;
}

export const WidgetIdeasBubble: React.FC<WidgetIdeasBubbleProps> = ({
  onAbrirAsistenteIA,
  onConvertirATarea,
  onConvertirAProyecto,
  onConvertirAHabito,
  onConvertirANota,
  onNavegarVista
}) => {
  // Controlador desacoplado de ventana flotante, drag/resize y persistencia (REQ-REFACTOR-P1-05)
  const {
    pillRef,
    posicion,
    esMovil,
    containerStyle,
    abrirPopoverHaciaAbajo,
    abrirPopoverHaciaDerecha,
    handlePointerDownGrip,
    ventanaAbierta,
    setVentanaAbierta,
    ventanaMinimizada,
    setVentanaMinimizada,
    ventanaMaximizada,
    setVentanaMaximizada,
    ventanaStyle,
    handleMouseDownVentanaHeader,
    handleMouseDownVentanaResize
  } = useIdeasBubbleWindow();

  // Popover de micro-captura
  const [popoverAbierto, setPopoverAbierto] = useState(false);
  const [enunciado, setEnunciado] = useState('');
  const [adjunto, setAdjunto] = useState<AdjuntoCapturaRapida | null>(null);
  const [procesandoAdjunto, setProcesandoAdjunto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [fueGrabadoConVoz, setFueGrabadoConVoz] = useState(false);
  const [voiceResetSignal, setVoiceResetSignal] = useState(0);
  const baseTextoVozRef = useRef<string>('');
  const popoverRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Estados para Nota Express (REQ-UI-UX-03-FEAT)
  const [modoCaptura, setModoCaptura] = useState<'idea' | 'nota'>('idea');
  const [tituloNota, setTituloNota] = useState('');
  const [cuerpoNota, setCuerpoNota] = useState('');
  const [mostrarChecklistNota, setMostrarChecklistNota] = useState(false);
  const [itemsChecklistNota, setItemsChecklistNota] = useState<{ id: string; texto: string; completado: boolean }[]>([]);
  const [nuevoItemChecklist, setNuevoItemChecklist] = useState('');

  const modoCapturaRef = useRef<'idea' | 'nota'>('idea');
  useEffect(() => {
    modoCapturaRef.current = modoCaptura;
  }, [modoCaptura]);

  const cuerpoNotaRef = useRef<string>(cuerpoNota);
  useEffect(() => {
    cuerpoNotaRef.current = cuerpoNota;
  }, [cuerpoNota]);

  // Estados para Auto-Record sin setTimeout y Fallback de Toque Ciego (REQ-BUGFIX-71-EXEC)
  const [pendingAutoRecord, setPendingAutoRecord] = useState(false);
  const [requiereToqueManual, setRequiereToqueManual] = useState(false);
  const isAutoRecordAttemptRef = useRef(false);

  // Referencias para evitar stale closures en callbacks asíncronos (VAD / Auto-stop) (REQ-AUDIO-01-EXEC)
  const enunciadoRef = useRef<string>(enunciado);
  useEffect(() => {
    enunciadoRef.current = enunciado;
  }, [enunciado]);

  const adjuntoRef = useRef<AdjuntoCapturaRapida | null>(adjunto);
  useEffect(() => {
    adjuntoRef.current = adjunto;
  }, [adjunto]);

  const fueGrabadoConVozRef = useRef<boolean>(fueGrabadoConVoz);
  useEffect(() => {
    fueGrabadoConVozRef.current = fueGrabadoConVoz;
  }, [fueGrabadoConVoz]);

  const guardandoRef = useRef<boolean>(false);
  const handleGuardarIdeaRef = useRef<() => Promise<void> | void>(() => {});

  // Hook de Reconocimiento de Voz Nativo con Auto-Stop por Detección de Silencio (REQ-IDEAS-VOICE-RECOGNITION-19 / REQ-AUDIO-01-EXEC)
  const {
    isListening,
    isSupported,
    startListening,
    stopListening
  } = useSpeechRecognition({
    onTranscript: (texto) => {
      const base = baseTextoVozRef.current;
      const resultado = base ? `${base} ${texto}` : texto;
      if (modoCapturaRef.current === 'nota') {
        setCuerpoNota(resultado);
        cuerpoNotaRef.current = resultado;
      } else {
        setEnunciado(resultado);
        enunciadoRef.current = resultado;
      }
      setFueGrabadoConVoz(true);
      fueGrabadoConVozRef.current = true;
    },
    onError: (errorMsg) => {
      // Si la API falla por políticas del navegador (permisos, falta de User Activation)
      if (
        errorMsg.toLowerCase().includes('permiso') ||
        errorMsg.toLowerCase().includes('denegado') ||
        errorMsg.toLowerCase().includes('not-allowed') ||
        errorMsg.toLowerCase().includes('no se pudo activar')
      ) {
        setRequiereToqueManual(true);
      } else {
        mostrarToastCobalt(errorMsg, 'warning');
      }
      setVoiceResetSignal((n) => n + 1);
    },
    onSilenceTimeout: () => {
      if (modoCapturaRef.current === 'nota') {
        stopListening();
      } else {
        // Si el usuario deja de hablar por 2.5s y hay texto o adjunto, auto-guardar en Inbox
        const textoActual = (enunciadoRef.current || '').trim();
        if (textoActual || adjuntoRef.current) {
          handleGuardarIdeaRef.current();
        } else {
          stopListening();
        }
      }
    },
    silenceTimeoutMs: 2500
  });

  // Reset integral de formulario de captura rápida (REQ-IDEAS-UX-REFINEMENT-22 / REQ-UI-31-FIX)
  const resetFormulario = useCallback(() => {
    setEnunciado('');
    enunciadoRef.current = '';
    setAdjunto(null);
    adjuntoRef.current = null;
    setProcesandoAdjunto(false);
    setFueGrabadoConVoz(false);
    fueGrabadoConVozRef.current = false;
    baseTextoVozRef.current = '';
    setVoiceResetSignal((n) => n + 1);
    setPendingAutoRecord(false);
    setRequiereToqueManual(false);
    isAutoRecordAttemptRef.current = false;
    setTituloNota('');
    setCuerpoNota('');
    cuerpoNotaRef.current = '';
    setItemsChecklistNota([]);
    setNuevoItemChecklist('');
    setMostrarChecklistNota(false);
    if (isListening) {
      stopListening();
    }
  }, [isListening, stopListening]);

  const [confirmandoDescartePopover, setConfirmandoDescartePopover] = useState(false);

  const popoverTieneBorrador = Boolean(
    enunciado.trim() ||
      tituloNota.trim() ||
      cuerpoNota.trim() ||
      itemsChecklistNota.length > 0 ||
      adjunto
  );

  // Cierre y apertura controlados con protección isDirty de 2 toques
  const cerrarPopover = useCallback(
    (forzar = false) => {
      if (!forzar && popoverTieneBorrador && !confirmandoDescartePopover) {
        setConfirmandoDescartePopover(true);
        return;
      }
      setConfirmandoDescartePopover(false);
      resetFormulario();
      setPendingAutoRecord(false);
      setRequiereToqueManual(false);
      setPopoverAbierto(false);
    },
    [popoverTieneBorrador, confirmandoDescartePopover, resetFormulario]
  );

  const abrirPopover = useCallback(() => {
    setConfirmandoDescartePopover(false);
    resetFormulario();
    setPopoverAbierto(true);
  }, [resetFormulario]);

  const togglePopover = useCallback(() => {
    if (popoverAbierto) {
      cerrarPopover();
    } else {
      abrirPopover();
    }
  }, [popoverAbierto, cerrarPopover, abrirPopover]);

  // Cierre LIFO al hacer clic fuera o pulsar Escape
  useEffect(() => {
    if (!popoverAbierto) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current &&
        !popoverRef.current.contains(target) &&
        pillRef.current &&
        !pillRef.current.contains(target)
      ) {
        cerrarPopover();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cerrarPopover();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [popoverAbierto, cerrarPopover]);

  // Cierre LIFO con Escape para #ventana-flotante-ideas
  useEffect(() => {
    if (!ventanaAbierta) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setVentanaAbierta(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [ventanaAbierta, setVentanaAbierta]);

  // Al cerrar el popover, detener cualquier escucha activa
  useEffect(() => {
    if (!popoverAbierto && isListening) {
      stopListening();
    }
  }, [popoverAbierto, isListening, stopListening]);

  // Foco automático limpio en el campo de captura al abrir el popover (REQ-UI-31-HOTFIX)
  useEffect(() => {
    if (!popoverAbierto) return;
    const frameId = requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
    return () => cancelAnimationFrame(frameId);
  }, [popoverAbierto]);

  // Escucha del atajo universal de captura rápida (REQ-UI-UX-05-FEAT)
  useEffect(() => {
    const handleQuickCapture = () => {
      setPopoverAbierto(true);
      setModoCaptura('idea');
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 50);
    };

    window.addEventListener('pmo:open-quick-capture', handleQuickCapture);
    return () => {
      window.removeEventListener('pmo:open-quick-capture', handleQuickCapture);
    };
  }, []);

  const handleVoiceStart = useCallback(() => {
    if (!isSupported) {
      mostrarToastCobalt('Tu navegador no soporta reconocimiento de voz nativo. Usa Chrome o Edge.', 'info');
      setVoiceResetSignal((n) => n + 1);
      return;
    }

    if (modoCapturaRef.current === 'nota') {
      baseTextoVozRef.current = (cuerpoNotaRef.current || cuerpoNota).trim();
    } else {
      baseTextoVozRef.current = (enunciadoRef.current || enunciado).trim();
    }
    setFueGrabadoConVoz(true);
    startListening();
  }, [isSupported, enunciado, cuerpoNota, startListening]);

  const handleVoiceStop = useCallback(() => {
    stopListening();
  }, [stopListening]);

  // Fallback de Toque Ciego (Blind Tap) con activación de usuario válida (REQ-BUGFIX-71-EXEC)
  const handleBlindTap = useCallback(() => {
    setRequiereToqueManual(false);
    isAutoRecordAttemptRef.current = false;
    handleVoiceStart();
  }, [handleVoiceStart]);

  // Desactivar Blind Tap automáticamente en cuanto la escucha de voz se establezca
  useEffect(() => {
    if (isListening) {
      isAutoRecordAttemptRef.current = false;
      setRequiereToqueManual(false);
    }
  }, [isListening]);

  // Cerrar overlay de Toque Ciego con la tecla Escape
  useEffect(() => {
    if (!requiereToqueManual) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRequiereToqueManual(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [requiereToqueManual]);

  // Disparo reactivo de Auto-Record sin setTimeout para preservar el User Activation Token (REQ-BUGFIX-71-EXEC)
  useEffect(() => {
    if (popoverAbierto && pendingAutoRecord) {
      setPendingAutoRecord(false);
      isAutoRecordAttemptRef.current = true;
      handleVoiceStart();

      // Guardián contra rechazo silencioso de micrófono por falta de interacción del usuario
      const silentTimer = setTimeout(() => {
        if (isAutoRecordAttemptRef.current && !isListening) {
          setRequiereToqueManual(true);
          isAutoRecordAttemptRef.current = false;
        }
      }, 500);

      return () => clearTimeout(silentTimer);
    }
  }, [popoverAbierto, pendingAutoRecord, handleVoiceStart, isListening]);

  // Receptor externo para apertura por App Shortcuts / Deep-Link (?action=record o ?action=nueva_idea) (REQ-OPS-28 / REQ-PWA-01-EXEC / REQ-BUGFIX-71-EXEC)
  const hasTriggeredAutoRecordRef = useRef(false);

  useEffect(() => {
    const handleAbrirCapturaExterna = (e: Event) => {
      const customEvent = e as CustomEvent<{ autoRecord?: boolean }>;
      const shouldAutoRecord = customEvent?.detail?.autoRecord ?? false;
      abrirPopover();
      if (shouldAutoRecord && !hasTriggeredAutoRecordRef.current) {
        hasTriggeredAutoRecordRef.current = true;
        setPendingAutoRecord(true);
      }
    };

    window.addEventListener('pmo:abrir-captura-idea', handleAbrirCapturaExterna as EventListener);

    // Fallback directo por lectura de URL si el evento se disparó previo al registro del listener (sin setTimeout)
    if (typeof window !== 'undefined') {
      const searchParams = new URLSearchParams(window.location.search);
      const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
      const action = searchParams.get('action') || hashParams.get('action');

      if ((action === 'record' || action === 'voice_idea') && !hasTriggeredAutoRecordRef.current) {
        hasTriggeredAutoRecordRef.current = true;
        abrirPopover();
        setPendingAutoRecord(true);
      } else if (action === 'nueva_idea') {
        abrirPopover();
      }
    }

    return () => {
      window.removeEventListener('pmo:abrir-captura-idea', handleAbrirCapturaExterna as EventListener);
    };
  }, [abrirPopover]);

  // Estados de contenido del Canvas/PiP
  const [tabVentana, setTabVentana] = useState<TabIdeasVentana>('inbox');
  const [busquedaDrawer, setBusquedaDrawer] = useState('');

  // Estados para Edición Inline y Eliminación de Ideas (REQ-UX-IDEAS-EDIT-02)
  const [ideaEditandoId, setIdeaEditandoId] = useState<string | null>(null);
  const [draftTexto, setDraftTexto] = useState('');
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [confirmandoEliminarId, setConfirmandoEliminarId] = useState<string | null>(null);

  // Atajos globales ejecutivos Ctrl+I / Alt+I para captura rápida blindados fuera de inputs (REQ-NOTAS-01)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.altKey) && !e.shiftKey && !e.metaKey && (e.key === 'i' || e.key === 'I')) {
        if (!obtenerAtajosHabilitados()) return;
        const target = e.target as HTMLElement | null;
        const active = document.activeElement as HTMLElement | null;
        const esEditable = (el: HTMLElement | null): boolean => {
          if (!el) return false;
          const tag = el.tagName;
          return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
        };
        if (esEditable(target) || esEditable(active)) return;
        e.preventDefault();
        togglePopover();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePopover]);

  // REQ-NOTAS-11: Cuando la ventana PiP está cerrada, solo contar activas sin cargar adjuntos Base64 en RAM
  const ideasSnapshot =
    useLiveQuery(
      async () => {
        if (!ventanaAbierta) {
          const totalActivas = await db.ideas
            .filter((i) => {
              const est = (i.estado || '').toUpperCase();
              return est === 'CAPTURA' || est === 'BORRADOR' || est.includes('INBOX');
            })
            .count();
          return { lista: EMPTY_IDEAS_BUBBLE, totalActivas };
        }
        const lista = await db.ideas.toArray();
        return { lista, totalActivas: -1 };
      },
      [ventanaAbierta],
      { lista: EMPTY_IDEAS_BUBBLE, totalActivas: 0 }
    ) ?? { lista: EMPTY_IDEAS_BUBBLE, totalActivas: 0 };

  const ideasRaw = ideasSnapshot.lista;

  // Conteo reactivo por pestañas
  const ideasInbox = useMemo(() => {
    return ideasRaw.filter((i: IdeaRecord) => {
      const est = (i.estado || '').toUpperCase();
      return est === 'CAPTURA' || est === 'BORRADOR' || est.includes('INBOX');
    });
  }, [ideasRaw]);

  const ideasIncubacion = useMemo(() => {
    return ideasRaw.filter((i: IdeaRecord) => {
      const est = (i.estado || '').toUpperCase();
      return esIdeaIncubacion(i.estado) || est === 'EN INCUBACIÓN' || est.includes('INCUBACI');
    });
  }, [ideasRaw]);

  const ideasProcesadas = useMemo(() => {
    return ideasRaw.filter((i: IdeaRecord) => {
      const est = (i.estado || '').toUpperCase();
      return est === 'CONVERTIDA' || est === 'PROCESADA' || est === 'ARCHIVADA';
    });
  }, [ideasRaw]);

  // Total de ideas pendientes activas en Inbox
  const totalIdeasActivas =
    ideasSnapshot.totalActivas >= 0 ? ideasSnapshot.totalActivas : ideasInbox.length;

  // Filtrado de lista en el Canvas
  const ideasFiltradasCanvas = useMemo(() => {
    let lista = tabVentana === 'inbox' ? ideasInbox : tabVentana === 'incubacion' ? ideasIncubacion : ideasProcesadas;

    if (busquedaDrawer.trim()) {
      const q = busquedaDrawer.toLowerCase();
      lista = lista.filter((i: IdeaRecord) => {
        const enun = (i.enunciado_idea || '').toLowerCase();
        const det = (i.detalle_contexto || '').toLowerCase();
        const tags = Array.isArray(i.etiquetas) ? i.etiquetas.join(' ').toLowerCase() : '';
        return enun.includes(q) || det.includes(q) || tags.includes(q);
      });
    }

    return lista.sort((a: IdeaRecord, b: IdeaRecord) => new Date(b.fecha_captura).getTime() - new Date(a.fecha_captura).getTime());
  }, [tabVentana, ideasInbox, ideasIncubacion, ideasProcesadas, busquedaDrawer]);

  // Guardar captura rápida en 1 clic (texto, voz, cámara o archivo adjunto) (REQ-AUDIO-01-EXEC)
  const handleGuardarIdea = async () => {
    const textoLimpio = (enunciadoRef.current || enunciado).trim();
    const adjuntoActual = adjuntoRef.current || adjunto;
    if (!textoLimpio && !adjuntoActual) return;
    if (guardando || guardandoRef.current) return;

    guardandoRef.current = true;
    if (isListening) {
      stopListening();
    }

    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      const codigoLegado = generarCodigoIdeaOffline();

      // Desglose: primera línea para Enunciado, resto para Detalle
      const lineas = textoLimpio ? textoLimpio.split(/\r?\n/) : [];
      const enunFinal = lineas[0] || (adjuntoActual ? adjuntoActual.nombre : 'Idea sin título');
      const detFinal = lineas.slice(1).join('\n').trim();
      const tipoCaptura = adjuntoActual
        ? adjuntoActual.esImagen
          ? 'FOTO'
          : 'ARCHIVO'
        : (fueGrabadoConVozRef.current || fueGrabadoConVoz)
        ? 'VOZ'
        : 'TEXTO';

      await db.ideas.add({
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        enunciado_idea: enunFinal,
        detalle_contexto: detFinal,
        tipo_captura: tipoCaptura,
        url_adjunto_drive: adjuntoActual?.dataUri || '',
        estado: 'CAPTURA',
        fecha_captura: nowIso,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      // Disparar sincronización bidireccional en segundo plano
      syncManager.sincronizarTodo().catch(() => { });

      resetFormulario();
      setPopoverAbierto(false);

      mostrarToastCobalt('Idea capturada en Inbox', 'success');
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('Error al guardar idea rápida:', err);
      }
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  useEffect(() => {
    handleGuardarIdeaRef.current = handleGuardarIdea;
  });

  // Handlers para Nota Express (REQ-UI-UX-03-FEAT)
  const handleToggleItemChecklist = (id: string) => {
    setItemsChecklistNota((prev) =>
      prev.map((item) => (item.id === id ? { ...item, completado: !item.completado } : item))
    );
  };

  const handleEliminarItemChecklist = (id: string) => {
    setItemsChecklistNota((prev) => prev.filter((item) => item.id !== id));
  };

  const handleAgregarItemChecklist = () => {
    const texto = nuevoItemChecklist.trim();
    if (!texto) return;
    setItemsChecklistNota((prev) => [
      ...prev,
      { id: generateSafeUUID(), texto, completado: false }
    ]);
    setNuevoItemChecklist('');
  };

  const handleGuardarNotaRapida = async () => {
    const tieneTitulo = Boolean(tituloNota.trim());
    const tieneCuerpo = Boolean(cuerpoNota.trim());
    const tieneChecklist = itemsChecklistNota.length > 0;

    if (!tieneTitulo && !tieneCuerpo && !tieneChecklist) {
      mostrarToastCobalt('Ingresa un título o contenido para la nota', 'warning');
      return;
    }

    if (guardando || guardandoRef.current) return;
    guardandoRef.current = true;
    if (isListening) {
      stopListening();
    }

    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      const id = generateSafeUUID();
      const codigoLegado = await generarCodigoCorrelativoSeguro(db.notas, 'NOT', 5);

      let contenidoFinal = cuerpoNota.trim();
      if (tieneChecklist) {
        const checklistMd = itemsChecklistNota
          .map((item) => `- [${item.completado ? 'x' : ' '}] ${item.texto}`)
          .join('\n');
        contenidoFinal = contenidoFinal ? `${contenidoFinal}\n\n${checklistMd}` : checklistMd;
      }

      const payloadNota: NotaRecord = {
        id,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        titulo: tituloNota.trim() || 'Nota Rápida',
        contenido_markdown: contenidoFinal,
        tipo_nota: tieneChecklist ? 'CHECKLIST' : 'RAPIDA',
        block_nombre: '',
        color_tema: 'emerald',
        color: 'emerald',
        es_fijada: false,
        checklists_json: itemsChecklistNota,
        adjuntos_drive_json: [],
        enlaces_entidades_json: [],
        etiquetas: ['rápida'],
        created_at: nowIso,
        updated_at: nowIso,
        version: 1,
        sync_status: 'pending'
      };

      await db.notas.put(payloadNota);
      syncManager.syncPendingRecords().catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[WidgetIdeasBubble] Error en syncManager.syncPendingRecords tras guardar nota rápida:', err);
        }
      });

      mostrarToastCobalt('Nota rápida guardada en Inbox', 'success');
      resetFormulario();
      setPopoverAbierto(false);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('[WidgetIdeasBubble] Error al guardar nota rápida:', err);
      }
      mostrarToastCobalt('No se pudo guardar la nota', 'error');
    } finally {
      guardandoRef.current = false;
      setGuardando(false);
    }
  };

  const convirtiendoIdeaIdsRef = useRef<Set<string>>(new Set());

  // Convertir idea a Tarea (solo marca CONVERTIDA tras confirmación de guardado en App.tsx)
  const handleConvertirATarea = async (idea: IdeaRecord) => {
    const enun = idea.enunciado_idea || '';
    const det = idea.detalle_contexto || '';

    if (onConvertirATarea) {
      onConvertirATarea({ id: idea.id, enunciado: enun, detalle: det });
      return;
    }

    if (convirtiendoIdeaIdsRef.current.has(idea.id)) return;
    convirtiendoIdeaIdsRef.current.add(idea.id);
    try {
      // Fallback directo si no hay callback de modal
      const nowIso = new Date().toISOString();
      const tareaId = generateSafeUUID();
      const codigoLegado = await generarCodigoCorrelativoSeguro(db.tareas, 'TAR', 3);
      await db.tareas.add({
        id: tareaId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        nombre_tarea_actividad: enun,
        estado_tarea: '02_Por_Hacer',
        notas_impedimentos: det,
        prioridad_eisenhower: '02_P2_Media',
        nivel_energia_requerido: 'Media_Operativa',
        updated_at: nowIso,
        sync_status: 'pending'
      });
      await marcarIdeaConvertida(idea.id, 'TAREA', codigoLegado);
      if (onNavegarVista) onNavegarVista('kanban');
      mostrarToastCobalt('Idea convertida en Tarea', 'success');
    } finally {
      convirtiendoIdeaIdsRef.current.delete(idea.id);
    }
  };

  // Convertir idea a Proyecto (solo marca CONVERTIDA tras confirmación de guardado en App.tsx)
  const handleConvertirAProyecto = async (idea: IdeaRecord) => {
    const enun = idea.enunciado_idea || '';
    const det = idea.detalle_contexto || '';

    if (onConvertirAProyecto) {
      onConvertirAProyecto({ id: idea.id, enunciado: enun, detalle: det });
      return;
    }

    if (convirtiendoIdeaIdsRef.current.has(idea.id)) return;
    convirtiendoIdeaIdsRef.current.add(idea.id);
    try {
      const nowIso = new Date().toISOString();
      const proyId = generateSafeUUID();
      const codigoLegado = await generarCodigoCorrelativoSeguro(db.proyectos, 'PRO', 3);
      await db.proyectos.add({
        id: proyId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        nombre_proyecto: enun,
        tipo_iniciativa: 'Personal',
        estado_proyecto: '01_Ideacion',
        avance_real_pct: 0,
        moneda_base: 'PEN',
        presupuesto_tope: 1000,
        costo_ejecutado_real_pen: 0,
        costo_ejecutado_real_usd: 0,
        north_star_okr: det,
        updated_at: nowIso,
        sync_status: 'pending'
      });
      await marcarIdeaConvertida(idea.id, 'PROYECTO', codigoLegado);
      if (onNavegarVista) onNavegarVista('portafolio');
      mostrarToastCobalt('Idea convertida en Proyecto', 'success');
    } finally {
      convirtiendoIdeaIdsRef.current.delete(idea.id);
    }
  };

  // Convertir idea a Hábito (solo marca CONVERTIDA tras confirmación de guardado en App.tsx)
  const handleConvertirAHabito = async (idea: IdeaRecord) => {
    const enun = idea.enunciado_idea || '';
    const det = idea.detalle_contexto || '';

    if (onConvertirAHabito) {
      onConvertirAHabito({ id: idea.id, enunciado: enun, detalle: det });
      return;
    }

    if (convirtiendoIdeaIdsRef.current.has(idea.id)) return;
    convirtiendoIdeaIdsRef.current.add(idea.id);
    try {
      const nowIso = new Date().toISOString();
      const actId = generateSafeUUID();
      const codigoLegado = await generarCodigoCorrelativoSeguro(db.actividades_personales, 'ACT', 3);
      await db.actividades_personales.add({
        id: actId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        nombre_actividad: enun,
        estado: '01_Backlog',
        categoria_vida: 'PERSONAL_DESCANSO',
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        racha_actual: 0,
        fecha_programada: obtenerFechaLocalIsoHoy(),
        duracion_horas: 0.5,
        agendado_calendar: 'No',
        version: 1,
        created_at: nowIso,
        updated_at: nowIso,
        sync_status: 'pending'
      });
      await marcarIdeaConvertida(idea.id, 'HABITO', codigoLegado);
      if (onNavegarVista) onNavegarVista('habitos');
      mostrarToastCobalt('Idea convertida en Hábito', 'success');
    } finally {
      convirtiendoIdeaIdsRef.current.delete(idea.id);
    }
  };

  // Convertir idea a Nota (correlativo seguro 5 dígitos + sin cuaderno fantasma 'Inbox')
  const handleConvertirANota = async (idea: IdeaRecord) => {
    if (convirtiendoIdeaIdsRef.current.has(idea.id)) return;
    convirtiendoIdeaIdsRef.current.add(idea.id);
    try {
      const enun = idea.enunciado_idea || '';
      const det = idea.detalle_contexto || '';
      const nowIso = new Date().toISOString();
      const notaId = generateSafeUUID();
      const codigoLegado = await generarCodigoCorrelativoSeguro(db.notas, 'NOT', 5);

      await db.notas.add({
        id: notaId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        titulo: enun,
        contenido_markdown: det || enun,
        tipo_nota: 'TEXTO_LIBRE',
        block_nombre: '',
        checklists_json: [],
        color_tema: 'indigo',
        es_fijada: false,
        adjuntos_drive_json: [],
        enlaces_entidades_json: [],
        etiquetas: ['idea-convertida'],
        created_at: nowIso,
        updated_at: nowIso,
        version: 1,
        sync_status: 'pending'
      });

      await marcarIdeaConvertida(idea.id, 'NOTA', codigoLegado);

      if (onConvertirANota) {
        onConvertirANota({ id: idea.id, enunciado: enun, detalle: det });
      } else if (onNavegarVista) {
        onNavegarVista('notas');
      }

      mostrarToastCobalt('Idea convertida en Nota', 'success');
    } finally {
      convirtiendoIdeaIdsRef.current.delete(idea.id);
    }
  };

  // Alternar Incubación (estado canónico INCUBACION con soporte para alias legado INCUBANDO)
  const handleToggleIncubacion = async (idea: IdeaRecord) => {
    if (convirtiendoIdeaIdsRef.current.has(idea.id)) return;
    convirtiendoIdeaIdsRef.current.add(idea.id);
    try {
      const nuevoEstado = esIdeaIncubacion(idea.estado) ? 'CAPTURA' : 'INCUBACION';
      await db.ideas.update(idea.id, {
        estado: nuevoEstado,
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      syncManager.sincronizarTodo().catch(() => { });
    } finally {
      convirtiendoIdeaIdsRef.current.delete(idea.id);
    }
  };

  // Handlers para Edición Inline y Eliminación de Ideas (REQ-UX-IDEAS-EDIT-02)
  const handleIniciarEdicion = (idea: IdeaRecord) => {
    setIdeaEditandoId(idea.id);
    let textoCompleto = (idea.enunciado_idea || '').trim();
    if (idea.detalle_contexto && idea.detalle_contexto.trim()) {
      textoCompleto += '\n' + idea.detalle_contexto.trim();
    }
    if (Array.isArray(idea.etiquetas) && idea.etiquetas.length > 0) {
      const tagsFaltantes = idea.etiquetas.filter(
        (t) => !textoCompleto.toLowerCase().includes(`#${t.toLowerCase()}`)
      );
      if (tagsFaltantes.length > 0) {
        textoCompleto += '\n' + tagsFaltantes.map((t) => `#${t}`).join(' ');
      }
    }
    setDraftTexto(textoCompleto);
  };

  const handleCancelarEdicion = useCallback(() => {
    setIdeaEditandoId(null);
    setDraftTexto('');
  }, []);

  const handleGuardarEdicion = async (idea: IdeaRecord) => {
    const textoLimpio = draftTexto.trim();
    if (!textoLimpio) {
      mostrarToastCobalt('El texto de la idea no puede estar vacío', 'warning');
      return;
    }

    const lineas = textoLimpio.split(/\r?\n/);
    const primeraLinea = lineas[0].trim();
    if (!primeraLinea) {
      mostrarToastCobalt('El título de la idea no puede estar vacío', 'warning');
      return;
    }

    const detalleFinal = lineas.slice(1).join('\n').trim();

    // Extraer #etiquetas del texto completo
    const tagsRegex = /#([\w-]+)/g;
    const tagsEncontradas = new Set<string>();
    let match;
    while ((match = tagsRegex.exec(textoLimpio)) !== null) {
      if (match[1]) tagsEncontradas.add(match[1].toLowerCase());
    }

    setGuardandoEdicion(true);
    try {
      const nowIso = new Date().toISOString();
      await db.ideas.update(idea.id, {
        enunciado_idea: primeraLinea,
        detalle_contexto: detalleFinal,
        etiquetas: Array.from(tagsEncontradas),
        updated_at: nowIso,
        sync_status: 'pending'
      });

      mostrarToastCobalt('Idea actualizada correctamente', 'success');
      handleCancelarEdicion();

      // Sincronización multi-dispositivo en segundo plano
      syncManager.sincronizarTodo().catch(() => { });
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('[WidgetIdeasBubble] Error al actualizar idea:', err);
      }
      mostrarToastCobalt('Error al actualizar la idea', 'error');
    } finally {
      setGuardandoEdicion(false);
    }
  };

  const handleKeyDownEdicion = (e: React.KeyboardEvent, idea: IdeaRecord) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      handleCancelarEdicion();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      void handleGuardarEdicion(idea);
    }
  };

  // Eliminación Segura con Tombstone Multi-Dispositivo (REQ-UX-IDEAS-EDIT-02)
  const handleEliminarIdea = async (idea: IdeaRecord) => {
    try {
      await db.ideas.delete(idea.id);
      await registrarTombstone('ideas', idea.id);
      syncManager.sincronizarTodo().catch(() => { });
      mostrarToastCobalt('Idea eliminada', 'info');
      setConfirmandoEliminarId(null);
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('[WidgetIdeasBubble] Error al eliminar idea:', err);
      }
      mostrarToastCobalt('Error al eliminar la idea', 'error');
    }
  };

  const [adjuntoLightbox, setAdjuntoLightbox] = useState<AdjuntoDrive | null>(null);

  const procesarArchivoSeleccionado = async (file: File) => {
    setProcesandoAdjunto(true);
    try {
      const procesado = await procesarArchivoAdjunto(file);
      const pesoKb = Math.max(1, Math.round(procesado.pesoBytes / 1024));
      setAdjunto({
        nombre: procesado.adjunto.nombre,
        pesoKb,
        tipoMime: procesado.adjunto.mimeType || 'application/octet-stream',
        esImagen: procesado.esImagen,
        dataUri: procesado.adjunto.url
      });
      if (procesado.degradadoAMeta) {
        mostrarToastCobalt(`Archivo > 450KB (${pesoKb}KB): se adjuntó referencia de metadata`, 'info');
      } else {
        mostrarToastCobalt(
          procesado.esImagen ? `Imagen lista (${pesoKb}KB)` : `Archivo adjuntado (${pesoKb}KB)`,
          'success'
        );
      }
    } catch (err) {
      if (import.meta.env.DEV) {
        console.error('Error al procesar archivo adjunto:', err);
      }
      mostrarToastCobalt('No se pudo procesar el archivo seleccionado', 'warning');
    } finally {
      setProcesandoAdjunto(false);
    }
  };

  const handleSeleccionarArchivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await procesarArchivoSeleccionado(file);
  };

  const handleCapturarImagen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await procesarArchivoSeleccionado(file);
  };

  return (
    <>
      {/* OVERLAY DE TOQUE CIEGO (BLIND TAP) PARA POLÍTICAS DE MEDIOS DEL NAVEGADOR (REQ-BUGFIX-71-EXEC) */}
      <AnimatePresence>
        {requiereToqueManual && (
          <motion.div
            id="overlay-blind-tap"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={handleBlindTap}
            className="fixed inset-0 z-[10002] w-full h-full bg-[#040711]/95 flex flex-col items-center justify-center p-6 text-center cursor-pointer select-none pointer-events-auto"
            role="button"
            tabIndex={0}
            aria-label="Toca cualquier parte de la pantalla para hablar"
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                handleBlindTap();
              }
            }}
          >
            <div className="relative flex flex-col items-center gap-5 max-w-sm w-full p-6 sm:p-8 rounded-3xl bg-[#0D1526]/95 border border-sky-500/40 shadow-[0_10px_35px_-5px_rgba(2,6,23,0.9),0_0_30px_rgba(56,189,248,0.25)] animate-pulse">
              {/* Halo resplandeciente con Micrófono */}
              <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-sky-600/30 to-cyan-500/20 border border-sky-400/60 flex items-center justify-center text-sky-300 shadow-[0_0_30px_rgba(56,189,248,0.4)]">
                <Mic className="w-10 h-10 text-sky-400" strokeWidth={1.75} />
              </div>

              {/* Textos descriptivos */}
              <div className="flex flex-col items-center gap-2">
                <span className="text-base sm:text-lg font-bold text-slate-100 tracking-wide">
                  Toca cualquier parte de la pantalla para hablar
                </span>
                <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
                  El navegador requiere una interacción táctil para habilitar el micrófono
                </p>
              </div>

              {/* Píldora técnica indicadora */}
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-950/60 border border-sky-800/60 text-[11px] font-mono text-sky-300">
                <span className="w-2 h-2 rounded-full bg-sky-400 animate-ping" />
                <span>Toque Ciego • Blind Tap</span>
              </div>

              {/* Botón secundario para cancelar */}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRequiereToqueManual(false);
                }}
                className="mt-1 text-xs font-mono text-slate-400 hover:text-slate-200 underline decoration-slate-600 underline-offset-4 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 1. MICRO-BOTÓN FLOTANTE EJECUTIVO CON ARRASTRE CONTROLADO (REQ-UI-31-FIX) */}
      <div
        id="widget-ideas-bubble-container"
        style={containerStyle}
        className={`${
          !posicion || esMovil ? 'fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 md:bottom-6 md:right-6' : 'fixed'
        } z-[9990] select-none pointer-events-none`}
      >
        {/* POPOVER DE MICRO-CAPTURA MULTIMODAL CON SPOTLIGHTCARD SUTIL Y TRANSICIÓN VOLUMÉTRICA (REQ-UI-31-HOTFIX-2) */}
        <AnimatePresence>
          {popoverAbierto && (
            <motion.div
              ref={popoverRef}
              initial={{ opacity: 0, scale: 0.98, y: abrirPopoverHaciaAbajo ? -4 : 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: abrirPopoverHaciaAbajo ? -4 : 4 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              style={{
                transformOrigin: `${abrirPopoverHaciaAbajo ? 'top' : 'bottom'} ${abrirPopoverHaciaDerecha ? 'left' : 'right'}`
              }}
              className={`absolute z-10 pointer-events-auto ${
                abrirPopoverHaciaAbajo ? 'top-full mt-2' : 'bottom-full mb-2'
              } ${abrirPopoverHaciaDerecha ? 'left-0' : 'right-0'}`}
            >
              <SpotlightCard
                id="popover-captura-rapida-idea"
                spotlightColor={modoCaptura === 'nota' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(56, 189, 248, 0.12)'}
                proximity={0}
                flare={false}
                style={
                  {
                    '--spotlight-card-surface': 'rgba(13, 21, 38, 0.95)',
                    '--spotlight-card-border': 'rgba(30, 41, 59, 0.8)'
                  } as React.CSSProperties
                }
                className={`w-80 max-w-[calc(100vw-24px)] sm:w-[360px] bg-[#0D1526]/95 border border-slate-800/80 rounded-2xl !p-3.5 shadow-cobalt-3 ${
                  modoCaptura === 'nota' ? 'focus-within:border-emerald-500/50' : 'focus-within:border-sky-500/50'
                } text-slate-100 flex flex-col gap-2.5 transition-colors duration-150`}
              >
                {confirmandoDescartePopover && (
                  <div className="px-2.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-between gap-2 text-xs">
                    <span className="text-amber-200 font-medium">¿Descartar borrador?</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmandoDescartePopover(false)}
                        className="min-h-[32px] px-2 rounded-lg bg-slate-800 text-slate-200 text-[11px] font-medium cursor-pointer"
                      >
                        Seguir
                      </button>
                      <button
                        type="button"
                        onClick={() => cerrarPopover(true)}
                        className="min-h-[32px] px-2 rounded-lg bg-rose-500/25 border border-rose-500/40 text-rose-200 text-[11px] font-semibold cursor-pointer"
                      >
                        Descartar
                      </button>
                    </div>
                  </div>
                )}
                {/* Cabecera con Switcher de Pestañas Dual (Idea / Nota) y controles de ventana */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center p-0.5 rounded-lg bg-[#0B1220] border border-slate-800/80">
                    <button
                      type="button"
                      id="btn-tab-modo-idea"
                      onClick={() => setModoCaptura('idea')}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        modoCaptura === 'idea'
                          ? 'bg-slate-800/80 text-sky-400 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Lightbulb className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Idea</span>
                    </button>

                    <button
                      type="button"
                      id="btn-tab-modo-nota"
                      onClick={() => setModoCaptura('nota')}
                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        modoCaptura === 'nota'
                          ? 'bg-slate-800/80 text-emerald-400 shadow-sm'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span>Nota</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        cerrarPopover();
                        setVentanaAbierta(true);
                        setVentanaMinimizada(false);
                      }}
                      className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 flex items-center justify-center transition-colors cursor-pointer"
                      title="Expandir a Gestión de Ideas"
                      aria-label="Expandir a Gestión de Ideas"
                    >
                      <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => cerrarPopover()}
                      className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:w-7 sm:h-7 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition-colors cursor-pointer"
                      title="Cerrar Captura"
                      aria-label="Cerrar Captura"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  </div>
                </div>

                {/* VISTA 1: CAPTURA DE IDEA ORIGINAL (INTACTA) */}
                {modoCaptura === 'idea' && (
                  <div className="flex flex-col gap-2.5">
                    {/* Textarea minimalista sin bordes ni labels parásitos */}
                    <div className="flex flex-col">
                      <textarea
                        ref={textareaRef}
                        id="input-captura-rapida-enunciado"
                        aria-label="Enunciado de la idea rápida"
                        autoFocus
                        rows={4}
                        value={enunciado}
                        onChange={(e) => setEnunciado(e.target.value)}
                        placeholder="Captura un pensamiento, comando o tarea rápida..."
                        className="w-full bg-transparent border-0 p-1 text-sm leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none resize-none min-h-[88px] font-sans"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                            handleGuardarIdea();
                          }
                        }}
                      />
                    </div>

                    {/* Inputs ocultos para adjuntos y captura visual */}
                    <input
                      type="file"
                      ref={fileInputRef}
                      className="hidden"
                      accept="image/*,.pdf,.doc,.docx,.txt"
                      onChange={handleSeleccionarArchivo}
                      aria-hidden="true"
                    />
                    <input
                      ref={cameraInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleCapturarImagen}
                      className="hidden"
                      aria-hidden="true"
                    />

                    {/* Chip de adjunto flotante justo arriba de la botonera */}
                    {(procesandoAdjunto || adjunto) && (
                      <div>
                        {procesandoAdjunto ? (
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800/80 border border-slate-700/60 text-slate-300 inline-flex items-center gap-1.5 font-mono">
                            Comprimiendo...
                          </span>
                        ) : adjunto ? (
                          <div
                            id="chip-adjunto-captura-rapida"
                            className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800/80 border border-slate-700/60 text-slate-300 flex items-center gap-1.5 w-fit max-w-full"
                            title={`${adjunto.nombre} (${adjunto.pesoKb}KB)`}
                          >
                            {adjunto.esImagen ? (
                              <ImageIcon className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.5} />
                            ) : (
                              <FileText className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.5} />
                            )}
                            <span className="truncate font-medium">
                              {acortarNombreArchivo(adjunto.nombre)}
                            </span>
                            <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                              ({adjunto.pesoKb}KB)
                            </span>
                            <button
                              type="button"
                              onClick={() => setAdjunto(null)}
                              className="w-4 h-4 rounded text-slate-400 hover:text-rose-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              title="Remover adjunto"
                              aria-label="Remover adjunto"
                            >
                              <X className="w-3 h-3" strokeWidth={1.5} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}

                    {/* Barra inferior técnica depurada (REQ-UI-31-HOTFIX-2) */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                      {/* Izquierda: 4 micro-herramientas técnicas en Dark Cobalt */}
                      <div className="flex items-center gap-1 shrink-0">
                        <VoicePill
                          id="btn-quick-voice-record"
                          reactive="simulated"
                          showTime={false}
                          waveform={false}
                          slideToCancel={false}
                          reach={0}
                          shape="rounded"
                          size={32}
                          accentColor="#38bdf8"
                          iconColor="#94a3b8"
                          background="#0B1220"
                          className="rounded-lg text-slate-400 hover:text-slate-100 hover:shadow-[0_0_12px_rgba(56,189,248,0.2)] [&>span:first-child]:!border-slate-800/80 hover:[&>span:first-child]:!border-sky-500/40 data-[state=listening]:shadow-[0_0_14px_rgba(56,189,248,0.28)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 focus-visible:outline-offset-1"
                          active={isListening}
                          resetSignal={voiceResetSignal}
                          disabled={guardando || procesandoAdjunto}
                          ariaLabel={isListening ? 'Detener grabación de voz' : 'Grabar Nota de Voz'}
                          title={isListening ? 'Detener grabación de voz' : 'Grabar Nota de Voz'}
                          onStart={handleVoiceStart}
                          onStop={handleVoiceStop}
                        />

                        <button
                          type="button"
                          id="btn-quick-idea-attach"
                          disabled={isListening || procesandoAdjunto || guardando}
                          onClick={() => fileInputRef.current?.click()}
                          className={`w-8 h-8 rounded-lg bg-[#0B1220]/70 border border-slate-800/80 hover:border-sky-500/40 hover:bg-slate-800/60 hover:shadow-[0_0_12px_rgba(56,189,248,0.2)] text-slate-400 hover:text-slate-100 transition-[transform,colors] duration-150 flex items-center justify-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0 ${
                            isListening || procesandoAdjunto ? 'opacity-40 pointer-events-none' : ''
                          }`}
                          title="Adjuntar archivo o imagen"
                          aria-label="Adjuntar archivo o imagen"
                        >
                          <Paperclip className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                        </button>

                        <button
                          type="button"
                          id="btn-quick-idea-camera"
                          disabled={isListening || procesandoAdjunto || guardando}
                          onClick={() => cameraInputRef.current?.click()}
                          className={`w-8 h-8 rounded-lg bg-[#0B1220]/70 border border-slate-800/80 hover:border-sky-500/40 hover:bg-slate-800/60 hover:shadow-[0_0_12px_rgba(56,189,248,0.2)] text-slate-400 hover:text-slate-100 transition-[transform,colors] duration-150 flex items-center justify-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0 ${
                            isListening || procesandoAdjunto ? 'opacity-40 pointer-events-none' : ''
                          }`}
                          title="Capturar imagen con cámara"
                          aria-label="Capturar imagen con cámara"
                        >
                          <Camera className="w-4 h-4 shrink-0" strokeWidth={1.5} />
                        </button>

                        {onAbrirAsistenteIA && (
                          <button
                            type="button"
                            id="btn-quick-idea-ai"
                            disabled={isListening || guardando}
                            onClick={() => {
                              cerrarPopover();
                              onAbrirAsistenteIA();
                            }}
                            className={`w-8 h-8 rounded-lg bg-[#0B1220]/70 border border-slate-800/80 hover:border-sky-500/40 hover:bg-slate-800/60 hover:shadow-[0_0_12px_rgba(56,189,248,0.2)] text-sky-400 hover:text-sky-300 transition-[transform,colors] duration-150 flex items-center justify-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0 ${
                              isListening ? 'opacity-40 pointer-events-none' : ''
                            }`}
                            title="Clarificar con Asistente IA"
                            aria-label="Clarificar con Asistente IA"
                          >
                            <Sparkles className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.5} />
                          </button>
                        )}
                      </div>

                      {/* Derecha: Atajo visual + Botón Enviar con flecha técnica */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-mono text-slate-500 select-none">
                          Ctrl ↵
                        </span>
                        <button
                          type="button"
                          id="btn-quick-idea-submit"
                          disabled={guardando || procesandoAdjunto || (!enunciado.trim() && !adjunto)}
                          onClick={handleGuardarIdea}
                          className={`h-8 px-3 rounded-lg font-semibold text-xs transition-[transform,colors] duration-150 active:scale-95 flex items-center gap-1.5 shrink-0 ${
                            !guardando && !procesandoAdjunto && (enunciado.trim() || adjunto)
                              ? 'bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer'
                              : 'bg-slate-800/60 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          <span>{guardando ? 'Guardando...' : 'Guardar'}</span>
                          <CornerDownLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* VISTA 2: CAPTURA DE NOTA EXPRESS CON CHECKLIST (REQ-UI-UX-03-FEAT) */}
                {modoCaptura === 'nota' && (
                  <div className="flex flex-col gap-2">
                    {/* Título de la nota */}
                    <input
                      type="text"
                      id="input-captura-rapida-nota-titulo"
                      value={tituloNota}
                      onChange={(e) => setTituloNota(e.target.value)}
                      placeholder="Título de la nota..."
                      className="w-full bg-transparent border-0 px-1 py-0.5 text-sm font-semibold text-slate-100 placeholder-slate-500 focus:outline-none font-sans"
                    />

                    {/* Cuerpo de la nota */}
                    <textarea
                      id="input-captura-rapida-nota-cuerpo"
                      rows={mostrarChecklistNota ? 2 : 4}
                      value={cuerpoNota}
                      onChange={(e) => setCuerpoNota(e.target.value)}
                      placeholder="Escribe el contenido de la nota..."
                      className="w-full bg-transparent border-0 px-1 text-base sm:text-xs leading-relaxed text-slate-200 placeholder-slate-400 focus:outline-none resize-none min-h-[56px] font-sans"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
                          handleGuardarNotaRapida();
                        }
                      }}
                    />

                    {/* Sección Checklist Interactivo */}
                    {mostrarChecklistNota && (
                      <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-800/40">
                        {itemsChecklistNota.length > 0 && (
                          <div className="max-h-28 overflow-y-auto space-y-1 pr-1 custom-scrollbar">
                            {itemsChecklistNota.map((item) => (
                              <div
                                key={item.id}
                                className="group flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-md bg-slate-900/60 hover:bg-slate-800/50 text-xs transition-colors"
                              >
                                <button
                                  type="button"
                                  onClick={() => handleToggleItemChecklist(item.id)}
                                  className="flex items-center gap-1.5 text-left flex-1 min-w-0 cursor-pointer"
                                >
                                  {item.completado ? (
                                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} />
                                  ) : (
                                    <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" strokeWidth={1.75} />
                                  )}
                                  <span
                                    className={`truncate ${
                                      item.completado ? 'line-through text-slate-500' : 'text-slate-200'
                                    }`}
                                  >
                                    {item.texto}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleEliminarItemChecklist(item.id)}
                                  className="opacity-100 md:opacity-0 md:group-hover:opacity-100 min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 flex items-center justify-center text-slate-400 hover:text-rose-400 transition-opacity p-0.5 cursor-pointer shrink-0"
                                  title="Eliminar ítem"
                                  aria-label={`Eliminar ítem ${item.texto}`}
                                >
                                  <X className="w-3 h-3" strokeWidth={1.75} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Input para añadir nuevo ítem con Enter */}
                        <div className="flex items-center gap-1 px-1">
                          <input
                            type="text"
                            value={nuevoItemChecklist}
                            onChange={(e) => setNuevoItemChecklist(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAgregarItemChecklist();
                              }
                            }}
                            placeholder="Añadir ítem y presionar Enter..."
                            className="flex-1 bg-slate-900/70 border border-slate-800/80 rounded-lg px-2 py-1 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500/50 font-sans"
                          />
                          <button
                            type="button"
                            onClick={handleAgregarItemChecklist}
                            disabled={!nuevoItemChecklist.trim()}
                            className="p-1 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            title="Añadir ítem"
                          >
                            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Barra Inferior (Emerald Theme) */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
                      <div className="flex items-center gap-1 shrink-0">
                        <VoicePill
                          id="btn-quick-voice-record-nota"
                          reactive="simulated"
                          showTime={false}
                          waveform={false}
                          slideToCancel={false}
                          reach={0}
                          shape="rounded"
                          size={32}
                          accentColor="#10b981"
                          iconColor="#94a3b8"
                          background="#0B1220"
                          className="rounded-lg text-slate-400 hover:text-emerald-300 hover:shadow-[0_0_12px_rgba(16,185,129,0.2)] [&>span:first-child]:!border-slate-800/80 hover:[&>span:first-child]:!border-emerald-500/40 data-[state=listening]:shadow-[0_0_14px_rgba(16,185,129,0.28)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 focus-visible:outline-offset-1"
                          active={isListening}
                          resetSignal={voiceResetSignal}
                          disabled={guardando}
                          ariaLabel={isListening ? 'Detener dictado de voz' : 'Dictar contenido de nota'}
                          title={isListening ? 'Detener dictado de voz' : 'Dictar contenido de nota'}
                          onStart={handleVoiceStart}
                          onStop={handleVoiceStop}
                        />

                        <button
                          type="button"
                          id="btn-toggle-checklist-nota"
                          onClick={() => setMostrarChecklistNota((prev) => !prev)}
                          className={`w-8 h-8 rounded-lg bg-[#0B1220]/70 border border-slate-800/80 hover:border-emerald-500/40 hover:bg-slate-800/60 hover:shadow-[0_0_12px_rgba(16,185,129,0.2)] transition-[transform,colors] duration-150 flex items-center justify-center cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 shrink-0 ${
                            mostrarChecklistNota ? 'text-emerald-400 border-emerald-500/40' : 'text-slate-400 hover:text-emerald-400'
                          }`}
                          title={mostrarChecklistNota ? 'Ocultar Checklist' : 'Agregar Checklist'}
                          aria-label="Toggle Checklist"
                        >
                          <ListTodo className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                        </button>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] font-mono text-slate-500 select-none">
                          Ctrl ↵
                        </span>
                        <button
                          type="button"
                          id="btn-quick-nota-submit"
                          disabled={guardando || (!tituloNota.trim() && !cuerpoNota.trim() && itemsChecklistNota.length === 0)}
                          onClick={handleGuardarNotaRapida}
                          className={`h-8 px-3 rounded-lg font-semibold text-xs transition-[transform,colors] duration-150 active:scale-95 flex items-center gap-1.5 shrink-0 ${
                            !guardando && (tituloNota.trim() || cuerpoNota.trim() || itemsChecklistNota.length > 0)
                              ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer shadow-[0_0_12px_rgba(16,185,129,0.25)]'
                              : 'bg-slate-800/60 text-slate-500 border border-slate-800 cursor-not-allowed'
                          }`}
                        >
                          <span>{guardando ? 'Guardando...' : 'Guardar Nota'}</span>
                          <CornerDownLeft className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </SpotlightCard>
            </motion.div>
          )}
        </AnimatePresence>

        {/* PÍLDORA FLOTANTE COBALT CON HOVER-REVEAL Y ARRASTRE (REQ-UI-31-REFINEMENT) */}
        <div
          ref={pillRef}
          id="widget-ideas-pill"
          className="group flex items-center p-1 rounded-full bg-[#0D1526]/95 border border-slate-800/80 hover:border-sky-500/40 text-slate-200 shadow-sm hover:shadow-[0_0_15px_rgba(56,189,248,0.12)] transition-colors duration-200 select-none pointer-events-auto"
        >
          {/* Botón Gestor Completo: accesible táctilmente en móvil y Hover-Reveal en Desktop */}
          <div className="max-w-xs opacity-100 pointer-events-auto md:max-w-0 md:opacity-0 md:pointer-events-none overflow-hidden md:group-hover:max-w-xs md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:group-focus-within:max-w-xs md:group-focus-within:opacity-100 md:group-focus-within:pointer-events-auto transition-[max-width,opacity] duration-300 ease-out flex items-center">
            <button
              type="button"
              id="btn-widget-ideas-bubble"
              onClick={() => {
                cerrarPopover();
                setVentanaAbierta(true);
                setVentanaMinimizada(false);
              }}
              className="flex items-center gap-1.5 pl-2.5 pr-2 py-1.5 rounded-full hover:bg-slate-800/60 text-slate-200 transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 focus-visible:outline-offset-1 shrink-0 whitespace-nowrap"
              title="Abrir Gestión de Ideas"
              aria-label={`Abrir Gestión de Ideas (${totalIdeasActivas} en Inbox)`}
            >
              <Lightbulb className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
              <span className="text-xs font-medium text-slate-200">Gestor</span>
              <span
                id="badge-contador-ideas-activas"
                className="font-mono tabular-nums text-[11px] bg-slate-800 text-slate-300 border border-slate-700/60 px-1.5 py-0.5 leading-none rounded-full"
              >
                {totalIdeasActivas}
              </span>
            </button>
            <div className="w-[1px] h-5 bg-slate-800/80 mx-1 shrink-0" />
          </div>

          {/* Botón Visible por Defecto: Nueva Idea Rápida (+) */}
          <button
            type="button"
            id="btn-widget-ideas-add"
            onClick={togglePopover}
            className="w-11 h-11 sm:w-10 sm:h-10 rounded-full bg-sky-600 hover:bg-sky-500 active:scale-95 text-white flex items-center justify-center shadow-sm transition-colors duration-150 cursor-pointer border border-sky-400/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 focus-visible:outline-offset-2 shrink-0"
            title="Nueva Idea Rápida (Ctrl+I / Alt+I)"
            aria-label="Nueva Idea Rápida"
          >
            <Plus className="w-5 h-5 pointer-events-none" strokeWidth={1.75} />
          </button>

          {/* Micro-grip de arrastre en desktop (sin interferir en reposo ni hover) */}
          <button
            type="button"
            id="widget-ideas-drag-handle"
            onPointerDown={handlePointerDownGrip}
            className="hidden md:flex items-center justify-center w-6 h-8 rounded-r-full text-slate-500 hover:text-slate-300 cursor-grab active:cursor-grabbing touch-none transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 shrink-0"
            title="Arrastrar widget de ideas"
            aria-label="Arrastrar widget de ideas"
          >
            <GripVertical className="w-3.5 h-3.5 pointer-events-none" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 2. VENTANA FLOTANTE ESTILO CANVAS / PIP (ARRASTRABLE Y REDIMENSIONABLE)*/}
      {/* ===================================================================== */}
      {ventanaAbierta && (
        <div
          id="ventana-flotante-ideas"
          style={ventanaStyle}
          className={`ideas-floating-window fixed ${
            ventanaMaximizada ? 'z-[10002] pb-[calc(64px+env(safe-area-inset-bottom))] md:pb-0' : 'z-[10001]'
          } rounded-3xl bg-[#0D1526]/95 border border-slate-800/60 shadow-cobalt-3 select-none flex flex-col overflow-hidden transition-[border-color] duration-200 pointer-events-auto`}
        >
          {/* Cabecera Arrastrable con Controles PIP */}
          <div
            id="ideas-floating-drag-header"
            onPointerDown={handleMouseDownVentanaHeader}
            className="p-3 px-4 border-b border-slate-800/60 flex items-center justify-between shrink-0 bg-[#040711]/40 cursor-grab active:cursor-grabbing select-none"
            title="Arrastrar ventana"
          >
            <div className="flex items-center gap-2.5 pointer-events-none">
              <div className="w-7 h-7 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center">
                <Lightbulb className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-extrabold text-slate-100 tracking-tight">
                  Gestión de Ideas
                </span>
                <span
                  id="drawer-ideas-total-badge"
                  className="font-mono tabular-nums text-[11px] bg-slate-800 text-slate-300 border border-slate-700/60 px-1.5 py-0.5 rounded-full"
                >
                  {ideasRaw.length}
                </span>
              </div>
            </div>

            {/* Controles de Ventana PIP */}
            <div className="flex items-center gap-1">
              {/* Botón Minimizar */}
              <button
                type="button"
                onClick={() => setVentanaMinimizada(!ventanaMinimizada)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                title={ventanaMinimizada ? 'Restaurar ventana' : 'Minimizar ventana'}
              >
                <Minus className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>

              {/* Botón Maximizar / Restaurar */}
              <button
                type="button"
                id="btn-maximize-ideas-window"
                onClick={() => {
                  setVentanaMaximizada(!ventanaMaximizada);
                  setVentanaMinimizada(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                title="Maximizar / Restaurar"
              >
                {ventanaMaximizada ? (
                  <Minimize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                )}
              </button>

              {/* Botón Cerrar */}
              <button
                type="button"
                onClick={() => setVentanaAbierta(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
                title="Cerrar ventana"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {!ventanaMinimizada && (
            <>
              {/* Barra de Filtros y Búsqueda */}
              <div
                id="ideas-floating-filterbar"
                className="p-2.5 sm:px-3 border-b border-slate-800/60 bg-[#040711]/30 flex flex-col gap-2 shrink-0"
              >
                {/* Pestañas Zen: Inbox | Incubación | Procesadas */}
                <div className="flex items-center justify-between gap-1 p-0.5 rounded-xl bg-white/[0.03] border border-white/5">
                  <button
                    type="button"
                    id="tab-ideas-inbox"
                    onClick={() => setTabVentana('inbox')}
                    className={`flex-1 text-center py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                      tabVentana === 'inbox'
                        ? 'bg-sky-950/40 text-sky-300 border border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    Inbox (<span id="count-tab-ideas-inbox" className="font-mono tabular-nums">{ideasInbox.length}</span>)
                  </button>
                  <button
                    type="button"
                    id="tab-ideas-incubacion"
                    onClick={() => setTabVentana('incubacion')}
                    className={`flex-1 text-center py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                      tabVentana === 'incubacion'
                        ? 'bg-sky-950/40 text-sky-300 border border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    Incubación (<span id="count-tab-ideas-incubacion" className="font-mono tabular-nums">{ideasIncubacion.length}</span>)
                  </button>
                  <button
                    type="button"
                    id="tab-ideas-procesadas"
                    onClick={() => setTabVentana('procesadas')}
                    className={`flex-1 text-center py-1 rounded-lg text-xs font-medium transition cursor-pointer ${
                      tabVentana === 'procesadas'
                        ? 'bg-sky-950/40 text-sky-300 border border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    Procesadas (<span id="count-tab-ideas-procesadas" className="font-mono tabular-nums">{ideasProcesadas.length}</span>)
                  </button>
                </div>

                {/* Buscador Reactivo */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" strokeWidth={1.75} />
                  <input
                    type="text"
                    id="input-busqueda-ideas-drawer"
                    value={busquedaDrawer}
                    onChange={(e) => setBusquedaDrawer(e.target.value)}
                    placeholder="Buscar en ideas capturadas..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#040711]/60 text-slate-200 placeholder-slate-500 rounded-lg border border-slate-800/80 focus:border-sky-500/50 focus:ring-1 focus:ring-sky-500/30 transition outline-none"
                  />
                  {busquedaDrawer && (
                    <button
                      type="button"
                      onClick={() => setBusquedaDrawer('')}
                      className="absolute right-2 top-2 text-slate-500 hover:text-slate-300 text-xs flex items-center"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              </div>

              {/* Contenedor con Scroll de la Lista de Ideas */}
              <div id="ideas-floating-body" className="flex-1 overflow-hidden flex flex-col relative">
                <div
                  id="contenedor-lista-ideas-drawer"
                  className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5 custom-scrollbar"
                >
                  {ideasFiltradasCanvas.length === 0 ? (
                    <div className="py-16 text-center text-slate-500 text-xs flex flex-col items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-center text-slate-600">
                        <Lightbulb className="w-6 h-6" strokeWidth={1.75} />
                      </div>
                      <span className="font-medium text-slate-400">No hay ideas en esta sección</span>
                    </div>
                  ) : (
                    ideasFiltradasCanvas.map((idea: IdeaRecord) => {
                      const tagsIdea = Array.isArray(idea.etiquetas) && idea.etiquetas.length > 0
                        ? idea.etiquetas.map((t) => (t.startsWith('#') ? t : `#${t}`))
                        : ((idea.enunciado_idea || '').match(/#[\w-]+/g) || []);
                      const estaEditando = ideaEditandoId === idea.id;

                      if (estaEditando) {
                        return (
                          <div
                            key={idea.id}
                            className="p-3 rounded-2xl bg-[#0B1221] border border-sky-500/40 ring-1 ring-sky-500/20 shadow-lg flex flex-col gap-2 transition-colors duration-150"
                            onKeyDown={(e) => handleKeyDownEdicion(e, idea)}
                          >
                            {/* Cabecera de edición limpia */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <span className="w-5 h-5 rounded-md bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
                                  <Lightbulb className="w-3 h-3" strokeWidth={1.75} />
                                </span>
                                <span className="font-mono text-[10px] font-bold text-sky-400 tracking-wider">
                                  {idea.codigo_legado}
                                </span>
                                <span className="text-[10px] text-slate-400 font-medium ml-1">
                                  • Editando idea
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={handleCancelarEdicion}
                                className="p-1 rounded-md text-slate-400 hover:text-slate-200 hover:bg-white/5 transition cursor-pointer"
                                title="Cancelar edición (Esc)"
                              >
                                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </button>
                            </div>

                            {/* Textarea unificado (paridad con compositor de captura inicial) */}
                            <div className="flex flex-col">
                              <textarea
                                autoFocus
                                rows={3}
                                value={draftTexto}
                                onChange={(e) => setDraftTexto(e.target.value)}
                                placeholder="Primera línea: título de la idea. Siguientes: detalle y #etiquetas..."
                                className="w-full bg-transparent border-0 p-1 text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:outline-none resize-none font-sans custom-scrollbar min-h-[72px]"
                                onKeyDown={(e) => handleKeyDownEdicion(e, idea)}
                              />
                            </div>

                            {/* Barra inferior minimalista */}
                            <div className="pt-2 border-t border-slate-800/60 flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono text-slate-500 hidden sm:inline">
                                Ctrl+Enter guardar • Esc cancelar
                              </span>
                              <div className="flex items-center gap-1.5 ml-auto">
                                <button
                                  type="button"
                                  onClick={handleCancelarEdicion}
                                  disabled={guardandoEdicion}
                                  className="px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition cursor-pointer disabled:opacity-50"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleGuardarEdicion(idea)}
                                  disabled={guardandoEdicion}
                                  className="px-3 py-1 rounded-md text-[11px] font-semibold text-white bg-sky-600 hover:bg-sky-500 border border-sky-400/30 transition cursor-pointer shadow-xs disabled:opacity-50 flex items-center gap-1"
                                >
                                  <Check className="w-3 h-3" strokeWidth={2} />
                                  <span>{guardandoEdicion ? 'Guardando...' : 'Guardar'}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={idea.id}
                          className="p-3.5 rounded-2xl bg-[#040711]/40 hover:bg-[#040711]/70 border border-slate-800/60 hover:border-sky-500/30 transition-colors duration-150 flex flex-col gap-2.5 group shadow-xs"
                        >
                          {/* Fila 1: ID, Tipo y Fecha (sin botones superfluos de editar) */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-white/5 flex items-center justify-center shrink-0 border border-white/5 text-sky-300">
                                <Lightbulb className="w-3.5 h-3.5" strokeWidth={1.75} />
                              </span>
                              <span className="font-mono text-[10px] font-bold text-slate-400 tracking-wider">
                                {idea.codigo_legado}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-[10px] text-slate-500">
                              {new Date(idea.fecha_captura).toLocaleDateString('es-PE', { day: '2-digit', month: 'short' })}
                            </span>
                          </div>

                          {/* Bloque Textual con Click-to-Edit accesible por teclado */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => handleIniciarEdicion(idea)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleIniciarEdicion(idea);
                              }
                            }}
                            className="cursor-text group/texto rounded-lg p-1.5 -m-1.5 hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-colors select-text"
                            title="Clic para editar"
                          >
                            <p className="text-xs font-bold text-slate-200 line-clamp-2 leading-relaxed group-hover/texto:text-sky-200 transition-colors">
                              {idea.enunciado_idea}
                            </p>
                            {idea.detalle_contexto && (
                              <p className="text-[11px] text-slate-400 line-clamp-2 leading-normal mt-1">
                                {idea.detalle_contexto}
                              </p>
                            )}
                          </div>

                          {/* Tags compactos */}
                          {tagsIdea.length > 0 && (
                            <div className="flex items-center gap-1 flex-wrap">
                              {tagsIdea.map((tag: string) => (
                                <span
                                  key={tag}
                                  className="bg-sky-500/10 text-sky-400 border border-sky-500/20 px-2 py-0.5 rounded-full text-[10px] font-mono font-medium"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {/* Indicador clickable de adjunto o foto persistida (abre Lightbox) */}
                          {idea.url_adjunto_drive && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const adj = construirAdjuntoDesdeIdea(idea);
                                if (adj) setAdjuntoLightbox(adj);
                              }}
                              className="flex items-center gap-1.5 text-[10px] font-mono text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 hover:border-sky-400/50 px-2 py-1 rounded-lg w-fit transition cursor-pointer"
                              title="Abrir adjunto en visor"
                            >
                              {idea.tipo_captura === 'FOTO' ? (
                                <ImageIcon className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              ) : (
                                <Paperclip className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                              )}
                              <span>
                                {idea.tipo_captura === 'FOTO' ? 'Ver imagen adjunta' : 'Abrir archivo adjunto'}
                              </span>
                            </button>
                          )}

                          {/* Badges de Estado o Entidad Convertida */}
                          {idea.entidad_convertida && (
                            <div className="flex items-center gap-1 text-[10px] font-mono text-emerald-400">
                              <ArrowRight className="w-3 h-3" strokeWidth={1.75} />
                              <span>Convertida a {idea.entidad_convertida}</span>
                            </div>
                          )}

                          {/* BARRA DE ACCIONES GHOST (REQ-UX-IDEAS-EDIT-02) */}
                          {tabVentana !== 'procesadas' ? (
                            <div className="pt-2 border-t border-white/5 flex items-center justify-between gap-1 flex-wrap">
                              <div className="flex items-center gap-0.5">
                                {/* Botón 1: -> Tarea */}
                                <button
                                  type="button"
                                  id={`btn-convertir-tarea-${idea.id}`}
                                  onClick={(e) => { e.stopPropagation(); handleConvertirATarea(idea); }}
                                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-md flex items-center justify-center text-slate-400 hover:text-indigo-400 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-100 md:opacity-70 md:group-hover:opacity-100"
                                  title="Convertir en Tarea del Kanban"
                                  aria-label="Convertir en Tarea del Kanban"
                                >
                                  <CheckSquare className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>

                                {/* Botón 2: -> Proyecto */}
                                <button
                                  type="button"
                                  id={`btn-convertir-proyecto-${idea.id}`}
                                  onClick={(e) => { e.stopPropagation(); handleConvertirAProyecto(idea); }}
                                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-md flex items-center justify-center text-slate-400 hover:text-purple-400 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-100 md:opacity-70 md:group-hover:opacity-100"
                                  title="Convertir en Nuevo Proyecto"
                                  aria-label="Convertir en Nuevo Proyecto"
                                >
                                  <FolderPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>

                                {/* Botón 3: -> Hábito */}
                                <button
                                  type="button"
                                  id={`btn-convertir-habito-${idea.id}`}
                                  onClick={(e) => { e.stopPropagation(); handleConvertirAHabito(idea); }}
                                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-md flex items-center justify-center text-slate-400 hover:text-emerald-400 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-100 md:opacity-70 md:group-hover:opacity-100"
                                  title="Convertir en Hábito / Rutina"
                                  aria-label="Convertir en Hábito / Rutina"
                                >
                                  <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>

                                {/* Botón 4: -> Nota */}
                                <button
                                  type="button"
                                  id={`btn-convertir-nota-${idea.id}`}
                                  onClick={(e) => { e.stopPropagation(); handleConvertirANota(idea); }}
                                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-md flex items-center justify-center text-slate-400 hover:text-amber-400 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-100 md:opacity-70 md:group-hover:opacity-100"
                                  title="Generar Nota en Módulo de Notas"
                                  aria-label="Generar Nota en Módulo de Notas"
                                >
                                  <FileText className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>
                              </div>

                              <div className="flex items-center gap-0.5 ml-auto">
                                {/* Toggle Incubación (Ghost) */}
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); handleToggleIncubacion(idea); }}
                                  className={`min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-1.5 rounded-md flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-100 md:opacity-70 md:group-hover:opacity-100 ${
                                    esIdeaIncubacion(idea.estado)
                                      ? 'text-amber-400 hover:text-sky-300 hover:bg-white/[0.06]'
                                      : 'text-slate-400 hover:text-amber-400 hover:bg-white/[0.06]'
                                  }`}
                                  title={esIdeaIncubacion(idea.estado) ? 'Regresar a Inbox' : 'Mover a Incubación'}
                                  aria-label={esIdeaIncubacion(idea.estado) ? 'Regresar a Inbox' : 'Mover a Incubación'}
                                >
                                  {esIdeaIncubacion(idea.estado) ? (
                                    <Inbox className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  ) : (
                                    <Archive className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  )}
                                </button>

                                {/* Eliminar Idea (Ghost con confirmación de 2 clics) */}
                                {confirmandoEliminarId === idea.id ? (
                                  <div className="flex items-center gap-1 bg-rose-950/40 border border-rose-500/30 rounded-md px-1.5 py-0.5">
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); void handleEliminarIdea(idea); }}
                                      className="text-[10px] font-bold text-rose-300 hover:text-rose-200 flex items-center gap-1 cursor-pointer"
                                      title="Confirmar eliminación permanente"
                                    >
                                      <Trash2 className="w-3 h-3 text-rose-400" strokeWidth={1.75} />
                                      <span>¿Eliminar?</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => { e.stopPropagation(); setConfirmandoEliminarId(null); }}
                                      className="text-slate-400 hover:text-slate-200 p-0.5 rounded cursor-pointer"
                                      title="Cancelar"
                                    >
                                      <X className="w-3 h-3" strokeWidth={1.75} />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setConfirmandoEliminarId(idea.id); }}
                                    className="p-1.5 rounded-md text-slate-400/70 hover:text-rose-400 hover:bg-white/[0.06] transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-70 group-hover:opacity-100"
                                    title="Eliminar idea"
                                    aria-label="Eliminar idea"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="pt-2 border-t border-white/5 flex items-center justify-end gap-0.5">
                              {confirmandoEliminarId === idea.id ? (
                                <div className="flex items-center gap-1 bg-rose-950/40 border border-rose-500/30 rounded-md px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); void handleEliminarIdea(idea); }}
                                    className="text-[10px] font-bold text-rose-300 hover:text-rose-200 flex items-center gap-1 cursor-pointer"
                                    title="Confirmar eliminación permanente"
                                  >
                                    <Trash2 className="w-3 h-3 text-rose-400" strokeWidth={1.75} />
                                    <span>¿Eliminar?</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); setConfirmandoEliminarId(null); }}
                                    className="text-slate-400 hover:text-slate-200 p-0.5 rounded cursor-pointer"
                                    title="Cancelar"
                                  >
                                    <X className="w-3 h-3" strokeWidth={1.75} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={(e) => { e.stopPropagation(); setConfirmandoEliminarId(idea.id); }}
                                  className="p-1.5 rounded-md text-slate-400/70 hover:text-rose-400 hover:bg-white/[0.06] transition-[opacity,color,background-color] duration-150 cursor-pointer opacity-70 group-hover:opacity-100"
                                  title="Eliminar idea"
                                  aria-label="Eliminar idea"
                                >
                                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </>
          )}

          {/* Resizable Corner Handle interactivo (REQ-IDEAS-UX-REFINEMENT-22) */}
          {!ventanaMaximizada && !ventanaMinimizada && !esMovil && (
            <div
              id="ideas-floating-resize-handle"
              onPointerDown={handleMouseDownVentanaResize}
              className="absolute bottom-1 right-1 w-4 h-4 cursor-se-resize flex items-center justify-center text-slate-500 hover:text-sky-400 transition-colors select-none z-20"
              title="Redimensionar ventana"
            >
              <svg viewBox="0 0 6 6" className="w-2.5 h-2.5 fill-current opacity-60 hover:opacity-100">
                <circle cx="5" cy="5" r="0.75" />
                <circle cx="5" cy="3" r="0.75" />
                <circle cx="3" cy="5" r="0.75" />
                <circle cx="5" cy="1" r="0.75" />
                <circle cx="3" cy="3" r="0.75" />
                <circle cx="1" cy="5" r="0.75" />
              </svg>
            </div>
          )}
        </div>
      )}
      {adjuntoLightbox !== null && (
        <Suspense fallback={null}>
          <LightboxAdjuntoModal
            isOpen={adjuntoLightbox !== null}
            adjuntos={[adjuntoLightbox]}
            indiceInicial={0}
            onClose={() => setAdjuntoLightbox(null)}
          />
        </Suspense>
      )}
    </>
  );
};
