import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useHabitos } from '../../hooks/useHabitos';
import { TarjetaHabito, renderIconoCategoriaVida } from './TarjetaHabito';
import { ModalActividadFlow } from '../Modals/ModalActividadFlow';
import { ModalDetalleMeta360 } from './Metas/ModalDetalleMeta360';
import { calcularProgresoBimodal, type MetaConDetalle } from '../../services/metasService';
import {
  CATEGORIAS_VIDA_MAP,
  type CategoriaVida,
  type CategoriaVidaOpcional,
  type ActividadPersonal,
  type AlcanceRecurrencia,
  type HitoPlanRecord,
  type HabitoLogRecord
} from '../../types';
import {
  esElementoArchivado,
  evaluarFiltroTemporal,
  evaluarFiltroMeta,
  deduplicarHitosPlan
} from '../../utils/entityNormalizer';
import {
  Flame,
  CheckCircle2,
  PieChart,
  Search,
  Sparkles,
  Plus,
  Activity,
  SlidersHorizontal,
  X,
  Wallet,
  Repeat,
  Target,
  Sun,
  CalendarRange,
  Layers,
  RotateCcw,
  ArrowUpDown,
  Check
} from 'lucide-react';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { ModalAlcanceRecurrencia } from '../Modals/ModalAlcanceRecurrencia';
import { ModalRegistroAvanceHabito } from '../Modals/ModalRegistroAvanceHabito';
import { ModalDecisionMoraHabito } from '../Modals/ModalDecisionMoraHabito';
import { SelectIconicoCobalt, type OpcionSelectCobalt } from '../UI/SelectIconicoCobalt';
import { recalcularProgresoMetaLocal } from '../../services/metasService';
import { esActividadCompletadaHoy, type ModoResolucionMora } from '../../services/habitosService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { evaluarOcurrenciaEnFecha } from '../../utils/recurrenceEngine';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import { VistaMiDiaHabitosMovil } from './VistaMiDiaHabitosMovil';
import { usePomodoroMeta } from '../../context/PomodoroGlobalContext';

const EMPTY_ARRAY: never[] = [];
const EMPTY_HITOS_PLAN: HitoPlanRecord[] = [];
const EMPTY_LOGS_CUMPLIMIENTO: HabitoLogRecord[] = [];

type ActividadesVinculadasProp = React.ComponentProps<typeof TarjetaHabito>['actividadesVinculadas'];

function leerCampoTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

interface ColumnaHabitosData {
  pendientes: ActividadPersonal[];
  completadas: ActividadPersonal[];
  total: number;
  pctCompletado: number;
  horasHoy: number;
  horasPlanificadas: number;
}

const OPCIONES_FILTRO_TEMPORAL = [
  { key: 'HOY', label: 'Hoy', tooltip: 'Filtrar por hoy', Icon: Sun },
  { key: 'SEMANA', label: 'Semana', tooltip: 'Filtrar por esta semana', Icon: CalendarRange },
  { key: 'TODOS', label: 'Todo', tooltip: 'Ver todas las actividades', Icon: Layers }
] as const;

const CATEGORIAS_CANONICAS: CategoriaVida[] = [
  'SALUD_DEPORTE',
  'DESARROLLO_ESTUDIO',
  'LABORAL_HONORARIO',
  'FINANZAS_TRAMITES',
  'SOCIAL_FAMILIA',
  'PERSONAL_DESCANSO'
];

type CategoriaColumnaTablero = CategoriaVida | 'SIN_PILAR';

const CONFIG_SIN_PILAR = {
  clave: 'SIN_PILAR' as const,
  nombre: 'Sin Pilar',
  icono: 'Compass',
  colorBarra: 'bg-slate-500',
  badgeClase: 'bg-slate-800/60 text-slate-300 border-slate-700/60',
  accentBorder: 'hover:border-slate-500/50'
};

function resolverConfigColumna(catKey: CategoriaColumnaTablero) {
  return catKey === 'SIN_PILAR' ? CONFIG_SIN_PILAR : CATEGORIAS_VIDA_MAP[catKey];
}

type ModoOrden = 'TIME' | 'GOAL' | 'ALPHA' | 'STREAK' | 'PRIORITY';
type FiltroCompromiso = 'TODOS' | 'HABITUAL' | 'UNICO' | 'RACHA';
export type FiltroTemporal = 'HOY' | 'SEMANA' | 'TODOS';

export const HORIZONTE_HABITOS_DEFAULT: FiltroTemporal = 'HOY';

export const TIPOS_HABITO_INCLUSIVOS = [
  'HABITUAL',
  'HABITO_MANTENIMIENTO',
  'HABITO_ACUMULATIVO',
  'CHECKLIST_META'
] as const;

export function esTipoHabitoRecurrente(tipo?: string): boolean {
  if (!tipo) return false;
  return (TIPOS_HABITO_INCLUSIVOS as readonly string[]).includes(tipo);
}

export function coincideActividadConHorizonte(
  a: ActividadPersonal,
  filtroTemporal: FiltroTemporal,
  hoyStr: string,
  diasSemanaActual: readonly string[]
): boolean {
  if (filtroTemporal === 'TODOS') return true;

  const tieneRec = Boolean(
    (a.frecuencia_ciclo && a.frecuencia_ciclo !== 'NINGUNA') ||
    (a.regla_repeticion && a.regla_repeticion.trim() !== '')
  );
  const esRutinaria = esTipoHabitoRecurrente(a.tipo_compromiso) || tieneRec;

  if (filtroTemporal === 'HOY') {
    const fProgLimpia = (a.fecha_programada || '').split(/[\sT]/)[0];
    const completadaHoy = esActividadCompletadaHoy(a, hoyStr);
    const estaEnMora =
      Boolean(fProgLimpia) &&
      fProgLimpia < hoyStr &&
      !completadaHoy &&
      (!a.fecha_fin || fProgLimpia <= a.fecha_fin);

    if (esRutinaria) {
      const agendadaHoy = fProgLimpia === hoyStr;
      const aplicaPorRecurrenciaHoy = evaluarOcurrenciaEnFecha(a, hoyStr);
      return agendadaHoy || estaEnMora || completadaHoy || aplicaPorRecurrenciaHoy;
    }

    const fechaHoyRef = new Date(`${hoyStr}T12:00:00`);
    return evaluarFiltroTemporal(a.fecha_programada, 'HOY', fechaHoyRef) || estaEnMora || completadaHoy;
  }

  if (filtroTemporal === 'SEMANA') {
    const fechaHoyRef = new Date(`${hoyStr}T12:00:00`);
    if (esRutinaria) {
      return (
        evaluarFiltroTemporal(a.fecha_programada, 'SEMANA', fechaHoyRef) ||
        diasSemanaActual.some((fDia) => evaluarOcurrenciaEnFecha(a, fDia))
      );
    }
    return evaluarFiltroTemporal(a.fecha_programada, 'SEMANA', fechaHoyRef);
  }

  return true;
}

export interface TableroHabitosProps {
  ocultarHeader?: boolean;
}

