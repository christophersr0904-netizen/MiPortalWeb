import React, { useState, useMemo, useDeferredValue, useEffect, useTransition, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { SPRING_IOS_TIGHT, SPRING_SNAPPY } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import { actualizarGasto, eliminarGasto } from '../../services/gastosService';
import { actualizarIngreso, eliminarIngreso } from '../../services/ingresosService';
import { conciliarCuotaConGasto, eliminarCuota, revertirCuotaYGasto } from '../../services/cuotasService';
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
  Filter,
  Pencil,
  AlertTriangle,
  FileEdit,
  Repeat
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, obtenerConfiguracion, guardarConfiguracion } from '../../db/db';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { ModalGasto } from '../Modals/ModalGasto';
import { ModalIngreso } from '../Modals/ModalIngreso';
import { ModalNuevoPlanCuotas } from '../Modals/ModalNuevoPlanCuotas';
import {
  ModalTechosPresupuesto,
  obtenerTechosConfigurados,
  EVENT_TECHOS_UPDATED
} from '../Modals/ModalTechosPresupuesto';
import { QuickPayStrip } from '../Finanzas/QuickPayStrip';
import { ModalPagoRapidoPlantilla } from '../Finanzas/ModalPagoRapidoPlantilla';
import { ModalGestionPlantillas } from '../Finanzas/ModalGestionPlantillas';
import { ModalGestorRecurrencias } from '../Finanzas/ModalGestorRecurrencias';
import { CentroAlertasFinancieras } from '../Finanzas/CentroAlertasFinancieras';
import { ModalEstadoCuentaCiclo } from '../Finanzas/ModalEstadoCuentaCiclo';
import { materializarRecurrenciasPendientes } from '../../services/recurrenciaFinancieraService';
import { calcularFlujoCajaPorPeriodos } from '../../utils/flujoCajaHelpers';
import {
  generarAlertasFinancierasProactivas,
  type AlertaFinanciera
} from '../../utils/alertasFinancierasHelpers';
import {
  PLANTILLAS_GASTO_CONFIG_KEY,
  GASTOS_POR_DETALLAR_CONFIG_KEY,
  DEFAULT_PLANTILLAS_GASTO,
  normalizarPlantillasGasto,
  normalizarIdsPorDetallar,
  agregarIdPorDetallar,
  agruparTransaccionesPorDia,
  type PlantillaGastoRapido
} from '../../utils/plantillasGastoHelpers';
import { TarjetaTransaccion } from '../PMO/TarjetaTransaccion';
import type { TransaccionUnificada } from '../PMO/TarjetaTransaccion';
import { DashboardFinanciero } from '../Finanzas/DashboardFinanciero';
import { TabControlCuotas } from '../Finanzas/TabControlCuotas';
import { TabPresupuestos } from '../Finanzas/TabPresupuestos';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import type {
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord,
  ReglaRecurrenciaFinancieraRecord,
  ProyectoRecord,
  ActividadPersonal
} from '../../types';

interface FinanzasLiveSnapshot {
  gastos: GastoRecord[];
  ingresos: IngresoRecord[];
  cuotas: CuotaRecord[];
  cuentas: CuentaFinancieraRecord[];
  transferencias: TransferenciaFinancieraRecord[];
  reglas: ReglaRecurrenciaFinancieraRecord[];
  proyectos: ProyectoRecord[];
  actividades: ActividadPersonal[];
}

const EMPTY_FINANZAS_DATA: FinanzasLiveSnapshot = {
  gastos: [],
  ingresos: [],
  cuotas: [],
  cuentas: [],
  transferencias: [],
  reglas: [],
  proyectos: [],
  actividades: []
};

function leerCampoTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

import {
  type SegmentoFinanzas,
  type PeriodoFinanzas,
  type TipoCambioConfig,
  TIPO_CAMBIO_CONFIG_KEY,
  DEFAULT_TIPO_CAMBIO,
  esGastoDeProyecto,
  esIngresoDeProyecto,
  coincideFechaConPeriodo,
  convertirAPen,
  calcularDiasDelPeriodo
} from '../../utils/finanzasHelpers';

export { esGastoDeProyecto, esIngresoDeProyecto, coincideFechaConPeriodo };
export type { SegmentoFinanzas, PeriodoFinanzas };

type TabFinanzas = 'transacciones' | 'cuotas' | 'presupuesto' | 'general';
type TipoFlujo = 'TODOS' | 'INGRESO' | 'GASTO';
type EstadoFlujo = 'TODOS' | 'REAL' | 'PROGRAMADO';

export interface ViewFinanzasProps {
  onNavegarCalendarioFecha?: (fecha: string, tareaId?: string) => void;
}

