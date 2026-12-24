import React, { useState, useMemo, useEffect } from 'react';
import { motion } from 'motion/react';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import {
  ArrowLeft,
  FileDown,
  Clock,
  Compass,
  GitFork,
  CheckCircle2,
  Scale,
  ShieldCheck,
  TrendingUp,
  Layers,
  Sparkles,
  Trash2,
  Edit3,
  Check,
  ExternalLink,
  PlayCircle,
  PauseCircle,
  ClipboardCheck,
  Columns3,
  FileText
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import { IconoCategoriaIniciativa } from '../PMO/IconoCategoriaIniciativa';
import { calcularRutaCriticaCPM } from '../../services/cpmService';
import { ModalGasto } from '../Modals/ModalGasto';
import { ModalIngreso } from '../Modals/ModalIngreso';
import { ModalTareaFlow } from '../Modals/ModalTareaFlow';
import { ModalNuevoProyecto } from '../Modals/ModalNuevoProyecto';
import { ModalExportarPdf } from '../Modals/ModalExportarPdf';
import { ModalNuevoHito } from '../Modals/ModalNuevoHito';
import { ModalDesgloseTareasIA, type TareaPropuestaIA } from '../Modals/ModalDesgloseTareasIA';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { deduplicarPorCodigoCanonico, sanitizarUrlExterna } from '../../utils/entityNormalizer';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { eliminarProyecto } from '../../services/proyectosService';
import { PanelEVMProyecto } from './Detalle360/PanelEVMProyecto';
import { PanelWBSProyecto } from './Detalle360/PanelWBSProyecto';
import { VistaBolsilloProyecto360 } from './Detalle360/VistaBolsilloProyecto360';
import { PanelTradeOffProyecto } from './Detalle360/PanelTradeOffProyecto';
import { PanelRiesgosProyecto } from './Detalle360/PanelRiesgosProyecto';
import { PanelRelacionesProyecto } from './Detalle360/PanelRelacionesProyecto';
import { PanelMetasVinculadasProyecto } from './Detalle360/PanelMetasVinculadasProyecto';
import { ModalRevisionSemanal360 } from './Detalle360/ModalRevisionSemanal360';
import { SeccionNotasVinculadasModal } from '../Notas/SeccionNotasVinculadasModal';
import { useNotasDeEntidad } from '../../hooks/useNotasVinculadas';
import { usePomodoroMeta } from '../../context/PomodoroGlobalContext';
import { normalizarHealthStatusASalud360, type SaludSugerida360 } from '../../utils/revisionSemanalHelpers';
import { combinarTareasDeProyecto } from '../../utils/multiProyectoHelpers';
import { calcularDesfaseDias, calcularDesviacionEsfuerzo } from '../../utils/metricasEjecucionHelpers';
import {
  formatFechaIsoLocal,
  parseFechaIsoLocal,
  calcularDiasDesdeFechaLocal
} from '../../utils/timeFormatters';
import { normalizarMonedaProyecto, obtenerSimboloMoneda } from '../../utils/monedaHelpers';
import {
  esIngresoDeProyecto,
  resumirIngresosProyecto,
  calcularRentabilidadProyecto
} from '../../utils/finanzasProyectoHelpers';
import { triggerHaptic } from '../../utils/haptics';
import type { ProyectoRecord, GastoRecord, IngresoRecord, TareaRecord, HitoWbsRecord, SubtareaPaso, DecisionTradeOffRecord, TareaProyectoVinculoRecord, NotaRecord } from '../../types';

const EMPTY_PROYECTOS_360: ProyectoRecord[] = [];
const EMPTY_HITOS_360: HitoWbsRecord[] = [];
const EMPTY_TAREAS_360: TareaRecord[] = [];
const EMPTY_GASTOS_360: GastoRecord[] = [];
const EMPTY_INGRESOS_360: IngresoRecord[] = [];
const EMPTY_SUBTAREAS_360: SubtareaPaso[] = [];
const EMPTY_DECISIONES_360: DecisionTradeOffRecord[] = [];
const EMPTY_VINCULOS_360: TareaProyectoVinculoRecord[] = [];
const EMPTY_NOTAS_360: NotaRecord[] = [];

type AnyRecord = Record<string, unknown>;

function getPropStr(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as AnyRecord)[key];
  return typeof val === 'string' ? val : (val !== undefined && val !== null ? String(val) : '');
}

function getPropNum(obj: unknown, key: string, fallback = 0): number {
  if (!obj || typeof obj !== 'object') return fallback;
  const val = (obj as AnyRecord)[key];
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

interface ViewDetalle360Props {
  proyectoIdSeleccionado?: string | null;
  hitoCodigoInicial?: string | null;
  onHitoInicialConsumido?: () => void;
  onSeleccionarOtroProyecto?: (proyectoId: string) => void;
  onAbrirEnKanban?: (proyectoCodigo: string) => void;
  onVolverAlPortafolio: () => void;
}

type SubTab360 = 'wbs' | 'evm' | 'tradeoff' | 'gobernanza' | 'notas';

const PESTANAS_360: { id: SubTab360; etiqueta: string; icono: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { id: 'wbs', etiqueta: 'WBS & Ruta Crítica', icono: GitFork },
  { id: 'evm', etiqueta: 'Rendimiento EVM & Curva S', icono: TrendingUp },
  { id: 'tradeoff', etiqueta: 'Matriz Trade-Off', icono: Scale },
  { id: 'gobernanza', etiqueta: 'Gobernanza & Salud', icono: ShieldCheck },
  { id: 'notas', etiqueta: 'Notas', icono: FileText }
];

const obtenerEstadoSalud = (rawStatus?: string) => {
  const textoLimpio = String(rawStatus || '')
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{27BF}]/gu, '')
    .trim() || 'Saludable';
  const lower = textoLimpio.toLowerCase();

  if (lower.includes('crit') || lower.includes('rojo') || lower.includes('bloquead')) {
    return {
      etiqueta: lower.includes('bloquead') ? 'Bloqueado' : 'Crítico',
      esCrit: true,
      esRiesgo: false,
      dotSolidClass: 'bg-rose-500',
      dotClass: 'bg-rose-500',
      iconClass: 'text-rose-400',
      badgeClass: 'bg-rose-950/60 text-rose-300 border-rose-800/80'
    };
  }
  if (lower.includes('riesgo') || lower.includes('amarillo') || lower.includes('ambar') || lower.includes('ámbar') || lower.includes('alerta')) {
    return {
      etiqueta: 'En Riesgo',
      esCrit: false,
      esRiesgo: true,
      dotSolidClass: 'bg-amber-400',
      dotClass: 'bg-amber-500',
      iconClass: 'text-amber-400',
      badgeClass: 'bg-amber-950/60 text-amber-300 border-amber-800/80'
    };
  }
  return {
    etiqueta: 'Saludable',
    esCrit: false,
    esRiesgo: false,
    dotSolidClass: 'bg-emerald-400',
    dotClass: 'bg-emerald-500',
    iconClass: 'text-emerald-400',
    badgeClass: 'bg-emerald-950/60 text-emerald-300 border-emerald-800/80'
  };
};

const obtenerEstadoEjecucionMeta = (rawEstado?: string) => {
  const norm = String(rawEstado || '03_En_Ejecucion').trim().toLowerCase();
  if (norm.includes('01_') || norm.includes('backlog')) {
    return { etiqueta: 'Backlog', Icon: Layers, iconClass: 'text-slate-400' };
  }
  if (norm.includes('02_') || norm.includes('plan')) {
    return { etiqueta: 'Planificado', Icon: Compass, iconClass: 'text-sky-400' };
  }
  if (norm.includes('04_') || norm.includes('pausa')) {
    return { etiqueta: 'En Pausa', Icon: PauseCircle, iconClass: 'text-amber-400' };
  }
  if (norm.includes('05_') || norm.includes('06_') || norm.includes('cerrad') || norm.includes('complet')) {
    return { etiqueta: 'Completado', Icon: CheckCircle2, iconClass: 'text-emerald-400' };
  }
  return { etiqueta: 'En Ejecución', Icon: PlayCircle, iconClass: 'text-sky-400' };
};