export const TableroHabitos: React.FC<TableroHabitosProps> = ({ ocultarHeader = false }) => {
  const {
    actividades,
    todasLasActividades,
    subtareasPorPadre,
    metasPorHabitoId,
    actividadesPorHabitoId,
    metasPlanes,
    vinculos: vinculosPlan,
    filtroTexto,
    setFiltroTexto,
    toggleCompletar,
    registrarAvance,
    toggleSubtarea,
    eliminarConAlcance,
    cargando
  } = useHabitos();

  const { programarEliminacion, estaOculto, hiddenIdsSet } = useUndoDelete();
  const { tareaActivaId, entidadActiva, enEjecucion, iniciarPomodoroParaTarea } = usePomodoroMeta();

  // UI Optimista de check-in (0ms de latencia)
  const [optimisticCompletados, setOptimisticCompletados] = useState<Record<string, boolean>>({});

  // Modales elevados (Single Instance Modal Pattern)
  const [modalAlcance, setModalAlcance] = useState<{
    isOpen: boolean;
    accion: 'editar' | 'eliminar';
    actividad: ActividadPersonal;
  } | null>(null);

  const [modalAvance, setModalAvance] = useState<{
    isOpen: boolean;
    actividad: ActividadPersonal;
  } | null>(null);

  const [filtroMetaId, setFiltroMetaId] = useState<string>('TODAS');
  const [meta360Id, setMeta360Id] = useState<string | null>(null);
  const [filtroCompromiso, setFiltroCompromiso] = useState<FiltroCompromiso>('TODOS');
  const [filtroTemporal, setFiltroTemporal] = useState<FiltroTemporal>(HORIZONTE_HABITOS_DEFAULT);
  const [modoOrden, setModoOrden] = useState<ModoOrden>('TIME');
  const [modoVistaMovil, setModoVistaMovil] = useState<'MI_DIA' | 'PILARES'>('MI_DIA');
  const [filtrosPopoverAbierto, setFiltrosPopoverAbierto] = useState(false);
  const filtrosPopoverRef = useRef<HTMLDivElement>(null);

  // Cerrar Popover Unificado de Filtros con Escape (LIFO) y clic fuera
  useEffect(() => {
    if (!filtrosPopoverAbierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        setFiltrosPopoverAbierto(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (filtrosPopoverRef.current && !filtrosPopoverRef.current.contains(e.target as Node)) {
        setFiltrosPopoverAbierto(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [filtrosPopoverAbierto]);

  // Ventana móvil de los últimos 120 días indexada por fecha_registro (REQ-PERF-P2-01)
  const fechaCorteLogs = useMemo(
    () => formatFechaIsoLocal(new Date(Date.now() - 120 * 24 * 60 * 60 * 1000)),
    []
  );

  // Consulta consolidada Dexie (1 único useLiveQuery con Promise.all síncrono)
  const tableroExtrasLive = useLiveQuery(
    async () => {
      const [hitosArr, logsArr] = await Promise.all([
        db.planes_accion_hitos.toArray(),
        db.habito_cumplimiento_logs.where('fecha_registro').aboveOrEqual(fechaCorteLogs).toArray()
      ]);
      return { hitosArr, logsArr };
    },
    [fechaCorteLogs]
  );

  const hitosRaw = tableroExtrasLive?.hitosArr ?? EMPTY_HITOS_PLAN;
  const hitosPlan = useMemo(() => deduplicarHitosPlan(hitosRaw), [hitosRaw]);
  const logsCumplimiento = tableroExtrasLive?.logsArr ?? EMPTY_LOGS_CUMPLIMIENTO;

  const metaActiva360: MetaConDetalle | null = useMemo(() => {
    if (!meta360Id) return null;
    const base = (metasPlanes || []).find((m) => m.id === meta360Id);
    if (!base) return null;
    const mapAct = new Map((todasLasActividades || actividades).map((a) => [a.id, a]));
    const hitosMeta = hitosPlan
      .filter((h) => h.meta_id === base.id)
      .sort((a, b) => (a.orden_secuencia || 0) - (b.orden_secuencia || 0));
    const vinculosMeta = vinculosPlan
      .filter((v) => v.meta_id === base.id)
      .map((v) => ({ ...v, habito: mapAct.get(v.habito_id) }));
    const calculo = calcularProgresoBimodal(base, hitosMeta, vinculosMeta);
    return {
      ...base,
      hitos: hitosMeta,
      vinculos: vinculosMeta,
      ...calculo
    };
  }, [meta360Id, metasPlanes, todasLasActividades, actividades, hitosPlan, vinculosPlan]);

  // Estados Modal Canónico ActividadFlow
  const [modalActividadAbierto, setModalActividadAbierto] = useState(false);
  const [actividadEditar, setActividadEditar] = useState<ActividadPersonal | null>(null);
  const [categoriaSeleccionada, setCategoriaSeleccionada] = useState<CategoriaVidaOpcional>('SALUD_DEPORTE');
  const [alcanceEdicion, setAlcanceEdicion] = useState<AlcanceRecurrencia>('ALL');
  // Selector de categoría activa en móvil (REQ-PWA-07)
  const [categoriaMovilActiva, setCategoriaMovilActiva] = useState<CategoriaColumnaTablero>('SALUD_DEPORTE');

  const limpiarFiltros = useCallback(() => {
    setFiltroTexto('');
    setFiltroTemporal(HORIZONTE_HABITOS_DEFAULT);
    setFiltroMetaId('TODAS');
    setFiltroCompromiso('TODOS');
    setModoOrden('TIME');
    setCategoriaMovilActiva('SALUD_DEPORTE');
    setCategoriaSeleccionada('SALUD_DEPORTE');
    setFiltrosPopoverAbierto(false);
  }, [setFiltroTexto]);

  // Listener para evento custom global 'pmo:clear-filters' (tecla X) (REQ-UI-UX-16-FEAT)
  useEffect(() => {
    window.addEventListener('pmo:clear-filters', limpiarFiltros);
    return () => {
      window.removeEventListener('pmo:clear-filters', limpiarFiltros);
    };
  }, [limpiarFiltros]);

  const hoyStr = formatFechaIsoLocal();

  // Metas ordenadas alfabéticamente para el selector
  const metasPlanesOrdenadas = useMemo(() => {
    return [...(metasPlanes || [])].sort((a, b) =>
      (a.nombre_meta || '').localeCompare(b.nombre_meta || '')
    );
  }, [metasPlanes]);

  // Opciones Cobalt desacopladas para SelectIconicoCobalt de Metas
  const opcionesFiltroMeta: OpcionSelectCobalt[] = useMemo(() => {
    const base: OpcionSelectCobalt[] = [
      { valor: 'TODAS', etiqueta: 'Todas las Metas', subtitulo: 'Vista completa de hábitos', icono: Target },
      { valor: '__SIN_META__', etiqueta: 'Rutina Base', subtitulo: 'Actividades sin meta vinculada', icono: Repeat }
    ];
    const dinamicas: OpcionSelectCobalt[] = metasPlanesOrdenadas.map((m) => ({
      valor: m.id,
      etiqueta: m.nombre_meta || 'Meta sin nombre',
      subtitulo: m.codigo_legado ? `Código ${m.codigo_legado}` : 'Meta activa',
      badge: m.codigo_legado,
      colorBadge: 'bg-sky-500/10 text-sky-300 border-sky-500/30 font-mono font-bold',
      icono: Target
    }));
    return [...base, ...dinamicas];
  }, [metasPlanesOrdenadas]);

  // Contextual KPIs y Contadores para el Tablero según filtroMetaId (REQ-HABITS-FILTER-BY-META-16)
  const kpisTablero = useMemo(() => {
    const actsMeta = actividades.filter((a) => {
      const tieneRec = Boolean(
        (a.frecuencia_ciclo && a.frecuencia_ciclo !== 'NINGUNA') ||
        (a.regla_repeticion && a.regla_repeticion.trim() !== '')
      );
      const esRec = esTipoHabitoRecurrente(a.tipo_compromiso) || tieneRec;
      if (esRec ? a.estado === '05_Archivado' : esElementoArchivado(a, 'actividades')) return false;
      return filtroMetaId === 'TODAS' || evaluarFiltroMeta(a, filtroMetaId, metasPorHabitoId, metasPlanes);
    });

    const res = {
      total: actsMeta.length,
      countHabitual: 0,
      countUnico: 0,
      countRacha: 0,
      maxRacha: 0,
      completadosHoy: 0,
      horasInvertidas: 0,
      gastoTotal: 0,
      pilarCounts: {
        SALUD_DEPORTE: 0,
        DESARROLLO_ESTUDIO: 0,
        LABORAL_HONORARIO: 0,
        FINANZAS_TRAMITES: 0,
        SOCIAL_FAMILIA: 0,
        PERSONAL_DESCANSO: 0
      } as Record<CategoriaVida, number>
    };

    for (const a of actsMeta) {
      if (esTipoHabitoRecurrente(a.tipo_compromiso)) res.countHabitual++;
      else res.countUnico++;

      const racha = a.racha_actual || 0;
      if (racha > 0) res.countRacha++;
      if (racha > res.maxRacha) res.maxRacha = racha;

      if (a.categoria_vida && a.categoria_vida in res.pilarCounts) {
        res.pilarCounts[a.categoria_vida]++;
      }

      if (typeof a.monto_gasto_asociado === 'number' && a.monto_gasto_asociado > 0) {
        res.gastoTotal += a.monto_gasto_asociado;
      }

      if (esActividadCompletadaHoy(a, hoyStr)) {
        res.completadosHoy++;
        res.horasInvertidas += a.duracion_horas || 0;
      }
    }

    return res;
  }, [filtroMetaId, actividades, metasPorHabitoId, metasPlanes, hoyStr]);

  const pctCumplimiento = kpisTablero.total > 0 ? Math.round((kpisTablero.completadosHoy / kpisTablero.total) * 100) : 0;
  const pilaresActivos = Object.values(kpisTablero.pilarCounts).filter((c) => c > 0).length;

  const diasSemanaActual = useMemo(() => {
    const base = new Date(`${hoyStr}T12:00:00`);
    const day = base.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const lunes = new Date(base);
    lunes.setDate(base.getDate() + diffToMon);
    const arr: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(lunes);
      d.setDate(lunes.getDate() + i);
      arr.push(formatFechaIsoLocal(d));
    }
    return arr;
  }, [hoyStr]);

  // Filtrado y ordenamiento de actividades con exclusión de archivados (+10 días), meta y horizonte temporal
  const actividadesProcesadas = useMemo(() => {
    let list = actividades.filter((a) => {
      // 1. Exclusión obligatoria de Bóveda de Archivados (+10 días desde su fecha terminal)
      // Para elementos de tipo hábito/recurrente, evitar que esElementoArchivado los oculte por desfase de fecha semilla si están activos (estado !== '05_Archivado').
      const tieneRec = Boolean(
        (a.frecuencia_ciclo && a.frecuencia_ciclo !== 'NINGUNA') ||
        (a.regla_repeticion && a.regla_repeticion.trim() !== '')
      );
      const esRecurrente = esTipoHabitoRecurrente(a.tipo_compromiso) || tieneRec;
      if (esRecurrente ? a.estado === '05_Archivado' : esElementoArchivado(a, 'actividades')) {
        return false;
      }

      // 2. Filtro por meta estratégica (REQ-HABITS-FILTER-BY-META-16)
      if (!evaluarFiltroMeta(a, filtroMetaId, metasPorHabitoId, metasPlanes)) {
        return false;
      }

      // 3. Filtro por tipo de compromiso flexibilizado (REQ-FIX-01)
      if (filtroCompromiso === 'HABITUAL' && !esTipoHabitoRecurrente(a.tipo_compromiso)) return false;
      if (filtroCompromiso === 'UNICO' && esTipoHabitoRecurrente(a.tipo_compromiso)) return false;
      if (filtroCompromiso === 'RACHA' && (!a.racha_actual || a.racha_actual <= 0)) return false;

      // 4. Filtro Temporal Canónico ('HOY' | 'SEMANA' | 'TODOS')
      if (!coincideActividadConHorizonte(a, filtroTemporal, hoyStr, diasSemanaActual)) {
        return false;
      }

      return true;
    });

    list.sort((a, b) => {
      // 1. Caso 'TIME' (Orden Cronológico por hora_inicio canónica con desempate alfabético)
      if (modoOrden === 'TIME') {
        const hA = a.hora_inicio?.trim() || '99:99';
        const hB = b.hora_inicio?.trim() || '99:99';
        const diff = hA.localeCompare(hB);
        return diff !== 0 ? diff : (a.nombre_actividad || '').localeCompare(b.nombre_actividad || '');
      }

      // 2. Caso 'GOAL' (Orden por Meta Estratégica vinculada con desempate por hora)
      if (modoOrden === 'GOAL') {
        const mA = a.metaVinculada?.codigo_legado || a.meta_macro_nombre || 'ZZZ';
        const mB = b.metaVinculada?.codigo_legado || b.meta_macro_nombre || 'ZZZ';
        const diff = mA.localeCompare(mB);
        if (diff !== 0) return diff;
        const hA = a.hora_inicio?.trim() || '99:99';
        const hB = b.hora_inicio?.trim() || '99:99';
        return hA.localeCompare(hB);
      }

      // 3. Caso 'STREAK' (Mayor Racha consecutiva)
      if (modoOrden === 'STREAK') {
        return (b.racha_actual || 0) - (a.racha_actual || 0);
      }

      // 4. Caso 'ALPHA' (Alfabético A-Z)
      if (modoOrden === 'ALPHA') {
        const nomA =
          a.nombre_actividad ||
          leerCampoTextoExtra(a, 'nombre') ||
          leerCampoTextoExtra(a, 'Nombre_Actividad') ||
          leerCampoTextoExtra(a, 'Nombre') ||
          leerCampoTextoExtra(a, 'titulo');
        const nomB =
          b.nombre_actividad ||
          leerCampoTextoExtra(b, 'nombre') ||
          leerCampoTextoExtra(b, 'Nombre_Actividad') ||
          leerCampoTextoExtra(b, 'Nombre') ||
          leerCampoTextoExtra(b, 'titulo');
        return nomA.localeCompare(nomB);
      }

      // 5. Caso 'PRIORITY' (Matriz Eisenhower: Alta/P1 -> Media/P2 -> Baja/P3 -> P4)
      if (modoOrden === 'PRIORITY') {
        const mapearPrio = (prio?: string): number => {
          if (!prio) return 99;
          const p = String(prio).toUpperCase().trim();
          if (p.includes('DO_FIRST') || p.includes('01_P1') || p.includes('ALTA') || p.includes('P1')) return 1;
          if (p.includes('SCHEDULE') || p.includes('02_P2') || p.includes('MEDIA') || p.includes('P2')) return 2;
          if (p.includes('DELEGATE') || p.includes('03_P3') || p.includes('BAJA') || p.includes('P3')) return 3;
          if (p.includes('DONT_DO') || p.includes('04_P4') || p.includes('DELEGABLE') || p.includes('P4')) return 4;
          return 99;
        };
        const pA = mapearPrio(leerCampoTextoExtra(a, 'prioridad_eisenhower') || leerCampoTextoExtra(a, 'Prioridad_Eisenhower'));
        const pB = mapearPrio(leerCampoTextoExtra(b, 'prioridad_eisenhower') || leerCampoTextoExtra(b, 'Prioridad_Eisenhower'));
        if (pA !== pB) return pA - pB;
        const hA = a.hora_inicio?.trim() || '99:99';
        const hB = b.hora_inicio?.trim() || '99:99';
        return hA.localeCompare(hB);
      }

      // Fallback por defecto: Cronológico
      const hA = a.hora_inicio?.trim() || '99:99';
      const hB = b.hora_inicio?.trim() || '99:99';
      const diff = hA.localeCompare(hB);
      return diff !== 0 ? diff : (a.nombre_actividad || '').localeCompare(b.nombre_actividad || '');
    });

    return list;
  }, [actividades, filtroMetaId, metasPorHabitoId, metasPlanes, filtroCompromiso, filtroTemporal, modoOrden, hoyStr, diasSemanaActual]);

  // Pre-cálculo O(N) por Categoría (incluye columna condicional SIN_PILAR para actividades sin pilar asignado)
  const actividadesPorCategoria = useMemo<Record<CategoriaColumnaTablero, ColumnaHabitosData>>(() => {
    const mapa: Record<CategoriaColumnaTablero, ColumnaHabitosData> = {
      SIN_PILAR: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      SALUD_DEPORTE: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      DESARROLLO_ESTUDIO: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      LABORAL_HONORARIO: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      FINANZAS_TRAMITES: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      SOCIAL_FAMILIA: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 },
      PERSONAL_DESCANSO: { pendientes: [], completadas: [], total: 0, pctCompletado: 0, horasHoy: 0, horasPlanificadas: 0 }
    };

    for (const act of actividadesProcesadas) {
      if (estaOculto(act.id) || hiddenIdsSet.has(act.id) || (act.codigo_legado && hiddenIdsSet.has(act.codigo_legado))) continue;

      const rawCat = (act.categoria_vida || '').toUpperCase().trim() as CategoriaVida;
      const catFinal: CategoriaColumnaTablero = CATEGORIAS_CANONICAS.includes(rawCat) ? rawCat : 'SIN_PILAR';

      const completada =
        optimisticCompletados[act.id] !== undefined
          ? optimisticCompletados[act.id]
          : esActividadCompletadaHoy(act, hoyStr);

      const dur = Number(act.duracion_horas || 0) || 0;
      mapa[catFinal].horasPlanificadas += dur;

      if (completada) {
        mapa[catFinal].completadas.push(act);
        mapa[catFinal].horasHoy += dur;
      } else {
        mapa[catFinal].pendientes.push(act);
      }
    }

    for (const cat of ['SIN_PILAR', ...CATEGORIAS_CANONICAS] as CategoriaColumnaTablero[]) {
      const col = mapa[cat];
      col.total = col.pendientes.length + col.completadas.length;
      col.pctCompletado = col.total > 0 ? Math.round((col.completadas.length / col.total) * 100) : 0;
    }

    return mapa;
  }, [actividadesProcesadas, hiddenIdsSet, estaOculto, optimisticCompletados, hoyStr]);

  const columnasVisiblesTablero = useMemo<CategoriaColumnaTablero[]>(() => {
    return actividadesPorCategoria.SIN_PILAR.total > 0
      ? ['SIN_PILAR', ...CATEGORIAS_CANONICAS]
      : CATEGORIAS_CANONICAS;
  }, [actividadesPorCategoria.SIN_PILAR.total]);

  const handleCrearActividad = useCallback((categoriaPrevia?: CategoriaColumnaTablero) => {
    setActividadEditar(null);
    setAlcanceEdicion('ALL');
    setCategoriaSeleccionada(
      categoriaPrevia === 'SIN_PILAR' ? '' : (categoriaPrevia || 'SALUD_DEPORTE')
    );
    setModalActividadAbierto(true);
  }, []);

  // Abrir siempre el modal de edición directamente; el alcance se pregunta solo al guardar con cambios reales
  const handleEditarActividad = useCallback((act: ActividadPersonal) => {
    setActividadEditar(act);
    setAlcanceEdicion('ALL');
    setCategoriaSeleccionada(act.categoria_vida);
    setModalActividadAbierto(true);
  }, []);

  const ejecutarEliminacionActividad = useCallback((act: ActividadPersonal, alcance: AlcanceRecurrencia) => {
    programarEliminacion({
      tabla: 'actividades_personales',
      id: act.id,
      etiqueta: act.nombre_actividad || 'Hábito',
      tipo: 'ACTIVIDAD',
      commit: async () => {
        const res = await eliminarConAlcance(act.id, alcance, act.fecha_programada);
        if (res?.calendarResult) {
          if (res.calendarResult.success && res.calendarResult.mode === 'API_V3') {
            mostrarToastCobalt(res.calendarResult.message || 'Eliminado en Google Calendar', 'info');
          } else if (res.calendarResult.requiereAuth) {
            mostrarToastCobalt('Eliminado localmente · Conecta Google Calendar para sync automático', 'info', 3000);
          }
        }
      }
    });
  }, [programarEliminacion, eliminarConAlcance]);

  const handleSolicitarEliminarActividad = useCallback((act: ActividadPersonal) => {
    const tieneRecurrencia = Boolean(
      (act.frecuencia_ciclo && act.frecuencia_ciclo !== 'NINGUNA') ||
      (act.regla_repeticion && act.regla_repeticion.trim() !== '') ||
      esTipoHabitoRecurrente(act.tipo_compromiso)
    );
    if (tieneRecurrencia) {
      setModalAlcance({ isOpen: true, accion: 'eliminar', actividad: act });
    } else {
      ejecutarEliminacionActividad(act, 'ALL');
    }
  }, [ejecutarEliminacionActividad]);

  const handleConfirmarAlcance = useCallback((alcance: AlcanceRecurrencia) => {
    if (!modalAlcance) return;
    const { accion, actividad } = modalAlcance;
    setModalAlcance(null);
    if (accion === 'eliminar') {
      ejecutarEliminacionActividad(actividad, alcance);
    } else {
      setActividadEditar(actividad);
      setAlcanceEdicion(alcance);
      setCategoriaSeleccionada(actividad.categoria_vida);
      setModalActividadAbierto(true);
    }
  }, [modalAlcance, ejecutarEliminacionActividad]);

  // Reconciliación automática: libera cada estado optimista apenas useLiveQuery refleje el nuevo registro en Dexie
  useEffect(() => {
    setOptimisticCompletados((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      const mapAct = new Map(actividades.map((a) => [a.id, a]));
      for (const id of keys) {
        const act = mapAct.get(id);
        if (!act || esActividadCompletadaHoy(act, hoyStr) === prev[id]) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [actividades, hoyStr]);

  // Toggle de completado con lock síncrono por ID + UI Optimista persistente
  const [actividadMoraModal, setActividadMoraModal] = useState<ActividadPersonal | null>(null);
  const inFlightIdsRef = useRef<Set<string>>(new Set());

  const handleToggleCompletar = useCallback(async (act: ActividadPersonal, completadoDeseado: boolean) => {
    if (inFlightIdsRef.current.has(act.id)) {
      return {
        actividadActualizada: act,
        esRepetida: false,
        nuevaRacha: act.racha_actual || 0
      };
    }
    const fProg = (act.fecha_programada || '').split(/[\sT]/)[0];
    const tieneRecurrencia = Boolean(
      (act.frecuencia_ciclo && act.frecuencia_ciclo !== 'NINGUNA') ||
      (act.regla_repeticion && act.regla_repeticion.trim() !== '') ||
      act.tipo_compromiso === 'HABITUAL'
    );
    const estaEnMora = Boolean(fProg && fProg < hoyStr);

    if (completadoDeseado && tieneRecurrencia && estaEnMora) {
      setActividadMoraModal(act);
      return {
        actividadActualizada: act,
        esRepetida: true,
        nuevaRacha: act.racha_actual || 0
      };
    }

    inFlightIdsRef.current.add(act.id);
    setOptimisticCompletados((prev) => ({ ...prev, [act.id]: completadoDeseado }));
    try {
      return await toggleCompletar(act, completadoDeseado);
    } catch (err) {
      setOptimisticCompletados((prev) => {
        if (!(act.id in prev)) return prev;
        const rollback = { ...prev };
        delete rollback[act.id];
        return rollback;
      });
      throw err;
    } finally {
      inFlightIdsRef.current.delete(act.id);
    }
  }, [toggleCompletar, hoyStr]);

  const handleConfirmarModoMora = useCallback(async (modo: ModoResolucionMora) => {
    if (!actividadMoraModal) return;
    const act = actividadMoraModal;
    if (inFlightIdsRef.current.has(act.id)) return;
    inFlightIdsRef.current.add(act.id);
    setActividadMoraModal(null);
    setOptimisticCompletados((prev) => ({ ...prev, [act.id]: true }));
    try {
      await toggleCompletar(act, true, modo);
    } catch (err) {
      setOptimisticCompletados((prev) => {
        if (!(act.id in prev)) return prev;
        const rollback = { ...prev };
        delete rollback[act.id];
        return rollback;
      });
      throw err;
    } finally {
      inFlightIdsRef.current.delete(act.id);
    }
  }, [actividadMoraModal, toggleCompletar]);

  const handleAbrirAvance = useCallback((act: ActividadPersonal) => {
    setModalAvance({ isOpen: true, actividad: act });
  }, []);

  const handleAbrirMeta360 = useCallback((m: { id: string }) => {
    setMeta360Id(m.id);
  }, []);

  const handleConfirmarAvance = useCallback(async (valor: number) => {
    if (!modalAvance) return;
    const act = modalAvance.actividad;
    const res = await registrarAvance(act, valor);
    const metaAsociada = metasPorHabitoId.get(String(act.id)) || (act.codigo_legado ? metasPorHabitoId.get(String(act.codigo_legado)) : undefined);
    if (metaAsociada?.id) {
      recalcularProgresoMetaLocal(metaAsociada.id).catch(() => { });
    }
    return res;
  }, [modalAvance, registrarAvance, metasPorHabitoId]);

  const handleAvanceRapidoInline = useCallback(
    async (act: ActividadPersonal, incremento: number, esRescate: boolean = false) => {
      if (!(incremento > 0)) return;
      if (inFlightIdsRef.current.has(act.id)) return;
      inFlightIdsRef.current.add(act.id);
      try {
        await registrarAvance(act, incremento);
        const metaAsociada =
          metasPorHabitoId.get(String(act.id)) ||
          (act.codigo_legado ? metasPorHabitoId.get(String(act.codigo_legado)) : undefined);
        if (metaAsociada?.id) {
          recalcularProgresoMetaLocal(metaAsociada.id).catch(() => {});
        }
        const uMed = act.unidad_medida || 'u';
        mostrarToastCobalt(
          esRescate
            ? `Rescate registrado (+${incremento} ${uMed})`
            : `Avance registrado (+${incremento} ${uMed})`,
          'success'
        );
      } catch (err) {
        console.error('[TableroHabitos] Error en avance rápido inline:', import.meta.env.DEV ? err : (err instanceof Error ? err.message : 'Error interno'));
        mostrarToastCobalt('No se pudo registrar el avance', 'error');
      } finally {
        inFlightIdsRef.current.delete(act.id);
      }
    },
    [registrarAvance, metasPorHabitoId]
  );

  const handleRescateMinimoDesdeMora = useCallback(() => {
    if (!actividadMoraModal) return;
    const act = actividadMoraModal;
    const rescate = Number(act.nivel_rescate_minimo || 0);
    setActividadMoraModal(null);
    if (rescate > 0) {
      void handleAvanceRapidoInline(act, rescate, true);
    } else {
      void handleConfirmarModoMora('SALTO_A_HOY');
    }
  }, [actividadMoraModal, handleAvanceRapidoInline, handleConfirmarModoMora]);

  const handleIniciarPomodoroHabito = useCallback(
    (act: ActividadPersonal) => {
      const horas = Number(act.duracion_horas || 0);
      const minutosDerivados =
        horas > 0 ? Math.min(180, Math.max(5, Math.round(horas * 60))) : 25;
      const titulo = act.nombre_actividad || 'Hábito en foco';
      iniciarPomodoroParaTarea({
        tareaId: act.id,
        titulo,
        duracionMinutos: minutosDerivados,
        entidad: 'HABITO'
      });
      mostrarToastCobalt(`Pomodoro iniciado (${minutosDerivados} min): ${titulo}`, 'info');
    },
    [iniciarPomodoroParaTarea]
  );

  const filtrosSecundariosActivosCount =
    (filtroCompromiso !== 'TODOS' ? 1 : 0) +
    (filtroMetaId !== 'TODAS' ? 1 : 0) +
    (modoOrden !== 'TIME' ? 1 : 0);

  const hayFiltrosActivos =
    Boolean(filtroTexto.trim()) ||
    filtroTemporal !== HORIZONTE_HABITOS_DEFAULT ||
    filtrosSecundariosActivosCount > 0;

  const totalVisiblesTablero = useMemo(
    () =>
      (['SIN_PILAR', ...CATEGORIAS_CANONICAS] as CategoriaColumnaTablero[]).reduce(
        (acc, cat) => acc + (actividadesPorCategoria[cat]?.total || 0),
        0
      ),
    [actividadesPorCategoria]
  );

  const actividadesVisiblesFlat = useMemo(() => {
    const lista: ActividadPersonal[] = [];
    for (const cat of ['SIN_PILAR', ...CATEGORIAS_CANONICAS] as CategoriaColumnaTablero[]) {
      const col = actividadesPorCategoria[cat];
      if (!col) continue;
      lista.push(...col.pendientes, ...col.completadas);
    }
    return lista;
  }, [actividadesPorCategoria]);

  return (
    <div
      id="vista-habitos-wrapper"
      className="flex-1 flex flex-col min-h-0 overflow-hidden p-2 sm:p-4 lg:p-6 bg-[#040711] transition-colors duration-200"
    >
      {/* BARRA DE CONTROL SUPERIOR */}
      {!ocultarHeader && (
        <div className="mb-2 sm:mb-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 pb-2 sm:pb-3 border-b border-slate-800/60 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3">
            <div className="p-2 sm:p-2.5 bg-[#0B132B] text-sky-400 border border-slate-800/80 rounded-xl shrink-0">
              <Activity className="w-4 h-4 sm:w-5 sm:h-5" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-lg font-black text-slate-100 leading-tight">
                  Hábitos & Vida Modular
                </h2>
                <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full bg-sky-950/60 text-sky-300 border border-sky-800/60">
                  SaaS Personal
                </span>
              </div>
              <p className="text-xs text-slate-400 font-medium hidden sm:block">
                Gestión integral de hábitos, consistencia y desarrollo personal
              </p>
            </div>
          </div>

          {/* ACCIONES RÁPIDAS SUPERIORES */}
          <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              onClick={() => handleCrearActividad()}
              className="h-10 px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 transition-colors active:scale-95 cursor-pointer"
              title="Registrar nuevo hábito o compromiso personal"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} />
              <span>Nuevo Hábito / Actividad</span>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* BARRA DE KPIS RELEVANTES DE IMPACTO PERSONAL (BENTO BAR - 5 CARDS) */}
      {/* ================================================================= */}
      <div className="flex flex-row overflow-x-auto [&::-webkit-scrollbar]:hidden sm:grid sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-3 shrink-0 snap-x overscroll-contain select-none">
        {/* BENTO 1: RACHA ACTIVA & CONSISTENCIA */}
        <div className="min-w-[140px] sm:min-w-0 snap-start shrink-0 portal-surface bg-[#0D1526]/90 p-3 rounded-xl border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between relative overflow-hidden group transition-colors duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Racha Activa
            </span>
            <span className="w-5 h-5 rounded-md bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-1">
            <span className="text-base font-bold text-slate-100 tracking-tight font-mono tabular-nums" id="kpi-mayor-racha">
              {kpisTablero.maxRacha} días
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-400 truncate">
            <span id="kpi-racha-subtexto" className="truncate font-medium font-mono tabular-nums">
              {kpisTablero.countRacha > 0 ? `${kpisTablero.countRacha} en racha` : 'Sin racha activa'}
            </span>
          </div>
        </div>

        {/* BENTO 2: TASA DE CUMPLIMIENTO DIARIO */}
        <div className="min-w-[145px] sm:min-w-0 snap-start shrink-0 portal-surface bg-[#0D1526]/90 p-3 rounded-xl border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between relative overflow-hidden group transition-colors duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Cumplimiento
            </span>
            <span className="w-5 h-5 rounded-md bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-1 flex items-baseline justify-between">
            <span className="text-base font-bold text-slate-100 tracking-tight font-mono tabular-nums" id="kpi-habitos-hoy-ratio">
              {kpisTablero.completadosHoy} / {kpisTablero.total}
            </span>
            <span className="text-[11px] font-bold font-mono tabular-nums text-emerald-400" id="kpi-habitos-global-cumplimiento">
              {pctCumplimiento}%
            </span>
          </div>
          <div className="w-full bg-slate-800/70 h-1.5 rounded-full overflow-hidden">
            <div
              id="kpi-habitos-hoy-bar"
              className={`h-full rounded-full transition-[width] duration-300 ease-out ${pctCumplimiento >= 100 ? 'bg-emerald-400' : 'bg-sky-500'}`}
              style={{ width: `${pctCumplimiento}%` }}
            />
          </div>
        </div>

        {/* BENTO 3: BALANCE DE PILARES DE VIDA */}
        <div className="min-w-[140px] sm:min-w-0 snap-start shrink-0 portal-surface bg-[#0D1526]/90 p-3 rounded-xl border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between relative overflow-hidden group transition-colors duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Balance Vida
            </span>
            <span className="w-5 h-5 rounded-md bg-[#040711]/70 border border-slate-800/80 flex items-center justify-center text-sky-400">
              <PieChart className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-1">
            <span className="text-base font-bold text-slate-100 tracking-tight font-mono tabular-nums" id="kpi-balance-pilares">
              {pilaresActivos} / 6 pilares
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-400 truncate">
            <span id="kpi-balance-subtexto" className="truncate font-medium font-mono tabular-nums">
              {pilaresActivos === 6 ? 'Cobertura total' : `${6 - pilaresActivos} sin asignar`}
            </span>
          </div>
        </div>

        {/* BENTO 4: RADAR DE HÁBITOS & CONTROL */}
        <div className="min-w-[140px] sm:min-w-0 snap-start shrink-0 portal-surface bg-[#0D1526]/90 p-3 rounded-xl border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between relative overflow-hidden group transition-colors duration-150">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Radar Control
            </span>
            <span className="w-5 h-5 rounded-md bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-1">
            <span className="text-base font-bold text-slate-100 tracking-tight font-mono tabular-nums" id="kpi-radar-habitos">
              {kpisTablero.total} en foco
            </span>
          </div>
          <div className="flex items-center gap-1 text-[10px] text-slate-400 truncate">
            <span id="kpi-radar-subtexto" className="truncate font-medium font-mono tabular-nums">
              {kpisTablero.countHabitual} hábitos · {kpisTablero.countUnico} puntuales
            </span>
          </div>
        </div>

        {/* BENTO 5: INVERSIÓN FINANCIERA EN BIENESTAR */}
        <div
          className="min-w-[150px] sm:min-w-0 snap-start shrink-0 col-span-2 sm:col-span-1 portal-surface bg-[#0D1526]/90 p-3 rounded-xl border border-slate-800/80 hover:border-sky-500/40 flex flex-col justify-between relative overflow-hidden group transition-colors duration-150 select-none"
          title={`Inversión acumulada: S/ ${kpisTablero.gastoTotal.toFixed(2)} | ${kpisTablero.horasInvertidas.toFixed(1)}h completadas hoy.`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Bienestar
            </span>
            <span className="w-5 h-5 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Wallet className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-1">
            <span className="text-base font-bold text-emerald-400 font-mono tabular-nums tracking-tight" id="kpi-gasto-vida">
              S/ {kpisTablero.gastoTotal.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 truncate pt-1 border-t border-slate-800/80">
            <span id="kpi-habitos-global-horas" className="font-mono tabular-nums">
              {kpisTablero.horasInvertidas.toFixed(1)}h hoy
            </span>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* TOOLBAR COMPACTA DE FILTROS Y BÚSQUEDA (PARIDAD PORTAFOLIO/KANBAN) */}
      {/* ================================================================= */}
      <div
        role="toolbar"
        aria-label="Filtros y búsqueda del tablero de hábitos"
        className="min-h-[40px] py-1.5 mb-2 border-b border-white/[0.06] bg-[#040711] flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 shrink-0 relative z-40 overflow-visible"
      >
        {/* Izquierda: Horizonte Temporal Directo + Contador Reactivo Diario + Acceso Meta 360° */}
        <div role="group" aria-label="Horizonte temporal y resumen diario" className="flex items-center gap-2 flex-wrap sm:flex-nowrap min-w-0">
          <div className="h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 shrink-0">
            {OPCIONES_FILTRO_TEMPORAL.map(({ key, label, tooltip, Icon }) => {
              const activo = filtroTemporal === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setFiltroTemporal(key);
                  }}
                  aria-pressed={activo}
                  title={tooltip}
                  className={`relative h-6 px-2 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                    activo ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                >
                  {activo && (
                    <motion.span
                      layoutId="habitos-horizonte-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-md bg-sky-500/15 border border-sky-500/30 shadow-sm"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="hidden sm:block w-px h-4 bg-white/[0.07] shrink-0"
          />

          {/* Contador Diario Reactivo */}
          <span
            className={`font-mono tabular-nums text-[11px] font-medium px-2 py-0.5 rounded-md leading-tight shrink-0 ${
              pctCumplimiento >= 100
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : hayFiltrosActivos
                  ? 'bg-amber-500/10 text-amber-300 border border-amber-400/25'
                  : 'bg-white/[0.04] text-slate-300 border border-white/[0.06]'
            }`}
            title={`Cumplimiento de hoy: ${kpisTablero.completadosHoy} de ${kpisTablero.total} (${pctCumplimiento}%) · Visibles: ${actividadesProcesadas.length}`}
          >
            {kpisTablero.completadosHoy}/{kpisTablero.total} · {pctCumplimiento}%
          </span>

          {filtroMetaId !== 'TODAS' && filtroMetaId !== '__SIN_META__' && (
            <button
              type="button"
              onClick={() => setMeta360Id(filtroMetaId)}
              className="h-7 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-mono tabular-nums font-medium inline-flex items-center gap-1 transition cursor-pointer shrink-0"
              title="Abrir Vista Detallada 360° de la Meta seleccionada"
            >
              <Target className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>360°</span>
            </button>
          )}
        </div>

        {/* Derecha: Buscador Ghost | Separador | Popover Unificado de Filtros | Reset */}
        <div role="group" aria-label="Búsqueda y filtros avanzados" className="flex items-center gap-1.5 flex-1 lg:flex-initial justify-end min-w-0">
          {/* Buscador Compacto Ghost (h-9 móvil / h-7 desktop) */}
          <div className="relative flex-1 sm:flex-initial sm:w-44 lg:w-56 min-w-[120px] flex items-center bg-white/[0.03] border border-white/[0.07] focus-within:border-sky-500/40 rounded-lg min-h-[36px] sm:min-h-0 sm:h-7 transition-colors">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="text"
              value={filtroTexto}
              onChange={(e) => setFiltroTexto(e.target.value)}
              placeholder="Buscar hábito..."
              className="w-full h-full bg-transparent text-slate-200 placeholder-slate-400 text-base sm:text-xs pl-7 pr-6 outline-none"
            />
            {filtroTexto && (
              <button
                type="button"
                onClick={() => setFiltroTexto('')}
                className="h-5 w-5 rounded flex items-center justify-center absolute right-1 text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition cursor-pointer"
                title="Limpiar búsqueda"
                aria-label="Limpiar búsqueda"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          <span
            role="separator"
            aria-orientation="vertical"
            className="w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
          />

          {/* Popover Unificado de Filtros (Compromiso, Meta Estratégica y Ordenamiento) */}
          <div ref={filtrosPopoverRef} className="relative shrink-0">
            <button
              type="button"
              id="btn-filtros-habitos"
              onClick={() => setFiltrosPopoverAbierto((prev) => !prev)}
              aria-expanded={filtrosPopoverAbierto}
              aria-label="Filtros y ordenamiento de hábitos"
              title="Filtros (Tipo, Meta Estratégica y Orden)"
              className={`min-h-[36px] sm:min-h-0 sm:h-7 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                filtrosSecundariosActivosCount > 0 ? 'px-2.5 sm:px-2' : 'w-9 sm:w-7'
              } ${
                filtrosPopoverAbierto || filtrosSecundariosActivosCount > 0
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

            {filtrosPopoverAbierto && (
              <div
                id="popover-filtros-unificados-habitos"
                role="dialog"
                aria-label="Filtros y orden de hábitos"
                className="absolute right-0 top-full mt-1.5 z-[9990] w-[356px] max-w-[calc(100vw-24px)] bg-[#0B1221]/95 backdrop-blur-md border border-white/[0.08] rounded-xl shadow-cobalt-3 p-3.5 text-slate-200 select-none motion-ios-popover"
              >
                {/* Cabecera del Popover */}
                <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-white/[0.06]">
                  <div className="flex items-center gap-2 min-w-0">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    <span className="text-xs font-semibold text-slate-100">Filtros y Orden</span>
                    <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 leading-none">
                      {actividadesProcesadas.length}/{kpisTablero.total}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hayFiltrosActivos && (
                      <button
                        type="button"
                        onClick={limpiarFiltros}
                        className="h-6 px-2 rounded-md text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 transition cursor-pointer"
                        title="Limpiar todos los filtros (Atajo: X)"
                      >
                        <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Limpiar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFiltrosPopoverAbierto(false)}
                      className="h-6 w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                      aria-label="Cerrar filtros"
                      title="Cerrar (Esc)"
                    >
                      <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3 max-h-[68vh] overflow-y-auto custom-scrollbar pr-0.5">
                  {/* 1. Tipo de Compromiso */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      <span>Tipo de Compromiso</span>
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {[
                        { id: 'TODOS' as const, etiqueta: 'Todos', badge: kpisTablero.total, icono: Layers },
                        { id: 'HABITUAL' as const, etiqueta: 'Hábitos', badge: kpisTablero.countHabitual, icono: Repeat },
                        { id: 'UNICO' as const, etiqueta: 'Puntuales', badge: kpisTablero.countUnico, icono: Target },
                        { id: 'RACHA' as const, etiqueta: 'Con Racha', badge: kpisTablero.countRacha, icono: Flame }
                      ].map((item) => {
                        const activo = filtroCompromiso === item.id;
                        const Icono = item.icono;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setFiltroCompromiso(item.id)}
                            className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer border ${
                              activo
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            <Icono
                              className={`w-3.5 h-3.5 shrink-0 ${item.id === 'RACHA' && activo ? 'text-amber-400' : ''}`}
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            <span>{item.etiqueta}</span>
                            <span className="font-mono tabular-nums text-[10px] opacity-75">
                              {item.badge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Meta Estratégica */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      <span>Meta Estratégica</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <div className="flex-1 min-w-0">
                        <SelectIconicoCobalt
                          id="filtro-meta-select"
                          valor={filtroMetaId}
                          onChange={(val) => setFiltroMetaId(val)}
                          opciones={opcionesFiltroMeta}
                          placeholder="Filtrar por meta..."
                          className="[&_button]:bg-[#040711]/70 [&_button]:border-white/[0.08] [&_button]:min-h-[32px] [&_button]:py-1 [&_button]:rounded-lg [&_button]:text-xs"
                        />
                      </div>
                      {filtroMetaId !== 'TODAS' && filtroMetaId !== '__SIN_META__' && (
                        <button
                          type="button"
                          onClick={() => {
                            setFiltrosPopoverAbierto(false);
                            setMeta360Id(filtroMetaId);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-mono tabular-nums font-medium shrink-0 transition cursor-pointer"
                          title="Abrir Vista Detallada 360°"
                        >
                          360°
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 3. Ordenamiento */}
                  <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <ArrowUpDown className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                      <span>Ordenar por</span>
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {[
                        { key: 'TIME' as const, label: 'Por Hora' },
                        { key: 'GOAL' as const, label: 'Por Metas' },
                        { key: 'ALPHA' as const, label: 'Alfabético (A-Z)' },
                        { key: 'PRIORITY' as const, label: 'Por Prioridad' },
                        { key: 'STREAK' as const, label: 'Mayor Racha' }
                      ].map((m) => {
                        const activo = modoOrden === m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => setModoOrden(m.key)}
                            className={`h-7 px-2 rounded-lg text-[11px] font-medium flex items-center justify-between gap-1.5 transition cursor-pointer border ${
                              activo
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            <span className="truncate">{m.label}</span>
                            {activo && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Reset Rápido Condicional */}
          {hayFiltrosActivos && (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="h-7 w-7 rounded-lg text-slate-400 hover:text-rose-300 bg-transparent hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Restablecer filtros (Atajo: X)"
              aria-label="Restablecer todos los filtros"
            >
              <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Control Móvil (<768px): Mi Día | Pilares */}
      <div className="md:hidden flex items-center justify-between gap-2 mb-2 shrink-0">
        <div
          role="tablist"
          aria-label="Modo de vista móvil de hábitos"
          className="inline-flex items-center p-0.5 rounded-xl bg-[#0D1526] border border-slate-800/70 w-full"
        >
          {(
            [
              { id: 'MI_DIA' as const, label: 'Mi Día' },
              { id: 'PILARES' as const, label: 'Pilares' }
            ] as const
          ).map((op) => {
            const activo = modoVistaMovil === op.id;
            return (
              <button
                key={op.id}
                type="button"
                role="tab"
                id={`btn-modo-movil-${op.id.toLowerCase()}`}
                aria-selected={activo}
                onClick={() => {
                  triggerHaptic('selection');
                  setModoVistaMovil(op.id);
                }}
                className={`relative flex-1 min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer select-none ${
                  activo ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {activo && (
                  <motion.div
                    layoutId="habitos-modo-movil-pill"
                    transition={SPRING_IOS_TIGHT}
                    className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
                  />
                )}
                <span className="relative z-10">{op.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selector de Categoría Móvil (visible solo en modo PILARES <768px) */}
      {modoVistaMovil === 'PILARES' && (
        <div
          id="selector-categorias-habitos-movil"
          className="md:hidden flex items-center gap-1.5 overflow-x-auto [&::-webkit-scrollbar]:hidden py-1 mb-2 shrink-0 select-none overscroll-contain"
        >
          {columnasVisiblesTablero.map((catKey) => {
            const cfg = resolverConfigColumna(catKey);
            const colData = actividadesPorCategoria[catKey] || { total: 0 };
            const esActiva = categoriaMovilActiva === catKey;
            const label = catKey === 'SIN_PILAR' ? 'Sin Pilar' : cfg.nombre.split(' ')[0];
            return (
              <button
                key={catKey}
                type="button"
                onClick={() => setCategoriaMovilActiva(catKey)}
                className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition-colors duration-150 cursor-pointer ${esActiva
                    ? 'bg-sky-950/40 text-sky-300 border border-sky-500/40 shadow-xs'
                    : 'bg-slate-900/40 text-slate-400 hover:text-slate-200 border border-slate-800/60'
                  }`}
              >
                <span>{label}</span>
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded-full ${esActiva ? 'bg-sky-500/20 text-sky-200' : 'bg-slate-800/80 text-slate-400'
                    }`}
                >
                  {colData.total}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ================================================================= */}
      {/* TABLERO KANBAN HORIZONTAL DE 6 COLUMNAS CANÓNICAS (HÁBITOS & VIDA) */}
      {/* ================================================================= */}
      {!cargando && totalVisiblesTablero === 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain flex items-center justify-center px-3 py-6 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8">
          <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full">
            {hayFiltrosActivos ? (
              <Search className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Activity className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
            )}
            <h4 className="text-sm font-semibold text-slate-200 mb-1">
              {hayFiltrosActivos
                ? 'Sin resultados con los filtros activos'
                : 'Aún no hay hábitos registrados'}
            </h4>
            <p className="text-xs text-slate-400 leading-relaxed mb-4">
              {hayFiltrosActivos
                ? 'No se encontraron hábitos o actividades que coincidan con tu búsqueda o horizonte temporal.'
                : 'Registra tu primer hábito o compromiso personal para activar tu tablero diario y rachas.'}
            </p>
            {hayFiltrosActivos ? (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Limpiar filtros</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleCrearActividad()}
                className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Nuevo Hábito</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {modoVistaMovil === 'MI_DIA' && (
            <VistaMiDiaHabitosMovil
              actividades={actividadesVisiblesFlat}
              optimisticCompletados={optimisticCompletados}
              renderTarjeta={(act) => (
                <TarjetaHabito
                  actividad={act}
                  subtareas={subtareasPorPadre.get(act.codigo_legado) || subtareasPorPadre.get(act.id) || EMPTY_ARRAY}
                  metaVinculada={metasPorHabitoId.get(String(act.id)) || (act.codigo_legado ? metasPorHabitoId.get(String(act.codigo_legado)) : undefined) || act.metaVinculada}
                  actividadesVinculadas={actividadesPorHabitoId?.get(String(act.id)) || (act.codigo_legado ? actividadesPorHabitoId?.get(String(act.codigo_legado)) : undefined) || (act as unknown as { actividadesVinculadas?: ActividadesVinculadasProp }).actividadesVinculadas || EMPTY_ARRAY}
                  optimisticCompletado={optimisticCompletados[act.id]}
                  onToggleCompletar={handleToggleCompletar}
                  onAvanceRapidoInline={handleAvanceRapidoInline}
                  onAbrirAvance={handleAbrirAvance}
                  onToggleSubtarea={toggleSubtarea}
                  onEditar={handleEditarActividad}
                  onEliminar={handleSolicitarEliminarActividad}
                  onAbrirMeta360={handleAbrirMeta360}
                  onIniciarPomodoro={handleIniciarPomodoroHabito}
                  pomodoroActivo={enEjecucion && entidadActiva === 'HABITO' && tareaActivaId === act.id}
                />
              )}
            />
          )}

          <div
            className={`w-full flex-1 overflow-x-hidden md:overflow-x-auto overscroll-contain pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 ${
              modoVistaMovil === 'MI_DIA' ? 'hidden md:flex' : 'flex'
            } flex-col md:flex-row md:gap-5 min-h-0 h-full custom-scrollbar items-stretch`}
          >
          {columnasVisiblesTablero.map((catKey) => {
            const cfg = resolverConfigColumna(catKey);
            const colData = actividadesPorCategoria[catKey] || {
              completadas: EMPTY_ARRAY,
              pendientes: EMPTY_ARRAY,
              total: 0,
              pctCompletado: 0,
              horasHoy: 0,
              horasPlanificadas: 0
            };
            const { completadas, pendientes, total, pctCompletado, horasHoy, horasPlanificadas } = colData;
            const ratioTxt = `${completadas.length}/${total}`;
            const pctCol = pctCompletado;
            const isActivaMovil = categoriaMovilActiva === catKey;

            return (
              <div
                key={catKey}
                className={`w-full md:w-80 md:flex-shrink-0 ${isActivaMovil ? 'flex' : 'hidden md:flex'
                  } flex-col portal-surface bg-[#0D1526] rounded-xl md:rounded-2xl border border-slate-800/40 h-full min-h-0 overflow-hidden transition-[border-color,box-shadow] duration-200 shadow-cobalt-1 relative`}
                data-categoria={catKey}
              >
                {/* Encabezado Sticky de Categoría */}
                <div className="p-2.5 md:p-3.5 pb-2 md:pb-2.5 border-b border-slate-800/40 shrink-0 sticky top-0 z-10 bg-[#0D1526]">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-6 h-6 rounded-lg border ${cfg.badgeClase} flex items-center justify-center text-xs shadow-2xs font-semibold shrink-0`}>
                        {renderIconoCategoriaVida(cfg.icono, "w-3.5 h-3.5")}
                      </span>
                      <h3 className="text-xs font-black text-slate-100 uppercase tracking-wide truncate">
                        {cfg.nombre}
                      </h3>
                    </div>
                    <span className="text-[10px] font-mono tabular-nums font-bold text-sky-300 bg-sky-950/60 px-2 py-0.5 rounded-full border border-sky-800/60 shrink-0">
                      <AnimatePresence mode="popLayout">
                        <motion.span
                          key={ratioTxt}
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 4 }}
                          transition={{ duration: 0.12 }}
                          className="inline-block font-mono tabular-nums"
                        >
                          {ratioTxt}
                        </motion.span>
                      </AnimatePresence>
                    </span>
                  </div>

                  <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden mb-1.5">
                    <div
                      className={`${pctCol >= 100 ? 'bg-emerald-500' : 'bg-sky-500'} h-full rounded-full transition-[width] duration-300 ease-out`}
                      style={{ width: `${pctCol}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono tabular-nums">
                    <span title={`${horasHoy.toFixed(1)}h completadas de ${horasPlanificadas.toFixed(1)}h planificadas`}>
                      {horasHoy.toFixed(1)}h hoy
                    </span>
                    <span className={`font-bold ${pctCol >= 100 ? 'text-emerald-400' : 'text-sky-400'}`}>{pctCol}%</span>
                  </div>

                  {/* Botón Añadir Compacto */}
                  <button
                    type="button"
                    onClick={() => handleCrearActividad(catKey)}
                    className="mt-2 min-h-[36px] sm:min-h-0 sm:h-8 w-full px-2.5 border border-dashed border-slate-700/70 hover:border-sky-500/50 hover:bg-sky-950/20 text-slate-400 hover:text-sky-300 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 active:scale-95 transition-[transform,color,background-color,border-color] duration-150 group cursor-pointer"
                    title={`Añadir actividad en ${cfg.nombre}`}
                  >
                    <Plus className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                    <span>Añadir</span>
                  </button>
                </div>

                {/* Cuerpo de Tarjetas con Scroll Vertical Fluido (Pendientes + Completadas Separadas) */}
                <div className="kanban-col-body flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 md:p-3 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 space-y-2.5 md:space-y-3 custom-scrollbar [&::-webkit-scrollbar]:hidden">
                  {cargando ? (
                    /* Skeleton Loader limpio con dimensiones fijas para evitar FOUC y colapso flexbox */
                    <div className="space-y-2.5">
                      <div className="min-h-[140px] rounded-xl bg-slate-900/40 border border-slate-800/40 p-3 space-y-3 animate-pulse">
                        <div className="flex justify-between items-center">
                          <div className="w-16 h-4 bg-slate-800/60 rounded" />
                          <div className="w-10 h-4 bg-slate-800/60 rounded" />
                        </div>
                        <div className="w-3/4 h-5 bg-slate-800/60 rounded mt-2" />
                        <div className="w-1/2 h-4 bg-slate-800/40 rounded mt-3" />
                      </div>
                      <div className="min-h-[140px] rounded-xl bg-slate-900/40 border border-slate-800/40 p-3 space-y-3 animate-pulse opacity-60">
                        <div className="flex justify-between items-center">
                          <div className="w-16 h-4 bg-slate-800/60 rounded" />
                          <div className="w-10 h-4 bg-slate-800/60 rounded" />
                        </div>
                        <div className="w-2/3 h-5 bg-slate-800/60 rounded mt-2" />
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Lista de Pendientes */}
                      <div className="space-y-2.5 min-h-[24px]">
                        {total === 0 ? (
                          <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-8 px-4 text-center max-w-md mx-auto select-none">
                            <div className="w-6 h-6 text-slate-500 mx-auto mb-2.5 flex items-center justify-center">
                              {renderIconoCategoriaVida(cfg.icono, "w-6 h-6 text-slate-500")}
                            </div>
                            <p className="text-xs font-medium text-slate-300 mb-1">
                              {hayFiltrosActivos
                                ? `Sin coincidencias en ${cfg.nombre.split(' ')[0]}`
                                : `Sin hábitos en ${cfg.nombre.split(' ')[0]}`}
                            </p>
                            <p className="text-[11px] text-slate-500 mb-3">
                              {hayFiltrosActivos
                                ? 'Ajusta los filtros activos para ver más hábitos.'
                                : 'Añade un hábito para activar este pilar.'}
                            </p>
                            {hayFiltrosActivos ? (
                              <button
                                type="button"
                                onClick={limpiarFiltros}
                                className="h-7 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                                <span>Limpiar filtros</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleCrearActividad(catKey)}
                                className="h-7 px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer"
                              >
                                <Plus className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                                <span>Nuevo Hábito</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <AnimatePresence mode="popLayout" initial={false}>
                            {pendientes.map((act) => (
                              <motion.div
                                key={act.id}
                                layout="position"
                                initial={{ opacity: 0, y: 4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: -4 }}
                                transition={{ type: 'spring', stiffness: 550, damping: 45, mass: 0.75 }}
                                className="overflow-hidden"
                              >
                                <TarjetaHabito
                                  actividad={act}
                                  subtareas={subtareasPorPadre.get(act.codigo_legado) || subtareasPorPadre.get(act.id) || EMPTY_ARRAY}
                                  metaVinculada={metasPorHabitoId.get(String(act.id)) || (act.codigo_legado ? metasPorHabitoId.get(String(act.codigo_legado)) : undefined) || act.metaVinculada}
                                  actividadesVinculadas={actividadesPorHabitoId?.get(String(act.id)) || (act.codigo_legado ? actividadesPorHabitoId?.get(String(act.codigo_legado)) : undefined) || (act as unknown as { actividadesVinculadas?: ActividadesVinculadasProp }).actividadesVinculadas || EMPTY_ARRAY}
                                  optimisticCompletado={optimisticCompletados[act.id]}
                                  onToggleCompletar={handleToggleCompletar}
                                  onAvanceRapidoInline={handleAvanceRapidoInline}
                                  onAbrirAvance={handleAbrirAvance}
                                  onToggleSubtarea={toggleSubtarea}
                                  onEditar={handleEditarActividad}
                                  onEliminar={handleSolicitarEliminarActividad}
                                  onAbrirMeta360={handleAbrirMeta360}
                                  onIniciarPomodoro={handleIniciarPomodoroHabito}
                                  pomodoroActivo={enEjecucion && entidadActiva === 'HABITO' && tareaActivaId === act.id}
                                />
                              </motion.div>
                            ))}
                          </AnimatePresence>
                        )}
                      </div>

                      {/* Sección de Completadas */}
                      {completadas.length > 0 && (
                        <div className="pt-2 border-t border-slate-800/60 space-y-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block px-1 font-mono tabular-nums">
                            {filtroTemporal === 'HOY' ? 'Completadas Hoy' : 'Completadas'} ({completadas.length})
                          </span>
                          <AnimatePresence mode="popLayout" initial={false}>
                            {completadas.map((act) => (
                              <motion.div
                                key={act.id}
                                layout="position"
                                initial={{ opacity: 0, y: 4 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.96, y: -4 }}
                                transition={{ type: 'spring', stiffness: 550, damping: 45, mass: 0.75 }}
                                className="overflow-hidden"
                              >
                                <TarjetaHabito
                                  actividad={act}
                                  subtareas={subtareasPorPadre.get(act.codigo_legado) || subtareasPorPadre.get(act.id) || EMPTY_ARRAY}
                                  metaVinculada={metasPorHabitoId.get(String(act.id)) || (act.codigo_legado ? metasPorHabitoId.get(String(act.codigo_legado)) : undefined) || act.metaVinculada}
                                  actividadesVinculadas={actividadesPorHabitoId?.get(String(act.id)) || (act.codigo_legado ? actividadesPorHabitoId?.get(String(act.codigo_legado)) : undefined) || (act as unknown as { actividadesVinculadas?: ActividadesVinculadasProp }).actividadesVinculadas || EMPTY_ARRAY}
                                  optimisticCompletado={optimisticCompletados[act.id]}
                                  onToggleCompletar={handleToggleCompletar}
                                  onAvanceRapidoInline={handleAvanceRapidoInline}
                                  onAbrirAvance={handleAbrirAvance}
                                  onToggleSubtarea={toggleSubtarea}
                                  onEditar={handleEditarActividad}
                                  onEliminar={handleSolicitarEliminarActividad}
                                  onAbrirMeta360={handleAbrirMeta360}
                                  onIniciarPomodoro={handleIniciarPomodoroHabito}
                                  pomodoroActivo={enEjecucion && entidadActiva === 'HABITO' && tareaActivaId === act.id}
                                />
                              </motion.div>
                            ))}
                          </AnimatePresence>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </>
      )}

      {/* Modal Canónico ActividadFlow */}
      <ModalActividadFlow
        isOpen={modalActividadAbierto}
        onClose={() => {
          setModalActividadAbierto(false);
          setActividadEditar(null);
        }}
        actividadEditar={actividadEditar}
        categoriaInicial={actividadEditar ? actividadEditar.categoria_vida : categoriaSeleccionada}
        alcanceEdicion={alcanceEdicion}
      />

      {/* Modal Elevado de Decisión de Mora (Salto a Hoy vs Rescate vs Avanzar 1 Paso) */}
      <ModalDecisionMoraHabito
        isOpen={Boolean(actividadMoraModal)}
        onClose={() => setActividadMoraModal(null)}
        actividad={actividadMoraModal}
        onElegirModo={handleConfirmarModoMora}
        onRescateMinimo={handleRescateMinimoDesdeMora}
      />

      {/* Modal Elevado de Alcance de Recurrencia (Single Instance Pattern) */}
      <ModalAlcanceRecurrencia
        isOpen={Boolean(modalAlcance?.isOpen)}
        accion={modalAlcance?.accion || 'editar'}
        tituloActividad={modalAlcance?.actividad.nombre_actividad || 'Hábito'}
        fechaActual={modalAlcance?.actividad.fecha_programada || ''}
        onSeleccionarAlcance={handleConfirmarAlcance}
        onClose={() => setModalAlcance(null)}
      />

      {/* Modal Elevado de Registro de Avance Cuantitativo Bento (Zero Swal) */}
      <ModalRegistroAvanceHabito
        isOpen={Boolean(modalAvance?.isOpen)}
        titulo={modalAvance?.actividad.nombre_actividad || 'Hábito'}
        unidadMedida={modalAvance?.actividad.unidad_medida || 'unidades'}
        valorActual={modalAvance?.actividad.valor_acumulado_actual || 0}
        metaTotal={modalAvance?.actividad.meta_objetivo_total || 0}
        rescateMinimo={modalAvance?.actividad.nivel_rescate_minimo || 0}
        onRegistrar={async (val) => {
          await handleConfirmarAvance(val);
        }}
        onClose={() => setModalAvance(null)}
      />

      {/* Vista Detallada 360° de Meta / Plan (Pantalla Completa) */}
      {metaActiva360 && (
        <ModalDetalleMeta360
          meta={metaActiva360}
          todasLasActividades={todasLasActividades || actividades}
          todosLosVinculos={vinculosPlan}
          logs={logsCumplimiento}
          onClose={() => setMeta360Id(null)}
        />
      )}
    </div>
  );
};
