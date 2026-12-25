/**
 * ============================================================================
 * ARCHIVO: src/components/Notas/EditorNotaModal.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-A2-FIX: Corrección de Flujo Continuo, Herramientas Sutiles e Inline Wishlist
 * ESTÁNDAR VISUAL: Cobalt Aerodynamic A.2.2 (#040711, #0D1526, border-slate-800/80)
 * ============================================================================
 */

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { motion, AnimatePresence } from 'motion/react';
import { useLiveQuery } from 'dexie-react-hooks';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { db, obtenerConfiguracion } from '../../db/db';
import type {
  NotaRecord,
  ChecklistItem,
  WishlistMeta,
  VinculoEntidad,
  AdjuntoDrive,
  CuentaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  TransferenciaFinancieraRecord,
  CuotaRecord
} from '../../types';
import { crearNota, actualizarNota } from '../../services/notasService';
import { syncManager } from '../../services/syncManager';
import {
  serializarNotaATextoPlano,
  sanitizarUrlExterna,
  generarCodigoCorrelativoSeguro
} from '../../utils/entityNormalizer';
import { toastCobalt } from '../../utils/toastCobalt';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { useSpeechRecognition } from '../../hooks/useSpeechRecognition';
import { useGeminiStream } from '../../hooks/useGeminiStream';
import {
  PLANTILLAS_NOTAS_BASE,
  cargarPlantillasPersonalizadas,
  guardarPlantillaPersonalizada,
  insertarDictadoEnPosicionCursor,
  type PlantillaNota
} from '../../utils/notasPlantillasHelpers';
import {
  calcularBacklinksDeNota,
  detectarQueryMencionEnCursor,
  fusionarEnlaceSinDuplicados,
  inferirTipoEntidadDesdeCodigo,
  parsearChecklistDesdeIA,
  parsearTareasDesdeIA,
  REGEX_MENCION_ENTIDAD,
  type TareaExtraidaIA
} from '../../utils/mencionesNotasHelpers';
import { calcularReferenciaLiquidezWishlist } from '../../utils/wishlistFinanzasHelpers';
import { DEFAULT_TIPO_CAMBIO, TIPO_CAMBIO_CONFIG_KEY, type TipoCambioConfig } from '../../utils/finanzasHelpers';
import { ModalVincularEntidades } from './ModalVincularEntidades';
import { LightboxAdjuntoModal } from './LightboxAdjuntoModal';
import {
  esImagenAdjunto,
  procesarArchivoAdjunto,
  validarCapacidadAdjuntosNota
} from '../../utils/adjuntosHelpers';
import {
  X,
  Pin,
  Eye,
  EyeOff,
  Edit3,
  BookOpen,
  CheckSquare,
  DollarSign,
  Square,
  Plus,
  Trash2,
  Link2,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Bold,
  Italic,
  Code,
  List,
  Palette,
  Globe,
  Mic,
  BookmarkPlus,
  Sparkles,
  Wallet,
  Camera,
  Paperclip,
  FileText,
  AtSign,
  Loader2,
  ListTodo
} from 'lucide-react';

interface EditorNotaModalProps {
  nota: NotaRecord | null;
  isOpen: boolean;
  onClose: () => void;
  initialBlock?: string;
  blocksDisponibles?: string[];
  etiquetasDisponibles?: string[];
}

const PALETA_COLORES_CANONICA = [
  { id: 'default', label: 'Pizarra Base', dot: 'bg-slate-400', hex: '#38bdf8' },
  { id: 'slate', label: 'Slate', dot: 'bg-slate-500', hex: '#64748b' },
  { id: 'red', label: 'Rojo', dot: 'bg-red-500', hex: '#ef4444' },
  { id: 'orange', label: 'Naranja', dot: 'bg-orange-500', hex: '#f97316' },
  { id: 'amber', label: 'Ámbar', dot: 'bg-amber-500', hex: '#f59e0b' },
  { id: 'yellow', label: 'Amarillo', dot: 'bg-yellow-400', hex: '#facc15' },
  { id: 'lime', label: 'Lima', dot: 'bg-lime-500', hex: '#84cc16' },
  { id: 'green', label: 'Verde', dot: 'bg-green-500', hex: '#22c55e' },
  { id: 'emerald', label: 'Esmeralda', dot: 'bg-emerald-400', hex: '#34d399' },
  { id: 'teal', label: 'Turquesa', dot: 'bg-teal-400', hex: '#2dd4bf' },
  { id: 'cyan', label: 'Cian', dot: 'bg-cyan-400', hex: '#22d3ee' },
  { id: 'sky', label: 'Cielo', dot: 'bg-sky-500', hex: '#38bdf8' },
  { id: 'blue', label: 'Azul', dot: 'bg-blue-500', hex: '#3b82f6' },
  { id: 'indigo', label: 'Índigo', dot: 'bg-indigo-500', hex: '#818cf8' },
  { id: 'violet', label: 'Violeta', dot: 'bg-violet-500', hex: '#8b5cf6' },
  { id: 'purple', label: 'Púrpura', dot: 'bg-purple-500', hex: '#c084fc' },
  { id: 'rose', label: 'Rosa', dot: 'bg-rose-500', hex: '#fb7185' }
] as const;

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

function resolverHexTema(colorTema: string): string {
  const limpio = (colorTema || '').trim();
  if (HEX_COLOR_REGEX.test(limpio)) return limpio;
  return PALETA_COLORES_CANONICA.find((c) => c.id === limpio)?.hex || '#38bdf8';
}

interface SnapshotBorradorNota {
  titulo: string;
  contenidoMarkdown: string;
  blockNombre: string;
  colorTema: string;
  esFijada: boolean;
  etiquetasLista: string[];
  checklists: ChecklistItem[];
  mostrarWishlist: boolean;
  costoEstimado: number;
  montoRealGastado: number;
  moneda: 'PEN' | 'USD';
  prioridad: 'ALTA' | 'MEDIA' | 'BAJA';
  urlReferencia: string;
  tienda: string;
  enlacesEntidades: VinculoEntidad[];
  adjuntos: AdjuntoDrive[];
}

const EMPTY_NOTAS_BACKLINKS: NotaRecord[] = [];
const EMPTY_CUENTAS_LIQ: CuentaFinancieraRecord[] = [];
const EMPTY_GASTOS_LIQ: GastoRecord[] = [];
const EMPTY_INGRESOS_LIQ: IngresoRecord[] = [];
const EMPTY_TRANSF_LIQ: TransferenciaFinancieraRecord[] = [];
const EMPTY_CUOTAS_LIQ: CuotaRecord[] = [];

function snapshotsBorradorSonIguales(a: SnapshotBorradorNota | null, b: SnapshotBorradorNota): boolean {
  if (!a) return true;
  if (
    a.titulo !== b.titulo ||
    a.contenidoMarkdown !== b.contenidoMarkdown ||
    a.blockNombre !== b.blockNombre ||
    a.colorTema !== b.colorTema ||
    a.esFijada !== b.esFijada ||
    a.mostrarWishlist !== b.mostrarWishlist ||
    a.costoEstimado !== b.costoEstimado ||
    a.montoRealGastado !== b.montoRealGastado ||
    a.moneda !== b.moneda ||
    a.prioridad !== b.prioridad ||
    a.urlReferencia !== b.urlReferencia ||
    a.tienda !== b.tienda
  ) {
    return false;
  }
  if (a.etiquetasLista.length !== b.etiquetasLista.length) return false;
  for (let i = 0; i < a.etiquetasLista.length; i++) {
    if (a.etiquetasLista[i] !== b.etiquetasLista[i]) return false;
  }
  if (a.checklists.length !== b.checklists.length) return false;
  for (let i = 0; i < a.checklists.length; i++) {
    if (
      a.checklists[i].id !== b.checklists[i].id ||
      a.checklists[i].texto !== b.checklists[i].texto ||
      a.checklists[i].completado !== b.checklists[i].completado
    ) {
      return false;
    }
  }
  if (a.enlacesEntidades.length !== b.enlacesEntidades.length) return false;
  for (let i = 0; i < a.enlacesEntidades.length; i++) {
    if (
      a.enlacesEntidades[i].codigo !== b.enlacesEntidades[i].codigo ||
      a.enlacesEntidades[i].tipo !== b.enlacesEntidades[i].tipo
    ) {
      return false;
    }
  }
  if (a.adjuntos.length !== b.adjuntos.length) return false;
  for (let i = 0; i < a.adjuntos.length; i++) {
    if (a.adjuntos[i].id !== b.adjuntos[i].id) return false;
  }
  return true;
}