export const ViewFinanzas: React.FC<ViewFinanzasProps> = ({
  onNavegarCalendarioFecha: _onNavegarCalendarioFecha
}) => {
  const [tabActiva, setTabActiva] = useState<TabFinanzas>('transacciones');
  const [, startTabTransition] = useTransition();
  const [segmento, setSegmento] = useState<SegmentoFinanzas>('TODOS');
  const [periodo, setPeriodo] = useState<PeriodoFinanzas>('MES_ACTUAL');
  const [tipoCambioSunat, setTipoCambioSunat] = useState<number>(DEFAULT_TIPO_CAMBIO.usd);
  const [tipoCambioEur, setTipoCambioEur] = useState<number>(DEFAULT_TIPO_CAMBIO.eur);
  const [fechaCotizacion, setFechaCotizacion] = useState<string>('Referencia local');
  const [actualizandoTC, setActualizandoTC] = useState(false);
  const [tcManualPopoverAbierto, setTcManualPopoverAbierto] = useState(false);
  const [tcUsdInput, setTcUsdInput] = useState<string>(DEFAULT_TIPO_CAMBIO.usd.toFixed(3));
  const [tcEurInput, setTcEurInput] = useState<string>(DEFAULT_TIPO_CAMBIO.eur.toFixed(3));
  const tcPopoverRef = useRef<HTMLDivElement>(null);

  // UI Optimista de Conciliación instantánea (0ms de latencia)
  const [optimisticConciliados, setOptimisticConciliados] = useState<Record<string, boolean>>({});

  // Filtros Unificados (Segmento, Tipo Flujo, Estado y Búsqueda)
  const [tipoFlujo, setTipoFlujo] = useState<TipoFlujo>('TODOS');
  const [estadoFlujo, setEstadoFlujo] = useState<EstadoFlujo>('TODOS');
  const [busquedaTrx, setBusquedaTrx] = useState<string>('');
  const [busquedaMovilAbierta, setBusquedaMovilAbierta] = useState(false);
  const [soloPorDetallar, setSoloPorDetallar] = useState(false);
  const [filtrosPopoverAbierto, setFiltrosPopoverAbierto] = useState(false);
  const filtrosPopoverRef = useRef<HTMLDivElement>(null);
  const [esPantallaMovil, setEsPantallaMovil] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const deferredBusquedaTrx = useDeferredValue(busquedaTrx);

  // Plantillas Rápidas de 1 Toque y Cola "Por detallar"
  const [plantillasRapidas, setPlantillasRapidas] = useState<PlantillaGastoRapido[]>(DEFAULT_PLANTILLAS_GASTO);
  const [plantillaActivaPago, setPlantillaActivaPago] = useState<PlantillaGastoRapido | null>(null);
  const [modalGestionPlantillasAbierto, setModalGestionPlantillasAbierto] = useState(false);
  const [modalRecurrenciasAbierto, setModalRecurrenciasAbierto] = useState(false);
  const [alertasExpandido, setAlertasExpandido] = useState(false);
  const [cuentaEstadoDesdeAlerta, setCuentaEstadoDesdeAlerta] = useState<CuentaFinancieraRecord | null>(null);
  const [idsPorDetallar, setIdsPorDetallar] = useState<string[]>([]);
  const [techosVersion, setTechosVersion] = useState(0);
  const recurrenciasMaterializadasRef = useRef(false);
  const conciliandoIdsRef = useRef<Set<string>>(new Set());
  const saneandoCuotasRef = useRef(false);
  const tcAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const handleTechosUpdated = () => setTechosVersion((v) => v + 1);
    window.addEventListener(EVENT_TECHOS_UPDATED, handleTechosUpdated);
    return () => {
      window.removeEventListener(EVENT_TECHOS_UPDATED, handleTechosUpdated);
      tcAbortRef.current?.abort();
    };
  }, []);

  // Materialización idempotente de pagos/ingresos fijos al montar (1 sola vez, no bloqueante)
  useEffect(() => {
    if (recurrenciasMaterializadasRef.current) return;
    recurrenciasMaterializadasRef.current = true;
    void materializarRecurrenciasPendientes().catch((err) => {
      if (import.meta.env.DEV) console.warn('[ViewFinanzas] Aviso en materialización de recurrencias:', err);
    });
  }, []);

  useEffect(() => {
    const handleResize = () => setEsPantallaMovil(window.innerWidth < 640);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Hidratar Plantillas Rápidas e IDs Por Detallar desde configuracion_usuario
  useEffect(() => {
    let activo = true;
    obtenerConfiguracion<PlantillaGastoRapido[]>(PLANTILLAS_GASTO_CONFIG_KEY, DEFAULT_PLANTILLAS_GASTO)
      .then((raw) => {
        if (!activo) return;
        setPlantillasRapidas(normalizarPlantillasGasto(raw));
      })
      .catch(() => {});

    obtenerConfiguracion<string[]>(GASTOS_POR_DETALLAR_CONFIG_KEY, [])
      .then((raw) => {
        if (!activo) return;
        setIdsPorDetallar(normalizarIdsPorDetallar(raw));
      })
      .catch(() => {});

    const handlePorDetallarUpdated = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) {
        setIdsPorDetallar(normalizarIdsPorDetallar(detail));
      } else {
        obtenerConfiguracion<string[]>(GASTOS_POR_DETALLAR_CONFIG_KEY, [])
          .then((raw) => {
            if (!activo) return;
            setIdsPorDetallar(normalizarIdsPorDetallar(raw));
          })
          .catch(() => {});
      }
    };
    window.addEventListener('pmo:por-detallar-updated', handlePorDetallarUpdated);
    return () => {
      activo = false;
      window.removeEventListener('pmo:por-detallar-updated', handlePorDetallarUpdated);
    };
  }, []);

  const handleGuardarPlantillasRapidas = useCallback(async (nuevas: PlantillaGastoRapido[]) => {
    const norm = normalizarPlantillasGasto(nuevas);
    setPlantillasRapidas(norm);
    await guardarConfiguracion(PLANTILLAS_GASTO_CONFIG_KEY, norm);
    void syncManager.syncPendingRecords().catch(() => {});
  }, []);

  const handleGastoRapidoRegistrado = useCallback(async (gastoId: string, marcarPorDetallar: boolean) => {
    if (!marcarPorDetallar) return;
    setIdsPorDetallar((prev) => {
      const next = agregarIdPorDetallar(prev, gastoId);
      void guardarConfiguracion(GASTOS_POR_DETALLAR_CONFIG_KEY, next)
        .then(() => syncManager.syncPendingRecords().catch(() => {}));
      return next;
    });
  }, []);

  const limpiarFiltros = useCallback(() => {
    setBusquedaTrx('');
    setBusquedaMovilAbierta(false);
    setTipoFlujo('TODOS');
    setEstadoFlujo('TODOS');
    setSegmento('TODOS');
    setPeriodo('MES_ACTUAL');
    setSoloPorDetallar(false);
    setFiltrosPopoverAbierto(false);
  }, []);

  // Cierre LIFO con Escape y clic fuera del Popover Unificado de Filtros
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
      if (esPantallaMovil) return;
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
  }, [filtrosPopoverAbierto, esPantallaMovil]);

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
  const [cuotaAEditar, setCuotaAEditar] = useState<CuotaRecord | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Hidratar Tipo de Cambio persistido desde configuracion_usuario
  useEffect(() => {
    let activo = true;
    obtenerConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, DEFAULT_TIPO_CAMBIO)
      .then((cfg) => {
        if (!activo || !cfg) return;
        const usdVal = Number(cfg.usd);
        const eurVal = Number(cfg.eur);
        if (Number.isFinite(usdVal) && usdVal > 0) {
          setTipoCambioSunat(usdVal);
          setTcUsdInput(usdVal.toFixed(3));
        }
        if (Number.isFinite(eurVal) && eurVal > 0) {
          setTipoCambioEur(eurVal);
          setTcEurInput(eurVal.toFixed(3));
        }
        if (cfg.updated_at) {
          const dt = new Date(cfg.updated_at);
          if (!Number.isNaN(dt.getTime())) {
            setFechaCotizacion(dt.toLocaleString('es-PE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }));
          }
        }
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, []);

  // Cierre LIFO con Escape y clic fuera del Popover de TC manual
  useEffect(() => {
    if (!tcManualPopoverAbierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        setTcManualPopoverAbierto(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (tcPopoverRef.current && !tcPopoverRef.current.contains(e.target as Node)) {
        setTcManualPopoverAbierto(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [tcManualPopoverAbierto]);

  const { estaOculto, programarEliminacion, hiddenIdsSet } = useUndoDelete();

  // Auto-dismiss del toast reactivo
  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Consulta consolidada única en Dexie vía Promise.all síncrono (8 -> 1 useLiveQuery, REQ-FINANZAS-13)
  const finanzasLive =
    useLiveQuery(
      async (): Promise<FinanzasLiveSnapshot> => {
        const [
          gastos,
          ingresos,
          cuotas,
          cuentas,
          transferencias,
          reglas,
          proyectos,
          actividades
        ] = await Promise.all([
          db.gastos.orderBy('fecha_gasto').reverse().toArray(),
          db.ingresos.orderBy('fecha_ingreso').reverse().toArray(),
          db.cuotas.orderBy('fecha_vencimiento').toArray(),
          db.cuentas_financieras.toArray(),
          db.transferencias_financieras.orderBy('fecha').reverse().toArray(),
          db.reglas_recurrencia_financiera.toArray(),
          db.proyectos.toArray(),
          db.actividades_personales.toArray()
        ]);
        return { gastos, ingresos, cuotas, cuentas, transferencias, reglas, proyectos, actividades };
      },
      [],
      EMPTY_FINANZAS_DATA
    ) ?? EMPTY_FINANZAS_DATA;

  const rawGastosLive = finanzasLive.gastos;
  const rawIngresosLive = finanzasLive.ingresos;
  const rawCuotasLive = finanzasLive.cuotas;
  const rawCuentasLive = finanzasLive.cuentas;
  const rawTransferenciasLive = finanzasLive.transferencias;
  const rawReglasRecurrenciaLive = finanzasLive.reglas;
  const rawProyectosLive = finanzasLive.proyectos;
  const rawActividadesLive = finanzasLive.actividades;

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

  // Actualización real de Tipo de Cambio (open.er-api.com con timeout 4s y fallback offline)
  const handleRefreshTC = async () => {
    if (actualizandoTC) return;
    setActualizandoTC(true);
    tcAbortRef.current?.abort();
    const controller = new AbortController();
    tcAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetch('https://open.er-api.com/v6/latest/USD', {
        signal: controller.signal
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const rawJson: unknown = await resp.json();
      if (!rawJson || typeof rawJson !== 'object') {
        throw new Error('Respuesta JSON de cotización inválida');
      }
      const rates = (rawJson as { rates?: unknown }).rates;
      if (!rates || typeof rates !== 'object') {
        throw new Error('Estructura de tasas de cambio inválida');
      }
      const ratesMap = rates as Record<string, unknown>;
      const ratePen = Number(ratesMap.PEN);
      const rateEur = Number(ratesMap.EUR);
      if (!Number.isFinite(ratePen) || ratePen < 0.5 || ratePen > 25) {
        throw new Error('Cotización PEN fuera de rango');
      }

      const nuevoUsd = Number(ratePen.toFixed(3));
      const eurCalculado = Number.isFinite(rateEur) && rateEur > 0 ? ratePen / rateEur : NaN;
      const nuevoEur = Number.isFinite(eurCalculado) && eurCalculado >= 0.5 && eurCalculado <= 25
        ? Number(eurCalculado.toFixed(3))
        : tipoCambioEur;
      const nowIso = new Date().toISOString();

      setTipoCambioSunat(nuevoUsd);
      setTipoCambioEur(nuevoEur);
      setTcUsdInput(nuevoUsd.toFixed(3));
      setTcEurInput(nuevoEur.toFixed(3));
      setFechaCotizacion(new Date(nowIso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) + ' (API ER)');

      await guardarConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, {
        usd: nuevoUsd,
        eur: nuevoEur,
        updated_at: nowIso
      });
      void syncManager.syncPendingRecords().catch(() => {});
      setToastMsg(`Tipo de cambio actualizado: USD S/ ${nuevoUsd.toFixed(3)} · EUR S/ ${nuevoEur.toFixed(3)}`);
    } catch {
      setTcUsdInput(tipoCambioSunat.toFixed(3));
      setTcEurInput(tipoCambioEur.toFixed(3));
      setTcManualPopoverAbierto(true);
      setToastMsg('Sin conexión para cotización automática. Puedes ajustar el TC manualmente.');
    } finally {
      window.clearTimeout(timeoutId);
      setActualizandoTC(false);
    }
  };

  const handleGuardarTCManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const usdVal = Number(parseFloat(tcUsdInput).toFixed(3));
    const eurVal = Number(parseFloat(tcEurInput).toFixed(3));
    if (
      !Number.isFinite(usdVal) ||
      usdVal < 0.5 ||
      usdVal > 25 ||
      !Number.isFinite(eurVal) ||
      eurVal < 0.5 ||
      eurVal > 25
    ) {
      setToastMsg('Ingresa valores numéricos válidos entre 0.50 y 25.00 para USD y EUR.');
      return;
    }
    const nowIso = new Date().toISOString();
    setTipoCambioSunat(usdVal);
    setTipoCambioEur(eurVal);
    setFechaCotizacion(new Date(nowIso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) + ' (Manual)');
    setTcManualPopoverAbierto(false);
    await guardarConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, {
      usd: usdVal,
      eur: eurVal,
      updated_at: nowIso
    });
    void syncManager.syncPendingRecords().catch(() => {});
    setToastMsg(`TC guardado: USD S/ ${usdVal.toFixed(3)} · EUR S/ ${eurVal.toFixed(3)}`);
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

  // 1. Acumulador O(N) de Gastos (Real, Pendientes, Hormiga, Posición Multimoneda Real y Radar)
  const totalesGastos = useMemo(() => {
    let real = 0;
    let pendientes = 0;
    let hormiga = 0;
    let usd = 0;
    let eur = 0;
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
        // Desglose Multimoneda solo sobre montos reales conciliados (sin mezclar EUR en PEN)
        if (g.moneda_original === 'USD') {
          usd += montoOrig;
        } else if (g.moneda_original === 'EUR') {
          eur += montoOrig;
        } else {
          pen += (montoOrig || montoPen);
        }
      } else if (est === 'PENDIENTE' || est === 'PROGRAMADO') {
        pendientes += montoPen;
      }

      // Gastos Hormiga (<= S/ 25 o conceptos recurrentes de bajo importe)
      const cat = (g.categoria_gasto || '').toLowerCase();
      const desc = (g.descripcion_gasto || '').toLowerCase();
      if ((montoPen > 0 && montoPen <= 25) || cat.includes('hormiga') || desc.includes('antojo') || desc.includes('snack') || desc.includes('café')) {
        hormiga += montoPen;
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
      gastosEUR: eur,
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

  // 2. Acumulador O(N) de Ingresos (Real, Pendientes y Desglose Multimoneda Real)
  const totalesIngresos = useMemo(() => {
    let real = 0;
    let pendientes = 0;
    let usd = 0;
    let eur = 0;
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
        if (i.moneda_original === 'USD') {
          usd += montoOrig;
        } else if (i.moneda_original === 'EUR') {
          eur += montoOrig;
        } else {
          pen += (montoOrig || montoPen);
        }
      } else if (est === 'PENDIENTE' || est === 'PROGRAMADO') {
        pendientes += montoPen;
      }
    }

    return {
      realIngresos: real,
      ingresosPendientes: pendientes,
      ingresosUSD: usd,
      ingresosEUR: eur,
      ingresosPEN: pen
    };
  }, [ingresosFiltrados, optimisticConciliados]);

  const { realIngresos, ingresosPendientes } = totalesIngresos;

  // 3. Saldo en Mano Real Hoy
  const saldoEnManoReal = useMemo(() => realIngresos - realGastos, [realIngresos, realGastos]);

  // 4. Compromisos y Cuotas Pendientes (Separación estricta: Periodo vs Deuda Total)
  const { cuotasPendientesMes, montoCuotasPendientes } = useMemo(() => {
    const hoy = new Date();
    const mesHoy = hoy.getMonth();
    const anioHoy = hoy.getFullYear();
    const mesAnt = mesHoy === 0 ? 11 : mesHoy - 1;
    const anioAnt = mesHoy === 0 ? anioHoy - 1 : anioHoy;

    const pendientesPeriodo: CuotaRecord[] = [];
    let montoPeriodo = 0;
    let montoDeudaTotal = 0;

    for (const c of cuotasRaw) {
      const esPagado = optimisticConciliados[c.id] !== undefined
        ? optimisticConciliados[c.id]
        : (c.estado_cuota || '').toUpperCase() === 'PAGADO';
      if (!esPagado) {
        const montoPen = convertirAPen(Number(c.monto_cuota || 0), c.moneda, tipoCambioSunat, tipoCambioEur);
        montoDeudaTotal += montoPen;
        if (coincideFechaConPeriodo(c.fecha_vencimiento, periodo, mesHoy, anioHoy, mesAnt, anioAnt)) {
          pendientesPeriodo.push(c);
          montoPeriodo += montoPen;
        }
      }
    }
    return {
      cuotasPendientesMes: pendientesPeriodo,
      montoCuotasPendientes: montoPeriodo,
      montoCuotasDeudaTotal: montoDeudaTotal
    };
  }, [cuotasRaw, optimisticConciliados, tipoCambioSunat, tipoCambioEur, periodo]);

  const totalCompromisosPendientes = useMemo(
    () => montoCuotasPendientes + otrosGastosPendientes,
    [montoCuotasPendientes, otrosGastosPendientes]
  );

  // 5. Saldo Proyectado a Fin de Mes
  const saldoProyectadoFinMes = useMemo(
    () => saldoEnManoReal + ingresosPendientes - totalCompromisosPendientes,
    [saldoEnManoReal, ingresosPendientes, totalCompromisosPendientes]
  );

  // 6. Posición Multimoneda Real (PEN/USD/EUR) O(1)
  const posicionBimonetaria = useMemo(() => ({
    totalPEN: totalesIngresos.ingresosPEN - totalesGastos.gastosPEN,
    totalUSD: totalesIngresos.ingresosUSD - totalesGastos.gastosUSD,
    totalEUR: totalesIngresos.ingresosEUR - totalesGastos.gastosEUR
  }), [totalesIngresos, totalesGastos]);

  // ==========================================
  // CÁLCULOS 2: 5 BENTO CARDS DE SALUD FINANCIERA
  // ==========================================

  // 1. Semáforo de Liquidez (dividido por los días reales del periodo seleccionado)
  const gastoDiarioPromedio = useMemo(() => {
    const totalEgresos = realGastos + totalCompromisosPendientes;
    const diasPeriodo = calcularDiasDelPeriodo(periodo, new Date());
    return totalEgresos > 0 ? totalEgresos / diasPeriodo : 1;
  }, [realGastos, totalCompromisosPendientes, periodo]);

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
    hoy.setHours(0, 0, 0, 0);
    const hoyMs = hoy.getTime();
    const oneDayMs = 86400000;
    const parseLocalMs = (fechaIso: string) => {
      const limpia = fechaIso.split('T')[0];
      return new Date(`${limpia}T00:00:00`).getTime();
    };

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
      const fMs = parseLocalMs(fStr);
      const diffDias = Math.round((fMs - hoyMs) / oneDayMs);
      if (diffDias >= -5 && diffDias <= 15) {
        items.push({
          id: c.id,
          tipo: 'CUOTA',
          codigo: c.codigo_legado || 'CUO',
          concepto: `Cuota ${c.numero_cuota}/${c.total_cuotas} - ${c.entidad_financiera}`,
          entidad: c.entidad_financiera,
          fecha: fStr,
          diasRestantes: diffDias,
          montoPen: convertirAPen(Number(c.monto_cuota || 0), c.moneda, tipoCambioSunat, tipoCambioEur),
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
      const fMs = parseLocalMs(fStr);
      const diffDias = Math.round((fMs - hoyMs) / oneDayMs);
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
  }, [cuotasRaw, gastosRaw, tipoCambioSunat, tipoCambioEur, optimisticConciliados]);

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

  // Alternar conciliación con UI Optimista instantánea (0ms) + lock síncrono por ID
  const handleToggleConciliar = useCallback(async (trx: TransaccionUnificada) => {
    if (conciliandoIdsRef.current.has(trx.id)) return;
    conciliandoIdsRef.current.add(trx.id);
    const nuevoEstado = !trx.esConciliado;
    setOptimisticConciliados((prev) => ({ ...prev, [trx.id]: nuevoEstado }));

    try {
      if (trx.tipo === 'INGRESO') {
        await actualizarIngreso(trx.id, {
          estado_cobro: nuevoEstado ? 'COBRADO' : 'PENDIENTE'
        });
      } else {
        await actualizarGasto(trx.id, {
          estado_pago: nuevoEstado ? 'PAGADO' : 'PENDIENTE'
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
    } finally {
      conciliandoIdsRef.current.delete(trx.id);
    }
  }, []);

  // Conciliar cuota con UI Optimista instantánea (0ms) + lock síncrono + paridad atómica Cuota <-> Gasto
  const handleToggleConciliarCuota = useCallback(async (cuotaId: string, estadoActual: string) => {
    if (conciliandoIdsRef.current.has(cuotaId)) return;
    conciliandoIdsRef.current.add(cuotaId);
    const estadoReal = (estadoActual || '').toUpperCase() === 'PAGADO';
    const nuevoEstado = !estadoReal;

    setOptimisticConciliados((prev) => ({ ...prev, [cuotaId]: nuevoEstado }));

    try {
      if (nuevoEstado) {
        await conciliarCuotaConGasto(cuotaId, {
          tcUsd: tipoCambioSunat,
          tcEur: tipoCambioEur,
          fechaPago: formatFechaIsoLocal(new Date())
        });
      } else {
        await revertirCuotaYGasto(cuotaId, 'PENDIENTE');
      }
      void syncManager.sincronizarTodo().catch(() => {});
    } catch {
      // Rollback
      setOptimisticConciliados((prev) => {
        const copy = { ...prev };
        delete copy[cuotaId];
        return copy;
      });
    } finally {
      conciliandoIdsRef.current.delete(cuotaId);
    }
  }, [tipoCambioSunat, tipoCambioEur]);

  // Conciliar gasto desde widget de Dashboard
  const handleToggleConciliarGasto = useCallback((gastoId: string) => {
    const gasto = gastosRaw.find((g) => g.id === gastoId);
    if (!gasto) return;
    const est = (gasto.estado_pago || '').toUpperCase();
    const esConciliadoReal = est === 'PAGADO' || est === 'REAL';
    const esConciliado = optimisticConciliados[gastoId] !== undefined
      ? optimisticConciliados[gastoId]
      : esConciliadoReal;

    void handleToggleConciliar({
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
  }, [gastosRaw, optimisticConciliados, handleToggleConciliar]);

  // Edición de transacciones
  const handleEditarTrx = useCallback((trx: TransaccionUnificada) => {
    if (trx.tipo === 'GASTO') {
      setGastoAEditar(trx.raw as GastoRecord);
      setModalGastoAbierto(true);
    } else {
      setIngresoAEditar(trx.raw as IngresoRecord);
      setModalIngresoAbierto(true);
    }
  }, []);

  // Eliminación con búfer de deshacer y borrado optimista en 0ms
  const handleEliminarTrx = useCallback((trx: TransaccionUnificada) => {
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
  }, [programarEliminacion]);

  // Editar y Eliminar Cuotas (con búfer Undo)
  const handleEditarCuota = useCallback((cuota: CuotaRecord) => {
    setCuotaAEditar(cuota);
    setModalCuotaAbierto(true);
  }, []);

  const handleEliminarCuota = useCallback((cuota: CuotaRecord) => {
    programarEliminacion({
      tabla: 'cuotas',
      id: cuota.id,
      idsSecundarios: cuota.codigo_legado ? [cuota.codigo_legado] : [],
      etiqueta: `Cuota ${cuota.numero_cuota}/${cuota.total_cuotas} - ${cuota.entidad_financiera}`,
      tipo: 'CUOTA',
      commit: async () => {
        await eliminarCuota(cuota.id);
      }
    });
  }, [programarEliminacion]);

  // Saneamiento real de cuotas: estados vencidos, montos/monedas inválidas e id_credito_padre
  const handleSanearCuotas = useCallback(async () => {
    if (saneandoCuotasRef.current) return;
    saneandoCuotasRef.current = true;
    try {
      const todas = await db.cuotas.toArray();
    const hoyIso = formatFechaIsoLocal(new Date());
    const nowIso = new Date().toISOString();
    const padresPorFirma = new Map<string, string>();
    let corregidas = 0;

    for (const c of todas) {
      if (c.id_credito_padre) {
        const firma = `${(c.entidad_financiera || '').trim().toLowerCase()}|${c.total_cuotas}`;
        if (!padresPorFirma.has(firma)) {
          padresPorFirma.set(firma, c.id_credito_padre);
        }
      }
    }

    for (const c of todas) {
      const cambios: Partial<CuotaRecord> = {};
      const estadoUpper = (c.estado_cuota || '').toUpperCase();
      const fechaVenc = (c.fecha_vencimiento || '').split('T')[0];

      if (estadoUpper !== 'PAGADO') {
        if (fechaVenc && fechaVenc < hoyIso && estadoUpper !== 'VENCIDO') {
          cambios.estado_cuota = 'VENCIDO';
        } else if ((!fechaVenc || fechaVenc >= hoyIso) && estadoUpper === 'VENCIDO') {
          cambios.estado_cuota = 'PENDIENTE';
        } else if (estadoUpper !== 'PENDIENTE' && estadoUpper !== 'VENCIDO') {
          cambios.estado_cuota = 'PENDIENTE';
        }
      }

      const montoNum = Number(c.monto_cuota);
      if (!Number.isFinite(montoNum) || montoNum < 0) {
        cambios.monto_cuota = 0;
      }

      if (c.moneda !== 'PEN' && c.moneda !== 'USD') {
        cambios.moneda = 'PEN';
      }

      if (!c.id_credito_padre) {
        const firma = `${(c.entidad_financiera || '').trim().toLowerCase()}|${c.total_cuotas}`;
        let padreId = padresPorFirma.get(firma);
        if (!padreId) {
          padreId = generateSafeUUID();
          padresPorFirma.set(firma, padreId);
        }
        cambios.id_credito_padre = padreId;
      }

      if (Object.keys(cambios).length > 0) {
        await db.cuotas.update(c.id, {
          ...cambios,
          version: (c.version || 1) + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
        corregidas += 1;
      }
    }

    if (corregidas > 0) {
      void syncManager.syncPendingRecords().catch(() => {});
      setToastMsg(`Saneamiento completado: ${corregidas} ${corregidas === 1 ? 'cuota corregida' : 'cuotas corregidas'}.`);
    } else {
      setToastMsg('Auditoría de cuotas completada: 0 incidencias detectadas.');
    }
    } finally {
      saneandoCuotasRef.current = false;
    }
  }, []);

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
      etiqueta: 'Cuentas y Cuotas',
      tituloCompleto: 'Cuentas, Tarjetas y Cuotas Bancarias',
      icono: CreditCard,
      badge: cuotasRaw.length + rawCuentasLive.filter((c) => c.activa !== false).length,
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
      etiqueta: 'Flujo y Salud',
      tituloCompleto: 'Flujo de Caja y Salud Financiera',
      icono: TrendingUp
    }
  ], [gastosFiltrados.length, ingresosFiltrados.length, cuotasRaw.length, rawCuentasLive]);

  const idsPorDetallarSet = useMemo(() => new Set(idsPorDetallar), [idsPorDetallar]);

  const gastosPorDetallarActivosCount = useMemo(
    () => gastosRaw.reduce((acc, g) => acc + (idsPorDetallarSet.has(g.id) ? 1 : 0), 0),
    [gastosRaw, idsPorDetallarSet]
  );

  const transaccionesVisibles = useMemo(() => {
    if (!soloPorDetallar) return transaccionesUnificadas;
    return transaccionesUnificadas.filter((t) => t.tipo === 'GASTO' && idsPorDetallarSet.has(t.id));
  }, [transaccionesUnificadas, soloPorDetallar, idsPorDetallarSet]);

  const gruposTransaccionesDia = useMemo(
    () => agruparTransaccionesPorDia(transaccionesVisibles, formatFechaIsoLocal(new Date())),
    [transaccionesVisibles]
  );

  const filasFlujoMensualAlertas = useMemo(
    () =>
      calcularFlujoCajaPorPeriodos({
        granularidad: 'MENSUAL',
        saldoLiquidoActualPen: saldoEnManoReal,
        gastos: gastosRaw,
        ingresos: ingresosRaw,
        cuotas: cuotasRaw,
        cuentas: rawCuentasLive,
        tcUsd: tipoCambioSunat,
        tcEur: tipoCambioEur
      }),
    [saldoEnManoReal, gastosRaw, ingresosRaw, cuotasRaw, rawCuentasLive, tipoCambioSunat, tipoCambioEur]
  );

  const alertasProactivas = useMemo(
    () => {
      void techosVersion;
      return generarAlertasFinancierasProactivas({
        gastos: gastosRaw,
        ingresos: ingresosRaw,
        cuotas: cuotasRaw,
        cuentas: rawCuentasLive,
        transferencias: rawTransferenciasLive,
        techos: obtenerTechosConfigurados(),
        filasFlujoMensual: filasFlujoMensualAlertas,
        tcUsd: tipoCambioSunat,
        tcEur: tipoCambioEur
      });
    },
    [
      techosVersion,
      gastosRaw,
      ingresosRaw,
      cuotasRaw,
      rawCuentasLive,
      rawTransferenciasLive,
      filasFlujoMensualAlertas,
      tipoCambioSunat,
      tipoCambioEur
    ]
  );

  const handleToggleAlertasExpandido = useCallback(() => {
    setAlertasExpandido((prev) => !prev);
  }, []);

  const handleSeleccionarPlantilla = useCallback((tpl: PlantillaGastoRapido) => {
    setPlantillaActivaPago(tpl);
  }, []);

  const handleAbrirGestionPlantillas = useCallback(() => {
    setModalGestionPlantillasAbierto(true);
  }, []);

  const handleAbrirModalNuevaCuota = useCallback(() => {
    setCuotaAEditar(null);
    setModalCuotaAbierto(true);
  }, []);

  const handleAbrirModalTechos = useCallback(() => {
    setModalTechosAbierto(true);
  }, []);

  const handleIrAPresupuesto = useCallback(() => {
    startTabTransition(() => setTabActiva('presupuesto'));
  }, []);

  const handleIrATransaccionesProgramadas = useCallback(() => {
    startTabTransition(() => {
      setTabActiva('transacciones');
      setEstadoFlujo('PROGRAMADO');
    });
  }, []);

  const handleAccionAlerta = useCallback((alerta: AlertaFinanciera) => {
    setAlertasExpandido(false);
    if (alerta.tipo === 'TARJETA_CORTE_PAGO' && alerta.entidadId) {
      const cuentaMatch = rawCuentasLive.find((c) => c.id === alerta.entidadId);
      if (cuentaMatch) {
        setCuentaEstadoDesdeAlerta(cuentaMatch);
        return;
      }
    }
    if (alerta.accionDestino === 'PRESUPUESTOS') {
      startTabTransition(() => setTabActiva('presupuesto'));
    } else if (alerta.accionDestino === 'CUENTAS_CUOTAS') {
      startTabTransition(() => setTabActiva('cuotas'));
    } else if (alerta.accionDestino === 'MOVIMIENTOS') {
      startTabTransition(() => {
        setTabActiva('transacciones');
        setEstadoFlujo('PROGRAMADO');
      });
    } else {
      startTabTransition(() => setTabActiva('general'));
    }
  }, [rawCuentasLive]);

  const alertasResumenCount = alertasProactivas.length;

  const filtrosSecundariosActivosCount =
    (segmento !== 'TODOS' ? 1 : 0) +
    (tipoFlujo !== 'TODOS' ? 1 : 0) +
    (estadoFlujo !== 'TODOS' ? 1 : 0) +
    (soloPorDetallar ? 1 : 0);

  const hayFiltrosActivos =
    Boolean(busquedaTrx.trim()) ||
    periodo !== 'MES_ACTUAL' ||
    filtrosSecundariosActivosCount > 0;

  return (
    <div
      id="vista-financiero-wrapper"
      className="flex-1 bg-[#040711] flex flex-col w-full h-full overflow-y-auto overscroll-contain pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8 transition-colors duration-200 custom-scrollbar select-none"
    >
      {/* ================================================================= */}
      {/* TOOLBAR EJECUTIVA UNIFICADA DE FINANZAS (1 FILA MÓVIL + DESKTOP)  */}
      {/* ================================================================= */}
      <header className="shrink-0 sticky top-0 z-30 overflow-visible bg-[#040711] border-b border-white/[0.06]">
        {/* FILA COMPACTA MÓVIL (<640px): Periodo + Buscar + Filtros + TC */}
        <div
          role="toolbar"
          aria-label="Barra móvil de herramientas de Finanzas"
          className="flex sm:hidden items-center justify-between gap-1.5 min-h-[44px] py-1 px-2.5 overflow-visible"
        >
          <select
            aria-label="Periodo financiero móvil"
            value={periodo}
            onChange={(e) => setPeriodo(e.target.value as PeriodoFinanzas)}
            className="min-h-[36px] max-w-[144px] pl-2 pr-5 text-base sm:text-xs bg-white/[0.04] border border-white/[0.08] rounded-lg outline-none text-slate-200 font-medium font-mono tabular-nums cursor-pointer"
          >
            <option value="MES_ACTUAL" className="bg-[#0B1221] text-slate-200">Mes Actual</option>
            <option value="MES_ANTERIOR" className="bg-[#0B1221] text-slate-200">Mes Anterior</option>
            <option value="ULTIMOS_3_MESES" className="bg-[#0B1221] text-slate-200">3 Meses</option>
            <option value="ANIO_ACTUAL" className="bg-[#0B1221] text-slate-200">Año Actual</option>
            <option value="TODOS" className="bg-[#0B1221] text-slate-200">Todos</option>
          </select>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setBusquedaMovilAbierta((prev) => !prev)}
              aria-label="Buscar movimientos"
              aria-expanded={busquedaMovilAbierta}
              className={`min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center transition cursor-pointer border ${
                busquedaMovilAbierta || busquedaTrx
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 bg-white/[0.03] border-white/[0.06]'
              }`}
            >
              <Search className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setFiltrosPopoverAbierto((prev) => !prev)}
              aria-expanded={filtrosPopoverAbierto}
              aria-label="Filtros financieros"
              className={`min-h-[36px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer border ${
                filtrosSecundariosActivosCount > 0 ? 'px-2.5' : 'min-w-[36px]'
              } ${
                filtrosPopoverAbierto || filtrosSecundariosActivosCount > 0
                  ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                  : 'text-slate-400 hover:text-slate-200 bg-white/[0.03] border-white/[0.06]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {filtrosSecundariosActivosCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] font-bold">
                  {filtrosSecundariosActivosCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleRefreshTC}
              aria-label={`Tipo de cambio USD ${tipoCambioSunat.toFixed(3)}`}
              className="min-h-[36px] px-2 rounded-lg bg-white/[0.03] border border-white/[0.06] text-amber-400 text-[11px] font-mono tabular-nums font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw
                className={`w-3 h-3 ${actualizandoTC ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>{tipoCambioSunat.toFixed(2)}</span>
            </button>
          </div>
        </div>

        {/* Buscador inline desplegable en móvil */}
        {busquedaMovilAbierta && (
          <div className="sm:hidden px-2.5 pb-2">
            <div className="relative flex items-center bg-[#0D1526] border border-sky-500/35 rounded-lg min-h-[40px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" strokeWidth={1.75} aria-hidden="true" />
              <input
                type="text"
                autoFocus
                value={busquedaTrx}
                onChange={(e) => setBusquedaTrx(e.target.value)}
                placeholder="Buscar gasto, ingreso o categoría..."
                className="w-full h-full bg-transparent text-slate-200 placeholder-slate-400 text-base sm:text-xs pl-8 pr-9 outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setBusquedaTrx('');
                  setBusquedaMovilAbierta(false);
                }}
                aria-label="Cerrar buscador"
                className="min-h-[36px] min-w-[36px] rounded flex items-center justify-center absolute right-0.5 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Navegación + Acciones rápidas móvil (<640px) sin FAB colisionante */}
        <div className="flex sm:hidden items-center justify-between gap-2 px-2.5 pb-2 border-t border-white/[0.04] pt-1.5">
          <div
            role="tablist"
            aria-label="Pestañas móviles de Finanzas"
            className="flex items-center gap-1 overflow-x-auto scrollbar-none min-w-0 flex-1"
          >
            {PESTANAS_FINANZAS.map((tab) => {
              const estaActiva = tabActiva === tab.id;
              return (
                <button
                  key={`mob-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={estaActiva}
                  onClick={() => {
                    triggerHaptic('selection');
                    startTabTransition(() => setTabActiva(tab.id));
                  }}
                  className={`relative min-h-[36px] px-2.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    estaActiva ? 'text-sky-200' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {estaActiva && (
                    <motion.span
                      layoutId="finanzas-tabs-movil-pill"
                      transition={SPRING_IOS_TIGHT}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 z-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
                    />
                  )}
                  <span className="relative z-10">{tab.etiqueta}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {tabActiva === 'cuotas' ? (
              <button
                type="button"
                onClick={() => {
                  setCuotaAEditar(null);
                  setModalCuotaAbierto(true);
                }}
                className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Plan</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setModalGastoAbierto(true)}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>Gasto</span>
                </button>
                <button
                  type="button"
                  onClick={() => setModalIngresoAbierto(true)}
                  className="min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[11px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                >
                  <Plus className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>Ingreso</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* TOOLBAR DESKTOP / TABLET (>=640px) INTACTA */}
        <div
          role="toolbar"
          aria-label="Barra de herramientas de Finanzas y Gobernanza"
          className="hidden sm:flex min-h-[44px] sm:h-12 px-3 sm:px-5 py-1.5 sm:py-0 flex-wrap xl:flex-nowrap items-center justify-between gap-2 overflow-visible relative"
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

              <AnimatePresence>
                {filtrosPopoverAbierto && !esPantallaMovil && (
                  <motion.div
                    id="popover-filtros-unificados-finanzas"
                    role="dialog"
                    aria-label="Filtros de finanzas"
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
                    className="absolute right-0 top-full mt-1.5 z-[9990] w-[340px] max-w-[calc(100vw-24px)] bg-[#0D1526] border border-slate-800/80 rounded-xl shadow-cobalt-3 p-3.5 text-slate-200 select-none"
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
                  </motion.div>
                )}
              </AnimatePresence>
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

            {/* Utilidad Secundaria Ghost: Tipo de Cambio Real + Edición Manual Offline */}
            <div ref={tcPopoverRef} className="relative flex items-center shrink-0">
              <button
                type="button"
                onClick={handleRefreshTC}
                title={`Actualizar tipo de cambio (open.er-api). Última cotización: ${fechaCotizacion}`}
                aria-label={`Tipo de cambio USD ${tipoCambioSunat.toFixed(3)}`}
                className="h-7 pl-2 pr-1.5 rounded-l-lg text-slate-400 hover:text-slate-200 bg-transparent hover:bg-white/[0.06] text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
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
              <button
                type="button"
                onClick={() => {
                  setTcUsdInput(tipoCambioSunat.toFixed(3));
                  setTcEurInput(tipoCambioEur.toFixed(3));
                  setTcManualPopoverAbierto((prev) => !prev);
                }}
                title="Editar tipo de cambio manualmente (USD / EUR)"
                aria-label="Editar tipo de cambio manualmente"
                className="h-7 w-6 rounded-r-lg text-slate-500 hover:text-amber-300 bg-transparent hover:bg-white/[0.06] inline-flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/70"
              >
                <Pencil className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              </button>

              <AnimatePresence>
                {tcManualPopoverAbierto && (
                  <motion.form
                    onSubmit={handleGuardarTCManual}
                    role="dialog"
                    aria-label="Editar tipo de cambio"
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: [0.32, 0.72, 0, 1] }}
                    className="absolute right-0 top-full mt-1.5 z-[9990] w-60 bg-[#0D1526] border border-slate-800/80 rounded-xl shadow-cobalt-3 p-3 space-y-2.5 text-xs text-slate-200"
                  >
                    <div className="flex items-center justify-between border-b border-white/[0.06] pb-1.5">
                      <span className="font-semibold text-slate-100">Tipo de Cambio Manual</span>
                      <button
                        type="button"
                        onClick={() => setTcManualPopoverAbierto(false)}
                        className="text-slate-400 hover:text-white cursor-pointer"
                        aria-label="Cerrar editor de tipo de cambio"
                      >
                        <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">USD → PEN</label>
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          value={tcUsdInput}
                          onChange={(e) => setTcUsdInput(e.target.value)}
                          className="w-full h-8 px-2 rounded-lg bg-[#040711] border border-slate-800 text-amber-300 font-mono tabular-nums font-bold outline-none focus:border-sky-500/50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">EUR → PEN</label>
                        <input
                          type="number"
                          step="0.001"
                          min="0.001"
                          value={tcEurInput}
                          onChange={(e) => setTcEurInput(e.target.value)}
                          className="w-full h-8 px-2 rounded-lg bg-[#040711] border border-slate-800 text-sky-300 font-mono tabular-nums font-bold outline-none focus:border-sky-500/50"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="w-full h-8 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-semibold transition cursor-pointer"
                    >
                      Guardar TC
                    </button>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>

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
      {/* MICRO-STRIP MÓVIL (<640px) + RESUMEN 4 COLUMNAS EN DESKTOP        */}
      {/* ================================================================= */}
      <div id="finanzas-resumen-kpi" className="px-2.5 sm:px-6 pt-2 sm:pt-4 shrink-0">
        {/* Micro-Strip 1 Fila Compacta en Móvil (<640px) */}
        <div
          id="finanzas-micro-strip-movil"
          className="flex sm:hidden items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0D1526] border border-slate-800/70"
        >
          <div className="min-w-0">
            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              Liquidez Real Hoy
            </span>
            <span className={`text-sm font-mono tabular-nums font-bold truncate block ${saldoEnManoReal >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              S/ {saldoEnManoReal.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <span className="w-px h-7 bg-slate-800/80 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
              Balance Mes
            </span>
            <span className={`text-sm font-mono tabular-nums font-bold truncate block ${saldoProyectadoFinMes >= 0 ? 'text-sky-400' : 'text-rose-400'}`}>
              S/ {saldoProyectadoFinMes.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          {alertasResumenCount > 0 && (
            <button
              type="button"
              onClick={() => setAlertasExpandido((prev) => !prev)}
              aria-label={`Ver ${alertasResumenCount} alertas financieras`}
              aria-expanded={alertasExpandido}
              title="Expandir centro de alertas financieras"
              className="shrink-0 min-h-[36px] min-w-[36px] px-2.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono tabular-nums font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <AlertTriangle className="w-3 h-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{alertasResumenCount}</span>
            </button>
          )}
        </div>

        {/* 4 Columnas Ejecutivas en Tablet/Desktop (>=640px) */}
        <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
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

      {/* CENTRO DE ALERTAS PROACTIVAS COLAPSABLE */}
      <CentroAlertasFinancieras
        alertas={alertasProactivas}
        expandido={alertasExpandido}
        onToggleExpandido={handleToggleAlertasExpandido}
        onAccionAlerta={handleAccionAlerta}
      />

      {/* ================================================================= */}
      {/* PESTAÑA 1: TRANSACCIONES (COEXISTENCIA REAL VS PROGRAMADO)         */}
      {/* ================================================================= */}
      {tabActiva === 'transacciones' && (
        <div id="vista-fin-tab-transacciones" className="tab-fin-view p-2.5 sm:p-4 md:p-6 space-y-3 sm:space-y-4 flex-1">
          {/* Quick-Pay Strip + Acceso compacto a Pagos Fijos / Suscripciones */}
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <QuickPayStrip
                plantillas={plantillasRapidas}
                onSeleccionarPlantilla={handleSeleccionarPlantilla}
                onAbrirGestion={handleAbrirGestionPlantillas}
              />
            </div>
            <button
              type="button"
              id="btn-abrir-gestor-fijos"
              onClick={() => setModalRecurrenciasAbierto(true)}
              className="shrink-0 min-h-[40px] px-3 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 border border-violet-500/35 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer mb-1"
              title="Gestionar pagos fijos, suscripciones e ingresos recurrentes"
            >
              <Repeat className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>Fijos</span>
              <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-500/30">
                {rawReglasRecurrenciaLive.filter((r) => r.activa).length}
              </span>
            </button>
          </div>

          {/* Chip de filtro rápido "Por detallar (N)" cuando existen gastos pendientes de detalle */}
          {gastosPorDetallarActivosCount > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                id="chip-filtro-por-detallar"
                onClick={() => setSoloPorDetallar((prev) => !prev)}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer border ${
                  soloPorDetallar
                    ? 'bg-sky-500/20 text-sky-200 border-sky-500/40'
                    : 'bg-[#0D1526] text-slate-300 hover:text-sky-300 border-slate-800/80 hover:border-sky-500/35'
                }`}
              >
                <FileEdit className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <span>Por detallar</span>
                <span className="font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  {gastosPorDetallarActivosCount}
                </span>
              </button>
              {soloPorDetallar && (
                <button
                  type="button"
                  onClick={() => setSoloPorDetallar(false)}
                  className="text-[11px] text-slate-400 hover:text-slate-200 underline cursor-pointer"
                >
                  Mostrar todos
                </button>
              )}
            </div>
          )}

          {/* CONTENEDOR DE TARJETAS TRANSACCIONALES AGRUPADAS POR DÍA */}
          <div id="lista-transacciones-unificada" className="space-y-5 pb-8">
            {transaccionesVisibles.length === 0 ? (
              <div
                id="empty-state-transacciones"
                className="portal-surface bg-[#0D1526]/70 border border-dashed border-slate-800/80 rounded-xl py-10 px-6 text-center max-w-md mx-auto w-full my-4"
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
                      className="h-9 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span>Limpiar filtros</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setModalGastoAbierto(true)}
                        className="h-9 px-3.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                        <span>Gasto</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalIngresoAbierto(true)}
                        className="h-9 px-3.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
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
                      className="h-9 px-3 rounded-lg bg-[#040711]/70 hover:bg-slate-800/70 border border-slate-800/80 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 text-xs font-medium transition-colors cursor-pointer inline-flex items-center gap-1.5 font-mono tabular-nums"
                    >
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      <span className="font-sans">Ver todos ({totalTransaccionesOtrosPeriodos})</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              gruposTransaccionesDia.map((grupo) => (
                <section key={grupo.clave} className="space-y-2.5">
                  <div className="sticky top-[88px] sm:top-12 z-10 flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg bg-[#040711]/95 border border-slate-800/60">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          grupo.clave === 'PROGRAMADOS'
                            ? 'bg-amber-400'
                            : grupo.clave === 'HOY'
                              ? 'bg-sky-400'
                              : 'bg-slate-500'
                        }`}
                      />
                      <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-300 truncate">
                        {grupo.titulo}
                      </h3>
                      <span className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                        {grupo.conteo}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-mono tabular-nums font-bold shrink-0 ${
                        grupo.subtotalNetoPen >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {grupo.subtotalNetoPen >= 0 ? '+' : '-'}S/ {Math.abs(grupo.subtotalNetoPen).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    <AnimatePresence mode="popLayout" initial={false}>
                      {grupo.items.map((trx) => (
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
                          className="overflow-hidden cv-auto"
                        >
                          <TarjetaTransaccion
                            trx={trx}
                            porDetallar={trx.tipo === 'GASTO' && idsPorDetallarSet.has(trx.id)}
                            onToggleConciliar={handleToggleConciliar}
                            onEditar={handleEditarTrx}
                            onEliminar={handleEliminarTrx}
                          />
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                </section>
              ))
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
          cuentasRaw={rawCuentasLive}
          transferenciasRaw={rawTransferenciasLive}
          gastosRaw={gastosRaw}
          ingresosRaw={ingresosRaw}
          montoCuotasPendientes={montoCuotasPendientes}
          tipoCambioUsd={tipoCambioSunat}
          tipoCambioEur={tipoCambioEur}
          optimisticConciliados={optimisticConciliados}
          onSanearCuotas={handleSanearCuotas}
          onAbrirModalNuevaCuota={handleAbrirModalNuevaCuota}
          onToggleConciliarCuota={handleToggleConciliarCuota}
          onEditarCuota={handleEditarCuota}
          onEliminarCuota={handleEliminarCuota}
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
          ingresosRaw={ingresosRaw}
          tipoCambioUsd={tipoCambioSunat}
          tipoCambioEur={tipoCambioEur}
          periodo={periodo}
          onConfigurarTechos={handleAbrirModalTechos}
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
          tipoCambioEur={tipoCambioEur}
          cuentas={rawCuentasLive}
          gastos={gastosRaw}
          ingresos={ingresosRaw}
          cuotas={cuotasRaw}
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
          filasMensualesPrecalculadas={filasFlujoMensualAlertas}
          onIrAPresupuesto={handleIrAPresupuesto}
          onIrATransaccionesProgramadas={handleIrATransaccionesProgramadas}
          onToggleConciliarCuota={handleToggleConciliarCuota}
          onToggleConciliarGasto={handleToggleConciliarGasto}
        />
      )}

      {/* BOTTOM SHEET DE FILTROS MÓVIL (<640px) VIA PORTAL */}
      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {filtrosPopoverAbierto && esPantallaMovil && (
            <motion.div
              id="bottom-sheet-filtros-finanzas-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[10001] bg-slate-950/80 backdrop-blur-sm flex items-end justify-center"
              onClick={(e) => {
                if (e.target === e.currentTarget) setFiltrosPopoverAbierto(false);
              }}
            >
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Filtros financieros"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
                className="w-full max-h-[85dvh] overflow-y-auto bg-[#0D1526] border-t border-slate-800/80 rounded-t-2xl shadow-cobalt-3 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] space-y-4 text-slate-200"
              >
            <div className="flex items-center justify-between border-b border-slate-800/60 pb-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-sm font-bold text-slate-100">Filtros Financieros</span>
                <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                  {transaccionesVisibles.length}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {hayFiltrosActivos && (
                  <button
                    type="button"
                    onClick={limpiarFiltros}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 cursor-pointer"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFiltrosPopoverAbierto(false)}
                  aria-label="Cerrar filtros"
                  className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Segmento Global</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['TODOS', 'PROYECTOS', 'PERSONAL'] as SegmentoFinanzas[]).map((seg) => (
                    <button
                      key={`bs-seg-${seg}`}
                      type="button"
                      onClick={() => setSegmento(seg)}
                      className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                        segmento === seg
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                          : 'bg-[#040711]/70 text-slate-400 border-slate-800/80'
                      }`}
                    >
                      {seg === 'TODOS' ? 'Todos' : seg === 'PROYECTOS' ? 'Proyectos' : 'Personal'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Tipo de Flujo</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['TODOS', 'INGRESO', 'GASTO'] as TipoFlujo[]).map((tf) => (
                    <button
                      key={`bs-tf-${tf}`}
                      type="button"
                      onClick={() => setTipoFlujo(tf)}
                      className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                        tipoFlujo === tf
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                          : 'bg-[#040711]/70 text-slate-400 border-slate-800/80'
                      }`}
                    >
                      {tf === 'TODOS' ? 'Todos' : tf === 'INGRESO' ? 'Ingresos' : 'Gastos'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">Estado de Ejecución</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['TODOS', 'REAL', 'PROGRAMADO'] as EstadoFlujo[]).map((ef) => (
                    <button
                      key={`bs-ef-${ef}`}
                      type="button"
                      onClick={() => setEstadoFlujo(ef)}
                      className={`min-h-[44px] rounded-xl text-xs font-semibold border cursor-pointer ${
                        estadoFlujo === ef
                          ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                          : 'bg-[#040711]/70 text-slate-400 border-slate-800/80'
                      }`}
                    >
                      {ef === 'TODOS' ? 'Todos' : ef === 'REAL' ? 'Conciliados' : 'Programados'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFiltrosPopoverAbierto(false)}
              className="w-full min-h-[44px] rounded-xl bg-sky-500/20 text-sky-200 border border-sky-500/35 text-xs font-bold cursor-pointer"
            >
              Aplicar Filtros
            </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* MODAL MINI-SHEET PAGO RÁPIDO 1 TOQUE */}
      <ModalPagoRapidoPlantilla
        plantilla={plantillaActivaPago}
        tipoCambioUsd={tipoCambioSunat}
        tipoCambioEur={tipoCambioEur}
        onClose={() => setPlantillaActivaPago(null)}
        onGastoRegistrado={handleGastoRapidoRegistrado}
      />

      {/* MODAL GESTIÓN DE PLANTILLAS RÁPIDAS */}
      <ModalGestionPlantillas
        isOpen={modalGestionPlantillasAbierto}
        plantillas={plantillasRapidas}
        onClose={() => setModalGestionPlantillasAbierto(false)}
        onGuardarPlantillas={handleGuardarPlantillasRapidas}
      />

      {/* MODAL GESTOR DE PAGOS FIJOS Y SUSCRIPCIONES */}
      <ModalGestorRecurrencias
        isOpen={modalRecurrenciasAbierto}
        onClose={() => setModalRecurrenciasAbierto(false)}
        reglas={rawReglasRecurrenciaLive}
        cuentas={rawCuentasLive}
        tipoCambioUsd={tipoCambioSunat}
        tipoCambioEur={tipoCambioEur}
      />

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

      {/* MODAL CANÓNICO CREAR / EDITAR PLAN CUOTAS */}
      <ModalNuevoPlanCuotas
        isOpen={modalCuotaAbierto}
        onClose={() => {
          setModalCuotaAbierto(false);
          setCuotaAEditar(null);
        }}
        cuotaAEditar={cuotaAEditar}
      />

      {/* MODAL CANÓNICO CONFIGURAR TECHOS PRESUPUESTALES */}
      <ModalTechosPresupuesto
        isOpen={modalTechosAbierto}
        onClose={() => setModalTechosAbierto(false)}
      />

      {/* MODAL ESTADO DE CUENTA ABIERTO DIRECTAMENTE DESDE ALERTA DE TARJETA */}
      <ModalEstadoCuentaCiclo
        cuenta={cuentaEstadoDesdeAlerta}
        gastos={gastosRaw}
        ingresos={ingresosRaw}
        cuotas={cuotasRaw}
        transferencias={rawTransferenciasLive}
        tipoCambioUsd={tipoCambioSunat}
        tipoCambioEur={tipoCambioEur}
        onClose={() => setCuentaEstadoDesdeAlerta(null)}
        onRegistrarPagoTarjeta={() => {
          setCuentaEstadoDesdeAlerta(null);
          startTabTransition(() => setTabActiva('cuotas'));
        }}
      />

      {/* Toast reactivo nativo Cobalt */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            id="toast-finanzas"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.18, ease: [0.32, 0.72, 0, 1] }}
            className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] md:bottom-6 right-4 md:right-6 z-50 bg-[#0D1526] border border-slate-800/80 shadow-cobalt-3 text-slate-200 pl-4 pr-2 py-2 rounded-xl text-xs flex items-center gap-2"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            <span>{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              aria-label="Cerrar notificación"
              className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/60 ml-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