export const ViewDetalle360: React.FC<ViewDetalle360Props> = ({
  proyectoIdSeleccionado,
  hitoCodigoInicial,
  onHitoInicialConsumido,
  onSeleccionarOtroProyecto,
  onAbrirEnKanban,
  onVolverAlPortafolio
}) => {
  const [subTabActiva, setSubTabActiva] = useState<SubTab360>('wbs');
  const [modoVistaMovil, setModoVistaMovil] = useState<'BOLSILLO' | 'COMPLETO'>('BOLSILLO');
  const [hitoEnfoqueLocal, setHitoEnfoqueLocal] = useState<string | null>(null);
  const {
    tareaActivaId: pomodoroTareaActivaId,
    enEjecucion: pomodoroEnEjecucion,
    iniciarPomodoroParaTarea
  } = usePomodoroMeta();

  useEffect(() => {
    if (hitoCodigoInicial) {
      setSubTabActiva('wbs');
      setModoVistaMovil('COMPLETO');
    }
  }, [hitoCodigoInicial]);

  // Modales interactivos
  const [isModalGastoOpen, setIsModalGastoOpen] = useState(false);
  const [isModalIngresoOpen, setIsModalIngresoOpen] = useState(false);
  const [isModalTareaOpen, setIsModalTareaOpen] = useState(false);
  const [modalEditarAbierto, setModalEditarAbierto] = useState(false);
  const [modalPdfAbierto, setModalPdfAbierto] = useState(false);
  const [modalNuevoHitoAbierto, setModalNuevoHitoAbierto] = useState(false);
  const [faseSeleccionadaParaHito, setFaseSeleccionadaParaHito] = useState<string | undefined>(undefined);
  const [hitoAEditar, setHitoAEditar] = useState<HitoWbsRecord | null>(null);
  const [paqueteParaDesgloseIA, setPaqueteParaDesgloseIA] = useState<HitoWbsRecord | null>(null);
  const [tareaAEditarId, setTareaAEditarId] = useState<string | null>(null);
  const [hitoPreseleccionadoTarea, setHitoPreseleccionadoTarea] = useState<string | null>(null);
  const [hitoPreseleccionadoGasto, setHitoPreseleccionadoGasto] = useState<string | undefined>(undefined);
  const [gastoAEditar, setGastoAEditar] = useState<GastoRecord | null>(null);
  const [ingresoAEditar, setIngresoAEditar] = useState<IngresoRecord | null>(null);
  const [modalRevisionAbierto, setModalRevisionAbierto] = useState(false);

  const { programarEliminacion, estaOculto } = useUndoDelete();

  // Consultas reactivas consolidadas en 2 bloques Dexie (Promise.all síncrono)
  const nucleoLive = useLiveQuery(
    async () => {
      const [proyectosArr, hitosArr, tareasArr, subtareasArr, vinculosArr] = await Promise.all([
        db.proyectos.toArray(),
        db.hitos_wbs.toArray(),
        db.tareas.toArray(),
        db.subtareas_pasos.toArray(),
        db.tareas_proyectos_vinculos
          ? db.tareas_proyectos_vinculos.toArray()
          : Promise.resolve(EMPTY_VINCULOS_360)
      ]);
      return { proyectosArr, hitosArr, tareasArr, subtareasArr, vinculosArr };
    },
    []
  );

  const finanzasGobernanzaLive = useLiveQuery(
    async () => {
      const [gastosArr, ingresosArr, decisionesArr, notasArr] = await Promise.all([
        db.gastos.toArray(),
        db.ingresos.toArray(),
        db.decisiones_tradeoff
          ? db.decisiones_tradeoff.toArray()
          : Promise.resolve(EMPTY_DECISIONES_360),
        db.notas ? db.notas.toArray() : Promise.resolve(EMPTY_NOTAS_360)
      ]);
      return { gastosArr, ingresosArr, decisionesArr, notasArr };
    },
    []
  );

  const rawProyectos = nucleoLive?.proyectosArr ?? EMPTY_PROYECTOS_360;
  const rawHitos = nucleoLive?.hitosArr ?? EMPTY_HITOS_360;
  const rawTareas = nucleoLive?.tareasArr ?? EMPTY_TAREAS_360;
  const rawSubtareas = nucleoLive?.subtareasArr ?? EMPTY_SUBTAREAS_360;
  const rawVinculosTareasProyecto = nucleoLive?.vinculosArr ?? EMPTY_VINCULOS_360;

  const rawGastos = finanzasGobernanzaLive?.gastosArr ?? EMPTY_GASTOS_360;
  const rawIngresos = finanzasGobernanzaLive?.ingresosArr ?? EMPTY_INGRESOS_360;
  const rawDecisionesTradeOff = finanzasGobernanzaLive?.decisionesArr ?? EMPTY_DECISIONES_360;
  const rawNotas360 = finanzasGobernanzaLive?.notasArr ?? EMPTY_NOTAS_360;

  const datosGrafoPreloaded = useMemo(
    () => ({
      proyectos: rawProyectos,
      hitos: rawHitos,
      tareas: rawTareas,
      gastos: rawGastos,
      ingresos: rawIngresos,
      notas: rawNotas360
    }),
    [rawProyectos, rawHitos, rawTareas, rawGastos, rawIngresos, rawNotas360]
  );

  const proyectos = useMemo(
    () => deduplicarPorCodigoCanonico(rawProyectos.filter((item) => !estaOculto(item.id) && !estaOculto(item.codigo_legado))),
    [rawProyectos, estaOculto]
  );
  const hitos = useMemo(
    () => deduplicarPorCodigoCanonico(rawHitos.filter((item) => !estaOculto(item.id) && !estaOculto(item.codigo_legado) && !estaOculto(item.proyecto_id))),
    [rawHitos, estaOculto]
  );
  const tareas = useMemo(
    () => deduplicarPorCodigoCanonico(rawTareas.filter((item) => !estaOculto(item.id) && !estaOculto(item.codigo_legado) && !estaOculto(item.proyecto_codigo) && !estaOculto(item.hito_codigo))),
    [rawTareas, estaOculto]
  );
  const gastos = useMemo(
    () => deduplicarPorCodigoCanonico(rawGastos.filter((item) => !estaOculto(item.id) && !estaOculto(item.codigo_legado) && !estaOculto(item.id_origen_vinculado) && !estaOculto(getPropStr(item, "ID_Proyecto")))),
    [rawGastos, estaOculto]
  );
  const ingresos = useMemo(
    () => deduplicarPorCodigoCanonico(rawIngresos.filter((item) => !estaOculto(item.id) && !estaOculto(item.codigo_legado))),
    [rawIngresos, estaOculto]
  );
  const todasSubtareas = useMemo(
    () => deduplicarPorCodigoCanonico(rawSubtareas.filter((s) => !estaOculto(s.id) && !estaOculto(s.codigo_legado) && !estaOculto(s.id_padre_vinculado))),
    [rawSubtareas, estaOculto]
  );

  // Proyecto activo seleccionado o primero disponible
  const proyectoActivo = useMemo(() => {
    if (!proyectos || proyectos.length === 0) return null;
    if (proyectoIdSeleccionado) {
      const target = String(proyectoIdSeleccionado).trim().toUpperCase();
      return (
        proyectos.find((p: ProyectoRecord) => {
          const pId = String(p.id || '').trim().toUpperCase();
          const pCod = String(p.codigo_legado || p.ID_Proyecto || '').trim().toUpperCase();
          return pId === target || pCod === target;
        }) || proyectos[0]
      );
    }
    return proyectos[0];
  }, [proyectos, proyectoIdSeleccionado]);

  const estadoSalud = useMemo(
    () => obtenerEstadoSalud(proyectoActivo?.health_status),
    [proyectoActivo?.health_status]
  );

  const proyCod = proyectoActivo?.codigo_legado || proyectoActivo?.id || '';
  const proyId = proyectoActivo?.id || '';
  const notasVinculadasProyecto = useNotasDeEntidad(proyCod);

  // Hitos del proyecto activo deduplicados por clave canónica
  const hitosProyecto = useMemo(() => {
    if (!proyectoActivo) return [];
    const cUpper = String(proyCod || '').trim().toUpperCase();
    const idUpper = String(proyId || '').trim().toUpperCase();
    const filtrados = hitos.filter((h: HitoWbsRecord) => {
      const hProy = String(h.proyecto_id || h.ID_Proyecto || '').trim().toUpperCase();
      const hProyCod = String(h.proyecto_codigo || '').trim().toUpperCase();
      const hCod = String(h.codigo_legado || h.id || '').trim().toUpperCase();
      return (
        (cUpper !== '' && (hProy === cUpper || hProyCod === cUpper || hCod.startsWith(cUpper))) ||
        (idUpper !== '' && hProy === idUpper)
      );
    });
    return deduplicarPorCodigoCanonico(filtrados);
  }, [hitos, proyectoActivo, proyId, proyCod]);

  // Set de IDs y mapa de resolución canónica de hitos (UUID / codigo_legado -> codigo_legado)
  const { idsHitosSet, hitoCanonicalKeyMap } = useMemo(() => {
    const s = new Set<string>();
    const map = new Map<string, string>();
    hitosProyecto.forEach((h: HitoWbsRecord) => {
      const canonical = String(h.codigo_legado || h.ID_Hito || h.id || '').trim().toUpperCase();
      if (!canonical) return;
      s.add(canonical);
      map.set(canonical, canonical);
      if (h.id) {
        const idUp = String(h.id).trim().toUpperCase();
        s.add(idUp);
        map.set(idUp, canonical);
      }
      if (h.codigo_legado) {
        const codUp = String(h.codigo_legado).trim().toUpperCase();
        s.add(codUp);
        map.set(codUp, canonical);
      }
      if (h.ID_Hito) {
        const legUp = String(h.ID_Hito).trim().toUpperCase();
        s.add(legUp);
        map.set(legUp, canonical);
      }
    });
    return { idsHitosSet: s, hitoCanonicalKeyMap: map };
  }, [hitosProyecto]);

  // Tareas del proyecto activo (propias + compartidas vía tareas_proyectos_vinculos sin duplicar)
  const { tareasProyecto, tareasCompartidasMap } = useMemo(() => {
    if (!proyectoActivo) {
      return { tareasProyecto: [] as TareaRecord[], tareasCompartidasMap: new Map<string, string>() };
    }
    const cUpper = String(proyCod || '').trim().toUpperCase();
    const idUpper = String(proyId || '').trim().toUpperCase();
    const primariasRaw = tareas.filter((t: TareaRecord) => {
      const tProy = String(t.proyecto_codigo || t.ID_Proyecto || t.proyecto_id || '').trim().toUpperCase();
      const tHito = String(t.hito_codigo || t.hito_id || t.ID_Hito || t.id_hito || '').trim().toUpperCase();
      return (
        (cUpper !== '' && tProy === cUpper) ||
        (idUpper !== '' && tProy === idUpper) ||
        (tHito !== '' && idsHitosSet.has(tHito))
      );
    });
    const primarias = deduplicarPorCodigoCanonico(primariasRaw);
    const vinculosDelProyecto = rawVinculosTareasProyecto.filter((v) => {
      const vCod = String(v.proyecto_codigo || '').trim().toUpperCase();
      const vId = String(v.proyecto_id || '').trim().toUpperCase();
      return (cUpper !== '' && vCod === cUpper) || (idUpper !== '' && vId === idUpper);
    });

    const combinadas = combinarTareasDeProyecto(primarias, vinculosDelProyecto, tareas);
    const mapaComp = new Map<string, string>();
    for (const item of combinadas) {
      if (item.esCompartida) {
        mapaComp.set(item.tarea.id, item.proyectoOrigenCodigo);
      }
    }
    return {
      tareasProyecto: combinadas.map((item) => item.tarea),
      tareasCompartidasMap: mapaComp
    };
  }, [tareas, rawVinculosTareasProyecto, proyectoActivo, proyCod, proyId, idsHitosSet]);

  // Mapas de tareas por hito (resueltos siempre a la clave canónica del paquete WP)
  const { tareasPorHito, tareasGenerales, tareaIdToHitoMap } = useMemo(() => {
    const porHito = new Map<string, TareaRecord[]>();
    const generales: TareaRecord[] = [];
    const idToHito = new Map<string, string>();

    tareasProyecto.forEach((t: TareaRecord) => {
      const rawHKey = String(t.hito_codigo || t.hito_id || t.ID_Hito || t.id_hito || '').trim().toUpperCase();
      const canonicalHKey = hitoCanonicalKeyMap.get(rawHKey) || (idsHitosSet.has(rawHKey) ? rawHKey : '');
      const tCod = String(t.codigo_legado || t.ID_Tarea || t.id || '').trim().toUpperCase();
      const tUuid = String(t.id || '').trim().toUpperCase();

      if (canonicalHKey) {
        if (!porHito.has(canonicalHKey)) porHito.set(canonicalHKey, []);
        porHito.get(canonicalHKey)!.push(t);
        if (tCod) idToHito.set(tCod, canonicalHKey);
        if (tUuid) idToHito.set(tUuid, canonicalHKey);
      } else {
        generales.push(t);
      }
    });

    return { tareasPorHito: porHito, tareasGenerales: generales, tareaIdToHitoMap: idToHito };
  }, [tareasProyecto, idsHitosSet, hitoCanonicalKeyMap]);

  // Gastos del proyecto activo (por hito y generales)
  const { gastosPorHito, gastosGenerales, gastosProyectoTotal } = useMemo(() => {
    const porHito = new Map<string, GastoRecord[]>();
    const generales: GastoRecord[] = [];
    const todosProy: GastoRecord[] = [];

    if (!gastos) return { gastosPorHito: porHito, gastosGenerales: generales, gastosProyectoTotal: todosProy };

    gastos.forEach((g: GastoRecord) => {
      const gProy = String(g.id_proyecto || g.ID_Proyecto || g.proyecto_id || '').trim().toUpperCase();
      const gOrig = String(g.id_origen_vinculado || '').trim().toUpperCase();
      const rawGHito = String(g.ID_Hito || g.id_hito || g.hito_id || '').trim().toUpperCase();
      let gHito = hitoCanonicalKeyMap.get(rawGHito) || (idsHitosSet.has(rawGHito) ? rawGHito : '');
      const gTarea = String(g.ID_Tarea || g.tarea_id || g.ID_Entidad_Vinculada || g.id_origen_vinculado || '').trim().toUpperCase();

      if (!gHito && gTarea && tareaIdToHitoMap.has(gTarea)) {
        gHito = tareaIdToHitoMap.get(gTarea)!;
      }

      const proyCodUpper = proyCod.toUpperCase();
      const proyIdUpper = proyId.toUpperCase();
      const perteneceProy =
        (Boolean(gProy) && (gProy === proyCodUpper || gProy === proyIdUpper)) ||
        (Boolean(gOrig) && (gOrig === proyCodUpper || gOrig === proyIdUpper)) ||
        Boolean(gHito && idsHitosSet.has(gHito)) ||
        Boolean(gTarea && tareaIdToHitoMap.has(gTarea));

      if (perteneceProy) {
        todosProy.push(g);
        if (gHito) {
          if (!porHito.has(gHito)) porHito.set(gHito, []);
          porHito.get(gHito)!.push(g);
        } else {
          generales.push(g);
        }
      }
    });

    return { gastosPorHito: porHito, gastosGenerales: generales, gastosProyectoTotal: todosProy };
  }, [gastos, proyCod, proyId, idsHitosSet, hitoCanonicalKeyMap, tareaIdToHitoMap]);

  // Ingresos vinculados al proyecto activo (sin bug startsWith('') — REQ-PORTAFOLIO-04)
  const ingresosProyecto = useMemo(() => {
    if (!ingresos || (!proyId && !proyCod)) return [];
    return ingresos.filter((ing) => esIngresoDeProyecto(ing, proyId, proyCod));
  }, [ingresos, proyId, proyCod]);

  // Mapa de gastos imputados directamente a tareas
  const gastosPorTareaMap = useMemo(() => {
    const map = new Map<string, GastoRecord[]>();
    gastos.forEach((g: GastoRecord) => {
      const idOrig = String(
        g.id_origen_vinculado || g.ID_Tarea || g.tarea_id || g.ID_Entidad_Vinculada || ''
      ).trim().toUpperCase();
      if (idOrig) {
        if (!map.has(idOrig)) map.set(idOrig, []);
        map.get(idOrig)!.push(g);
      }
    });
    return map;
  }, [gastos]);

  // Mapa de subtareas/pasos ordenados vinculados a tareas
  const subtareasPorTareaMap = useMemo(() => {
    const map = new Map<string, SubtareaPaso[]>();
    todasSubtareas.forEach((s) => {
      const pId = String(s.id_padre_vinculado || '').trim().toUpperCase();
      if (pId) {
        if (!map.has(pId)) map.set(pId, []);
        map.get(pId)!.push(s);
      }
    });
    map.forEach((lista) => {
      lista.sort((a, b) => (a.numero_paso ?? 0) - (b.numero_paso ?? 0));
    });
    return map;
  }, [todasSubtareas]);

  // Agrupamiento WBS Nivel 1 por Fase_Asociada
  const fasesAgrupadas = useMemo(() => {
    const mapaFases = new Map<
      string,
      {
        nombre: string;
        paquetes: HitoWbsRecord[];
        marcadores: HitoWbsRecord[];
        pesoTotal: number;
      }
    >();

    const fasesOrden: string[] = [];

    hitosProyecto.forEach((h: HitoWbsRecord) => {
      const rawFase = String(h.fase_asociada || h.Fase_Asociada || h.fase || '').trim();
      const faseKey = rawFase || 'Fase General';

      if (!mapaFases.has(faseKey)) {
        mapaFases.set(faseKey, {
          nombre: faseKey,
          paquetes: [],
          marcadores: [],
          pesoTotal: 0
        });
        fasesOrden.push(faseKey);
      }

      const grupo = mapaFases.get(faseKey)!;
      const rawPeso = Number(h.peso_pct ?? h.peso_ponderado_pct ?? h.Peso_Ponderado_Pct ?? 0) || 0;
      const peso = rawPeso > 1 ? rawPeso / 100 : rawPeso;
      grupo.pesoTotal += peso;

      const tipo = String(h.tipo_elemento_wbs || h.Tipo_Elemento_WBS || '').toUpperCase();
      if (tipo === 'HITO_MARCADOR' || h.codigo_legado?.startsWith('HIT-')) {
        grupo.marcadores.push(h);
      } else {
        grupo.paquetes.push(h);
      }
    });

    // Ordenamiento determinista de fases
    const cicloEstandar = [
      'iniciacion',
      'planificacion',
      'diseno',
      'ejecucion',
      'procura',
      'construccion',
      'validacion',
      'pruebas',
      'cierre'
    ];

    fasesOrden.sort((a, b) => {
      const matchA = a.match(/\d+/);
      const matchB = b.match(/\d+/);
      if (matchA && matchB) return parseInt(matchA[0], 10) - parseInt(matchB[0], 10);

      const normA = a.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const normB = b.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const idxA = cicloEstandar.findIndex((c) => normA.includes(c));
      const idxB = cicloEstandar.findIndex((c) => normB.includes(c));
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;

      return a.localeCompare(b);
    });

    return fasesOrden.map((fKey) => mapaFases.get(fKey)!);
  }, [hitosProyecto]);

  // Cálculo CPM sobre hitos del proyecto
  const cpmCalculo = useMemo(() => {
    return calcularRutaCriticaCPM(hitosProyecto);
  }, [hitosProyecto]);

  // REQ-METRICS-EXECUTION-03 / REQ-PORTAFOLIO-HOTFIX-01: Cálculo de Desfase Temporal Físico y Esfuerzo Real en Tareas
  // Ubicado estrictamente ANTES de cualquier return condicional temprano (Rules of Hooks)
  const { desfasePromedioTareas, conteoTareasConDesfase, esfuerzoDesviacionProyecto } = useMemo(() => {
    if (!tareasProyecto || tareasProyecto.length === 0) {
      return {
        desfasePromedioTareas: null,
        conteoTareasConDesfase: 0,
        esfuerzoDesviacionProyecto: calcularDesviacionEsfuerzo(0, 0)
      };
    }

    let sumaDesfase = 0;
    let countConDesfase = 0;
    let sumEst = 0;
    let sumReal = 0;

    for (const t of tareasProyecto) {
      const fProg = t.fecha_programada || getPropStr(t, 'Fecha_Programada');
      const fComp = t.fecha_completado || getPropStr(t, 'Fecha_Completado');
      const est = String(t.estado_tarea || getPropStr(t, 'Estado_Tarea') || '').toLowerCase();
      const esComp = est.includes('04_') || est.includes('completad');

      if (esComp && fProg && fComp) {
        const dias = calcularDesfaseDias(fProg, fComp);
        if (dias !== null) {
          sumaDesfase += dias;
          countConDesfase++;
        }
      }

      const hEst = Number(t.horas_estimadas ?? getPropNum(t, 'Horas_Estimadas')) || 0;
      const hReal = Number(t.horas_reales ?? getPropNum(t, 'Horas_Reales')) || 0;
      sumEst += hEst;
      sumReal += hReal;
    }

    const avgDias = countConDesfase > 0 ? Number((sumaDesfase / countConDesfase).toFixed(1)) : null;
    const desviacion = calcularDesviacionEsfuerzo(sumEst, sumReal);

    return {
      desfasePromedioTareas: avgDias,
      conteoTareasConDesfase: countConDesfase,
      esfuerzoDesviacionProyecto: desviacion
    };
  }, [tareasProyecto]);

  if (!proyectoActivo) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-[#040711] text-slate-400">
        <Compass className="w-12 h-12 mb-3 text-sky-400" strokeWidth={1.75} />
        <p className="text-sm font-semibold">Cargando detalles del proyecto...</p>
      </div>
    );
  }

  // Métricas financieras y progreso reales
  const bac = parseFloat(String(proyectoActivo.presupuesto_tope ?? getPropNum(proyectoActivo, 'presupuesto') ?? 0)) || 0;

  // Costo Real Pagado (AC) y Costo Comprometido (CC)
  let acCalculado = 0;
  let ccCalculado = 0;

  gastosProyectoTotal.forEach((g: GastoRecord) => {
    const monto = Number(g.monto_pen ?? g.Monto_PEN ?? g.Monto_Moneda_Base ?? g.monto ?? 0) || 0;
    const estado = String(g.Estado_Pago || g.estado_pago || g.Estado || '').toLowerCase();
    const esPagado = estado === 'pagado' || g.conciliado === true || String(g.modalidad || '').includes('Real');
    if (esPagado) {
      acCalculado += monto;
    } else {
      ccCalculado += monto;
    }
  });

  const ac = acCalculado > 0 ? acCalculado : parseFloat(String(proyectoActivo.costo_ejecutado_real_pen || 0)) || 0;
  const cc = ccCalculado;

  // Rentabilidad Dual (Ingresos, Balance Neto, Margen % y ROI % — REQ-PORTAFOLIO-04)
  const { ingresosCobrados, ingresosPendientes } = resumirIngresosProyecto(ingresosProyecto);
  const rentabilidadProyecto = calcularRentabilidadProyecto({
    ac,
    ingresosCobrados,
    ingresosPendientes
  });

  // Progreso físico ponderado
  const avReal = proyectoActivo.avance_real_pct ?? getPropNum(proyectoActivo, 'Avance_Real_Pct') ?? 0;
  const pctAvance = Math.round(avReal <= 1 && avReal > 0 ? avReal * 100 : avReal);
  const burnPct = bac > 0 ? Math.round((ac / bac) * 100) : 0;
  const saldoRestante = Math.max(0, bac - ac);

  // Progreso temporal determinista para PV (en hora local sin deriva UTC)
  const fInicio = parseFechaIsoLocal(proyectoActivo.fecha_inicio_plan);
  const fFin = parseFechaIsoLocal(proyectoActivo.fecha_fin_plan);
  const fHoy = Date.now();
  let pctTiempo = 50;
  if (fInicio > 0 && fFin > fInicio) {
    pctTiempo = Math.min(100, Math.max(0, Math.round(((fHoy - fInicio) / (fFin - fInicio)) * 100)));
  }

  const ev = bac * (pctAvance / 100);
  const pv = bac * (pctTiempo / 100);
  const cpi = ac > 0 ? Number((ev / ac).toFixed(2)) : 1.0;
  const spi = pv > 0 ? Number((ev / pv).toFixed(2)) : 1.0;
  const cv = ev - ac;
  const sv = ev - pv;
  const eac = cpi > 0 ? Math.round(bac / cpi) : bac;
  const vac = bac - eac;

  const tareasTotal = tareasProyecto.length;
  const tareasCompletadas = tareasProyecto.filter((t: TareaRecord) =>
    String(t.Estado_Tarea || t.estado_tarea || '').includes('Completad')
  ).length;

  // Días transcurridos vs días totales
  const totalDias = fInicio > 0 && fFin > fInicio ? Math.round((fFin - fInicio) / (1000 * 60 * 60 * 24)) : 0;
  const diasTranscurridos = fInicio > 0 ? Math.max(0, Math.round((fHoy - fInicio) / (1000 * 60 * 60 * 24))) : 0;

  // Símbolo y código real de moneda del proyecto (REQ-PORTAFOLIO-02)
  const codigoMoneda = normalizarMonedaProyecto(proyectoActivo.moneda_base);
  const simboloMoneda = obtenerSimboloMoneda(codigoMoneda);

  // Días sin revisión de gobernanza (null si nunca se revisó, usando fecha local)
  const revDate = proyectoActivo.ultima_revision || getPropStr(proyectoActivo, 'Ultima_Revision');
  const diasSinRevision: number | null = calcularDiasDesdeFechaLocal(revDate, fHoy);

  // Dictamen Ejecutivo PMO
  let dictamenPmo = '';
  if (cpi >= 1 && spi >= 1) {
    dictamenPmo = `Proyecto en estado ÓPTIMO. El rendimiento en costo (CPI: ${cpi.toFixed(2)}) y en cronograma (SPI: ${spi.toFixed(2)}) superan la línea base. Las variaciones son favorables (+${simboloMoneda} ${cv.toLocaleString('es-PE', { maximumFractionDigits: 1 })} en costo). Continuar bajo el plan previsto.`;
  } else if (cpi >= 1 && spi < 1) {
    dictamenPmo = `DESFASE TEMPORAL CON AHORRO EN COSTOS (CPI: ${cpi.toFixed(2)}, SPI: ${spi.toFixed(2)}). El cronograma presenta un retraso equivalente a SV: ${simboloMoneda} ${sv.toLocaleString('es-PE', { maximumFractionDigits: 1 })}. Se sugiere evaluar la asignación de holguras presupuestarias a tareas críticas para acelerar la entrega.`;
  } else if (cpi < 1 && spi >= 1) {
    dictamenPmo = `SOBRECOSTO DETECTADO CON RITMO ADECUADO (CPI: ${cpi.toFixed(2)}, SPI: ${spi.toFixed(2)}). La ejecución física avanza a tiempo, pero el costo real supera el valor ganado (CV: ${simboloMoneda} ${cv.toLocaleString('es-PE', { maximumFractionDigits: 1 })}). La proyección final a la conclusión (EAC) se estima en ${simboloMoneda} ${eac.toLocaleString('es-PE')}.`;
  } else {
    dictamenPmo = `ALERTA ROJA PMO: DIVERGENCIA CRÍTICA EN COSTO Y PLAZO (CPI: ${cpi.toFixed(2)}, SPI: ${spi.toFixed(2)}). Se registran pérdidas tanto en cronograma como en presupuesto. Se requiere convocar a sesión de control ejecutivo para recortar alcance no esencial o refinanciar el proyecto.`;
  }


  // Abrir modal canónico Bento para crear entregable / hito WBS
  const abrirModalCrearHitoFase = (nombreFase?: string) => {
    setHitoAEditar(null);
    setFaseSeleccionadaParaHito(nombreFase && nombreFase !== 'Fase General' ? nombreFase : undefined);
    setModalNuevoHitoAbierto(true);
  };

  // Inserción de lote de tareas validadas en el Staging Area IA
  const handleAprobarTareasIA = async (tareasParaInsertar: TareaPropuestaIA[]) => {
    if (!paqueteParaDesgloseIA || !proyectoActivo || tareasParaInsertar.length === 0) return;

    const proyCod = proyectoActivo.codigo_legado || proyectoActivo.id || 'PRO-001';
    const hitoCod = paqueteParaDesgloseIA.codigo_legado || paqueteParaDesgloseIA.id;
    const nowIso = new Date().toISOString();

    let countTotalTareas = await db.tareas.count();

    for (let i = 0; i < tareasParaInsertar.length; i++) {
      const item = tareasParaInsertar[i];
      countTotalTareas++;
      const codCorrelativo = `TAR-${String(countTotalTareas).padStart(3, '0')}`;
      const nuevaTarea: TareaRecord = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codCorrelativo,
        proyecto_codigo: proyCod,
        hito_codigo: hitoCod,
        nombre_tarea_actividad: item.nombre.trim(),
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: item.prioridad,
        horas_estimadas: item.horasEstimadas,
        horas_reales: 0,
        fecha_programada: paqueteParaDesgloseIA.fecha_limite || nowIso.split('T')[0],
        updated_at: nowIso,
        sync_status: 'pending'
      };
      await db.tareas.add(nuevaTarea);
    }

    syncManager.syncPendingRecords().catch(() => {});

    const nomPaq =
      paqueteParaDesgloseIA.nombre_elemento ||
      paqueteParaDesgloseIA.Nombre_Elemento ||
      'el paquete de trabajo';

    mostrarToastCobalt(
      `Se insertaron ${tareasParaInsertar.length} tareas en ${nomPaq}`,
      'success'
    );
    setPaqueteParaDesgloseIA(null);
  };


  // Check-in de gobernanza hoy (fecha local + sync_status pending — REQ-PORTAFOLIO-02)
  const registrarCheckinHoy = async () => {
    const hoyStr = formatFechaIsoLocal(new Date());
    const nowIso = new Date().toISOString();
    await db.proyectos.update(proyectoActivo.id, {
      ultima_revision: hoyStr,
      updated_at: nowIso,
      sync_status: 'pending'
    });
    syncManager.syncPendingRecords().catch(() => {});
    mostrarToastCobalt(`Check-in registrado para ${proyectoActivo.codigo_legado} (${hoyStr})`, 'success');
  };

  const actualizarFrecuenciaRevision = async (nuevaFrecuencia: string) => {
    await db.proyectos.update(proyectoActivo.id, {
      frecuencia_revision: nuevaFrecuencia,
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    });
    syncManager.syncPendingRecords().catch(() => {});
    mostrarToastCobalt(`Frecuencia de control actualizada a ${nuevaFrecuencia}`, 'info');
  };

  const actualizarSaludDirecta = async (nuevaSalud: SaludSugerida360) => {
    await db.proyectos.update(proyectoActivo.id, {
      health_status: nuevaSalud,
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    });
    syncManager.syncPendingRecords().catch(() => {});
    mostrarToastCobalt(`Estado de salud actualizado a ${nuevaSalud}`, 'success');
  };

  // Botón Play Pomodoro Global en tareas del 360° (REQ-PORTAFOLIO-08)
  const handleIniciarPomodoroTarea360 = async (tarea: TareaRecord) => {
    if (!tarea.id) return;
    if (tarea.estado_tarea !== '03_En_Proceso') {
      await db.tareas.update(tarea.id, {
        estado_tarea: '03_En_Proceso',
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      syncManager.syncPendingRecords().catch(() => {});
    }
    iniciarPomodoroParaTarea({
      tareaId: tarea.id,
      titulo: tarea.nombre_tarea_actividad || tarea.codigo_legado || 'Tarea'
    });
    triggerHaptic('medium');
    mostrarToastCobalt(`En foco: ${tarea.nombre_tarea_actividad}`, 'success');
  };

  return (
    <div
      id="vista-detalle-proyecto-wrapper"
      className="flex-1 flex flex-col h-full w-full overflow-y-auto overscroll-contain p-4 md:p-8 pb-24 md:pb-8 bg-[#040711] transition-colors duration-200 custom-scrollbar space-y-6"
    >
      {/* BARRA DE NAVEGACIÓN SUPERIOR Y ACCIONES RÁPIDAS */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onVolverAlPortafolio}
          className="h-9 px-3 rounded-xl border border-slate-800/80 bg-[#0D1526] text-slate-300 hover:border-sky-500/40 hover:text-white text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.75} />
          <span>Volver al Portafolio</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap min-w-0">
          {onAbrirEnKanban && proyectoActivo.codigo_legado && (
            <button
              type="button"
              id="btn-abrir-proyecto-en-kanban-360"
              onClick={() => onAbrirEnKanban(proyectoActivo.codigo_legado)}
              className="min-h-[36px] h-9 px-3 rounded-xl border border-slate-800/80 bg-[#0D1526] text-slate-200 hover:border-sky-500/40 hover:text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title={`Abrir ${proyectoActivo.codigo_legado} en Tablero Kanban`}
            >
              <Columns3 className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
              <span>Abrir en Kanban</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalPdfAbierto(true)}
            className="h-9 px-3 rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400 hover:bg-sky-500/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Descargar Informe Ejecutivo PDF de este Proyecto"
          >
            <FileDown className="w-4 h-4" strokeWidth={1.75} />
            <span>Exportar Informe</span>
          </button>

          <button
            type="button"
            onClick={() => setModalEditarAbierto(true)}
            className="h-9 px-3 rounded-xl border border-slate-800/80 bg-[#0D1526] text-slate-300 hover:border-sky-500/40 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Editar parámetros del proyecto"
          >
            <Edit3 className="w-4 h-4" strokeWidth={1.75} />
            <span>Editar</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const targetProyId = proyectoActivo.id;
              const etiqueta = getPropStr(proyectoActivo, 'nombre_proyecto') || getPropStr(proyectoActivo, 'nombre') || proyectoActivo.codigo_legado || 'Proyecto';
              programarEliminacion({
                tabla: 'proyectos',
                id: targetProyId,
                etiqueta,
                tipo: 'PROYECTO',
                commit: async () => {
                  await eliminarProyecto(targetProyId, proyectoActivo.codigo_legado);
                }
              });
              onVolverAlPortafolio();
            }}
            className="w-9 h-9 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 rounded-xl border border-rose-500/25 hover:border-rose-500/40 transition-colors cursor-pointer flex items-center justify-center"
            title="Eliminar este proyecto (con opción a deshacer)"
            aria-label="Eliminar proyecto"
          >
            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* SEGMENTED CONTROL MÓVIL: BOLSILLO vs COMPLETO (REQ-PORTAFOLIO-03) */}
      <div
        role="tablist"
        aria-label="Modo de visualización móvil del proyecto"
        className="flex md:hidden items-center p-1 rounded-xl bg-[#0D1526] border border-slate-800/60 gap-1"
      >
        {(
          [
            { id: 'BOLSILLO', label: 'Bolsillo' },
            { id: 'COMPLETO', label: 'Completo' }
          ] as const
        ).map((tab) => {
          const activo = modoVistaMovil === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activo}
              onClick={() => {
                triggerHaptic('selection');
                setModoVistaMovil(tab.id);
              }}
              className={`relative flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activo ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {activo && (
                <motion.span
                  layoutId="detalle360-modo-movil-pill"
                  transition={SPRING_IOS_TIGHT}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
                />
              )}
              <span className="relative z-10">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* MODO BOLSILLO MÓVIL (<768px) */}
      {modoVistaMovil === 'BOLSILLO' && (
        <div className="md:hidden">
          <VistaBolsilloProyecto360
            proyectoActivo={proyectoActivo}
            estadoSalud={estadoSalud}
            pctAvance={pctAvance}
            pctTiempo={pctTiempo}
            burnPct={burnPct}
            saldoRestante={saldoRestante}
            simboloMoneda={simboloMoneda}
            hitosProyecto={hitosProyecto}
            tareasProyecto={tareasProyecto}
            tareasCompartidasMap={tareasCompartidasMap}
            subtareasPorTareaMap={subtareasPorTareaMap}
            onAbrirTarea={(tareaId) => {
              setHitoPreseleccionadoTarea(null);
              setTareaAEditarId(tareaId);
              setIsModalTareaOpen(true);
            }}
            onCrearTarea={() => {
              setTareaAEditarId(null);
              setHitoPreseleccionadoTarea(null);
              setIsModalTareaOpen(true);
            }}
            onRegistrarGasto={() => {
              setGastoAEditar(null);
              setHitoPreseleccionadoGasto(undefined);
              setIsModalGastoOpen(true);
            }}
            rentabilidad={rentabilidadProyecto}
            onRegistrarIngreso={() => {
              setIngresoAEditar(null);
              setIsModalIngresoOpen(true);
            }}
            onRegistrarCheckinHoy={() => void registrarCheckinHoy()}
            onAbrirEnKanban={onAbrirEnKanban}
            onVerNotas={() => {
              setModoVistaMovil('COMPLETO');
              setSubTabActiva('notas');
            }}
            onIniciarPomodoro={(t) => void handleIniciarPomodoroTarea360(t)}
            pomodoroTareaActivaId={pomodoroTareaActivaId}
            pomodoroEnEjecucion={pomodoroEnEjecucion}
            onVer360Completo={(hitoCod) => {
              setModoVistaMovil('COMPLETO');
              if (hitoCod) {
                setSubTabActiva('wbs');
                setHitoEnfoqueLocal(hitoCod);
              }
            }}
          />
        </div>
      )}

      {/* DETALLE 360° COMPLETO (Siempre visible en md+ o cuando modoVistaMovil === 'COMPLETO') */}
      <div className={`${modoVistaMovil === 'BOLSILLO' ? 'hidden md:block' : 'block'} space-y-6`}>
      {/* HERO CARD DEL PROYECTO & OKR / DOD (ADN .portal-surface - REQ-UX-PORTAFOLIO-03) */}
      <div className="portal-surface bg-[#0D1526]/90 rounded-2xl p-5 sm:p-6 border border-slate-800/80 relative">
        {/* Encabezado Principal del Proyecto */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-start gap-4 border-b border-slate-800/80 pb-5 mb-5 relative z-10">
          <div className="flex-1 min-w-0 space-y-2.5">
            {(() => {
              const estadoEjecMeta = obtenerEstadoEjecucionMeta(
                proyectoActivo.estado_proyecto || getPropStr(proyectoActivo, 'estado')
              );
              const IconoEstadoEjec = estadoEjecMeta.Icon;

              return (
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Código del proyecto en pill violeta canónica */}
                  <span className="h-7 px-2.5 inline-flex items-center font-mono tabular-nums text-xs font-bold bg-violet-500/15 text-violet-300 rounded-md tracking-wide border border-violet-500/30">
                    {proyectoActivo.codigo_legado || proyectoActivo.id}
                  </span>

                  <IconoCategoriaIniciativa
                    categoria={proyectoActivo.tipo_iniciativa}
                    className="!w-7 !h-7 !rounded-lg !border !border-slate-800/80 !bg-[#040711]/60"
                  />

                  <span
                    title={estadoEjecMeta.etiqueta}
                    aria-label={`Estado: ${estadoEjecMeta.etiqueta}`}
                    className="h-7 px-2.5 rounded-lg border border-slate-800/80 bg-[#040711]/60 inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 shrink-0"
                  >
                    <IconoEstadoEjec className={`w-3.5 h-3.5 ${estadoEjecMeta.iconClass}`} strokeWidth={1.75} />
                    <span>{estadoEjecMeta.etiqueta}</span>
                  </span>

                  <span
                    title={estadoSalud.etiqueta}
                    aria-label={`Salud: ${estadoSalud.etiqueta}`}
                    className={`h-7 px-2.5 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 cursor-help ${estadoSalud.badgeClass}`}
                  >
                    <span className="relative flex h-2 w-2 shrink-0">
                      <span
                        className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${estadoSalud.dotSolidClass}`}
                      />
                      <span
                        className={`relative inline-flex rounded-full h-2 w-2 ${estadoSalud.dotSolidClass}`}
                      />
                    </span>
                    <span>{estadoSalud.etiqueta}</span>
                  </span>
                </div>
              );
            })()}
            <h1 className="text-xl md:text-2xl lg:text-3xl font-bold text-slate-100 leading-tight tracking-tight">
              {getPropStr(proyectoActivo, 'nombre_proyecto') || getPropStr(proyectoActivo, 'nombre') || proyectoActivo.codigo_legado}
            </h1>
          </div>

          {/* Barra de Progreso Temporal (Sub-caja profunda .portal-surface) */}
          <div className="w-full lg:w-80 bg-[#040711]/60 rounded-xl p-3.5 border border-slate-800/80 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                <span>Cronograma Temporal</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-bold text-slate-300">
                {diasTranscurridos} / {totalDias} días
              </span>
            </div>
            <div className="w-full bg-slate-800/70 h-2 rounded-full overflow-hidden">
              <div
                className="h-full bg-sky-500 rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${Math.min(100, pctTiempo)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono tabular-nums">
              <span>Inicio: {proyectoActivo.fecha_inicio_plan || '-'}</span>
              <span className="font-bold text-sky-400">{pctTiempo}% tiempo</span>
              <span>Fin: {proyectoActivo.fecha_fin_plan || '-'}</span>
            </div>
          </div>
        </div>

        {/* North Star OKR & Criterios DoD */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs mb-5 relative z-10">
          <div className="p-3.5 bg-[#040711]/60 rounded-xl border border-slate-800/80 space-y-1">
            <span className="font-bold text-sky-300 uppercase text-[10px] tracking-wider flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.75} />
              <span>North Star OKR</span>
            </span>
            <p className="text-slate-300 leading-relaxed font-medium">
              {proyectoActivo.north_star_okr || 'Objetivo de impacto no definido.'}
            </p>
          </div>
          <div className="p-3.5 bg-[#040711]/60 rounded-xl border border-slate-800/80 space-y-1">
            <span className="font-bold text-sky-300 uppercase text-[10px] tracking-wider flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
              <span>Criterios de Aceptación (DoD)</span>
            </span>
            <p className="text-slate-300 leading-relaxed font-medium">
              {proyectoActivo.criterios_aceptacion_dod || 'Verificación estricta de entregables e hitos.'}
            </p>
          </div>
        </div>

        {/* BENTO GRID DE KPIS FINANCIEROS Y OPERATIVOS 360° (Sub-cajas profundas ADN TarjetaProyecto) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-4 border-t border-slate-800/80">
          {/* KPI 1: Salud Operativa */}
          <div className="bg-[#040711]/60 p-3 rounded-xl border border-slate-800/80 flex flex-col justify-between font-mono tabular-nums">
            <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-slate-400">
              <span className="uppercase tracking-wider">Salud Operativa</span>
              <span className={`w-2.5 h-2.5 rounded-full inline-block ${estadoSalud.dotClass}`} />
            </div>
            <div className="my-2">
              <div className="text-base font-bold font-sans text-slate-100 leading-tight">
                {estadoSalud.etiqueta}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {cpmCalculo.rutaCritica.length} hitos críticos
              </div>
            </div>
            <div className="text-[10px] font-sans text-slate-500 flex items-center gap-1">
              <span>Semáforo dinámico</span>
            </div>
          </div>

          {/* KPI 2: Burn Rate */}
          <div className="bg-[#040711]/60 p-3 rounded-xl border border-slate-800/80 flex flex-col justify-between font-mono tabular-nums">
            <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-slate-400">
              <span className="uppercase tracking-wider">Burn Rate</span>
              <span className={`font-mono tabular-nums text-xs font-bold ${burnPct > 100 ? 'text-rose-400' : burnPct > 85 ? 'text-amber-400' : 'text-emerald-400'}`}>
                {burnPct}%
              </span>
            </div>
            <div className="my-1.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-1">
                <b className={`text-sm font-bold ${burnPct > 100 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {simboloMoneda} {ac.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </b>
                <span className="text-[10px] font-sans text-slate-500">de</span>
                <b className="text-xs font-bold text-slate-300">
                  {simboloMoneda} {bac.toLocaleString('es-PE', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                </b>
              </div>
              <div className="w-full bg-slate-800/70 h-1.5 rounded-full overflow-hidden">
                <div
                  className={`h-full ${burnPct > 100 ? 'bg-rose-500' : burnPct > 85 ? 'bg-amber-500' : 'bg-emerald-400'
                    } rounded-full transition-[width] duration-500 ease-out`}
                  style={{ width: `${Math.min(burnPct, 100)}%` }}
                />
              </div>
            </div>
            <div className="text-[10px] font-sans font-medium text-slate-400 flex items-center justify-between gap-1">
              <span>{burnPct > 100 ? 'Sobregiro presupuestario' : 'En margen presupuestal'}</span>
              {rentabilidadProyecto.ingresosTotales > 0 && (
                <span
                  className={`font-mono tabular-nums font-bold ${
                    rentabilidadProyecto.balanceNetoReal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                  title="Balance Neto Real (Ingresos Cobrados - AC)"
                >
                  Neto {rentabilidadProyecto.balanceNetoReal >= 0 ? '+' : '-'}
                  {simboloMoneda}{' '}
                  {Math.abs(rentabilidadProyecto.balanceNetoReal).toLocaleString('es-PE', {
                    maximumFractionDigits: 0
                  })}
                </span>
              )}
            </div>
          </div>

          {/* KPI 3: Progreso Físico */}
          <div className="bg-[#040711]/60 p-3 rounded-xl border border-slate-800/80 flex items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block">
                Progreso Físico
              </span>
              <div className="text-xs font-bold text-slate-200 font-mono tabular-nums">
                {tareasCompletadas} / {tareasTotal} Tareas
              </div>
              <div className="text-[10px] text-slate-500">Avance cascada</div>
            </div>
            <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
              <svg className="w-12 h-12 transform -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-slate-800"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className="text-sky-400 transition-[stroke-dashoffset] duration-700 ease-out"
                  strokeDasharray={`${pctAvance}, 100`}
                  strokeLinecap="round"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
              <span className="absolute text-[11px] font-bold font-mono tabular-nums text-slate-100">
                {pctAvance}%
              </span>
            </div>
          </div>

          {/* KPI 4: Saldo / CPI */}
          <div className="bg-[#040711]/60 p-3 rounded-xl border border-slate-800/80 flex flex-col justify-between font-mono tabular-nums">
            <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-slate-400">
              <span className="uppercase tracking-wider">Saldo / Compromiso</span>
              <span className="font-mono tabular-nums text-[10px] text-slate-500">CPI</span>
            </div>
            <div className="my-1">
              <div className="text-sm font-bold text-slate-100">
                {simboloMoneda} {saldoRestante.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <div className="text-[10px] font-sans text-slate-500 mt-0.5">Saldo disponible</div>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-slate-800/80">
              <span className="font-sans text-slate-400">Eficiencia EVM:</span>
              <b className={`font-bold ${cpi >= 1 ? 'text-emerald-400' : 'text-rose-400'}`}>{cpi.toFixed(2)}</b>
            </div>
          </div>

          {/* KPI 5: Días Meta / SPI */}
          <div className="bg-[#040711]/60 p-3 rounded-xl border border-slate-800/80 flex flex-col justify-between font-mono tabular-nums">
            <div className="flex items-center justify-between text-[10.5px] font-sans font-bold text-slate-400">
              <span className="uppercase tracking-wider">Días Meta</span>
              <span className="font-mono tabular-nums text-[10px] text-slate-500">SPI</span>
            </div>
            <div className="my-1">
              <div className="text-base font-bold text-slate-100 leading-tight">
                {totalDias > diasTranscurridos ? `${totalDias - diasTranscurridos}d rest.` : 'En meta'}
              </div>
              <div className="text-[10px] font-sans text-slate-500 mt-0.5">Para la fecha meta</div>
            </div>
            <div className="flex items-center justify-between text-[10px] pt-1.5 border-t border-slate-800/80">
              <span className="font-sans text-slate-400">Ritmo Plazo:</span>
              <b className={`font-bold ${spi >= 1 ? 'text-sky-400' : 'text-amber-400'}`}>{spi.toFixed(2)}</b>
            </div>
          </div>
        </div>
      </div>

      {/* SISTEMA DE SUBPESTAÑAS SEGMENTADAS DESLIZABLES EN MÓVIL (REQ-UX-PORTAFOLIO-04) */}
      <div
        className="flex flex-nowrap items-center gap-1 overflow-x-auto max-w-full w-fit bg-white/[0.03] border border-white/[0.06] p-1 rounded-xl scrollbar-none shrink-0"
        role="tablist"
      >
        {PESTANAS_360.map((tab) => {
          const estaActiva = subTabActiva === tab.id;
          const IconoTab = tab.icono;
          const badgeContador =
            tab.id === 'wbs'
              ? String(hitosProyecto.length)
              : tab.id === 'evm'
                ? `CPI ${cpi.toFixed(2)}`
                : tab.id === 'tradeoff'
                  ? String(
                      rawDecisionesTradeOff.filter(
                        (d) =>
                          d.proyecto_id === proyectoActivo.id ||
                          d.proyecto_id === proyectoActivo.codigo_legado
                      ).length
                    )
                : tab.id === 'notas'
                  ? String(notasVinculadasProyecto.length)
                  : diasSinRevision !== null
                    ? `${diasSinRevision}d`
                    : 'S/R';

          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={estaActiva}
              onClick={() => setSubTabActiva(tab.id)}
              className={`relative min-h-[40px] md:min-h-0 md:h-8 px-3 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap shrink-0 ${estaActiva
                  ? 'text-sky-200'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
            >
              {estaActiva && (
                <motion.div
                  layoutId="tab-360-indicator"
                  className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/30 shadow-sm"
                  transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <IconoTab className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                <span>{tab.etiqueta}</span>
                <span
                  className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded leading-none ${estaActiva
                      ? 'bg-sky-500/20 text-sky-200'
                      : 'bg-white/[0.05] text-slate-400'
                    }`}
                >
                  {badgeContador}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* ================================================================= */}
      {/* SUBPESTAÑA 1: WBS & RUTA CRÍTICA                                 */}
      {/* ================================================================= */}
      {subTabActiva === 'wbs' && (
        <PanelWBSProyecto
          proyectoActivo={proyectoActivo}
          hitosProyecto={hitosProyecto}
          cpmCalculo={cpmCalculo}
          fasesAgrupadas={fasesAgrupadas}
          tareasPorHito={tareasPorHito}
          gastosPorHito={gastosPorHito}
          subtareasPorTareaMap={subtareasPorTareaMap}
          gastosPorTareaMap={gastosPorTareaMap}
          tareasGenerales={tareasGenerales}
          gastosGenerales={gastosGenerales}
          tareasCompartidasMap={tareasCompartidasMap}
          datosGrafoPreloaded={datosGrafoPreloaded}
          onIniciarPomodoro={(t) => void handleIniciarPomodoroTarea360(t)}
          pomodoroTareaActivaId={pomodoroTareaActivaId}
          pomodoroEnEjecucion={pomodoroEnEjecucion}
          onAbrirModalCrearHitoFase={abrirModalCrearHitoFase}
          onCrearTareaHito={(hitoCod) => {
            setTareaAEditarId(null);
            setHitoPreseleccionadoTarea(hitoCod ?? null);
            setIsModalTareaOpen(true);
          }}
          onEditarTarea={(tareaId) => {
            setHitoPreseleccionadoTarea(null);
            setTareaAEditarId(tareaId);
            setIsModalTareaOpen(true);
          }}
          onEditarHito={(hito) => {
            setHitoAEditar(hito);
            setFaseSeleccionadaParaHito(hito.fase_asociada || undefined);
            setModalNuevoHitoAbierto(true);
          }}
          onEditarGasto={(gasto) => {
            setGastoAEditar(gasto);
            setHitoPreseleccionadoGasto(undefined);
            setIsModalGastoOpen(true);
          }}
          onDesglosarConIA={(paquete) => setPaqueteParaDesgloseIA(paquete)}
          onRegistrarGastoHito={(hitoIdKey) => {
            setGastoAEditar(null);
            setHitoPreseleccionadoGasto(hitoIdKey);
            setIsModalGastoOpen(true);
          }}
          hitoCodigoInicial={hitoCodigoInicial ?? hitoEnfoqueLocal}
          onHitoInicialConsumido={() => {
            setHitoEnfoqueLocal(null);
            onHitoInicialConsumido?.();
          }}
        />
      )}

      {/* ================================================================= */}
      {/* SUBPESTAÑA 2: RENDIMIENTO EVM & CURVA S                           */}
      {/* ================================================================= */}
      {subTabActiva === 'evm' && (
        <PanelEVMProyecto
          bac={bac}
          pv={pv}
          pctTiempo={pctTiempo}
          ev={ev}
          ac={ac}
          cc={cc}
          eac={eac}
          cv={cv}
          sv={sv}
          cpi={cpi}
          spi={spi}
          desfasePromedioTareas={desfasePromedioTareas}
          conteoTareasConDesfase={conteoTareasConDesfase}
          esfuerzoDesviacionProyecto={esfuerzoDesviacionProyecto}
          dictamenPmo={dictamenPmo}
          vac={vac}
          rentabilidad={rentabilidadProyecto}
          ingresosProyecto={ingresosProyecto}
          simboloMoneda={simboloMoneda}
          onNuevoIngreso={() => {
            setIngresoAEditar(null);
            setIsModalIngresoOpen(true);
          }}
          onEditarIngreso={(ing) => {
            setIngresoAEditar(ing);
            setIsModalIngresoOpen(true);
          }}
        />
      )}

      {/* ================================================================= */}
      {/* SUBPESTAÑA 3: MATRIZ TRADE-OFF PERSISTENTE (REQ-PORTAFOLIO-06)    */}
      {/* ================================================================= */}
      {subTabActiva === 'tradeoff' && (
        <PanelTradeOffProyecto
          proyectoId={proyectoActivo.id}
          proyectoCodigo={proyectoActivo.codigo_legado}
        />
      )}

      {/* ================================================================= */}
      {/* SUBPESTAÑA 4: GOBERNANZA, RIESGOS & REVISIÓN SEMANAL 360°         */}
      {/* ================================================================= */}
      {subTabActiva === 'gobernanza' && (
        <div className="space-y-6">
          <div className="portal-surface bg-[#0D1526] p-5 rounded-2xl border border-slate-800/40 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
                <h2 className="text-base font-black text-slate-100">
                  Ficha de Gobernanza, Control & Auditoría
                </h2>
                <span className="text-[10px] bg-sky-950/60 text-sky-300 font-bold px-2 py-0.5 rounded-full border border-sky-800">
                  Supervisión PMO
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Control de revisiones periódicas, radar de riesgos activos y alineamiento estratégico OKR.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                id="btn-iniciar-revision-semanal-360"
                onClick={() => setModalRevisionAbierto(true)}
                className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold flex items-center gap-2 shadow-md shadow-sky-950/50 transition-colors cursor-pointer"
              >
                <ClipboardCheck className="w-4 h-4" strokeWidth={2} />
                <span>Iniciar Revisión Semanal 360°</span>
              </button>
              <button
                type="button"
                onClick={() => void registrarCheckinHoy()}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#040711]/70 hover:bg-slate-800/70 border border-slate-800/70 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-emerald-400" strokeWidth={2} />
                <span>Check-in Rápido Hoy</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="portal-surface bg-[#0D1526] p-5 rounded-2xl space-y-4 border border-slate-800/40">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Parámetros de Auditoría y Ciclo de Vida
              </h3>
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between items-center py-2 border-b border-slate-800/70">
                  <span className="text-slate-400">Última Revisión Registrada:</span>
                  <b className="font-mono tabular-nums text-slate-200">
                    {revDate || 'Sin revisión'}
                  </b>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-slate-800/70 gap-3">
                  <label htmlFor="select-frecuencia-revision" className="text-slate-400">
                    Frecuencia de Control:
                  </label>
                  <select
                    id="select-frecuencia-revision"
                    value={proyectoActivo.frecuencia_revision || 'SEMANAL'}
                    onChange={(e) => void actualizarFrecuenciaRevision(e.target.value)}
                    className="min-h-[34px] rounded-lg bg-[#040711] border border-slate-800/80 px-2.5 text-xs font-semibold text-slate-100 focus:outline-none focus:border-sky-500/60"
                  >
                    <option value="SEMANAL">Semanal</option>
                    <option value="QUINCENAL">Quincenal</option>
                    <option value="MENSUAL">Mensual</option>
                  </select>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-slate-800/70 gap-3">
                  <label htmlFor="select-salud-directa" className="text-slate-400">
                    Estado de Salud:
                  </label>
                  <select
                    id="select-salud-directa"
                    value={normalizarHealthStatusASalud360(proyectoActivo.health_status)}
                    onChange={(e) => void actualizarSaludDirecta(e.target.value as SaludSugerida360)}
                    className="min-h-[34px] rounded-lg bg-[#040711] border border-slate-800/80 px-2.5 text-xs font-bold text-slate-100 focus:outline-none focus:border-sky-500/60"
                  >
                    <option value="VERDE">VERDE · Saludable</option>
                    <option value="AMBAR">ÁMBAR · En Riesgo</option>
                    <option value="ROJO">ROJO · Crítico</option>
                  </select>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-slate-800/70">
                  <span className="text-slate-400">Días sin Revisión:</span>
                  <span
                    className={`font-mono tabular-nums font-bold px-2 py-0.5 rounded border text-[11px] ${
                      diasSinRevision === null
                        ? 'bg-slate-800/80 text-slate-300 border-slate-700'
                        : diasSinRevision <= 7
                          ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                          : diasSinRevision <= 14
                            ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                            : 'bg-rose-500/20 text-rose-400 border-rose-500/30'
                    }`}
                  >
                    {diasSinRevision === null
                      ? 'Sin revisión'
                      : `${diasSinRevision} ${diasSinRevision === 1 ? 'día' : 'días'}`}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-slate-800/70">
                  <span className="text-slate-400">Terceros Involucrados:</span>
                  <span className="text-slate-300 font-medium">
                    {proyectoActivo.terceros_involucrados || 'Sin contratistas asignados'}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2">
                  <span className="text-slate-400">Expediente en Drive:</span>
                  {sanitizarUrlExterna(proyectoActivo.alcance_detallado_url_drive) ? (
                    <a
                      href={sanitizarUrlExterna(proyectoActivo.alcance_detallado_url_drive)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-400 font-bold hover:underline inline-flex items-center gap-1"
                    >
                      <span>Ver Carpeta</span>
                      <ExternalLink className="w-3 h-3" strokeWidth={1.75} />
                    </a>
                  ) : (
                    <span className="text-slate-500 italic">No vinculado</span>
                  )}
                </div>
              </div>
            </div>

            <div className="portal-surface bg-[#0D1526] p-5 rounded-2xl space-y-4 border border-slate-800/40">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Estrategia, Criterios y Último Dictamen
              </h3>
              <div className="space-y-3 text-xs">
                <div className="p-3 bg-[#040711]/70 border border-slate-800/60 rounded-xl space-y-1">
                  <span className="font-bold text-slate-400 uppercase text-[10px] tracking-wider">
                    North Star OKR
                  </span>
                  <p className="text-slate-200 font-medium">
                    {proyectoActivo.north_star_okr || 'No definido.'}
                  </p>
                </div>
                <div className="p-3 bg-[#040711]/70 border border-slate-800/60 rounded-xl space-y-1">
                  <span className="font-bold text-slate-400 uppercase text-[10px] tracking-wider">
                    Definition of Done (DoD) Contractual
                  </span>
                  <p className="text-slate-200 font-medium">
                    {proyectoActivo.criterios_aceptacion_dod || 'Criterios de entrega y calidad verificados.'}
                  </p>
                </div>
                {proyectoActivo.health_motivo && (
                  <div className="p-3 bg-sky-950/25 border border-sky-500/25 rounded-xl space-y-1">
                    <span className="font-bold text-sky-300 uppercase text-[10px] tracking-wider">
                      Última Nota de Revisión ({revDate || 'reciente'})
                    </span>
                    <p className="text-slate-200 leading-relaxed">
                      {proyectoActivo.health_motivo}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RADAR DE RIESGOS E IMPEDIMENTOS (REQ-PORTAFOLIO-06) */}
          <PanelRiesgosProyecto
            proyectoId={proyectoActivo.id}
            proyectoCodigo={proyectoActivo.codigo_legado}
          />

          {/* RED DE PROYECTOS INTERRELACIONADOS (REQ-PORTAFOLIO-07) */}
          <PanelRelacionesProyecto
            proyectoActivo={proyectoActivo}
            todosProyectos={proyectos}
            todasTareas={tareas}
            onSeleccionarOtroProyecto={onSeleccionarOtroProyecto}
          />

          {/* VÍNCULO PROYECTOS <-> METAS DE VIDA (REQ-PORTAFOLIO-08) */}
          <PanelMetasVinculadasProyecto proyectoId={proyectoActivo.id} />
        </div>
      )}

      {/* ================================================================= */}
      {/* SUBPESTAÑA 5: NOTAS Y BITÁCORA DEL PROYECTO (REQ-PORTAFOLIO-08)   */}
      {/* ================================================================= */}
      {subTabActiva === 'notas' && (
        <div className="space-y-4">
          <SeccionNotasVinculadasModal
            codigoEntidad={proyectoActivo.codigo_legado}
            tipoEntidad="PROYECTO"
            tituloEntidad={proyectoActivo.nombre_proyecto || proyectoActivo.codigo_legado}
          />
        </div>
      )}
      </div>

      {/* Modal Canónico de Gasto (Invocado desde WBS) */}
      <ModalGasto
        isOpen={isModalGastoOpen}
        onClose={() => {
          setIsModalGastoOpen(false);
          setHitoPreseleccionadoGasto(undefined);
          setGastoAEditar(null);
        }}
        gastoEditar={gastoAEditar}
        proyectoPreseleccionadoId={proyCod || proyId}
        tareaPreseleccionadaId={hitoPreseleccionadoGasto}
      />

      {/* Modal Canónico de Ingreso (CRUD de Ingresos en 360° — REQ-PORTAFOLIO-04) */}
      <ModalIngreso
        isOpen={isModalIngresoOpen}
        onClose={() => {
          setIsModalIngresoOpen(false);
          setIngresoAEditar(null);
        }}
        ingresoEditar={ingresoAEditar}
        initialProyectoId={proyectoActivo.id}
        initialProyectoCodigo={proyectoActivo.codigo_legado}
      />

      {/* Modal Canónico de TareaFlow (Invocado desde WBS) */}
      <ModalTareaFlow
        isOpen={isModalTareaOpen}
        onClose={() => {
          setIsModalTareaOpen(false);
          setTareaAEditarId(null);
          setHitoPreseleccionadoTarea(null);
        }}
        tareaId={tareaAEditarId}
        initialProyectoCodigo={proyCod || proyId}
        initialHitoCodigo={hitoPreseleccionadoTarea}
      />

      {/* Modal Canónico de Edición de Proyecto */}
      {proyectoActivo && (
        <ModalNuevoProyecto
          abierto={modalEditarAbierto}
          onCerrar={() => setModalEditarAbierto(false)}
          proyectoAEditarId={proyectoActivo.id}
          onProyectoCreado={() => {
            setModalEditarAbierto(false);
            mostrarToastCobalt('Proyecto actualizado con éxito', 'success', 2500);
          }}
        />
      )}

      {/* Modal Canónico de Exportación PDF */}
      {proyectoActivo && (
        <ModalExportarPdf
          abierto={modalPdfAbierto}
          onCerrar={() => setModalPdfAbierto(false)}
          proyectoIdSeleccionado={proyectoActivo.id}
        />
      )}

      {/* Modal Canónico Bento para Nuevo / Editar Hito / Entregable WBS */}
      {proyectoActivo && (
        <ModalNuevoHito
          abierto={modalNuevoHitoAbierto}
          onCerrar={() => {
            setModalNuevoHitoAbierto(false);
            setFaseSeleccionadaParaHito(undefined);
            setHitoAEditar(null);
          }}
          proyectoId={proyectoActivo.id}
          proyectoCodigo={proyectoActivo.codigo_legado}
          faseSugerida={faseSeleccionadaParaHito}
          fasesDisponibles={fasesAgrupadas.map((f) => f.nombre)}
          hitoAEditar={hitoAEditar}
          onHitoCreado={() => {
            setModalNuevoHitoAbierto(false);
            setFaseSeleccionadaParaHito(undefined);
            setHitoAEditar(null);
          }}
        />
      )}

      {/* Modal Canónico Bento Staging Area para Desglose de Tareas con IA */}
      <ModalDesgloseTareasIA
        isOpen={paqueteParaDesgloseIA !== null}
        onClose={() => setPaqueteParaDesgloseIA(null)}
        paquetePadre={paqueteParaDesgloseIA}
        proyecto={proyectoActivo}
        onAprobarTareas={handleAprobarTareasIA}
      />

      {/* Modal Guiado de Revisión Semanal 360° (REQ-PORTAFOLIO-06) */}
      {proyectoActivo && (
        <ModalRevisionSemanal360
          abierto={modalRevisionAbierto}
          onCerrar={() => setModalRevisionAbierto(false)}
          proyecto={proyectoActivo}
          hitosProyecto={hitosProyecto}
          tareasProyecto={tareasProyecto}
          spi={spi}
          cpi={cpi}
          burnPct={burnPct}
          simboloMoneda={simboloMoneda}
          rentabilidad={rentabilidadProyecto}
        />
      )}
    </div>
  );
};
