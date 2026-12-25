/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalIngreso.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-F1-P1.2b
 * DESCRIPCIÓN: Modal interactivo de registro y edición de ingresos (Modo Dual:
 *              Real vs Programado) con paridad 1:1 de Modal_Finanzas.html,
 *              createPortal y elevación canónica z-[10000].
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { db, obtenerConfiguracion } from '../../db/db';
import {
  TIPO_CAMBIO_CONFIG_KEY,
  DEFAULT_TIPO_CAMBIO,
  type TipoCambioConfig
} from '../../utils/finanzasHelpers';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import type {
  IngresoRecord,
  ProyectoRecord,
  CuentaFinancieraRecord,
  FrecuenciaRecurrenciaFinanciera
} from '../../types';

const EMPTY_MODAL_INGRESO_DATA: {
  proyectos: ProyectoRecord[];
  cuentas: CuentaFinancieraRecord[];
} = { proyectos: [], cuentas: [] };
import type { CalendarSlotPrefill } from '../../hooks/useCalendarEngine';
import {
  X,
  Clock,
  Save,
  Trash2,
  FolderKanban,
  Repeat
} from 'lucide-react';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { crearIngresoDetallado, actualizarIngreso, eliminarIngreso } from '../../services/ingresosService';
import {
  crearReglaRecurrencia,
  actualizarReglaRecurrencia
} from '../../services/recurrenciaFinancieraService';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { SelectIconicoCobalt } from '../UI/SelectIconicoCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { InputHoraCobalt } from '../UI/InputHoraCobalt';
import { SeccionNotasVinculadasModal } from '../Notas/SeccionNotasVinculadasModal';
import {
  OPCIONES_MONEDA_COBALT,
  OPCIONES_CATEGORIA_INGRESO_COBALT,
  OPCIONES_CUENTA_DESTINO_COBALT
} from '../../constants/uiMappers';

export interface ModalIngresoProps {
  isOpen: boolean;
  onClose: () => void;
  ingresoEditar?: IngresoRecord | null;
  initialSlot?: CalendarSlotPrefill | null;
  initialProyectoId?: string | null;
  initialProyectoCodigo?: string | null;
  onGuardadoExitoso?: (ingreso: IngresoRecord) => void;
}

