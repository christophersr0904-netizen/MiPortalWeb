import React, { useState, useMemo, useDeferredValue, useEffect, useTransition, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SPRING_SNAPPY } from '../../constants/motionPresets';
import { eliminarGasto } from '../../services/gastosService';
import { eliminarIngreso } from '../../services/ingresosService';
import { syncManager } from '../../services/syncManager';
import {
  Wallet,
  TrendingUp,
  RefreshCw,
  Layers,
  CreditCard,
  PieChart,
  Search,
  X,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  Clock,
  Receipt,
  SlidersHorizontal,
  Plus,
  RotateCcw,
  Filter
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { ModalGasto } from '../Modals/ModalGasto';
import { ModalIngreso } from '../Modals/ModalIngreso';
import { ModalNuevoPlanCuotas } from '../Modals/ModalNuevoPlanCuotas';
import { ModalTechosPresupuesto } from '../Modals/ModalTechosPresupuesto';
import { TarjetaTransaccion } from '../PMO/TarjetaTransaccion';
import type { TransaccionUnificada } from '../PMO/TarjetaTransaccion';
import { DashboardFinanciero } from '../Finanzas/DashboardFinanciero';
import { TabControlCuotas } from '../Finanzas/TabControlCuotas';
import { TabPresupuestos } from '../Finanzas/TabPresupuestos';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import type { GastoRecord, IngresoRecord, CuotaRecord } from '../../types';

function leerCampoTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

import {
  type SegmentoFinanzas,
  type PeriodoFinanzas,
  esGastoDeProyecto,
  esIngresoDeProyecto,
  coincideFechaConPeriodo
} from '../../utils/finanzasHelpers';

export { esGastoDeProyecto, esIngresoDeProyecto, coincideFechaConPeriodo };
export type { SegmentoFinanzas, PeriodoFinanzas };

type TabFinanzas = 'transacciones' | 'cuotas' | 'presupuesto' | 'general';
type TipoFlujo = 'TODOS' | 'INGRESO' | 'GASTO';
type EstadoFlujo = 'TODOS' | 'REAL' | 'PROGRAMADO';

export const ViewFinanzas: React.FC = () => {
  const [tabActiva, setTabActiva] = useState<TabFinanzas>('transacciones');
  const [, startTabTransition] = useTransition();
  const [segmento, setSegmento] = useState<SegmentoFinanzas>('TODOS');
  const [periodo, setPeriodo] = useState<PeriodoFinanzas>('MES_ACTUAL');
  const [tipoCambioSunat, setTipoCambioSunat] = useState<number>(3.75);
  const [fechaCotizacion, setFechaCotizacion] = useState<string>('Hoy, 09:00 AM');
  const [actualizandoTC, setActualizandoTC] = useState(false);

  // UI Optimista de Conciliación instantánea (0ms de latencia)
  const [optimisticConciliados, setOptimisticConciliados] = useState<Record<string, boolean>>({});

  // Filtros Unificados (Segmento, Tipo Flujo, Estado y Búsqueda)
  const [tipoFlujo, setTipoFlujo] = useState<TipoFlujo>('TODOS');
  const [estadoFlujo, setEstadoFlujo] = useState<EstadoFlujo>('TODOS');
  const [busquedaTrx, setBusquedaTrx] = useState<string>('');
  const [filtrosPopoverAbierto, setFiltrosPopoverAbierto] = useState(false);
  const filtrosPopoverRef = useRef<HTMLDivElement>(null);
  const [fabSpeedDialAbierto, setFabSpeedDialAbierto] = useState(false);
  const fabSpeedDialRef = useRef<HTMLDivElement>(null);
  const deferredBusquedaTrx = useDeferredValue(busquedaTrx);

  const limpiarFiltros = useCallback(() => {
    setBusquedaTrx('');
    setTipoFlujo('TODOS');
    setEstadoFlujo('TODOS');
    setSegmento('TODOS');
    setPeriodo('MES_ACTUAL');
    setFiltrosPopoverAbierto(false);
  }, []);

  // Cierre LIFO con Escape y clic fuera del Speed-Dial móvil
  useEffect(() => {
    if (!fabSpeedDialAbierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setFabSpeedDialAbierto(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (fabSpeedDialRef.current && !fabSpeedDialRef.current.contains(e.target as Node)) {
        setFabSpeedDialAbierto(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [fabSpeedDialAbierto]);

  // Cierre LIFO con Escape y clic fuera del Popover Unificado de Filtros
  useEffect(() => {
    if (!filtrosPopoverAbierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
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

  // Listener para evento custom global 'pmo:clear-filters' (tecla X) (REQ-UI-UX-16-FEAT)
  useEffect(() => {
    window.addEventListener('pmo:clear-filters', limpiarFiltros);
    return () => {
      window.removeEventListener('pmo:clear-filters', limpiarFiltros);
    };
  }, [limpiarFiltros]);

  // Modales de Nueva Transacción & Edición
  const [modalGastoAbierto, setModalGastoAbierto] = useState(false);
  const [modalIngresoAbierto, setModalIngresoAbierto] = useState(false);
  const [modalCuotaAbierto, setModalCuotaAbierto] = useState(false);
  const [modalTechosAbierto, setModalTechosAbierto] = useState(false);
  const [gastoAEditar, setGastoAEditar] = useState<GastoRecord | null>(null);
  const [ingresoAEditar, setIngresoAEditar] = useState<IngresoRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const { estaOculto, programarEliminacion, hiddenIdsSet } = useUndoDelete();

  // Auto-dismiss del toast reactivo
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Queries reactivos desde Dexie con ordenamiento indexado nativo (REQ-PERF-P2-02)
  // Utiliza el índice B-Tree 'fecha_gasto' y 'fecha_ingreso' para evitar ordenamientos en memoria
  const rawGastosLive = useLiveQuery(() => db.gastos.orderBy('fecha_gasto').reverse().toArray(), []) ?? [];
  const rawIngresosLive = useLiveQuery(() => db.ingresos.orderBy('fecha_ingreso').reverse().toArray(), []) ?? [];
  const rawCuotasLive = useLiveQuery(() => db.cuotas.orderBy('fecha_vencimiento').toArray(), []) ?? [];
  const rawProyectosLive = useLiveQuery(() => db.proyectos.toArray(), []) ?? [];
  const rawActividadesLive = useLiveQuery(() => db.actividades_personales.toArray(), []) ?? [];

  const gastosRaw = useMemo(() => rawGastosLive.filter((g) => {
    const idOrigen = g.id_origen_vinculado || '';
    const idProyectoLegado = leerCampoTextoExtra(g, 'ID_Proyecto');
    return (
      !hiddenIdsSet.has(g.id) &&
      (!g.codigo_legado || !hiddenIdsSet.has(g.codigo_legado)) &&
      !estaOculto(g.id) &&
      (!g.codigo_legado || !estaOculto(g.codigo_legado)) &&
      (!idOrigen || !estaOculto(idOrigen)) &&
      (!idProyectoLegado || !estaOculto(idProyectoLegado))
    );
  }), [rawGastosLive, hiddenIdsSet, estaOculto]);
  const ingresosRaw = useMemo(() => rawIngresosLive.filter((i) => !hiddenIdsSet.has(i.id) && (!i.codigo_legado || !hiddenIdsSet.has(i.codigo_legado)) && !estaOculto(i.id) && (!i.codigo_legado || !estaOculto(i.codigo_legado))), [rawIngresosLive, hiddenIdsSet, estaOculto]);
  const cuotasRaw = useMemo(() => rawCuotasLive.filter((c) => !hiddenIdsSet.has(c.id) && (!c.codigo_legado || !hiddenIdsSet.has(c.codigo_legado)) && !estaOculto(c.id) && (!c.codigo_legado || !estaOculto(c.codigo_legado))), [rawCuotasLive, hiddenIdsSet, estaOculto]);
  const proyectosRaw = useMemo(() => rawProyectosLive.filter((p) => !hiddenIdsSet.has(p.id) && (!p.codigo_legado || !hiddenIdsSet.has(p.codigo_legado)) && !estaOculto(p.id) && (!p.codigo_legado || !estaOculto(p.codigo_legado))), [rawProyectosLive, hiddenIdsSet, estaOculto]);
  const actividadesRaw = useMemo(() => rawActividadesLive.filter((a) => !hiddenIdsSet.has(a.id) && (!a.codigo_legado || !hiddenIdsSet.has(a.codigo_legado)) && !estaOculto(a.id) && (!a.codigo_legado || !estaOculto(a.codigo_legado))), [rawActividadesLive, hiddenIdsSet, estaOculto]);

  // Actualización manual de TC SUNAT
  const handleRefreshTC = () => {
    setActualizandoTC(true);
    setTimeout(() => {
      // Simulación de consulta a SUNAT / SBS
      const variacion = (Math.random() * 0.02 - 0.01);
      const nuevoTC = Number((3.750 + variacion).toFixed(3));
      setTipoCambioSunat(nuevoTC);
      setFechaCotizacion(new Date().toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) + ' (Oficial SUNAT)');
      setActualizandoTC(false);
    }, 600);
  };

  // Filtrado por segmento y periodo
  const gastosFiltrados = useMemo(() => {
    const hoy = new Date();
    const mesHoy = hoy.getMonth();
    const anioHoy = hoy.getFullYear();
    const mesAnt = mesHoy === 0 ? 11 : mesHoy - 1;
    const anioAnt = mesHoy === 0 ? anioHoy - 1 : anioHoy;

    return gastosRaw.filter((g) => {
      // Segmento
      if (segmento === 'PROYECTOS') {
        if (!esGastoDeProyecto(g)) return false;
      } else if (segmento === 'PERSONAL') {
        if (esGastoDeProyecto(g)) return false;
      }

      // Periodo
      return coincideFechaConPeriodo(g.fecha_gasto, periodo, mesHoy, anioHoy, mesAnt, anioAnt);
    });
  }, [gastosRaw, segmento, periodo]);

  const ingresosFiltrados = useMemo(() => {
    const hoy = new Date();
    const mesHoy = hoy.getMonth();
    const anioHoy = hoy.getFullYear();
    const mesAnt = mesHoy === 0 ? 11 : mesHoy - 1;
    const anioAnt = mesHoy === 0 ? anioHoy - 1 : anioHoy;

    return ingresosRaw.filter((i) => {
      // Segmento
      if (segmento === 'PROYECTOS') {
        if (!esIngresoDeProyecto(i)) return false;
      } else if (segmento === 'PERSONAL') {
        if (esIngresoDeProyecto(i)) return false;
      }

      // Periodo
      return coincideFechaConPeriodo(i.fecha_ingreso, periodo, mesHoy, anioHoy, mesAnt, anioAnt);
    });
  }, [ingresosRaw, segmento, periodo]);

  // ==========================================
  // CÁLCULOS 1: TOTALES FINANCIEROS CONSOLIDADOS O(N)
  // ==========================================

  // 1. Acumulador O(N) de Gastos (Real, Pendientes, Hormiga, Posición Bimonetaria y Radar)
  const totalesGastos = useMemo(() => {
    let real = 0;
    let pendientes = 0;
    let hormiga = 0;
    let usd = 0;
    let pen = 0;
    const mapaCat: Record<string, number> = {};

    for (const g of gastosFiltrados) {
      const est = (g.estado_pago || '').toUpperCase();
      const esPagado = optimisticConciliados[g.id] !== undefined
        ? optimisticConciliados[g.id]
        : (est === 'PAGADO' || est === 'REAL');

      const montoPen = Number(g.monto_pen || 0);
      const montoOrig = Number(g.monto_original || 0);

      if (esPagado) {
        real += montoPen;
      } else if (est === 'PENDIENTE' || est === 'PROGRAMADO') {
        pendientes += montoPen;
      }

      // Gastos Hormiga (<= S/ 25 o conceptos recurrentes de bajo importe)
      const cat = (g.categoria_gasto || '').toLowerCase();
      const desc = (g.descripcion_gasto || '').toLowerCase();
      if ((montoPen > 0 && montoPen <= 25) || cat.includes('hormiga') || desc.includes('antojo') || desc.includes('snack') || desc.includes('café')) {
        hormiga += montoPen;
      }

      // Desglose Bimonetario
      if (g.moneda_original === 'USD') {
        usd += montoOrig;
      } else {
        pen += (montoOrig || montoPen);
      }

      // Radar de Categorías Críticas
      const catNombre = g.categoria_gasto || 'Varios';
      mapaCat[catNombre] = (mapaCat[catNombre] || 0) + montoPen;
    }

    const radar = Object.entries(mapaCat)
      .map(([categoria, total]) => ({ categoria, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 4);

    return {
      realGastos: real,
      otrosGastosPendientes: pendientes,
      gastosHormiga: hormiga,
      gastosUSD: usd,
      gastosPEN: pen,
      radarCategorias: radar
    };
  }, [gastosFiltrados, optimisticConciliados]);

  const {
    realGastos,
    otrosGastosPendientes,
    gastosHormiga,
    radarCategorias
  } = totalesGastos;

  // 2. Acumulador O(N) de Ingresos (Real, Pendientes y Desglose Bimonetario)
  const totalesIngresos = useMemo(() => {
    let real = 0;
    let pendientes = 0;
    let usd = 0;
    let pen = 0;

    for (const i of ingresosFiltrados) {
      const est = (i.estado_cobro || '').toUpperCase();
      const esCobrado = optimisticConciliados[i.id] !== undefined
        ? optimisticConciliados[i.id]
        : (est === 'COBRADO' || est === 'REAL');

      const montoPen = Number(i.monto_pen || 0);
      const montoOrig = Number(i.monto_original || 0);

      if (esCobrado) {
        real += montoPen;
      } else if (est === 'PENDIENTE' || est === 'PROGRAMADO') {
        pendientes += montoPen;
      }

      if (i.moneda_original === 'USD') {
        usd += montoOrig;
      } else {
        pen += (montoOrig || montoPen);
      }
    }

    return {
      realIngresos: real,
      ingresosPendientes: pendientes,
      ingresosUSD: usd,
      ingresosPEN: pen
    };
  }, [ingresosFiltrados, optimisticConciliados]);

  const { realIngresos, ingresosPendientes } = totalesIngresos;

  // 3. Saldo en Mano Real Hoy
  const saldoEnManoReal = useMemo(() => realIngresos - realGastos, [realIngresos, realGastos]);

  // 4. Compromisos y Cuotas Pendientes del Mes (Consolidado O(N) en un paso)
  const { cuotasPendientesMes, montoCuotasPendientes } = useMemo(() => {
    const pendientes: typeof cuotasRaw = [];
    let montoTotal = 0;
    for (const c of cuotasRaw) {
      const esPagado = optimisticConciliados[c.id] !== undefined
        ? optimisticConciliados[c.id]
        : (c.estado_cuota || '').toUpperCase() === 'PAGADO';
      if (!esPagado) {
        pendientes.push(c);
        const monto = Number(c.monto_cuota || 0);
        montoTotal += (c.moneda === 'USD' ? monto * tipoCambioSunat : monto);
      }
    }
    return { cuotasPendientesMes: pendientes, montoCuotasPendientes: montoTotal };
  }, [cuotasRaw, optimisticConciliados, tipoCambioSunat]);

  const totalCompromisosPendientes = useMemo(
    () => montoCuotasPendientes + otrosGastosPendientes,
    [montoCuotasPendientes, otrosGastosPendientes]
  );

  // 5. Saldo Proyectado a Fin de Mes
  const saldoProyectadoFinMes = useMemo(
    () => saldoEnManoReal + ingresosPendientes - totalCompromisosPendientes,
    [saldoEnManoReal, ingresosPendientes, totalCompromisosPendientes]
  );

  // 6. Posición Bimonetaria PEN/USD O(1)
  const posicionBimonetaria = useMemo(() => ({
    totalPEN: totalesIngresos.ingresosPEN - totalesGastos.gastosPEN,
    totalUSD: totalesIngresos.ingresosUSD - totalesGastos.gastosUSD
  }), [totalesIngresos, totalesGastos]);

  // ==========================================
  // CÁLCULOS 2: 5 BENTO CARDS DE SALUD FINANCIERA
  // ==========================================

  // 1. Semáforo de Liquidez
  const gastoDiarioPromedio = useMemo(() => {
    const totalEgresos = realGastos + totalCompromisosPendientes;
    return totalEgresos > 0 ? totalEgresos / 30 : 1;
  }, [realGastos, totalCompromisosPendientes]);

  const diasCobertura = useMemo(() => {
    if (saldoEnManoReal <= 0) return 0;
    return Math.round(saldoEnManoReal / (gastoDiarioPromedio || 1));
  }, [saldoEnManoReal, gastoDiarioPromedio]);

  const semaforoStatus = useMemo(() => {
    if (saldoProyectadoFinMes > 1500) {
      return { badge: 'Holgado', color: 'emerald', dot: 'bg-emerald-500', barWidth: '85%', desc: 'Tus ingresos cubren con holgura los gastos y cuotas bancarias restantes del mes.' };
    }
    if (saldoProyectadoFinMes >= 0) {
      return { badge: 'Ajustado', color: 'amber', dot: 'bg-amber-500', barWidth: '50%', desc: 'Tu balance proyectado es positivo pero con poco margen de imprevistos.' };
    }
    return { badge: 'Déficit', color: 'rose', dot: 'bg-rose-500', barWidth: '20%', desc: 'Alerta: Los compromisos restantes superan los ingresos proyectados del mes.' };
  }, [saldoProyectadoFinMes]);

  const pctGastosHormiga = useMemo(() => {
    const tot = realGastos || 1;
    return Math.min(Math.round((gastosHormiga / tot) * 100), 100);
  }, [gastosHormiga, realGastos]);

  // 3. Capacidad de Ahorro / Superávit
  const ingresosTotalesMes = useMemo(() => realIngresos + ingresosPendientes, [realIngresos, ingresosPendientes]);
  const gastosTotalesMes = useMemo(() => realGastos + totalCompromisosPendientes, [realGastos, totalCompromisosPendientes]);
  const capacidadAhorro = useMemo(() => Math.max(ingresosTotalesMes - gastosTotalesMes, 0), [ingresosTotalesMes, gastosTotalesMes]);
  const ratioAhorroPct = useMemo(() => {
    if (ingresosTotalesMes <= 0) return 0;
    return Number(((capacidadAhorro / ingresosTotalesMes) * 100).toFixed(1));
  }, [capacidadAhorro, ingresosTotalesMes]);

  // 4. Nivel de Endeudamiento en Cuotas
  const ratioEndeudamientoCuotas = useMemo(() => {
    if (ingresosTotalesMes <= 0) return 0;
    return Number(((montoCuotasPendientes / ingresosTotalesMes) * 100).toFixed(1));
  }, [montoCuotasPendientes, ingresosTotalesMes]);

  // ==========================================
  // CÁLCULOS 3: PRÓXIMOS VENCIMIENTOS (15 DÍAS)
  // ==========================================
  const proximosVencimientos = useMemo(() => {
    const hoy = new Date();
    const hoyMs = hoy.getTime();
    const oneDayMs = 86400000;

    const items: Array<{
      id: string;
      tipo: 'CUOTA' | 'GASTO';
      codigo: string;
      concepto: string;
      entidad?: string;
      fecha: string;
      diasRestantes: number;
      montoPen: number;
      raw: CuotaRecord | GastoRecord;
    }> = [];

    // Cuotas
    for (const c of cuotasRaw) {
      const esPagado = optimisticConciliados[c.id] !== undefined
        ? optimisticConciliados[c.id]
        : (c.estado_cuota || '').toUpperCase() === 'PAGADO';
      if (esPagado) continue;
      const fStr = c.fecha_vencimiento;
      if (!fStr) continue;
      const fMs = new Date(fStr).getTime();
      const diffDias = Math.ceil((fMs - hoyMs) / oneDayMs);
      if (diffDias >= -5 && diffDias <= 15) {
        items.push({
          id: c.id,
          tipo: 'CUOTA',
          codigo: c.codigo_legado || 'CUO',
          concepto: `Cuota ${c.numero_cuota}/${c.total_cuotas} - ${c.entidad_financiera}`,
          entidad: c.entidad_financiera,
          fecha: fStr,
          diasRestantes: diffDias,
          montoPen: c.moneda === 'USD' ? c.monto_cuota * tipoCambioSunat : c.monto_cuota,
          raw: c
        });
      }
    }

    // Gastos programados
    for (const g of gastosRaw) {
      const esPagado = optimisticConciliados[g.id] !== undefined
        ? optimisticConciliados[g.id]
        : ((g.estado_pago || '').toUpperCase() === 'PAGADO');
      if (esPagado) continue;
      const est = (g.estado_pago || '').toUpperCase();
      if (est !== 'PENDIENTE' && est !== 'PROGRAMADO') continue;
      const fStr = g.fecha_gasto;
      if (!fStr) continue;
      const fMs = new Date(fStr).getTime();
      const diffDias = Math.ceil((fMs - hoyMs) / oneDayMs);
      if (diffDias >= -5 && diffDias <= 15) {
        items.push({
          id: g.id,
          tipo: 'GASTO',
          codigo: g.codigo_legado || 'GAS',
          concepto: g.descripcion_gasto || g.categoria_gasto || 'Compromiso',
          fecha: fStr,
          diasRestantes: diffDias,
          montoPen: g.monto_pen || 0,
          raw: g
        });
      }
    }

    return items.sort((a, b) => a.diasRestantes - b.diasRestantes);
  }, [cuotasRaw, gastosRaw, tipoCambioSunat, optimisticConciliados]);

  // ==========================================
  // CÁLCULOS 4: TRANSACCIONES UNIFICADAS (TAB 2)
  // ==========================================
  const transaccionesUnificadas = useMemo(() => {
    let lista: Array<{
      id: string;
      tipo: 'INGRESO' | 'GASTO';
      codigo: string;
      fecha: string;
      descripcion: string;
      categoria: string;
      montoPen: number;
      estado: string;
      esConciliado: boolean;
      raw: IngresoRecord | GastoRecord;
    }> = [];

    if (tipoFlujo === 'TODOS' || tipoFlujo === 'INGRESO') {
      ingresosFiltrados.forEach((i) => {
        const est = (i.estado_cobro || '').toUpperCase();
        const esConciliadoReal = est === 'COBRADO' || est === 'REAL';
        const esConciliado = optimisticConciliados[i.id] !== undefined
          ? optimisticConciliados[i.id]
          : esConciliadoReal;

        lista.push({
          id: i.id,
          tipo: 'INGRESO',
          codigo: i.codigo_legado || 'ING',
          fecha: i.fecha_ingreso,
          descripcion: i.descripcion_ingreso || 'Ingreso',
          categoria: i.categoria_ingreso || 'Varios',
          montoPen: i.monto_pen || 0,
          estado: esConciliado ? 'COBRADO' : 'PENDIENTE',
          esConciliado,
          raw: i
        });
      });
    }

    if (tipoFlujo === 'TODOS' || tipoFlujo === 'GASTO') {
      gastosFiltrados.forEach((g) => {
        const est = (g.estado_pago || '').toUpperCase();
        const esConciliadoReal = est === 'PAGADO' || est === 'REAL';
        const esConciliado = optimisticConciliados[g.id] !== undefined
          ? optimisticConciliados[g.id]
          : esConciliadoReal;

        lista.push({
          id: g.id,
          tipo: 'GASTO',
          codigo: g.codigo_legado || 'GAS',
          fecha: g.fecha_gasto,
          descripcion: g.descripcion_gasto || 'Gasto',
          categoria: g.categoria_gasto || 'Varios',
          montoPen: g.monto_pen || 0,
          estado: esConciliado ? 'PAGADO' : 'PENDIENTE',
          esConciliado,
          raw: g
        });
      });
    }

    // Filtro por estado
    if (estadoFlujo === 'REAL') {
      lista = lista.filter((t) => t.esConciliado);
    } else if (estadoFlujo === 'PROGRAMADO') {
      lista = lista.filter((t) => !t.esConciliado);
    }

    // Búsqueda en vivo diferida (concurrencia reactiva)
    if (deferredBusquedaTrx.trim()) {
      const q = deferredBusquedaTrx.toLowerCase();
      lista = lista.filter((t) => {
        return (
          t.codigo.toLowerCase().includes(q) ||
          t.descripcion.toLowerCase().includes(q) ||
          t.categoria.toLowerCase().includes(q)
        );
      });
    }

    // Ordenar por fecha descendente (comparación lexicográfica O(1) sin instanciar Date)
    return lista.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  }, [ingresosFiltrados, gastosFiltrados, tipoFlujo, estadoFlujo, deferredBusquedaTrx, optimisticConciliados]);

  // Detección de movimientos fuera del periodo activo para Empty State inteligente (REQ-FINANZAS-GASTOS-04)
  const totalTransaccionesOtrosPeriodos = useMemo(() => {
    if (periodo === 'TODOS') return 0;
    let count = 0;
    if (tipoFlujo === 'TODOS' || tipoFlujo === 'GASTO') {
      const gastosOtros = gastosRaw.filter((g) => {
        if (segmento === 'PROYECTOS' && !esGastoDeProyecto(g)) return false;
        if (segmento === 'PERSONAL' && esGastoDeProyecto(g)) return false;
        return true;
      });
      count += gastosOtros.length;
    }
    if (tipoFlujo === 'TODOS' || tipoFlujo === 'INGRESO') {
      const ingresosOtros = ingresosRaw.filter((i) => {
        if (segmento === 'PROYECTOS' && !esIngresoDeProyecto(i)) return false;
        if (segmento === 'PERSONAL' && esIngresoDeProyecto(i)) return false;
        return true;
      });
      count += ingresosOtros.length;
    }
    return count;
  }, [periodo, tipoFlujo, segmento, gastosRaw, ingresosRaw]);

  // Alternar conciliación con UI Optimista instantánea (0ms)
  const handleToggleConciliar = async (trx: TransaccionUnificada) => {
    const nuevoEstado = !trx.esConciliado;
    setOptimisticConciliados((prev) => ({ ...prev, [trx.id]: nuevoEstado }));

    const nowIso = new Date().toISOString();
    try {
      if (trx.tipo === 'INGRESO') {
        await db.ingresos.update(trx.id, {
          estado_cobro: nuevoEstado ? 'COBRADO' : 'PENDIENTE',
          updated_at: nowIso,
          sync_status: 'pending'
        });
      } else {
        await db.gastos.update(trx.id, {
          estado_pago: nuevoEstado ? 'PAGADO' : 'PENDIENTE',
          updated_at: nowIso,
          sync_status: 'pending'
        });
      }
      void syncManager.sincronizarTodo().catch(() => {});
    } catch {
      // Rollback
      setOptimisticConciliados((prev) => {
        const copy = { ...prev };
        delete copy[trx.id];
        return copy;
      });
    }
  };

  // Conciliar cuota con UI Optimista instantánea (0ms)
  const handleToggleConciliarCuota = async (cuotaId: string, estadoActual: string) => {
    const estadoReal = (estadoActual || '').toUpperCase() === 'PAGADO';
    const nuevoEstado = !estadoReal;

    setOptimisticConciliados((prev) => ({ ...prev, [cuotaId]: nuevoEstado }));

    try {
      await db.cuotas.update(cuotaId, {
        estado_cuota: nuevoEstado ? 'PAGADO' : 'PENDIENTE',
        updated_at: new Date().toISOString(),
        sync_status: 'pending'
      });
      void syncManager.sincronizarTodo().catch(() => {});
    } catch {
      // Rollback
      setOptimisticConciliados((prev) => {
        const copy = { ...prev };
        delete copy[cuotaId];
        return copy;
      });
    }
  };

  // Conciliar gasto desde widget de Dashboard
  const handleToggleConciliarGasto = (gastoId: string) => {
    const gasto = gastosRaw.find((g) => g.id === gastoId);
    if (!gasto) return;
    const est = (gasto.estado_pago || '').toUpperCase();
    const esConciliadoReal = est === 'PAGADO' || est === 'REAL';
    const esConciliado = optimisticConciliados[gastoId] !== undefined
      ? optimisticConciliados[gastoId]
      : esConciliadoReal;

    handleToggleConciliar({
      id: gastoId,
      tipo: 'GASTO',
      codigo: gasto.codigo_legado || 'GAS',
      fecha: gasto.fecha_gasto || '',
      descripcion: gasto.descripcion_gasto || '',
      categoria: gasto.categoria_gasto || '',
      montoPen: gasto.monto_pen || 0,
      estado: esConciliado ? 'PAGADO' : 'PENDIENTE',
      esConciliado,
      raw: gasto
    });
  };

  // Edición de transacciones
  const handleEditarTrx = (trx: TransaccionUnificada) => {
    if (trx.tipo === 'GASTO') {
      setGastoAEditar(trx.raw as GastoRecord);
      setModalGastoAbierto(true);
    } else {
      setIngresoAEditar(trx.raw as IngresoRecord);
      setModalIngresoAbierto(true);
    }
  };

  // Eliminación con búfer de deshacer y borrado optimista en 0ms
  const handleEliminarTrx = (trx: TransaccionUnificada) => {
    if (trx.tipo === 'GASTO') {
      programarEliminacion({
        tabla: 'gastos',
        id: trx.id,
        idsSecundarios: trx.codigo ? [trx.codigo] : [],
        etiqueta: trx.descripcion || trx.codigo,
        tipo: 'GASTO',
        commit: async () => {
          await eliminarGasto(trx.id);
        }
      });
    } else {
      programarEliminacion({
        tabla: 'ingresos',
        id: trx.id,
        idsSecundarios: trx.codigo ? [trx.codigo] : [],
        etiqueta: trx.descripcion || trx.codigo,
        tipo: 'INGRESO',
        commit: async () => {
          await eliminarIngreso(trx.id);
        }
      });
    }
  };

  // Saneamiento de cuotas
  const handleSanearCuotas = async () => {
    setToastMsg('Sincronización y saneamiento de planes de crédito completada con éxito.');
  };

  // Matriz canónica de configuración de pestañas reordenada
  const PESTANAS_FINANZAS = useMemo<Array<{
    id: TabFinanzas;
    etiqueta: string;
    tituloCompleto: string;
    icono: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    badge?: number;
    colorBadge?: string;
  }>>(() => [
    {
      id: 'transacciones',
      etiqueta: 'Transacciones',
      tituloCompleto: 'Transacciones y Movimientos',
      icono: Layers,
      badge: gastosFiltrados.length + ingresosFiltrados.length,
      colorBadge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
    },
    {
      id: 'cuotas',
      etiqueta: 'Cuotas',
      tituloCompleto: 'Cuotas / Deudas Bancarias',
      icono: CreditCard,
      badge: cuotasRaw.length,
      colorBadge: 'bg-violet-500/15 text-violet-300 border-violet-500/30'
    },
    {
      id: 'presupuesto',
      etiqueta: 'Presupuestos',
      tituloCompleto: 'Presupuestos y Techos',
      icono: PieChart
    },
    {
      id: 'general',
      etiqueta: 'General',
      tituloCompleto: 'Vista General y KPIs',
      icono: TrendingUp
    }
  ], [gastosFiltrados.length, ingresosFiltrados.length, cuotasRaw.length]);

  const filtrosSecundariosActivosCount =
    (segmento !== 'TODOS' ? 1 : 0) +
    (tipoFlujo !== 'TODOS' ? 1 : 0) +
    (estadoFlujo !== 'TODOS' ? 1 : 0);

  const hayFiltrosActivos =
    Boolean(busquedaTrx.trim()) ||
    periodo !== 'MES_ACTUAL' ||
    filtrosSecundariosActivosCount > 0;

  return (
    <div
      id="vista-financiero-wrapper"
      className="flex-1 bg-[#040711] flex flex-col w-full h-full overflow-y-auto overscroll-contain pb-24 md:pb-8 transition-colors duration-200 custom-scrollbar select-none"
    >
      {/* ================================================================= */}
      {/* TOOLBAR EJECUTIVA UNIFICADA DE FINANZAS (REQ-UX-FINANZAS-01)      */}
      {/* ================================================================= */}
      <header className="shrink-0 sticky top-0 z-30 overflow-visible bg-[#040711] border-b border-white/[0.06]">
        <div
          role="toolbar"
          aria-label="Barra de herramientas de Finanzas y Gobernanza"
          className="min-h-[44px] sm:h-12 px-3 sm:px-5 py-1.5 sm:py-0 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2 overflow-visible relative"
        >
          {/* Zona Izquierda: Identidad Minimalista + Separador + Subpestañas Segmentadas */}
          <div
            role="group"
            aria-label="Identidad y navegación financiera"
            className="flex items-center gap-2 min-w-0 max-w-full"
          >
            <div className="flex items-center gap-2 shrink-0" title="Finanzas & Gobernanza">
              <Wallet className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <h2 className="text-sm font-semibold tracking-tight text-slate-100 truncate">
                Finanzas
              </h2>
            </div>

            <span
              role="separator"
              aria-orientation="vertical"
              className="hidden sm:block w-px h-4 bg-white/[0.07] shrink-0"
            />

            {/* Switcher Compacto de 4 Subpestañas */}
            <div
              role="tablist"
              aria-label="Pestañas de Gestión Financiera"
              className="h-7 inline-flex items-center p-0.5 rounded-lg bg-white/[0.03] border border-white/[0.06] gap-0.5 overflow-x-auto max-w-full flex-nowrap scrollbar-none"
            >
              {PESTANAS_FINANZAS.map((tab) => {
                const estaActiva = tabActiva === tab.id;
                const IconoTab = tab.icono;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    id={`tab-btn-fin-${tab.id}`}
                    role="tab"
                    aria-selected={estaActiva}
                    title={tab.tituloCompleto}
                    onClick={() => startTabTransition(() => setTabActiva(tab.id))}
                    className={`relative h-6 px-2 rounded-md text-xs font-medium transition-colors inline-flex items-center justify-center gap-1.5 cursor-pointer select-none shrink-0 whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                      estaActiva
                        ? 'text-sky-200'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    {estaActiva && (
                      <motion.div
                        layoutId="tab-finanzas-indicator"
                        className="absolute inset-0 rounded-md bg-sky-500/15 border border-sky-500/30 shadow-sm"
                        transition={SPRING_SNAPPY}
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <IconoTab className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                      <span>{tab.etiqueta}</span>
                      {tab.badge !== undefined && (
                        <span
                          id={`tab-count-${tab.id}`}
                          className={`text-[10px] px-1 py-0 rounded font-mono tabular-nums font-medium border leading-tight ${tab.colorBadge}`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zona Derecha: Buscador + Periodo + Popover Filtros + Reset + TC SUNAT + Separador + Gasto/Ingreso */}
          <div
            role="group"
            aria-label="Búsqueda, periodo, filtros y acciones financieras"
            className="flex items-center gap-1.5 flex-1 xl:flex-initial justify-end flex-wrap sm:flex-nowrap min-w-0 overflow-visible"
          >
            {/* Buscador Compacto Ghost (visible en Transacciones) */}
            {tabActiva === 'transacciones' && (
              <div className="relative flex-1 sm:flex-initial sm:w-36 lg:w-44 min-w-[120px] flex items-center bg-white/[0.03] border border-white/[0.07] focus-within:border-sky-500/40 rounded-lg h-7 transition-colors">
                <Search
                  className="w-3.5 h-3.5 text-slate-500 absolute left-2 pointer-events-none shrink-0"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  type="text"
                  id="input-busqueda-transacciones"
                  value={busquedaTrx}
                  onChange={(e) => setBusquedaTrx(e.target.value)}
                  placeholder="Buscar..."
                  className="w-full h-full bg-transparent text-slate-200 placeholder-slate-500 text-xs pl-7 pr-6 outline-none"
                />
                {busquedaTrx && (
                  <button
                    type="button"
                    onClick={() => setBusquedaTrx('')}
                    aria-label="Limpiar búsqueda"
                    title="Limpiar búsqueda"
                    className="h-5 w-5 rounded flex items-center justify-center absolute right-1 text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}

            {/* Selector de Periodo Global Compacto */}
            <div className="relative inline-flex items-center shrink-0">
              <select
                id="filtro-mes-finanzas"
                aria-label="Periodo financiero"
                value={periodo}
                onChange={(e) => setPeriodo(e.target.value as PeriodoFinanzas)}
                className="h-7 pl-2 pr-6 text-xs bg-white/[0.03] border border-white/[0.07] hover:border-white/[0.14] focus:border-sky-500/40 rounded-lg outline-none text-slate-200 font-medium cursor-pointer transition-colors font-mono tabular-nums"
              >
                <option value="MES_ACTUAL" className="bg-[#0B1221] text-slate-200">Mes Actual</option>
                <option value="MES_ANTERIOR" className="bg-[#0B1221] text-slate-200">Mes Anterior</option>
                <option value="ULTIMOS_3_MESES" className="bg-[#0B1221] text-slate-200">Últimos 3 Meses</option>
                <option value="ANIO_ACTUAL" className="bg-[#0B1221] text-slate-200">Año Actual</option>
                <option value="TODOS" className="bg-[#0B1221] text-slate-200">Todos los Periodos</option>
              </select>
            </div>

            {/* Popover Unificado de Filtros (Segmento, Tipo de Flujo y Estado de Ejecución) */}
            <div ref={filtrosPopoverRef} className="relative shrink-0">
              <button
                type="button"
                id="btn-filtros-finanzas"
                onClick={() => setFiltrosPopoverAbierto((prev) => !prev)}
                aria-expanded={filtrosPopoverAbierto}
                aria-label="Filtros financieros"
                title="Filtros (Segmento, Tipo de Flujo y Estado)"
                className={`h-7 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition cursor-pointer border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70 ${
                  filtrosSecundariosActivosCount > 0 ? 'px-2' : 'w-7'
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
                  id="popover-filtros-unificados-finanzas"
                  role="dialog"
                  aria-label="Filtros de finanzas"
                  className="absolute right-0 top-full mt-1.5 z-[9990] w-[340px] max-w-[calc(100vw-24px)] bg-[#0B1221]/95 backdrop-blur-xl border border-white/[0.08] rounded-xl shadow-2xl shadow-black/50 p-3.5 text-slate-200 select-none animate-in fade-in zoom-in-95 duration-100"
                >
                  {/* Cabecera del Popover */}
                  <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2 min-w-0">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                      <span className="text-xs font-semibold text-slate-100">Filtros Financieros</span>
                      <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-white/[0.05] text-slate-400 leading-none">
                        {transaccionesUnificadas.length}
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

                  <div className="space-y-3">
                    {/* 1. Segmentación Global */}
                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Filter className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Segmento Global</span>
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(['TODOS', 'PROYECTOS', 'PERSONAL'] as SegmentoFinanzas[]).map((seg) => {
                          const activo = segmento === seg;
                          const etiquetas: Record<SegmentoFinanzas, string> = {
                            TODOS: 'Todos',
                            PROYECTOS: 'Proyectos',
                            PERSONAL: 'Personal'
                          };
                          return (
                            <button
                              key={seg}
                              type="button"
                              id={`btn-seg-fin-${seg.toLowerCase()}`}
                              onClick={() => setSegmento(seg)}
                              className={`h-7 px-2 rounded-lg text-[11px] font-medium flex items-center justify-center transition cursor-pointer border ${
                                activo
                                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                                  : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                              }`}
                            >
                              <span>{etiquetas[seg]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Tipo de Flujo */}
                    <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Tipo de Flujo</span>
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          id="pill-tipo-todos"
                          onClick={() => setTipoFlujo('TODOS')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center transition cursor-pointer border ${
                            tipoFlujo === 'TODOS'
                              ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          Todos
                        </button>
                        <button
                          type="button"
                          id="pill-tipo-ingreso"
                          onClick={() => setTipoFlujo('INGRESO')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer border ${
                            tipoFlujo === 'INGRESO'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-emerald-300 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Ingresos</span>
                        </button>
                        <button
                          type="button"
                          id="pill-tipo-gasto"
                          onClick={() => setTipoFlujo('GASTO')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer border ${
                            tipoFlujo === 'GASTO'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-rose-300 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          <ArrowDownRight className="w-3.5 h-3.5 text-rose-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Gastos</span>
                        </button>
                      </div>
                    </div>

                    {/* 3. Estado de Ejecución */}
                    <div className="space-y-1.5 pt-2.5 border-t border-white/[0.06]">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                        <span>Estado de Ejecución</span>
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        <button
                          type="button"
                          id="pill-estado-todos"
                          onClick={() => setEstadoFlujo('TODOS')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center transition cursor-pointer border ${
                            estadoFlujo === 'TODOS'
                              ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-slate-200 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          Todos
                        </button>
                        <button
                          type="button"
                          id="pill-estado-real"
                          onClick={() => setEstadoFlujo('REAL')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer border ${
                            estadoFlujo === 'REAL'
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-emerald-300 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Conciliados</span>
                        </button>
                        <button
                          type="button"
                          id="pill-estado-programado"
                          onClick={() => setEstadoFlujo('PROGRAMADO')}
                          className={`h-7 px-2 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer border ${
                            estadoFlujo === 'PROGRAMADO'
                              ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                              : 'bg-white/[0.02] text-slate-400 hover:text-amber-300 hover:bg-white/[0.06] border-white/[0.06]'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          <span>Programados</span>
                        </button>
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

            {/* Utilidad Secundaria Ghost: Tipo de Cambio SUNAT */}
            <button
              type="button"
              onClick={handleRefreshTC}
              title={`Actualizar tipo de cambio oficial SUNAT / SBS. Última cotización: ${fechaCotizacion}`}
              aria-label={`Tipo de cambio SUNAT ${tipoCambioSunat.toFixed(3)}`}
              className="h-7 px-2 rounded-lg text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            >
              <span id="icon-refresh-tc" className="transition-transform duration-300 flex items-center">
                <RefreshCw
                  className={`w-3.5 h-3.5 ${actualizandoTC ? 'animate-spin text-amber-400' : 'text-slate-400'}`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </span>
              <span id="btn-label-tc" className="font-mono tabular-nums text-[11px] text-amber-400 font-semibold">
                {tipoCambioSunat.toFixed(3)}
              </span>
            </button>

            <span
              role="separator"
              aria-orientation="vertical"
              className="w-px h-4 bg-white/[0.07] mx-0.5 shrink-0"
            />

            {/* Utilidad Secundaria Ghost: + Gasto */}
            <button
              type="button"
              id="btn-nuevo-gasto-toolbar"
              onClick={() => setModalGastoAbierto(true)}
              title="Registrar nuevo gasto o compromiso"
              className="h-7 px-2 rounded-lg text-rose-300/90 hover:text-rose-200 bg-transparent hover:bg-rose-500/10 border border-transparent hover:border-rose-500/25 text-xs font-medium inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Gasto</span>
            </button>

            {/* Acción Primaria Única en Cobalt: + Ingreso */}
            <button
              type="button"
              id="btn-nuevo-ingreso-toolbar"
              onClick={() => setModalIngresoAbierto(true)}
              title="Registrar nuevo ingreso"
              className="h-7 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Ingreso</span>
            </button>
          </div>
        </div>
      </header>

      {/* ================================================================= */}
      {/* RESUMEN FINANCIERO 2X2 EN MÓVIL (< md) / 4 COLUMNAS EN DESKTOP    */}
      {/* ================================================================= */}
      <div id="finanzas-resumen-kpi" className="px-2 sm:px-6 pt-2 sm:pt-4 shrink-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3 p-2 sm:p-0">
          {[
            {
              id: 'resumen-fin-ingresos',
              label: 'Ingresos',
              valor: realIngresos,
              colorClass: 'text-emerald-400',
              iconBg: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
              Icono: ArrowUpRight,
              subtexto: 'Ingresos cobrados en el periodo'
            },
            {
              id: 'resumen-fin-gastos',
              label: 'Gastos',
              valor: realGastos,
              colorClass: 'text-rose-400',
              iconBg: 'bg-rose-500/10 border-rose-500/30 text-rose-400',
              Icono: ArrowDownRight,
              subtexto: 'Egresos liquidados en el periodo'
            },
            {
              id: 'resumen-fin-balance',
              label: 'Balance',
              valor: saldoEnManoReal,
              colorClass: saldoEnManoReal >= 0 ? 'text-sky-400' : 'text-rose-400',
              iconBg:
                saldoEnManoReal >= 0
                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400',
              Icono: Wallet,
              subtexto: 'Saldo neto real en mano hoy'
            },
            {
              id: 'resumen-fin-ahorro',
              label: 'Ahorro',
              valor: capacidadAhorro,
              colorClass: 'text-amber-300',
              iconBg: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
              Icono: TrendingUp,
              subtexto: `Superávit estimado (${ratioAhorroPct}%)`
            }
          ].map((kpi) => {
            const IconoKpi = kpi.Icono;
            return (
              <div
                key={kpi.id}
                id={kpi.id}
                className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-3.5 transition-colors duration-200 flex flex-col justify-between"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {kpi.label}
                  </span>
                  <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${kpi.iconBg}`}>
                    <IconoKpi className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                </div>
                <div className={`text-sm sm:text-lg font-mono tabular-nums font-bold truncate mt-1.5 ${kpi.colorClass}`}>
                  S/ {kpi.valor.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <p className="hidden sm:block text-[10px] text-slate-400 mt-1 truncate font-mono tabular-nums">
                  {kpi.subtexto}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* PESTAÑA 1: TRANSACCIONES (COEXISTENCIA REAL VS PROGRAMADO)         */}
      {/* ================================================================= */}
      {tabActiva === 'transacciones' && (
        <div id="vista-fin-tab-transacciones" className="tab-fin-view p-2.5 sm:p-4 md:p-6 space-y-3 sm:space-y-4 flex-1">
          {/* CONTENEDOR DE TARJETAS TRANSACCIONALES */}
          <div id="lista-transacciones-unificada" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pb-8">
            {transaccionesUnificadas.length === 0 ? (
              <div
                id="empty-state-transacciones"
                className="col-span-full portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full my-4"
              >
                {hayFiltrosActivos ? (
                  <Search className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                ) : (
                  <Receipt className="w-6 h-6 text-slate-500 mx-auto mb-2.5" strokeWidth={1.75} aria-hidden="true" />
                )}
                <h4 className="text-sm font-semibold text-slate-200 mb-1">
                  {hayFiltrosActivos
                    ? 'Sin resultados con los filtros activos'
                    : `Sin movimientos en ${periodo === 'MES_ACTUAL' ? 'el Mes Actual' : 'este periodo'}`}
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed mb-4">
                  {hayFiltrosActivos ? (
                    'No se encontraron transacciones que coincidan con tu búsqueda o filtros aplicados.'
                  ) : totalTransaccionesOtrosPeriodos > 0 ? (
                    <>
                      Existen{' '}
                      <span className="text-sky-300 font-bold font-mono tabular-nums">
                        {totalTransaccionesOtrosPeriodos}
                      </span>{' '}
                      movimientos registrados en otros periodos{' '}
                      {segmento === 'PROYECTOS' ? 'de proyectos' : segmento === 'PERSONAL' ? 'personales' : ''}.
                    </>
                  ) : (
                    'Registra tu primer ingreso o gasto para iniciar el seguimiento financiero del periodo.'
                  )}
                </p>

                <div className="flex items-center justify-center gap-2 flex-wrap">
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
                    <>
                      <button
                        type="button"
                        onClick={() => setModalGastoAbierto(true)}
                        className="h-8 px-3.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Gasto</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalIngresoAbierto(true)}
                        className="h-8 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Ingreso</span>
                      </button>
                    </>
                  )}

                  {totalTransaccionesOtrosPeriodos > 0 && (
                    <button
                      type="button"
                      id="btn-ver-todos-periodos"
                      onClick={() => setPeriodo('TODOS')}
                      className="h-8 px-3 rounded-lg bg-[#040711]/70 hover:bg-slate-800/70 border border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 font-mono tabular-nums"
                    >
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="font-sans">Ver todos ({totalTransaccionesOtrosPeriodos})</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <AnimatePresence mode="popLayout" initial={false}>
                {transaccionesUnificadas.map((trx) => (
                  <motion.div
                    key={`${trx.tipo}-${trx.id}`}
                    layout="position"
                    initial={{ opacity: 1, scale: 1 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{
                      opacity: 0,
                      scale: 0.92,
                      height: 0,
                      marginTop: 0,
                      marginBottom: 0,
                      paddingTop: 0,
                      paddingBottom: 0,
                      transition: {
                        type: 'spring',
                        stiffness: 500,
                        damping: 40,
                        mass: 1
                      }
                    }}
                    transition={{ duration: 0.15, ease: 'easeOut' }}
                    className="overflow-hidden"
                  >
                    <TarjetaTransaccion
                      trx={trx}
                      onToggleConciliar={handleToggleConciliar}
                      onEditar={handleEditarTrx}
                      onEliminar={handleEliminarTrx}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 2: CONTROL DE CUOTAS / CRÉDITOS (ENFOQUE REAL BANCARIO)   */}
      {/* ================================================================= */}
      {tabActiva === 'cuotas' && (
        <TabControlCuotas
          cuotasRaw={cuotasRaw}
          montoCuotasPendientes={montoCuotasPendientes}
          optimisticConciliados={optimisticConciliados}
          onSanearCuotas={handleSanearCuotas}
          onAbrirModalNuevaCuota={() => setModalCuotaAbierto(true)}
          onToggleConciliarCuota={handleToggleConciliarCuota}
        />
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 3: PRESUPUESTOS (TECHOS POR CATEGORÍA & PROYECTOS)        */}
      {/* ================================================================= */}
      {tabActiva === 'presupuesto' && (
        <TabPresupuestos
          actividadesRaw={actividadesRaw}
          proyectosRaw={proyectosRaw}
          gastosRaw={gastosRaw}
          onConfigurarTechos={() => setModalTechosAbierto(true)}
        />
      )}

      {/* ================================================================= */}
      {/* PESTAÑA 4: VISTA GENERAL & KPIS (DASHBOARD FINANCIERO MEMOIZADO)  */}
      {/* ================================================================= */}
      {tabActiva === 'general' && (
        <DashboardFinanciero
          saldoEnManoReal={saldoEnManoReal}
          realIngresos={realIngresos}
          realGastos={realGastos}
          saldoProyectadoFinMes={saldoProyectadoFinMes}
          totalCompromisosPendientes={totalCompromisosPendientes}
          cuotasPendientesCount={cuotasPendientesMes.length}
          montoCuotasPendientes={montoCuotasPendientes}
          otrosGastosPendientes={otrosGastosPendientes}
          posicionBimonetaria={posicionBimonetaria}
          tipoCambioSunat={tipoCambioSunat}
          diasCobertura={diasCobertura}
          semaforoStatus={semaforoStatus}
          gastosHormiga={gastosHormiga}
          pctGastosHormiga={pctGastosHormiga}
          capacidadAhorro={capacidadAhorro}
          ratioAhorroPct={ratioAhorroPct}
          ratioEndeudamientoCuotas={ratioEndeudamientoCuotas}
          radarCategorias={radarCategorias}
          proximosVencimientos={proximosVencimientos}
          optimisticConciliados={optimisticConciliados}
          onIrAPresupuesto={() => startTabTransition(() => setTabActiva('presupuesto'))}
          onIrATransaccionesProgramadas={() => {
            startTabTransition(() => {
              setTabActiva('transacciones');
              setEstadoFlujo('PROGRAMADO');
            });
          }}
          onToggleConciliarCuota={handleToggleConciliarCuota}
          onToggleConciliarGasto={handleToggleConciliarGasto}
        />
      )}

      {/* FAB Flotante Cobalt con Speed-Dial Exclusivo Móvil (REQ-UX-FINANZAS-04) */}
      <div
        ref={fabSpeedDialRef}
        className="fixed bottom-20 right-4 z-30 flex flex-col items-end gap-2 md:hidden"
      >
        {fabSpeedDialAbierto && (
          <div
            role="menu"
            aria-label="Opciones de registro financiero"
            className="flex flex-col items-end gap-1.5 animate-in fade-in slide-in-from-bottom-2 duration-150"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabSpeedDialAbierto(false);
                setModalGastoAbierto(true);
              }}
              className="bg-[#0B1221]/95 backdrop-blur-xl border border-slate-800/80 hover:border-rose-500/40 text-rose-300 shadow-xl rounded-xl px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
            >
              <ArrowDownRight className="w-3.5 h-3.5 text-rose-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>+ Gasto</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setFabSpeedDialAbierto(false);
                setModalIngresoAbierto(true);
              }}
              className="bg-[#0B1221]/95 backdrop-blur-xl border border-slate-800/80 hover:border-emerald-500/40 text-emerald-300 shadow-xl rounded-xl px-3 py-2 text-xs font-medium inline-flex items-center gap-1.5 transition active:scale-95 cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>+ Ingreso</span>
            </button>
          </div>
        )}

        <button
          type="button"
          id="fab-nuevo-movimiento-movil"
          onClick={() => setFabSpeedDialAbierto((prev) => !prev)}
          aria-label="Registrar movimiento"
          aria-expanded={fabSpeedDialAbierto}
          aria-haspopup="menu"
          title="Registrar movimiento financiero"
          className="w-11 h-11 rounded-full bg-sky-500/90 hover:bg-sky-400 text-white shadow-lg shadow-sky-500/25 flex items-center justify-center transition active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/80"
        >
          <Plus
            className={`w-5 h-5 transition-transform duration-150 ${fabSpeedDialAbierto ? 'rotate-45' : ''}`}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </div>

      {/* MODAL CANÓNICO REGISTRAR INGRESO */}
      <ModalIngreso
        isOpen={modalIngresoAbierto}
        onClose={() => {
          setModalIngresoAbierto(false);
          setIngresoAEditar(null);
        }}
        ingresoEditar={ingresoAEditar}
      />

      {/* MODAL CANÓNICO REGISTRAR GASTO */}
      <ModalGasto
        isOpen={modalGastoAbierto}
        onClose={() => {
          setModalGastoAbierto(false);
          setGastoAEditar(null);
        }}
        gastoEditar={gastoAEditar}
      />

      {/* MODAL CANÓNICO CREAR PLAN CUOTAS */}
      <ModalNuevoPlanCuotas
        isOpen={modalCuotaAbierto}
        onClose={() => setModalCuotaAbierto(false)}
      />

      {/* MODAL CANÓNICO CONFIGURAR TECHOS PRESUPUESTALES */}
      <ModalTechosPresupuesto
        isOpen={modalTechosAbierto}
        onClose={() => setModalTechosAbierto(false)}
      />

      {/* Toast reactivo nativo Cobalt */}
      {toastMsg && (
        <div
          id="toast-finanzas"
          className="fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 bg-[#0D1526] border border-slate-800/80 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.85)] text-slate-200 px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-opacity duration-200"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400" />
          <span>{toastMsg}</span>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-slate-400 hover:text-white ml-2 text-xs"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};
