import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import {
  FolderKanban,
  FileDown,
  Layers,
  Search,
  SearchX,
  FolderPlus,
  Clock,
  Sparkles,
  LayoutGrid,
  Table as TableIcon,
  CalendarRange,
  X,
  User,
  Briefcase,
  TrendingUp,
  Users,
  AlertTriangle,
  Siren,
  HeartPulse,
  Activity,
  SlidersHorizontal,
  RotateCcw,
  Plus,
  Play,
  Pause,
  Archive,
  Calendar,
  DollarSign,
  CheckCircle2,
  XOctagon,
  ArrowUpDown,
  Check
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { GastoRecord, IngresoRecord, ProyectoRecord, TareaRecord } from '../../types';
import {
  normalizeProyecto,
  type CanonicalProyecto
} from '../../utils/entityNormalizer';
import { obtenerSimboloMoneda } from '../../utils/monedaHelpers';
import {
  esIngresoDeProyecto,
  resumirIngresosProyecto,
  calcularRentabilidadProyecto,
  type RentabilidadProyecto
} from '../../utils/finanzasProyectoHelpers';
import { triggerHaptic } from '../../utils/haptics';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { eliminarProyecto } from '../../services/proyectosService';
import { ModalExportarPdf } from '../Modals/ModalExportarPdf';
import { ModalNuevoProyecto } from '../Modals/ModalNuevoProyecto';
import { ModalTareaFlow } from '../Modals/ModalTareaFlow';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { TarjetaProyecto } from '../PMO/TarjetaProyecto';
import { VistaRoadmapPortafolio } from '../PMO/VistaRoadmapPortafolio';
import CountUp from '../CountUp';
import {
  calcularProgresoTemporalLocal,
  parseFechaIsoLocal
} from '../../utils/timeFormatters';

const EMPTY_PROYECTOS: ProyectoRecord[] = [];
const EMPTY_TAREAS: TareaRecord[] = [];
const EMPTY_GASTOS: GastoRecord[] = [];
const EMPTY_INGRESOS: IngresoRecord[] = [];
const EMPTY_TAREAS_RESUMEN: { total: number; completadas: number } = {
  total: 0,
  completadas: 0
};

const TIPOS_CARTERA_CANONICOS = [
  'Hogar / Construcción',
  'Negocio',
  'Salud / Bienestar',
  'Inversiones',
  'Desarrollo Web',
  'Profesional',
  'Marketing',
  'Infraestructura'
] as const;

function calcularProgresoTemporalProyecto(fechaInicio?: string, fechaFin?: string): number {
  return calcularProgresoTemporalLocal(fechaInicio, fechaFin);
}

function leerCampoTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

interface ViewPortafolioProps {
  onSeleccionarProyecto: (proyectoId: string) => void;
  onAbrirEnKanban?: (proyectoCodigo: string) => void;
}

export const ViewPortafolio: React.FC<ViewPortafolioProps> = ({
  onSeleccionarProyecto,
  onAbrirEnKanban
}) => {
  const { programarEliminacion, estaOculto } = useUndoDelete();

  // Estados de Filtros
  const [filtroTipo, setFiltroTipo] = useState<string>('');
  const [filtrosPopoverAbierto, setFiltrosPopoverAbierto] = useState<boolean>(false);
  const filtrosPopoverRef = useRef<HTMLDivElement>(null);
  const [esPantallaMovil, setEsPantallaMovil] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(max-width: 639px)');
    const actualizar = () => setEsPantallaMovil(mql.matches);
    actualizar();
    mql.addEventListener('change', actualizar);
    return () => mql.removeEventListener('change', actualizar);
  }, []);
  const [filtroEstado, setFiltroEstado] = useState<string>('');
  const [filtroSalud, setFiltroSalud] = useState<string>('');
  const [filtroOrden, setFiltroOrden] = useState<string>('avance_desc');
  const [busqueda, setBusqueda] = useState<string>('');
  const [vistaModo, setVistaModo] = useState<'grid' | 'table' | 'roadmap'>('grid');

  // Listener para evento custom global 'pmo:clear-filters' (tecla X) (REQ-UI-UX-16-FEAT)
  useEffect(() => {
    const handleClearFilters = () => {
      setBusqueda('');
      setFiltroTipo('');
      setFiltroEstado('');
      setFiltroSalud('');
      setFiltroOrden('avance_desc');
      setFiltrosPopoverAbierto(false);
    };
    window.addEventListener('pmo:clear-filters', handleClearFilters);
    return () => {
      window.removeEventListener('pmo:clear-filters', handleClearFilters);
    };
  }, []);

  // Cierre LIFO por Escape o clic fuera para el Popover / Bottom Sheet Unificado de Filtros (REQ-PORTAFOLIO-03)
  useEffect(() => {
    if (!filtrosPopoverAbierto) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (esPantallaMovil) return;
      if (
        filtrosPopoverRef.current &&
        !filtrosPopoverRef.current.contains(e.target as Node)
      ) {
        setFiltrosPopoverAbierto(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFiltrosPopoverAbierto(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [filtrosPopoverAbierto, esPantallaMovil]);

  // Estados de modales canónicos
  const [modalPdfAbierto, setModalPdfAbierto] = useState(false);
  const [modalProyectoAbierto, setModalProyectoAbierto] = useState(false);
  const [proyectoAEditarId, setProyectoAEditarId] = useState<string | null>(null);
  const [modalTareaProps, setModalTareaProps] = useState<{
    abierto: boolean;
    proyectoCodigo?: string | null;
    tareaId?: string | null;
  }>({
    abierto: false,
    proyectoCodigo: null,
    tareaId: null
  });
  const [proyectoAEliminar, setProyectoAEliminar] = useState<CanonicalProyecto | null>(null);

  // Consulta reactiva consolidada Dexie (1 único useLiveQuery con Promise.all síncrono)
  const datosPortafolioLive = useLiveQuery(
    async () => {
      const [proyectosArr, tareasArr, gastosArr, ingresosArr] = await Promise.all([
        db.proyectos.toArray(),
        db.tareas.toArray(),
        db.gastos.toArray(),
        db.ingresos.toArray()
      ]);
      return { proyectosArr, tareasArr, gastosArr, ingresosArr };
    },
    []
  );
  const rawProyectosLive = datosPortafolioLive?.proyectosArr ?? EMPTY_PROYECTOS;
  const rawTareasLive = datosPortafolioLive?.tareasArr ?? EMPTY_TAREAS;
  const rawGastosLive = datosPortafolioLive?.gastosArr ?? EMPTY_GASTOS;
  const rawIngresosLive = datosPortafolioLive?.ingresosArr ?? EMPTY_INGRESOS;

  const rawProyectos = useMemo(
    () =>
      rawProyectosLive.filter(
        (p: ProyectoRecord) => !estaOculto(p.id) && !estaOculto(p.codigo_legado)
      ),
    [rawProyectosLive, estaOculto]
  );
  const rawTareas = useMemo(
    () =>
      rawTareasLive.filter((t: TareaRecord) => {
        if (estaOculto(t.id) || estaOculto(t.codigo_legado)) return false;
        if (t.estado_tarea === '05_Archivado' || t.archivado === true) return false;
        const idProyLeg = leerCampoTextoExtra(t, 'ID_Proyecto');
        const pid = String(
          t.proyecto_codigo ||
            leerCampoTextoExtra(t, 'id_proyecto') ||
            (idProyLeg.startsWith('PRO-') ? idProyLeg : '')
        ).trim();
        const proyUuid = String(t.proyecto_id || '').trim();
        if (pid && estaOculto(pid)) return false;
        if (proyUuid && estaOculto(proyUuid)) return false;
        return true;
      }),
    [rawTareasLive, estaOculto]
  );
  const rawGastos = useMemo(
    () =>
      rawGastosLive.filter(
        (g: GastoRecord) => !estaOculto(g.id) && !estaOculto(g.codigo_legado)
      ),
    [rawGastosLive, estaOculto]
  );
  const rawIngresos = useMemo(
    () =>
      rawIngresosLive.filter(
        (i: IngresoRecord) => !estaOculto(i.id) && !estaOculto(i.codigo_legado)
      ),
    [rawIngresosLive, estaOculto]
  );

  const proyectosBase: CanonicalProyecto[] = useMemo(() => {
    return rawProyectos.map(normalizeProyecto);
  }, [rawProyectos]);

  // Indexación O(1) de tareas por proyecto
  const tareasPorProyecto = useMemo(() => {
    const map = new Map<string, TareaRecord[]>();
    rawTareas.forEach((t: TareaRecord) => {
      const idProyLeg = leerCampoTextoExtra(t, 'ID_Proyecto');
      const pid = String(
        t.proyecto_codigo ||
          leerCampoTextoExtra(t, 'id_proyecto') ||
          (idProyLeg.startsWith('PRO-') ? idProyLeg : '')
      ).trim();
      if (pid) {
        if (!map.has(pid)) map.set(pid, []);
        map.get(pid)!.push(t);
      }
      const proyUuid = String(t.proyecto_id || '').trim();
      if (proyUuid && proyUuid !== pid) {
        if (!map.has(proyUuid)) map.set(proyUuid, []);
        map.get(proyUuid)!.push(t);
      }
    });
    return map;
  }, [rawTareas]);

  // Resumen O(1) de tareas (total y completadas) por proyecto
  const resumenTareasPorProyecto = useMemo(() => {
    const mapa = new Map<string, { total: number; completadas: number }>();
    tareasPorProyecto.forEach((tareas, key) => {
      const total = tareas.length;
      const completadas = tareas.filter((t: TareaRecord) => {
        const st = String(leerCampoTextoExtra(t, 'Estado_Tarea') || t.estado_tarea || '').toLowerCase();
        return st.includes('04_') || st.includes('completad');
      }).length;
      mapa.set(key, { total, completadas });
    });
    return mapa;
  }, [tareasPorProyecto]);

  // Costo ejecutado dinámico O(N) desde db.gastos cruzado con proyecto y tareas del proyecto (Verdad Única)
  const costoRealPorProyecto = useMemo(() => {
    const claveAProyectoId = new Map<string, string>();
    proyectosBase.forEach((p) => {
      if (p.id) claveAProyectoId.set(p.id.trim().toUpperCase(), p.id);
      if (p.codigo_legado) claveAProyectoId.set(p.codigo_legado.trim().toUpperCase(), p.id);
    });

    const tareaAProyectoId = new Map<string, string>();
    rawTareas.forEach((t) => {
      const idProyLeg = leerCampoTextoExtra(t, 'ID_Proyecto');
      const pid = String(
        t.proyecto_codigo ||
          leerCampoTextoExtra(t, 'id_proyecto') ||
          (idProyLeg.startsWith('PRO-') ? idProyLeg : '') ||
          t.proyecto_id ||
          ''
      )
        .trim()
        .toUpperCase();
      const proyIdResuelto = pid ? claveAProyectoId.get(pid) : undefined;
      if (proyIdResuelto) {
        if (t.id) tareaAProyectoId.set(t.id.trim().toUpperCase(), proyIdResuelto);
        if (t.codigo_legado) tareaAProyectoId.set(t.codigo_legado.trim().toUpperCase(), proyIdResuelto);
      }
    });

    const totales = new Map<string, number>();
    rawGastos.forEach((g) => {
      const monto = Number(g.monto_pen ?? g.Monto_PEN ?? g.monto_original ?? 0) || 0;
      if (monto <= 0) return;

      const idP = String(g.id_proyecto || g.ID_Proyecto || g.proyecto_id || '').trim().toUpperCase();
      const idOrig = String(g.id_origen_vinculado || '').trim().toUpperCase();
      const idTar = String(g.id_tarea || g.ID_Tarea || g.tarea_id || '').trim().toUpperCase();

      const proyIdDestino =
        (idP ? claveAProyectoId.get(idP) : undefined) ||
        (idOrig ? claveAProyectoId.get(idOrig) : undefined) ||
        (idTar ? tareaAProyectoId.get(idTar) : undefined) ||
        (idOrig ? tareaAProyectoId.get(idOrig) : undefined);

      if (proyIdDestino) {
        totales.set(proyIdDestino, Number(((totales.get(proyIdDestino) || 0) + monto).toFixed(2)));
      }
    });

    return totales;
  }, [proyectosBase, rawTareas, rawGastos]);

  // Verdad Única: proyectos enriquecidos con avance dinámico (tareas) y costo real dinámico (gastos)
  const proyectos: CanonicalProyecto[] = useMemo(() => {
    return proyectosBase.map((p) => {
      const res =
        resumenTareasPorProyecto.get(p.codigo_legado) ||
        resumenTareasPorProyecto.get(p.id) ||
        { total: 0, completadas: 0 };
      const avanceDinamico =
        res.total > 0 ? Math.round((res.completadas / res.total) * 100) : p.avance_pct || 0;
      const costoDinamico = costoRealPorProyecto.get(p.id);
      const costoFinal = costoDinamico !== undefined ? costoDinamico : p.costo_real || 0;

      return {
        ...p,
        avance_pct: avanceDinamico,
        costo_real: costoFinal
      };
    });
  }, [proyectosBase, resumenTareasPorProyecto, costoRealPorProyecto]);

  // Rentabilidad (Ingresos cobrados, Balance Neto y ROI) por proyecto (REQ-PORTAFOLIO-04)
  const rentabilidadPorProyecto = useMemo(() => {
    const mapa = new Map<string, RentabilidadProyecto>();
    if (rawIngresos.length === 0) return mapa;
    proyectos.forEach((p) => {
      const ingresosProy = rawIngresos.filter((ing) =>
        esIngresoDeProyecto(ing, p.id, p.codigo_legado)
      );
      if (ingresosProy.length === 0) return;
      const { ingresosCobrados, ingresosPendientes } = resumirIngresosProyecto(ingresosProy);
      mapa.set(
        p.id,
        calcularRentabilidadProyecto({
          ac: p.costo_real || 0,
          ingresosCobrados,
          ingresosPendientes
        })
      );
    });
    return mapa;
  }, [proyectos, rawIngresos]);

  // Cálculos de KPIs Ejecutivos Consolidados (O(N))
  const {
    totalProyectos,
    proyEjecucion,
    proyPlan,
    proyBacklog,
    proyPausa,
    proyCerrados,
    promReal,
    promMeta,
    sumaBAC,
    sumaAC,
    countRango,
    countRiesgo,
    countBloqueado,
    pctBurn,
    saldoRestante,
    countsPorTipo,
    tiposCarteraDisponibles
  } = useMemo(() => {
    const total = proyectos.length;
    let ejec = 0, plan = 0, back = 0, pausa = 0, cerr = 0;
    let sReal = 0, sMeta = 0, bac = 0, ac = 0;
    let cRango = 0, cRiesgo = 0, cBloq = 0;
    const tiposMap: Record<string, number> = {};
    TIPOS_CARTERA_CANONICOS.forEach((t) => {
      tiposMap[t] = 0;
    });
    const tiposExtraSet = new Set<string>();

    proyectos.forEach((p) => {
      const st = String(p.estado || '');
      if (st.includes('03_En_Ejecucion') || st.includes('Ejecucion')) ejec++;
      else if (st.includes('02_Planificado') || st.includes('Planificado')) plan++;
      else if (st.includes('01_Backlog') || st.includes('Backlog')) back++;
      else if (st.includes('04_En_Pausa') || st.includes('Pausa')) pausa++;
      else if (st.includes('06_Cerrado') || st.includes('Cerrado') || st.includes('04_Cerrado')) cerr++;

      sReal += p.avance_pct || 0;
      sMeta += calcularProgresoTemporalProyecto(p.fecha_inicio, p.fecha_fin);

      bac += p.presupuesto || 0;
      ac += p.costo_real || 0;

      const h = String(p.health_status || '').toLowerCase();
      if (h.includes('bloqueado') || h.includes('crítico') || h.includes('critico')) cBloq++;
      else if (h.includes('riesgo') || h.includes('alerta')) cRiesgo++;
      else cRango++;

      const tipo = String(p.tipo_iniciativa || '').trim();
      if (tipo) {
        if (tiposMap[tipo] === undefined) {
          tiposMap[tipo] = 0;
          tiposExtraSet.add(tipo);
        }
        tiposMap[tipo]++;
      }
    });

    const pReal = total > 0 ? Math.round(sReal / total) : 0;
    const pMeta = total > 0 ? Math.round(sMeta / total) : 0;
    const burn = bac > 0 ? Math.round((ac / bac) * 100) : 0;
    const saldo = Math.max(0, bac - ac);
    const listaTipos = [
      ...TIPOS_CARTERA_CANONICOS,
      ...Array.from(tiposExtraSet).sort((a, b) => a.localeCompare(b))
    ];

    return {
      totalProyectos: total,
      proyEjecucion: ejec,
      proyPlan: plan,
      proyBacklog: back,
      proyPausa: pausa,
      proyCerrados: cerr,
      promReal: pReal,
      promMeta: pMeta,
      sumaBAC: bac,
      sumaAC: ac,
      countRango: cRango,
      countRiesgo: cRiesgo,
      countBloqueado: cBloq,
      pctBurn: burn,
      saldoRestante: saldo,
      countsPorTipo: tiposMap,
      tiposCarteraDisponibles: listaTipos
    };
  }, [proyectos]);

  // Filtrado y Ordenamiento Reactivo
  const proyectosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();

    const filtrados = proyectos.filter((p) => {
      if (filtroTipo && p.tipo_iniciativa !== filtroTipo) return false;
      if (filtroEstado && !String(p.estado || '').includes(filtroEstado)) return false;
      if (filtroSalud) {
        const h = String(p.health_status || '').toLowerCase();
        if (filtroSalud === 'En Rango' && !h.includes('rango') && !h.includes('saludable')) return false;
        if (filtroSalud === 'En Riesgo' && !h.includes('riesgo') && !h.includes('alerta')) return false;
        if (filtroSalud === 'Bloqueado' && !h.includes('bloqueado') && !h.includes('crítico') && !h.includes('critico')) return false;
      }
      if (q) {
        const nom = String(p.nombre || '').toLowerCase();
        const cod = String(p.codigo_legado || '').toLowerCase();
        const okr = String(p.north_star_okr || '').toLowerCase();
        const lid = String(
          leerCampoTextoExtra(p, 'lider') ||
            leerCampoTextoExtra(p, 'lider_proyecto') ||
            leerCampoTextoExtra(p.raw, 'lider_proyecto')
        ).toLowerCase();
        if (!nom.includes(q) && !cod.includes(q) && !okr.includes(q) && !lid.includes(q)) return false;
      }
      return true;
    });

    // Ordenamiento
    filtrados.sort((a, b) => {
      const avA = a.avance_pct || 0;
      const avB = b.avance_pct || 0;
      const bacA = a.presupuesto || 0;
      const bacB = b.presupuesto || 0;
      const acA = a.costo_real || 0;
      const acB = b.costo_real || 0;

      if (filtroOrden === 'avance_desc') return avB - avA;
      if (filtroOrden === 'avance_asc') return avA - avB;
      if (filtroOrden === 'presupuesto_desc') return bacB - bacA;
      if (filtroOrden === 'gasto_desc') return acB - acA;
      if (filtroOrden === 'fecha_asc') {
        const fA = parseFechaIsoLocal(a.fecha_fin) || 9999999999999;
        const fB = parseFechaIsoLocal(b.fecha_fin) || 9999999999999;
        return fA - fB;
      }
      if (filtroOrden === 'nombre_asc') {
        return (a.nombre || '').localeCompare(b.nombre || '');
      }
      return 0;
    });

    return filtrados;
  }, [proyectos, filtroTipo, filtroEstado, filtroSalud, filtroOrden, busqueda]);

  const hayFiltrosActivos = busqueda !== '' || filtroTipo !== '' || filtroEstado !== '' || filtroSalud !== '' || filtroOrden !== 'avance_desc';
  const filtrosSecundariosActivosCount = [
    Boolean(filtroTipo),
    Boolean(filtroEstado),
    Boolean(filtroSalud),
    filtroOrden !== 'avance_desc'
  ].filter(Boolean).length;

  const limpiarFiltros = () => {
    setBusqueda('');
    setFiltroTipo('');
    setFiltroEstado('');
    setFiltroSalud('');
    setFiltroOrden('avance_desc');
  };

  const handleAñadirTarea = useCallback((codigo: string) => {
    setModalTareaProps({ abierto: true, proyectoCodigo: codigo });
  }, []);

  const handleEditarProyecto = useCallback((id: string) => {
    setProyectoAEditarId(id);
    setModalProyectoAbierto(true);
  }, []);

  const handleEliminarProyecto = useCallback((p: CanonicalProyecto) => {
    setProyectoAEliminar(p);
  }, []);

  const ejecutarEliminacionCascada = (p: CanonicalProyecto) => {
    const targetId = p.id;
    const codLegado = p.codigo_legado || p.id;
    const etiqueta = p.nombre || codLegado;

    programarEliminacion({
      tabla: 'proyectos',
      id: targetId,
      idsSecundarios: codLegado && codLegado !== targetId ? [codLegado] : undefined,
      etiqueta: `Proyecto: ${etiqueta}`,
      tipo: 'PROYECTO',
      commit: async () => {
        await eliminarProyecto(targetId, codLegado);
      }
    });
    setProyectoAEliminar(null);
  };

  return (
    <div
      id="vista-portafolio-wrapper"
      className="flex-1 flex flex-col h-full w-full overflow-hidden bg-[#040711] text-slate-100 transition-colors duration-200"
    >
      {/* TOOLBAR EJECUTIVA UNIFICADA DEL PORTAFOLIO (PARIDAD VIEWCALENDARIO / VIEWKANBAN - REQ-UX-PORTAFOLIO-01) */}
      <header className="shrink-0 overflow-visible relative z-30 bg-[#040711] border-b border-white/[0.06]">
        <div
          role="toolbar"
          aria-label="Barra de herramientas del portafolio"
          className="min-h-[44px] sm:h-12 px-3 sm:px-5 py-1.5 sm:py-0 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 overflow-visible relative"
        >
          {/* Zona Izquierda: Título + Contador Reactivo */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <FolderKanban className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-100 truncate">
              Portafolio
            </h2>
            <span
              className={`font-mono tabular-nums text-[10px] font-medium px-1.5 py-0.5 rounded leading-none shrink-0 ${
                hayFiltrosActivos
                  ? 'bg-amber-500/10 text-amber-300 border border-amber-400/25'
                  : 'bg-white/[0.05] text-slate-400'
              }`}
              title={
                hayFiltrosActivos
                  ? `Mostrando ${proyectosFiltrados.length} de ${totalProyectos} iniciativas`
                  : `${totalProyectos} iniciativas registradas`
              }
            >
              {hayFiltrosActivos ? `${proyectosFiltrados.length}/${totalProyectos}` : totalProyectos}
            </span>
          </div>

          {/* Zona Derecha: Buscador Ghost | Vista | Filtros Unificados | Reset | PDF | + Nuevo Proyecto */}
          <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end min-w-0">
            {/* 1. Buscador Compacto Ghost (táctil min-h-44px en móvil, h-7 en sm+) */}
            <div className="relative flex-1 sm:flex-initial sm:w-44 lg:w-56 min-w-[120px] flex items-center bg-white/[0.03] border border-white/[0.07] focus-within:border-sky-500/40 rounded-lg min-h-[44px] sm:min-h-0 sm:h-7 transition-colors">
              <Search
                className="w-3.5 h-3.5 text-slate-500 absolute left-2 pointer-events-none shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar proyecto, ID, OKR..."
                className="w-full h-full bg-transparent text-slate-200 placeholder-slate-500 text-xs pl-7 pr-6 outline-none"
              />
              {busqueda && (
                <button
                  type="button"
                  onClick={() => setBusqueda('')}
                  className="h-5 w-5 rounded flex items-center justify-center absolute right-1 text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition cursor-pointer"
                  aria-label="Limpiar búsqueda"
                  title="Limpiar búsqueda"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            </div>

            <span
              role="separator"
              aria-orientation="vertical"
              className="hidden sm:block w-px h-4 bg-white/[0.08] mx-0.5 shrink-0"
            />

            {/* 2. Selector de Vista Compacto Estilo Linear (Tarjetas / Tabla) */}
            <div
              role="group"
              aria-label="Modo de vista del portafolio"
              className="min-h-[44px] sm:min-h-0 sm:h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setVistaModo('grid');
                }}
                aria-pressed={vistaModo === 'grid'}
                title="Vista Tarjetas"
                className={`relative min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-6 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  vistaModo === 'grid' ? 'text-slate-100' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                {vistaModo === 'grid' && (
                  <motion.span
                    layoutId="portafolio-vista-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 rounded-md bg-white/[0.09] shadow-sm"
                  />
                )}
                <LayoutGrid className="relative z-10 w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="relative z-10 hidden lg:inline">Tarjetas</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setVistaModo('table');
                }}
                aria-pressed={vistaModo === 'table'}
                title="Vista Tabla Ejecutiva"
                className={`relative min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 sm:h-6 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  vistaModo === 'table' ? 'text-slate-100' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                {vistaModo === 'table' && (
                  <motion.span
                    layoutId="portafolio-vista-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 rounded-md bg-white/[0.09] shadow-sm"
                  />
                )}
                <TableIcon className="relative z-10 w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="relative z-10 hidden lg:inline">Tabla</span>
              </button>
              <button
                type="button"
                id="btn-vista-roadmap-portafolio"
                onClick={() => {
                  triggerHaptic('selection');
                  setVistaModo('roadmap');
                }}
                aria-pressed={vistaModo === 'roadmap'}
                title="Mapa Temporal / Roadmap Multi-Proyecto"
                className={`relative min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:h-6 px-2 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  vistaModo === 'roadmap' ? 'text-sky-300' : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                }`}
              >
                {vistaModo === 'roadmap' && (
                  <motion.span
                    layoutId="portafolio-vista-pill"
                    transition={SPRING_IOS_TIGHT}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 rounded-md bg-white/[0.09] shadow-sm"
                  />
                )}
                <CalendarRange className="relative z-10 w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span className="relative z-10 hidden lg:inline">Roadmap</span>
              </button>
            </div>

            {/* 3. Popover / Bottom Sheet Unificado de Filtros (Cartera, Estado, Salud y Ordenamiento) */}
            <div ref={filtrosPopoverRef} className="relative shrink-0">
              <button
                type="button"
                id="btn-filtros-portafolio"
                onClick={() => {
                  triggerHaptic('light');
                  setFiltrosPopoverAbierto((prev) => !prev);
                }}
                aria-expanded={filtrosPopoverAbierto}
                aria-label="Filtros y ordenamiento del portafolio"
                title="Filtros (Cartera, Estado, Salud y Orden)"
                className={`min-h-[44px] sm:min-h-0 sm:h-7 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  filtrosSecundariosActivosCount > 0 ? 'px-2.5 sm:px-2' : 'min-w-[44px] sm:min-w-0 sm:w-7'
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

              {filtrosPopoverAbierto && (() => {
                const panelFiltros = (
                  <div
                    id="popover-filtros-unificados-portafolio"
                    role="dialog"
                    aria-modal={esPantallaMovil ? 'true' : undefined}
                    aria-label="Filtros del portafolio"
                    onClick={(e) => e.stopPropagation()}
                    className={
                      esPantallaMovil
                        ? 'motion-ios-sheet w-full bg-[#0D1526] border-t border-slate-800/60 rounded-t-2xl max-h-[85dvh] overflow-y-auto p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] text-slate-200 select-none shadow-cobalt-3'
                        : 'motion-ios-popover absolute right-0 top-full mt-1.5 z-[9990] w-[356px] max-w-[calc(100vw-24px)] bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] rounded-xl shadow-cobalt-3 shadow-black/50 p-3.5 text-slate-200 select-none'
                    }
                  >
                    {esPantallaMovil && (
                      <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto mb-3" aria-hidden="true" />
                    )}
                    {/* Cabecera Popover */}
                    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-white/[0.06]">
                      <div className="flex items-center gap-2 min-w-0">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                        <span className="text-xs font-semibold text-slate-100">Filtros y Orden</span>
                        <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 leading-none">
                          {proyectosFiltrados.length}/{totalProyectos}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {hayFiltrosActivos && (
                          <button
                            type="button"
                            onClick={limpiarFiltros}
                            className="min-h-[36px] sm:min-h-0 sm:h-6 px-2.5 sm:px-2 rounded-md text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1 transition cursor-pointer"
                            title="Limpiar todos los filtros (Atajo: X)"
                          >
                            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Limpiar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setFiltrosPopoverAbierto(false)}
                          className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:h-6 sm:w-6 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] flex items-center justify-center transition cursor-pointer"
                          aria-label="Cerrar filtros"
                          title="Cerrar (Esc)"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                  <div className="space-y-3 max-h-[68vh] overflow-y-auto custom-scrollbar pr-0.5">
                    {/* 1. Cartera / Categoría */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <FolderKanban className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Cartera</span>
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {[
                          {
                            key: '',
                            label: 'Todos',
                            count: totalProyectos,
                            icon: <Layers className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          },
                          ...tiposCarteraDisponibles.map((tipo) => ({
                            key: tipo,
                            label: tipo,
                            count: countsPorTipo[tipo] || 0,
                            icon:
                              tipo === 'Personal' ? (
                                <User className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              ) : tipo === 'Social' ? (
                                <Users className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              ) : tipo === 'Inversiones' ? (
                                <TrendingUp className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              ) : tipo === 'Profesional' || tipo === 'Negocio' ? (
                                <Briefcase className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              ) : (
                                <FolderKanban className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                              )
                          }))
                        ].map((item) => (
                          <button
                            key={item.key || 'all'}
                            type="button"
                            onClick={() => setFiltroTipo(item.key)}
                            className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer border ${
                              filtroTipo === item.key
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            {item.icon}
                            <span>{item.label}</span>
                            <span className="font-mono tabular-nums text-[10px] opacity-75">
                              {item.count}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 2. Estado */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Estado</span>
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {[
                          { key: '', label: 'Todos', icon: <Layers className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: '03_En_Ejecucion', label: 'En Curso', icon: <Play className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: '02_Planificado', label: 'Planif.', icon: <Calendar className="w-3.5 h-3.5 text-blue-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: '01_Backlog', label: 'Backlog', icon: <Archive className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: '04_En_Pausa', label: 'Pausa', icon: <Pause className="w-3.5 h-3.5 text-amber-300 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: '06_Cerrado', label: 'Cerrado', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> }
                        ].map((est) => (
                          <button
                            key={est.key || 'all-st'}
                            type="button"
                            onClick={() => {
                              triggerHaptic('selection');
                              setFiltroEstado(est.key);
                            }}
                            className={`relative h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer border ${
                              filtroEstado === est.key
                                ? 'text-sky-300 border-transparent'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            {filtroEstado === est.key && (
                              <motion.span
                                layoutId="portafolio-filtro-pill"
                                transition={SPRING_IOS_TIGHT}
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 z-0 rounded-lg bg-sky-500/15 border border-sky-500/30"
                              />
                            )}
                            <span className="relative z-10 inline-flex items-center gap-1.5">
                              {est.icon}
                              <span>{est.label}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 3. Salud del Portafolio */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Salud</span>
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {[
                          { key: '', label: 'Todas', icon: <Activity className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'En Rango', label: 'Saludable', icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'En Riesgo', label: 'En Riesgo', icon: <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'Bloqueado', label: 'Crítico', icon: <XOctagon className="w-3.5 h-3.5 text-rose-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> }
                        ].map((s) => (
                          <button
                            key={s.key || 'all-h'}
                            type="button"
                            onClick={() => setFiltroSalud(s.key)}
                            className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition cursor-pointer border ${
                              filtroSalud === s.key
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            {s.icon}
                            <span>{s.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 4. Ordenamiento */}
                    <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <ArrowUpDown className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Ordenar por</span>
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {[
                          { key: 'avance_desc', label: 'Mayor Avance', icon: <TrendingUp className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'avance_asc', label: 'Menor Avance', icon: <TrendingUp className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'fecha_asc', label: 'Fecha Fin', icon: <Calendar className="w-3.5 h-3.5 text-amber-300 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'presupuesto_desc', label: 'Presupuesto', icon: <DollarSign className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'gasto_desc', label: 'Gasto AC', icon: <DollarSign className="w-3.5 h-3.5 text-rose-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> },
                          { key: 'nombre_asc', label: 'Nombre (A-Z)', icon: <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" /> }
                        ].map((ord) => (
                          <button
                            key={ord.key}
                            type="button"
                            onClick={() => setFiltroOrden(ord.key)}
                            className={`h-7 px-2 rounded-lg text-[11px] font-medium flex items-center justify-between gap-1.5 transition cursor-pointer border ${
                              filtroOrden === ord.key
                                ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {ord.icon}
                              <span className="truncate">{ord.label}</span>
                            </span>
                            {filtroOrden === ord.key && (
                              <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
                );

                if (esPantallaMovil && typeof document !== 'undefined') {
                  return createPortal(
                    <div
                      onClick={(e) => {
                        if (e.target === e.currentTarget) setFiltrosPopoverAbierto(false);
                      }}
                      className="fixed inset-0 z-[9995] bg-slate-950/75 backdrop-blur-sm flex items-end justify-center"
                    >
                      {panelFiltros}
                    </div>,
                    document.body
                  );
                }
                return panelFiltros;
              })()}
            </div>

            {/* 4. Reset Rápido cuando hay filtros activos */}
            {hayFiltrosActivos && (
              <button
                type="button"
                onClick={limpiarFiltros}
                className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7 rounded-lg text-slate-400 hover:text-rose-300 bg-transparent hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
                title="Restablecer filtros (Atajo: X)"
                aria-label="Restablecer todos los filtros"
              >
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}

            {/* 5. Exportar PDF (Control Ghost Discreto) */}
            <button
              type="button"
              onClick={() => setModalPdfAbierto(true)}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 px-2 rounded-lg text-slate-400 hover:text-slate-100 bg-transparent hover:bg-white/[0.06] text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Compilar y Descargar Ficha Ejecutiva en PDF"
              aria-label="Exportar PDF"
            >
              <FileDown className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden xl:inline">PDF</span>
            </button>

            <span
              role="separator"
              aria-orientation="vertical"
              className="w-px h-4 bg-white/[0.08] mx-0.5 shrink-0"
            />

            {/* 6. Acción Primaria Única (+ Nuevo Proyecto en Cobalt) */}
            <button
              type="button"
              onClick={() => {
                setProyectoAEditarId(null);
                setModalProyectoAbierto(true);
              }}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-7 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              title="Crear Nuevo Proyecto Estratégico"
              aria-label="Nuevo Proyecto"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Nuevo</span>
              <span className="hidden lg:inline">Proyecto</span>
            </button>
          </div>
        </div>
      </header>

      {/* CUERPO SCROLLABLE DEL PORTAFOLIO (KPIs, Distribución, Tarjetas / Tabla) */}
      <div className="flex-1 overflow-y-auto overscroll-contain p-3 md:p-5 lg:p-6 pb-24 md:pb-8 custom-scrollbar space-y-4 md:space-y-5">

      {/* SECCIÓN 1: KPI CARDS EJECUTIVAS — CARRUSEL SNAP MÓVIL SIN PÉRDIDA DE CONTEXTO + GRID DESKTOP (REQ-PORTAFOLIO-03) */}
      <div className="flex overflow-x-auto snap-x snap-mandatory gap-2.5 pb-1 -mx-1 px-1 sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-4 sm:overflow-visible scrollbar-none">
        {/* KPI 1: TOTAL PROYECTOS & FASES */}
        <div className="min-w-[228px] sm:min-w-0 shrink-0 snap-start bg-slate-900/60 p-3 sm:p-4 rounded-xl border border-white/[0.08] hover:border-sky-400/25 flex flex-col justify-between relative overflow-hidden group transition-colors duration-200">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wide truncate leading-none">
              Iniciativas
            </span>
            <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-sky-500/10 border border-sky-400/20 text-sky-400 flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-2 sm:my-2.5 flex items-baseline gap-2">
            <div className="text-2xl sm:text-3xl font-bold text-slate-100 font-mono tabular-nums tracking-tight leading-none" id="kpi-total-proyectos">
              <CountUp
                to={totalProyectos}
                duration={1.2}
                trigger="load"
                className="font-mono font-bold tabular-nums"
              />
            </div>
            <span className="text-[11px] font-medium text-slate-400 font-mono tabular-nums" id="kpi-sub-total-proyectos">
              {proyEjecucion + proyPlan} act.
            </span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-white/[0.06] text-[10px] font-medium text-slate-400 font-mono tabular-nums">
            <span className="text-emerald-300 font-semibold" id="kpi-proy-ejecucion">{proyEjecucion} ejec.</span>
            <span className="text-slate-600">•</span>
            <span className="text-sky-300 font-semibold" id="kpi-proy-plan">{proyPlan} plan.</span>
            <span className="text-slate-600">•</span>
            <span className="text-slate-400 font-semibold" id="kpi-proy-cerrados">{proyCerrados} cerrados</span>
          </div>
        </div>

        {/* KPI 2: AVANCE GLOBAL PONDERADO */}
        <div className="min-w-[228px] sm:min-w-0 shrink-0 snap-start bg-slate-900/60 p-3 sm:p-4 rounded-xl border border-white/[0.08] hover:border-sky-400/25 flex flex-col justify-between relative overflow-hidden group transition-colors duration-200">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wide truncate leading-none">
              Avance Global
            </span>
            <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/10 border border-emerald-400/20 text-emerald-400 flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-2 sm:my-2.5 flex items-baseline justify-between gap-1">
            <div className="text-2xl sm:text-3xl font-bold text-sky-300 font-mono tabular-nums tracking-tight leading-none" id="kpi-avance-promedio">
              <CountUp
                to={promReal}
                duration={1.2}
                trigger="load"
                suffix="%"
                className="font-mono font-bold tabular-nums"
              />
            </div>
            <span className="text-[11px] font-medium text-slate-400 font-mono tabular-nums" id="kpi-avance-meta">
              Cronog. {promMeta}% t
            </span>
          </div>
          <div className="space-y-1 pt-2 border-t border-white/[0.06]">
            <div className="w-full bg-white/[0.07] h-1.5 rounded-full overflow-hidden relative">
              <div
                id="kpi-avance-meta-bar"
                className="bg-sky-400/20 h-full rounded-full absolute left-0 top-0 transition-[width] duration-500 ease-out"
                style={{ width: `${promMeta}%` }}
              />
              <div
                id="kpi-avance-real-bar"
                className="bg-sky-400 h-full rounded-full absolute left-0 top-0 transition-[width] duration-500 ease-out"
                style={{ width: `${promReal}%` }}
              />
            </div>
          </div>
        </div>

        {/* KPI 3: CONSUMO PRESUPUESTARIO (BURN RATE) */}
        <div className="min-w-[244px] sm:min-w-0 shrink-0 snap-start bg-slate-900/60 p-3 sm:p-4 rounded-xl border border-white/[0.08] hover:border-sky-400/25 flex flex-col justify-between relative overflow-hidden group transition-colors duration-200">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wide truncate leading-none">
              Presupuesto
            </span>
            <span className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-amber-500/10 border border-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
              <Clock className="w-3.5 h-3.5" strokeWidth={1.75} />
            </span>
          </div>
          <div className="my-2 sm:my-2.5 min-w-0">
            <div className="text-lg sm:text-2xl font-bold text-slate-100 font-mono tabular-nums tracking-tight truncate leading-none" id="kpi-gasto-total">
              <CountUp
                to={sumaAC}
                duration={1.2}
                trigger="load"
                decimals={2}
                separator=","
                prefix="PEN "
                className="font-mono font-bold tabular-nums"
              />
            </div>
            <div className="flex text-[11px] text-slate-400 items-center gap-1.5 font-mono tabular-nums mt-1 flex-wrap">
              <span>de</span>
              <b className="text-slate-300 font-medium" id="kpi-presupuesto-total">
                PEN {sumaBAC.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </b>
              <span
                id="kpi-presupuesto-pct"
                className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border font-mono tabular-nums ${
                  pctBurn > 100
                    ? 'bg-rose-500/10 text-rose-300 border-rose-400/25'
                    : pctBurn > 85
                    ? 'bg-amber-500/10 text-amber-200 border-amber-400/25'
                    : 'bg-emerald-500/10 text-emerald-300 border-emerald-400/20'
                }`}
              >
                {pctBurn}%
              </span>
            </div>
          </div>
          <div className="flex justify-between items-center pt-2 border-t border-white/[0.06] text-[10px] font-mono tabular-nums text-slate-400">
            <span>Saldo restante</span>
            <b className="text-emerald-300 font-semibold" id="kpi-saldo-restante">
              PEN {saldoRestante.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </b>
          </div>
        </div>

        {/* KPI 4: SALUD & RIESGOS DEL PORTAFOLIO */}
        <div className="min-w-[228px] sm:min-w-0 shrink-0 snap-start bg-slate-900/60 p-3 sm:p-4 rounded-xl border border-white/[0.08] hover:border-sky-400/25 flex flex-col justify-between relative overflow-hidden group transition-colors duration-200">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-medium text-slate-400 tracking-wide truncate leading-none">
              Salud
            </span>
            <div id="kpi-health-icon" className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-xs font-bold relative shrink-0">
              {countBloqueado > 0 ? (
                <div className="relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-rose-500/10 border border-rose-400/30">
                  <span className="animate-ping absolute inline-flex h-3 w-3 rounded-full bg-rose-400 opacity-50" />
                  <Siren className="w-3.5 h-3.5 text-rose-400 relative z-10" strokeWidth={1.75} />
                </div>
              ) : countRiesgo > 0 ? (
                <div className="relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-amber-500/10 border border-amber-400/25">
                  <HeartPulse className="w-3.5 h-3.5 text-amber-300 relative z-10" strokeWidth={1.75} />
                </div>
              ) : (
                <div className="relative flex items-center justify-center w-6 h-6 sm:w-7 sm:h-7 rounded-lg bg-emerald-500/10 border border-emerald-400/20">
                  <Activity className="w-3.5 h-3.5 text-emerald-400 relative z-10" strokeWidth={1.75} />
                </div>
              )}
            </div>
          </div>
          <div className="my-2 sm:my-2.5">
            <div className="text-lg sm:text-2xl font-bold text-slate-100 tracking-tight flex items-center gap-1.5 font-mono tabular-nums leading-none" id="kpi-alertas-criticas">
              {countBloqueado + countRiesgo === 0 ? (
                <span className="text-emerald-300 inline-flex items-baseline gap-1">
                  <CountUp
                    to={0}
                    duration={1.2}
                    trigger="load"
                    className="font-mono font-bold tabular-nums"
                  />
                  <span className="text-xs sm:text-sm font-medium text-emerald-300/80">riesgo</span>
                </span>
              ) : (
                <span className="text-rose-300 inline-flex items-baseline gap-1">
                  <CountUp
                    to={countBloqueado + countRiesgo}
                    duration={1.2}
                    trigger="load"
                    className="font-mono font-bold tabular-nums"
                  />
                  <span className="text-xs sm:text-sm font-medium text-rose-300/80">alerta</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 mt-1 truncate" id="kpi-alertas-desc">
              {countBloqueado + countRiesgo === 0
                ? 'Portafolio operando en rango normal'
                : `${countBloqueado} bloqueado(s) • ${countRiesgo} en riesgo`}
            </p>
          </div>
          <div className="flex items-center gap-2 pt-2 border-t border-white/[0.06] text-[10px] font-semibold font-mono tabular-nums">
            <span className="text-emerald-300 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              <span>{countRango}</span>
            </span>
            <span className="text-slate-600">•</span>
            <span className="text-amber-300 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-300 inline-block" />
              <span>{countRiesgo}</span>
            </span>
            <span className="text-slate-600">•</span>
            <span className="text-rose-300 flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />
              <span>{countBloqueado}</span>
            </span>
          </div>
        </div>
      </div>

      {/* SECCIÓN 2: BARRA DE DISTRIBUCIÓN GERENCIAL Y SEMÁFORO INTERACTIVO */}
      <div className="bg-slate-900/60 p-3.5 sm:p-4 rounded-xl border border-white/[0.08] space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
            <span>Distribución de Estados del Portafolio</span>
          </span>

          {/* Semáforo de Salud Interactivo */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-500 font-medium mr-0.5">Salud:</span>
            <button
              type="button"
              onClick={() => setFiltroSalud(filtroSalud === 'En Rango' ? '' : 'En Rango')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                filtroSalud === 'En Rango'
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45 shadow-sm'
                  : 'bg-emerald-500/10 text-emerald-300/90 border-emerald-400/20 hover:border-emerald-400/35 hover:bg-emerald-500/15'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} />
              <span className="font-mono tabular-nums">En Rango ({countRango})</span>
            </button>
            <button
              type="button"
              onClick={() => setFiltroSalud(filtroSalud === 'En Riesgo' ? '' : 'En Riesgo')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border transition-colors duration-150 flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                filtroSalud === 'En Riesgo'
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/45 shadow-sm'
                  : 'bg-amber-500/10 text-amber-300/90 border-amber-400/20 hover:border-amber-400/35 hover:bg-amber-500/15'
              }`}
            >
              <HeartPulse className="w-3.5 h-3.5 text-amber-300 shrink-0" strokeWidth={1.75} />
              <span className="font-mono tabular-nums">En Riesgo ({countRiesgo})</span>
            </button>
            <button
              type="button"
              onClick={() => setFiltroSalud(filtroSalud === 'Bloqueado' ? '' : 'Bloqueado')}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-medium border flex items-center gap-1.5 cursor-pointer transition-colors duration-150 active:scale-95 ${
                filtroSalud === 'Bloqueado'
                  ? 'bg-rose-500/25 text-rose-100 border-rose-400/55 shadow-sm'
                  : countBloqueado > 0
                  ? 'bg-rose-500/10 text-rose-300 border-rose-400/25 hover:border-rose-400/40 hover:bg-rose-500/15'
                  : 'bg-white/[0.03] text-slate-400 border-white/[0.07] hover:text-rose-300 hover:border-rose-400/25'
              }`}
            >
              {countBloqueado > 0 ? (
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-400" />
                </span>
              ) : (
                <span className="w-2 h-2 rounded-full bg-rose-400/50 inline-block shrink-0" />
              )}
              <span className="font-mono tabular-nums">Bloqueados ({countBloqueado})</span>
            </button>
          </div>
        </div>

        {/* Barra segmentada dinámica de estados */}
        <div className="w-full bg-white/[0.06] h-2 rounded-full overflow-hidden flex relative" id="bar-distribucion-estados">
          {totalProyectos > 0 ? (
            <>
              {proyEjecucion > 0 && (
                <div
                  className="bg-sky-400 h-full transition-[width] duration-300 ease-out cursor-pointer hover:opacity-85"
                  style={{ width: `${(proyEjecucion / totalProyectos) * 100}%` }}
                  title={`En Ejecución: ${proyEjecucion}`}
                  onClick={() => setFiltroEstado(filtroEstado === '03_En_Ejecucion' ? '' : '03_En_Ejecucion')}
                />
              )}
              {proyPlan > 0 && (
                <div
                  className="bg-blue-400 h-full transition-[width] duration-300 ease-out cursor-pointer hover:opacity-85"
                  style={{ width: `${(proyPlan / totalProyectos) * 100}%` }}
                  title={`Planificado: ${proyPlan}`}
                  onClick={() => setFiltroEstado(filtroEstado === '02_Planificado' ? '' : '02_Planificado')}
                />
              )}
              {proyBacklog > 0 && (
                <div
                  className="bg-slate-500 h-full transition-[width] duration-300 ease-out cursor-pointer hover:opacity-85"
                  style={{ width: `${(proyBacklog / totalProyectos) * 100}%` }}
                  title={`Backlog: ${proyBacklog}`}
                  onClick={() => setFiltroEstado(filtroEstado === '01_Backlog' ? '' : '01_Backlog')}
                />
              )}
              {proyPausa > 0 && (
                <div
                  className="bg-amber-300 h-full transition-[width] duration-300 ease-out cursor-pointer hover:opacity-85"
                  style={{ width: `${(proyPausa / totalProyectos) * 100}%` }}
                  title={`En Pausa: ${proyPausa}`}
                  onClick={() => setFiltroEstado(filtroEstado === '04_En_Pausa' ? '' : '04_En_Pausa')}
                />
              )}
              {proyCerrados > 0 && (
                <div
                  className="bg-emerald-400 h-full transition-[width] duration-300 ease-out cursor-pointer hover:opacity-85"
                  style={{ width: `${(proyCerrados / totalProyectos) * 100}%` }}
                  title={`Cerrado: ${proyCerrados}`}
                  onClick={() => setFiltroEstado(filtroEstado === '06_Cerrado' ? '' : '06_Cerrado')}
                />
              )}
            </>
          ) : (
            <div className="w-full h-full bg-white/[0.06]" />
          )}
        </div>

        {/* Leyenda de la barra segmentada */}
        <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-400 font-medium pt-0.5">
          <button type="button" onClick={() => setFiltroEstado(filtroEstado === '03_En_Ejecucion' ? '' : '03_En_Ejecucion')} className="flex items-center gap-1.5 hover:text-sky-300 transition-colors cursor-pointer">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            <span>En Ejecución (<b className="font-mono tabular-nums text-slate-200">{proyEjecucion}</b>)</span>
          </button>
          <button type="button" onClick={() => setFiltroEstado(filtroEstado === '02_Planificado' ? '' : '02_Planificado')} className="flex items-center gap-1.5 hover:text-blue-300 transition-colors cursor-pointer">
            <span className="w-2 h-2 rounded-full bg-blue-400" />
            <span>Planificado (<b className="font-mono tabular-nums text-slate-200">{proyPlan}</b>)</span>
          </button>
          <button type="button" onClick={() => setFiltroEstado(filtroEstado === '01_Backlog' ? '' : '01_Backlog')} className="flex items-center gap-1.5 hover:text-slate-200 transition-colors cursor-pointer">
            <span className="w-2 h-2 rounded-full bg-slate-500" />
            <span>Backlog (<b className="font-mono tabular-nums text-slate-200">{proyBacklog}</b>)</span>
          </button>
          <button type="button" onClick={() => setFiltroEstado(filtroEstado === '04_En_Pausa' ? '' : '04_En_Pausa')} className="flex items-center gap-1.5 hover:text-amber-300 transition-colors cursor-pointer">
            <span className="w-2 h-2 rounded-full bg-amber-300" />
            <span>En Pausa (<b className="font-mono tabular-nums text-slate-200">{proyPausa}</b>)</span>
          </button>
          <button type="button" onClick={() => setFiltroEstado(filtroEstado === '06_Cerrado' ? '' : '06_Cerrado')} className="flex items-center gap-1.5 hover:text-emerald-300 transition-colors cursor-pointer">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>Cerrado (<b className="font-mono tabular-nums text-slate-200">{proyCerrados}</b>)</span>
          </button>
        </div>
      </div>

      {/* SECCIÓN 3C: VISTA MAPA TEMPORAL / ROADMAP MULTI-PROYECTO (REQ-PORTAFOLIO-07) */}
      {vistaModo === 'roadmap' ? (
        <VistaRoadmapPortafolio
          proyectos={proyectosFiltrados}
          tareasPreloaded={rawTareas}
          onSeleccionarProyecto={onSeleccionarProyecto}
          onAbrirTarea={(tareaId) =>
            setModalTareaProps({ abierto: true, proyectoCodigo: null, tareaId })
          }
          onLimpiarFiltros={hayFiltrosActivos ? limpiarFiltros : undefined}
        />
      ) : vistaModo === 'grid' ? (
        proyectosFiltrados.length === 0 ? (
          proyectos.length === 0 ? (
            /* Estado Vacío Editorial: Portafolio sin proyectos (REQ-UX-PORTAFOLIO-04) */
            <div className="py-8 flex items-center justify-center [contain:layout]">
              <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full">
                <FolderKanban className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="font-semibold text-sm text-slate-100 mb-1">
                  Comienza tu Portafolio Ejecutivo
                </h3>
                <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                  Aún no tienes iniciativas registradas. Crea tu primer proyecto estratégico para gestionar hitos WBS, tareas operativas y salud financiera.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setProyectoAEditarId(null);
                    setModalProyectoAbierto(true);
                  }}
                  className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-colors active:scale-95 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>+ Nuevo Proyecto</span>
                </button>
              </div>
            </div>
          ) : (
            /* Estado Vacío Editorial: Filtros sin coincidencias (REQ-UX-PORTAFOLIO-04) */
            <div className="py-8 flex items-center justify-center [contain:layout]">
              <div className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full">
                <SearchX className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="font-semibold text-sm text-slate-100 mb-1">
                  Sin coincidencias en el Portafolio
                </h3>
                <p className="text-xs text-slate-400 mb-5 leading-relaxed">
                  Ninguna iniciativa coincide con los filtros aplicados en este momento.
                </p>
                <button
                  type="button"
                  onClick={limpiarFiltros}
                  className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-colors active:scale-95 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Limpiar filtros</span>
                </button>
              </div>
            </div>
          )
        ) : (
          <div id="grid-proyectos-cards" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 auto-rows-auto items-stretch gap-3 md:gap-5 shrink-0 min-h-[420px]">
            {proyectosFiltrados.map((p) => {
              const resumen =
                resumenTareasPorProyecto.get(p.codigo_legado) ||
                resumenTareasPorProyecto.get(p.id) ||
                EMPTY_TAREAS_RESUMEN;
              const rent = rentabilidadPorProyecto.get(p.id);
              return (
                <TarjetaProyecto
                  key={p.id ? 'proy_' + p.id : 'proy_cod_' + p.codigo_legado}
                  proyecto={p}
                  resumenTareas={resumen}
                  ingresosCobrados={rent?.ingresosCobrados}
                  balanceNeto={rent?.balanceNetoReal}
                  roiPct={rent?.roiPct}
                  onSeleccionarProyecto={onSeleccionarProyecto}
                  onAbrirEnKanban={onAbrirEnKanban}
                  onAñadirTarea={handleAñadirTarea}
                  onEditarProyecto={handleEditarProyecto}
                  onEliminarProyecto={handleEliminarProyecto}
                />
              );
            })}
          </div>
        )
      ) : (
        /* SECCIÓN 4B: VISTA TABLA EJECUTIVA (9 COLUMNAS CANÓNICAS CON VARIANZA) */
        <div id="table-proyectos-wrapper" className="overflow-x-auto rounded-xl bg-slate-900/55 border border-white/[0.09] custom-scrollbar min-h-[520px] [contain:layout]">
          <table className="w-full min-w-[960px] text-left border-collapse text-xs">
            <thead className="bg-white/[0.03] border-b border-white/[0.08] text-[11px] font-semibold text-slate-300">
              <tr>
                <th className="py-3 px-4 sticky left-0 z-10 bg-[#0D1526] border-r border-white/[0.06] sm:static sm:bg-transparent sm:border-r-0">Proyecto</th>
                <th className="py-3 px-3 text-center whitespace-nowrap">Salud</th>
                <th className="py-3 px-3 whitespace-nowrap">Estado</th>
                <th className="py-3 px-3 text-right min-w-[140px] whitespace-nowrap">Avance Real</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Tareas</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Plazo Límite</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Presupuesto (AC / BAC)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Varianza</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody className="font-medium">
              {proyectosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-6 text-center">
                    <div className="max-w-sm mx-auto space-y-2.5">
                      <SearchX className="w-6 h-6 text-slate-400 mx-auto" strokeWidth={1.75} aria-hidden="true" />
                      <p className="text-sm font-semibold text-slate-100">
                        Sin coincidencias en el Portafolio
                      </p>
                      <p className="text-xs text-slate-400">
                        Ajusta o limpia los filtros activos para volver a ver tus iniciativas.
                      </p>
                      {hayFiltrosActivos && (
                        <button
                          type="button"
                          onClick={limpiarFiltros}
                          className="min-h-[40px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Limpiar filtros</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
              proyectosFiltrados.map((p) => {
                const resumen =
                  resumenTareasPorProyecto.get(p.codigo_legado) ||
                  resumenTareasPorProyecto.get(p.id) ||
                  EMPTY_TAREAS_RESUMEN;
                const tTotal = resumen.total;
                const tComp = resumen.completadas;

                const bac = p.presupuesto || 0;
                const ac = p.costo_real || 0;
                const varianza = bac > 0 ? bac - ac : 0;
                const simboloMoneda = obtenerSimboloMoneda(p.raw?.moneda_base);

                const h = String(p.health_status || '').toLowerCase();
                const isCrit = h.includes('bloqueado') || h.includes('crítico') || h.includes('critico');
                const isRiesgo = h.includes('riesgo') || h.includes('alerta');
                const healthClean = (p.health_status || 'En Rango').replace(/^[^\p{L}\p{N}]+/u, '').trim();

                return (
                  <tr
                    key={p.id ? 'proy_row_' + p.id : 'proy_cod_row_' + p.codigo_legado}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSeleccionarProyecto(p.codigo_legado || p.id)}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSeleccionarProyecto(p.codigo_legado || p.id);
                      }
                    }}
                    className="hover:bg-white/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 border-b border-white/[0.05] last:border-b-0 transition-colors cursor-pointer"
                  >
                    <td className="py-3 px-4 sticky left-0 z-10 bg-[#0D1526] border-r border-white/[0.05] sm:static sm:bg-transparent sm:border-r-0">
                      <div className="flex items-center gap-2.5">
                        <span className="font-mono tabular-nums font-semibold text-[11px] bg-white/[0.045] text-slate-300 px-2 py-0.5 rounded-md border border-white/[0.07] shrink-0">
                          {p.codigo_legado}
                        </span>
                        <div className="min-w-0 max-w-[260px]">
                          <div className="font-semibold text-slate-100 truncate">{p.nombre}</div>
                          <span className="text-[10px] text-slate-400">{p.tipo_iniciativa || 'General'}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center">
                      <div
                        className="relative inline-flex items-center justify-center w-4 h-4 shrink-0 cursor-help"
                        title={healthClean}
                        aria-label={`Salud: ${healthClean}`}
                      >
                        <span
                          className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
                            isCrit
                              ? 'bg-rose-400'
                              : isRiesgo
                              ? 'bg-amber-300'
                              : 'bg-emerald-400'
                          }`}
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span className="text-[11px] px-2 py-0.5 rounded-md font-medium bg-white/[0.045] border border-white/[0.07] text-slate-300">
                        {p.estado ? p.estado.replace(/^\d+_/, '').replace(/_/g, ' ') : 'Activo'}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex flex-col items-end space-y-1">
                        <div className="text-[11px] font-mono tabular-nums text-slate-200">
                          {p.avance_pct || 0}%
                        </div>
                        <div className="w-24 bg-white/[0.07] h-1.5 rounded-full overflow-hidden">
                          <div
                            className="bg-sky-400 h-full rounded-full"
                            style={{ width: `${p.avance_pct || 0}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-300">
                      {tComp}/{tTotal}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[11px] text-slate-400">
                      {p.fecha_fin || 'Sin fecha'}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[11px]">
                      <div className="text-slate-100">
                        {simboloMoneda} {ac.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        de {simboloMoneda} {bac.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums text-[11px] font-semibold">
                      {bac > 0 ? (
                        <span className={varianza >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                          {varianza >= 0 ? '+' : '-'}{simboloMoneda}{' '}
                          {Math.abs(varianza).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onSeleccionarProyecto(p.id); }}
                        className="h-7 px-2.5 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                      >
                        Ver 360°
                      </button>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {/* Modales Canónicos del Portafolio */}
      <ModalExportarPdf
        abierto={modalPdfAbierto}
        onCerrar={() => setModalPdfAbierto(false)}
        proyectoIdSeleccionado={null}
      />

      <ModalNuevoProyecto
        abierto={modalProyectoAbierto}
        onCerrar={() => {
          setModalProyectoAbierto(false);
          setProyectoAEditarId(null);
        }}
        proyectoAEditarId={proyectoAEditarId}
      />

      <ModalTareaFlow
        isOpen={modalTareaProps.abierto}
        onClose={() => setModalTareaProps({ abierto: false, proyectoCodigo: null, tareaId: null })}
        tareaId={modalTareaProps.tareaId ?? null}
        initialProyectoCodigo={modalTareaProps.proyectoCodigo}
      />

      {/* Modal Declarativo Bento de Confirmación de Eliminación con ModalMotionShell */}
      <ModalMotionShell
        isOpen={Boolean(proyectoAEliminar)}
        onClose={() => setProyectoAEliminar(null)}
        id="modal-confirmar-eliminar-proyecto"
        ariaLabel="Confirmar eliminación de proyecto en cascada"
        backdropClassName="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm select-none"
        cardClassName="w-full max-w-md max-h-[92dvh] bg-[#0D1526] border-t sm:border border-rose-500/40 rounded-t-3xl sm:rounded-2xl shadow-cobalt-3 p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] text-slate-100 flex flex-col gap-4 relative overflow-hidden"
      >
        {proyectoAEliminar && (
          <>
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 shrink-0">
                <AlertTriangle className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-slate-100">
                  ¿Eliminar Proyecto en Cascada?
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Estás a punto de eliminar el proyecto{' '}
                  <strong className="text-sky-300 font-semibold">
                    {proyectoAEliminar.nombre || proyectoAEliminar.codigo_legado || 'Proyecto'}
                  </strong>.
                </p>
                <p className="text-[11px] text-rose-400 leading-normal pt-1">
                  Esta acción eliminará también en cascada todos sus hitos WBS, tareas operativas, subtareas y gastos vinculados. Tendrás un margen de <strong>4 segundos</strong> para Deshacer.
                </p>
              </div>
            </div>

            <div className="sticky bottom-0 bg-[#0D1526]/95 backdrop-blur-md flex items-center justify-end gap-2 pt-3 border-t border-slate-800/80">
              <button
                type="button"
                onClick={() => setProyectoAEliminar(null)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-2 sm:py-1.5 rounded-xl border border-slate-800 text-slate-300 hover:text-slate-100 hover:bg-slate-800/50 text-xs font-semibold transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => ejecutarEliminacionCascada(proyectoAEliminar)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-2 sm:py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition cursor-pointer shadow-sm shadow-rose-900/30"
              >
                Sí, eliminar en cascada
              </button>
            </div>
          </>
        )}
      </ModalMotionShell>
    </div>
  );
};