export const EditorNotaModal: React.FC<EditorNotaModalProps> = ({
  nota,
  isOpen,
  onClose,
  initialBlock,
  blocksDisponibles = [],
  etiquetasDisponibles = []
}) => {
  // Referencias para foco y auto-ajuste de altura
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const nuevoItemInputRef = useRef<HTMLInputElement>(null);

  // Estados Base
  const [titulo, setTitulo] = useState('');
  const [contenidoMarkdown, setContenidoMarkdown] = useState('');
  const [blockNombre, setBlockNombre] = useState('');
  const [colorTema, setColorTema] = useState('default');
  const [esFijada, setEsFijada] = useState(false);
  const [etiquetasLista, setEtiquetasLista] = useState<string[]>([]);
  const [nuevoTagInput, setNuevoTagInput] = useState('');
  const [modoPreview, setModoPreview] = useState(false);

  // Estados de Toggles Modulares
  const [mostrarChecklist, setMostrarChecklist] = useState(false);
  const [mostrarWishlist, setMostrarWishlist] = useState(false);
  const [mostrarDetalleWishlist, setMostrarDetalleWishlist] = useState(false);

  // Checklists State & Edición In-line
  const [checklists, setChecklists] = useState<ChecklistItem[]>([]);
  const [nuevoItemTexto, setNuevoItemTexto] = useState('');
  const [editingChecklistId, setEditingChecklistId] = useState<string | null>(null);

  // Wishlist State
  const [costoEstimado, setCostoEstimado] = useState(0);
  const [montoRealGastado, setMontoRealGastado] = useState(0);
  const [moneda, setMoneda] = useState<'PEN' | 'USD'>('PEN');
  const [prioridad, setPrioridad] = useState<'ALTA' | 'MEDIA' | 'BAJA'>('MEDIA');
  const [urlReferencia, setUrlReferencia] = useState('');
  const [tienda, setTienda] = useState('');

  // Enlaces de Entidades State
  const [enlacesEntidades, setEnlacesEntidades] = useState<VinculoEntidad[]>([]);
  const [modalVincularAbierto, setModalVincularAbierto] = useState(false);

  // Fase 4: Adjuntos y Lightbox táctil
  const [adjuntos, setAdjuntos] = useState<AdjuntoDrive[]>([]);
  const [indiceLightbox, setIndiceLightbox] = useState<number | null>(null);
  const [procesandoAdjunto, setProcesandoAdjunto] = useState(false);
  const inputCamaraRef = useRef<HTMLInputElement>(null);
  const inputArchivoRef = useRef<HTMLInputElement>(null);

  // Fase 5: Menciones @ multi-entidad, Backlinks y Acciones IA 1-toque
  const [mencionActiva, setMencionActiva] = useState<{ query: string; startIndex: number } | null>(null);
  const [mencionIdx, setMencionIdx] = useState(0);
  const [catalogoMenciones, setCatalogoMenciones] = useState<VinculoEntidad[]>([]);
  const [backlinksExpandido, setBacklinksExpandido] = useState(false);
  const [accionIaActiva, setAccionIaActiva] = useState<
    'resumir_nota' | 'nota_a_checklist' | 'extraer_tareas_nota' | null
  >(null);
  const [tareasSugeridasIa, setTareasSugeridasIa] = useState<
    Array<TareaExtraidaIA & { seleccionada: boolean }>
  >([]);
  const {
    streamedText: iaStreamedText,
    status: iaStatus,
    startStream: iniciarIaStream,
    reset: resetIaStream
  } = useGeminiStream();

  // Backlinks Nota ↔ Nota
  const todasLasNotasBacklinks = useLiveQuery(
    async () => (isOpen && nota?.codigo_legado ? await db.notas.toArray() : EMPTY_NOTAS_BACKLINKS),
    [isOpen, nota?.codigo_legado],
    EMPTY_NOTAS_BACKLINKS
  ) ?? EMPTY_NOTAS_BACKLINKS;

  const backlinksNota = useMemo(
    () => calcularBacklinksDeNota(nota?.codigo_legado || '', todasLasNotasBacklinks),
    [nota?.codigo_legado, todasLasNotasBacklinks]
  );

  // Caché de sesión del catálogo multi-entidad @ (se invalida al cerrar el modal)
  const catalogoMencionesCargadoRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      catalogoMencionesCargadoRef.current = false;
    }
  }, [isOpen]);

  // Carga ligera del catálogo multi-entidad solo la primera vez que @ se activa en la sesión
  useEffect(() => {
    if (!isOpen || !mencionActiva || catalogoMencionesCargadoRef.current) return;
    let cancelado = false;
    (async () => {
      try {
        const [
          proyectos,
          tareas,
          hitos,
          actividades,
          metas,
          gastos,
          ingresos,
          ideas,
          notas
        ] = await Promise.all([
          db.proyectos.toArray(),
          db.tareas.toArray(),
          db.hitos_wbs.toArray(),
          db.actividades_personales.toArray(),
          db.metas_planes.toArray(),
          db.gastos.toArray(),
          db.ingresos.toArray(),
          db.ideas.toArray(),
          db.notas.toArray()
        ]);
        if (cancelado) return;
        catalogoMencionesCargadoRef.current = true;
        const lista: VinculoEntidad[] = [
          ...proyectos.map((p) => ({
            tipo: 'PROYECTO' as const,
            codigo: p.codigo_legado,
            titulo: p.nombre_proyecto || p.codigo_legado,
            id_entidad: p.id
          })),
          ...tareas.map((t) => ({
            tipo: 'TAREA' as const,
            codigo: t.codigo_legado,
            titulo: t.nombre_tarea_actividad || t.codigo_legado,
            id_entidad: t.id
          })),
          ...hitos.map((h) => ({
            tipo: 'HITO' as const,
            codigo: h.codigo_legado,
            titulo: h.nombre_elemento || h.codigo_legado,
            id_entidad: h.id
          })),
          ...actividades.map((a) => ({
            tipo: 'HABITO' as const,
            codigo: a.codigo_legado,
            titulo: a.nombre_actividad || a.codigo_legado,
            id_entidad: a.id
          })),
          ...metas.map((m) => ({
            tipo: 'META' as const,
            codigo: m.codigo_legado,
            titulo: m.nombre_meta || m.codigo_legado,
            id_entidad: m.id
          })),
          ...gastos.map((g) => ({
            tipo: 'GASTO' as const,
            codigo: g.codigo_legado,
            titulo: g.descripcion_gasto || g.codigo_legado,
            id_entidad: g.id
          })),
          ...ingresos.map((i) => ({
            tipo: 'INGRESO' as const,
            codigo: i.codigo_legado,
            titulo: i.descripcion_ingreso || i.categoria_ingreso || i.codigo_legado,
            id_entidad: i.id
          })),
          ...ideas.map((idItem) => ({
            tipo: 'IDEA' as const,
            codigo: idItem.codigo_legado,
            titulo: idItem.enunciado_idea || idItem.codigo_legado,
            id_entidad: idItem.id
          })),
          ...notas
            .filter((n) => n.id !== nota?.id)
            .map((n) => ({
              tipo: 'NOTA' as const,
              codigo: n.codigo_legado,
              titulo: n.titulo || n.codigo_legado,
              id_entidad: n.id
            }))
        ].filter((item) => Boolean(item.codigo));
        setCatalogoMenciones(lista);
      } catch {
        // Tolerado
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [isOpen, Boolean(mencionActiva), nota?.id]);

  const sugerenciasMenciones = useMemo(() => {
    if (!mencionActiva) return [];
    const q = mencionActiva.query.trim().toLowerCase();
    return catalogoMenciones
      .filter((item) => {
        if (!q) return true;
        return (
          item.codigo.toLowerCase().includes(q) ||
          item.titulo.toLowerCase().includes(q) ||
          item.tipo.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [mencionActiva, catalogoMenciones]);

  // Consumir resultado completado de Acciones IA 1-Toque
  useEffect(() => {
    if (iaStatus !== 'completed' || !accionIaActiva) return;
    const texto = iaStreamedText.trim();
    const accion = accionIaActiva;
    setAccionIaActiva(null);

    if (!texto) {
      toastCobalt.error('La IA no devolvió contenido utilizable.');
      return;
    }

    if (accion === 'resumir_nota') {
      const resumenFormateado = texto
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n');
      setContenidoMarkdown((prev) => `> **Resumen IA:**\n${resumenFormateado}\n\n${prev}`);
      toastCobalt.exito('Resumen IA insertado en la nota');
    } else if (accion === 'nota_a_checklist') {
      const items = parsearChecklistDesdeIA(texto);
      if (items.length === 0) {
        toastCobalt.error('No se pudieron extraer pasos del contenido.');
        return;
      }
      setChecklists((prev) => [
        ...prev,
        ...items.map((txt) => ({ id: generateSafeUUID(), texto: txt, completado: false }))
      ]);
      setMostrarChecklist(true);
      toastCobalt.exito(`${items.length} pasos agregados al checklist`);
    } else if (accion === 'extraer_tareas_nota') {
      const tareas = parsearTareasDesdeIA(texto);
      if (tareas.length === 0) {
        toastCobalt.error('No se detectaron tareas accionables en la nota.');
        return;
      }
      setTareasSugeridasIa(tareas.map((t) => ({ ...t, seleccionada: true })));
    }
    resetIaStream();
  }, [iaStatus, accionIaActiva, iaStreamedText, resetIaStream]);

  const handleEjecutarAccionIa = useCallback(
    (accion: 'resumir_nota' | 'nota_a_checklist' | 'extraer_tareas_nota') => {
      if (!titulo.trim() && !contenidoMarkdown.trim()) {
        toastCobalt.info('Escribe un título o contenido antes de usar la IA.');
        return;
      }
      setAccionIaActiva(accion);
      void iniciarIaStream(accion, {
        titulo: titulo.trim() || 'Nota',
        contenido: contenidoMarkdown.trim()
      });
    },
    [titulo, contenidoMarkdown, iniciarIaStream]
  );

  const confirmandoTareasIaRef = useRef(false);
  const guardandoNotaRef = useRef(false);

  const handleConfirmarTareasIa = useCallback(async () => {
    if (confirmandoTareasIaRef.current) return;
    const seleccionadas = tareasSugeridasIa.filter((t) => t.seleccionada && t.titulo.trim());
    if (seleccionadas.length === 0) {
      setTareasSugeridasIa([]);
      return;
    }
    confirmandoTareasIaRef.current = true;
    try {
      const nowIso = new Date().toISOString();
      const mapaPrioridad: Record<TareaExtraidaIA['prioridad'], '01_P1_Alta' | '02_P2_Media' | '03_P3_Baja'> = {
        P1: '01_P1_Alta',
        P2: '02_P2_Media',
        P3: '03_P3_Baja',
        P4: '03_P3_Baja'
      };

      let nuevosEnlaces = [...enlacesEntidades];
      for (const t of seleccionadas) {
        const codigoTar = await generarCodigoCorrelativoSeguro(db.tareas, 'TAR', 3);
        const idTar = generateSafeUUID();
        await db.tareas.put({
          id: idTar,
          user_id: '00000000-0000-0000-0000-000000000001',
          codigo_legado: codigoTar,
          proyecto_id: '',
          proyecto_codigo: '',
          hito_id: '',
          hito_codigo: '',
          nombre_tarea_actividad: t.titulo.trim(),
          prioridad_eisenhower: mapaPrioridad[t.prioridad],
          estado_tarea: '02_Por_Hacer',
          horas_estimadas: 1,
          horas_reales: 0,
          fecha_programada: t.fecha_sugerida || '',
          notas_impedimentos: nota?.codigo_legado ? `Extraída desde ${nota.codigo_legado}` : 'Extraída desde Nota',
          version: 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
        nuevosEnlaces = fusionarEnlaceSinDuplicados(nuevosEnlaces, {
          tipo: 'TAREA',
          codigo: codigoTar,
          titulo: t.titulo.trim(),
          id_entidad: idTar
        });
      }

      setEnlacesEntidades(nuevosEnlaces);
      setTareasSugeridasIa([]);
      toastCobalt.exito(`${seleccionadas.length} tarea(s) creadas y vinculadas`);
      void syncManager.syncPendingRecords().catch(() => {});
    } finally {
      confirmandoTareasIaRef.current = false;
    }
  }, [tareasSugeridasIa, enlacesEntidades, nota?.codigo_legado]);

  const handleSeleccionarMencion = useCallback(
    (item: VinculoEntidad) => {
      if (!mencionActiva) return;
      const el = textareaRef.current;
      const cursorEnd = el ? el.selectionStart ?? contenidoMarkdown.length : contenidoMarkdown.length;
      const prefijo = contenidoMarkdown.slice(0, mencionActiva.startIndex);
      const sufijo = contenidoMarkdown.slice(cursorEnd);
      const insercion = `@${item.codigo} `;
      const nuevoTexto = `${prefijo}${insercion}${sufijo}`;
      setContenidoMarkdown(nuevoTexto);
      setEnlacesEntidades((prev) => fusionarEnlaceSinDuplicados(prev, item));
      setMencionActiva(null);
      setMencionIdx(0);
      setTimeout(() => {
        if (textareaRef.current) {
          const nuevaPos = prefijo.length + insercion.length;
          textareaRef.current.focus();
          textareaRef.current.setSelectionRange(nuevaPos, nuevaPos);
        }
      }, 0);
    },
    [mencionActiva, contenidoMarkdown]
  );

  const handleInsertarArrobaBoton = useCallback(() => {
    setModoPreview(false);
    const el = textareaRef.current;
    const pos = el ? el.selectionStart ?? contenidoMarkdown.length : contenidoMarkdown.length;
    const prefijo = contenidoMarkdown.slice(0, pos);
    const sufijo = contenidoMarkdown.slice(pos);
    const necesitaEspacio = prefijo.length > 0 && !/\s$/.test(prefijo);
    const insercion = `${necesitaEspacio ? ' ' : ''}@`;
    const nuevoTexto = `${prefijo}${insercion}${sufijo}`;
    const startIndex = prefijo.length + (necesitaEspacio ? 1 : 0);
    setContenidoMarkdown(nuevoTexto);
    setMencionActiva({ query: '', startIndex });
    setMencionIdx(0);
    setTimeout(() => {
      if (textareaRef.current) {
        const nuevaPos = prefijo.length + insercion.length;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(nuevaPos, nuevaPos);
      }
    }, 0);
  }, [contenidoMarkdown]);

  const renderTextoConMencionesPreview = useCallback((children: React.ReactNode): React.ReactNode => {
    return React.Children.map(children, (child) => {
      if (typeof child !== 'string') return child;
      const partes = child.split(new RegExp(`(${REGEX_MENCION_ENTIDAD.source})`, 'g'));
      if (partes.length === 1) return child;
      return partes.map((parte, idx) => {
        if (/^@(?:PROY|PRO|TAR|HIT|WP|ACT|MET|GAS|ING|IDE|NOT)-[A-Za-z0-9_-]+$/.test(parte)) {
          const cod = parte.slice(1).toUpperCase();
          const tipo = inferirTipoEntidadDesdeCodigo(cod);
          return (
            <button
              key={`${cod}-${idx}`}
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('pmo:abrir-entidad', { detail: { tipo, codigo: cod } })
                )
              }
              className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-300 font-mono text-xs no-underline cursor-pointer align-baseline"
            >
              {parte}
            </button>
          );
        }
        return parte;
      });
    });
  }, []);

  // Estado del portapapeles
  const [copiado, setCopiado] = useState(false);
  const copiadoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [confirmAccionDestructiva, setConfirmAccionDestructiva] = useState<string | null>(null);
  const confirmDestructivaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const solicitarConfirmacionDestructiva = useCallback((clave: string, accion: () => void) => {
    if (confirmAccionDestructiva !== clave) {
      setConfirmAccionDestructiva(clave);
      if (confirmDestructivaTimerRef.current) clearTimeout(confirmDestructivaTimerRef.current);
      confirmDestructivaTimerRef.current = setTimeout(() => {
        setConfirmAccionDestructiva(null);
        confirmDestructivaTimerRef.current = null;
      }, 4000);
      return;
    }
    if (confirmDestructivaTimerRef.current) {
      clearTimeout(confirmDestructivaTimerRef.current);
      confirmDestructivaTimerRef.current = null;
    }
    setConfirmAccionDestructiva(null);
    accion();
  }, [confirmAccionDestructiva]);

  useEffect(() => {
    return () => {
      if (copiadoTimerRef.current) {
        clearTimeout(copiadoTimerRef.current);
        copiadoTimerRef.current = null;
      }
      if (confirmDestructivaTimerRef.current) {
        clearTimeout(confirmDestructivaTimerRef.current);
        confirmDestructivaTimerRef.current = null;
      }
    };
  }, []);

  // Protección de borradores (isDirty sin JSON.stringify en cada tecla + confirmación inline Cobalt)
  const [snapshotInicialObj, setSnapshotInicialObj] = useState<SnapshotBorradorNota | null>(null);
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false);

  // Fase 3: Checklists táctiles, Plantillas 1-toque, Dictado continuo y Liquidez Wishlist
  const [ocultarCompletados, setOcultarCompletados] = useState(false);
  const [plantillasCustom, setPlantillasCustom] = useState<PlantillaNota[]>([]);
  const [dictadoDestino, setDictadoDestino] = useState<'MARKDOWN' | 'CHECKLIST'>('MARKDOWN');
  const dictadoBaseRef = useRef<{ textoBase: string; start: number; end: number } | null>(null);
  const ultimoDictadoChecklistRef = useRef<string>('');
  const [tcWishlist, setTcWishlist] = useState<TipoCambioConfig>(DEFAULT_TIPO_CAMBIO);

  // Lectura read-only de cuentas y movimientos para Referencia de Liquidez Wishlist
  const consultarFinanzasWishlist = isOpen && (mostrarWishlist || costoEstimado > 0);
  const cuentasLiquidez = useLiveQuery(
    async () => (consultarFinanzasWishlist ? await db.cuentas_financieras.toArray() : EMPTY_CUENTAS_LIQ),
    [consultarFinanzasWishlist],
    EMPTY_CUENTAS_LIQ
  ) ?? EMPTY_CUENTAS_LIQ;
  const gastosLiquidez = useLiveQuery(
    async () => (consultarFinanzasWishlist ? await db.gastos.toArray() : EMPTY_GASTOS_LIQ),
    [consultarFinanzasWishlist],
    EMPTY_GASTOS_LIQ
  ) ?? EMPTY_GASTOS_LIQ;
  const ingresosLiquidez = useLiveQuery(
    async () => (consultarFinanzasWishlist ? await db.ingresos.toArray() : EMPTY_INGRESOS_LIQ),
    [consultarFinanzasWishlist],
    EMPTY_INGRESOS_LIQ
  ) ?? EMPTY_INGRESOS_LIQ;
  const transferenciasLiquidez = useLiveQuery(
    async () => (consultarFinanzasWishlist ? await db.transferencias_financieras.toArray() : EMPTY_TRANSF_LIQ),
    [consultarFinanzasWishlist],
    EMPTY_TRANSF_LIQ
  ) ?? EMPTY_TRANSF_LIQ;
  const cuotasLiquidez = useLiveQuery(
    async () => (consultarFinanzasWishlist ? await db.cuotas.toArray() : EMPTY_CUOTAS_LIQ),
    [consultarFinanzasWishlist],
    EMPTY_CUOTAS_LIQ
  ) ?? EMPTY_CUOTAS_LIQ;

  useEffect(() => {
    if (!isOpen) return;
    let cancelado = false;
    void cargarPlantillasPersonalizadas().then((lista) => {
      if (!cancelado) setPlantillasCustom(lista);
    });
    void obtenerConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, DEFAULT_TIPO_CAMBIO).then((cfg) => {
      if (!cancelado && cfg) setTcWishlist(cfg);
    });
    return () => {
      cancelado = true;
    };
  }, [isOpen]);

  const referenciaLiquidez = useMemo(() => {
    if (!consultarFinanzasWishlist || costoEstimado <= 0) return null;
    return calcularReferenciaLiquidezWishlist({
      montoEstimado: costoEstimado,
      moneda,
      cuentas: cuentasLiquidez,
      gastos: gastosLiquidez,
      ingresos: ingresosLiquidez,
      transferencias: transferenciasLiquidez,
      cuotas: cuotasLiquidez,
      tcUsd: tcWishlist.usd,
      tcEur: tcWishlist.eur
    });
  }, [
    consultarFinanzasWishlist,
    costoEstimado,
    moneda,
    cuentasLiquidez,
    gastosLiquidez,
    ingresosLiquidez,
    transferenciasLiquidez,
    cuotasLiquidez,
    tcWishlist
  ]);

  const {
    isListening: estaDictando,
    isSupported: vozSoportada,
    interimTranscript,
    startListening,
    stopListening
  } = useSpeechRecognition({
    onTranscript: (texto, esFinal) => {
      if (dictadoDestino === 'CHECKLIST') {
        const limpio = texto.trim();
        if (!limpio) return;
        setNuevoItemTexto(limpio);
        if (esFinal && limpio !== ultimoDictadoChecklistRef.current) {
          ultimoDictadoChecklistRef.current = limpio;
          setChecklists((prev) => [
            ...prev,
            { id: generateSafeUUID(), texto: limpio, completado: false }
          ]);
          setNuevoItemTexto('');
          setMostrarChecklist(true);
        }
        return;
      }

      if (!dictadoBaseRef.current) {
        const el = textareaRef.current;
        const start = el ? el.selectionStart ?? contenidoMarkdown.length : contenidoMarkdown.length;
        const end = el ? el.selectionEnd ?? contenidoMarkdown.length : contenidoMarkdown.length;
        dictadoBaseRef.current = { textoBase: contenidoMarkdown, start, end };
      }
      const snap = dictadoBaseRef.current;
      const combinado = insertarDictadoEnPosicionCursor(snap.textoBase, snap.start, snap.end, texto);
      setContenidoMarkdown(combinado);
    },
    onError: (msg) => {
      dictadoBaseRef.current = null;
      toastCobalt.error(msg);
    }
  });

  useEffect(() => {
    if (!isOpen && estaDictando) {
      dictadoBaseRef.current = null;
      ultimoDictadoChecklistRef.current = '';
      stopListening();
    }
  }, [isOpen, estaDictando, stopListening]);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const handleToggleDictado = useCallback(
    (destino: 'MARKDOWN' | 'CHECKLIST') => {
      if (estaDictando) {
        stopListening();
        dictadoBaseRef.current = null;
        ultimoDictadoChecklistRef.current = '';
        return;
      }
      setDictadoDestino(destino);
      if (destino === 'MARKDOWN') {
        setModoPreview(false);
        const el = textareaRef.current;
        const start = el ? el.selectionStart ?? contenidoMarkdown.length : contenidoMarkdown.length;
        const end = el ? el.selectionEnd ?? contenidoMarkdown.length : contenidoMarkdown.length;
        dictadoBaseRef.current = { textoBase: contenidoMarkdown, start, end };
      } else {
        setMostrarChecklist(true);
        ultimoDictadoChecklistRef.current = '';
      }
      startListening();
    },
    [estaDictando, stopListening, startListening, contenidoMarkdown]
  );

  const handleAplicarPlantilla = useCallback((tpl: PlantillaNota) => {
    setTitulo(tpl.tituloSugerido);
    setContenidoMarkdown(tpl.contenidoMarkdown);
    if (tpl.checklistItems.length > 0) {
      setMostrarChecklist(true);
      setChecklists(
        tpl.checklistItems.map((texto) => ({
          id: generateSafeUUID(),
          texto,
          completado: false
        }))
      );
    } else {
      setChecklists([]);
      setMostrarChecklist(false);
    }
    toastCobalt.info(`Plantilla "${tpl.nombre}" aplicada`);
  }, []);

  const handleGuardarComoPlantilla = useCallback(async () => {
    const nombreBase = titulo.trim() || 'Plantilla personalizada';
    const actualizadas = await guardarPlantillaPersonalizada({
      nombre: nombreBase.slice(0, 36),
      tituloSugerido: nombreBase,
      contenidoMarkdown,
      checklistItems: checklists.map((c) => c.texto)
    });
    setPlantillasCustom(actualizadas);
    toastCobalt.exito(`Plantilla "${nombreBase.slice(0, 36)}" guardada`);
  }, [titulo, contenidoMarkdown, checklists]);

  // Estados de Menús Desplegables Cobalt
  const [menuCuadernoAbierto, setMenuCuadernoAbierto] = useState(false);
  const [menuColorAbierto, setMenuColorAbierto] = useState(false);
  const [menuMonedaAbierto, setMenuMonedaAbierto] = useState(false);
  const [menuPrioridadAbierto, setMenuPrioridadAbierto] = useState(false);
  const [busquedaCuaderno, setBusquedaCuaderno] = useState('');

  // Dropup de Etiquetas y Autocompletado
  const [tagInputEnfocado, setTagInputEnfocado] = useState(false);
  const [sugerenciaActivaIdx, setSugerenciaActivaIdx] = useState<number>(-1);

  const refDropdownCuaderno = useRef<HTMLDivElement>(null);
  const refDropdownColor = useRef<HTMLDivElement>(null);
  const refDropdownMoneda = useRef<HTMLDivElement>(null);
  const refDropdownPrioridad = useRef<HTMLDivElement>(null);
  const refDropupTags = useRef<HTMLDivElement>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);

  // Auto-ajuste de altura del Textarea (cero hueco entre texto y checklist)
  const ajustarAlturaTextarea = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(48, el.scrollHeight)}px`;
  };

  useEffect(() => {
    if (!modoPreview && isOpen) {
      ajustarAlturaTextarea();
    }
  }, [contenidoMarkdown, modoPreview, isOpen]);

  // Cierre de dropdowns al hacer clic fuera
  useEffect(() => {
    const handleClickFuera = (e: MouseEvent) => {
      const target = e.target as Node;
      if (refDropdownCuaderno.current && !refDropdownCuaderno.current.contains(target)) {
        setMenuCuadernoAbierto(false);
      }
      if (refDropdownColor.current && !refDropdownColor.current.contains(target)) {
        setMenuColorAbierto(false);
      }
      if (refDropdownMoneda.current && !refDropdownMoneda.current.contains(target)) {
        setMenuMonedaAbierto(false);
      }
      if (refDropdownPrioridad.current && !refDropdownPrioridad.current.contains(target)) {
        setMenuPrioridadAbierto(false);
      }
      if (refDropupTags.current && !refDropupTags.current.contains(target)) {
        setTagInputEnfocado(false);
      }
    };
    document.addEventListener('mousedown', handleClickFuera);
    return () => document.removeEventListener('mousedown', handleClickFuera);
  }, []);

  // Inicialización de Estados
  useEffect(() => {
    if (nota) {
      const initTitulo = nota.titulo || '';
      const initContenido = nota.contenido_markdown || '';
      const initBlock = nota.block_nombre || '';
      const initColor = nota.color_tema || 'default';
      const initFijada = Boolean(nota.es_fijada);
      const initEtiquetas = Array.isArray(nota.etiquetas) ? [...nota.etiquetas] : [];
      const initChecklists = nota.checklists_json || [];
      const initEnlaces = nota.enlaces_entidades_json || [];
      const initAdjuntos = Array.isArray(nota.adjuntos_drive_json) ? nota.adjuntos_drive_json : [];

      setTitulo(initTitulo);
      setContenidoMarkdown(initContenido);
      setBlockNombre(initBlock);
      setColorTema(initColor);
      setEsFijada(initFijada);
      setEtiquetasLista(initEtiquetas);
      setChecklists(initChecklists);
      setEnlacesEntidades(initEnlaces);
      setAdjuntos(initAdjuntos);

      const hayChecklists = initChecklists.length > 0;
      setMostrarChecklist(hayChecklists);

      let initMostrarWishlist = false;
      let initCosto = 0;
      let initMontoReal = 0;
      let initMoneda: 'PEN' | 'USD' = 'PEN';
      let initPrioridad: 'ALTA' | 'MEDIA' | 'BAJA' = 'MEDIA';
      let initUrl = '';
      let initTienda = '';

      if (nota.wishlist_json && typeof nota.wishlist_json === 'object') {
        initCosto = Number(nota.wishlist_json.costoEstimado || 0);
        initMostrarWishlist = initCosto > 0 || Boolean(nota.wishlist_json.urlReferencia) || Boolean(nota.wishlist_json.tienda);
        initMontoReal = Number(nota.wishlist_json.montoRealGastado || 0);
        initMoneda = nota.wishlist_json.moneda === 'USD' ? 'USD' : 'PEN';
        const prioRaw = nota.wishlist_json.prioridad;
        initPrioridad = prioRaw === 'ALTA' || prioRaw === 'BAJA' ? prioRaw : 'MEDIA';
        initUrl = nota.wishlist_json.urlReferencia || nota.wishlist_json.enlaceReferencia || '';
        initTienda = nota.wishlist_json.tienda || '';
        setMostrarWishlist(initMostrarWishlist);
        setCostoEstimado(initCosto);
        setMontoRealGastado(initMontoReal);
        setMoneda(initMoneda);
        setPrioridad(initPrioridad);
        setUrlReferencia(initUrl);
        setTienda(initTienda);
        setMostrarDetalleWishlist(Boolean(initUrl || initTienda));
      } else {
        setMostrarWishlist(false);
        setMostrarDetalleWishlist(false);
        setCostoEstimado(0);
        setMontoRealGastado(0);
        setMoneda('PEN');
        setPrioridad('MEDIA');
        setUrlReferencia('');
        setTienda('');
      }

      setSnapshotInicialObj({
        titulo: initTitulo,
        contenidoMarkdown: initContenido,
        blockNombre: initBlock,
        colorTema: initColor,
        esFijada: initFijada,
        etiquetasLista: initEtiquetas,
        checklists: initChecklists,
        mostrarWishlist: initMostrarWishlist,
        costoEstimado: initCosto,
        montoRealGastado: initMontoReal,
        moneda: initMoneda,
        prioridad: initPrioridad,
        urlReferencia: initUrl,
        tienda: initTienda,
        enlacesEntidades: initEnlaces,
        adjuntos: initAdjuntos
      });
    } else {
      const initBlock = initialBlock || '';
      setTitulo('');
      setContenidoMarkdown('');
      setBlockNombre(initBlock);
      setColorTema('default');
      setEsFijada(false);
      setEtiquetasLista([]);
      setChecklists([]);
      setEnlacesEntidades([]);
      setAdjuntos([]);
      setMostrarChecklist(false);
      setMostrarWishlist(false);
      setMostrarDetalleWishlist(false);
      setCostoEstimado(0);
      setMontoRealGastado(0);
      setMoneda('PEN');
      setPrioridad('MEDIA');
      setUrlReferencia('');
      setTienda('');

      setSnapshotInicialObj({
        titulo: '',
        contenidoMarkdown: '',
        blockNombre: initBlock,
        colorTema: 'default',
        esFijada: false,
        etiquetasLista: [],
        checklists: [],
        mostrarWishlist: false,
        costoEstimado: 0,
        montoRealGastado: 0,
        moneda: 'PEN',
        prioridad: 'MEDIA',
        urlReferencia: '',
        tienda: '',
        enlacesEntidades: [],
        adjuntos: []
      });
    }
    setIndiceLightbox(null);
    setMencionActiva(null);
    setMencionIdx(0);
    setBacklinksExpandido(false);
    setTareasSugeridasIa([]);
    setAccionIaActiva(null);
    setConfirmandoDescarte(false);
    setNuevoTagInput('');
    setNuevoItemTexto('');
    setEditingChecklistId(null);
    setModoPreview(false);
    setMenuCuadernoAbierto(false);
    setMenuColorAbierto(false);
    setMenuMonedaAbierto(false);
    setMenuPrioridadAbierto(false);
    setTagInputEnfocado(false);
    setSugerenciaActivaIdx(-1);
  }, [nota, isOpen, initialBlock]);

  const isDirty = useMemo(
    () =>
      !snapshotsBorradorSonIguales(snapshotInicialObj, {
        titulo,
        contenidoMarkdown,
        blockNombre,
        colorTema,
        esFijada,
        etiquetasLista,
        checklists,
        mostrarWishlist,
        costoEstimado,
        montoRealGastado,
        moneda,
        prioridad,
        urlReferencia,
        tienda,
        enlacesEntidades,
        adjuntos
      }),
    [
      snapshotInicialObj,
      titulo,
      contenidoMarkdown,
      blockNombre,
      colorTema,
      esFijada,
      etiquetasLista,
      checklists,
      mostrarWishlist,
      costoEstimado,
      montoRealGastado,
      moneda,
      prioridad,
      urlReferencia,
      tienda,
      enlacesEntidades,
      adjuntos
    ]
  );

  const handleSolicitarCierre = useCallback(() => {
    if (isDirty) {
      setConfirmandoDescarte(true);
      return;
    }
    setConfirmandoDescarte(false);
    onClose();
  }, [isDirty, onClose]);

  // Listener para ESC global con cierre LIFO estricto
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (modalVincularAbierto || indiceLightbox !== null) return;
        e.preventDefault();
        e.stopPropagation();

        // 1. Cerrar autocompletado @ si está abierto
        if (mencionActiva) {
          setMencionActiva(null);
          return;
        }

        // 2. Cerrar panel de tareas sugeridas IA si está visible
        if (tareasSugeridasIa.length > 0) {
          setTareasSugeridasIa([]);
          return;
        }

        // 3. Si hay algún dropdown Cobalt abierto, cerrar solo el dropdown
        if (menuCuadernoAbierto || menuColorAbierto || menuMonedaAbierto || menuPrioridadAbierto || tagInputEnfocado) {
          setMenuCuadernoAbierto(false);
          setMenuColorAbierto(false);
          setMenuMonedaAbierto(false);
          setMenuPrioridadAbierto(false);
          setTagInputEnfocado(false);
          setSugerenciaActivaIdx(-1);
          return;
        }

        if (confirmandoDescarte) {
          setConfirmandoDescarte(false);
          return;
        }

        handleSolicitarCierre();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    isOpen,
    modalVincularAbierto,
    indiceLightbox,
    mencionActiva,
    tareasSugeridasIa.length,
    confirmandoDescarte,
    handleSolicitarCierre,
    menuCuadernoAbierto,
    menuColorAbierto,
    menuMonedaAbierto,
    menuPrioridadAbierto,
    tagInputEnfocado
  ]);

  // Copiado omnicanal al portapapeles
  const handleCopiar = () => {
    const notaParaCopiar: Partial<NotaRecord> = {
      titulo,
      contenido_markdown: contenidoMarkdown,
      checklists_json: checklists,
      wishlist_json: mostrarWishlist
        ? {
            costoEstimado,
            montoRealGastado,
            moneda,
            prioridad,
            urlReferencia,
            tienda
          }
        : undefined,
      etiquetas: etiquetasLista
    };

    const texto = serializarNotaATextoPlano(notaParaCopiar);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(texto);
    }
    setCopiado(true);
    toastCobalt.exito('Nota copiada al portapapeles');
    if (copiadoTimerRef.current) clearTimeout(copiadoTimerRef.current);
    copiadoTimerRef.current = setTimeout(() => {
      setCopiado(false);
      copiadoTimerRef.current = null;
    }, 1500);
  };

  // Inserción de Formato Markdown en Textarea
  const insertarFormatoMarkdown = (tipo: 'bold' | 'italic' | 'code' | 'list') => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const textoActual = contenidoMarkdown;
    const seleccion = textoActual.substring(start, end);

    let reemplazo = '';
    let cursorOffset = 0;

    switch (tipo) {
      case 'bold':
        reemplazo = `**${seleccion || 'texto en negrita'}**`;
        cursorOffset = seleccion ? reemplazo.length : 2;
        break;
      case 'italic':
        reemplazo = `*${seleccion || 'texto en cursiva'}*`;
        cursorOffset = seleccion ? reemplazo.length : 1;
        break;
      case 'code':
        reemplazo = `\`${seleccion || 'código'}\``;
        cursorOffset = seleccion ? reemplazo.length : 1;
        break;
      case 'list':
        reemplazo = `\n- ${seleccion || 'elemento de lista'}`;
        cursorOffset = reemplazo.length;
        break;
    }

    const nuevoTexto = textoActual.substring(0, start) + reemplazo + textoActual.substring(end);
    setContenidoMarkdown(nuevoTexto);

    setTimeout(() => {
      textarea.focus();
      const nuevaPos = seleccion ? start + reemplazo.length : start + cursorOffset;
      textarea.setSelectionRange(nuevaPos, nuevaPos);
      ajustarAlturaTextarea();
    }, 0);
  };

  // Manejo de Checklist
  const handleAgregarChecklistItem = () => {
    if (!nuevoItemTexto.trim()) return;
    setChecklists((prev) => [
      ...prev,
      {
        id: generateSafeUUID(),
        texto: nuevoItemTexto.trim(),
        completado: false
      }
    ]);
    setNuevoItemTexto('');
    setTimeout(() => {
      nuevoItemInputRef.current?.focus();
    }, 0);
  };

  const handleToggleChecklistItem = (id: string) => {
    setChecklists((prev) =>
      prev.map((c) => (c.id === id ? { ...c, completado: !c.completado } : c))
    );
  };

  const handleEditarChecklistItem = (id: string, nuevoTexto: string) => {
    setChecklists((prev) =>
      prev.map((c) => (c.id === id ? { ...c, texto: nuevoTexto } : c))
    );
  };

  const handleEliminarChecklistItem = (id: string) => {
    setChecklists((prev) => prev.filter((c) => c.id !== id));
  };

  const handleMoverChecklistItem = (id: string, direccion: -1 | 1) => {
    setChecklists((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      const destino = idx + direccion;
      if (idx < 0 || destino < 0 || destino >= prev.length) return prev;
      const copia = [...prev];
      const [item] = copia.splice(idx, 1);
      copia.splice(destino, 0, item);
      return copia;
    });
  };

  const handleLimpiarChecklistCompletados = () => {
    setChecklists((prev) => prev.filter((c) => !c.completado));
  };

  // Manejo de Etiquetas y Autocompletado Cobalt
  const queryTagLimpia = nuevoTagInput.trim().toLowerCase().replace(/^#+/, '');

  const sugerenciasTags = useMemo(() => {
    return etiquetasDisponibles
      .filter((t) => {
        const tLower = t.toLowerCase();
        return (
          (!queryTagLimpia || tLower.includes(queryTagLimpia)) &&
          !etiquetasLista.map((x) => x.toLowerCase()).includes(tLower)
        );
      })
      .slice(0, 15);
  }, [etiquetasDisponibles, queryTagLimpia, etiquetasLista]);

  const handleSeleccionarEtiqueta = (tag: string) => {
    const limpia = tag.trim().toLowerCase().replace(/^#+/, '');
    if (limpia && !etiquetasLista.includes(limpia)) {
      setEtiquetasLista((prev) => [...prev, limpia]);
    }
    setNuevoTagInput('');
    setSugerenciaActivaIdx(-1);
    setTagInputEnfocado(false);
    tagInputRef.current?.focus();
  };

  const handleAgregarEtiqueta = () => {
    if (queryTagLimpia && !etiquetasLista.includes(queryTagLimpia)) {
      setEtiquetasLista((prev) => [...prev, queryTagLimpia]);
    }
    setNuevoTagInput('');
    setSugerenciaActivaIdx(-1);
  };

  const handleEliminarEtiqueta = (tag: string) => {
    setEtiquetasLista((prev) => prev.filter((t) => t !== tag));
  };

  const handleSeleccionarAdjunto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcesandoAdjunto(true);
    try {
      const procesado = await procesarArchivoAdjunto(file);
      const validacion = validarCapacidadAdjuntosNota(adjuntos, procesado.adjunto);
      if (!validacion.permitido) {
        toastCobalt.error(validacion.motivo || 'No se pudo adjuntar el archivo.');
        return;
      }
      setAdjuntos((prev) => [...prev, procesado.adjunto]);
      if (procesado.degradadoAMeta) {
        toastCobalt.info(`Archivo "${procesado.adjunto.nombre}" adjuntado como referencia local (> 450 KB).`);
      } else {
        toastCobalt.exito(`Adjunto "${procesado.adjunto.nombre}" agregado.`);
      }
    } catch {
      toastCobalt.error('No se pudo procesar el archivo adjunto.');
    } finally {
      setProcesandoAdjunto(false);
    }
  };

  const handleEliminarAdjunto = (adjuntoId: string) => {
    setAdjuntos((prev) => prev.filter((a) => a.id !== adjuntoId));
  };

  // Guardado Atómico Normalizado
  const handleGuardar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (guardandoNotaRef.current) return;
    if (!titulo.trim() && !contenidoMarkdown.trim() && checklists.length === 0 && adjuntos.length === 0) {
      onClose();
      return;
    }

    guardandoNotaRef.current = true;
    try {
      const blockAsignado = blockNombre.trim() || undefined;

      let wishlistPayload: WishlistMeta | undefined = undefined;
      if (mostrarWishlist && (costoEstimado > 0 || urlReferencia.trim() || tienda.trim())) {
        wishlistPayload = {
          costoEstimado,
          montoRealGastado,
          moneda,
          prioridad,
          comprado: montoRealGastado > 0 && montoRealGastado >= costoEstimado,
          urlReferencia: urlReferencia.trim() || undefined,
          tienda: tienda.trim() || undefined,
          estado: montoRealGastado >= costoEstimado && costoEstimado > 0 ? 'CONSEGUIDO' : 'DESEADO'
        };
      }

      if (nota) {
        await actualizarNota(nota.id, {
          titulo: titulo.trim() || 'Nota sin título',
          contenido_markdown: contenidoMarkdown,
          block_nombre: blockAsignado,
          color_tema: colorTema,
          es_fijada: esFijada,
          etiquetas: etiquetasLista,
          checklists_json: checklists,
          wishlist_json: wishlistPayload,
          adjuntos_drive_json: adjuntos,
          enlaces_entidades_json: enlacesEntidades,
          version: (nota.version || 1) + 1
        });
      } else {
        await crearNota({
          titulo: titulo.trim() || 'Nueva Nota',
          contenido_markdown: contenidoMarkdown,
          tipo_nota: 'MODULAR',
          block_nombre: blockAsignado,
          color_tema: colorTema,
          es_fijada: esFijada,
          checklists_json: checklists,
          wishlist_json: wishlistPayload,
          adjuntos_drive_json: adjuntos,
          enlaces_entidades_json: enlacesEntidades,
          etiquetas: etiquetasLista
        });
      }

      onClose();
    } finally {
      guardandoNotaRef.current = false;
    }
  };

  // Cuadernos filtrados para el selector Cobalt
  const cuadernosFiltrados = useMemo(() => {
    const lista = blocksDisponibles.filter(Boolean);
    if (!busquedaCuaderno.trim()) return lista;
    const q = busquedaCuaderno.toLowerCase().trim();
    return lista.filter((b) => b.toLowerCase().includes(q));
  }, [blocksDisponibles, busquedaCuaderno]);

  const colorAcentoHex = resolverHexTema(colorTema);
  const esColorPersonalizadoHex = HEX_COLOR_REGEX.test((colorTema || '').trim());
  const checklistsCompletados = checklists.filter((c) => c.completado).length;
  const pctChecklist = checklists.length > 0 ? Math.round((checklistsCompletados / checklists.length) * 100) : 0;

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={handleSolicitarCierre}
      permitirDragCerrar={false}
      mostrarManijaMovil={false}
      id="modal-editor-nota-backdrop"
      ariaLabel="Editor de Nota"
      backdropClassName="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm"
      cardClassName="portal-surface w-full max-w-4xl max-h-[92dvh] h-[90dvh] sm:h-auto sm:max-h-[88dvh] sm:min-h-[540px] rounded-t-3xl sm:rounded-2xl bg-[#0D1526]/95 border border-slate-800/80 shadow-cobalt-3 overflow-hidden flex flex-col"
      portalSiblings={
        <>
          {modalVincularAbierto && (
            <ModalVincularEntidades
              isOpen={modalVincularAbierto}
              onClose={() => setModalVincularAbierto(false)}
              enlacesActuales={enlacesEntidades}
              onGuardarEnlaces={(nuevos) => setEnlacesEntidades(nuevos)}
              notaId={nota?.id}
            />
          )}
          {indiceLightbox !== null && (
            <LightboxAdjuntoModal
              isOpen={indiceLightbox !== null}
              adjuntos={adjuntos}
              indiceInicial={indiceLightbox ?? 0}
              onClose={() => setIndiceLightbox(null)}
              onEliminar={handleEliminarAdjunto}
            />
          )}
        </>
      }
    >
      <div
        data-modal-notas-secundario="true"
        className="flex flex-col flex-1 min-h-0"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) {
            e.preventDefault();
            handleGuardar();
          }
        }}
      >
            {/* Franja superior fina de acento de tono (TONOS_16 + #HEX) */}
            <div
              className="h-1 w-full shrink-0 transition-colors duration-200"
              style={{ backgroundColor: colorAcentoHex }}
            />

            {/* Tirador táctil móvil */}
            <div className="w-12 h-1.5 bg-slate-700/80 rounded-full mx-auto my-2 sm:hidden flex-shrink-0" />

            {/* 1. CABECERA COMPACTA (.portal-surface) */}
            <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between bg-[#040711]/70 shrink-0 gap-2 select-none relative z-30">
              {/* Flanco Izquierdo: Pill Violeta de Código + Selector Cuaderno + Selector 16 Tonos/#HEX */}
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-mono tabular-nums text-[10.5px] font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
                  {nota?.codigo_legado || 'NUEVA NOTA'}
                </span>

                {/* SELECTOR DE CUADERNO COBALT */}
                <div className="relative shrink-0" ref={refDropdownCuaderno}>
                  <button
                    type="button"
                    onClick={() => setMenuCuadernoAbierto((prev) => !prev)}
                    className="h-7 px-2.5 rounded-lg bg-[#040711]/70 border border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-200 text-xs font-medium flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
                    title="Asignar cuaderno temático"
                  >
                    <BookOpen className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="max-w-[115px] sm:max-w-[160px] truncate">
                      {blockNombre || 'Sin Cuaderno'}
                    </span>
                    <ChevronDown className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  </button>

                  {menuCuadernoAbierto && (
                    <div className="fixed inset-x-4 bottom-4 md:absolute md:inset-x-auto md:bottom-auto md:top-[calc(100%+6px)] md:left-0 z-[220] md:w-64 max-w-[calc(100vw-32px)] p-2 rounded-xl bg-[#0D1526] border border-white/[0.08] shadow-cobalt-3 flex flex-col gap-1 motion-ios-popover">
                      <div className="p-1">
                        <input
                          type="text"
                          value={busquedaCuaderno}
                          onChange={(e) => setBusquedaCuaderno(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && busquedaCuaderno.trim()) {
                              e.preventDefault();
                              setBlockNombre(busquedaCuaderno.trim());
                              setBusquedaCuaderno('');
                              setMenuCuadernoAbierto(false);
                            }
                          }}
                          placeholder="Buscar o crear cuaderno..."
                          autoFocus
                          className="w-full bg-[#040711]/80 border border-slate-800/80 rounded-lg px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/50"
                        />
                      </div>

                      <div className="max-h-44 overflow-y-auto custom-scrollbar flex flex-col gap-0.5 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setBlockNombre('');
                            setMenuCuadernoAbierto(false);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                            !blockNombre
                              ? 'bg-sky-500/15 text-sky-200 border border-sky-500/30 font-semibold'
                              : 'text-slate-300 hover:bg-white/[0.05] hover:text-white border border-transparent'
                          }`}
                        >
                          <span className="italic text-slate-400">Sin Cuaderno (General)</span>
                          {!blockNombre && <Check className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />}
                        </button>

                        {cuadernosFiltrados.map((b) => {
                          const esActivo = blockNombre === b;
                          return (
                            <button
                              key={b}
                              type="button"
                              onClick={() => {
                                setBlockNombre(b);
                                setMenuCuadernoAbierto(false);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between transition-colors cursor-pointer ${
                                esActivo
                                  ? 'bg-sky-500/15 text-sky-200 border border-sky-500/30 font-semibold'
                                  : 'text-slate-300 hover:bg-white/[0.05] hover:text-white border border-transparent'
                              }`}
                            >
                              <span className="truncate">{b}</span>
                              {esActivo && <Check className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />}
                            </button>
                          );
                        })}

                        {busquedaCuaderno.trim() && !cuadernosFiltrados.includes(busquedaCuaderno.trim()) && (
                          <button
                            type="button"
                            onClick={() => {
                              setBlockNombre(busquedaCuaderno.trim());
                              setBusquedaCuaderno('');
                              setMenuCuadernoAbierto(false);
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg text-left text-xs text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 flex items-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Crear &quot;{busquedaCuaderno.trim()}&quot;</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* SELECTOR DE COLOR DE TEMA COBALT (16 Tonos + #HEX) */}
                <div className="relative shrink-0" ref={refDropdownColor}>
                  <button
                    type="button"
                    onClick={() => setMenuColorAbierto((prev) => !prev)}
                    className="h-7 px-2 rounded-lg bg-[#040711]/70 border border-slate-800/80 hover:border-sky-500/40 text-slate-300 flex items-center gap-1.5 transition-colors duration-150 cursor-pointer"
                    title="Tono y acento de tarjeta (16 tonos o #HEX)"
                    aria-label="Seleccionar tono de nota"
                  >
                    <span
                      className="w-3 h-3 rounded-full border border-white/20 shrink-0"
                      style={{ backgroundColor: colorAcentoHex }}
                    />
                    <Palette className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
                  </button>

                  {menuColorAbierto && (
                    <div className="fixed inset-x-4 bottom-4 md:absolute md:inset-x-auto md:bottom-auto md:top-[calc(100%+6px)] md:left-0 z-[220] md:w-60 max-w-[calc(100vw-32px)] p-2.5 rounded-xl bg-[#0D1526] border border-white/[0.08] shadow-cobalt-3 space-y-2.5 motion-ios-popover">
                      <div className="grid grid-cols-6 gap-1.5">
                        {PALETA_COLORES_CANONICA.map((col) => (
                          <button
                            key={col.id}
                            type="button"
                            onClick={() => {
                              setColorTema(col.id);
                              setMenuColorAbierto(false);
                            }}
                            className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform duration-150 cursor-pointer hover:scale-110 active:scale-95 ${col.dot} ${
                              colorTema === col.id
                                ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0B1221] scale-110'
                                : 'opacity-80 hover:opacity-100'
                            }`}
                            title={col.label}
                            aria-label={col.label}
                          >
                            {colorTema === col.id && (
                              <Check className="w-3 h-3 text-slate-950" strokeWidth={2.5} />
                            )}
                          </button>
                        ))}
                      </div>

                      <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
                        <label
                          htmlFor="input-color-hex-nota"
                          className="text-[10.5px] font-mono text-slate-400 uppercase tracking-wider"
                        >
                          Personalizado (#HEX)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id="input-color-hex-nota"
                            type="color"
                            value={colorAcentoHex.length === 7 ? colorAcentoHex : '#38bdf8'}
                            onChange={(e) => setColorTema(e.target.value)}
                            className="w-6 h-6 rounded border border-slate-700 bg-transparent cursor-pointer p-0"
                            title="Elegir color HEX personalizado"
                          />
                          {esColorPersonalizadoHex && (
                            <span className="text-[10px] font-mono tabular-nums text-sky-300">
                              {colorTema.toUpperCase()}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Flanco Derecho: Botones Ghost Uniformes (Copiar + Fijar + Cerrar) */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleCopiar}
                  className="w-7 h-7 rounded-lg text-slate-400 hover:text-sky-300 bg-transparent hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08] flex items-center justify-center transition cursor-pointer"
                  title="Copiar texto plano al portapapeles"
                  aria-label="Copiar texto plano"
                >
                  {copiado ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                  ) : (
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setEsFijada(!esFijada)}
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center transition cursor-pointer ${
                    esFijada
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : 'text-slate-400 hover:text-amber-300 bg-transparent hover:bg-white/[0.06] border-transparent hover:border-white/[0.08]'
                  }`}
                  title={esFijada ? 'Desfijar de la cabecera' : 'Fijar arriba'}
                  aria-label={esFijada ? 'Desfijar nota' : 'Fijar nota'}
                >
                  <Pin className={`w-3.5 h-3.5 ${esFijada ? 'fill-amber-400 rotate-45' : ''}`} strokeWidth={1.75} />
                </button>

                <button
                  type="button"
                  onClick={handleSolicitarCierre}
                  className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-100 bg-transparent hover:bg-white/[0.06] border border-transparent hover:border-white/[0.08] flex items-center justify-center transition cursor-pointer"
                  title="Cerrar modal (Esc)"
                  aria-label="Cerrar modal"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            {/* FORMULARIO EDITORIAL CONTINUO */}
            <form onSubmit={handleGuardar} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {confirmandoDescarte && (
                <div
                  role="alertdialog"
                  aria-label="Confirmar descarte de borrador"
                  className="px-5 py-2.5 bg-amber-500/10 border-b border-amber-500/30 flex flex-wrap items-center justify-between gap-2 shrink-0"
                >
                  <span className="text-xs font-medium text-amber-200">
                    Tienes cambios sin guardar. ¿Descartar borrador?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmandoDescarte(false)}
                      className="h-7 px-2.5 rounded-lg text-xs font-medium text-slate-200 bg-slate-800/80 hover:bg-slate-700/80 border border-slate-700/60 transition cursor-pointer"
                    >
                      Seguir editando
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmandoDescarte(false);
                        onClose();
                      }}
                      className="h-7 px-2.5 rounded-lg text-xs font-semibold text-rose-200 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 transition cursor-pointer"
                    >
                      Descartar
                    </button>
                  </div>
                </div>
              )}
              {/* 2. TÍTULO SPOTLIGHT */}
              <div className="px-5 pt-3.5 pb-1.5 shrink-0">
                <input
                  type="text"
                  value={titulo}
                  onChange={(e) => setTitulo(e.target.value)}
                  placeholder="Título de la nota..."
                  className="w-full bg-transparent text-lg sm:text-xl font-bold text-slate-100 placeholder:text-slate-600 outline-none transition-colors border-none p-0 focus:ring-0 leading-tight"
                />
              </div>

              {/* 3. MICRO-BARRA EDITORIAL Y SWITCHER SEGMENTADO DE MODOS */}
              <div className="min-h-[38px] border-y border-white/[0.06] flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-4 py-1 select-none shrink-0 bg-[#040711]/50">
                {/* Herramientas de Formato Rápido Markdown */}
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('bold')}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition cursor-pointer"
                    title="Negrita (**texto**)"
                    aria-label="Negrita"
                  >
                    <Bold className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('italic')}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition cursor-pointer"
                    title="Cursiva (*texto*)"
                    aria-label="Cursiva"
                  >
                    <Italic className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('code')}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition cursor-pointer"
                    title="Código en línea (`código`)"
                    aria-label="Código"
                  >
                    <Code className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('list')}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition cursor-pointer"
                    title="Lista con viñetas (- ítem)"
                    aria-label="Lista"
                  >
                    <List className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>

                  <button
                    type="button"
                    onClick={handleInsertarArrobaBoton}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center transition cursor-pointer"
                    title="Mencionar y vincular entidad (@)"
                    aria-label="Mencionar entidad con arroba"
                  >
                    <AtSign className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>

                  {vozSoportada && (
                    <button
                      type="button"
                      id="btn-dictado-voz-editor"
                      onClick={() => handleToggleDictado('MARKDOWN')}
                      className={`h-7 px-2 rounded-lg text-[11px] font-medium flex items-center gap-1 transition cursor-pointer border ${
                        estaDictando && dictadoDestino === 'MARKDOWN'
                          ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                          : 'text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] border-transparent'
                      }`}
                      title={
                        estaDictando && dictadoDestino === 'MARKDOWN'
                          ? 'Detener dictado continuo'
                          : 'Dictado por voz continuo en posición del cursor'
                      }
                      aria-label="Dictado por voz"
                    >
                      {estaDictando && dictadoDestino === 'MARKDOWN' ? (
                        <>
                          <Square className="w-3 h-3 fill-rose-400 text-rose-400" strokeWidth={1.75} />
                          <span className="hidden sm:inline">Detener</span>
                        </>
                      ) : (
                        <>
                          <Mic className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span className="hidden sm:inline">Dictar</span>
                        </>
                      )}
                    </button>
                  )}

                  <input
                    ref={inputCamaraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleSeleccionarAdjunto(e)}
                    className="hidden"
                  />
                  <input
                    ref={inputArchivoRef}
                    type="file"
                    onChange={(e) => void handleSeleccionarAdjunto(e)}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={procesandoAdjunto}
                    onClick={() => inputCamaraRef.current?.click()}
                    className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] disabled:opacity-40 flex items-center justify-center transition cursor-pointer"
                    title="Tomar foto o adjuntar imagen"
                    aria-label="Adjuntar foto con cámara"
                  >
                    <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    disabled={procesandoAdjunto}
                    onClick={() => inputArchivoRef.current?.click()}
                    className="min-h-[40px] min-w-[40px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] disabled:opacity-40 flex items-center justify-center transition cursor-pointer"
                    title="Adjuntar archivo"
                    aria-label="Adjuntar archivo"
                  >
                    <Paperclip className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>

                  {(titulo.trim() || contenidoMarkdown.trim() || checklists.length > 0) && (
                    <button
                      type="button"
                      onClick={() => void handleGuardarComoPlantilla()}
                      className="h-7 px-2 rounded-lg text-[11px] font-medium text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center gap-1 transition cursor-pointer"
                      title="Guardar estructura actual como plantilla reutilizable"
                      aria-label="Guardar como plantilla"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" strokeWidth={1.75} />
                      <span className="hidden md:inline">Plantilla</span>
                    </button>
                  )}
                </div>

                {/* Carril Segmentado Cobalt de Modos y Módulos */}
                <div className="bg-white/[0.03] border border-white/[0.06] p-0.5 rounded-xl inline-flex items-center gap-0.5">
                  {/* Toggle Vista Previa / Editor Texto */}
                  <button
                    type="button"
                    onClick={() => setModoPreview((prev) => !prev)}
                    aria-label={modoPreview ? 'Volver al editor' : 'Vista previa Markdown'}
                    className={`min-h-[36px] sm:min-h-0 sm:h-6 px-2.5 sm:px-2 rounded-lg text-[11px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer inline-flex items-center gap-1 border ${
                      modoPreview
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border-transparent'
                    }`}
                    title={modoPreview ? 'Volver al editor' : 'Ver Markdown formateado'}
                  >
                    {modoPreview ? (
                      <Edit3 className="w-3.5 h-3.5 text-sky-300" strokeWidth={1.75} />
                    ) : (
                      <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                    )}
                    <span className="hidden sm:inline">{modoPreview ? 'Editar' : 'Preview'}</span>
                  </button>

                  {/* Toggle Checklist */}
                  <button
                    type="button"
                    onClick={() => {
                      setMostrarChecklist((prev) => {
                        const next = !prev;
                        if (next) {
                          setTimeout(() => nuevoItemInputRef.current?.focus(), 50);
                        }
                        return next;
                      });
                    }}
                    className={`h-6 px-2 rounded-lg text-[11px] font-medium transition cursor-pointer inline-flex items-center gap-1 border ${
                      mostrarChecklist || checklists.length > 0
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border-transparent'
                    }`}
                    title="Alternar bloque de tareas y pasos interactivos"
                  >
                    <CheckSquare className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Checklist</span>
                    {checklists.length > 0 && (
                      <span className="font-mono tabular-nums text-[10px] opacity-90">
                        {checklistsCompletados}/{checklists.length}
                      </span>
                    )}
                  </button>

                  {/* Toggle Wishlist */}
                  <button
                    type="button"
                    onClick={() => setMostrarWishlist((prev) => !prev)}
                    className={`h-6 px-2 rounded-lg text-[11px] font-medium transition cursor-pointer inline-flex items-center gap-1 border ${
                      mostrarWishlist || costoEstimado > 0
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border-transparent'
                    }`}
                    title="Alternar módulo de deseos, compras y presupuesto"
                  >
                    <DollarSign className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Wishlist</span>
                    {costoEstimado > 0 && (
                      <span className="font-mono tabular-nums text-[10px] opacity-90">
                        {moneda === 'USD' ? '$' : 'S/'}
                        {costoEstimado.toFixed(0)}
                      </span>
                    )}
                  </button>

                  {/* Toggle Vínculos Polimórficos */}
                  <button
                    type="button"
                    onClick={() => setModalVincularAbierto(true)}
                    className={`h-6 px-2 rounded-lg text-[11px] font-medium transition cursor-pointer inline-flex items-center gap-1 border ${
                      enlacesEntidades.length > 0
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/30'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04] border-transparent'
                    }`}
                    title="Gestionar vínculos a proyectos, tareas y gastos"
                  >
                    <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span className="hidden sm:inline">Vínculos</span>
                    {enlacesEntidades.length > 0 && (
                      <span className="font-mono tabular-nums text-[10px] opacity-90">
                        {enlacesEntidades.length}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* 4. LIENZO DE EDICIÓN CON SUB-CAJAS PROFUNDAS */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 py-3 space-y-3 custom-scrollbar">
                {/* Franja discreta de Plantillas de 1 Toque en notas nuevas vacías */}
                {!nota && !titulo.trim() && !contenidoMarkdown.trim() && checklists.length === 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-mono uppercase tracking-wider text-slate-500 shrink-0 mr-1">
                      <Sparkles className="w-3 h-3 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      <span>Plantillas:</span>
                    </span>
                    {[...PLANTILLAS_NOTAS_BASE, ...plantillasCustom].map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => handleAplicarPlantilla(tpl)}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/80 hover:border-sky-500/40 text-[11px] font-medium text-slate-300 hover:text-sky-200 whitespace-nowrap transition cursor-pointer shrink-0"
                      >
                        {tpl.nombre}
                      </button>
                    ))}
                  </div>
                )}

                {/* Indicador vivo de transcripción parcial durante dictado */}
                {estaDictando && (
                  <div className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse shrink-0" />
                      <span className="text-rose-200 font-medium shrink-0">
                        {dictadoDestino === 'CHECKLIST' ? 'Dictando ítem...' : 'Dictando...'}
                      </span>
                      {interimTranscript && (
                        <span className="text-slate-300 truncate italic">{interimTranscript}</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleDictado(dictadoDestino)}
                      className="text-[11px] font-semibold text-rose-200 hover:text-white px-2 py-0.5 rounded bg-rose-500/20 cursor-pointer shrink-0"
                    >
                      Detener
                    </button>
                  </div>
                )}

                {/* Vínculos Polimórficos (si existen) */}
                {enlacesEntidades.length > 0 && (
                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider inline-flex items-center gap-1 mr-1">
                      <Link2 className="w-3 h-3 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      <span>Vinculado:</span>
                    </span>
                    {enlacesEntidades.map((v) => (
                      <span
                        key={v.codigo}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums bg-[#040711]/70 text-sky-300 border border-slate-800/80"
                      >
                        <span>{v.codigo}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEnlacesEntidades(enlacesEntidades.filter((e) => e.codigo !== v.codigo))
                          }
                          className="text-slate-500 hover:text-rose-400 transition cursor-pointer ml-0.5"
                          title={`Quitar vínculo con ${v.codigo}`}
                          aria-label={`Quitar vínculo ${v.codigo}`}
                        >
                          <X className="w-3 h-3" strokeWidth={1.75} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Barra discreta de Acciones IA 1-Toque */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-mono uppercase tracking-wider text-slate-500 shrink-0 mr-0.5">
                    <Sparkles className="w-3 h-3 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                    <span>IA:</span>
                  </span>
                  <button
                    type="button"
                    disabled={iaStatus === 'streaming'}
                    onClick={() => handleEjecutarAccionIa('resumir_nota')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/80 hover:border-sky-500/40 disabled:opacity-40 text-[11px] font-medium text-slate-300 hover:text-sky-200 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer shrink-0"
                  >
                    {iaStatus === 'streaming' && accionIaActiva === 'resumir_nota' ? (
                      <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    ) : (
                      <Sparkles className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                    )}
                    <span>Resumir</span>
                  </button>
                  <button
                    type="button"
                    disabled={iaStatus === 'streaming'}
                    onClick={() => handleEjecutarAccionIa('nota_a_checklist')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/80 hover:border-sky-500/40 disabled:opacity-40 text-[11px] font-medium text-slate-300 hover:text-sky-200 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer shrink-0"
                  >
                    {iaStatus === 'streaming' && accionIaActiva === 'nota_a_checklist' ? (
                      <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    ) : (
                      <CheckSquare className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                    )}
                    <span>A Checklist</span>
                  </button>
                  <button
                    type="button"
                    disabled={iaStatus === 'streaming'}
                    onClick={() => handleEjecutarAccionIa('extraer_tareas_nota')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/80 hover:border-sky-500/40 disabled:opacity-40 text-[11px] font-medium text-slate-300 hover:text-sky-200 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer shrink-0"
                  >
                    {iaStatus === 'streaming' && accionIaActiva === 'extraer_tareas_nota' ? (
                      <Loader2 className="w-3 h-3 animate-spin text-sky-400" />
                    ) : (
                      <ListTodo className="w-3 h-3 text-indigo-400" strokeWidth={1.75} />
                    )}
                    <span>Extraer Tareas</span>
                  </button>
                </div>

                {/* Mini-lista inline confirmable de Tareas Extraídas por IA */}
                {tareasSugeridasIa.length > 0 && (
                  <div className="bg-sky-950/25 border border-sky-500/35 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5">
                        <ListTodo className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                        <span>Tareas sugeridas por IA ({tareasSugeridasIa.filter((t) => t.seleccionada).length})</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setTareasSugeridasIa([])}
                        className="text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
                        aria-label="Cerrar sugerencias IA"
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="space-y-1">
                      {tareasSugeridasIa.map((t, idx) => (
                        <label
                          key={`${t.titulo}-${idx}`}
                          className="flex items-center gap-2 text-xs text-slate-200 py-1 px-1.5 rounded-lg hover:bg-white/[0.04] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={t.seleccionada}
                            onChange={(e) =>
                              setTareasSugeridasIa((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, seleccionada: e.target.checked } : item
                                )
                              )
                            }
                            className="rounded border-slate-600 bg-slate-900 text-sky-500"
                          />
                          <span className="flex-1 truncate">{t.titulo}</span>
                          <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-slate-900/80 text-sky-300 border border-slate-700/70">
                            {t.prioridad}
                          </span>
                        </label>
                      ))}
                    </div>
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setTareasSugeridasIa([])}
                        className="h-8 px-3 rounded-lg text-xs text-slate-300 bg-slate-800/70 hover:bg-slate-700/70 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleConfirmarTareasIa()}
                        className="h-8 px-3.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                      >
                        Crear y vincular
                      </button>
                    </div>
                  </div>
                )}

                {/* Sub-Caja de Texto / Markdown Auto-ajustable */}
                <div className="relative bg-[#040711]/60 border border-slate-800/80 focus-within:border-sky-500/40 rounded-xl p-3.5 transition-colors">
                  {!modoPreview ? (
                    <>
                      <textarea
                        ref={textareaRef}
                        value={contenidoMarkdown}
                        onChange={(e) => {
                          const val = e.target.value;
                          setContenidoMarkdown(val);
                          ajustarAlturaTextarea();
                          const det = detectarQueryMencionEnCursor(val, e.target.selectionStart ?? val.length);
                          if (det.activo) {
                            setMencionActiva({ query: det.query, startIndex: det.startIndex });
                            setMencionIdx(0);
                          } else {
                            setMencionActiva(null);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (mencionActiva && sugerenciasMenciones.length > 0) {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setMencionIdx((prev) => (prev + 1) % sugerenciasMenciones.length);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setMencionIdx((prev) => (prev - 1 + sugerenciasMenciones.length) % sugerenciasMenciones.length);
                            } else if (e.key === 'Enter' || e.key === 'Tab') {
                              e.preventDefault();
                              handleSeleccionarMencion(sugerenciasMenciones[mencionIdx] || sugerenciasMenciones[0]);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              setMencionActiva(null);
                            }
                          }
                        }}
                        placeholder="Redacta en Markdown... usa @ para mencionar proyectos, tareas, notas, hábitos o finanzas..."
                        className="w-full bg-transparent border-0 outline-none resize-none text-sm text-slate-200 placeholder:text-slate-600 leading-relaxed min-h-[110px] overflow-hidden focus:ring-0 p-0 font-sans"
                      />

                      {mencionActiva && (
                        <div
                          id="popover-autocompletado-menciones"
                          className="fixed inset-x-4 bottom-20 md:absolute md:inset-x-3 md:bottom-auto md:top-full md:mt-1.5 z-[240] max-h-56 overflow-y-auto custom-scrollbar rounded-xl bg-[#0D1526] border border-sky-500/35 shadow-cobalt-3 p-1.5 space-y-0.5"
                        >
                          <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center justify-between">
                            <span>Vincular entidad (@{mencionActiva.query})</span>
                            <button
                              type="button"
                              onClick={() => setMencionActiva(null)}
                              className="text-slate-400 hover:text-slate-200 cursor-pointer"
                              aria-label="Cerrar menú de menciones"
                            >
                              <X className="w-3 h-3" strokeWidth={1.75} />
                            </button>
                          </div>
                          {sugerenciasMenciones.length === 0 ? (
                            <div className="px-2.5 py-2 text-xs text-slate-500">
                              Sin entidades coincidentes.
                            </div>
                          ) : (
                            sugerenciasMenciones.map((item, idx) => (
                              <button
                                key={`${item.tipo}-${item.codigo}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSeleccionarMencion(item);
                                }}
                                className={`w-full min-h-[36px] px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                  idx === mencionIdx
                                    ? 'bg-sky-500/20 text-sky-100 border border-sky-500/35'
                                    : 'text-slate-300 hover:bg-white/[0.06] border border-transparent'
                                }`}
                              >
                                <span className="truncate font-medium">{item.titulo}</span>
                                <span className="font-mono tabular-nums text-[10.5px] px-1.5 py-0.5 rounded bg-slate-900/80 text-sky-300 border border-slate-800 shrink-0">
                                  @{item.codigo}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="min-h-[110px] max-h-[320px] overflow-y-auto prose prose-invert prose-sky max-w-none text-sm leading-relaxed custom-scrollbar">
                      {contenidoMarkdown ? (
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          rehypePlugins={[rehypeSanitize]}
                          components={{
                            a: ({ href, children }) => {
                              const safeHref = sanitizarUrlExterna(href || '');
                              if (!safeHref) {
                                return <span className="text-slate-400 underline decoration-dotted">{children}</span>;
                              }
                              return (
                                <a
                                  href={safeHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-400 hover:text-sky-300 underline"
                                >
                                  {children}
                                </a>
                              );
                            },
                            p: ({ children }) => <p>{renderTextoConMencionesPreview(children)}</p>,
                            li: ({ children }) => <li>{renderTextoConMencionesPreview(children)}</li>
                          }}
                        >
                          {contenidoMarkdown}
                        </ReactMarkdown>
                      ) : (
                        <span className="text-slate-500 italic text-xs">
                          No hay contenido Markdown para previsualizar.
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Tira de Miniaturas / Adjuntos de la Nota */}
                {adjuntos.length > 0 && (
                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                      <span className="font-sans font-semibold text-slate-300 inline-flex items-center gap-1.5">
                        <Paperclip className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Adjuntos</span>
                      </span>
                      <span>{adjuntos.length}/4</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {adjuntos.map((adj, idx) => {
                        const esImg = esImagenAdjunto(adj);
                        return (
                          <div
                            key={adj.id}
                            className="relative group/adj shrink-0"
                          >
                            {esImg ? (
                              <button
                                type="button"
                                onClick={() => setIndiceLightbox(idx)}
                                className="block w-16 h-16 rounded-lg overflow-hidden border border-slate-700/70 hover:border-sky-400/60 transition cursor-pointer"
                                title={`Ver ${adj.nombre}`}
                              >
                                <img
                                  src={adj.url}
                                  alt={adj.nombre}
                                  className="w-full h-full object-cover"
                                />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setIndiceLightbox(idx)}
                                className="h-12 max-w-[180px] px-2.5 rounded-lg bg-[#0D1526] border border-slate-800/80 hover:border-sky-500/40 text-xs text-slate-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                                title={`Abrir ${adj.nombre}`}
                              >
                                <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                                <span className="truncate">{adj.nombre}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                solicitarConfirmacionDestructiva(`adj:${adj.id}`, () => handleEliminarAdjunto(adj.id))
                              }
                              className={`absolute -top-2 -right-2 min-h-[28px] min-w-[28px] px-1 rounded-full border flex items-center justify-center shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 cursor-pointer transition ${
                                confirmAccionDestructiva === `adj:${adj.id}`
                                  ? 'bg-rose-600 border-rose-400 text-white text-[10px] font-bold'
                                  : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-rose-300 hover:border-rose-500/50'
                              }`}
                              title={confirmAccionDestructiva === `adj:${adj.id}` ? 'Confirmar eliminación' : `Quitar ${adj.nombre}`}
                              aria-label={confirmAccionDestructiva === `adj:${adj.id}` ? `Confirmar quitar ${adj.nombre}` : `Quitar ${adj.nombre}`}
                            >
                              {confirmAccionDestructiva === `adj:${adj.id}` ? (
                                <span>OK</span>
                              ) : (
                                <X className="w-3 h-3" strokeWidth={2} />
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sub-Caja de Checklist Interactivo */}
                <AnimatePresence>
                  {(mostrarChecklist || checklists.length > 0) && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.14 }}
                      className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                        <span className="font-sans font-semibold text-slate-300 inline-flex items-center gap-1.5">
                          <CheckSquare className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                          <span>Checklist</span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-400 font-normal">
                            {checklistsCompletados}/{checklists.length} · <strong className="text-emerald-400">{pctChecklist}%</strong>
                          </span>
                        </span>
                        <div className="flex items-center gap-1.5 font-sans">
                          {checklistsCompletados > 0 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setOcultarCompletados((prev) => !prev)}
                                className="h-7 px-2 rounded-lg text-[11px] text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] inline-flex items-center gap-1 transition cursor-pointer"
                                title={ocultarCompletados ? 'Mostrar ítems completados' : 'Ocultar ítems completados'}
                              >
                                {ocultarCompletados ? (
                                  <Eye className="w-3 h-3" strokeWidth={1.75} />
                                ) : (
                                  <EyeOff className="w-3 h-3" strokeWidth={1.75} />
                                )}
                                <span>{ocultarCompletados ? 'Mostrar hechos' : 'Ocultar hechos'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  solicitarConfirmacionDestructiva(
                                    'checklist-completados',
                                    handleLimpiarChecklistCompletados
                                  )
                                }
                                className={`min-h-[36px] sm:min-h-0 sm:h-7 px-2 rounded-lg text-[11px] inline-flex items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer ${
                                  confirmAccionDestructiva === 'checklist-completados'
                                    ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40 font-semibold'
                                    : 'text-slate-400 hover:text-rose-300 hover:bg-rose-500/10'
                                }`}
                                title="Eliminar todos los ítems completados"
                              >
                                <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                                <span>
                                  {confirmAccionDestructiva === 'checklist-completados'
                                    ? '¿Confirmar limpieza?'
                                    : 'Limpiar completados'}
                                </span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {checklists.length > 0 && (
                        <div className="w-full h-1.5 bg-slate-800/60 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-400 rounded-full transition-[width] duration-300 ease-out"
                            style={{ width: `${pctChecklist}%` }}
                          />
                        </div>
                      )}

                      {/* Lista de Ítems (100% táctil sin doble clic) */}
                      <div className="space-y-0.5">
                        {checklists
                          .filter((chk) => !ocultarCompletados || !chk.completado)
                          .map((chk) => {
                            const idxReal = checklists.findIndex((c) => c.id === chk.id);
                            return (
                              <div
                                key={chk.id}
                                className="flex items-center justify-between gap-1.5 py-0.5 px-1 rounded-lg group/item hover:bg-slate-900/60 transition-colors"
                              >
                                <div className="flex items-center gap-2 flex-1 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleChecklistItem(chk.id)}
                                    className="min-h-[40px] min-w-[36px] md:min-h-[28px] md:min-w-[28px] flex items-center justify-center shrink-0 cursor-pointer focus:outline-none"
                                    title={chk.completado ? 'Marcar pendiente' : 'Marcar completado'}
                                  >
                                    {chk.completado ? (
                                      <CheckSquare className="w-4 h-4 md:w-3.5 md:h-3.5 text-emerald-400 fill-emerald-500/20" strokeWidth={1.75} />
                                    ) : (
                                      <Square className="w-4 h-4 md:w-3.5 md:h-3.5 text-slate-500 hover:text-slate-300" strokeWidth={1.75} />
                                    )}
                                  </button>

                                  {editingChecklistId === chk.id ? (
                                    <input
                                      type="text"
                                      value={chk.texto}
                                      autoFocus
                                      onChange={(e) => handleEditarChecklistItem(chk.id, e.target.value)}
                                      onBlur={() => setEditingChecklistId(null)}
                                      onKeyDown={(e) => {
                                        e.stopPropagation();
                                        if (e.key === 'Enter' || e.key === 'Escape') {
                                          e.preventDefault();
                                          setEditingChecklistId(null);
                                        }
                                      }}
                                      className="flex-1 min-h-[36px] md:min-h-[26px] bg-[#0D1526] border border-sky-500/50 rounded-md px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setEditingChecklistId(chk.id)}
                                      title="Tocar para editar paso"
                                      className={`min-h-[40px] md:min-h-[28px] text-left text-xs cursor-text truncate flex-1 leading-snug flex items-center ${
                                        chk.completado ? 'line-through text-slate-500' : 'text-slate-200 hover:text-sky-200'
                                      }`}
                                    >
                                      <span className="truncate">{chk.texto}</span>
                                    </button>
                                  )}
                                </div>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={idxReal <= 0}
                                    onClick={() => handleMoverChecklistItem(chk.id, -1)}
                                    className="min-h-[36px] min-w-[30px] md:min-h-[24px] md:min-w-[24px] flex items-center justify-center text-slate-500 hover:text-sky-300 disabled:opacity-25 rounded transition cursor-pointer"
                                    title="Subir ítem"
                                    aria-label="Subir ítem"
                                  >
                                    <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idxReal >= checklists.length - 1}
                                    onClick={() => handleMoverChecklistItem(chk.id, 1)}
                                    className="min-h-[36px] min-w-[30px] md:min-h-[24px] md:min-w-[24px] flex items-center justify-center text-slate-500 hover:text-sky-300 disabled:opacity-25 rounded transition cursor-pointer"
                                    title="Bajar ítem"
                                    aria-label="Bajar ítem"
                                  >
                                    <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEliminarChecklistItem(chk.id)}
                                    className="min-h-[36px] min-w-[32px] md:min-h-[24px] md:min-w-[24px] flex items-center justify-center text-slate-500 hover:text-rose-400 rounded transition cursor-pointer"
                                    title="Eliminar paso"
                                    aria-label="Eliminar paso"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>

                      {/* Input de agregar ítem + dictado de ítem */}
                      <div className="flex items-center gap-2 pt-1 border-t border-slate-800/70">
                        <Plus className="w-3.5 h-3.5 text-slate-500 shrink-0 ml-1" strokeWidth={1.75} aria-hidden="true" />
                        <input
                          ref={nuevoItemInputRef}
                          type="text"
                          value={nuevoItemTexto}
                          onChange={(e) => setNuevoItemTexto(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAgregarChecklistItem();
                            }
                          }}
                          placeholder="Agregar paso... (Enter)"
                          className="flex-1 min-h-[36px] md:min-h-[26px] bg-transparent border-0 outline-none text-base sm:text-xs text-slate-200 placeholder:text-slate-400 focus:ring-0 py-0.5 font-sans"
                        />

                  {vozSoportada && (
                          <button
                            type="button"
                            onClick={() => handleToggleDictado('CHECKLIST')}
                            className={`h-8 px-2 rounded-lg text-[11px] inline-flex items-center gap-1 transition cursor-pointer border ${
                              estaDictando && dictadoDestino === 'CHECKLIST'
                                ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                                : 'text-slate-400 hover:text-sky-300 border-transparent hover:bg-white/[0.06]'
                            }`}
                            title="Dictar ítems directamente al checklist"
                            aria-label="Dictar ítem de checklist"
                          >
                            <Mic className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span className="hidden sm:inline">
                              {estaDictando && dictadoDestino === 'CHECKLIST' ? 'Escuchando' : 'Dictar ítem'}
                            </span>
                          </button>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Sub-Caja de Wishlist & Presupuesto */}
                <AnimatePresence>
                  {(mostrarWishlist || costoEstimado > 0) && (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.14 }}
                      className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-3 flex flex-col gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-300 mr-1">
                          <DollarSign className="w-3.5 h-3.5 text-violet-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Wishlist</span>
                        </span>

                        {/* Selector de Moneda Cobalt Dropup */}
                        <div className="relative shrink-0" ref={refDropdownMoneda}>
                          <button
                            type="button"
                            onClick={() => setMenuMonedaAbierto((prev) => !prev)}
                            className="h-7 px-2 rounded-lg bg-[#0D1526]/90 border border-slate-800/80 hover:border-violet-500/40 text-slate-200 font-mono tabular-nums text-xs flex items-center gap-1 transition cursor-pointer"
                          >
                            <span>{moneda === 'USD' ? '$ USD' : 'S/ PEN'}</span>
                            <ChevronDown className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
                          </button>

                          {menuMonedaAbierto && (
                            <div className="absolute bottom-[calc(100%+6px)] top-auto left-0 z-[150] p-1 rounded-xl bg-[#0D1526] border border-white/[0.08] shadow-cobalt-3 flex flex-col gap-0.5 motion-ios-popover">
                              <button
                                type="button"
                                onClick={() => {
                                  setMoneda('PEN');
                                  setMenuMonedaAbierto(false);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-left text-xs font-mono flex items-center justify-between gap-2 cursor-pointer ${
                                  moneda === 'PEN'
                                    ? 'bg-violet-500/20 text-violet-300 font-bold'
                                    : 'text-slate-300 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span>S/ PEN</span>
                                {moneda === 'PEN' && <Check className="w-3 h-3 text-violet-400" strokeWidth={1.75} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setMoneda('USD');
                                  setMenuMonedaAbierto(false);
                                }}
                                className={`px-2.5 py-1 rounded-lg text-left text-xs font-mono flex items-center justify-between gap-2 cursor-pointer ${
                                  moneda === 'USD'
                                    ? 'bg-violet-500/20 text-violet-300 font-bold'
                                    : 'text-slate-300 hover:bg-white/[0.06]'
                                }`}
                              >
                                <span>$ USD</span>
                                {moneda === 'USD' && <Check className="w-3 h-3 text-violet-400" strokeWidth={1.75} />}
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Input Costo Estimado sin spinners */}
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={costoEstimado || ''}
                          onKeyDown={(e) => {
                            if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                          }}
                          onChange={(e) => {
                            const n = parseFloat(e.target.value);
                            setCostoEstimado(Number.isFinite(n) && n >= 0 ? n : 0);
                          }}
                          placeholder="Estimado"
                          className="w-28 min-h-[36px] sm:min-h-0 sm:h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 font-mono text-base sm:text-xs text-slate-100 tabular-nums focus:outline-none focus:border-violet-500/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          title="Costo Estimado"
                        />

                        {/* Input Gasto Real sin spinners */}
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={montoRealGastado || ''}
                          onKeyDown={(e) => {
                            if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                          }}
                          onChange={(e) => {
                            const n = parseFloat(e.target.value);
                            setMontoRealGastado(Number.isFinite(n) && n >= 0 ? n : 0);
                          }}
                          placeholder="Gastado"
                          className="w-28 min-h-[36px] sm:min-h-0 sm:h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 font-mono text-base sm:text-xs text-slate-100 tabular-nums focus:outline-none focus:border-violet-500/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          title="Gasto Real Acumulado"
                        />

                        {/* Selector de Prioridad Cobalt Dropup */}
                        <div className="relative shrink-0" ref={refDropdownPrioridad}>
                          <button
                            type="button"
                            onClick={() => setMenuPrioridadAbierto((prev) => !prev)}
                            className="h-7 px-2 rounded-lg bg-[#0D1526]/90 border border-slate-800/80 hover:border-violet-500/40 text-slate-200 text-xs flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <span
                              className={`w-2 h-2 rounded-full ${
                                prioridad === 'ALTA'
                                  ? 'bg-rose-400'
                                  : prioridad === 'MEDIA'
                                  ? 'bg-amber-400'
                                  : 'bg-sky-400'
                              }`}
                            />
                            <span>{prioridad === 'ALTA' ? 'Alta' : prioridad === 'MEDIA' ? 'Media' : 'Baja'}</span>
                            <ChevronDown className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
                          </button>

                          {menuPrioridadAbierto && (
                            <div className="absolute bottom-[calc(100%+6px)] top-auto left-0 z-[150] p-1 rounded-xl bg-[#0D1526] border border-white/[0.08] shadow-cobalt-3 flex flex-col gap-0.5 motion-ios-popover">
                              {(
                                [
                                  { id: 'ALTA', label: 'Alta', dot: 'bg-rose-400' },
                                  { id: 'MEDIA', label: 'Media', dot: 'bg-amber-400' },
                                  { id: 'BAJA', label: 'Baja', dot: 'bg-sky-400' }
                                ] as const
                              ).map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setPrioridad(p.id);
                                    setMenuPrioridadAbierto(false);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-left text-xs flex items-center justify-between gap-3 cursor-pointer ${
                                    prioridad === p.id
                                      ? 'bg-violet-500/20 text-violet-300 font-bold'
                                      : 'text-slate-300 hover:bg-white/[0.06]'
                                  }`}
                                >
                                  <span className="flex items-center gap-2">
                                    <span className={`w-2 h-2 rounded-full ${p.dot}`} />
                                    <span>{p.label}</span>
                                  </span>
                                  {prioridad === p.id && <Check className="w-3 h-3 text-violet-400" strokeWidth={1.75} />}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Botón sutil para desplegar Tienda / URL */}
                        <button
                          type="button"
                          onClick={() => setMostrarDetalleWishlist((prev) => !prev)}
                          className={`h-7 px-2 rounded-lg border text-xs flex items-center gap-1 transition cursor-pointer ${
                            mostrarDetalleWishlist || tienda || urlReferencia
                              ? 'bg-violet-500/15 border-violet-500/30 text-violet-300'
                              : 'bg-[#0D1526]/90 border-slate-800/80 text-slate-400 hover:text-slate-200'
                          }`}
                          title="Tienda y URL de referencia"
                        >
                          <Globe className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span className="text-[11px]">Enlace/Tienda</span>
                        </button>

                        {/* Botón X con confirmación 2 toques para limpiar/ocultar Wishlist */}
                        <button
                          type="button"
                          onClick={() =>
                            solicitarConfirmacionDestructiva('wishlist', () => {
                              setMostrarWishlist(false);
                              setCostoEstimado(0);
                              setMontoRealGastado(0);
                              setUrlReferencia('');
                              setTienda('');
                              setMostrarDetalleWishlist(false);
                            })
                          }
                          className={`ml-auto min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 px-2 py-1 rounded-md inline-flex items-center justify-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer ${
                            confirmAccionDestructiva === 'wishlist'
                              ? 'bg-rose-500/20 text-rose-200 border border-rose-500/40 text-[11px] font-semibold'
                              : 'text-slate-400 hover:text-rose-400'
                          }`}
                          title={confirmAccionDestructiva === 'wishlist' ? 'Confirmar quitar Wishlist' : 'Quitar Wishlist'}
                          aria-label={confirmAccionDestructiva === 'wishlist' ? 'Confirmar quitar Wishlist' : 'Quitar Wishlist'}
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                          {confirmAccionDestructiva === 'wishlist' && <span>Confirmar</span>}
                        </button>
                      </div>

                      {/* Píldora read-only Cobalt: Referencia de Liquidez */}
                      {referenciaLiquidez && costoEstimado > 0 && (
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/60">
                          <span
                            id="badge-wishlist-referencia-liquidez"
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono tabular-nums text-[11px] ${
                              referenciaLiquidez.estado === 'EXCEDE'
                                ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                                : referenciaLiquidez.estado === 'AJUSTADO'
                                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                : referenciaLiquidez.estado === 'HOLGADO'
                                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-900/70 text-slate-400 border-slate-800/70'
                            }`}
                          >
                            <Wallet className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            {referenciaLiquidez.estado === 'SIN_CUENTAS' ? (
                              <span>Ref. Liquidez: sin cuentas líquidas registradas</span>
                            ) : (
                              <span>
                                Ref. Liquidez: {referenciaLiquidez.porcentajeImpacto.toFixed(1)}% de S/{' '}
                                {referenciaLiquidez.liquidezDisponiblePen.toLocaleString('es-PE', {
                                  minimumFractionDigits: 0,
                                  maximumFractionDigits: 2
                                })}
                              </span>
                            )}
                          </span>
                        </div>
                      )}

                      {/* Barra de progreso tabular cuando costoEstimado > 0 */}
                      {costoEstimado > 0 && (
                        <div className="w-full space-y-1 font-mono tabular-nums">
                          <div className="w-full h-1.5 rounded-full bg-slate-800/60 overflow-hidden">
                            <div
                              className="h-full bg-violet-500 transition-[width] duration-300 ease-out rounded-full"
                              style={{
                                width: `${Math.min(100, Math.round((montoRealGastado / costoEstimado) * 100))}%`
                              }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                            <span>
                              {Math.min(100, Math.round((montoRealGastado / costoEstimado) * 100))}% cubierto
                            </span>
                            <span className="text-slate-200 font-semibold">
                              {moneda === 'USD' ? '$' : 'S/'} {montoRealGastado.toFixed(2)} / {costoEstimado.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Segunda línea compacta si mostrarDetalleWishlist está activo o hay tienda/url */}
                      {(mostrarDetalleWishlist || tienda || urlReferencia) && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 motion-ios-backdrop">
                          <input
                            type="text"
                            value={tienda}
                            onChange={(e) => setTienda(e.target.value)}
                            placeholder="Tienda / Proveedor (ej. Amazon)"
                            className="flex-1 min-w-[140px] h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-violet-500/60"
                          />
                          <input
                            type="url"
                            value={urlReferencia}
                            onChange={(e) => setUrlReferencia(e.target.value)}
                            placeholder="URL de referencia (https://...)"
                            className="flex-1 min-w-[160px] h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-violet-500/60 font-mono text-[11px]"
                          />
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Acordeón Discreto "Mencionado en..." (Backlinks Nota ↔ Nota) */}
                {backlinksNota.length > 0 && (
                  <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setBacklinksExpandido((prev) => !prev)}
                      className="w-full px-3 py-2 flex items-center justify-between text-xs text-slate-300 hover:bg-white/[0.04] transition cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Link2 className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                        <span>Mencionado en...</span>
                        <span className="font-mono tabular-nums text-[10.5px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                          {backlinksNota.length}
                        </span>
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                          backlinksExpandido ? 'rotate-180' : ''
                        }`}
                        strokeWidth={1.75}
                      />
                    </button>
                    {backlinksExpandido && (
                      <div className="px-3 pb-2.5 pt-1 border-t border-slate-800/60 space-y-1">
                        {backlinksNota.map((bl) => (
                          <button
                            key={bl.id}
                            type="button"
                            onClick={() => {
                              window.dispatchEvent(
                                new CustomEvent('pmo:abrir-entidad', {
                                  detail: { tipo: 'NOTA', codigo: bl.codigo_legado }
                                })
                              );
                            }}
                            className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#0D1526]/80 hover:bg-sky-500/15 border border-slate-800/70 hover:border-sky-500/35 text-left text-xs text-slate-200 flex items-center justify-between gap-2 transition cursor-pointer"
                          >
                            <span className="truncate font-medium">{bl.titulo}</span>
                            <span className="font-mono tabular-nums text-[10.5px] text-sky-300 shrink-0">
                              {bl.codigo_legado}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 5. PIE DE MODAL (.portal-surface) */}
              <div className="shrink-0 bg-[#040711]/92 px-5 py-3 border-t border-white/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
                {/* Gestión de Etiquetas (#tags) en Chips Profundos */}
                <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
                  {etiquetasLista.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-[#040711]/70 text-slate-300 border border-slate-800/80"
                    >
                      <span>#{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleEliminarEtiqueta(tag)}
                        className="text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        title={`Eliminar #${tag}`}
                        aria-label={`Eliminar etiqueta ${tag}`}
                      >
                        <X className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                    </span>
                  ))}

                  <div className="relative inline-flex items-center gap-1" ref={refDropupTags}>
                    <span className="text-slate-500 font-mono text-xs">#</span>
                    <input
                      ref={tagInputRef}
                      type="text"
                      value={nuevoTagInput}
                      onFocus={() => {
                        setTagInputEnfocado(true);
                        setSugerenciaActivaIdx(-1);
                      }}
                      onChange={(e) => {
                        setNuevoTagInput(e.target.value);
                        setTagInputEnfocado(true);
                        setSugerenciaActivaIdx(-1);
                      }}
                      onKeyDown={(e) => {
                        const tieneOpcionCrear = queryTagLimpia && !sugerenciasTags.includes(queryTagLimpia);
                        const totalOpciones = sugerenciasTags.length + (tieneOpcionCrear ? 1 : 0);

                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          if (totalOpciones > 0) {
                            setSugerenciaActivaIdx((prev) => (prev + 1) % totalOpciones);
                          }
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          if (totalOpciones > 0) {
                            setSugerenciaActivaIdx((prev) => (prev <= 0 ? totalOpciones - 1 : prev - 1));
                          }
                        } else if (e.key === 'Enter' || e.key === ',') {
                          e.preventDefault();
                          if (sugerenciaActivaIdx >= 0 && sugerenciaActivaIdx < sugerenciasTags.length) {
                            handleSeleccionarEtiqueta(sugerenciasTags[sugerenciaActivaIdx]);
                          } else if (tieneOpcionCrear && sugerenciaActivaIdx === sugerenciasTags.length) {
                            handleSeleccionarEtiqueta(queryTagLimpia);
                          } else {
                            handleAgregarEtiqueta();
                            setTagInputEnfocado(false);
                          }
                        } else if (e.key === 'Escape') {
                          if (tagInputEnfocado) {
                            e.preventDefault();
                            e.stopPropagation();
                            setTagInputEnfocado(false);
                            setSugerenciaActivaIdx(-1);
                          }
                        }
                      }}
                      placeholder="etiqueta (Enter)"
                      className="w-24 sm:w-28 bg-transparent border-0 outline-none text-base sm:text-xs text-slate-300 placeholder:text-slate-400 focus:ring-0 p-0 font-mono"
                    />

                    {/* Dropup Cobalt de Sugerencias de Etiquetas */}
                    {tagInputEnfocado && (sugerenciasTags.length > 0 || queryTagLimpia) && (
                      <div className="absolute bottom-[calc(100%+8px)] left-0 z-[200] w-56 max-h-44 overflow-y-auto p-1 rounded-xl bg-[#0D1526] border border-white/[0.08] shadow-cobalt-3 custom-scrollbar flex flex-col gap-0.5 motion-ios-popover">
                        {sugerenciasTags.map((tag, idx) => {
                          const esActiva = idx === sugerenciaActivaIdx;
                          return (
                            <button
                              key={tag}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                handleSeleccionarEtiqueta(tag);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-mono flex items-center justify-between transition cursor-pointer ${
                                esActiva
                                  ? 'bg-sky-500/15 text-sky-200 font-semibold'
                                  : 'text-slate-300 hover:bg-white/[0.06] hover:text-white'
                              }`}
                            >
                              <span className="truncate">#{tag}</span>
                              <span className="text-[10px] text-slate-500 font-sans">existente</span>
                            </button>
                          );
                        })}

                        {queryTagLimpia && !sugerenciasTags.includes(queryTagLimpia) && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSeleccionarEtiqueta(queryTagLimpia);
                            }}
                            className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs font-mono flex items-center gap-1.5 transition cursor-pointer ${
                              sugerenciaActivaIdx === sugerenciasTags.length
                                ? 'bg-sky-500/25 text-sky-200 font-bold'
                                : 'text-sky-300 bg-sky-500/10 hover:bg-sky-500/20'
                            }`}
                          >
                            <Plus className="w-3 h-3 shrink-0" strokeWidth={1.75} />
                            <span className="truncate">Crear &quot;#{queryTagLimpia}&quot;</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Botones de Acción */}
                <div className="flex items-center justify-end gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSolicitarCierre}
                    className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-xl text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition active:scale-95 cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    className="min-h-[44px] sm:min-h-0 sm:h-8 px-4 rounded-xl text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-cobalt-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition active:scale-95 cursor-pointer inline-flex items-center gap-1.5"
                    title="Guardar nota (Ctrl+Enter o Ctrl+S)"
                  >
                    <span>{nota ? 'Guardar Cambios' : 'Crear Nota'}</span>
                    <span className="text-[10px] opacity-65 font-mono hidden sm:inline">Ctrl+↵</span>
                  </button>
                </div>
              </div>
            </form>
      </div>
    </ModalMotionShell>
  );
};