export const ModalIngreso: React.FC<ModalIngresoProps> = ({
  isOpen,
  onClose,
  ingresoEditar,
  initialSlot = null,
  initialProyectoId = null,
  initialProyectoCodigo = null,
  onGuardadoExitoso
}) => {
  useBodyScrollLock(isOpen);
  const { programarEliminacion } = useUndoDelete();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modo Dual: Real vs Programado
  const [modoDual, setModoDual] = useState<'REAL' | 'PROGRAMADO'>('REAL');

  // Form fields
  const [descripcion, setDescripcion] = useState('');
  const [categoriaIngreso, setCategoriaIngreso] = useState('Sueldo_Nomina');
  const [proyectoAsociado, setProyectoAsociado] = useState('PERSONAL');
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
  const [cuentaDestino, setCuentaDestino] = useState('BCP');
  const [cuentaId, setCuentaId] = useState<string>('');

  // Proyectos y Cuentas consolidados en 1 useLiveQuery con bypass cuando !isOpen (REQ-FINANZAS-13)
  const modalIngresoLive =
    useLiveQuery(
      async () => {
        if (!isOpen) return EMPTY_MODAL_INGRESO_DATA;
        const [proyectos, cuentas] = await Promise.all([
          db.proyectos.toArray(),
          db.cuentas_financieras.toArray()
        ]);
        return { proyectos, cuentas };
      },
      [isOpen],
      EMPTY_MODAL_INGRESO_DATA
    ) ?? EMPTY_MODAL_INGRESO_DATA;

  const listaProyectos = modalIngresoLive.proyectos;
  const cuentasLive = modalIngresoLive.cuentas;
  const cuentasActivas = useMemo(
    () => cuentasLive.filter((c) => c.activa !== false && c.tipo_cuenta !== 'TARJETA_CREDITO'),
    [cuentasLive]
  );

  const opcionesProyectos = useMemo(() => [
    { valor: 'PERSONAL', etiqueta: 'Ingreso Personal / Libre', subtitulo: 'Sin vinculación a proyecto', badge: 'LIBRE', colorBadge: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40 font-mono font-bold' },
    ...listaProyectos.map((p) => ({
      valor: p.codigo_legado || p.id,
      etiqueta: p.nombre_proyecto,
      subtitulo: p.codigo_legado,
      badge: p.codigo_legado,
      colorBadge: 'bg-sky-950/60 text-sky-300 border-sky-500/40 font-mono font-bold',
      icono: FolderKanban
    }))
  ], [listaProyectos]);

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

  // Cambio manual de moneda: usa TC persistido sin sobrescribir el TC histórico al editar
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

  // Carga o reset
  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);

    if (ingresoEditar) {
      setDescripcion(ingresoEditar.descripcion_ingreso || '');
      setMontoOriginal(String(ingresoEditar.monto_original || ''));
      setMoneda(ingresoEditar.moneda_original || 'PEN');
      setTipoCambio(ingresoEditar.tipo_cambio || 1.0);
      setCategoriaIngreso(ingresoEditar.categoria_ingreso || 'Sueldo_Nomina');
      const refProy =
        ingresoEditar.id_origen_vinculado ||
        ingresoEditar.ID_Origen_Vinculado ||
        ingresoEditar.id_proyecto ||
        '';
      if (refProy) {
        const refNorm = refProy.trim().toUpperCase();
        const proyMatch = listaProyectos.find(
          (p) =>
            p.codigo_legado.trim().toUpperCase() === refNorm ||
            p.id.trim().toUpperCase() === refNorm
        );
        setProyectoAsociado(proyMatch ? proyMatch.codigo_legado || proyMatch.id : refProy);
      } else {
        setProyectoAsociado('PERSONAL');
      }
      setFecha(ingresoEditar.fecha_ingreso || '');
      setHora(ingresoEditar.hora_inicio || '09:00');
      setEsRecurrente(Boolean(ingresoEditar.recurrencia_id));
      setFrecuenciaRecurrencia('MENSUAL');
      setFechaFinRecurrencia('');
      setAlcanceEdicion('SOLO_ESTE');
      setCuentaDestino(ingresoEditar.cuenta_destino || 'BCP');
      setCuentaId(ingresoEditar.cuenta_id || '');
      setModoDual(ingresoEditar.estado_cobro === 'PENDIENTE' ? 'PROGRAMADO' : 'REAL');
    } else {
      setDescripcion(initialSlot?.titulo?.trim() || '');
      setMontoOriginal(initialSlot?.monto?.trim() || '');
      setMoneda('PEN');
      setTipoCambio(1.0);
      setCategoriaIngreso('Sueldo_Nomina');
      const preseleccion = initialProyectoCodigo || initialProyectoId || '';
      if (preseleccion) {
        const preNorm = preseleccion.trim().toUpperCase();
        const proyMatch = listaProyectos.find(
          (p) =>
            p.codigo_legado.trim().toUpperCase() === preNorm ||
            p.id.trim().toUpperCase() === preNorm
        );
        setProyectoAsociado(proyMatch ? proyMatch.codigo_legado || proyMatch.id : preseleccion);
      } else {
        setProyectoAsociado('PERSONAL');
      }
      const hoy = formatFechaIsoLocal(new Date());
      const fechaInicial = initialSlot?.fecha || hoy;
      setFecha(fechaInicial);
      setHora(initialSlot?.horaInicio || '09:00');
      setEsRecurrente(false);
      setFrecuenciaRecurrencia('MENSUAL');
      setFechaFinRecurrencia('');
      setAlcanceEdicion('SOLO_ESTE');
      setAgendarCalendar(true);
      setCuentaDestino('BCP');
      setCuentaId('');
      setModoDual(fechaInicial > hoy ? 'PROGRAMADO' : 'REAL');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, ingresoEditar, initialSlot, initialProyectoId, initialProyectoCodigo]);

  // Normalización no destructiva del proyecto asociado cuando listaProyectos termina de hidratar
  useEffect(() => {
    if (!isOpen || listaProyectos.length === 0 || !proyectoAsociado || proyectoAsociado === 'PERSONAL') return;
    const norm = proyectoAsociado.trim().toUpperCase();
    const proyMatch = listaProyectos.find(
      (p) => p.codigo_legado.trim().toUpperCase() === norm || p.id.trim().toUpperCase() === norm
    );
    const canon = proyMatch ? proyMatch.codigo_legado || proyMatch.id : '';
    if (canon && canon !== proyectoAsociado) {
      setProyectoAsociado(canon);
    }
  }, [isOpen, listaProyectos, proyectoAsociado]);

  // Autoconmutar a PROGRAMADO si la fecha es futura
  const handleFechaChange = (nuevaFecha: string) => {
    setFecha(nuevaFecha);
    const hoy = formatFechaIsoLocal(new Date());
    if (nuevaFecha > hoy) {
      setModoDual('PROGRAMADO');
    }
  };

  const montoNum = parseFloat(montoOriginal) || 0;
  const montoPEN = Number((montoNum * tipoCambio).toFixed(2));

  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);

  const handleGuardar = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submittingRef.current || guardando) return;
    if (!descripcion.trim() || !Number.isFinite(montoNum) || montoNum <= 0 || montoNum > 999_999_999_999.99) {
      setErrorMsg('Ingresa una descripción y un monto válido mayor a cero');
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

    const esProyecto = proyectoAsociado !== 'PERSONAL' && Boolean(proyectoAsociado.trim());
    const proySeleccionado = esProyecto
      ? listaProyectos.find(
          (p) =>
            p.codigo_legado === proyectoAsociado ||
            p.id === proyectoAsociado ||
            p.codigo_legado.trim().toUpperCase() === proyectoAsociado.trim().toUpperCase()
        )
      : undefined;

    const fechaIngresoFinal = fecha || formatFechaIsoLocal(new Date());
    const nuevaReglaId = !ingresoEditar && esRecurrente ? generateSafeUUID() : null;

    const payloadDatos: Partial<IngresoRecord> & { hora_inicio?: string } = {
      tipo_origen: esProyecto ? 'PROYECTO' : 'LIBRE_CORRIENTE',
      id_proyecto: esProyecto
        ? proySeleccionado?.id || initialProyectoId || proyectoAsociado
        : undefined,
      id_origen_vinculado: esProyecto
        ? proySeleccionado?.codigo_legado || initialProyectoCodigo || proyectoAsociado
        : undefined,
      cuenta_id: cuentaId || null,
      ...(nuevaReglaId
        ? { recurrencia_id: nuevaReglaId, fecha_ocurrencia_original: fechaIngresoFinal }
        : {}),
      categoria_ingreso: categoriaIngreso,
      fecha_ingreso: fechaIngresoFinal,
      hora_inicio: hora || '09:00',
      descripcion_ingreso: descripcion.trim(),
      moneda_original: moneda,
      monto_original: montoNum,
      tipo_cambio: tipoCambio,
      monto_pen: montoPEN,
      cuenta_destino: cuentaDestino,
      estado_cobro: modoDual === 'REAL' ? 'COBRADO' : 'PENDIENTE',
      agendar_calendar: agendarCalendar,
      agendado_calendar: agendarCalendar ? 'Sí' : 'No'
    };

    let resultado: IngresoRecord;
    if (ingresoEditar) {
      resultado = await actualizarIngreso(ingresoEditar.id, payloadDatos);
      if (ingresoEditar.recurrencia_id && alcanceEdicion === 'ESTE_Y_FUTUROS') {
        await actualizarReglaRecurrencia(
          ingresoEditar.recurrencia_id,
          {
            descripcion: descripcion.trim(),
            categoria: categoriaIngreso,
            moneda_original: moneda,
            monto_original: montoNum,
            tipo_cambio: tipoCambio,
            cuenta_id: cuentaId || null,
            metodo_pago: cuentaDestino
          },
          'REGLA_Y_FUTURAS_PROGRAMADAS'
        );
      }
    } else {
      const { ingreso, calendarResult } = await crearIngresoDetallado(payloadDatos);
      resultado = ingreso;

      if (nuevaReglaId) {
        await crearReglaRecurrencia(
          {
            id: nuevaReglaId,
            tipo_flujo: 'INGRESO',
            descripcion: descripcion.trim(),
            categoria: categoriaIngreso,
            moneda_original: moneda,
            monto_original: montoNum,
            tipo_cambio: tipoCambio,
            cuenta_id: cuentaId || null,
            metodo_pago: cuentaDestino,
            frecuencia: frecuenciaRecurrencia,
            fecha_inicio: fechaIngresoFinal,
            fecha_fin: fechaFinRecurrencia.trim() || null,
            proxima_fecha_generacion: fechaIngresoFinal,
            activa: true
          },
          { omitirPrimeraFecha: fechaIngresoFinal }
        );
      }

      if (agendarCalendar && calendarResult) {
        if (calendarResult.success && calendarResult.mode === 'API_V3') {
          mostrarToastCobalt('Ingreso sincronizado en Google Calendar', 'success');
        } else if (calendarResult.requiereAuth) {
          mostrarToastCobalt(
            'Ingreso guardado · Reconecta Google Calendar para sincronizar',
            'warning',
            4000
          );
        } else if (!calendarResult.success && calendarResult.error) {
          mostrarToastCobalt(`Ingreso guardado · ${calendarResult.error}`, 'warning', 4000);
        }
      }
    }

      if (onGuardadoExitoso) onGuardadoExitoso(resultado);
      onClose();
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalIngreso] Error guardando ingreso:', err);
      setErrorMsg('No se pudo guardar el ingreso. Intenta nuevamente.');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  // Listener de Teclado (Escape y Ctrl+Enter / Cmd+Enter)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleGuardar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, handleGuardar]);

  const handleEliminar = () => {
    if (!ingresoEditar) return;
    const targetId = ingresoEditar.id;
    const desc = ingresoEditar.descripcion_ingreso || ingresoEditar.codigo_legado || 'Ingreso';
    programarEliminacion({
      tabla: 'ingresos',
      id: targetId,
      etiqueta: desc,
      tipo: 'INGRESO',
      commit: async () => {
        await eliminarIngreso(targetId);
      }
    });
    onClose();
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-ingreso"
      cardId="modal-ingreso-card"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="portal-surface elevation-3 w-full max-w-xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border-t sm:border border-slate-700/60 flex flex-col shadow-cobalt-3 relative text-slate-100 overflow-hidden"
    >
        {/* Cabecera */}
        <div
          id="modal-ingreso-header"
          className="shrink-0 px-5 sm:px-6 py-3.5 border-b border-slate-800 flex justify-between items-center bg-[#0A101D]"
        >
          <div className="flex items-center gap-2">
            <span
              id="badge-ingreso-header-dot"
              className={`w-3 h-3 rounded-full shadow-sm ${
                modoDual === 'REAL' ? 'bg-emerald-500' : 'bg-amber-500'
              }`}
            />
            <div>
              <h3 id="txt-modal-ingreso-titulo" className="font-bold text-sm text-emerald-400 leading-tight">
                {ingresoEditar
                  ? `Modificar Ingreso (${ingresoEditar.codigo_legado})`
                  : modoDual === 'REAL'
                  ? 'Registrar Ingreso Inmediato'
                  : 'Registrar Ingreso Programado'}
              </h3>
              <span className="text-[10px] text-slate-400">Inyección de liquidez y cobros proyectados</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              id="badge-ingreso-modo"
              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                modoDual === 'REAL'
                  ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                  : 'bg-amber-950 text-amber-300 border border-amber-800/60'
              }`}
            >
              {modoDual === 'REAL' ? 'Real / Inmediato' : 'Programado / Futuro'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-lg text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              title="Cerrar (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Micro-banner de Error de Validación Inline con Altura Reservada Anti-CLS */}
        <div className="mx-5 min-h-[24px] mt-2 flex items-center">
          <div
            className={`w-full px-3 py-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center justify-between transition-opacity duration-200 ${
              errorMsg ? 'opacity-100' : 'opacity-0 pointer-events-none'
            }`}
          >
            <span>{errorMsg || ''}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="p-0.5 text-rose-400 hover:text-rose-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Selector Segmentado: Modo Dual */}
        <div className="px-5 pt-3 pb-2 bg-slate-900/40 border-b border-slate-800">
          <div className="grid grid-cols-2 p-1 bg-slate-900/90 rounded-xl gap-1 text-xs border border-slate-800/60">
            <button
              type="button"
              onClick={() => setModoDual('REAL')}
              className={`py-1.5 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                modoDual === 'REAL'
                  ? 'bg-slate-800 text-emerald-300 shadow-xs border border-emerald-800/50'
                  : 'text-slate-400 hover:text-emerald-400'
              }`}
            >
              <span>Movimiento Real / Inmediato</span>
            </button>
            <button
              type="button"
              onClick={() => setModoDual('PROGRAMADO')}
              className={`py-1.5 px-3 rounded-lg font-medium flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                modoDual === 'PROGRAMADO'
                  ? 'bg-slate-800 text-amber-300 shadow-xs border border-amber-800/50 font-bold'
                  : 'text-slate-400 hover:text-amber-400'
              }`}
            >
              <span>Movimiento Programado / Futuro</span>
            </button>
          </div>
        </div>

        {/* Formulario */}
        <form onSubmit={handleGuardar} className="flex flex-col flex-1 min-h-0 overflow-hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:py-4 min-h-0 space-y-3.5 custom-scrollbar text-xs">
            {/* Monto Hero en Tope (Mobile-First) */}
            <div className="p-3.5 rounded-2xl bg-[#040711]/90 border border-slate-800/80 shadow-inner">
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="input-monto-ingreso"
                  className="font-semibold text-[11px] uppercase tracking-wider text-slate-400"
                >
                  Monto del Ingreso
                </label>
                <div className="w-36 shrink-0">
                  <SelectIconicoCobalt<'PEN' | 'USD' | 'EUR'>
                    valor={moneda}
                    onChange={handleMonedaChange}
                    opciones={OPCIONES_MONEDA_COBALT}
                  />
                </div>
              </div>
              <input
                id="input-monto-ingreso"
                type="number"
                step="0.01"
                min="0.01"
                inputMode="decimal"
                required
                value={montoOriginal}
                onKeyDown={(e) => {
                  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                }}
                onChange={(e) => setMontoOriginal(e.target.value)}
                placeholder="0.00"
                className="w-full bg-[#0D1526] border border-slate-800/80 focus:border-sky-500/80 focus:ring-1 focus:ring-sky-500/50 rounded-xl px-3 text-3xl font-mono tabular-nums font-bold text-center py-2.5 text-slate-100 placeholder-slate-600 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none transition-colors duration-150"
              />
              {moneda !== 'PEN' && (
                <div className="mt-2 text-center text-xs font-mono tabular-nums font-bold text-emerald-400">
                  ≈ S/ {montoPEN}
                </div>
              )}
            </div>

            {/* Descripción */}
            <div>
              <label className="block font-semibold mb-1 text-slate-300">
                Descripción / Concepto Comercial
              </label>
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                required
                placeholder="Ej. Pago de cliente ABC, Sueldo mensual, Cobro de factura..."
                className="w-full bg-slate-900/60 border border-slate-800 text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:ring-1 focus:ring-sky-500/50 rounded-xl p-2.5 outline-none font-medium"
              />
            </div>

            {/* Origen y Proyecto */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <SelectIconicoCobalt
                  label="Origen / Fuente"
                  valor={categoriaIngreso}
                  onChange={(nuevaCat) => setCategoriaIngreso(nuevaCat)}
                  opciones={OPCIONES_CATEGORIA_INGRESO_COBALT}
                />
              </div>
              <div>
                <SelectIconicoCobalt
                  label="Proyecto Asociado"
                  valor={proyectoAsociado}
                  onChange={(nuevoProy) => setProyectoAsociado(nuevoProy)}
                  opciones={opcionesProyectos}
                />
              </div>
            </div>

            {/* Selector opcional de Cuenta Bancaria / Billetera */}
            {cuentasActivas.length > 0 && (
              <div>
                <label htmlFor="select-cuenta-ingreso" className="block font-semibold text-slate-300 mb-1">
                  Cuenta Destino Vinculada (Opcional)
                </label>
                <select
                  id="select-cuenta-ingreso"
                  value={cuentaId}
                  onChange={(e) => setCuentaId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#040711] border border-slate-800 focus:border-sky-500/70 text-slate-100 text-xs font-medium outline-none cursor-pointer"
                >
                  <option value="" className="bg-[#0D1526]">Sin cuenta vinculada</option>
                  {cuentasActivas.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#0D1526]">
                      {c.nombre} ({c.moneda})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Fecha y TC */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <InputFechaCobalt
                  label={modoDual === 'REAL' ? 'Fecha de Cobro / Depósito' : 'Fecha Prevista de Cobro'}
                  value={fecha}
                  onChange={handleFechaChange}
                  required
                  className="rounded-xl p-2 font-medium"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-200">Tipo de Cambio</label>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-800/60 flex items-center gap-1 font-mono">
                    TC: {tipoCambio.toFixed(3)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={tipoCambio}
                    disabled={moneda === 'PEN'}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => {
                      const parsed = parseFloat(e.target.value);
                      if (Number.isFinite(parsed) && parsed > 0) {
                        setTipoCambio(parsed);
                      }
                    }}
                    className={`w-full bg-[#040711] border border-slate-800 rounded-xl p-2 font-mono tabular-nums font-bold outline-none transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                      moneda === 'PEN'
                        ? 'text-slate-500 cursor-not-allowed'
                        : 'text-slate-100 focus:border-sky-500/70 focus:ring-1 focus:ring-sky-500/40'
                    }`}
                  />
                  {moneda !== 'PEN' && (
                    <span className="text-[11px] font-mono font-bold text-emerald-400 shrink-0">
                      ≈ S/ {montoPEN}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* RECURRENCIA REAL (Creación) O ALCANCE DE EDICIÓN (Edición de recurrente) */}
            {!ingresoEditar ? (
              <div className="p-3.5 rounded-2xl bg-[#040711]/80 border border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                    <Repeat className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                    <span>Periodicidad del Ingreso</span>
                  </span>
                  <div className="grid grid-cols-2 p-0.5 rounded-lg bg-[#0D1526] border border-slate-800 gap-0.5">
                    <button
                      type="button"
                      onClick={() => setEsRecurrente(false)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        !esRecurrente
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      Puntual
                    </button>
                    <button
                      type="button"
                      onClick={() => setEsRecurrente(true)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                        esRecurrente
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : 'text-slate-400 hover:text-slate-200 border border-transparent'
                      }`}
                    >
                      Recurrente
                    </button>
                  </div>
                </div>

                {esRecurrente && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/60">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">Frecuencia</label>
                      <select
                        value={frecuenciaRecurrencia}
                        onChange={(e) => setFrecuenciaRecurrencia(e.target.value as FrecuenciaRecurrenciaFinanciera)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 text-xs font-medium outline-none focus:border-emerald-500/60 cursor-pointer"
                      >
                        <option value="SEMANAL" className="bg-[#0D1526]">Semanal (cada 7 días)</option>
                        <option value="QUINCENAL" className="bg-[#0D1526]">Quincenal (cada 15 días)</option>
                        <option value="MENSUAL" className="bg-[#0D1526]">Mensual</option>
                        <option value="BIMESTRAL" className="bg-[#0D1526]">Bimestral (cada 2 meses)</option>
                        <option value="ANUAL" className="bg-[#0D1526]">Anual</option>
                      </select>
                    </div>
                    <div>
                      <InputFechaCobalt
                        label="Fecha Fin (Opcional)"
                        value={fechaFinRecurrencia}
                        onChange={setFechaFinRecurrencia}
                        className="min-h-[42px] rounded-xl px-3 py-2"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : ingresoEditar.recurrencia_id ? (
              <div className="p-3.5 rounded-2xl bg-emerald-950/20 border border-emerald-500/30 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                  <Repeat className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
                  <span>Alcance de edición (Ingreso Recurrente)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAlcanceEdicion('SOLO_ESTE')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      alcanceEdicion === 'SOLO_ESTE'
                        ? 'bg-sky-500/15 text-sky-200 border-sky-500/40'
                        : 'bg-[#040711]/70 text-slate-400 border-slate-800'
                    }`}
                  >
                    Solo este movimiento
                  </button>
                  <button
                    type="button"
                    onClick={() => setAlcanceEdicion('ESTE_Y_FUTUROS')}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                      alcanceEdicion === 'ESTE_Y_FUTUROS'
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/40'
                        : 'bg-[#040711]/70 text-slate-400 border-slate-800'
                    }`}
                  >
                    Este y futuros programados
                  </button>
                </div>
              </div>
            ) : null}

            {/* BLOQUE EXCLUSIVO PARA INGRESOS PROGRAMADOS */}
            {modoDual === 'PROGRAMADO' && (
              <div
                id="bloque-ingreso-programado"
                className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/60 space-y-3 transform-gpu transition-opacity duration-200"
              >
                <div className="flex items-center gap-2 text-amber-200 font-bold text-xs">
                  <Clock className="w-4 h-4 text-amber-400" />
                  <span>Parámetros de Cobro Proyectado</span>
                </div>

                <div>
                  <InputHoraCobalt
                    label="Hora Prevista de Cobro"
                    value={hora}
                    onChange={setHora}
                    className="p-2 rounded-lg"
                  />
                </div>

                <div className="pt-1 border-t border-amber-800/40">
                  <SwitchCobalt
                    id="switch-ingreso-calendar"
                    checked={agendarCalendar}
                    onChange={setAgendarCalendar}
                    label="Agendar en Google Calendar"
                    sublabel="Recordatorio financiero sincronizado"
                    size="sm"
                  />
                </div>
              </div>
            )}

            {/* Cuenta Destino */}
            <div>
              <SelectIconicoCobalt
                label={modoDual === 'REAL' ? 'Cuenta Destino (Depositado)' : 'Cuenta Destino Prevista'}
                valor={cuentaDestino}
                onChange={(nuevaCuenta) => setCuentaDestino(nuevaCuenta)}
                opciones={OPCIONES_CUENTA_DESTINO_COBALT}
              />
            </div>

            {/* Notas Vinculadas (Facturas, Recibos, Contratos) en modo edición */}
            {ingresoEditar?.codigo_legado && (
              <SeccionNotasVinculadasModal
                codigoEntidad={ingresoEditar.codigo_legado}
                tipoEntidad="INGRESO"
                tituloEntidad={descripcion || ingresoEditar.descripcion_ingreso}
              />
            )}
          </div>

          {/* Footer de Acciones */}
          <div className="shrink-0 sticky bottom-0 bg-[#0D1526] p-3 border-t border-slate-800/80 sm:px-6 z-10 flex items-center justify-between gap-2.5 shadow-lg pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {ingresoEditar ? (
              <button
                type="button"
                onClick={handleEliminar}
                className="h-11 px-3.5 border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 rounded-xl font-bold flex items-center justify-center gap-1.5 transition text-xs active:scale-95 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Eliminar</span>
              </button>
            ) : (
              <div />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-11 px-4 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800 flex items-center justify-center transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando}
                className="h-11 px-5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-sky-600 via-sky-500 to-cyan-500 shadow-[0_0_20px_rgba(56,189,248,0.25)] hover:shadow-[0_0_25px_rgba(56,189,248,0.4)] active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed transition-[transform,box-shadow] duration-150 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>
                  {guardando
                    ? 'Guardando...'
                    : ingresoEditar
                    ? 'Guardar Cambios'
                    : modoDual === 'REAL'
                    ? 'Registrar Ingreso Real'
                    : 'Guardar Cobro Programado'}
                </span>
              </button>
            </div>
          </div>
        </form>
    </ModalMotionShell>
  );
};
