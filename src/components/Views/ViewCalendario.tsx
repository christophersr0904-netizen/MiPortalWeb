/**
 * ============================================================================
 * ARCHIVO: src/components/Views/ViewCalendario.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FEAT-CAL-01 / CAL-02 / CAL-03 / REQ-UX-CAL-04
 * DESCRIPCIÓN: Vista dedicada de Calendario Maestro con toolbar unificada de
 *              1 línea, selector de Capas (Notion/Linear), Time-Blocking Pro,
 *              espejo solo-lectura Google Calendar y motor Pomodoro integrado.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { DURATION_MICRO, EASE_IOS, EASE_IOS_EXIT, SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  RotateCcw,
  X,
  Plus,
  Clock,
  CheckSquare,
  Activity,
  RefreshCw,
  Layers,
  Flame,
  Flag,
  Wallet,
  Calendar,
  Moon,
  PanelRight,
  Check,
  TrendingDown,
  TrendingUp,
  ExternalLink,
  Undo2,
  List,
  Inbox,
  CalendarCheck,
  CalendarOff,
  LogOut
} from 'lucide-react';
import {
  useCalendarEngine,
  obtenerRangoVisible,
  type CalendarEntityType,
  type CalendarEventItem,
  type CalendarSlotPrefill,
  type CalendarViewMode
} from '../../hooks/useCalendarEngine';
import { usePomodoroMeta } from '../../context/PomodoroGlobalContext';
import { construirParamsPomodoroDesdeEvento } from '../../utils/calendarPomodoroHelpers';
import { sumarMinutosAHora } from '../../hooks/useDailySchedule';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { obtenerSimboloMoneda, type MonedaProyecto } from '../../utils/monedaHelpers';
import type { ActividadPersonal, AlcanceRecurrencia, GastoRecord, IngresoRecord } from '../../types';
import { ModalDoDAdvertencia } from '../Modals/ModalDoDAdvertencia';
import { ModalAlcanceRecurrencia } from '../Modals/ModalAlcanceRecurrencia';
import { CalendarMobileBacklogSheet } from '../Calendario/CalendarMobileBacklogSheet';
import { CalendarCapacityBar } from '../Calendario/CalendarCapacityBar';
import { calcularHuecosLibresDia } from '../../utils/calendarHuecosHelpers';
import { calcularFechaManana } from '../../utils/calendarReprogramacionHelpers';
import {
  autorizarGoogleCalendarOAuth,
  consultarEstadoGoogleCalendarBackend,
  desconectarGoogleCalendar,
  obtenerEstadoConexionGoogleCalendar,
  suscribirEstadoGoogleCalendar,
  type EstadoConexionGoogleCalendar,
  type PayloadActualizarEventoExternoGCal
} from '../../services/calendarSyncService';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import { crearTarea } from '../../services/tareasService';
import { generarCodigoCorrelativoSeguro } from '../../utils/entityNormalizer';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import type { VistaGlobal } from '../Layout/HeaderMaestro';
import {
  MESES_ES,
  formatearFechaCortaEs
} from '../Calendario/calendarStyles';
import {
  CalendarEventPopover,
  type PopoverAnchorPosition
} from '../Calendario/CalendarEventPopover';
import {
  CalendarTimeGrid,
  type EmptySlotSelection
} from '../Calendario/CalendarTimeGrid';
import { CalendarMonthGrid } from '../Calendario/CalendarMonthGrid';
import {
  CalendarMobileAgenda,
  CalendarMobileWeekStrip
} from '../Calendario/CalendarMobileAgenda';
import type { MarcadorEjecucionReal } from '../../utils/calendarMarcadoresHelpers';
import type { FranjaSuenoCalendario } from '../../utils/calendarSuenoHelpers';
import type { SiestaRecord } from '../../types';

const EMPTY_MARCADORES_EJECUCION: MarcadorEjecucionReal[] = [];
const EMPTY_FRANJAS_SUENO: FranjaSuenoCalendario[] = [];
const EMPTY_SIESTAS_DIA: SiestaRecord[] = [];
import { CalendarMobileTimeline } from '../Calendario/CalendarMobileTimeline';
import {
  CalendarBacklogPanel,
  type CalendarDragPayload
} from '../Calendario/CalendarBacklogPanel';
import { CalendarDatePickerPopover } from '../Calendario/CalendarDatePickerPopover';
import {
  obtenerLimitesJornadaDesdeSueno,
  siestasAIntervalosBloqueados
} from '../../utils/calendarSuenoHelpers';
import {
  abrirModalControlSueno,
  desplazarFechaIso
} from '../../utils/suenoUiHelpers';

export interface ViewCalendarioProps {
  fechaInicial?: string | null;
  tareaEnfocarId?: string | null;
  onDeepLinkConsumido?: () => void;
  onAbrirTarea?: (tareaId: string) => void;
  onCrearTareaConDetalles?: (prefill: CalendarSlotPrefill) => void;
  onAbrirActividad?: (actividad: ActividadPersonal, fechaOcurrencia?: string) => void;
  onCrearActividadConDetalles?: (prefill: CalendarSlotPrefill) => void;
  onAbrirGasto?: (gasto?: GastoRecord | null, prefill?: CalendarSlotPrefill) => void;
  onAbrirIngreso?: (ingreso?: IngresoRecord | null, prefill?: CalendarSlotPrefill) => void;
  onNavegarVista?: (vista: VistaGlobal) => void;
}

type LayerKey = 'tarea' | 'actividad' | 'habito' | 'hito' | 'finanzas' | 'externo_gcal' | 'sueno';

interface LayerDefinition {
  key: LayerKey;
  label: string;
  entities: CalendarEntityType[];
  iconColorClass: string;
}

const CAPAS_CALENDARIO: LayerDefinition[] = [
  { key: 'tarea', label: 'Tareas', entities: ['tarea'], iconColorClass: 'text-sky-400' },
  { key: 'actividad', label: 'Actividades', entities: ['actividad'], iconColorClass: 'text-indigo-300' },
  { key: 'habito', label: 'Hábitos', entities: ['habito'], iconColorClass: 'text-teal-400' },
  { key: 'hito', label: 'Hitos WBS', entities: ['hito'], iconColorClass: 'text-violet-300' },
  { key: 'finanzas', label: 'Finanzas', entities: ['gasto', 'ingreso'], iconColorClass: 'text-amber-300/90' },
  { key: 'externo_gcal', label: 'Google Calendar', entities: ['externo_gcal'], iconColorClass: 'text-slate-400' },
  { key: 'sueno', label: 'Descanso y Sueno', entities: ['sueno'], iconColorClass: 'text-indigo-300' }
];

const ENTIDADES_ENFOQUE: ReadonlySet<CalendarEntityType> = new Set([
  'tarea',
  'actividad',
  'habito'
]);

function renderIconoCapa(key: LayerKey, colorClass: string) {
  const cls = `w-3.5 h-3.5 shrink-0 ${colorClass}`;
  switch (key) {
    case 'tarea':
      return <CheckSquare className={cls} strokeWidth={1.75} />;
    case 'actividad':
      return <Activity className={cls} strokeWidth={1.75} />;
    case 'habito':
      return <Flame className={cls} strokeWidth={1.75} />;
    case 'hito':
      return <Flag className={cls} strokeWidth={1.75} />;
    case 'finanzas':
      return <Wallet className={cls} strokeWidth={1.75} />;
    case 'externo_gcal':
      return <Calendar className={cls} strokeWidth={1.75} />;
    case 'sueno':
      return <Moon className={cls} strokeWidth={1.75} />;
  }
}

export const ViewCalendario: React.FC<ViewCalendarioProps> = ({
  fechaInicial,
  tareaEnfocarId: _tareaEnfocarId,
  onDeepLinkConsumido,
  onAbrirTarea,
  onCrearTareaConDetalles,
  onAbrirActividad,
  onCrearActividadConDetalles,
  onAbrirGasto,
  onAbrirIngreso,
  onNavegarVista
}) => {
  const {
    fechaAncla,
    vista,
    setVista,
    rango,
    filtrosEntidad,
    toggleFiltroEntidad,
    resetFiltros,
    irAHoy,
    irAnterior,
    irSiguiente,
    irAFecha,
    seleccionarFecha,
    todosEventos,
    eventosPorFecha,
    marcadoresEjecucionPorFecha,
    mapaRegistrosSuenoRango,
    planSuenoConfig,
    franjasSuenoPorFecha,
    siestasPorFecha,
    tareasPorAgendar,
    tareasVencidasReprogramar,
    tareasSinHora,
    cargaDiariaPorFecha,
    preferenciasCalendario,
    guardarPreferenciasCalendario,
    gcalExternoEstado,
    sincronizarGoogleCalendarBidireccional,
    puedeDeshacer,
    deshacerUltimaAccion,
    toggleCompletarEvento,
    reprogramarEvento,
    agendarTareaDesdeBacklog,
    devolverTareaABacklog,
    crearEventoRapido,
    crearEventoGCal,
    editarEventoGCal,
    eliminarEventoGCal
  } = useCalendarEngine('semana');

  const [esMovil, setEsMovil] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [vistaMovil, setVistaMovil] = useState<'agenda' | 'horario'>('agenda');
  const [backlogSheetAbierto, setBacklogSheetAbierto] = useState(false);
  const [gcalMenuAbierto, setGcalMenuAbierto] = useState(false);
  const [gcalConectando, setGcalConectando] = useState(false);
  const [confirmandoDesconectarGcal, setConfirmandoDesconectarGcal] = useState(false);
  const confirmDesconectarTimerRef = useRef<number | null>(null);
  const [mostrarEncajeBacklog, setMostrarEncajeBacklog] = useState(false);
  const [gcalEstadoOAuth, setGcalEstadoOAuth] = useState<EstadoConexionGoogleCalendar>(() =>
    obtenerEstadoConexionGoogleCalendar()
  );
  const gcalMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      if (confirmDesconectarTimerRef.current !== null) {
        window.clearTimeout(confirmDesconectarTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!gcalMenuAbierto) {
      setConfirmandoDesconectarGcal(false);
    }
  }, [gcalMenuAbierto]);

  useEffect(() => {
    const unsub = suscribirEstadoGoogleCalendar(setGcalEstadoOAuth);
    void consultarEstadoGoogleCalendarBackend().catch(() => { });
    return unsub;
  }, []);

  useEffect(() => {
    if (!gcalMenuAbierto) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (esMovil) return;
      if (gcalMenuRef.current && !gcalMenuRef.current.contains(e.target as Node)) {
        setGcalMenuAbierto(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        setGcalMenuAbierto(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [gcalMenuAbierto, esMovil]);

  // Panel lateral "Por Agendar"
  const [panelBacklogAbierto, setPanelBacklogAbierto] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [activeDragPayload, setActiveDragPayload] = useState<CalendarDragPayload | null>(null);

  // Popover de Capas (Notion / Linear style) y Mini-Calendario Mes/Año
  const [capasAbierto, setCapasAbierto] = useState(false);
  const [datePickerAbierto, setDatePickerAbierto] = useState(false);
  const capasRef = useRef<HTMLDivElement>(null);

  // Popover de evento seleccionado
  const [eventoActivo, setEventoActivo] = useState<CalendarEventItem | null>(null);
  const [popoverAnchor, setPopoverAnchor] = useState<PopoverAnchorPosition | null>(null);
  const [procesandoCompletado, setProcesandoCompletado] = useState(false);

  // Mini-Popover de creación al vuelo de las entidades (Click-and-Drag o botón +)
  const [slotNuevo, setSlotNuevo] = useState<EmptySlotSelection | null>(null);
  const [tipoNuevoEvento, setTipoNuevoEvento] = useState<'tarea' | 'actividad' | 'gasto' | 'ingreso' | 'gcal'>('tarea');
  const [tituloNuevoEvento, setTituloNuevoEvento] = useState('');
  const [montoNuevoEvento, setMontoNuevoEvento] = useState('');
  const [ubicacionNuevoEvento, setUbicacionNuevoEvento] = useState('');
  const [monedaNuevoEvento, setMonedaNuevoEvento] = useState<MonedaProyecto>(
    preferenciasCalendario.monedaPredeterminada
  );
  const [creandoEvento, setCreandoEvento] = useState(false);
  const quickCreateRef = useRef<HTMLDivElement>(null);

  // Modales de integridad (DoD en tareas y Alcance en series recurrentes) (REQ-CALENDARIO-01)
  const [alertaDoD, setAlertaDoD] = useState<{
    evento: CalendarEventItem;
    pendientes: number;
    total: number;
  } | null>(null);
  const [reprogramacionRecurrentePendiente, setReprogramacionRecurrentePendiente] = useState<{
    evento: CalendarEventItem;
    nuevaFecha: string;
    nuevaHoraInicio: string;
    nuevaDuracionMinutos?: number;
    esResize: boolean;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const actualizar = () => setEsMovil(mq.matches);
    actualizar();
    mq.addEventListener('change', actualizar);
    return () => mq.removeEventListener('change', actualizar);
  }, []);

  // Consumo de deep-link de fecha desde Kanban / otros módulos (REQ-KANBAN-07)
  useEffect(() => {
    if (!fechaInicial) return;
    const fechaLimpia = String(fechaInicial).split('T')[0].trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(fechaLimpia)) {
      seleccionarFecha(fechaLimpia);
      if (!esMovil) {
        setVista('dia');
      }
    }
    onDeepLinkConsumido?.();
  }, [fechaInicial, esMovil, seleccionarFecha, setVista, onDeepLinkConsumido]);

  // Cierre por clic fuera / Escape para popover de Capas
  useEffect(() => {
    if (!capasAbierto) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (capasRef.current && !capasRef.current.contains(e.target as Node)) {
        setCapasAbierto(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        setCapasAbierto(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [capasAbierto]);

  // Cierre por clic fuera / Escape para mini-popover de creación rápida
  useEffect(() => {
    if (!slotNuevo) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (esMovil) return;
      if (quickCreateRef.current && !quickCreateRef.current.contains(e.target as Node)) {
        setSlotNuevo(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        setSlotNuevo(null);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [slotNuevo, esMovil]);

  // Motor Pomodoro Global Persistente (REQ-CALENDARIO-05)
  const { iniciarPomodoroParaTarea } = usePomodoroMeta();

  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const fechaAnclaIso = useMemo(() => formatFechaIsoLocal(fechaAncla), [fechaAncla]);

  const fechasSemanaMovil = useMemo(
    () => obtenerRangoVisible(fechaAncla, 'semana').fechas,
    [fechaAncla]
  );

  const mapaEventosPorId = useMemo(() => {
    const map = new Map<string, CalendarEventItem>();
    for (const ev of todosEventos) {
      map.set(ev.id, ev);
    }
    return map;
  }, [todosEventos]);

  const handleDeshacer = useCallback(async () => {
    const res = await deshacerUltimaAccion();
    if (res.ok) {
      mostrarToastCobalt(`Deshecho: ${res.mensaje || 'último cambio'}`, 'info');
    }
  }, [deshacerUltimaAccion]);

  // Atajos de teclado contextuales: Ctrl/Cmd+Z (Deshacer), D (Día), W (Semana), M (Mes), T (Hoy)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const esInput = Boolean(
        target &&
          (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
            target.isContentEditable ||
            target.getAttribute('contenteditable') === 'true')
      );
      if (esInput) return;

      // Ctrl + Z / Cmd + Z: Deshacer última edición en el calendario (REQ-FEAT-CAL-07)
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        const hayModalBloqueante =
          typeof document !== 'undefined' &&
          document.querySelectorAll('[aria-modal="true"]').length > 0;
        if (hayModalBloqueante || !puedeDeshacer) return;
        e.preventDefault();
        void handleDeshacer();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const hayModalAbierto =
        typeof document !== 'undefined' &&
        document.querySelectorAll('[role="dialog"], [aria-modal="true"]').length > 0;
      if (hayModalAbierto) return;

      const k = e.key.toLowerCase();
      if (k === 'd') {
        e.preventDefault();
        setVista('dia');
      } else if (k === 'w') {
        e.preventDefault();
        setVista('semana');
      } else if (k === 'm') {
        e.preventDefault();
        setVista('mes');
      } else if (k === 't') {
        e.preventDefault();
        irAHoy();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [setVista, irAHoy, puedeDeshacer, handleDeshacer]);

  // Título legible del periodo actual
  const tituloPeriodo = useMemo(() => {
    const mes = MESES_ES[fechaAncla.getMonth()] || '';
    const anio = fechaAncla.getFullYear();
    if (vista === 'dia' || esMovil) {
      return `${formatearFechaCortaEs(fechaAnclaIso)} ${anio}`;
    }
    if (vista === 'semana') {
      const fIni = rango.fechas[0];
      const fFin = rango.fechas[rango.fechas.length - 1];
      if (fIni && fFin) {
        const [, m1] = fIni.split('-').map(Number);
        const [, m2] = fFin.split('-').map(Number);
        if (m1 === m2) {
          return `${mes} ${anio}`;
        }
        return `${MESES_ES[m1 - 1]?.slice(0, 3)} – ${MESES_ES[m2 - 1]?.slice(0, 3)} ${anio}`;
      }
    }
    return `${mes} ${anio}`;
  }, [fechaAncla, fechaAnclaIso, vista, rango.fechas, esMovil]);

  // Contadores y estado de las 6 capas lógicas
  const conteoPorCapa = useMemo(() => {
    const map: Record<LayerKey, number> = {
      tarea: 0,
      actividad: 0,
      habito: 0,
      hito: 0,
      finanzas: 0,
      externo_gcal: 0,
      sueno: 0
    };
    for (const ev of todosEventos) {
      if (ev.entidad === 'gasto' || ev.entidad === 'ingreso') {
        map.finanzas += 1;
      } else {
        map[ev.entidad] += 1;
      }
    }
    return map;
  }, [todosEventos]);

  const estaCapaActiva = useCallback(
    (layer: LayerDefinition): boolean =>
      layer.entities.some((ent) => filtrosEntidad[ent]),
    [filtrosEntidad]
  );

  const capasActivasCount = useMemo(
    () => CAPAS_CALENDARIO.filter((layer) => estaCapaActiva(layer)).length,
    [estaCapaActiva]
  );

  const esPresetTodo = capasActivasCount === CAPAS_CALENDARIO.length;
  const esPresetEnfoque = useMemo(
    () =>
      filtrosEntidad.tarea &&
      filtrosEntidad.actividad &&
      filtrosEntidad.habito &&
      !filtrosEntidad.hito &&
      !filtrosEntidad.gasto &&
      !filtrosEntidad.ingreso &&
      !filtrosEntidad.externo_gcal,
    [filtrosEntidad]
  );

  const handleToggleCapa = useCallback(
    (layer: LayerDefinition) => {
      const actualmenteActiva = layer.entities.some((ent) => filtrosEntidad[ent]);
      const objetivo = !actualmenteActiva;
      for (const ent of layer.entities) {
        if (filtrosEntidad[ent] !== objetivo) {
          toggleFiltroEntidad(ent);
        }
      }
    },
    [filtrosEntidad, toggleFiltroEntidad]
  );

  const handleAplicarPresetEnfoque = useCallback(() => {
    const todasEntidades: CalendarEntityType[] = [
      'tarea',
      'actividad',
      'habito',
      'hito',
      'gasto',
      'ingreso',
      'externo_gcal'
    ];
    for (const ent of todasEntidades) {
      const debeEstarActiva = ENTIDADES_ENFOQUE.has(ent);
      if (filtrosEntidad[ent] !== debeEstarActiva) {
        toggleFiltroEntidad(ent);
      }
    }
  }, [filtrosEntidad, toggleFiltroEntidad]);

  const handleSeleccionarEvento = useCallback(
    (ev: CalendarEventItem, anchor: PopoverAnchorPosition) => {
      setSlotNuevo(null);
      setCapasAbierto(false);
      if (ev.entidad === 'sueno') {
        triggerHaptic('light');
        abrirModalControlSueno({ fechaClave: ev.fecha, tabInicial: 'HOY' });
        return;
      }
      setEventoActivo(ev);
      setPopoverAnchor(anchor);
    },
    []
  );

  const handleCerrarPopover = useCallback(() => {
    setEventoActivo(null);
    setPopoverAnchor(null);
  }, []);

  const handleDropItem = useCallback(
    async (payload: CalendarDragPayload, nuevaFecha: string, nuevaHoraInicio: string) => {
      if (payload.kind === 'backlog-tarea') {
        const ok = await agendarTareaDesdeBacklog(
          payload.id,
          nuevaFecha,
          nuevaHoraInicio,
          payload.duracionMinutos
        );
        if (ok) {
          mostrarToastCobalt(
            `Tarea agendada: ${formatearFechaCortaEs(nuevaFecha)} · ${nuevaHoraInicio}`,
            'success'
          );
        }
        return;
      }

      const evExistente = mapaEventosPorId.get(payload.id);
      if (!evExistente) return;

      const res = await reprogramarEvento(
        evExistente,
        nuevaFecha,
        nuevaHoraInicio,
        payload.duracionMinutos
      );
      if (res.requiereAlcance) {
        setReprogramacionRecurrentePendiente({
          evento: evExistente,
          nuevaFecha,
          nuevaHoraInicio,
          nuevaDuracionMinutos: payload.duracionMinutos,
          esResize: false
        });
        return;
      }
      if (res.ok) {
        mostrarToastCobalt(
          `Reprogramado: ${formatearFechaCortaEs(nuevaFecha)} · ${nuevaHoraInicio}`,
          'success'
        );
      }
    },
    [agendarTareaDesdeBacklog, mapaEventosPorId, reprogramarEvento]
  );

  const handleResizeEvent = useCallback(
    async (evento: CalendarEventItem, nuevaDuracionMinutos: number) => {
      const horaBase = evento.horaInicio || '09:00';
      const res = await reprogramarEvento(
        evento,
        evento.fecha,
        horaBase,
        nuevaDuracionMinutos
      );
      if (res.requiereAlcance) {
        setReprogramacionRecurrentePendiente({
          evento,
          nuevaFecha: evento.fecha,
          nuevaHoraInicio: horaBase,
          nuevaDuracionMinutos,
          esResize: true
        });
        return;
      }
      if (res.ok) {
        mostrarToastCobalt(`Duración ajustada a ${nuevaDuracionMinutos} min`, 'info');
      }
    },
    [reprogramarEvento]
  );

  const handleConfirmarAlcanceReprogramacion = useCallback(
    async (alcance: AlcanceRecurrencia) => {
      if (!reprogramacionRecurrentePendiente) return;
      const pendiente = reprogramacionRecurrentePendiente;
      setReprogramacionRecurrentePendiente(null);

      const res = await reprogramarEvento(
        pendiente.evento,
        pendiente.nuevaFecha,
        pendiente.nuevaHoraInicio,
        pendiente.nuevaDuracionMinutos,
        alcance
      );
      if (res.ok) {
        const etiquetaAlcance =
          alcance === 'SINGLE'
            ? 'solo esta ocurrencia'
            : alcance === 'FUTURE'
            ? 'esta y las siguientes'
            : 'toda la serie';
        mostrarToastCobalt(
          pendiente.esResize
            ? `Duración ajustada (${etiquetaAlcance})`
            : `Reprogramado (${etiquetaAlcance}): ${formatearFechaCortaEs(pendiente.nuevaFecha)} · ${pendiente.nuevaHoraInicio}`,
          'success'
        );
      } else {
        mostrarToastCobalt('No se pudo reprogramar la actividad recurrente', 'error');
      }
    },
    [reprogramacionRecurrentePendiente, reprogramarEvento]
  );

  const handleSelectEmptySlot = useCallback((slot: EmptySlotSelection) => {
    setEventoActivo(null);
    setPopoverAnchor(null);
    setCapasAbierto(false);
    setDatePickerAbierto(false);
    setGcalMenuAbierto(false);
    setMostrarEncajeBacklog(false);
    setTituloNuevoEvento('');
    setMontoNuevoEvento('');
    setUbicacionNuevoEvento('');
    setMonedaNuevoEvento(preferenciasCalendario.monedaPredeterminada);
    setTipoNuevoEvento('tarea');
    setSlotNuevo(slot);
  }, [preferenciasCalendario.monedaPredeterminada]);

  const handleAbrirNuevoEnDia = useCallback(
    (fechaIso: string, anchor: PopoverAnchorPosition) => {
      const now = new Date();
      const horaSig = Math.min(21, Math.max(8, now.getHours() + 1));
      const horaInicio = `${String(horaSig).padStart(2, '0')}:00`;
      const horaFin = `${String(Math.min(22, horaSig + 1)).padStart(2, '0')}:00`;
      handleSelectEmptySlot({
        fecha: fechaIso,
        horaInicio,
        horaFin,
        duracionMinutos: 60,
        duracionHoras: 1,
        anchor
      });
    },
    [handleSelectEmptySlot]
  );

  const handleSeleccionarHuecoLibre = useCallback(
    (fechaIso: string, horaInicio: string, duracionMinutos: number) => {
      const durSegura = Math.max(15, Math.min(480, Math.round(duracionMinutos || 60)));
      handleSelectEmptySlot({
        fecha: fechaIso,
        horaInicio,
        horaFin: sumarMinutosAHora(horaInicio, durSegura),
        duracionMinutos: durSegura,
        duracionHoras: Number((durSegura / 60).toFixed(2)),
        anchor: { x: 16, y: 120 }
      });
    },
    [handleSelectEmptySlot]
  );

  const handleActualizarSlotFecha = useCallback((nuevaFecha: string) => {
    if (!nuevaFecha) return;
    setSlotNuevo((prev) => (prev ? { ...prev, fecha: nuevaFecha } : prev));
  }, []);

  const handleActualizarSlotHora = useCallback((nuevaHora: string) => {
    if (!/^\d{2}:\d{2}$/.test(nuevaHora)) return;
    setSlotNuevo((prev) =>
      prev
        ? {
            ...prev,
            horaInicio: nuevaHora,
            horaFin: sumarMinutosAHora(nuevaHora, prev.duracionMinutos)
          }
        : prev
    );
  }, []);

  const handleActualizarSlotDuracion = useCallback((nuevosMinutos: number) => {
    const durSegura = Number.isFinite(nuevosMinutos)
      ? Math.max(5, Math.min(1440, Math.round(nuevosMinutos)))
      : 30;
    setSlotNuevo((prev) =>
      prev
        ? {
            ...prev,
            duracionMinutos: durSegura,
            duracionHoras: Number((durSegura / 60).toFixed(2)),
            horaFin: sumarMinutosAHora(prev.horaInicio, durSegura)
          }
        : prev
    );
  }, []);

  const handleAbrirNuevoDesdeToolbar = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      handleAbrirNuevoEnDia(fechaAnclaIso, {
        x: rect.left - 240,
        y: rect.bottom + 4
      });
    },
    [fechaAnclaIso, handleAbrirNuevoEnDia]
  );

  const creandoEventoRef = useRef(false);
  const creandoNotaGcalRef = useRef(false);
  const convirtiendoTareaGcalRef = useRef(false);
  const oauthBusyRef = useRef(false);

  const handleConfirmarCrearRapido = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!slotNuevo || !tituloNuevoEvento.trim() || creandoEvento || creandoEventoRef.current) return;

      const esFinanciero = tipoNuevoEvento === 'gasto' || tipoNuevoEvento === 'ingreso';
      let montoValidado = 0;
      if (esFinanciero) {
        const parsedMonto = parseFloat(montoNuevoEvento.replace(',', '.'));
        if (!Number.isFinite(parsedMonto) || parsedMonto <= 0 || parsedMonto > 999_999_999_999.99) {
          mostrarToastCobalt('Ingresa un monto válido mayor a 0.', 'warning', 3200);
          return;
        }
        montoValidado = Number(parsedMonto.toFixed(2));
      } else {
        const dur = Number(slotNuevo.duracionMinutos);
        if (!Number.isFinite(dur) || dur < 5 || dur > 1440) {
          mostrarToastCobalt('La duración debe estar entre 5 y 1440 minutos.', 'warning', 3200);
          return;
        }
      }

      creandoEventoRef.current = true;
      setCreandoEvento(true);

      try {
        if (tipoNuevoEvento === 'gcal') {
          const creadoGcal = await crearEventoGCal({
            titulo: tituloNuevoEvento.trim(),
            fecha: slotNuevo.fecha,
            horaInicio: slotNuevo.horaInicio,
            duracionMinutos: slotNuevo.duracionMinutos,
            ubicacion: ubicacionNuevoEvento.trim() || undefined
          });
          if (creadoGcal) {
            mostrarToastCobalt(
              `Evento creado en Google Calendar (${slotNuevo.horaInicio}–${slotNuevo.horaFin})`,
              'success'
            );
            setSlotNuevo(null);
            setTituloNuevoEvento('');
            setUbicacionNuevoEvento('');
          } else {
            mostrarToastCobalt(
              'No se pudo crear el evento en Google Calendar. Verifica conexión y sesión.',
              'error',
              4000
            );
          }
          return;
        }

        const res =
          tipoNuevoEvento === 'tarea' || tipoNuevoEvento === 'actividad'
            ? await crearEventoRapido({
                tipo: tipoNuevoEvento,
                titulo: tituloNuevoEvento,
                fecha: slotNuevo.fecha,
                horaInicio: slotNuevo.horaInicio,
                duracionMinutos: slotNuevo.duracionMinutos
              })
            : await crearEventoRapido({
                tipo: tipoNuevoEvento,
                titulo: tituloNuevoEvento,
                fecha: slotNuevo.fecha,
                horaInicio: slotNuevo.horaInicio,
                monto: montoValidado,
                moneda: monedaNuevoEvento
              });

        if (res.ok) {
          const label =
            tipoNuevoEvento === 'tarea'
              ? 'Tarea agendada'
              : tipoNuevoEvento === 'actividad'
              ? 'Actividad agendada'
              : tipoNuevoEvento === 'gasto'
              ? 'Gasto registrado'
              : 'Ingreso registrado';
          const detalle =
            tipoNuevoEvento === 'tarea' || tipoNuevoEvento === 'actividad'
              ? ` (${slotNuevo.horaInicio}–${slotNuevo.horaFin})`
              : ` (${formatearFechaCortaEs(slotNuevo.fecha)} · ${slotNuevo.horaInicio})`;

          const calRes = res.calendarResult;
          if (calRes?.success && calRes.mode === 'API_V3') {
            mostrarToastCobalt(`${label}${detalle} · Sincronizado en Google Calendar`, 'success');
          } else if (calRes?.requiereConfigClientId) {
            mostrarToastCobalt(
              `${label} local · Google Calendar no configurado (falta VITE_GOOGLE_CLIENT_ID)`,
              'warning',
              4500
            );
          } else if (calRes?.requiereAuth) {
            mostrarToastCobalt(
              `${label} local · Reconecta Google Calendar en el menú superior para sincronizar`,
              'warning',
              4500
            );
          } else if (calRes && !calRes.success && calRes.error) {
            mostrarToastCobalt(`${label} local · Google Calendar: ${calRes.error}`, 'warning', 4500);
          } else {
            mostrarToastCobalt(`${label}${detalle}`, 'success');
          }
          setSlotNuevo(null);
          setTituloNuevoEvento('');
          setMontoNuevoEvento('');
        } else {
          mostrarToastCobalt('No se pudo crear el registro en el calendario', 'error');
        }
      } finally {
        creandoEventoRef.current = false;
        setCreandoEvento(false);
      }
    },
    [
      slotNuevo,
      tituloNuevoEvento,
      montoNuevoEvento,
      ubicacionNuevoEvento,
      monedaNuevoEvento,
      creandoEvento,
      crearEventoRapido,
      crearEventoGCal,
      tipoNuevoEvento
    ]
  );

  const handleAbrirMasDetalles = useCallback(() => {
    if (!slotNuevo) return;
    const snapSlot = slotNuevo;
    const snapTitulo = tituloNuevoEvento.trim();
    const snapMonto = montoNuevoEvento.trim();
    const snapTipo = tipoNuevoEvento;
    setSlotNuevo(null);

    const prefillSlot: CalendarSlotPrefill = {
      titulo: snapTitulo || undefined,
      fecha: snapSlot.fecha,
      horaInicio: snapSlot.horaInicio,
      horaFin: snapSlot.horaFin,
      duracionMinutos: snapSlot.duracionMinutos,
      duracionHoras:
        snapSlot.duracionHoras > 0
          ? snapSlot.duracionHoras
          : Number((snapSlot.duracionMinutos / 60).toFixed(2)),
      monto: snapMonto || undefined
    };

    if (snapTipo === 'tarea') {
      if (onCrearTareaConDetalles) {
        onCrearTareaConDetalles(prefillSlot);
      }
      return;
    }

    if (snapTipo === 'actividad') {
      if (onCrearActividadConDetalles) {
        onCrearActividadConDetalles(prefillSlot);
      } else if (onNavegarVista) {
        onNavegarVista('habitos');
      }
      return;
    }

    if (snapTipo === 'gasto') {
      if (onAbrirGasto) {
        onAbrirGasto(null, prefillSlot);
      } else if (onNavegarVista) {
        onNavegarVista('financiero');
      }
      return;
    }

    if (snapTipo === 'ingreso') {
      if (onAbrirIngreso) {
        onAbrirIngreso(null, prefillSlot);
      } else if (onNavegarVista) {
        onNavegarVista('financiero');
      }
    }
  }, [
    slotNuevo,
    tituloNuevoEvento,
    montoNuevoEvento,
    tipoNuevoEvento,
    onCrearTareaConDetalles,
    onCrearActividadConDetalles,
    onAbrirGasto,
    onAbrirIngreso,
    onNavegarVista
  ]);

  const handleSincronizarGoogleCalendar = useCallback(async () => {
    if (gcalExternoEstado === 'loading') return;
    const res = await sincronizarGoogleCalendarBidireccional();
    if (res.offline) {
      mostrarToastCobalt('Sin conexión a internet para sincronizar Google Calendar', 'warning', 3500);
      return;
    }
    if (res.requiereAuth) {
      mostrarToastCobalt(
        'Google Calendar desconectado · Reconecta tu cuenta en el menú superior',
        'warning',
        4500
      );
      return;
    }
    if (res.rateLimited) {
      mostrarToastCobalt(
        'Google Calendar limitó las solicitudes (429) · Reintenta en unos segundos',
        'warning',
        4500
      );
      return;
    }
    if (res.subidos > 0 && res.reconciliados > 0) {
      mostrarToastCobalt(
        `Google Calendar sincronizado · ${res.subidos} subido(s), ${res.reconciliados} reconciliado(s) y externos actualizados`,
        'success',
        4000
      );
    } else if (res.subidos > 0) {
      mostrarToastCobalt(
        `Google Calendar sincronizado · ${res.subidos} evento(s) pendiente(s) subidos y externos actualizados`,
        'success',
        4000
      );
    } else if (res.reconciliados > 0) {
      mostrarToastCobalt(
        `Google Calendar sincronizado · ${res.reconciliados} vínculo(s) reconciliados y externos actualizados`,
        'success',
        3500
      );
    } else if (res.errores > 0) {
      mostrarToastCobalt(
        `Google Calendar actualizado con ${res.errores} aviso(s) en eventos pendientes`,
        'warning',
        4000
      );
    } else {
      mostrarToastCobalt('Google Calendar actualizado · Todo sincronizado', 'info', 2500);
    }
  }, [gcalExternoEstado, sincronizarGoogleCalendarBidireccional]);

  const handleIniciarPomodoro = useCallback(
    (ev: CalendarEventItem) => {
      const params = construirParamsPomodoroDesdeEvento(ev);
      if (!params) return;
      triggerHaptic('medium');
      iniciarPomodoroParaTarea(params);
      handleCerrarPopover();
      mostrarToastCobalt(`Pomodoro iniciado: ${ev.titulo}`, 'success');
    },
    [iniciarPomodoroParaTarea, handleCerrarPopover]
  );

  const handleToggleCompletar = useCallback(
    async (ev: CalendarEventItem) => {
      setProcesandoCompletado(true);
      const res = await toggleCompletarEvento(ev);
      setProcesandoCompletado(false);
      if (res.bloqueadoDoD) {
        setAlertaDoD({
          evento: ev,
          pendientes: res.subtareasPendientes ?? 0,
          total: res.subtareasTotal ?? 0
        });
        return;
      }
      if (res.noCompletable) {
        return;
      }
      if (res.ok) {
        mostrarToastCobalt(
          ev.completado ? 'Evento reabierto' : 'Evento marcado como completado',
          'success'
        );
        handleCerrarPopover();
      } else {
        mostrarToastCobalt('No se pudo actualizar el estado del evento', 'error');
      }
    },
    [toggleCompletarEvento, handleCerrarPopover]
  );

  const handleConfirmarForzarDoD = useCallback(async () => {
    if (!alertaDoD) return;
    const ev = alertaDoD.evento;
    setAlertaDoD(null);
    setProcesandoCompletado(true);
    const res = await toggleCompletarEvento(ev, { forzarDoD: true });
    setProcesandoCompletado(false);
    if (res.ok) {
      mostrarToastCobalt('Tarea marcada como completada (DoD omitido)', 'success');
      handleCerrarPopover();
    } else {
      mostrarToastCobalt('No se pudo completar la tarea', 'error');
    }
  }, [alertaDoD, toggleCompletarEvento, handleCerrarPopover]);

  const handleDevolverABacklog = useCallback(
    async (ev: CalendarEventItem) => {
      if (ev.rawRef.kind !== 'tarea') return;
      const ok = await devolverTareaABacklog(ev.sourceId);
      handleCerrarPopover();
      if (ok) {
        mostrarToastCobalt('Tarea devuelta a Por Agendar', 'info', 4000, {
          etiqueta: 'Deshacer',
          onClick: () => {
            void handleDeshacer();
          }
        });
      } else {
        mostrarToastCobalt('No se pudo devolver la tarea', 'error');
      }
    },
    [devolverTareaABacklog, handleCerrarPopover, handleDeshacer]
  );

  const handleReprogramarRapido = useCallback(
    async (ev: CalendarEventItem, nuevaFecha: string, nuevaHoraInicio: string) => {
      const res = await reprogramarEvento(ev, nuevaFecha, nuevaHoraInicio, ev.duracionMinutos);
      if (res.requiereAlcance) {
        handleCerrarPopover();
        setReprogramacionRecurrentePendiente({
          evento: ev,
          nuevaFecha,
          nuevaHoraInicio,
          nuevaDuracionMinutos: ev.duracionMinutos,
          esResize: false
        });
        return;
      }
      if (res.ok) {
        handleCerrarPopover();
        mostrarToastCobalt(
          `Reprogramado: ${formatearFechaCortaEs(nuevaFecha)} · ${nuevaHoraInicio}`,
          'success'
        );
      } else {
        mostrarToastCobalt('No se pudo reprogramar el evento', 'error');
      }
    },
    [reprogramarEvento, handleCerrarPopover]
  );

  const handleAgendarDesdeBacklogMovil = useCallback(
    async (
      tareaId: string,
      fecha: string,
      horaInicio: string,
      duracionMinutos: number
    ): Promise<boolean> => {
      const ok = await agendarTareaDesdeBacklog(tareaId, fecha, horaInicio, duracionMinutos);
      if (ok) {
        const diaTexto = fecha === hoyIso ? 'hoy' : formatearFechaCortaEs(fecha);
        mostrarToastCobalt(`Agendada ${diaTexto} a las ${horaInicio}`, 'success');
      } else {
        mostrarToastCobalt('No se pudo agendar la tarea', 'error');
      }
      return ok;
    },
    [agendarTareaDesdeBacklog, hoyIso]
  );

  const handleConectarGoogleCalendar = useCallback(async () => {
    if (oauthBusyRef.current) return;
    oauthBusyRef.current = true;
    setGcalConectando(true);
    try {
      const res = await autorizarGoogleCalendarOAuth(false);
      if (res.success) {
        setGcalMenuAbierto(false);
        mostrarToastCobalt('Google Calendar conectado correctamente', 'success');
        void sincronizarGoogleCalendarBidireccional().catch(() => { });
      } else {
        mostrarToastCobalt(res.error || 'No se pudo conectar Google Calendar', 'warning', 4500);
      }
    } finally {
      oauthBusyRef.current = false;
      setGcalConectando(false);
    }
  }, [sincronizarGoogleCalendarBidireccional]);

  const handleDesconectarGoogleCalendar = useCallback(async () => {
    if (oauthBusyRef.current) return;
    oauthBusyRef.current = true;
    try {
      await desconectarGoogleCalendar();
      setGcalMenuAbierto(false);
      mostrarToastCobalt('Google Calendar desconectado', 'info');
    } finally {
      oauthBusyRef.current = false;
    }
  }, []);

  const handleEditarEventoGCal = useCallback(
    async (eventId: string, payload: PayloadActualizarEventoExternoGCal): Promise<boolean> => {
      const actualizado = await editarEventoGCal(eventId, payload);
      if (actualizado) {
        mostrarToastCobalt('Evento actualizado en Google Calendar', 'success');
        return true;
      }
      mostrarToastCobalt('No se pudo actualizar el evento en Google Calendar', 'error');
      return false;
    },
    [editarEventoGCal]
  );

  const handleEliminarEventoGCal = useCallback(
    async (eventId: string): Promise<boolean> => {
      const ok = await eliminarEventoGCal(eventId);
      if (ok) {
        mostrarToastCobalt('Evento eliminado de Google Calendar', 'info');
        return true;
      }
      mostrarToastCobalt('No se pudo eliminar el evento de Google Calendar', 'error');
      return false;
    },
    [eliminarEventoGCal]
  );

  const handleCrearNotaReunionGCal = useCallback(
    async (ev: CalendarEventItem) => {
      if (ev.rawRef.kind !== 'externo_gcal' || creandoNotaGcalRef.current) return;
      creandoNotaGcalRef.current = true;
      try {
        const rec = ev.rawRef.record;
        const nowIso = new Date().toISOString();
        const codigoLegado = await generarCodigoCorrelativoSeguro(db.notas, 'NOT', 5);
        const lineasContenido = [
          `## Reunión: ${ev.titulo}`,
          `- **Fecha:** ${ev.fecha}`,
          `- **Horario:** ${ev.allDay ? 'Todo el día' : `${ev.horaInicio || '--:--'} – ${ev.horaFin || '--:--'}`}`,
          ...(rec.location ? [`- **Ubicación:** ${rec.location}`] : []),
          ...(rec.hangoutLink ? [`- **Enlace Meet:** ${rec.hangoutLink}`] : []),
          '',
          '### Acuerdos y Notas',
          '- '
        ];

        await db.notas.put({
          id: generateSafeUUID(),
          user_id: '00000000-0000-0000-0000-000000000001',
          codigo_legado: codigoLegado,
          titulo: `Reunión: ${ev.titulo}`,
          contenido_markdown: lineasContenido.join('\n'),
          tipo_nota: 'Nota',
          checklists_json: [],
          color_tema: 'default',
          es_fijada: false,
          block_nombre: 'Reuniones',
          adjuntos_drive_json: [],
          enlaces_entidades_json: [
            {
              tipo: 'EVENTO_GCAL',
              codigo: `GCAL:${ev.sourceId}`,
              titulo: ev.titulo
            }
          ],
          etiquetas: ['Reunion', 'GoogleCalendar'],
          created_at: nowIso,
          updated_at: nowIso,
          version: 1,
          sync_status: 'pending'
        });

        void syncManager.syncPendingRecords().catch(() => { });
        handleCerrarPopover();
        mostrarToastCobalt(`Nota de reunión creada (${codigoLegado})`, 'success', 3500);
      } finally {
        creandoNotaGcalRef.current = false;
      }
    },
    [handleCerrarPopover]
  );

  const handleConvertirGCalEnTarea = useCallback(
    async (ev: CalendarEventItem) => {
      if (ev.rawRef.kind !== 'externo_gcal' || convirtiendoTareaGcalRef.current) return;
      convirtiendoTareaGcalRef.current = true;
      try {
        const rec = ev.rawRef.record;
        const horasEst = ev.allDay
          ? 1
          : Math.max(0.25, Number(((ev.duracionMinutos ?? 60) / 60).toFixed(2)));
        const notas = [
          rec.location ? `Ubicación: ${rec.location}` : '',
          rec.hangoutLink ? `Meet: ${rec.hangoutLink}` : '',
          rec.description ? rec.description.slice(0, 300) : ''
        ]
          .filter(Boolean)
          .join('\n');

        const { tarea } = await crearTarea({
          nombre_tarea_actividad: ev.titulo,
          proyecto_codigo: '',
          fecha_programada: ev.fecha,
          hora_inicio: ev.allDay ? undefined : ev.horaInicio,
          horas_estimadas: horasEst,
          estado_tarea: '02_Por_Hacer',
          agendado_calendar: 'No',
          notas_impedimentos: notas || undefined
        });

        handleCerrarPopover();
        mostrarToastCobalt(
          `Tarea creada desde Google Calendar (${tarea.codigo_legado})`,
          'success',
          4000,
          onAbrirTarea
            ? {
                etiqueta: 'Abrir tarea',
                onClick: () => onAbrirTarea(tarea.id)
              }
            : undefined
        );
      } finally {
        convirtiendoTareaGcalRef.current = false;
      }
    },
    [handleCerrarPopover, onAbrirTarea]
  );

  const handleVerEditar = useCallback(
    (ev: CalendarEventItem) => {
      handleCerrarPopover();

      if (ev.rawRef.kind === 'tarea') {
        if (onAbrirTarea) {
          onAbrirTarea(ev.sourceId);
        } else {
          window.dispatchEvent(
            new CustomEvent('pmo:abrir-entidad', {
              detail: { tipo: 'TAREA', codigo: ev.sourceId, titulo: ev.titulo }
            })
          );
        }
        return;
      }

      if (ev.rawRef.kind === 'actividad' || ev.rawRef.kind === 'habito') {
        if (onAbrirActividad) {
          onAbrirActividad(ev.rawRef.record, ev.fecha);
        } else if (onNavegarVista) {
          onNavegarVista('habitos');
        }
        return;
      }

      if (ev.rawRef.kind === 'gasto') {
        if (onAbrirGasto) {
          onAbrirGasto(ev.rawRef.record);
        } else if (onNavegarVista) {
          onNavegarVista('financiero');
        }
        return;
      }

      if (ev.rawRef.kind === 'ingreso') {
        if (onAbrirIngreso) {
          onAbrirIngreso(ev.rawRef.record);
        } else if (onNavegarVista) {
          onNavegarVista('financiero');
        }
        return;
      }

      if (ev.rawRef.kind === 'hito') {
        const proyCodigo = ev.rawRef.record.proyecto_codigo || ev.rawRef.record.ID_Proyecto;
        if (proyCodigo) {
          window.dispatchEvent(
            new CustomEvent('pmo:abrir-entidad', {
              detail: { tipo: 'PROYECTO', codigo: proyCodigo, titulo: ev.titulo }
            })
          );
        } else if (onNavegarVista) {
          onNavegarVista('portafolio');
        }
        return;
      }

      if (ev.rawRef.kind === 'hito_plan' || ev.rawRef.kind === 'meta_plan') {
        if (onNavegarVista) {
          onNavegarVista('habitos');
        }
        return;
      }

      if (ev.rawRef.kind === 'cuota' || ev.rawRef.kind === 'tarjeta_tc') {
        if (ev.rawRef.kind === 'tarjeta_tc') {
          window.dispatchEvent(new CustomEvent('pmo:navegar-pestana', { detail: { vista: 'FINANZAS', tab: 'FINANZAS' } }));
        }
        if (onNavegarVista) {
          onNavegarVista('financiero');
        }
      }
    },
    [handleCerrarPopover, onAbrirTarea, onAbrirActividad, onAbrirGasto, onAbrirIngreso, onNavegarVista]
  );

  const handleSeleccionarDiaDesdeMes = useCallback(
    (fechaIso: string) => {
      seleccionarFecha(fechaIso);
      if (!esMovil) {
        setVista('dia');
      }
    },
    [seleccionarFecha, esMovil, setVista]
  );

  const handleDragEndEvent = useCallback(() => {
    setActiveDragPayload(null);
  }, []);

  const handleCloseBacklogPanel = useCallback(() => {
    setPanelBacklogAbierto(false);
  }, []);

  const handleSelectDayFromGrid = useCallback(
    (fechaIso: string) => {
      seleccionarFecha(fechaIso);
      if (vista === 'semana') setVista('dia');
    },
    [seleccionarFecha, vista, setVista]
  );

  const handleAgendarNuevoMovil = useCallback(() => {
    handleAbrirNuevoEnDia(fechaAnclaIso, { x: 16, y: 120 });
  }, [fechaAnclaIso, handleAbrirNuevoEnDia]);

  const quickCreatePosition = useMemo(() => {
    if (!slotNuevo) return null;
    const width = 324;
    const height = 260;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    return {
      left: Math.max(12, Math.min(slotNuevo.anchor.x + 10, vw - width - 12)),
      top:
        slotNuevo.anchor.y + height + 16 > vh
          ? Math.max(12, slotNuevo.anchor.y - height - 8)
          : Math.max(12, slotNuevo.anchor.y + 8)
    };
  }, [slotNuevo]);

  const eventosDiaActivo = useMemo(() => {
    const bucket = eventosPorFecha.get(fechaAnclaIso);
    if (!bucket) return [] as CalendarEventItem[];
    return [...bucket.allDay, ...bucket.timed];
  }, [eventosPorFecha, fechaAnclaIso]);

  const huecosLibresDiaActivo = useMemo(() => {
    const fechaSiguiente = desplazarFechaIso(fechaAnclaIso, 1);
    const limites = obtenerLimitesJornadaDesdeSueno(
      fechaAnclaIso,
      mapaRegistrosSuenoRango.get(fechaAnclaIso) ?? null,
      mapaRegistrosSuenoRango.get(fechaSiguiente) ?? null,
      planSuenoConfig
    );
    return calcularHuecosLibresDia(eventosDiaActivo, {
      horaInicioJornada: limites.horaInicioJornada,
      horaFinJornada: limites.horaFinJornada,
      duracionMinimaMin: 30,
      intervalosBloqueados: siestasAIntervalosBloqueados(siestasPorFecha[fechaAnclaIso])
    });
  }, [eventosDiaActivo, fechaAnclaIso, mapaRegistrosSuenoRango, planSuenoConfig, siestasPorFecha]);

  // Huecos libres dinámicos para la fecha del evento activo en el popover (Semana/Mes — REQ-CALENDARIO-12)
  const huecosLibresEventoActivo = useMemo(() => {
    const fechaTarget = eventoActivo?.fecha || fechaAnclaIso;
    if (fechaTarget === fechaAnclaIso) return huecosLibresDiaActivo;
    const bucket = eventosPorFecha.get(fechaTarget);
    const eventosDiaEvento = bucket ? [...bucket.allDay, ...bucket.timed] : [];
    const fechaSiguiente = desplazarFechaIso(fechaTarget, 1);
    const limites = obtenerLimitesJornadaDesdeSueno(
      fechaTarget,
      mapaRegistrosSuenoRango.get(fechaTarget) ?? null,
      mapaRegistrosSuenoRango.get(fechaSiguiente) ?? null,
      planSuenoConfig
    );
    return calcularHuecosLibresDia(eventosDiaEvento, {
      horaInicioJornada: limites.horaInicioJornada,
      horaFinJornada: limites.horaFinJornada,
      duracionMinimaMin: 30,
      intervalosBloqueados: siestasAIntervalosBloqueados(siestasPorFecha[fechaTarget])
    });
  }, [
    eventoActivo?.fecha,
    fechaAnclaIso,
    huecosLibresDiaActivo,
    eventosPorFecha,
    mapaRegistrosSuenoRango,
    planSuenoConfig,
    siestasPorFecha
  ]);

  const gcalConectado = gcalEstadoOAuth.conectado || gcalExternoEstado === 'connected';

  return (
    <div className="h-full w-full flex flex-col bg-[#040711] text-slate-200 px-3 sm:px-5 pt-2.5 pb-3.5 gap-2.5 overflow-hidden select-none">
      {/* 1. TOOLBAR EJECUTIVA DE ALTA PRECISIÓN EN 3 ZONAS (REQ-UX-CAL-08) */}
      <div
        role="toolbar"
        aria-label="Barra de herramientas del calendario"
        className="h-11 sm:h-12 flex items-center justify-between gap-2 shrink-0 relative border-b border-white/[0.06]"
      >
        {/* Zona Izquierda: Grupo [ < | Hoy | > ] + Título Periodo */}
        <div className="flex items-center gap-2 min-w-0">
          <div
            role="group"
            aria-label="Navegación temporal"
            className="inline-flex items-center rounded-lg border border-white/[0.07] bg-white/[0.02] p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={irAnterior}
              className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/[0.05] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              aria-label="Periodo anterior"
              title="Anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={irAHoy}
              className="min-h-[36px] md:min-h-0 md:h-7 px-2.5 rounded-md text-xs font-medium text-slate-300 hover:text-sky-300 hover:bg-white/[0.05] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Ir a Hoy (Atajo: T)"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={irSiguiente}
              className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-md text-slate-400 hover:text-sky-300 hover:bg-white/[0.05] flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              aria-label="Periodo siguiente"
              title="Siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>

          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => {
                setCapasAbierto(false);
                setDatePickerAbierto((prev) => !prev);
              }}
              aria-expanded={datePickerAbierto}
              className="min-h-[36px] md:min-h-0 px-2 py-1 rounded-lg hover:bg-white/[0.05] text-sm font-semibold tracking-tight text-slate-100 hover:text-sky-200 transition-colors cursor-pointer inline-flex items-center gap-1 max-w-full capitalize focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Seleccionar mes, año o fecha rápida"
            >
              <span className="truncate">{tituloPeriodo}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  datePickerAbierto ? 'rotate-180 opacity-100 text-sky-400' : 'opacity-60'
                }`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>

            <CalendarDatePickerPopover
              isOpen={datePickerAbierto}
              fechaAncla={fechaAncla}
              hoyIso={hoyIso}
              onSelectDate={irAFecha}
              onIrAHoy={irAHoy}
              onClose={() => setDatePickerAbierto(false)}
            />
          </div>
        </div>

        {/* Zona Centro: Selector de Vista Compacto Estilo Linear [ Día | Semana | Mes ] */}
        <div
          role="group"
          aria-label="Selector de vista"
          className="hidden md:flex items-center gap-0.5 bg-white/[0.03] border border-white/[0.06] p-0.5 rounded-lg lg:absolute lg:left-1/2 lg:-translate-x-1/2"
        >
          {(
            [
              { id: 'dia', label: 'Día', k: 'D' },
              { id: 'semana', label: 'Semana', k: 'W' },
              { id: 'mes', label: 'Mes', k: 'M' }
            ] as Array<{ id: CalendarViewMode; label: string; k: string }>
          ).map((opt) => {
            const activo = vista === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setVista(opt.id)}
                aria-pressed={activo}
                className={`relative h-7 px-2.5 rounded-md text-xs font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  activo
                    ? 'text-slate-100'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
                title={`Vista ${opt.label} (Atajo: ${opt.k})`}
              >
                {activo && (
                  <motion.span
                    layoutId="calendario-vista-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-md bg-white/[0.09] shadow-sm pointer-events-none"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>

        {/* Zona Derecha: Utilidades Ghost (Undo, Capas, Por Agendar, GCal) + Acción Primaria Única (+ Nuevo) */}
        <div className="flex items-center gap-1 shrink-0">
          {puedeDeshacer && (
            <>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  void handleDeshacer();
                }}
                className="min-h-[36px] px-2 md:min-h-0 md:h-7 md:w-7 md:px-0 rounded-lg text-slate-300 md:text-slate-400 hover:text-sky-300 bg-white/[0.04] md:bg-transparent hover:bg-white/[0.06] border border-white/[0.07] md:border-transparent inline-flex items-center justify-center gap-1 transition cursor-pointer active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                title="Deshacer (Ctrl+Z)"
                aria-label="Deshacer última acción"
              >
                <RotateCcw className="w-3.5 h-3.5 md:hidden shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <Undo2 className="w-3.5 h-3.5 hidden md:block shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-[11px] font-medium hidden min-[400px]:inline md:hidden">Deshacer</span>
              </button>
              <span
                role="separator"
                aria-orientation="vertical"
                className="w-px h-4 bg-white/[0.08] mx-0.5 shrink-0"
              />
            </>
          )}

          {/* Utilidades Ghost: Descanso + Capas + Por Agendar + Google Calendar */}
          <div role="group" aria-label="Utilidades del calendario" className="flex items-center gap-1">
            {/* Acceso Directo a Control de Descanso y Sueño (REQ-SUENO-03) */}
            <button
              type="button"
              id="btn-calendario-control-sueno"
              onClick={() => {
                triggerHaptic('light');
                abrirModalControlSueno({ fechaClave: fechaAnclaIso, tabInicial: 'HOY' });
              }}
              className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-lg text-slate-400 hover:text-indigo-200 bg-transparent hover:bg-indigo-500/15 border border-transparent hover:border-indigo-500/30 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-400/70"
              title="Descanso y Sueno"
              aria-label="Descanso y Sueno"
            >
              <Moon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>

            {/* Botón Capas (Popover flotante Notion/Linear) */}
            <div ref={capasRef} className="relative">
              <button
                type="button"
                onClick={() => setCapasAbierto((prev) => !prev)}
                aria-expanded={capasAbierto}
                aria-label="Capas y filtros"
                className={`min-h-[36px] md:min-h-0 md:h-7 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  capasActivasCount < CAPAS_CALENDARIO.length ? 'px-2' : 'min-w-[36px] md:min-w-0 md:w-7'
                } ${
                  capasAbierto || capasActivasCount < CAPAS_CALENDARIO.length
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    : 'text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] border-transparent'
                }`}
                title="Capas y filtros"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                {capasActivasCount < CAPAS_CALENDARIO.length && (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" aria-hidden="true" />
                    <span className="font-mono tabular-nums text-[10px] font-medium leading-none">
                      {capasActivasCount}/{CAPAS_CALENDARIO.length}
                    </span>
                  </>
                )}
              </button>

              <AnimatePresence>
                {capasAbierto && (
                  <motion.div
                    key="calendario-capas-popover"
                    role="dialog"
                    aria-label="Selector de capas del calendario"
                    initial={{ opacity: 0, scale: 0.97, y: -4 }}
                    animate={{
                      opacity: 1,
                      scale: 1,
                      y: 0,
                      transition: { duration: DURATION_MICRO, ease: EASE_IOS }
                    }}
                    exit={{
                      opacity: 0,
                      scale: 0.97,
                      y: -3,
                      transition: { duration: 0.11, ease: EASE_IOS_EXIT }
                    }}
                    style={{ transformOrigin: 'top right' }}
                    className="absolute right-0 top-full mt-1.5 w-64 rounded-2xl bg-[#0D1526] border border-slate-800/80 shadow-[0_14px_35px_-5px_rgba(2,6,23,0.92),0_8px_15px_-6px_rgba(30,58,138,0.28)] p-2.5 z-[9990] transform-gpu will-change-[transform,opacity]"
                  >
                  {/* Presets rápidos: Todo / Enfoque */}
                  <div className="flex items-center justify-between gap-1 pb-2 mb-2 border-b border-slate-800/70">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 pl-1">
                      Capas
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={resetFiltros}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                          esPresetTodo
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] border border-transparent'
                        }`}
                      >
                        Todo
                      </button>
                      <button
                        type="button"
                        onClick={handleAplicarPresetEnfoque}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
                          esPresetEnfoque
                            ? 'bg-sky-500/20 text-sky-300 border border-sky-500/35'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] border border-transparent'
                        }`}
                        title="Mostrar solo Tareas, Actividades y Hábitos"
                      >
                        Enfoque
                      </button>
                    </div>
                  </div>

                  {/* Lista vertical con iconos Lucide y check táctil */}
                  <div className="space-y-0.5">
                    {CAPAS_CALENDARIO.map((layer) => {
                      const activa = estaCapaActiva(layer);
                      const count = conteoPorCapa[layer.key] || 0;
                      return (
                        <button
                          key={layer.key}
                          type="button"
                          onClick={() => handleToggleCapa(layer)}
                          className={`w-full px-2 py-1.5 rounded-xl flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                            activa
                              ? 'text-slate-200 hover:bg-white/[0.05]'
                              : 'text-slate-500 hover:text-slate-300 hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={activa ? 'opacity-100' : 'opacity-40'}>
                              {renderIconoCapa(layer.key, layer.iconColorClass)}
                            </span>
                            <span className="text-xs font-medium truncate">{layer.label}</span>
                            {count > 0 && (
                              <span className="font-mono tabular-nums text-[10px] text-slate-500">
                                {count}
                              </span>
                            )}
                          </div>
                          <span
                            className={`w-4 h-4 rounded-md border flex items-center justify-center transition shrink-0 ${
                              activa
                                ? 'bg-sky-500/25 border-sky-400/60 text-sky-300'
                                : 'bg-transparent border-slate-700/80 text-transparent'
                            }`}
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={2.5} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Botón Por Agendar en Móvil (<768px) -> abre Cajón Bottom Sheet (REQ-CALENDARIO-03) */}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                setBacklogSheetAbierto(true);
              }}
              aria-label={`Por Agendar (${tareasPorAgendar.length} tareas)`}
              className={`inline-flex md:hidden min-h-[38px] px-2 rounded-lg text-xs font-medium items-center justify-center gap-1 transition cursor-pointer border active:scale-95 ${
                tareasPorAgendar.length > 0
                  ? 'bg-amber-500/10 text-amber-200 border-amber-500/30'
                  : 'text-slate-400 bg-transparent border-transparent hover:bg-white/[0.06]'
              }`}
              title="Por Agendar"
            >
              <Inbox className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {tareasPorAgendar.length > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-semibold leading-none">
                  {tareasPorAgendar.length}
                </span>
              )}
            </button>

            {/* Botón Por Agendar (Escritorio — Icono + Pill Numérico Compacto) */}
            <button
              type="button"
              onClick={() => setPanelBacklogAbierto((prev) => !prev)}
              aria-pressed={panelBacklogAbierto}
              aria-label="Por Agendar (Time-Blocking)"
              className={`hidden md:inline-flex h-7 rounded-lg text-xs font-medium items-center justify-center gap-1.5 transition cursor-pointer border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                tareasPorAgendar.length > 0 ? 'px-2' : 'w-7'
              } ${
                panelBacklogAbierto
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] border-transparent'
              }`}
              title="Por Agendar (Time-Blocking)"
            >
              <PanelRight className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {tareasPorAgendar.length > 0 && (
                <span
                  className={`font-mono tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded-md leading-none ${
                    panelBacklogAbierto
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-white/[0.07] text-slate-300'
                  }`}
                >
                  {tareasPorAgendar.length}
                </span>
              )}
            </button>

            {/* Control Google Calendar OAuth + Sync Bidireccional (Móvil y Desktop) (REQ-CALENDARIO-03) */}
            <div ref={gcalMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setCapasAbierto(false);
                  setDatePickerAbierto(false);
                  setGcalMenuAbierto((prev) => !prev);
                }}
                aria-expanded={gcalMenuAbierto}
                aria-label={
                  gcalConectado
                    ? 'Google Calendar conectado: sincronizar o gestionar'
                    : 'Conectar Google Calendar'
                }
                className={`relative min-h-[38px] min-w-[38px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-lg flex items-center justify-center transition cursor-pointer border shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  gcalMenuAbierto
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                    : gcalConectado
                    ? 'text-emerald-300 hover:text-emerald-200 bg-transparent hover:bg-white/[0.06] border-transparent'
                    : 'text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] border-transparent'
                }`}
                title={
                  gcalConectado
                    ? `Google Calendar conectado${gcalEstadoOAuth.email ? ` (${gcalEstadoOAuth.email})` : ''}`
                    : 'Google Calendar desconectado · Clic para conectar'
                }
              >
                {gcalExternoEstado === 'loading' ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                ) : gcalConectado ? (
                  <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <CalendarOff className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <span
                  aria-hidden="true"
                  className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                    gcalConectado
                      ? 'bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.7)]'
                      : gcalExternoEstado === 'loading'
                      ? 'bg-sky-400 animate-pulse'
                      : 'bg-slate-500'
                  }`}
                />
              </button>

              <AnimatePresence>
                {gcalMenuAbierto && (
                  <>
                    {esMovil && (
                      <motion.div
                        key="gcal-sheet-backdrop"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: { duration: 0.16, ease: EASE_IOS } }}
                        exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
                        onClick={() => setGcalMenuAbierto(false)}
                        aria-hidden="true"
                        className="fixed inset-0 z-[10001] bg-slate-950/70"
                      />
                    )}
                    <motion.div
                      key="gcal-oauth-menu"
                      role="dialog"
                      aria-modal={esMovil ? 'true' : undefined}
                      aria-label="Gestión de Google Calendar"
                      drag={esMovil ? 'y' : false}
                      dragConstraints={{ top: 0 }}
                      dragElastic={0.2}
                      onDragEnd={(_, info) => {
                        if (esMovil && (info.offset.y > 90 || info.velocity.y > 400)) {
                          setGcalMenuAbierto(false);
                        }
                      }}
                      initial={esMovil ? { opacity: 0, y: '100%' } : { opacity: 0, scale: 0.97, y: -4 }}
                      animate={
                        esMovil
                          ? { opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }
                          : { opacity: 1, scale: 1, y: 0, transition: { duration: DURATION_MICRO, ease: EASE_IOS } }
                      }
                      exit={
                        esMovil
                          ? { opacity: 0, y: '100%', transition: { duration: 0.16, ease: EASE_IOS_EXIT } }
                          : { opacity: 0, scale: 0.97, y: -3, transition: { duration: 0.11, ease: EASE_IOS_EXIT } }
                      }
                      className={
                        esMovil
                          ? 'fixed inset-x-0 bottom-0 z-[10002] rounded-t-2xl bg-[#0D1526] border-t border-slate-800/80 shadow-cobalt-3 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-3 text-slate-200'
                          : 'absolute right-0 top-full mt-1.5 w-64 rounded-xl bg-[#0D1526] border border-slate-800/80 shadow-cobalt-3 p-3 z-[10002] space-y-2.5 text-slate-200'
                      }
                    >
                      {esMovil && (
                        <div aria-hidden="true" className="w-10 h-1 rounded-full bg-slate-700/80 mx-auto" />
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          {gcalConectado ? (
                            <CalendarCheck className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          ) : (
                            <CalendarOff className="w-4 h-4 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-100">Google Calendar</p>
                            <p className="text-[11px] text-slate-400 truncate">
                              {gcalConectado
                                ? gcalEstadoOAuth.email || 'Cuenta vinculada'
                                : 'Sin conexión activa'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setGcalMenuAbierto(false)}
                          className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06] flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                          aria-label="Cerrar panel Google Calendar"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>

                      {gcalConectado ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={gcalExternoEstado === 'loading'}
                            onClick={() => {
                              setGcalMenuAbierto(false);
                              void handleSincronizarGoogleCalendar();
                            }}
                            className="w-full min-h-[44px] md:min-h-[34px] px-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${gcalExternoEstado === 'loading' ? 'animate-spin' : ''}`}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>Sincronizar ahora</span>
                          </button>
                          {confirmandoDesconectarGcal ? (
                            <div className="p-2 rounded-xl bg-rose-950/50 border border-rose-500/40 flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-rose-200">¿Desconectar cuenta?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setConfirmandoDesconectarGcal(false)}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.06] text-slate-300 text-xs font-medium cursor-pointer"
                                >
                                  No
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmandoDesconectarGcal(false);
                                    void handleDesconectarGoogleCalendar();
                                  }}
                                  className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                                >
                                  Sí
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic('selection');
                                setConfirmandoDesconectarGcal(true);
                                if (confirmDesconectarTimerRef.current !== null) {
                                  window.clearTimeout(confirmDesconectarTimerRef.current);
                                }
                                confirmDesconectarTimerRef.current = window.setTimeout(() => {
                                  setConfirmandoDesconectarGcal(false);
                                  confirmDesconectarTimerRef.current = null;
                                }, 4000);
                              }}
                              className="w-full min-h-[44px] md:min-h-[32px] px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                            >
                              <LogOut className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                              <span>Desconectar</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          <p className="text-[11px] text-slate-400 leading-relaxed">
                            Conecta tu cuenta para sincronizar bloques del PMO con Google Calendar y visualizar tus eventos externos.
                          </p>
                          <button
                            type="button"
                            disabled={gcalConectando}
                            onClick={() => void handleConectarGoogleCalendar()}
                            className="w-full min-h-[44px] md:min-h-[34px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-100 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <CalendarCheck className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>{gcalConectando ? 'Conectando...' : 'Conectar Google Calendar'}</span>
                          </button>
                        </div>
                      )}
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="w-px h-4 bg-white/[0.08] mx-0.5 shrink-0"
          />

          {/* Acción Primaria Única (+ Nuevo: Tarea, Actividad, Gasto, Ingreso) */}
          <button
            type="button"
            onClick={handleAbrirNuevoDesdeToolbar}
            className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:h-7 px-2 sm:px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            title="Nuevo registro en Calendario (Tarea, Actividad, Gasto o Ingreso)"
            aria-label="Crear nuevo registro en calendario"
          >
            <Plus className="w-4 h-4 md:w-3.5 md:h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="hidden sm:inline">Nuevo</span>
          </button>
        </div>
      </div>

      {/* Micro-Barra de Capacidad, Ajuste Rápido y Sugerencia de Aligeramiento (REQ-CALENDARIO-03) */}
      <CalendarCapacityBar
        carga={cargaDiariaPorFecha[fechaAnclaIso]}
        capacidadActualHoras={preferenciasCalendario.capacidadDiariaHoras}
        eventosDelDia={eventosDiaActivo}
        onCambiarCapacidad={(nuevaCap) => {
          void guardarPreferenciasCalendario({ capacidadDiariaHoras: nuevaCap });
        }}
        onMoverSugerenciaAManana={(evSug) => {
          void handleReprogramarRapido(
            evSug,
            calcularFechaManana(evSug.fecha),
            evSug.horaInicio || '09:00'
          );
        }}
      />

      {/* Selector Dual Móvil (<768px): Agenda | Horario con Sliding Pill iOS (REQ-CALENDARIO-02) */}
      {esMovil && (
        <div
          role="group"
          aria-label="Modo de vista móvil del calendario"
          className="flex md:hidden items-center gap-1 bg-[#0D1526] border border-slate-800/60 p-1 rounded-xl shrink-0"
        >
          {(
            [
              { id: 'agenda', label: 'Agenda', Icon: List },
              { id: 'horario', label: 'Horario', Icon: Clock }
            ] as const
          ).map(({ id, label, Icon }) => {
            const activo = vistaMovil === id;
            return (
              <button
                key={`mob-view-${id}`}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setVistaMovil(id);
                }}
                aria-pressed={activo}
                className={`relative flex-1 min-h-[44px] rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  activo ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {activo && (
                  <motion.span
                    layoutId="calendario-vista-movil-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="absolute inset-0 rounded-lg bg-sky-500/20 border border-sky-500/35 pointer-events-none"
                  />
                )}
                <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="relative z-10">{label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* 2. ÁREA PRINCIPAL DEL CALENDARIO + PANEL LATERAL "POR AGENDAR" */}
      <div className="flex-1 flex min-h-0 gap-3">
        {!esMovil && panelBacklogAbierto && (
          <CalendarBacklogPanel
            tareasVencidas={tareasVencidasReprogramar}
            tareasSinHora={tareasSinHora}
            onClose={handleCloseBacklogPanel}
            onDragStartItem={setActiveDragPayload}
            onDragEndItem={handleDragEndEvent}
            onAbrirTarea={onAbrirTarea}
          />
        )}

        <motion.div
          key={`${esMovil ? `movil-${vistaMovil}` : vista}-${rango.fechas[0] ?? fechaAnclaIso}`}
          initial={{ opacity: 0.72, x: 4 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.12, ease: EASE_IOS }}
          className="flex-1 flex flex-col min-w-0 min-h-0 gap-2.5"
        >
          {esMovil ? (
            <>
              <CalendarMobileWeekStrip
                fechasSemana={fechasSemanaMovil}
                fechaSeleccionada={fechaAnclaIso}
                hoyIso={hoyIso}
                eventosPorFecha={eventosPorFecha}
                onSelectDay={seleccionarFecha}
              />
              {vistaMovil === 'agenda' ? (
                <CalendarMobileAgenda
                  fechasSemana={fechasSemanaMovil}
                  fechaSeleccionada={fechaAnclaIso}
                  hoyIso={hoyIso}
                  eventosPorFecha={eventosPorFecha}
                  marcadoresEjecucion={marcadoresEjecucionPorFecha.get(fechaAnclaIso) ?? EMPTY_MARCADORES_EJECUCION}
                  registroSuenoDia={mapaRegistrosSuenoRango.get(fechaAnclaIso) ?? null}
                  planSuenoConfig={planSuenoConfig}
                  mostrarCapaSueno={filtrosEntidad.sueno}
                  onSelectDay={seleccionarFecha}
                  onSelectEvent={handleSeleccionarEvento}
                  onToggleCompletar={handleToggleCompletar}
                  onAgendarNuevo={handleAgendarNuevoMovil}
                  ocultarTiraSuperior
                />
              ) : (
                <CalendarMobileTimeline
                  fechaSeleccionada={fechaAnclaIso}
                  hoyIso={hoyIso}
                  eventosPorFecha={eventosPorFecha}
                  marcadoresEjecucion={marcadoresEjecucionPorFecha.get(fechaAnclaIso) ?? EMPTY_MARCADORES_EJECUCION}
                  franjasSuenoDia={franjasSuenoPorFecha[fechaAnclaIso] ?? EMPTY_FRANJAS_SUENO}
                  siestasDia={siestasPorFecha[fechaAnclaIso] ?? EMPTY_SIESTAS_DIA}
                  registroSuenoDia={mapaRegistrosSuenoRango.get(fechaAnclaIso) ?? null}
                  registroSuenoSiguiente={
                    mapaRegistrosSuenoRango.get(desplazarFechaIso(fechaAnclaIso, 1)) ?? null
                  }
                  planSuenoConfig={planSuenoConfig}
                  mostrarCapaSueno={filtrosEntidad.sueno}
                  onSelectEvent={handleSeleccionarEvento}
                  onToggleCompletar={handleToggleCompletar}
                  onSeleccionarHuecoLibre={handleSeleccionarHuecoLibre}
                />
              )}
            </>
          ) : vista === 'mes' ? (
            <CalendarMonthGrid
              fechas={rango.fechas}
              mesActivo={fechaAncla.getMonth()}
              hoyIso={hoyIso}
              eventosPorFecha={eventosPorFecha}
              onSelectEvent={handleSeleccionarEvento}
              onSelectDay={handleSeleccionarDiaDesdeMes}
            />
          ) : (
            <CalendarTimeGrid
              fechas={rango.fechas}
              hoyIso={hoyIso}
              eventosPorFecha={eventosPorFecha}
              marcadoresEjecucionPorFecha={marcadoresEjecucionPorFecha}
              franjasSuenoPorFecha={franjasSuenoPorFecha}
              mostrarCapaSueno={filtrosEntidad.sueno}
              cargaDiariaPorFecha={cargaDiariaPorFecha}
              activeDragPayload={activeDragPayload}
              onDragStartEvent={setActiveDragPayload}
              onDragEndEvent={handleDragEndEvent}
              onDropItem={handleDropItem}
              onResizeEvent={handleResizeEvent}
              onSelectEmptySlot={handleSelectEmptySlot}
              onSelectEvent={handleSeleccionarEvento}
              onToggleCompletar={handleToggleCompletar}
              bloqueadoPorPopover={Boolean(
                slotNuevo || eventoActivo || capasAbierto || datePickerAbierto
              )}
              onSelectDay={handleSelectDayFromGrid}
            />
          )}
        </motion.div>
      </div>

      {/* 3. POPOVER / BOTTOM SHEET LIGERO DE ACCIÓN RÁPIDA EN EVENTO */}
      <CalendarEventPopover
        evento={eventoActivo}
        anchor={popoverAnchor}
        onClose={handleCerrarPopover}
        onIniciarPomodoro={handleIniciarPomodoro}
        onToggleCompletar={handleToggleCompletar}
        onVerEditar={handleVerEditar}
        onDevolverABacklog={handleDevolverABacklog}
        onReprogramarRapido={handleReprogramarRapido}
        onEditarEventoGCal={handleEditarEventoGCal}
        onEliminarEventoGCal={handleEliminarEventoGCal}
        onCrearNotaReunionGCal={handleCrearNotaReunionGCal}
        onConvertirGCalEnTarea={handleConvertirGCalEnTarea}
        huecosLibresDia={huecosLibresEventoActivo}
        franjasSuenoPorFecha={franjasSuenoPorFecha}
        siestasPorFecha={siestasPorFecha}
        procesandoCompletado={procesandoCompletado}
      />

      {/* 3B. CAJÓN MÓVIL "POR AGENDAR" (REQ-CALENDARIO-03) */}
      <CalendarMobileBacklogSheet
        isOpen={backlogSheetAbierto}
        onClose={() => setBacklogSheetAbierto(false)}
        fechaSeleccionada={fechaAnclaIso}
        hoyIso={hoyIso}
        tareasVencidas={tareasVencidasReprogramar}
        tareasSinHora={tareasSinHora}
        huecosLibresDia={huecosLibresDiaActivo}
        onAgendarTarea={handleAgendarDesdeBacklogMovil}
      />

      {/* 4. MINI-POPOVER / BOTTOM SHEET DE CREACIÓN AL VUELO DE 4 ENTIDADES (REQ-UX-CAL-10 / REQ-CALENDARIO-02) */}
      <AnimatePresence>
        {slotNuevo && quickCreatePosition && (
          <>
            {esMovil && (
              <motion.div
                key="calendario-quick-create-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.16, ease: EASE_IOS } }}
                exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
                onClick={() => setSlotNuevo(null)}
                aria-hidden="true"
                className="fixed inset-0 z-[10001] bg-slate-950/70"
              />
            )}
            <motion.div
              key="calendario-quick-create-popover"
              ref={quickCreateRef}
              role="dialog"
              aria-modal={esMovil ? 'true' : undefined}
              aria-label="Crear registro rápido en calendario"
              drag={esMovil ? 'y' : false}
              dragConstraints={{ top: 0 }}
              dragElastic={0.2}
              onDragEnd={(_, info) => {
                if (esMovil && (info.offset.y > 90 || info.velocity.y > 400)) {
                  setSlotNuevo(null);
                }
              }}
              initial={esMovil ? { opacity: 0, y: '100%' } : { opacity: 0, scale: 0.97, y: 4 }}
              animate={
                esMovil
                  ? { opacity: 1, y: 0, transition: SPRING_IOS_TIGHT }
                  : {
                      opacity: 1,
                      scale: 1,
                      y: 0,
                      transition: { duration: DURATION_MICRO, ease: EASE_IOS }
                    }
              }
              exit={
                esMovil
                  ? { opacity: 0, y: '100%', transition: { duration: 0.16, ease: EASE_IOS_EXIT } }
                  : {
                      opacity: 0,
                      scale: 0.97,
                      y: 3,
                      transition: { duration: 0.11, ease: EASE_IOS_EXIT }
                    }
              }
              style={
                esMovil
                  ? undefined
                  : {
                      top: quickCreatePosition.top,
                      left: quickCreatePosition.left,
                      width: 340
                    }
              }
              className={
                esMovil
                  ? 'fixed inset-x-0 bottom-0 z-[10002] rounded-t-2xl bg-[#0D1526] border-t border-slate-800/80 shadow-cobalt-3 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] max-h-[88dvh] overflow-y-auto text-slate-200 select-none transform-gpu will-change-[transform,opacity]'
                  : 'fixed z-[10002] bg-[#0D1526] border border-slate-800/80 rounded-xl shadow-cobalt-3 p-3.5 text-slate-200 select-none transform-gpu will-change-[transform,opacity]'
              }
            >
              {esMovil && (
                <div
                  aria-hidden="true"
                  className="w-10 h-1 rounded-full bg-slate-700/80 mx-auto mb-3 shrink-0"
                />
              )}
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-slate-400 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="truncate">{formatearFechaCortaEs(slotNuevo.fecha)}</span>
                  {(tipoNuevoEvento === 'tarea' || tipoNuevoEvento === 'actividad') && (
                    <>
                      <span className="text-slate-500">·</span>
                      <span className="shrink-0">
                        {slotNuevo.horaInicio}–{slotNuevo.horaFin}
                      </span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSlotNuevo(null)}
                  className="min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:h-7 md:w-7 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                  aria-label="Cerrar creación rápida"
                  title="Cerrar (Esc)"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>

          <form onSubmit={handleConfirmarCrearRapido} className="space-y-3">
            {/* Selector Segmentado Compacto de Entidades (+ Google Calendar cuando conectado) */}
            <div className={`grid ${gcalConectado ? 'grid-cols-5' : 'grid-cols-4'} gap-0.5 bg-white/[0.03] border border-white/[0.06] p-0.5 rounded-lg`}>
              {(
                [
                  { id: 'tarea' as const, label: 'Tarea', activeText: 'text-sky-300', pillClass: 'bg-sky-500/15 border-sky-400/30', icon: <CheckSquare className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" /> },
                  { id: 'actividad' as const, label: 'Activ.', activeText: 'text-indigo-200', pillClass: 'bg-indigo-500/15 border-indigo-300/30', icon: <Activity className="w-3.5 h-3.5 text-indigo-300" strokeWidth={1.75} aria-hidden="true" /> },
                  { id: 'gasto' as const, label: 'Gasto', activeText: 'text-amber-200', pillClass: 'bg-amber-500/15 border-amber-300/30', icon: <TrendingDown className="w-3.5 h-3.5 text-amber-300/90" strokeWidth={1.75} aria-hidden="true" /> },
                  { id: 'ingreso' as const, label: 'Ingreso', activeText: 'text-teal-200', pillClass: 'bg-teal-500/15 border-teal-400/30', icon: <TrendingUp className="w-3.5 h-3.5 text-teal-400" strokeWidth={1.75} aria-hidden="true" /> },
                  ...(gcalConectado
                    ? [{ id: 'gcal' as const, label: 'GCal', activeText: 'text-emerald-200', pillClass: 'bg-emerald-500/15 border-emerald-400/35', icon: <CalendarCheck className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} aria-hidden="true" /> }]
                    : [])
                ]
              ).map((opt) => {
                const activo = tipoNuevoEvento === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic('selection');
                      setTipoNuevoEvento(opt.id);
                    }}
                    aria-pressed={activo}
                    className={`relative py-1.5 px-1 rounded-md text-[10px] font-medium flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                      activo ? opt.activeText : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    {activo && (
                      <motion.span
                        layoutId="calendario-quickcreate-tipo-pill"
                        transition={SPRING_IOS_TIGHT}
                        aria-hidden="true"
                        className={`pointer-events-none absolute inset-0 z-0 rounded-md border ${opt.pillClass}`}
                      />
                    )}
                    <span className="relative z-10 inline-flex flex-col items-center gap-0.5">
                      {opt.icon}
                      <span>{opt.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Concepto + Monto fluido con wrap en 360px para Gasto / Ingreso */}
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={tituloNuevoEvento}
                onChange={(e) => setTituloNuevoEvento(e.target.value)}
                aria-label="Título o concepto del registro"
                placeholder={
                  tipoNuevoEvento === 'tarea'
                    ? 'Título de la tarea...'
                    : tipoNuevoEvento === 'actividad'
                    ? 'Nombre de la actividad...'
                    : tipoNuevoEvento === 'gasto'
                    ? 'Concepto del gasto...'
                    : tipoNuevoEvento === 'ingreso'
                    ? 'Concepto del ingreso...'
                    : 'Título del evento Google Calendar...'
                }
                className="flex-1 min-w-[160px] min-h-[40px] md:min-h-0 md:h-8 bg-white/[0.03] border border-white/[0.08] focus:border-sky-500/60 rounded-lg px-2.5 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none transition-colors"
              />

              {(tipoNuevoEvento === 'gasto' || tipoNuevoEvento === 'ingreso') && (
                <div className="flex items-center gap-1 shrink-0">
                  <div
                    className="flex items-center rounded-lg bg-white/[0.03] border border-white/[0.08] p-0.5"
                    role="group"
                    aria-label="Seleccionar moneda"
                  >
                    {(['PEN', 'USD', 'EUR'] as const).map((mon) => {
                      const activa = monedaNuevoEvento === mon;
                      return (
                        <button
                          key={mon}
                          type="button"
                          onClick={() => setMonedaNuevoEvento(mon)}
                          className={`relative min-h-[36px] sm:min-h-0 sm:h-7 px-2 sm:px-1.5 rounded text-[11px] sm:text-[10px] font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                            activa ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {activa && (
                            <motion.span
                              layoutId="calendario-quick-moneda-pill"
                              transition={SPRING_IOS_TIGHT}
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 z-0 rounded bg-sky-500/20 border border-sky-500/35"
                            />
                          )}
                          <span className="relative z-10">{mon}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="relative w-24 shrink-0 flex items-center">
                    <span className="absolute left-2 font-mono tabular-nums text-[11px] text-slate-400 pointer-events-none">
                      {obtenerSimboloMoneda(monedaNuevoEvento)}
                    </span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={montoNuevoEvento}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => setMontoNuevoEvento(e.target.value)}
                      placeholder="0.00"
                      aria-label={`Monto en ${monedaNuevoEvento}`}
                      className="w-full min-h-[40px] md:min-h-0 md:h-8 bg-white/[0.03] border border-white/[0.08] focus:border-amber-400/60 rounded-lg pl-6 pr-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 placeholder-slate-400 focus:outline-none transition-colors"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Controles editables de Fecha, Hora inicio y Duración (REQ-CALENDARIO-02) */}
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Fecha</span>
                  <input
                    type="date"
                    value={slotNuevo.fecha}
                    onChange={(e) => handleActualizarSlotFecha(e.target.value)}
                    aria-label="Fecha del registro"
                    className="w-full min-h-[40px] md:min-h-[32px] bg-white/[0.03] border border-white/[0.08] focus:border-sky-500/60 rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none transition-colors"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <span>Hora inicio</span>
                  <input
                    type="time"
                    value={slotNuevo.horaInicio}
                    onChange={(e) => handleActualizarSlotHora(e.target.value)}
                    aria-label="Hora de inicio"
                    className="w-full min-h-[40px] md:min-h-[32px] bg-white/[0.03] border border-white/[0.08] focus:border-sky-500/60 rounded-lg px-2 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none transition-colors"
                  />
                </label>
              </div>

              {(tipoNuevoEvento === 'tarea' || tipoNuevoEvento === 'actividad' || tipoNuevoEvento === 'gcal') && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-1 flex-1" role="group" aria-label="Presets de duración">
                    {(
                      [
                        { min: 30, label: '30m' },
                        { min: 60, label: '1h' },
                        { min: 90, label: '1.5h' },
                        { min: 120, label: '2h' }
                      ] as const
                    ).map((preset) => {
                      const activo = slotNuevo.duracionMinutos === preset.min;
                      return (
                        <button
                          key={`dur-${preset.min}`}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            handleActualizarSlotDuracion(preset.min);
                          }}
                          className={`flex-1 min-h-[40px] md:min-h-[30px] px-1.5 rounded-lg text-[11px] font-mono tabular-nums font-medium border transition-colors cursor-pointer ${
                            activo
                              ? 'bg-sky-500/20 text-sky-300 border-sky-500/40'
                              : 'bg-white/[0.03] text-slate-400 border-white/[0.07] hover:text-slate-200'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="relative w-20 shrink-0 flex items-center">
                    <input
                      type="number"
                      min="5"
                      max="1440"
                      step="15"
                      value={slotNuevo.duracionMinutos}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => handleActualizarSlotDuracion(Number(e.target.value))}
                      aria-label="Duración en minutos"
                      className="w-full min-h-[40px] md:min-h-[30px] bg-white/[0.03] border border-white/[0.08] focus:border-sky-500/60 rounded-lg pl-2 pr-6 text-base sm:text-xs font-mono tabular-nums text-slate-100 focus:outline-none transition-colors"
                    />
                    <span className="absolute right-2 font-mono text-[10px] text-slate-400 pointer-events-none">
                      m
                    </span>
                  </div>
                </div>
              )}

              {tipoNuevoEvento === 'gcal' && (
                <input
                  type="text"
                  value={ubicacionNuevoEvento}
                  onChange={(e) => setUbicacionNuevoEvento(e.target.value)}
                  placeholder="Ubicación o enlace (opcional)..."
                  aria-label="Ubicación del evento Google Calendar"
                  className="w-full min-h-[40px] md:min-h-[30px] bg-white/[0.03] border border-white/[0.08] focus:border-emerald-400/60 rounded-lg px-2.5 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none transition-colors"
                />
              )}
            </div>

            {/* Acceso rápido para encajar una tarea pendiente del backlog en este hueco (REQ-CALENDARIO-03) */}
            {tareasPorAgendar.length > 0 && (
              <div className="pt-1 border-t border-white/[0.06] space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setMostrarEncajeBacklog((prev) => !prev);
                  }}
                  aria-expanded={mostrarEncajeBacklog}
                  className="w-full min-h-[36px] md:min-h-[30px] px-2.5 rounded-lg bg-white/[0.03] hover:bg-sky-500/10 border border-white/[0.07] hover:border-sky-500/30 text-slate-300 hover:text-sky-200 text-[11px] font-medium flex items-center justify-between transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Inbox className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span>Encajar tarea pendiente ({tareasPorAgendar.length})</span>
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${mostrarEncajeBacklog ? 'rotate-180 text-sky-400' : 'text-slate-500'}`}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </button>

                {mostrarEncajeBacklog && (
                  <div className="max-h-36 overflow-y-auto custom-scrollbar space-y-1">
                    {tareasPorAgendar.slice(0, 8).map((tarea) => (
                      <button
                        key={`encajar-${tarea.id}`}
                        type="button"
                        onClick={async () => {
                          if (!slotNuevo) return;
                          triggerHaptic('light');
                          const ok = await handleAgendarDesdeBacklogMovil(
                            tarea.id,
                            slotNuevo.fecha,
                            slotNuevo.horaInicio,
                            slotNuevo.duracionMinutos
                          );
                          if (ok) {
                            setSlotNuevo(null);
                            setMostrarEncajeBacklog(false);
                          }
                        }}
                        className="w-full px-2.5 py-2 rounded-lg bg-[#040711]/70 hover:bg-sky-500/15 border border-slate-800/70 hover:border-sky-500/35 text-left flex items-center justify-between gap-2 transition cursor-pointer"
                      >
                        <span className="text-xs text-slate-200 truncate flex-1">
                          {tarea.nombre_tarea_actividad}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] text-sky-300 shrink-0">
                          {slotNuevo.horaInicio}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Pie unificado: Más detalles + Crear ↵ */}
            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-white/[0.06]">
              <button
                type="button"
                onClick={handleAbrirMasDetalles}
                className="text-[11px] font-medium text-slate-400 hover:text-sky-300 inline-flex items-center gap-1.5 transition cursor-pointer"
                title="Abrir formulario completo con más campos"
              >
                <ExternalLink className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Más detalles</span>
              </button>

              <button
                type="submit"
                disabled={creandoEvento || !tituloNuevoEvento.trim()}
                className="min-h-[44px] md:min-h-0 md:h-7 px-3.5 md:px-2.5 rounded-lg text-xs font-medium text-sky-300 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              >
                <span>{creandoEvento ? 'Creando...' : 'Crear'}</span>
                <kbd className="font-mono text-[10px] text-sky-300/75 leading-none">↵</kbd>
              </button>
            </div>
            </form>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* 6. MODALES DE INTEGRIDAD: DoD Y ALCANCE DE RECURRENCIA (REQ-CALENDARIO-01) */}
      <ModalDoDAdvertencia
        isOpen={Boolean(alertaDoD)}
        onClose={() => setAlertaDoD(null)}
        onConfirmar={() => {
          void handleConfirmarForzarDoD();
        }}
        onAbrirTarea={
          alertaDoD && onAbrirTarea
            ? () => {
                const tareaId = alertaDoD.evento.sourceId;
                setAlertaDoD(null);
                handleCerrarPopover();
                onAbrirTarea(tareaId);
              }
            : undefined
        }
        tareaCodigo={alertaDoD?.evento.codigoLegado || ''}
        tareaNombre={alertaDoD?.evento.titulo || ''}
        pendientes={alertaDoD?.pendientes ?? 0}
        total={alertaDoD?.total ?? 0}
      />

      <ModalAlcanceRecurrencia
        isOpen={Boolean(reprogramacionRecurrentePendiente)}
        accion="editar"
        tituloActividad={reprogramacionRecurrentePendiente?.evento.titulo || ''}
        fechaActual={reprogramacionRecurrentePendiente?.evento.fecha || ''}
        onSeleccionarAlcance={(alcance) => {
          void handleConfirmarAlcanceReprogramacion(alcance);
        }}
        onClose={() => setReprogramacionRecurrentePendiente(null)}
      />
    </div>
  );
};

export default ViewCalendario;
