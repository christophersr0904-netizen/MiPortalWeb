/**
 * ============================================================================
 * ARCHIVO: src/hooks/useGastoForm.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-ARCH-01-EXEC (Desacoplamiento de Cerebro / Clean Architecture)
 * DESCRIPCIÓN: Custom Hook que encapsula el estado, consultas reactivas a Dexie,
 *              inteligencia EVM, atajos de teclado y persistencia para ModalGasto.
 * ============================================================================
 */

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, obtenerConfiguracion, guardarConfiguracion } from '../db/db';
import { useBodyScrollLock } from './useBodyScrollLock';
import { useUndoDelete } from './useUndoDelete';
import { crearGastoDetallado, actualizarGasto, eliminarGasto } from '../services/gastosService';
import {
  crearReglaRecurrencia,
  actualizarReglaRecurrencia
} from '../services/recurrenciaFinancieraService';
import { syncManager } from '../services/syncManager';
import { generateSafeUUID } from '../utils/uuidGenerator';
import { mostrarToastCobalt } from '../utils/toastCobalt';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import { esElementoArchivado } from '../utils/entityNormalizer';
import {
  TIPO_CAMBIO_CONFIG_KEY,
  DEFAULT_TIPO_CAMBIO,
  type TipoCambioConfig
} from '../utils/finanzasHelpers';
import {
  GASTOS_POR_DETALLAR_CONFIG_KEY,
  normalizarIdsPorDetallar,
  quitarIdPorDetallar
} from '../utils/plantillasGastoHelpers';
import { FolderKanban, Milestone, CheckSquare } from 'lucide-react';
import type {
  GastoRecord,
  CuentaFinancieraRecord,
  ActividadPersonal,
  ProyectoRecord,
  HitoWbsRecord,
  TareaRecord,
  FrecuenciaRecurrenciaFinanciera
} from '../types';

export interface GastoFormLiveData {
  cuentas: CuentaFinancieraRecord[];
  actividades: ActividadPersonal[];
  proyectos: ProyectoRecord[];
  gastos: GastoRecord[];
  hitos: HitoWbsRecord[];
  tareas: TareaRecord[];
}

export const EMPTY_GASTO_FORM_DATA: GastoFormLiveData = {
  cuentas: [],
  actividades: [],
  proyectos: [],
  gastos: [],
  hitos: [],
  tareas: []
};
import type { CalendarSlotPrefill } from './useCalendarEngine';

type TareaConCamposLegadosGasto = TareaRecord & { hito_id?: string; proyecto_id?: string };
type HitoConCamposLegadosGasto = HitoWbsRecord & { presupuesto?: number; proyecto_id?: string };

export interface UseGastoFormProps {
  isOpen: boolean;
  onClose: () => void;
  gastoEditar?: GastoRecord | null;
  onGuardadoExitoso?: (gasto: GastoRecord) => void;
  proyectoPreseleccionadoId?: string;
  tareaPreseleccionadaId?: string;
  initialSlot?: CalendarSlotPrefill | null;
}

