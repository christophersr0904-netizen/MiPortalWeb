import React, { useState, useMemo, useDeferredValue, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { SPRING_IOS_SHEET, SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, obtenerConfiguracion, guardarConfiguracion } from '../../db/db';
import type { AdjuntoDrive, NotaRecord, WishlistMeta, CuadernoMeta } from '../../types';
import { SidebarCuadernos, CarruselCuadernosMovil, type SubFiltroRapido } from './SidebarCuadernos';
import { ModalCrearCuaderno } from './ModalCrearCuaderno';
import {
  ModalConvertirWishlistGasto,
  type OpcionesPlanCuotasWishlist
} from '../Modals/ModalConvertirWishlistGasto';
import { normalizeNota } from '../../utils/entityNormalizer';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { TarjetaNota } from './TarjetaNota';
import { EditorNotaModal } from './EditorNotaModal';
import ShinyText from '../ShinyText';
import {
  FileText,
  Search,
  Pin,
  CheckSquare,
  DollarSign,
  Tag,
  Sparkles,
  Layers,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  BookOpen,
  Plus,
  SlidersHorizontal,
  RotateCcw,
  Paperclip,
  Link2,
  Palette
} from 'lucide-react';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { crearNota, actualizarNota, eliminarNota } from '../../services/notasService';
import { crearGasto } from '../../services/gastosService';
import { crearCuota } from '../../services/cuotasService';
import { syncManager } from '../../services/syncManager';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import {
  convertirAPen,
  DEFAULT_TIPO_CAMBIO,
  TIPO_CAMBIO_CONFIG_KEY,
  type TipoCambioConfig
} from '../../utils/finanzasHelpers';
import {
  obtenerFechaLocalIsoHoy,
  calcularFechaCuotaMesSeguro
} from '../../utils/wishlistFinanzasHelpers';

const CUADERNOS_PREDETERMINADOS = ['General', 'Proyectos', 'Personal', 'Ideas'] as const;

const SEED_CUADERNOS_PREDETERMINADOS: Record<string, CuadernoMeta> = CUADERNOS_PREDETERMINADOS.reduce((acc, nombre) => {
  acc[nombre] = {
    id: `cua_default_${nombre.toLowerCase()}`,
    nombre,
    descripcion: '',
    icono: 'Folder',
    created_at: new Date(0).toISOString()
  };
  return acc;
}, {} as Record<string, CuadernoMeta>);

const LightboxAdjuntoModal = lazy(() =>
  import('./LightboxAdjuntoModal').then((m) => ({ default: m.LightboxAdjuntoModal }))
);

const EMPTY_NOTAS_VISOR: NotaRecord[] = [];

const COLOR_SWATCH_BG_MAP: Record<string, string> = {
  default: 'bg-slate-900',
  emerald: 'bg-emerald-500',
  indigo: 'bg-indigo-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
  violet: 'bg-violet-500',
  slate: 'bg-slate-500'
};

type ModoVista = 'masonry' | 'lista';

const TONOS_16 = [
  { id: '', label: 'Todos los tonos', dot: 'bg-white border border-slate-400' },
  { id: 'slate', label: 'Slate / Pizarra', dot: 'bg-slate-600' },
  { id: 'red', label: 'Red / Rojo', dot: 'bg-red-500' },
  { id: 'orange', label: 'Orange / Naranja', dot: 'bg-orange-500' },
  { id: 'amber', label: 'Amber / Ámbar', dot: 'bg-amber-500' },
  { id: 'yellow', label: 'Yellow / Amarillo', dot: 'bg-yellow-400' },
  { id: 'lime', label: 'Lime / Lima', dot: 'bg-lime-500' },
  { id: 'green', label: 'Green / Verde', dot: 'bg-green-500' },
  { id: 'emerald', label: 'Emerald / Esmeralda', dot: 'bg-emerald-500' },
  { id: 'teal', label: 'Teal / Turquesa', dot: 'bg-teal-500' },
  { id: 'cyan', label: 'Cyan / Cian', dot: 'bg-cyan-400' },
  { id: 'sky', label: 'Sky / Cielo', dot: 'bg-sky-500' },
  { id: 'blue', label: 'Blue / Azul', dot: 'bg-blue-500' },
  { id: 'indigo', label: 'Indigo / Índigo', dot: 'bg-indigo-500' },
  { id: 'violet', label: 'Violet / Violeta', dot: 'bg-purple-500' },
  { id: 'purple', label: 'Purple / Púrpura', dot: 'bg-purple-600' },
  { id: 'rose', label: 'Rose / Rosa', dot: 'bg-rose-500' }
];

export const VisorNotas: React.FC = () => {
  const [modoVista, setModoVista] = useState<ModoVista>('masonry');
  const [busqueda, setBusqueda] = useState('');
  const [subFiltros, setSubFiltros] = useState<SubFiltroRapido[]>([]);
  const [tagsSeleccionados, setTagsSeleccionados] = useState<string[]>([]);
  const [colorFiltro, setColorFiltro] = useState<string>('');
  const [filtrosNotasAbiertos, setFiltrosNotasAbiertos] = useState(false);
  const filtrosPopoverRef = useRef<HTMLDivElement>(null);
  const [drawerCuadernosMovilAbierto, setDrawerCuadernosMovilAbierto] = useState(false);

  // Cierre LIFO con Escape y clic fuera del Popover Unificado de Filtros
  useEffect(() => {
    if (!filtrosNotasAbiertos) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFiltrosNotasAbiertos(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-portal-filtros-notas="true"]')) return;
      if (filtrosPopoverRef.current && !filtrosPopoverRef.current.contains(target as Node)) {
        setFiltrosNotasAbiertos(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [filtrosNotasAbiertos]);

  useEffect(() => {
    if (!drawerCuadernosMovilAbierto) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDrawerCuadernosMovilAbierto(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerCuadernosMovilAbierto]);

  // Conmutador Multi-Select para Accesos Rápidos
  const handleToggleSubFiltro = useCallback((filtro: SubFiltroRapido) => {
    setSubFiltros((prev) =>
      prev.includes(filtro) ? prev.filter((f) => f !== filtro) : [...prev, filtro]
    );
  }, []);

  // Blocks Dinámicos y Reactividad Absoluta desde Dexie (REQ-SYNC-PROD-07-FIX)
  const [blockActivo, setBlockActivo] = useState<string | null>(null); // null = todas, '__sin_block__' = sueltas
  const [blocksLocales, setBlocksLocales] = useState<string[]>([]);

  // Listener para evento custom global 'pmo:clear-filters' (tecla X) (REQ-UI-UX-16-FEAT)
  useEffect(() => {
    const handleClearFilters = () => {
      setBusqueda('');
      setSubFiltros([]);
      setTagsSeleccionados([]);
      setColorFiltro('');
      setBlockActivo(null);
      setFiltrosNotasAbiertos(false);
    };
    window.addEventListener('pmo:clear-filters', handleClearFilters);
    return () => {
      window.removeEventListener('pmo:clear-filters', handleClearFilters);
    };
  }, []);

  // UndoDelete Integration y Toast Reactivo (REQ-SYNC-PROD-12-FIX)
  const { programarEliminacion, estaOculto, hiddenIdsSet } = useUndoDelete();

  const registroConfig = useLiveQuery(
    async () => (db.configuracion_usuario ? await db.configuracion_usuario.get('pmo_notas_cuadernos_meta') : undefined),
    []
  );
  const registroEliminados = useLiveQuery(
    async () => (db.configuracion_usuario ? await db.configuracion_usuario.get('pmo_notas_cuadernos_eliminados') : undefined),
    []
  );

  const cuadernosEliminados = useMemo(() => {
    const arr = Array.isArray(registroEliminados?.valor) ? registroEliminados.valor : [];
    return new Set<string>(arr.map((b: unknown) => String(b).trim()).filter(Boolean));
  }, [registroEliminados]);

  const cuadernosMeta = useMemo<Record<string, CuadernoMeta>>(() => {
    const base =
      registroConfig?.valor && typeof registroConfig.valor === 'object'
        ? (registroConfig.valor as Record<string, CuadernoMeta>)
        : SEED_CUADERNOS_PREDETERMINADOS;
    const filtrados: Record<string, CuadernoMeta> = {};
    Object.entries(base).forEach(([k, v]) => {
      const nombreTrim = k.trim();
      if (!cuadernosEliminados.has(nombreTrim) && !hiddenIdsSet.has(nombreTrim)) {
        filtrados[k] = v;
      }
    });
    return filtrados;
  }, [registroConfig, cuadernosEliminados, hiddenIdsSet]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        if (db.configuracion_usuario && typeof db.configuracion_usuario.get === 'function') {
          const reg = await db.configuracion_usuario.get('pmo_notas_cuadernos_meta');
          if (cancelado || reg) return;
          const eliminadosGuardados = await obtenerConfiguracion<string[]>('pmo_notas_cuadernos_eliminados', []);
          const setEliminados = new Set((eliminadosGuardados || []).map((b) => String(b).trim()).filter(Boolean));
          const seedInicial: Record<string, CuadernoMeta> = {};
          Object.entries(SEED_CUADERNOS_PREDETERMINADOS).forEach(([k, v]) => {
            if (!setEliminados.has(k.trim())) {
              seedInicial[k] = v;
            }
          });
          await guardarConfiguracion('pmo_notas_cuadernos_meta', seedInicial || {});
        }
      } catch (err) {
        if (import.meta.env.DEV) {
          console.warn('[VisorNotas] Error al inicializar semilla de cuadernosMeta en Dexie:', err);
        }
      }
    })();
    return () => {
      cancelado = true;
    };
  }, []);

  const [modalCrearCuadernoAbierto, setModalCrearCuadernoAbierto] = useState(false);

  // Control de colapso Sidebar Desktop con persistencia
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pmo_notas_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleSidebar = useCallback(() => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pmo_notas_sidebar_collapsed', String(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  }, []);

  // Buscador interno de etiquetas en el Popover Unificado de Filtros
  const [busquedaTagDropdown, setBusquedaTagDropdown] = useState('');

  // Quick Note Box State (Google Keep style)
  const [quickExpanded, setQuickExpanded] = useState(false);
  const [quickTitulo, setQuickTitulo] = useState('');
  const [quickContenido, setQuickContenido] = useState('');
  const [quickTipo, setQuickTipo] = useState<'texto' | 'checklist' | 'wishlist'>('texto');
  const [quickEsFijada, setQuickEsFijada] = useState(false);
  const [quickColor, setQuickColor] = useState('default');
  const [quickColorPickerAbierto, setQuickColorPickerAbierto] = useState(false);
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [quickNuevoTag, setQuickNuevoTag] = useState('');
  const [quickChecklistItems, setQuickChecklistItems] = useState<Array<{ id: string; texto: string; completado: boolean }>>([]);
  const [quickNuevoCheckItem, setQuickNuevoCheckItem] = useState('');
  const [quickWishlistMoneda, setQuickWishlistMoneda] = useState<'PEN' | 'USD'>('PEN');
  const [quickWishlistCosto, setQuickWishlistCosto] = useState<number>(0);
  const [quickWishlistNivel, setQuickWishlistNivel] = useState<string>('Media');
  const [quickWishlistEnlace, setQuickWishlistEnlace] = useState<string>('');

  // Wishlist Conseguidos Colapsable
  const [mostrarConseguidos, setMostrarConseguidos] = useState(false);

  // Modal 360°
  const [modalAbierto, setModalAbierto] = useState(false);
  const [notaEnEdicion, setNotaEnEdicion] = useState<NotaRecord | null>(null);

  // Single Instance Modal para Wishlist y Lightbox único compartido
  const [notaParaConvertirGasto, setNotaParaConvertirGasto] = useState<NotaRecord | null>(null);
  const [lightboxState, setLightboxState] = useState<{
    adjuntos: AdjuntoDrive[];
    indice: number;
  } | null>(null);

  const handleAbrirLightbox = useCallback((adjuntos: AdjuntoDrive[], indice: number) => {
    if (!adjuntos || adjuntos.length === 0) return;
    setLightboxState({ adjuntos, indice });
  }, []);

  // Concurrencia de Búsqueda React 19 (Zero Frame Drops)
  const deferredBusqueda = useDeferredValue(busqueda);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Carga reactiva de notas con normalizador tolerante a fallos y filtro de exclusión reactiva UndoDelete
  const rawList = useLiveQuery(() => db.notas.toArray(), [], EMPTY_NOTAS_VISOR) ?? EMPTY_NOTAS_VISOR;
  const notasRaw = useMemo(() => {
    return rawList
      .filter((n) => !hiddenIdsSet.has(n.id) && !hiddenIdsSet.has(n.codigo_legado) && !estaOculto(n.id) && !estaOculto(n.codigo_legado))
      .map((n) => normalizeNota(n));
  }, [rawList, hiddenIdsSet, estaOculto]);

  // Callbacks memoizados para erradicar re-evaluación en cascada de tarjetas
  const handleEditar = useCallback((n: NotaRecord) => {
    setNotaEnEdicion(n);
    setModalAbierto(true);
  }, []);

  const handleEliminarNota = useCallback((id: string) => {
    const nota = notasRaw.find((n) => n.id === id);
    const titulo = nota?.titulo || 'Nota';
    programarEliminacion({
      tabla: 'notas',
      id,
      etiqueta: `Nota: ${titulo}`,
      tipo: 'NOTA',
      commit: async () => {
        await eliminarNota(id);
      }
    });
  }, [notasRaw, programarEliminacion]);

  const handleAbrirConvertirGasto = useCallback((nota: NotaRecord) => {
    const costoEstimado = Number(nota.wishlist_json?.costoEstimado || 0);
    if (!nota.wishlist_json || costoEstimado <= 0) return;
    setNotaParaConvertirGasto(nota);
  }, []);

  const convirtiendoWishlistRef = useRef(false);
  const guardandoQuickNotaRef = useRef(false);
  const moviendoNotaIdsRef = useRef<Set<string>>(new Set());
  const eliminandoCuadernosRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, []);

  const handleConfirmarConvertirGasto = useCallback(async () => {
    if (!notaParaConvertirGasto || convirtiendoWishlistRef.current) return;
    convirtiendoWishlistRef.current = true;
    try {
      const costoEstimado = Number(notaParaConvertirGasto.wishlist_json?.costoEstimado || 0);
      const moneda = notaParaConvertirGasto.wishlist_json?.moneda || 'PEN';
      const tcConfig = await obtenerConfiguracion<TipoCambioConfig>(
        TIPO_CAMBIO_CONFIG_KEY,
        DEFAULT_TIPO_CAMBIO
      );
      const tcUsd = Number(tcConfig?.usd) > 0 ? Number(tcConfig.usd) : DEFAULT_TIPO_CAMBIO.usd;
      const tcEur = Number(tcConfig?.eur) > 0 ? Number(tcConfig.eur) : DEFAULT_TIPO_CAMBIO.eur;
      const monedaNorm = String(moneda).toUpperCase();
      const tcAplicado = monedaNorm === 'USD' ? tcUsd : monedaNorm === 'EUR' ? tcEur : 1;
      const montoPen = convertirAPen(costoEstimado, moneda, tcUsd, tcEur);
      const fechaLocal = obtenerFechaLocalIsoHoy();

      const gastoCreado = await crearGasto({
        tipo_origen: 'NOTA',
        id_origen_vinculado: notaParaConvertirGasto.codigo_legado,
        categoria_gasto: 'Deseos / Wishlist',
        fecha_gasto: fechaLocal,
        descripcion_gasto: `Wishlist: ${notaParaConvertirGasto.titulo}`,
        moneda_original: moneda,
        monto_original: costoEstimado,
        tipo_cambio: tcAplicado,
        monto_pen: montoPen,
        estado_pago: 'PAGADO'
      });

      const enlacesPrevios = Array.isArray(notaParaConvertirGasto.enlaces_entidades_json)
        ? notaParaConvertirGasto.enlaces_entidades_json
        : [];
      const yaVinculado = enlacesPrevios.some((e) => e.codigo === gastoCreado.codigo_legado);
      const nuevosEnlaces = yaVinculado
        ? enlacesPrevios
        : [
            ...enlacesPrevios,
            {
              tipo: 'GASTO' as const,
              id_entidad: gastoCreado.id,
              codigo: gastoCreado.codigo_legado,
              titulo: gastoCreado.descripcion_gasto
            }
          ];

      await actualizarNota(notaParaConvertirGasto.id, {
        wishlist_json: {
          ...notaParaConvertirGasto.wishlist_json,
          montoRealGastado: costoEstimado,
          comprado: true,
          estado: 'CONSEGUIDO'
        },
        enlaces_entidades_json: nuevosEnlaces
      });

      mostrarToastCobalt(`Gasto ${gastoCreado.codigo_legado} vinculado a la nota`, 'success');
      setNotaParaConvertirGasto(null);
    } finally {
      convirtiendoWishlistRef.current = false;
    }
  }, [notaParaConvertirGasto]);

  const handleConfirmarConvertirCuotas = useCallback(
    async (opciones: OpcionesPlanCuotasWishlist) => {
      if (!notaParaConvertirGasto || convirtiendoWishlistRef.current) return;
      convirtiendoWishlistRef.current = true;
      try {
        const costoEstimado = Number(notaParaConvertirGasto.wishlist_json?.costoEstimado || 0);
        const moneda = notaParaConvertirGasto.wishlist_json?.moneda || 'PEN';
        const total = Math.max(2, Math.min(36, opciones.totalCuotas));
        const montoCuota = Math.round((costoEstimado / total) * 100) / 100;
        const hoy = new Date();

        for (let i = 0; i < total; i++) {
          const fechaCuota = calcularFechaCuotaMesSeguro(hoy, i);
          await crearCuota({
            id_credito_padre: notaParaConvertirGasto.codigo_legado,
            entidad_financiera: `${opciones.entidadFinanciera} · ${notaParaConvertirGasto.titulo}`.slice(0, 80),
            numero_cuota: i + 1,
            total_cuotas: total,
            monto_cuota: montoCuota,
            moneda,
            fecha_vencimiento: obtenerFechaLocalIsoHoy(fechaCuota),
            estado_cuota: 'PENDIENTE'
          });
        }

        await actualizarNota(notaParaConvertirGasto.id, {
          wishlist_json: {
            ...notaParaConvertirGasto.wishlist_json,
            montoRealGastado: costoEstimado,
            comprado: true,
            estado: 'CONSEGUIDO'
          }
        });

        mostrarToastCobalt(`Plan de ${total} cuotas creado desde Wishlist`, 'success');
        setNotaParaConvertirGasto(null);
      } finally {
        convirtiendoWishlistRef.current = false;
      }
    },
    [notaParaConvertirGasto]
  );

  // Catálogo unificado de blocks únicos proyectado reactivamente desde cuadernosMeta y notasRaw
  const bloquesUnicos = useMemo(() => {
    const set = new Set<string>();
    // Cuadernos persistidos en metadatos de Dexie (incluye predeterminados iniciales y personalizados)
    Object.keys(cuadernosMeta).forEach((b) => {
      const trimmed = b.trim();
      if (trimmed && !estaOculto(trimmed) && !cuadernosEliminados.has(trimmed)) {
        set.add(trimmed);
      }
    });
    // Cuadernos temporales creados en la sesión activa que aún no tienen notas asignadas
    blocksLocales.forEach((b) => {
      if (b && typeof b === 'string' && b.trim() && !estaOculto(b.trim()) && !cuadernosEliminados.has(b.trim())) {
        set.add(b.trim());
      }
    });
    // Proyección reactiva derivada de las notas en Dexie
    notasRaw.forEach((n) => {
      if (n.block_nombre && n.block_nombre.trim() && !estaOculto(n.block_nombre.trim()) && !cuadernosEliminados.has(n.block_nombre.trim())) {
        set.add(n.block_nombre.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [notasRaw, cuadernosMeta, blocksLocales, cuadernosEliminados, estaOculto, hiddenIdsSet]);

  // Asegurar que cada block único tenga representación en cuadernosMeta con fallback resiliente
  const catalogoCuadernosMeta = useMemo(() => {
    const resultado: Record<string, CuadernoMeta> = { ...cuadernosMeta };
    bloquesUnicos.forEach((block) => {
      if (!resultado[block]) {
        resultado[block] = {
          id: 'cua_legacy_' + encodeURIComponent(block),
          nombre: block,
          descripcion: '',
          icono: 'Folder',
          created_at: new Date(0).toISOString()
        };
      }
    });
    return resultado;
  }, [bloquesUnicos, cuadernosMeta]);

  // Conteo reactivo de notas por block
  const conteoPorBlock = useMemo(() => {
    const mapa: Record<string, number> = {
      __todas__: notasRaw.length,
      __sin_block__: 0
    };
    bloquesUnicos.forEach((b) => {
      mapa[b] = 0;
    });
    notasRaw.forEach((n) => {
      const b = (n.block_nombre || '').trim();
      if (!b) {
        mapa.__sin_block__ = (mapa.__sin_block__ || 0) + 1;
      } else {
        mapa[b] = (mapa[b] || 0) + 1;
      }
    });
    return mapa;
  }, [notasRaw, bloquesUnicos]);

  // Catálogo completo de etiquetas
  const catalogoEtiquetas = useMemo(() => {
    const set = new Set<string>();
    notasRaw.forEach((n) => {
      (n.etiquetas || []).forEach((t) => {
        if (t && typeof t === 'string') set.add(t.toLowerCase());
      });
    });
    return Array.from(set).sort();
  }, [notasRaw]);

  // Creación dinámica de nuevo block mediante modal declarativo
  const handleGuardarCuaderno = async ({
    nombre,
    descripcion,
    icono,
    color
  }: {
    nombre: string;
    descripcion: string;
    icono: string;
    color?: string;
  }) => {
    const nombreLimpio = nombre.trim();
    const nuevoMeta: CuadernoMeta = {
      id: generateSafeUUID(),
      nombre: nombreLimpio,
      descripcion,
      icono,
      color,
      created_at: new Date().toISOString()
    };
    const actualizadosMeta = {
      ...(cuadernosMeta || {}),
      [nombreLimpio]: nuevoMeta
    };
    await guardarConfiguracion('pmo_notas_cuadernos_meta', actualizadosMeta || {});

    if (cuadernosEliminados.has(nombreLimpio)) {
      const nuevosEliminados = new Set(cuadernosEliminados);
      nuevosEliminados.delete(nombreLimpio);
      await guardarConfiguracion('pmo_notas_cuadernos_eliminados', Array.from(nuevosEliminados || []));
    }

    syncManager.syncPendingRecords().catch((err) => {
      if (import.meta.env.DEV) {
        console.warn('[VisorNotas] Error al sincronizar creación de cuaderno:', err);
      }
    });

    if (!blocksLocales.includes(nombreLimpio)) {
      setBlocksLocales((prev) => [...prev, nombreLimpio]);
    }
    setBlockActivo(nombreLimpio);
  };

  // Eliminación optimista de cuaderno con Toast de Deshacer (Undo) 4000ms y persistencia diferida (REQ-SYNC-PROD-12-FIX)
  const handleEliminarCuaderno = useCallback(
    (nombreBlock: string) => {
      const targetBlock = nombreBlock.trim();
      if (!targetBlock || eliminandoCuadernosRef.current.has(targetBlock)) return;
      eliminandoCuadernosRef.current.add(targetBlock);
      if (blockActivo === nombreBlock || blockActivo === targetBlock) {
        setBlockActivo(null);
      }

      programarEliminacion({
        tabla: 'cuadernos',
        id: targetBlock,
        idsSecundarios: [nombreBlock],
        etiqueta: `Cuaderno: ${targetBlock}`,
        tipo: 'CUADERNO',
        duracionMs: 4000,
        onDeshacer: () => {
          eliminandoCuadernosRef.current.delete(targetBlock);
        },
        commit: async () => {
          try {
            const nowIso = new Date().toISOString();

            // 1. Limpiar de blocksLocales en memoria
            setBlocksLocales((prev) => prev.filter((b) => b.trim() !== targetBlock));

            // 2. Persistir eliminación del metadato en Dexie de forma asíncrona directa
            const eliminadosPrevios = await obtenerConfiguracion<string[]>('pmo_notas_cuadernos_eliminados', []);
            const setEliminadosPersist = new Set((eliminadosPrevios || []).map((b) => String(b).trim()).filter(Boolean));
            setEliminadosPersist.add(targetBlock);
            await guardarConfiguracion('pmo_notas_cuadernos_eliminados', Array.from(setEliminadosPersist || []));

            const metaPrevio = await obtenerConfiguracion<Record<string, CuadernoMeta>>(
              'pmo_notas_cuadernos_meta',
              SEED_CUADERNOS_PREDETERMINADOS
            );
            const nuevosMeta: Record<string, CuadernoMeta> = { ...(metaPrevio || {}) };
            delete nuevosMeta[nombreBlock];
            delete nuevosMeta[targetBlock];
            await guardarConfiguracion('pmo_notas_cuadernos_meta', nuevosMeta || {});

            // 3. Desvincular en Dexie usando el filtro normalizado y limpiando alias heredados
            const notasAModificar = await db.notas
              .filter((n) => (normalizeNota(n).block_nombre || '') === targetBlock)
              .toArray();

            if (notasAModificar.length > 0) {
              await db.notas.bulkUpdate(
                notasAModificar.map((n) => ({
                  key: n.id,
                  changes: {
                    block_nombre: '',
                    Block_Nombre: undefined,
                    cuaderno: undefined,
                    categoria: undefined,
                    updated_at: nowIso,
                    version: (n.version || 1) + 1,
                    sync_status: 'pending'
                  } as unknown as Partial<NotaRecord>
                }))
              );
            }

            // 4. Push inmediato de cambios de configuración y notas hacia Supabase Realtime
            syncManager.syncPendingRecords().catch((err) => {
              if (import.meta.env.DEV) {
                console.warn('[VisorNotas] Error al forzar sincronización tras eliminar cuaderno:', err);
              }
            });
          } catch (err) {
            if (import.meta.env.DEV) {
              console.error('Error al ejecutar commit diferido de eliminación de cuaderno:', err);
            }
            mostrarToastCobalt('Error al persistir eliminación del cuaderno', 'error');
          } finally {
            eliminandoCuadernosRef.current.delete(targetBlock);
          }
        }
      });
    },
    [blockActivo, programarEliminacion]
  );

  // Mover nota hacia otro cuaderno temático o hacia Notas Sueltas vía Drag and Drop
  const handleMoverNotaACuaderno = useCallback(
    async (notaId: string, destinoBlock: string) => {
      if (moviendoNotaIdsRef.current.has(notaId)) return;
      moviendoNotaIdsRef.current.add(notaId);
      try {
        const nuevoBlock = destinoBlock === '__sin_block__' ? '' : destinoBlock;
        const notaActual = await db.notas.get(notaId);
        if (!notaActual) return;

        const blockActual = notaActual.block_nombre || '';
        if (blockActual === nuevoBlock) {
          mostrarToastCobalt(
            nuevoBlock ? `La nota ya está en el cuaderno "${nuevoBlock}"` : 'La nota ya es una nota suelta',
            'info'
          );
          return;
        }

        const nowIso = new Date().toISOString();
        await db.notas.update(notaId, {
          block_nombre: nuevoBlock,
          updated_at: nowIso,
          version: (notaActual.version || 1) + 1,
          sync_status: 'pending'
        });
        syncManager.syncPendingRecords().catch(() => {});
        const mensajeDestino = nuevoBlock ? `al cuaderno "${nuevoBlock}"` : 'a Notas Sueltas';
        mostrarToastCobalt(`Nota movida ${mensajeDestino}`, 'success');
      } finally {
        moviendoNotaIdsRef.current.delete(notaId);
      }
    },
    []
  );

  // Filtrado reactivo de notas
  const { notasFijadas, notasOtras, notasConseguidasWishlist } = useMemo(() => {
    let resultado = [...notasRaw];

    // 1. Filtro por Block Dinámico
    if (blockActivo === '__sin_block__') {
      resultado = resultado.filter((n) => !n.block_nombre || n.block_nombre.trim() === '');
    } else if (blockActivo) {
      resultado = resultado.filter((n) => n.block_nombre === blockActivo);
    }

    // 2. Subfiltros Rápidos Multi-Select (Intersección Lógica AND)
    if (subFiltros.length > 0) {
      resultado = resultado.filter((n) => {
        return subFiltros.every((filtro) => {
          switch (filtro) {
            case 'FIJADAS':
              return Boolean(n.es_fijada);
            case 'ADJUNTOS':
              return Boolean(n.adjuntos_drive_json && n.adjuntos_drive_json.length > 0);
            case 'VINCULADAS':
              return Boolean(
                (n.enlaces_entidades_json && n.enlaces_entidades_json.length > 0) ||
                (n.contenido_markdown || '').includes('@')
              );
            case 'CHECKLIST':
              return Boolean(
                n.tipo_nota === 'CHECKLIST' || (n.checklists_json && n.checklists_json.length > 0)
              );
            case 'WISHLIST':
              return Boolean(
                n.tipo_nota === 'WISHLIST' ||
                (n.wishlist_json && (n.wishlist_json.costoEstimado || 0) > 0)
              );
            default:
              return true;
          }
        });
      });
    }

    // 3. Filtro por Color
    if (colorFiltro) {
      resultado = resultado.filter((n) => n.color_tema === colorFiltro);
    }

    // 4. Filtro Multi-Tag
    if (tagsSeleccionados.length > 0) {
      resultado = resultado.filter((n) => {
        const misTags = (n.etiquetas || []).map((t) => (t || '').toLowerCase());
        return tagsSeleccionados.every((sel) => misTags.includes(sel.toLowerCase()));
      });
    }

    // 5. Búsqueda en vivo concurrente tolerante a nulls vinculada a deferredBusqueda
    if (deferredBusqueda.trim()) {
      const q = deferredBusqueda.toLowerCase();
      resultado = resultado.filter(
        (n) =>
          (n.titulo || '').toLowerCase().includes(q) ||
          (n.contenido_markdown || '').toLowerCase().includes(q) ||
          (n.etiquetas || []).some((t) => (t || '').toLowerCase().includes(q))
      );
    }

    // 6. Ordenar por updated_at descendente (comparación lexicográfica ISO ultraligera sin new Date)
    resultado.sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));

    // Separar deseos conseguidos/archivados
    const conseguidos = resultado.filter(
      (n) => n.wishlist_json?.estado === 'CONSEGUIDO' || n.wishlist_json?.estado === 'ARCHIVADO'
    );
    const activos = resultado.filter(
      (n) => n.wishlist_json?.estado !== 'CONSEGUIDO' && n.wishlist_json?.estado !== 'ARCHIVADO'
    );

    return {
      notasFijadas: activos.filter((n) => n.es_fijada),
      notasOtras: activos.filter((n) => !n.es_fijada),
      notasConseguidasWishlist: conseguidos
    };
  }, [notasRaw, blockActivo, subFiltros, colorFiltro, tagsSeleccionados, deferredBusqueda]);

  // Manejo de Quick Note (Inyecta blockActivo automáticamente)
  const handleGuardarQuickNota = async () => {
    if (guardandoQuickNotaRef.current) return;
    if (!quickTitulo.trim() && !quickContenido.trim() && quickChecklistItems.length === 0) {
      setQuickExpanded(false);
      return;
    }

    guardandoQuickNotaRef.current = true;
    try {
      let wishlistPayload: WishlistMeta | undefined = undefined;
      if (quickTipo === 'wishlist' && quickWishlistCosto > 0) {
        const nivelUpper = (quickWishlistNivel || 'Media').trim().toUpperCase();
        const prioridadNormalizada: 'ALTA' | 'MEDIA' | 'BAJA' =
          nivelUpper === 'ALTA' || nivelUpper === 'BAJA' ? nivelUpper : 'MEDIA';
        wishlistPayload = {
          costoEstimado: quickWishlistCosto,
          montoRealGastado: 0,
          moneda: quickWishlistMoneda,
          prioridad: prioridadNormalizada,
          comprado: false,
          urlReferencia: quickWishlistEnlace,
          estado: 'DESEADO'
        };
      }

      const blockAsignado = blockActivo && blockActivo !== '__sin_block__' ? blockActivo : undefined;

      await crearNota({
        titulo: quickTitulo.trim() || 'Nota Rápida',
        contenido_markdown: quickContenido.trim(),
        tipo_nota: quickTipo === 'wishlist' ? 'WISHLIST' : quickTipo === 'checklist' ? 'CHECKLIST' : 'TEXTO',
        checklists_json: quickChecklistItems,
        wishlist_json: wishlistPayload,
        color_tema: quickColor,
        es_fijada: quickEsFijada,
        block_nombre: blockAsignado,
        adjuntos_drive_json: [],
        enlaces_entidades_json: [],
        etiquetas: quickTags
      });

      // Reset formulario
      setQuickTitulo('');
      setQuickContenido('');
      setQuickTipo('texto');
      setQuickEsFijada(false);
      setQuickColor('default');
      setQuickTags([]);
      setQuickChecklistItems([]);
      setQuickWishlistCosto(0);
      setQuickWishlistNivel('Media');
      setQuickWishlistEnlace('');
      setQuickExpanded(false);

      setToastMsg('Nota guardada en ' + (blockAsignado ? `"${blockAsignado}"` : 'Notas'));
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToastMsg(null);
        toastTimerRef.current = null;
      }, 2500);
    } finally {
      guardandoQuickNotaRef.current = false;
    }
  };

  const handleAgregarCheckItem = () => {
    if (!quickNuevoCheckItem.trim()) return;
    setQuickChecklistItems([
      ...quickChecklistItems,
      { id: generateSafeUUID(), texto: quickNuevoCheckItem.trim(), completado: false }
    ]);
    setQuickNuevoCheckItem('');
  };

  const handleAgregarTagQuick = (tagText: string) => {
    const t = tagText.trim().replace(/^#/, '').toLowerCase();
    if (t && !quickTags.includes(t)) {
      setQuickTags([...quickTags, t]);
    }
    setQuickNuevoTag('');
  };

  const limpiarTodosLosFiltros = () => {
    setBusqueda('');
    setSubFiltros([]);
    setTagsSeleccionados([]);
    setColorFiltro('');
    setBlockActivo(null);
    setBusquedaTagDropdown('');
    setFiltrosNotasAbiertos(false);
  };

  const filtrosSecundariosActivosCount =
    subFiltros.length + tagsSeleccionados.length + (colorFiltro ? 1 : 0);

  const hayFiltrosActivos =
    Boolean(busqueda) ||
    filtrosSecundariosActivosCount > 0 ||
    blockActivo !== null;

  const totalVisiblesNotas =
    notasFijadas.length + notasOtras.length + notasConseguidasWishlist.length;

  return (
    <div
      id="visor-notas-main"
      className="flex flex-row w-full h-full flex-1 min-h-0 bg-[#040711] text-slate-100 relative select-none overflow-hidden"
    >
      {/* ===================================================================== */}
      {/* 1. SIDEBAR DE BLOCKS (CUADERNOS) - DESKTOP                           */}
      {/* ===================================================================== */}
      <SidebarCuadernos
        blockActivo={blockActivo}
        setBlockActivo={setBlockActivo}
        bloquesUnicos={bloquesUnicos}
        conteoPorBlock={conteoPorBlock}
        subFiltros={subFiltros}
        onToggleSubFiltro={handleToggleSubFiltro}
        cuadernosMeta={catalogoCuadernosMeta}
        onAbrirModalCrear={() => setModalCrearCuadernoAbierto(true)}
        onEliminarCuaderno={handleEliminarCuaderno}
        onMoverNotaACuaderno={handleMoverNotaACuaderno}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebar}
        drawerMovilAbierto={drawerCuadernosMovilAbierto}
        onCerrarDrawerMovil={() => setDrawerCuadernosMovilAbierto(false)}
      />

      {/* ===================================================================== */}
      {/* 2. ÁREA CENTRAL: CANVAS DE NOTAS, HERRAMIENTAS Y QUICK NOTE           */}
      {/* ===================================================================== */}
      <div className="flex-1 flex flex-col min-h-0 h-full min-w-0 relative">
        {/* TOOLBAR EJECUTIVA UNIFICADA DE NOTAS (REQ-UX-NOTAS-01) */}
        <header className="shrink-0 sticky top-0 z-30 overflow-visible bg-[#040711] border-b border-white/[0.06]">
          <div
            role="toolbar"
            aria-label="Barra de herramientas de Notas"
            className="min-h-[44px] sm:h-12 px-3 sm:px-5 py-1.5 sm:py-0 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 overflow-visible relative"
          >
            {/* Zona Izquierda: Identidad Minimalista + Cuaderno Activo + Contador Tabular */}
            <div
              role="group"
              aria-label="Identidad y cuaderno activo"
              className="flex items-center gap-2 min-w-0 shrink-0"
            >
              <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2
                className="text-sm font-semibold tracking-tight text-slate-100 truncate max-w-[140px] sm:max-w-[220px]"
                title={
                  blockActivo === '__sin_block__'
                    ? 'Notas Sueltas'
                    : blockActivo
                      ? `Cuaderno: ${blockActivo}`
                      : 'Notas · Texto, Checklists y Wishlist'
                }
              >
                {blockActivo === '__sin_block__'
                  ? 'Notas Sueltas'
                  : blockActivo
                    ? blockActivo
                    : 'Notas'}
              </h2>
              <span
                id="badge-total-notas"
                className={`font-mono tabular-nums text-[11px] font-medium px-1.5 py-0.5 rounded-md leading-tight shrink-0 ${
                  hayFiltrosActivos
                    ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                    : 'bg-white/[0.04] text-slate-300 border border-white/[0.06]'
                }`}
                title={
                  hayFiltrosActivos
                    ? `Mostrando ${totalVisiblesNotas} de ${notasRaw.length} notas`
                    : `${notasRaw.length} notas registradas`
                }
              >
                {hayFiltrosActivos ? `${totalVisiblesNotas}/${notasRaw.length}` : notasRaw.length}
              </span>
            </div>

            {/* Zona Derecha: Buscador Ghost | Popover Filtros | Reset | Vista | Separador | + Nueva Nota */}
            <div
              role="group"
              aria-label="Búsqueda, filtros, vista y creación de notas"
              className="flex items-center gap-1.5 flex-1 lg:flex-initial justify-end min-w-0 overflow-visible"
            >
              {/* Buscador Compacto Ghost */}
              <div className="relative flex-1 sm:flex-initial sm:w-44 lg:w-56 min-w-[115px] flex items-center bg-white/[0.03] border border-white/[0.07] focus-within:border-sky-500/40 rounded-lg min-h-[36px] sm:min-h-0 sm:h-7 transition-colors">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  id="input-busqueda-notas"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar notas o #tags..."
                  className="w-full h-full bg-transparent text-slate-200 placeholder-slate-400 text-base sm:text-xs pl-7 pr-6 outline-none"
                />
                {busqueda && (
                  <button
                    type="button"
                    id="btn-limpiar-busqueda-notas"
                    onClick={() => setBusqueda('')}
                    className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-5 sm:w-5 rounded flex items-center justify-center absolute right-0.5 text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer"
                    aria-label="Limpiar búsqueda de notas"
                    title="Limpiar búsqueda"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>

              {/* Popover Unificado de Filtros (Tipo/Atributos, Etiquetas y 16 Tonos) */}
              <div ref={filtrosPopoverRef} className="relative shrink-0">
                <button
                  type="button"
                  id="btn-filtros-notas"
                  onClick={() => setFiltrosNotasAbiertos((prev) => !prev)}
                  aria-expanded={filtrosNotasAbiertos}
                  aria-label="Filtros de notas"
                  title="Filtros (Tipo, Etiquetas y Color)"
                  className={`min-h-[36px] sm:min-h-0 sm:h-7 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                    filtrosSecundariosActivosCount > 0 ? 'px-2.5 sm:px-2' : 'min-w-[36px] sm:min-w-0 sm:w-7'
                  } ${
                    filtrosNotasAbiertos || filtrosSecundariosActivosCount > 0
                      ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                      : 'text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] border-transparent'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  {filtrosSecundariosActivosCount > 0 && (
                    <>
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" aria-hidden="true" />
                      <span className="font-mono tabular-nums text-[10px] font-medium leading-none">
                        {filtrosSecundariosActivosCount}
                      </span>
                    </>
                  )}
                </button>

                {/* Desktop Popover (>= md) */}
                {filtrosNotasAbiertos && (
                  <div
                    id="popover-filtros-unificados-notas"
                    role="dialog"
                    aria-label="Filtros de notas"
                    className="hidden md:block absolute right-0 top-full mt-1.5 z-[9990] w-[352px] max-w-[calc(100vw-24px)] rounded-xl bg-[#0D1526] border border-slate-800/60 shadow-cobalt-3 p-3.5 text-slate-200 select-none motion-ios-popover"
                  >
                    {/* Cabecera del Popover */}
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-white/[0.06]">
                      <div className="flex items-center gap-2 min-w-0">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="text-xs font-semibold text-slate-100">Filtros de Notas</span>
                        <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 leading-none">
                          {totalVisiblesNotas}/{notasRaw.length}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {hayFiltrosActivos && (
                          <button
                            type="button"
                            onClick={limpiarTodosLosFiltros}
                            className="h-6 px-2 rounded-md text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 transition cursor-pointer"
                            title="Limpiar todos los filtros (Atajo: X)"
                          >
                            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Limpiar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setFiltrosNotasAbiertos(false)}
                          className="h-6 w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                          aria-label="Cerrar filtros"
                          title="Cerrar (Esc)"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3 max-h-[68vh] overflow-y-auto custom-scrollbar pr-0.5">
                      {/* 1. Tipo y Atributos (Accesos Rápidos Multi-Select) */}
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                          <span>Tipo y Atributos</span>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              { id: 'FIJADAS' as const, label: 'Fijadas', Icon: Pin },
                              { id: 'CHECKLIST' as const, label: 'Checklists', Icon: CheckSquare },
                              { id: 'WISHLIST' as const, label: 'Wishlist', Icon: DollarSign },
                              { id: 'VINCULADAS' as const, label: 'Vinculadas', Icon: Link2 },
                              { id: 'ADJUNTOS' as const, label: 'Adjuntos', Icon: Paperclip }
                            ]
                          ).map(({ id, label, Icon }) => {
                            const activo = subFiltros.includes(id);
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => handleToggleSubFiltro(id)}
                                className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer border ${
                                  activo
                                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                    : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* 2. Filtro Multi-Etiqueta */}
                      <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]" id="dropdown-etiquetas-notas-menu">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                            <span>Etiquetas</span>
                            {tagsSeleccionados.length > 0 && (
                              <span
                                id="badge-filtro-etiqueta-activa"
                                className="px-1.5 py-0 rounded font-mono tabular-nums text-[10px] bg-sky-500/20 text-sky-300 border border-sky-500/30"
                              >
                                {tagsSeleccionados.length}
                              </span>
                            )}
                          </span>
                          {tagsSeleccionados.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setTagsSeleccionados([])}
                              className="text-[10.5px] font-medium text-amber-400 hover:text-amber-300 hover:underline cursor-pointer"
                            >
                              Limpiar tags
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          id="input-buscar-crear-filtro-tag"
                          placeholder="Buscar etiqueta..."
                          value={busquedaTagDropdown}
                          onChange={(e) => setBusquedaTagDropdown(e.target.value)}
                          className="w-full h-7 text-xs px-2.5 rounded-lg bg-[#040711]/70 border border-white/[0.08] text-slate-200 placeholder-slate-500 outline-none focus:border-sky-500/40"
                        />
                        <div id="lista-etiquetas-filtro-dropdown" className="flex flex-wrap gap-1 max-h-32 overflow-y-auto custom-scrollbar pt-0.5">
                          {catalogoEtiquetas.length === 0 ? (
                            <span className="text-[11px] text-slate-500 py-1">Sin etiquetas registradas</span>
                          ) : (
                            catalogoEtiquetas
                              .filter((t) => t.includes(busquedaTagDropdown.toLowerCase()))
                              .map((t) => {
                                const sel = tagsSeleccionados.includes(t);
                                return (
                                  <button
                                    key={t}
                                    type="button"
                                    onClick={() => {
                                      if (sel) setTagsSeleccionados(tagsSeleccionados.filter((x) => x !== t));
                                      else setTagsSeleccionados([...tagsSeleccionados, t]);
                                    }}
                                    className={`h-6 px-2 rounded-md text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer border ${
                                      sel
                                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                        : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                                    }`}
                                  >
                                    <span>#{t}</span>
                                    {sel && <Check className="w-3 h-3 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
                                  </button>
                                );
                              })
                          )}
                        </div>
                      </div>

                      {/* 3. Filtro por Color / Tono (16 Tonos) */}
                      <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]" id="dropdown-color-notas-menu">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                          <Palette className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                          <span>Color / Tono</span>
                        </span>
                        <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto custom-scrollbar pr-0.5">
                          {TONOS_16.map((tono) => {
                            const activo = colorFiltro === tono.id;
                            return (
                              <button
                                key={tono.id}
                                type="button"
                                onClick={() => setColorFiltro(tono.id)}
                                className={`h-7 px-2 rounded-lg text-[11px] font-medium flex items-center gap-1.5 transition cursor-pointer border ${
                                  activo
                                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                    : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                                }`}
                              >
                                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${tono.dot}`} />
                                <span className="truncate">{tono.label.split(' / ')[0]}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Bottom Sheet Móvil de Filtros (< md) vía Portal sobre BottomNavMobile (z-[9999]) */}
                {typeof document !== 'undefined' &&
                  createPortal(
                    <AnimatePresence>
                      {filtrosNotasAbiertos && (
                        <div
                          data-portal-filtros-notas="true"
                          className="md:hidden fixed inset-0 z-[10001] flex items-end"
                        >
                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            aria-hidden="true"
                            onClick={() => setFiltrosNotasAbiertos(false)}
                            className="fixed inset-0 bg-slate-950/75"
                          />
                          <motion.div
                            id="popover-filtros-unificados-notas-movil"
                            role="dialog"
                            aria-modal="true"
                            aria-label="Filtros de notas"
                            initial={{ y: '100%' }}
                            animate={{ y: 0 }}
                            exit={{ y: '100%' }}
                            transition={SPRING_IOS_SHEET}
                            drag="y"
                            dragConstraints={{ top: 0, bottom: 0 }}
                            dragElastic={{ top: 0, bottom: 0.35 }}
                            onDragEnd={(_e, info) => {
                              if (info.offset.y > 90 || info.velocity.y > 500) {
                                setFiltrosNotasAbiertos(false);
                              }
                            }}
                            className="relative z-[10002] w-full rounded-t-3xl max-h-[82dvh] overflow-y-auto pb-[calc(1rem+env(safe-area-inset-bottom,0px))] bg-[#0D1526] border-t border-slate-800/60 shadow-cobalt-3 p-4 text-slate-200 select-none"
                          >
                            <div className="w-12 h-1.5 rounded-full bg-slate-700/70 mx-auto mb-3" />
                            <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-white/[0.06]">
                              <div className="flex items-center gap-2 min-w-0">
                                <SlidersHorizontal className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                <span className="text-sm font-semibold text-slate-100">Filtros de Notas</span>
                                <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 leading-none">
                                  {totalVisiblesNotas}/{notasRaw.length}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {hayFiltrosActivos && (
                                  <button
                                    type="button"
                                    onClick={limpiarTodosLosFiltros}
                                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-slate-300 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 transition cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                                    <span>Limpiar</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setFiltrosNotasAbiertos(false)}
                                  className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                                  aria-label="Cerrar filtros"
                                >
                                  <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <div className="space-y-4">
                              <div className="space-y-2">
                                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                  <Sparkles className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                                  <span>Tipo y Atributos</span>
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {(
                                    [
                                      { id: 'FIJADAS' as const, label: 'Fijadas', Icon: Pin },
                                      { id: 'CHECKLIST' as const, label: 'Checklists', Icon: CheckSquare },
                                      { id: 'WISHLIST' as const, label: 'Wishlist', Icon: DollarSign },
                                      { id: 'VINCULADAS' as const, label: 'Vinculadas', Icon: Link2 },
                                      { id: 'ADJUNTOS' as const, label: 'Adjuntos', Icon: Paperclip }
                                    ]
                                  ).map(({ id, label, Icon }) => {
                                    const activo = subFiltros.includes(id);
                                    return (
                                      <button
                                        key={id}
                                        type="button"
                                        onClick={() => handleToggleSubFiltro(id)}
                                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer border ${
                                          activo
                                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                            : 'bg-white/[0.02] text-slate-300 border-white/[0.06]'
                                        }`}
                                      >
                                        <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                                        <span>{label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="space-y-2">
                                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                                  <Palette className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                                  <span>Color / Tono</span>
                                </span>
                                <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar pr-0.5">
                                  {TONOS_16.map((tono) => {
                                    const activo = colorFiltro === tono.id;
                                    return (
                                      <button
                                        key={tono.id}
                                        type="button"
                                        onClick={() => setColorFiltro(tono.id)}
                                        className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium flex items-center gap-2 transition cursor-pointer border ${
                                          activo
                                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                            : 'bg-white/[0.02] text-slate-300 border-white/[0.06]'
                                        }`}
                                      >
                                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${tono.dot}`} />
                                        <span className="truncate">{tono.label.split(' / ')[0]}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </motion.div>
                        </div>
                      )}
                    </AnimatePresence>,
                    document.body
                  )}
              </div>

              {/* Botón Reset Rápido Condicional */}
              {hayFiltrosActivos && (
                <button
                  type="button"
                  id="btn-limpiar-filtros-notas"
                  onClick={limpiarTodosLosFiltros}
                  className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-rose-300 bg-transparent hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
                  title="Restablecer todos los filtros (Atajo: X)"
                  aria-label="Restablecer filtros"
                >
                  <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}

              <span
                role="separator"
                aria-orientation="vertical"
                className="hidden sm:block w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
              />

              {/* Conmutador de Vista Compacto (Masonry / Lista) */}
              <div
                role="group"
                aria-label="Modo de visualización de notas"
                className="h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 shrink-0"
              >
                <button
                  type="button"
                  id="btn-vista-notas-masonry"
                  onClick={() => {
                    triggerHaptic('selection');
                    setModoVista('masonry');
                  }}
                  aria-pressed={modoVista === 'masonry'}
                  className={`relative h-6 w-6 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    modoVista === 'masonry' ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                  title="Vista Mosaico Dinámico (Masonry Grid)"
                  aria-label="Vista Mosaico"
                >
                  {modoVista === 'masonry' && (
                    <motion.span
                      layoutId="notas-vista-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-md bg-sky-500/15 border border-sky-500/30 shadow-sm"
                    />
                  )}
                  <Layers className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  id="btn-vista-notas-lista"
                  onClick={() => {
                    triggerHaptic('selection');
                    setModoVista('lista');
                  }}
                  aria-pressed={modoVista === 'lista'}
                  className={`relative h-6 w-6 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                    modoVista === 'lista' ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                  title="Vista Lista Compacta"
                  aria-label="Vista Lista"
                >
                  {modoVista === 'lista' && (
                    <motion.span
                      layoutId="notas-vista-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-md bg-sky-500/15 border border-sky-500/30 shadow-sm"
                    />
                  )}
                  <FileText className="relative z-10 w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

              <span
                role="separator"
                aria-orientation="vertical"
                className="w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
              />

              {/* Acción Primaria Única en Cobalt: + Nueva Nota */}
              <button
                type="button"
                id="btn-nueva-nota-principal"
                onClick={() => {
                  setNotaEnEdicion(null);
                  setModalAbierto(true);
                }}
                className="min-h-[44px] sm:min-h-0 sm:h-7 px-3 sm:px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
                title="Crear nota detallada con modal 360°"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Nueva</span>
                <span className="hidden sm:inline">Nota</span>
              </button>
            </div>
          </div>
        </header>

        {/* Carrusel Deslizable de Blocks para Móviles (< md) */}
        <CarruselCuadernosMovil
          blockActivo={blockActivo}
          setBlockActivo={setBlockActivo}
          bloquesUnicos={bloquesUnicos}
          conteoPorBlock={conteoPorBlock}
          cuadernosMeta={catalogoCuadernosMeta}
          onAbrirModalCrear={() => setModalCrearCuadernoAbierto(true)}
          onAbrirDrawerMovil={() => setDrawerCuadernosMovilAbierto(true)}
        />

        {/* DISPARADOR MÓVIL DE CREACIÓN RÁPIDA CON SHINYTEXT (REQ-UI-28) */}
        <div className="md:hidden shrink-0 px-3 pt-1.5 pb-0.5">
          <button
            type="button"
            id="trigger-crear-nota-rapida"
            onClick={() => {
              setNotaEnEdicion(null);
              setModalAbierto(true);
            }}
            className="w-full min-h-[44px] text-sm text-slate-400 border border-dashed border-slate-800 hover:border-sky-500/50 rounded-xl px-3 flex items-center justify-between gap-2 bg-[#0D1526]/90 active:scale-[0.98] transition-[transform,border-color,color] cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-hidden">
              <Sparkles className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
              <ShinyText
                text={
                  blockActivo && blockActivo !== '__sin_block__'
                    ? `Nota rápida en "${blockActivo}"...`
                    : 'Escribe una nota rápida...'
                }
                disabled={false}
                speed={3}
                color="#94a3b8"
                shineColor="#38bdf8"
                className="text-sm font-medium text-slate-400 truncate max-w-full"
              />
            </div>
            <span className="min-w-[40px] min-h-[40px] flex items-center justify-center -mr-1.5 text-sky-400 shrink-0">
              <Plus className="w-4 h-4" strokeWidth={1.75} />
            </span>
          </button>
        </div>

        {/* CONTENEDOR EXPANDIBLE DE CREACIÓN RÁPIDA (Bento Capsule - DESKTOP) */}
        <div className="hidden md:block shrink-0 w-full max-w-2xl mx-auto px-4 pt-2 pb-1 z-10">
          <div
            id="quick-note-box"
            className={`bg-[#0D1526]/90 hover:bg-[#0D1526] rounded-xl border border-slate-800/80 hover:border-sky-500/40 relative overflow-hidden group transition-colors duration-200 ${
              quickExpanded ? 'max-h-[700px]' : 'min-h-[44px]'
            }`}
          >
            {/* ESTADO COLAPSADO */}
            {!quickExpanded ? (
              <div
                id="quick-note-collapsed"
                onClick={() => setQuickExpanded(true)}
                className="min-h-[44px] px-3 flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-center gap-2.5 text-slate-400 text-xs font-medium flex-1 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                  <ShinyText
                    text={
                      blockActivo && blockActivo !== '__sin_block__'
                        ? `Tomar nota en Block "${blockActivo}"...`
                        : 'Escribe una nota rápida, checklist o escribe @...'
                    }
                    disabled={false}
                    speed={3}
                    color="#94a3b8"
                    shineColor="#38bdf8"
                    className="text-sm font-medium text-slate-400 truncate"
                  />
                </div>
                <div className="flex items-center gap-1 shrink-0 text-slate-400">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuickTipo('checklist');
                      setQuickExpanded(true);
                    }}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800/80 hover:text-sky-300 transition-colors cursor-pointer"
                    title="Nueva lista de verificación"
                    aria-label="Nueva lista de verificación"
                  >
                    <CheckSquare className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuickTipo('wishlist');
                      setQuickExpanded(true);
                    }}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg hover:bg-slate-800/80 hover:text-purple-300 transition-colors cursor-pointer"
                    title="Nuevo deseo / wishlist"
                    aria-label="Nuevo deseo"
                  >
                    <DollarSign className="w-4 h-4 text-purple-400" strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ) : (
              /* ESTADO EXPANDIDO */
              <div id="quick-note-expanded" className="flex flex-col p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    id="quick-note-title"
                    placeholder="Título de la nota..."
                    value={quickTitulo}
                    onChange={(e) => setQuickTitulo(e.target.value)}
                    className="w-full text-sm font-bold text-slate-100 placeholder-slate-500 bg-transparent border-none outline-none focus:ring-0 p-0"
                  />
                  <button
                    type="button"
                    id="quick-note-pin-btn"
                    onClick={() => setQuickEsFijada(!quickEsFijada)}
                    className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition active:scale-90 cursor-pointer shrink-0 ${
                      quickEsFijada
                        ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
                        : 'text-slate-400 hover:text-amber-400 hover:bg-slate-800'
                    }`}
                    title="Fijar nota en la parte superior"
                    aria-label="Fijar nota"
                  >
                    <Pin className={`w-4 h-4 ${quickEsFijada ? 'fill-amber-400 rotate-45' : ''}`} strokeWidth={1.75} />
                  </button>
                </div>

                {/* Badges de Modo & Block */}
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      id="quick-mode-text-btn"
                      onClick={() => setQuickTipo('texto')}
                      className={`px-2.5 py-1 rounded-lg font-bold transition inline-flex items-center gap-1.5 cursor-pointer ${
                        quickTipo === 'texto'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                      <span>Nota</span>
                    </button>
                    <button
                      type="button"
                      id="quick-mode-check-btn"
                      onClick={() => setQuickTipo('checklist')}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition inline-flex items-center gap-1.5 cursor-pointer ${
                        quickTipo === 'checklist'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-sky-400" />
                      <span>Checklist</span>
                    </button>
                    <button
                      type="button"
                      id="quick-mode-wishlist-btn"
                      onClick={() => setQuickTipo('wishlist')}
                      className={`px-2.5 py-1 rounded-lg font-semibold transition inline-flex items-center gap-1.5 cursor-pointer ${
                        quickTipo === 'wishlist'
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <DollarSign className="w-3.5 h-3.5 text-purple-400" />
                      <span>WishList</span>
                    </button>
                  </div>

                  {blockActivo && blockActivo !== '__sin_block__' && (
                    <span className="text-[10px] font-semibold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-md flex items-center gap-1">
                      <BookOpen className="w-3 h-3 text-sky-400" />
                      <span>{blockActivo}</span>
                    </span>
                  )}
                </div>

                {/* Campos Wishlist */}
                {quickTipo === 'wishlist' && (
                  <div
                    id="quick-note-wishlist-fields"
                    className="flex flex-col space-y-2 p-2.5 rounded-xl bg-purple-950/20 border border-purple-900/40 text-xs"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-purple-300 uppercase tracking-wider mb-1">
                          Costo Estimado
                        </label>
                        <div className="flex items-center gap-1">
                          <select
                            id="quick-wishlist-moneda"
                            value={quickWishlistMoneda}
                            onChange={(e) => setQuickWishlistMoneda(e.target.value as 'PEN' | 'USD')}
                            className="text-xs font-bold rounded-lg bg-slate-900 border border-purple-700/60 px-2 py-1 text-slate-100 outline-none"
                          >
                            <option value="PEN">S/</option>
                            <option value="USD">$</option>
                          </select>
                          <input
                            type="number"
                            id="quick-wishlist-costo"
                            step="0.01"
                            min="0"
                            value={quickWishlistCosto || ''}
                            onKeyDown={(e) => {
                              if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                            }}
                            onChange={(e) => {
                              const n = parseFloat(e.target.value);
                              setQuickWishlistCosto(Number.isFinite(n) && n >= 0 ? n : 0);
                            }}
                            placeholder="0.00"
                            className="w-full text-base sm:text-xs font-mono font-bold rounded-lg bg-slate-900 border border-purple-700/60 px-2.5 py-1 text-slate-100 outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-purple-300 uppercase tracking-wider mb-1">
                          Nivel de Deseo
                        </label>
                        <select
                          id="quick-wishlist-nivel"
                          value={quickWishlistNivel}
                          onChange={(e) => setQuickWishlistNivel(e.target.value)}
                          className="w-full text-base sm:text-xs font-semibold rounded-lg bg-slate-900 border border-purple-700/60 px-2 py-1 text-slate-100 outline-none"
                        >
                          <option value="Alta">Alta Prioridad</option>
                          <option value="Media">Media</option>
                          <option value="Baja">Baja / Capricho</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-purple-300 uppercase tracking-wider mb-1">
                          Enlace de Referencia
                        </label>
                        <input
                          type="url"
                          id="quick-wishlist-enlace"
                          placeholder="https://..."
                          value={quickWishlistEnlace}
                          onChange={(e) => setQuickWishlistEnlace(e.target.value)}
                          className="w-full text-base sm:text-xs rounded-lg bg-slate-900 border border-purple-700/60 px-2.5 py-1 text-slate-100 outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Área de Texto Libre */}
                <div id="quick-note-text-container">
                  <textarea
                    id="quick-note-content"
                    rows={3}
                    value={quickContenido}
                    onChange={(e) => setQuickContenido(e.target.value)}
                    placeholder="Escribe tus notas, reflexiones o detalles... Escribe @ para vincular con Proyectos o Tareas..."
                    className="w-full text-base sm:text-xs text-slate-200 placeholder-slate-400 bg-transparent border-none outline-none focus:ring-0 p-0 resize-none custom-scrollbar leading-relaxed"
                  />
                </div>

                {/* Área de Checklist Dinámica */}
                {quickTipo === 'checklist' && (
                  <div id="quick-note-checklist-container" className="flex flex-col space-y-2">
                    <div id="quick-note-checklist-list" className="space-y-1.5 max-h-48 overflow-y-auto custom-scrollbar">
                      {quickChecklistItems.map((chk, idx) => (
                        <div key={chk.id} className="flex items-center gap-2 text-xs">
                          <CheckSquare className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                          <span className="text-slate-200 flex-1">{chk.texto}</span>
                          <button
                            type="button"
                            onClick={() => setQuickChecklistItems(quickChecklistItems.filter((_, i) => i !== idx))}
                            aria-label={`Quitar ítem ${chk.texto}`}
                            className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 text-slate-400 hover:text-rose-400 flex items-center justify-center rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <Plus className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <input
                        type="text"
                        id="quick-note-new-item-input"
                        value={quickNuevoCheckItem}
                        onChange={(e) => setQuickNuevoCheckItem(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAgregarCheckItem();
                          }
                        }}
                        placeholder="Elemento de lista... (Presiona Enter)"
                        className="w-full text-base sm:text-xs text-slate-200 placeholder-slate-400 bg-transparent border-none outline-none focus:ring-0 p-0"
                      />
                      <button
                        type="button"
                        onClick={handleAgregarCheckItem}
                        className="min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded-md text-xs sm:text-[11px] font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 transition cursor-pointer"
                      >
                        Agregar
                      </button>
                    </div>
                  </div>
                )}

                {/* Fila de Etiquetas Rápidas */}
                <div id="quick-note-tags-container" className="relative pt-2 border-t border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mr-1 flex items-center gap-1">
                      <Tag className="w-3 h-3" strokeWidth={1.75} />
                      <span>Tags:</span>
                    </span>
                    <div id="quick-note-tags-list" className="flex flex-wrap items-center gap-1.5">
                      {quickTags.map((t) => (
                        <span
                          key={t}
                          className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-400 border border-amber-500/20"
                        >
                          #{t}
                          <button
                            type="button"
                            onClick={() => setQuickTags(quickTags.filter((x) => x !== t))}
                            aria-label={`Quitar etiqueta ${t}`}
                            className="hover:text-rose-400 cursor-pointer flex items-center"
                          >
                            <X className="w-3 h-3" strokeWidth={1.75} />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="relative inline-block flex-1 min-w-[140px]">
                      <input
                        type="text"
                        id="quick-note-new-tag-input"
                        value={quickNuevoTag}
                        onChange={(e) => setQuickNuevoTag(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAgregarTagQuick(quickNuevoTag);
                          }
                        }}
                        placeholder="+ Añadir etiqueta (Enter)..."
                        className="w-full text-base sm:text-xs text-slate-200 placeholder-slate-400 bg-transparent border-none outline-none focus:ring-0 p-1"
                      />
                    </div>
                  </div>
                </div>

                {/* Barra Inferior de Acciones y Paleta de Colores */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800">
                  <div className="relative inline-block" id="quick-note-color-picker-wrap">
                    <button
                      type="button"
                      id="quick-note-btn-palette"
                      onClick={() => setQuickColorPickerAbierto(!quickColorPickerAbierto)}
                      className="min-h-[36px] px-2.5 rounded-xl border border-slate-800/80 hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-colors flex items-center justify-center gap-1.5 text-slate-300 cursor-pointer"
                      title="Seleccionar tono de nota"
                      aria-label="Seleccionar tono de nota"
                    >
                      <span className="w-3.5 h-3.5 rounded-full bg-sky-400/80 border border-sky-300/60 inline-block"></span>
                      <span id="quick-note-color-label" className="text-[11px] font-semibold hidden sm:inline">Color</span>
                      <ChevronDown className="w-3 h-3 text-slate-400" strokeWidth={1.75} />
                    </button>

                    {quickColorPickerAbierto && (
                      <div
                        id="quick-note-color-picker-popover"
                        className="absolute left-0 bottom-full mb-2 w-48 max-w-[calc(100vw-24px)] bg-[#0D1526] rounded-xl shadow-cobalt-3 border border-slate-800/80 p-2 z-50 transition-opacity duration-150 ease-out"
                      >
                        <div className="text-[10px] font-bold text-slate-400 px-2 py-1 uppercase tracking-wider">Tono de Nota</div>
                        <div className="grid grid-cols-4 gap-1.5 p-1">
                          {['default', 'emerald', 'indigo', 'amber', 'rose', 'sky', 'violet', 'slate'].map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => {
                                setQuickColor(col);
                                setQuickColorPickerAbierto(false);
                              }}
                              aria-label={`Color ${col}`}
                              className="flex flex-col items-center gap-1 p-1 rounded-lg hover:bg-slate-800 transition-transform duration-150 active:scale-90 hover:scale-110 cursor-pointer"
                            >
                              <span className={`w-5 h-5 rounded-full border border-slate-600 transition-transform ${COLOR_SWATCH_BG_MAP[col] || 'bg-slate-700'} ${quickColor === col ? 'ring-2 ring-white/60 scale-110 shadow-sm' : ''}`} />
                              <span className="text-[9px] text-slate-400 capitalize">{col.slice(0, 4)}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setQuickExpanded(false)}
                      className="min-h-[36px] sm:min-h-0 px-3 py-1 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-[transform,colors] duration-150 active:scale-95 cursor-pointer"
                    >
                      Cerrar
                    </button>
                    <button
                      type="button"
                      onClick={handleGuardarQuickNota}
                      className="min-h-[44px] sm:min-h-0 px-4 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm kinetic-btn-tactile cursor-pointer"
                    >
                      Guardar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CONTENEDOR DE SCROLL: NOTAS FIJADAS Y OTRAS NOTAS */}
        <div id="contenedor-scroll-notas" className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scrollbar px-2.5 sm:px-6 pt-2 sm:pt-3 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 space-y-3.5 sm:space-y-6">
          {/* SECCIÓN: NOTAS FIJADAS */}
          {notasFijadas.length > 0 && (
            <div id="seccion-notas-fijadas" className="space-y-2.5 sm:space-y-3">
              <div className="flex items-center gap-2 px-1">
                <span className="text-xs font-black uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Pin className="w-3.5 h-3.5 text-amber-500 rotate-45" strokeWidth={1.75} />
                  Fijadas
                </span>
                <span
                  id="badge-count-fijadas"
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-amber-950/60 text-amber-300 border border-amber-500/30"
                >
                  {notasFijadas.length}
                </span>
              </div>

              <div
                id="grid-notas-fijadas"
                className={modoVista === 'masonry' ? 'columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-2.5 sm:gap-4 space-y-2.5 sm:space-y-4' : 'flex flex-col gap-2'}
              >
                {notasFijadas.map((nota) => (
                  <TarjetaNota
                    key={nota.id}
                    nota={nota}
                    modoVista={modoVista}
                    onEditar={handleEditar}
                    onEliminar={handleEliminarNota}
                    onConvertirEnGasto={handleAbrirConvertirGasto}
                    onAbrirLightbox={handleAbrirLightbox}
                  />
                ))}
              </div>
            </div>
          )}

          {/* SECCIÓN: OTRAS NOTAS */}
          {notasOtras.length > 0 && (
            <div id="seccion-notas-otras" className="space-y-3">
              {notasFijadas.length > 0 && (
                <div id="header-notas-otras" className="flex items-center gap-2 px-1">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                    Otras Notas
                  </span>
                  <span
                    id="badge-count-otras"
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-slate-800 text-slate-300 border border-slate-700/60"
                  >
                    {notasOtras.length}
                  </span>
                </div>
              )}

              <div
                id="grid-notas-otras"
                className={modoVista === 'masonry' ? 'columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-2.5 sm:gap-4 space-y-2.5 sm:space-y-4' : 'flex flex-col gap-2'}
              >
                {notasOtras.map((nota) => (
                  <TarjetaNota
                    key={nota.id}
                    nota={nota}
                    modoVista={modoVista}
                    onEditar={handleEditar}
                    onEliminar={handleEliminarNota}
                    onConvertirEnGasto={handleAbrirConvertirGasto}
                    onAbrirLightbox={handleAbrirLightbox}
                  />
                ))}
              </div>
            </div>
          )}

          {/* SECCIÓN COLAPSABLE: WISHLIST CONSEGUIDOS / ARCHIVADOS */}
          {notasConseguidasWishlist.length > 0 && (
            <div id="wrapper-conseguidos-wishlist" className="space-y-3 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setMostrarConseguidos(!mostrarConseguidos)}
                className="flex items-center justify-between w-full py-2 px-3 rounded-xl bg-slate-900/60 hover:bg-slate-800/50 transition border border-slate-800 text-xs font-bold text-slate-300 active:scale-[0.99] cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-lg bg-emerald-950/60 text-emerald-400 flex items-center justify-center text-[11px] font-black border border-emerald-500/30">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                  <span>Deseos Conseguidos / Archivados</span>
                  <span
                    id="badge-count-conseguidos-wishlist"
                    className="px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-bold bg-emerald-900/40 text-emerald-300"
                  >
                    {notasConseguidasWishlist.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-slate-400">
                  <span className="text-[11px] font-normal hidden sm:inline" id="label-toggle-conseguidos-wishlist">
                    {mostrarConseguidos ? 'Ocultar' : 'Mostrar'}
                  </span>
                  <span id="chevron-conseguidos-wishlist">
                    {mostrarConseguidos ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </div>
              </button>

              {mostrarConseguidos && (
                <div
                  id="grid-conseguidos-wishlist"
                  className={modoVista === 'masonry' ? 'columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-4 space-y-4 pt-1' : 'flex flex-col gap-2 pt-1'}
                >
                  {notasConseguidasWishlist.map((nota) => (
                    <TarjetaNota
                      key={nota.id}
                      nota={nota}
                      modoVista={modoVista}
                      onEditar={handleEditar}
                      onEliminar={handleEliminarNota}
                      onConvertirEnGasto={handleAbrirConvertirGasto}
                      onAbrirLightbox={handleAbrirLightbox}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ESTADO VACÍO EDITORIAL UNIFICADO (REQ-UX-NOTAS-04) */}
          {notasFijadas.length === 0 && notasOtras.length === 0 && notasConseguidasWishlist.length === 0 && (() => {
            const tieneFiltrosActivosVista = Boolean(busqueda.trim()) || filtrosSecundariosActivosCount > 0;
            return (
              <div
                id="notas-empty-state"
                className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full my-8"
              >
                {tieneFiltrosActivosVista ? (
                  <Search className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <FileText className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <h3 className="text-sm font-semibold text-slate-200 mb-1">
                  {tieneFiltrosActivosVista
                    ? 'Sin resultados con los filtros activos'
                    : blockActivo === '__sin_block__'
                      ? 'Sin notas sueltas'
                      : blockActivo
                        ? `No hay notas en "${blockActivo}"`
                        : 'Tu espacio de notas está vacío'}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  {tieneFiltrosActivosVista
                    ? 'No se encontraron notas que coincidan con tu búsqueda, etiquetas, tono o atributos seleccionados.'
                    : blockActivo
                      ? 'Crea tu primera nota dentro de este cuaderno para empezar a organizar tus ideas.'
                      : 'Captura ideas rápidas, checklists, deseos y archivos vinculados a tus proyectos.'}
                </p>
                {tieneFiltrosActivosVista ? (
                  <button
                    type="button"
                    onClick={limpiarTodosLosFiltros}
                    className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Limpiar filtros</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setNotaEnEdicion(null);
                      setModalAbierto(true);
                    }}
                    className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    <span>Nueva Nota</span>
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Modal Declarativo Bento Único para Transacción de Deseo (Single Instance) */}
      {notaParaConvertirGasto && (
        <ModalConvertirWishlistGasto
          isOpen={true}
          onClose={() => setNotaParaConvertirGasto(null)}
          onConfirmar={handleConfirmarConvertirGasto}
          onConfirmarCuotas={handleConfirmarConvertirCuotas}
          notaTitulo={notaParaConvertirGasto.titulo}
          costoEstimado={Number(notaParaConvertirGasto.wishlist_json?.costoEstimado || 0)}
          moneda={notaParaConvertirGasto.wishlist_json?.moneda || 'PEN'}
        />
      )}

      {/* Modal 360° Completo */}
      <EditorNotaModal
        isOpen={modalAbierto}
        nota={notaEnEdicion}
        initialBlock={blockActivo && blockActivo !== '__sin_block__' ? blockActivo : undefined}
        blocksDisponibles={bloquesUnicos}
        etiquetasDisponibles={catalogoEtiquetas}
        onClose={() => {
          setModalAbierto(false);
          setNotaEnEdicion(null);
        }}
      />

      {/* Lightbox Único Compartido (lazy-loaded bajo demanda) */}
      {lightboxState !== null && (
        <Suspense fallback={null}>
          <LightboxAdjuntoModal
            isOpen={true}
            adjuntos={lightboxState.adjuntos}
            indiceInicial={lightboxState.indice}
            onClose={() => setLightboxState(null)}
          />
        </Suspense>
      )}

      {/* Modal Declarativo de Creación de Cuadernos */}
      <ModalCrearCuaderno
        isOpen={modalCrearCuadernoAbierto}
        onClose={() => setModalCrearCuadernoAbierto(false)}
        onGuardar={handleGuardarCuaderno}
        nombresExistentes={bloquesUnicos}
      />

      {/* Toast Notificación Reactiva Local-First */}
      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-14 sm:top-5 right-3 sm:right-5 left-3 sm:left-auto z-[10010] flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-[#0D1526]/95 border border-emerald-500/40 text-emerald-300 text-xs font-semibold shadow-[0_10px_25px_-5px_rgba(2,6,23,0.85)] backdrop-blur-sm transition-opacity duration-200 ease-out"
        >
          <Check className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={2} />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
};
