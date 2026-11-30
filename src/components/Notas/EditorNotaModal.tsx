/**
 * ============================================================================
 * ARCHIVO: src/components/Notas/EditorNotaModal.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-A2-FIX: Corrección de Flujo Continuo, Herramientas Sutiles e Inline Wishlist
 * ESTÁNDAR VISUAL: Cobalt Aerodynamic A.2.2 (#040711, #0D1526, border-slate-800/80)
 * ============================================================================
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import type { NotaRecord, ChecklistItem, WishlistMeta, VinculoEntidad } from '../../types';
import { crearNota, actualizarNota } from '../../services/notasService';
import { serializarNotaATextoPlano } from '../../utils/entityNormalizer';
import { toastCobalt } from '../../utils/toastCobalt';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { ModalVincularEntidades } from './ModalVincularEntidades';
import {
  X,
  Pin,
  Eye,
  Edit3,
  BookOpen,
  CheckSquare,
  DollarSign,
  Square,
  Plus,
  Trash2,
  Link2,
  ChevronDown,
  Copy,
  Check,
  Bold,
  Italic,
  Code,
  List,
  Palette,
  Globe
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

  // Estado del portapapeles
  const [copiado, setCopiado] = useState(false);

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
      setTitulo(nota.titulo || '');
      setContenidoMarkdown(nota.contenido_markdown || '');
      setBlockNombre(nota.block_nombre || '');
      setColorTema(nota.color_tema || 'default');
      setEsFijada(Boolean(nota.es_fijada));
      setEtiquetasLista(Array.isArray(nota.etiquetas) ? [...nota.etiquetas] : []);
      setChecklists(nota.checklists_json || []);
      setEnlacesEntidades(nota.enlaces_entidades_json || []);

      const hayChecklists = (nota.checklists_json || []).length > 0;
      setMostrarChecklist(hayChecklists);

      if (nota.wishlist_json && typeof nota.wishlist_json === 'object') {
        const costo = Number(nota.wishlist_json.costoEstimado || 0);
        const hayWishlistData = costo > 0 || Boolean(nota.wishlist_json.urlReferencia) || Boolean(nota.wishlist_json.tienda);
        setMostrarWishlist(hayWishlistData);
        setCostoEstimado(costo);
        setMontoRealGastado(Number(nota.wishlist_json.montoRealGastado || 0));
        setMoneda(nota.wishlist_json.moneda === 'USD' ? 'USD' : 'PEN');
        const prioRaw = nota.wishlist_json.prioridad;
        setPrioridad(prioRaw === 'ALTA' || prioRaw === 'BAJA' ? prioRaw : 'MEDIA');
        const urlRef = nota.wishlist_json.urlReferencia || nota.wishlist_json.enlaceReferencia || '';
        const tiendaRef = nota.wishlist_json.tienda || '';
        setUrlReferencia(urlRef);
        setTienda(tiendaRef);
        setMostrarDetalleWishlist(Boolean(urlRef || tiendaRef));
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
    } else {
      setTitulo('');
      setContenidoMarkdown('');
      setBlockNombre(initialBlock || '');
      setColorTema('default');
      setEsFijada(false);
      setEtiquetasLista([]);
      setChecklists([]);
      setEnlacesEntidades([]);
      setMostrarChecklist(false);
      setMostrarWishlist(false);
      setMostrarDetalleWishlist(false);
      setCostoEstimado(0);
      setMontoRealGastado(0);
      setMoneda('PEN');
      setPrioridad('MEDIA');
      setUrlReferencia('');
      setTienda('');
    }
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

  // Listener para ESC global con cierre LIFO
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();

        // Si hay algún dropdown Cobalt abierto, cerrar solo el dropdown
        if (menuCuadernoAbierto || menuColorAbierto || menuMonedaAbierto || menuPrioridadAbierto || tagInputEnfocado) {
          setMenuCuadernoAbierto(false);
          setMenuColorAbierto(false);
          setMenuMonedaAbierto(false);
          setMenuPrioridadAbierto(false);
          setTagInputEnfocado(false);
          setSugerenciaActivaIdx(-1);
          return;
        }

        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, menuCuadernoAbierto, menuColorAbierto, menuMonedaAbierto, menuPrioridadAbierto, tagInputEnfocado]);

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
    setTimeout(() => setCopiado(false), 1500);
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

  // Guardado Atómico Normalizado
  const handleGuardar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    if (!titulo.trim() && !contenidoMarkdown.trim() && checklists.length === 0) {
      onClose();
      return;
    }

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
        adjuntos_drive_json: [],
        enlaces_entidades_json: enlacesEntidades,
        etiquetas: etiquetasLista
      });
    }

    onClose();
  };

  // Cuadernos filtrados para el selector Cobalt
  const cuadernosFiltrados = useMemo(() => {
    const lista = blocksDisponibles.filter(Boolean);
    if (!busquedaCuaderno.trim()) return lista;
    const q = busquedaCuaderno.toLowerCase().trim();
    return lista.filter((b) => b.toLowerCase().includes(q));
  }, [blocksDisponibles, busquedaCuaderno]);

  if (!isOpen) return null;

  const colorAcentoHex = resolverHexTema(colorTema);
  const esColorPersonalizadoHex = HEX_COLOR_REGEX.test((colorTema || '').trim());
  const checklistsCompletados = checklists.filter((c) => c.completado).length;
  const pctChecklist = checklists.length > 0 ? Math.round((checklistsCompletados / checklists.length) * 100) : 0;

  return typeof document !== 'undefined'
    ? createPortal(
        <div
          className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="portal-surface w-full max-w-4xl max-h-[92dvh] h-[90dvh] sm:h-auto sm:max-h-[88dvh] sm:min-h-[540px] rounded-t-3xl sm:rounded-2xl bg-[#0D1526]/95 border border-slate-800/80 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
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
                    <div className="absolute top-[calc(100%+6px)] left-0 z-[200] w-64 p-2 rounded-xl bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl shadow-black/60 flex flex-col gap-1 animate-in fade-in zoom-in-95 duration-100">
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
                    <div className="absolute top-[calc(100%+6px)] left-0 z-[200] w-60 p-2.5 rounded-xl bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl shadow-black/60 space-y-2.5 animate-in fade-in zoom-in-95 duration-100">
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
                  onClick={onClose}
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
                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                    title="Negrita (**texto**)"
                    aria-label="Negrita"
                  >
                    <Bold className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('italic')}
                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                    title="Cursiva (*texto*)"
                    aria-label="Cursiva"
                  >
                    <Italic className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('code')}
                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                    title="Código en línea (`código`)"
                    aria-label="Código"
                  >
                    <Code className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertarFormatoMarkdown('list')}
                    className="h-7 w-7 rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                    title="Lista con viñetas (- ítem)"
                    aria-label="Lista"
                  >
                    <List className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                </div>

                {/* Carril Segmentado Cobalt de Modos y Módulos */}
                <div className="bg-white/[0.03] border border-white/[0.06] p-0.5 rounded-xl inline-flex items-center gap-0.5">
                  {/* Toggle Vista Previa / Editor Texto */}
                  <button
                    type="button"
                    onClick={() => setModoPreview((prev) => !prev)}
                    className={`h-6 px-2 rounded-lg text-[11px] font-medium transition cursor-pointer inline-flex items-center gap-1 border ${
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

                {/* Sub-Caja de Texto / Markdown Auto-ajustable */}
                <div className="bg-[#040711]/60 border border-slate-800/80 focus-within:border-sky-500/40 rounded-xl p-3.5 transition-colors">
                  {!modoPreview ? (
                    <textarea
                      ref={textareaRef}
                      value={contenidoMarkdown}
                      onChange={(e) => {
                        setContenidoMarkdown(e.target.value);
                        ajustarAlturaTextarea();
                      }}
                      placeholder="Redacta en Markdown... usa @PROY-XXX o @TAR-XXX para vincular con proyectos y tareas..."
                      className="w-full bg-transparent border-0 outline-none resize-none text-sm text-slate-200 placeholder:text-slate-600 leading-relaxed min-h-[110px] overflow-hidden focus:ring-0 p-0 font-sans"
                    />
                  ) : (
                    <div className="min-h-[110px] max-h-[320px] overflow-y-auto prose prose-invert prose-sky max-w-none text-sm leading-relaxed custom-scrollbar">
                      {contenidoMarkdown ? (
                        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>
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
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                        <span className="font-sans font-semibold text-slate-300 inline-flex items-center gap-1.5">
                          <CheckSquare className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                          <span>Checklist</span>
                        </span>
                        <span>
                          {checklistsCompletados}/{checklists.length} · <strong className="text-emerald-400">{pctChecklist}%</strong>
                        </span>
                      </div>
                      {checklists.length > 0 && (
                        <div className="w-full h-1.5 bg-slate-800/60 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-400 rounded-full transition-[width] duration-300 ease-out"
                            style={{ width: `${pctChecklist}%` }}
                          />
                        </div>
                      )}

                      {/* Lista de Ítems */}
                      <div className="space-y-0.5">
                        {checklists.map((chk) => (
                          <div
                            key={chk.id}
                            className="flex items-center justify-between gap-2 py-1 px-1.5 rounded-lg group/item hover:bg-slate-900/60 transition-colors"
                          >
                            <div className="flex items-center gap-2 flex-1 min-w-0">
                              <button
                                type="button"
                                onClick={() => handleToggleChecklistItem(chk.id)}
                                className="text-left shrink-0 cursor-pointer focus:outline-none p-0.5"
                                title={chk.completado ? 'Marcar pendiente' : 'Marcar completado'}
                              >
                                {chk.completado ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-emerald-400 fill-emerald-500/20" strokeWidth={1.75} />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-slate-500 hover:text-slate-300" strokeWidth={1.75} />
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
                                  className="flex-1 bg-[#0D1526] border border-sky-500/50 rounded-md px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
                                />
                              ) : (
                                <span
                                  onDoubleClick={() => setEditingChecklistId(chk.id)}
                                  title="Doble clic para editar texto"
                                  className={`text-xs cursor-text truncate select-none flex-1 leading-snug ${
                                    chk.completado ? 'line-through text-slate-500' : 'text-slate-200 hover:text-sky-200'
                                  }`}
                                >
                                  {chk.texto}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleEliminarChecklistItem(chk.id)}
                              className="text-slate-500 hover:text-rose-400 p-1 rounded opacity-80 md:opacity-0 md:group-hover/item:opacity-100 transition cursor-pointer shrink-0"
                              title="Eliminar paso"
                              aria-label="Eliminar paso"
                            >
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Input de agregar ítem */}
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
                          className="flex-1 bg-transparent border-0 outline-none text-xs text-slate-200 placeholder:text-slate-500 focus:ring-0 py-0.5 font-sans"
                        />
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
                            <div className="absolute bottom-[calc(100%+6px)] top-auto left-0 z-[150] p-1 rounded-xl bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-100">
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
                          onChange={(e) => setCostoEstimado(parseFloat(e.target.value) || 0)}
                          placeholder="Estimado"
                          className="w-28 h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 font-mono text-xs text-slate-100 tabular-nums focus:outline-none focus:border-violet-500/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          title="Costo Estimado"
                        />

                        {/* Input Gasto Real sin spinners */}
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={montoRealGastado || ''}
                          onChange={(e) => setMontoRealGastado(parseFloat(e.target.value) || 0)}
                          placeholder="Gastado"
                          className="w-28 h-7 bg-[#0D1526]/90 border border-slate-800/80 rounded-lg px-2 font-mono text-xs text-slate-100 tabular-nums focus:outline-none focus:border-violet-500/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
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
                            <div className="absolute bottom-[calc(100%+6px)] top-auto left-0 z-[150] p-1 rounded-xl bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-100">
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

                        {/* Botón X discreto para limpiar/ocultar Wishlist */}
                        <button
                          type="button"
                          onClick={() => {
                            setMostrarWishlist(false);
                            setCostoEstimado(0);
                            setMontoRealGastado(0);
                            setUrlReferencia('');
                            setTienda('');
                            setMostrarDetalleWishlist(false);
                          }}
                          className="ml-auto p-1 rounded-md text-slate-500 hover:text-rose-400 transition cursor-pointer"
                          title="Quitar Wishlist"
                          aria-label="Quitar Wishlist"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </div>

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
                        <div className="flex flex-wrap items-center gap-2 pt-1 animate-in fade-in duration-100">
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
              </div>

              {/* 5. PIE DE MODAL (.portal-surface) */}
              <div className="shrink-0 bg-[#040711]/60 backdrop-blur-md px-5 py-3 border-t border-white/[0.06] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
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
                      className="w-24 sm:w-28 bg-transparent border-0 outline-none text-xs text-slate-300 placeholder:text-slate-600 focus:ring-0 p-0 font-mono"
                    />

                    {/* Dropup Cobalt de Sugerencias de Etiquetas */}
                    {tagInputEnfocado && (sugerenciasTags.length > 0 || queryTagLimpia) && (
                      <div className="absolute bottom-[calc(100%+8px)] left-0 z-[200] w-56 max-h-44 overflow-y-auto p-1 rounded-xl bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] shadow-2xl custom-scrollbar flex flex-col gap-0.5 animate-in fade-in zoom-in-95 duration-100">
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
                    onClick={onClose}
                    className="h-8 px-3 rounded-xl text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] transition active:scale-95 cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    className="h-8 px-4 rounded-xl text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-cobalt-1 transition active:scale-95 cursor-pointer inline-flex items-center gap-1.5"
                    title="Guardar nota (Ctrl+Enter o Ctrl+S)"
                  >
                    <span>{nota ? 'Guardar Cambios' : 'Crear Nota'}</span>
                    <span className="text-[10px] opacity-65 font-mono hidden sm:inline">Ctrl+↵</span>
                  </button>
                </div>
              </div>
            </form>
          </motion.div>

          {/* Modal de Gestión de Vínculos de Entidades */}
          <ModalVincularEntidades
            isOpen={modalVincularAbierto}
            onClose={() => setModalVincularAbierto(false)}
            enlacesActuales={enlacesEntidades}
            onGuardarEnlaces={(nuevos) => setEnlacesEntidades(nuevos)}
          />
        </div>,
        document.body
      )
    : null;
};