export function useGastoForm({
  isOpen,
  onClose,
  gastoEditar,
  onGuardadoExitoso,
  proyectoPreseleccionadoId,
  tareaPreseleccionadaId,
  initialSlot = null
}: UseGastoFormProps) {
  useBodyScrollLock(isOpen);
  const { programarEliminacion } = useUndoDelete();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modo Dual: Real vs Programado
  const [modoDual, setModoDual] = useState<'REAL' | 'PROGRAMADO'>('REAL');

  // Form Fields
  const [descripcion, setDescripcion] = useState('');
  const [tipoOrigen, setTipoOrigen] = useState<'Actividad Personal' | 'Tarea Proyecto' | 'Libre Corriente'>('Actividad Personal');
  const [categoriaGasto, setCategoriaGasto] = useState('Materiales');
  const [montoOriginal, setMontoOriginal] = useState<string>('');
  const [moneda, setMoneda] = useState<'PEN' | 'USD' | 'EUR'>('PEN');
  const [tipoCambio, setTipoCambio] = useState<number>(1.0);
  const [tcConfig, setTcConfig] = useState<TipoCambioConfig>(DEFAULT_TIPO_CAMBIO);
  const [fecha, setFecha] = useState('');
  const [hora, setHora] = useState('09:00');
  const [esRecurrente, setEsRecurrente] = useState(false);
  const [frecuenciaRecurrencia, setFrecuenciaRecurrencia] = useState<FrecuenciaRecurrenciaFinanciera>('MENSUAL');
  const [fechaFinRecurrencia, setFechaFinRecurrencia] = useState('');
  const [alcanceEdicion, setAlcanceEdicion] = useState<'SOLO_ESTE' | 'ESTE_Y_FUTUROS'>('SOLO_ESTE');
  const [agendarCalendar, setAgendarCalendar] = useState(true);
  const [metodoPago, setMetodoPago] = useState('Transferencia Bancaria');
  const [cuentaId, setCuentaId] = useState<string>('');
  const [selectedActividad, setSelectedActividad] = useState<string>('');

  // Cascada WBS 3 Niveles
  const [selectedProyecto, setSelectedProyecto] = useState<string>('');
  const [selectedHito, setSelectedHito] = useState<string>('');
  const [selectedTarea, setSelectedTarea] = useState<string>('');

  // Consulta consolidada única en Dexie con bypass cuando el modal está cerrado (REQ-FINANZAS-13)
  const gastoFormLive =
    useLiveQuery(
      async (): Promise<GastoFormLiveData> => {
        if (!isOpen) return EMPTY_GASTO_FORM_DATA;
        const [cuentas, actividades, proyectos, gastos, hitosAll, tareasAll] = await Promise.all([
          db.cuentas_financieras.toArray(),
          db.actividades_personales.toArray(),
          db.proyectos.toArray(),
          db.gastos.toArray(),
          db.hitos_wbs.toArray(),
          db.tareas.toArray()
        ]);
        const hitos = !selectedProyecto
          ? hitosAll
          : hitosAll.filter(
              (h) => h.proyecto_id === selectedProyecto || h.proyecto_codigo === selectedProyecto
            );
        const tareas = !selectedProyecto
          ? tareasAll
          : tareasAll.filter((t) => {
              const matchProy =
                t.proyecto_codigo === selectedProyecto || t.proyecto_id === selectedProyecto;
              if (!matchProy) return false;
              if (selectedHito) {
                return (
                  t.hito_codigo === selectedHito ||
                  (t as TareaConCamposLegadosGasto).hito_id === selectedHito
                );
              }
              return true;
            });
        return { cuentas, actividades, proyectos, gastos, hitos, tareas };
      },
      [isOpen, selectedProyecto, selectedHito],
      EMPTY_GASTO_FORM_DATA
    ) ?? EMPTY_GASTO_FORM_DATA;

  const cuentasLive = gastoFormLive.cuentas;
  const cuentasActivas = useMemo(() => cuentasLive.filter((c) => c.activa !== false), [cuentasLive]);

  const actividadesLive = gastoFormLive.actividades;
  const actividadesActivas = useMemo(
    () =>
      actividadesLive.filter((a) => {
        const est = String(a.estado || '').toUpperCase();
        return est !== '05_ARCHIVADO' && !esElementoArchivado(a, 'actividades_personales');
      }),
    [actividadesLive]
  );

  // Cálculos numéricos derivados
  const montoNum = parseFloat(montoOriginal) || 0;
  const montoPEN = Number((montoNum * tipoCambio).toFixed(2));

  const listaProyectos = gastoFormLive.proyectos;
  const listaGastos = gastoFormLive.gastos;
  const listaHitos = gastoFormLive.hitos;
  const listaTareas = gastoFormLive.tareas;

  const proyectoSeleccionado = useMemo(() => {
    if (!selectedProyecto) return null;
    return listaProyectos.find((p) => p.codigo_legado === selectedProyecto || p.id === selectedProyecto) || null;
  }, [listaProyectos, selectedProyecto]);

  const hitoSeleccionado = useMemo(() => {
    if (!selectedHito) return null;
    return listaHitos.find((h) => h.codigo_legado === selectedHito || h.id === selectedHito) || null;
  }, [listaHitos, selectedHito]);

  // Inteligencia EVM reactiva sobre el hito seleccionado
  const metricasEVMHito = useMemo(() => {
    if (!hitoSeleccionado) return null;

    const presupuestoTecho = Number(
      hitoSeleccionado.presupuesto_asignado ||
        (hitoSeleccionado as HitoConCamposLegadosGasto).presupuesto ||
        0
    );
    const hitoKey = (hitoSeleccionado.codigo_legado || hitoSeleccionado.id).toUpperCase();

    const tareasDelHitoKeys = new Set(
      listaTareas
        .filter((t) => t.hito_codigo === hitoSeleccionado.codigo_legado || (t as TareaConCamposLegadosGasto).hito_id === hitoSeleccionado.id)
        .map((t) => (t.codigo_legado || t.id).toUpperCase())
    );

    const gastoPrevioPEN = listaGastos
      .filter((g) => {
        if (gastoEditar && g.id === gastoEditar.id) return false;
        const idVinculado = String(g.id_origen_vinculado || '').toUpperCase();
        return idVinculado === hitoKey || tareasDelHitoKeys.has(idVinculado);
      })
      .reduce((sum, g) => sum + (Number(g.monto_pen) || 0), 0);

    const gastoTotalConActualPEN = gastoPrevioPEN + montoPEN;
    const saldoRestantePEN = Math.max(0, presupuestoTecho - gastoTotalConActualPEN);
    const excedePresupuesto = presupuestoTecho > 0 && gastoTotalConActualPEN > presupuestoTecho;
    const montoExcesoPEN = excedePresupuesto ? gastoTotalConActualPEN - presupuestoTecho : 0;
    const pctConsumo = presupuestoTecho > 0
      ? Math.min(100, Math.round((gastoTotalConActualPEN / presupuestoTecho) * 100))
      : 0;

    return {
      presupuestoTecho,
      gastoPrevioPEN,
      gastoTotalConActualPEN,
      saldoRestantePEN,
      excedePresupuesto,
      montoExcesoPEN,
      pctConsumo
    };
  }, [hitoSeleccionado, listaTareas, listaGastos, gastoEditar, montoPEN]);

  // Mapeo de Opciones para Selectores
  const opcionesProyectos = useMemo(() => [
    { valor: '', etiqueta: '-- Seleccionar Proyecto --' },
    ...listaProyectos.map((p) => ({
      valor: p.codigo_legado || p.id,
      etiqueta: p.nombre_proyecto,
      subtitulo: p.codigo_legado,
      badge: p.codigo_legado,
      colorBadge: 'bg-sky-950/60 text-sky-300 border-sky-500/40 font-mono font-bold',
      icono: FolderKanban
    }))
  ], [listaProyectos]);

  const opcionesHitos = useMemo(() => [
    { valor: '', etiqueta: '-- Seleccionar Hito WBS --' },
    ...listaHitos.map((h) => ({
      valor: h.codigo_legado || h.id,
      etiqueta: h.nombre_elemento || h.nombre_hito || h.codigo_legado,
      subtitulo: h.wbs_code ? `WBS: ${h.wbs_code}` : h.codigo_legado,
      badge: h.codigo_legado,
      colorBadge: 'bg-purple-950/60 text-purple-300 border-purple-500/40 font-mono font-bold',
      icono: Milestone
    }))
  ], [listaHitos]);

  const opcionesTareas = useMemo(() => [
    { valor: '', etiqueta: 'Sin tarea específica' },
    ...listaTareas.map((t) => ({
      valor: t.codigo_legado || t.id,
      etiqueta: t.nombre_tarea_actividad,
      subtitulo: t.codigo_legado,
      badge: t.codigo_legado,
      colorBadge: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40 font-mono font-bold',
      icono: CheckSquare
    }))
  ], [listaTareas]);

  // Cargar TC persistido al abrir modal
  useEffect(() => {
    if (!isOpen) return;
    let activo = true;
    obtenerConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, DEFAULT_TIPO_CAMBIO)
      .then((cfg) => {
        if (!activo || !cfg) return;
        setTcConfig({
          usd: Number.isFinite(Number(cfg.usd)) && Number(cfg.usd) > 0 ? Number(cfg.usd) : DEFAULT_TIPO_CAMBIO.usd,
          eur: Number.isFinite(Number(cfg.eur)) && Number(cfg.eur) > 0 ? Number(cfg.eur) : DEFAULT_TIPO_CAMBIO.eur,
          updated_at: cfg.updated_at || DEFAULT_TIPO_CAMBIO.updated_at
        });
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [isOpen]);

  // Cambio manual de moneda: usa TC persistido sin pisar el tipo_cambio histórico al abrir en edición
  const handleMonedaChange = useCallback((nuevaMoneda: 'PEN' | 'USD' | 'EUR') => {
    setMoneda(nuevaMoneda);
    if (nuevaMoneda === 'PEN') {
      setTipoCambio(1.0);
    } else if (nuevaMoneda === 'USD') {
      setTipoCambio(tcConfig.usd);
    } else {
      setTipoCambio(tcConfig.eur);
    }
  }, [tcConfig]);

  // Hidratación y Reset
  useEffect(() => {
    if (!isOpen) return;
    let cancelado = false;

    if (gastoEditar) {
      setDescripcion(gastoEditar.descripcion_gasto || '');
      setMontoOriginal(String(gastoEditar.monto_original || ''));
      setMoneda(gastoEditar.moneda_original || 'PEN');
      setTipoCambio(gastoEditar.tipo_cambio || 1.0);
      setCategoriaGasto(gastoEditar.categoria_gasto || 'Materiales');
      setFecha(gastoEditar.fecha_gasto || '');
      setHora(gastoEditar.hora_inicio || '09:00');
      setEsRecurrente(Boolean(gastoEditar.recurrencia_id));
      setFrecuenciaRecurrencia('MENSUAL');
      setFechaFinRecurrencia('');
      setAlcanceEdicion('SOLO_ESTE');
      setMetodoPago(gastoEditar.metodo_pago || 'Transferencia Bancaria');
      setCuentaId(gastoEditar.cuenta_id || '');
      setModoDual(gastoEditar.estado_pago === 'PENDIENTE' || gastoEditar.estado_pago === 'PROGRAMADO' ? 'PROGRAMADO' : 'REAL');

      const esOrigenProyecto =
        gastoEditar.tipo_origen === 'TAREA_PROYECTO' ||
        Boolean(gastoEditar.id_proyecto || gastoEditar.ID_Proyecto || gastoEditar.proyecto_id || gastoEditar.id_tarea);

      if (esOrigenProyecto) {
        setTipoOrigen('Tarea Proyecto');
        setSelectedActividad('');
        const proyectoRefInicial = gastoEditar.id_proyecto || gastoEditar.ID_Proyecto || gastoEditar.proyecto_id || '';
        const hitoRefInicial = gastoEditar.id_hito || gastoEditar.ID_Hito || gastoEditar.hito_id || '';
        const tareaRefInicial = gastoEditar.id_tarea || gastoEditar.ID_Tarea || gastoEditar.tarea_id || gastoEditar.id_origen_vinculado || '';

        const hidratarJerarquiaWbs = async () => {
          let proyFinal = proyectoRefInicial;
          let hitoFinal = hitoRefInicial;
          let tareaFinal = tareaRefInicial;

          // Si hay referencia a tarea, intentar resolver proyecto_codigo y hito_codigo desde db.tareas
          if (tareaRefInicial) {
            const refNorm = tareaRefInicial.trim().toUpperCase();
            const tareaMatch = await db.tareas
              .filter((t) => t.id.toUpperCase() === refNorm || (t.codigo_legado || '').toUpperCase() === refNorm)
              .first();
            if (tareaMatch) {
              tareaFinal = tareaMatch.codigo_legado || tareaMatch.id;
              if (!proyFinal && tareaMatch.proyecto_codigo) {
                proyFinal = tareaMatch.proyecto_codigo;
              }
              if (!hitoFinal && tareaMatch.hito_codigo) {
                hitoFinal = tareaMatch.hito_codigo;
              }
            } else {
              // Puede que id_origen_vinculado apunte directamente a un Hito WBS o Proyecto
              const hitoMatch = await db.hitos_wbs
                .filter((h) => h.id.toUpperCase() === refNorm || (h.codigo_legado || '').toUpperCase() === refNorm)
                .first();
              if (hitoMatch) {
                hitoFinal = hitoMatch.codigo_legado || hitoMatch.id;
                if (!proyFinal && hitoMatch.proyecto_codigo) {
                  proyFinal = hitoMatch.proyecto_codigo;
                }
                tareaFinal = '';
              } else {
                const proyMatch = await db.proyectos
                  .filter((p) => p.id.toUpperCase() === refNorm || (p.codigo_legado || '').toUpperCase() === refNorm)
                  .first();
                if (proyMatch) {
                  proyFinal = proyMatch.codigo_legado || proyMatch.id;
                  tareaFinal = '';
                }
              }
            }
          }

          // Normalizar proyecto al valor usado por SelectIconicoCobalt (codigo_legado || id)
          if (proyFinal) {
            const proyNorm = proyFinal.trim().toUpperCase();
            const proyObj = await db.proyectos
              .filter((p) => p.id.toUpperCase() === proyNorm || (p.codigo_legado || '').toUpperCase() === proyNorm)
              .first();
            if (proyObj) {
              proyFinal = proyObj.codigo_legado || proyObj.id;
            }
          }

          // Normalizar hito al valor usado por SelectIconicoCobalt (codigo_legado || id)
          if (hitoFinal) {
            const hitoNorm = hitoFinal.trim().toUpperCase();
            const hitoObj = await db.hitos_wbs
              .filter((h) => h.id.toUpperCase() === hitoNorm || (h.codigo_legado || '').toUpperCase() === hitoNorm)
              .first();
            if (hitoObj) {
              hitoFinal = hitoObj.codigo_legado || hitoObj.id;
            }
          }

          if (!cancelado) {
            setSelectedProyecto(proyFinal);
            setSelectedHito(hitoFinal);
            setSelectedTarea(tareaFinal);
          }
        };

        void hidratarJerarquiaWbs();
      } else {
        setTipoOrigen('Actividad Personal');
        setSelectedProyecto('');
        setSelectedHito('');
        setSelectedTarea('');
        const origUpper = String(gastoEditar.tipo_origen || '').trim().toUpperCase();
        const vinc = String(gastoEditar.id_origen_vinculado || '').trim();
        if (
          vinc &&
          (origUpper === 'ACTIVIDAD' || origUpper === 'HABITO' || origUpper === 'ACTIVIDAD_PERSONAL' || vinc.toUpperCase().startsWith('ACT-'))
        ) {
          setSelectedActividad(vinc);
        } else {
          setSelectedActividad('');
        }
      }
    } else {
      setDescripcion(initialSlot?.titulo?.trim() || '');
      setMontoOriginal(initialSlot?.monto?.trim() || '');
      setMoneda('PEN');
      setTipoCambio(1.0);
      setCategoriaGasto('Materiales');
      const hoy = formatFechaIsoLocal(new Date());
      const fechaInicial = initialSlot?.fecha || hoy;
      setFecha(fechaInicial);
      setHora(initialSlot?.horaInicio || '09:00');
      setEsRecurrente(false);
      setFrecuenciaRecurrencia('MENSUAL');
      setFechaFinRecurrencia('');
      setAlcanceEdicion('SOLO_ESTE');
      setAgendarCalendar(true);
      setMetodoPago('Transferencia Bancaria');
      const pred = cuentasActivas.find((c) => c.es_predeterminada);
      setCuentaId(pred?.id || '');
      setModoDual(fechaInicial > hoy ? 'PROGRAMADO' : 'REAL');

      if (proyectoPreseleccionadoId) {
        setTipoOrigen('Tarea Proyecto');
        setSelectedProyecto(proyectoPreseleccionadoId);
        setSelectedActividad('');
        if (tareaPreseleccionadaId) setSelectedTarea(tareaPreseleccionadaId);
      } else {
        setTipoOrigen('Actividad Personal');
        setSelectedProyecto('');
        setSelectedHito('');
        setSelectedTarea('');
        setSelectedActividad('');
      }
    }

    return () => {
      cancelado = true;
    };
  }, [isOpen, gastoEditar, proyectoPreseleccionadoId, tareaPreseleccionadaId, initialSlot]);

  // Preselección no destructiva de cuenta predeterminada cuando cuentasActivas termina de cargar
  useEffect(() => {
    if (!isOpen || gastoEditar || cuentaId || cuentasActivas.length === 0) return;
    const pred = cuentasActivas.find((c) => c.es_predeterminada);
    if (pred) {
      setCuentaId(pred.id);
    }
  }, [isOpen, gastoEditar, cuentaId, cuentasActivas]);

  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);

  // Conmutador automático de fecha
  const handleFechaChange = (nuevaFecha: string) => {
    setFecha(nuevaFecha);
    const hoy = formatFechaIsoLocal(new Date());
    if (nuevaFecha > hoy) {
      setModoDual('PROGRAMADO');
    }
  };

  // Handlers WBS Cascada
  const handleSelectProyecto = (cod: string) => {
    setSelectedProyecto(cod);
    setSelectedHito('');
    setSelectedTarea('');
  };

  const handleSelectHito = (cod: string) => {
    setSelectedHito(cod);
    setSelectedTarea('');
  };

  const handleSelectTarea = (cod: string) => {
    setSelectedTarea(cod);
  };

  // Guardado Asíncrono
  const handleGuardar = useCallback(async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submittingRef.current) return;
    if (!descripcion.trim() || !Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999_999.99) {
      setErrorMsg('Ingresa una descripción válida y un monto positivo');
      return;
    }
    if (moneda !== 'PEN' && (!Number.isFinite(tipoCambio) || tipoCambio <= 0 || tipoCambio > 999_999.9999)) {
      setErrorMsg('Ingresa un tipo de cambio válido mayor a cero');
      return;
    }
    submittingRef.current = true;
    setGuardando(true);
    setErrorMsg(null);
    try {

    let idProyectoFinal =
      tipoOrigen === 'Tarea Proyecto'
        ? selectedProyecto || proyectoSeleccionado?.codigo_legado || proyectoSeleccionado?.id || undefined
        : undefined;

    // Si no tenemos id_proyecto directo pero sí tarea seleccionada, resolver proyecto desde la tarea
    if (tipoOrigen === 'Tarea Proyecto' && !idProyectoFinal && selectedTarea) {
      const tareaObj = listaTareas.find((t) => t.codigo_legado === selectedTarea || t.id === selectedTarea);
      if (tareaObj) {
        idProyectoFinal = tareaObj.proyecto_codigo || (tareaObj as TareaConCamposLegadosGasto).proyecto_id || undefined;
      }
    }

    // O si tenemos hito seleccionado
    if (tipoOrigen === 'Tarea Proyecto' && !idProyectoFinal && selectedHito) {
      const hitoObj = listaHitos.find((h) => h.codigo_legado === selectedHito || h.id === selectedHito);
      if (hitoObj) {
        idProyectoFinal = hitoObj.proyecto_codigo || (hitoObj as HitoConCamposLegadosGasto).proyecto_id || undefined;
      }
    }

    const idTareaFinal =
      tipoOrigen === 'Tarea Proyecto'
        ? selectedTarea || undefined
        : undefined;

    const fechaGastoFinal = fecha || formatFechaIsoLocal(new Date());
    const nuevaReglaId = !gastoEditar && esRecurrente ? generateSafeUUID() : null;

    const esVinculoActividad = tipoOrigen === 'Actividad Personal' && Boolean(selectedActividad.trim());
    const tipoOrigenFinal =
      tipoOrigen === 'Tarea Proyecto'
        ? 'TAREA_PROYECTO'
        : esVinculoActividad
          ? 'ACTIVIDAD'
          : 'ACTIVIDAD_PERSONAL';

    const payloadDatos: Partial<GastoRecord> & { hora_inicio?: string } = {
      tipo_origen: tipoOrigenFinal,
      id_proyecto: idProyectoFinal,
      id_tarea: idTareaFinal,
      cuenta_id: cuentaId || null,
      ...(nuevaReglaId
        ? { recurrencia_id: nuevaReglaId, fecha_ocurrencia_original: fechaGastoFinal }
        : {}),
      id_origen_vinculado:
        tipoOrigen === 'Tarea Proyecto'
          ? selectedTarea || selectedHito || idProyectoFinal || undefined
          : esVinculoActividad
            ? selectedActividad.trim()
            : undefined,
      categoria_gasto: categoriaGasto,
      fecha_gasto: fechaGastoFinal,
      hora_inicio: hora || '09:00',
      descripcion_gasto: descripcion.trim(),
      moneda_original: moneda,
      monto_original: montoNum,
      tipo_cambio: tipoCambio,
      monto_pen: montoPEN,
      metodo_pago: metodoPago,
      estado_pago: modoDual === 'REAL' ? 'PAGADO' : 'PENDIENTE',
      agendar_calendar: agendarCalendar,
      agendado_calendar: agendarCalendar ? 'Sí' : 'No'
    };

    let resultado: GastoRecord;
    if (gastoEditar) {
      resultado = await actualizarGasto(gastoEditar.id, payloadDatos);
      if (gastoEditar.recurrencia_id && alcanceEdicion === 'ESTE_Y_FUTUROS') {
        await actualizarReglaRecurrencia(
          gastoEditar.recurrencia_id,
          {
            descripcion: descripcion.trim(),
            categoria: categoriaGasto,
            moneda_original: moneda,
            monto_original: montoNum,
            tipo_cambio: tipoCambio,
            cuenta_id: cuentaId || null,
            metodo_pago: metodoPago
          },
          'REGLA_Y_FUTURAS_PROGRAMADAS'
        );
      }
    } else {
      const { gasto, calendarResult } = await crearGastoDetallado(payloadDatos);
      resultado = gasto;

      if (nuevaReglaId) {
        await crearReglaRecurrencia(
          {
            id: nuevaReglaId,
            tipo_flujo: 'GASTO',
            descripcion: descripcion.trim(),
            categoria: categoriaGasto,
            moneda_original: moneda,
            monto_original: montoNum,
            tipo_cambio: tipoCambio,
            cuenta_id: cuentaId || null,
            metodo_pago: metodoPago,
            frecuencia: frecuenciaRecurrencia,
            fecha_inicio: fechaGastoFinal,
            fecha_fin: fechaFinRecurrencia.trim() || null,
            proxima_fecha_generacion: fechaGastoFinal,
            activa: true
          },
          { omitirPrimeraFecha: fechaGastoFinal }
        );
      }

      if (agendarCalendar && calendarResult) {
        if (calendarResult.success && calendarResult.mode === 'API_V3') {
          mostrarToastCobalt('Gasto sincronizado en Google Calendar', 'success');
        } else if (calendarResult.requiereAuth) {
          mostrarToastCobalt(
            'Gasto guardado · Reconecta Google Calendar para sincronizar',
            'warning',
            4000
          );
        } else if (!calendarResult.success && calendarResult.error) {
          mostrarToastCobalt(`Gasto guardado · ${calendarResult.error}`, 'warning', 4000);
        }
      }
    }

    if (gastoEditar) {
      const listaRaw = await obtenerConfiguracion<string[]>(GASTOS_POR_DETALLAR_CONFIG_KEY, []);
      const listaActual = normalizarIdsPorDetallar(listaRaw);
      if (listaActual.includes(gastoEditar.id)) {
        const listaActualizada = quitarIdPorDetallar(listaActual, gastoEditar.id);
        await guardarConfiguracion(GASTOS_POR_DETALLAR_CONFIG_KEY, listaActualizada);
        window.dispatchEvent(new CustomEvent('pmo:por-detallar-updated', { detail: listaActualizada }));
        void syncManager.syncPendingRecords().catch(() => {});
      }
    }

      if (onGuardadoExitoso) onGuardadoExitoso(resultado);
      onClose();
    } catch (err) {
      if (import.meta.env.DEV) console.error('[useGastoForm] Error guardando gasto:', err);
      setErrorMsg('No se pudo guardar el gasto. Intenta nuevamente.');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  }, [
    descripcion,
    montoNum,
    tipoOrigen,
    selectedTarea,
    selectedHito,
    selectedProyecto,
    selectedActividad,
    categoriaGasto,
    fecha,
    hora,
    moneda,
    tipoCambio,
    montoPEN,
    metodoPago,
    cuentaId,
    esRecurrente,
    frecuenciaRecurrencia,
    fechaFinRecurrencia,
    alcanceEdicion,
    modoDual,
    agendarCalendar,
    gastoEditar,
    proyectoSeleccionado,
    listaTareas,
    listaHitos,
    onGuardadoExitoso,
    onClose
  ]);

  // Listener de Teclado (Ctrl+Enter / Cmd+Enter; Escape vive en ModalGasto.tsx bajo LIFO)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleGuardar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleGuardar]);

  // Eliminación con Búfer Undo
  const handleEliminar = () => {
    if (!gastoEditar) return;
    const targetId = gastoEditar.id;
    const desc = gastoEditar.descripcion_gasto || gastoEditar.codigo_legado || 'Gasto';
    programarEliminacion({
      tabla: 'gastos',
      id: targetId,
      etiqueta: desc,
      tipo: 'GASTO',
      commit: async () => {
        await eliminarGasto(targetId);
      }
    });
    onClose();
  };

  return {
    isOpen,
    onClose,
    gastoEditar,
    errorMsg,
    setErrorMsg,
    modoDual,
    setModoDual,
    descripcion,
    setDescripcion,
    tipoOrigen,
    setTipoOrigen,
    categoriaGasto,
    setCategoriaGasto,
    montoOriginal,
    setMontoOriginal,
    moneda,
    setMoneda,
    handleMonedaChange,
    tipoCambio,
    setTipoCambio,
    fecha,
    hora,
    setHora,
    esRecurrente,
    setEsRecurrente,
    frecuenciaRecurrencia,
    setFrecuenciaRecurrencia,
    fechaFinRecurrencia,
    setFechaFinRecurrencia,
    alcanceEdicion,
    setAlcanceEdicion,
    agendarCalendar,
    setAgendarCalendar,
    metodoPago,
    setMetodoPago,
    cuentaId,
    setCuentaId,
    cuentasActivas,
    selectedActividad,
    setSelectedActividad,
    actividadesActivas,
    montoPEN,
    selectedProyecto,
    selectedHito,
    selectedTarea,
    handleSelectProyecto,
    handleSelectHito,
    handleSelectTarea,
    proyectoSeleccionado,
    hitoSeleccionado,
    metricasEVMHito,
    opcionesProyectos,
    opcionesHitos,
    opcionesTareas,
    handleFechaChange,
    handleGuardar,
    handleEliminar,
    guardando
  };
}

