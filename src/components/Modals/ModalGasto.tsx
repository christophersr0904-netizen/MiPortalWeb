/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalGasto.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-ARCH-01-EXEC (Componente de Presentación Puro / Clean UI)
 * DESCRIPCIÓN: Modal interactivo de registro y edición de egresos (Modo Dual:
 *              Real vs Programado). Desacoplado mediante el hook useGastoForm.
 *              Tokens canónicos Cobalt Aerodynamic A.2.2 preservados al 100%.
 * ============================================================================
 */

import React, { useEffect, useState } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { CollapsibleMotion } from '../UI/CollapsibleMotion';
import { useGastoForm, type UseGastoFormProps } from '../../hooks/useGastoForm';
import {
  X,
  Clock,
  Briefcase,
  User,
  Trash2,
  Save,
  FolderKanban,
  CornerDownRight,
  AlertTriangle,
  DollarSign,
  Receipt,
  CalendarClock,
  ChevronDown,
  SlidersHorizontal,
  Repeat
} from 'lucide-react';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { SelectIconicoCobalt } from '../UI/SelectIconicoCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { InputHoraCobalt } from '../UI/InputHoraCobalt';
import { SeccionNotasVinculadasModal } from '../Notas/SeccionNotasVinculadasModal';
import {
  OPCIONES_MONEDA_COBALT,
  OPCIONES_CATEGORIA_GASTO_COBALT,
  OPCIONES_METODO_PAGO_COBALT
} from '../../constants/uiMappers';
import type { FrecuenciaRecurrenciaFinanciera } from '../../types';

export type ModalGastoProps = UseGastoFormProps;

export const ModalGasto: React.FC<ModalGastoProps> = (props) => {
  const {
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
  } = useGastoForm(props);

  const [detallesAvanzadosAbiertos, setDetallesAvanzadosAbiertos] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (gastoEditar) {
      const tieneDetalleAvanzado =
        gastoEditar.tipo_origen === 'TAREA_PROYECTO' ||
        Boolean(
          gastoEditar.id_proyecto ||
          gastoEditar.ID_Proyecto ||
          gastoEditar.proyecto_id ||
          gastoEditar.id_tarea ||
          gastoEditar.id_origen_vinculado ||
          gastoEditar.comprobante_url ||
          gastoEditar.id_evento_calendar ||
          gastoEditar.agendado_calendar === 'Sí'
        );
      setDetallesAvanzadosAbiertos(tieneDetalleAvanzado);
    } else {
      setDetallesAvanzadosAbiertos(Boolean(props.proyectoPreseleccionadoId));
    }
  }, [isOpen, gastoEditar, props.proyectoPreseleccionadoId]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-gasto"
      cardId="modal-gasto-card"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="portal-surface elevation-3 w-full max-w-2xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border-t sm:border border-slate-700/60 flex flex-col shadow-cobalt-3 relative text-slate-100 overflow-hidden"
    >
        {/* Cabecera Dinámica */}
        <div
          id="modal-gasto-header"
          className="shrink-0 px-5 sm:px-6 py-3.5 border-b border-slate-800/80 flex justify-between items-center bg-[#0A101D]"
        >
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                modoDual === 'REAL'
                  ? 'bg-emerald-950/60 text-emerald-400 border-emerald-500/30 shadow-[0_0_14px_rgba(16,185,129,0.18)]'
                  : 'bg-amber-950/60 text-amber-400 border-amber-500/30 shadow-[0_0_14px_rgba(245,158,11,0.18)]'
              }`}
            >
              {modoDual === 'REAL' ? (
                <Receipt className="w-4 h-4" strokeWidth={1.75} />
              ) : (
                <CalendarClock className="w-4 h-4" strokeWidth={1.75} />
              )}
            </div>
            <div>
              <h3 id="txt-modal-gasto-titulo" className="font-bold text-sm text-slate-100 leading-tight">
                {gastoEditar
                  ? `Modificar Gasto (${gastoEditar.codigo_legado})`
                  : modoDual === 'REAL'
                  ? 'Registrar Gasto Inmediato'
                  : 'Registrar Gasto Programado'}
              </h3>
              <span className="text-[10px] text-slate-400">Control de salidas y compromisos financieros</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              id="badge-gasto-modo"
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
              aria-label="Cerrar modal de gasto"
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-lg text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              title="Cerrar (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Micro-banner de Error de Validación Inline */}
        {errorMsg && (
          <div className="mx-5 mt-2 px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs flex items-center justify-between motion-ios-backdrop">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Cerrar mensaje de error"
              className="p-0.5 text-rose-400 hover:text-rose-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Selector Segmentado: Modo Dual */}
        <div className="px-5 pt-3 pb-2 bg-slate-900/40 border-b border-slate-800">
          <div className="grid grid-cols-2 p-1 bg-slate-900/90 rounded-xl gap-1 text-xs border border-slate-800/60">
            <button
              type="button"
              id="btn-modo-gasto-real"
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
              id="btn-modo-gasto-prog"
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
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:py-5 min-h-0 space-y-4 sm:space-y-4.5 custom-scrollbar text-xs">
            {/* Monto Hero en Tope (Mobile-First) */}
            <div className="p-3.5 rounded-2xl bg-[#040711]/90 border border-slate-800/80 shadow-inner">
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor="input-monto-gasto"
                  className="font-semibold text-[11px] uppercase tracking-wider text-slate-400"
                >
                  Monto del Gasto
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
                id="input-monto-gasto"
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
                className="w-full bg-[#0D1526] border border-slate-800/80 focus:border-sky-500/80 focus:ring-1 focus:ring-sky-500/50 rounded-xl px-3 text-3xl font-mono tabular-nums font-bold text-center py-2 text-slate-100 placeholder-slate-600 outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none transition-colors duration-150"
              />
              {moneda !== 'PEN' && (
                <div className="mt-1.5 text-center text-[11px] font-mono tabular-nums font-bold text-emerald-400">
                  ≈ S/ {montoPEN}
                </div>
              )}
            </div>

            {/* Concepto */}
            <div>
              <label className="block font-semibold mb-1 text-slate-300">
                Descripción / Concepto Comercial
              </label>
              <input
                type="text"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                required
                placeholder="Ej: Compra de insumos, Suscripción Figma, Almuerzo cliente..."
                className="w-full bg-slate-900/60 border border-slate-800 text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:ring-1 focus:ring-sky-500/50 rounded-xl p-2.5 outline-none font-medium"
              />
            </div>

            {/* Acordeón Detalles Avanzados (Proyecto, Calendario, Comprobante) */}
            <div className="rounded-2xl border border-slate-800/80 bg-[#040711]/60 overflow-hidden">
              <button
                type="button"
                id="btn-toggle-detalles-avanzados-gasto"
                aria-expanded={detallesAvanzadosAbiertos}
                onClick={() => setDetallesAvanzadosAbiertos((prev) => !prev)}
                className="w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition cursor-pointer"
              >
                <span className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>Detalles avanzados (Proyecto, Calendario, Comprobante)</span>
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform duration-200 shrink-0 ${
                    detallesAvanzadosAbiertos ? 'rotate-180 text-sky-300' : ''
                  }`}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </button>

              <CollapsibleMotion
                isOpen={detallesAvanzadosAbiertos}
                id="modal-gasto-detalles-avanzados"
                permitirOverflowAlAbrir={true}
              >
                <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-800/60 space-y-3.5">
                  {/* Clasificación / Origen */}
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Origen / Clasificación del Gasto
                    </label>
                    <div className="grid grid-cols-2 p-1 bg-slate-900/80 rounded-xl gap-1 text-xs border border-slate-800/60">
                      <button
                        type="button"
                        onClick={() => setTipoOrigen('Actividad Personal')}
                        className={`min-h-[38px] py-1.5 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                          tipoOrigen === 'Actividad Personal'
                            ? 'bg-slate-800 text-white shadow-2xs'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        <User className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Actividad Personal</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTipoOrigen('Tarea Proyecto')}
                        className={`min-h-[38px] py-1.5 px-3 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-colors duration-150 cursor-pointer ${
                          tipoOrigen === 'Tarea Proyecto'
                            ? 'bg-slate-800 text-white shadow-2xs'
                            : 'text-slate-400 hover:text-sky-300'
                        }`}
                      >
                        <Briefcase className="w-3.5 h-3.5" strokeWidth={1.75} />
                        <span>Tarea Proyecto</span>
                      </button>
                    </div>
                  </div>

                  {/* Selector opcional de Hábito / Actividad Personal (ACT-XXX) */}
                  {tipoOrigen === 'Actividad Personal' && actividadesActivas.length > 0 && (
                    <div>
                      <label htmlFor="select-actividad-gasto" className="block font-semibold text-slate-300 mb-1">
                        Vincular a Hábito / Actividad Personal (Opcional)
                      </label>
                      <select
                        id="select-actividad-gasto"
                        value={selectedActividad}
                        onChange={(e) => setSelectedActividad(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 focus:border-sky-500/70 text-slate-100 text-xs font-medium outline-none cursor-pointer"
                      >
                        <option value="" className="bg-[#0D1526]">Sin hábito vinculado</option>
                        {actividadesActivas.map((act) => {
                          const val = act.codigo_legado || act.id;
                          return (
                            <option key={act.id} value={val} className="bg-[#0D1526]">
                              {act.codigo_legado ? `[${act.codigo_legado}] ` : ''}{act.nombre_actividad}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  )}

                  {/* WBS Árbol Jerárquico Vertical 100% Ancho con Integración EVM */}
                  {tipoOrigen === 'Tarea Proyecto' && (
              <div className="p-4 rounded-2xl bg-[#040711]/85 border border-slate-800/80 shadow-inner space-y-4">
                {/* Cabecera del Bloque WBS */}
                <div className="flex items-center justify-between border-b border-slate-800/60 pb-2">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="w-4 h-4 text-sky-400" />
                    <span className="font-bold text-xs text-slate-200">
                      Imputación Jerárquica WBS
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400">
                    Estructura de Desglose de Trabajo
                  </span>
                </div>

                {/* Nivel 1: Proyecto Raíz (100% de Ancho) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
                    <label className="flex items-center gap-1.5 text-sky-300">
                      <span>1. Proyecto Raíz</span>
                    </label>
                    {proyectoSeleccionado && (
                      <span className="text-[10px] font-mono text-slate-400">
                        Tope Proyecto:{' '}
                        <strong className="text-slate-200">
                          S/ {proyectoSeleccionado.presupuesto_tope?.toLocaleString()}
                        </strong>
                      </span>
                    )}
                  </div>
                  <SelectIconicoCobalt
                    valor={selectedProyecto}
                    onChange={handleSelectProyecto}
                    opciones={opcionesProyectos}
                    placeholder="-- Seleccionar Proyecto --"
                  />
                </div>

                {/* Nivel 2: Hito / Entregable WBS (Subordinado con Guía de Rama) */}
                <div className="relative pl-3.5 sm:pl-5 border-l-2 border-purple-500/30 ml-2 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-purple-300">
                    <label className="flex items-center gap-1.5">
                      <CornerDownRight className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span>2. Hito / Entregable WBS</span>
                    </label>
                    {selectedHito && hitoSeleccionado && (
                      <span className="text-[10px] font-mono text-purple-300/80">
                        {hitoSeleccionado.wbs_code
                          ? `WBS: ${hitoSeleccionado.wbs_code}`
                          : hitoSeleccionado.codigo_legado}
                      </span>
                    )}
                  </div>
                  <SelectIconicoCobalt
                    valor={selectedHito}
                    onChange={handleSelectHito}
                    opciones={opcionesHitos}
                    disabled={!selectedProyecto}
                    placeholder={
                      selectedProyecto ? '-- Seleccionar Hito WBS --' : 'Primero selecciona un proyecto'
                    }
                  />

                  {/* Micro-Indicador de Presupuesto Restante (EVM) */}
                  {selectedHito && metricasEVMHito && metricasEVMHito.presupuestoTecho > 0 && (
                    <div className="mt-2 p-3 rounded-xl bg-[#080D1A] border border-slate-800/80 shadow-xs space-y-2 motion-ios-backdrop">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                          <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                          Presupuesto EVM del Hito
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-slate-300 text-[10px]">
                            Tope:{' '}
                            <strong className="text-slate-100 font-bold">
                              S/{' '}
                              {metricasEVMHito.presupuestoTecho.toLocaleString('es-PE', {
                                minimumFractionDigits: 2
                              })}
                            </strong>
                          </span>
                          <span
                            className={`font-mono tabular-nums font-bold px-1.5 py-0.5 rounded text-[10px] border ${
                              metricasEVMHito.excedePresupuesto
                                ? 'bg-rose-950/80 text-rose-300 border-rose-500/70 shadow-[0_0_10px_rgba(244,63,94,0.35)]'
                                : metricasEVMHito.pctConsumo > 80
                                  ? 'bg-amber-950/80 text-amber-300 border-amber-500/70'
                                  : 'bg-emerald-950/80 text-emerald-300 border-emerald-500/70'
                            }`}
                          >
                            {metricasEVMHito.pctConsumo}% consumido
                          </span>
                        </div>
                      </div>

                      {/* Micro-Barra de Progreso EVM */}
                      <div className="w-full h-1.5 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-[width] duration-300 ease-out ${
                            metricasEVMHito.excedePresupuesto
                              ? 'bg-rose-500 shadow-[0_0_8px_#f43f5e]'
                              : metricasEVMHito.pctConsumo > 80
                                ? 'bg-amber-500'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${metricasEVMHito.pctConsumo}%` }}
                        />
                      </div>

                      {/* Resumen de Saldo / Alerta */}
                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                        <span className="text-slate-400">
                          Ejecutado previo: S/ {metricasEVMHito.gastoPrevioPEN.toFixed(2)}
                        </span>
                        {metricasEVMHito.excedePresupuesto ? (
                          <span className="text-rose-400 font-bold flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                            Excede tope por S/ {metricasEVMHito.montoExcesoPEN.toFixed(2)}
                          </span>
                        ) : (
                          <span className="text-emerald-400 font-bold">
                            Disponible restante: S/ {metricasEVMHito.saldoRestantePEN.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Nivel 3: Tarea Operativa Específica (Subordinado de 2do Grado) */}
                <div className="relative pl-3.5 sm:pl-5 border-l-2 border-emerald-500/30 ml-5 sm:ml-7 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300">
                    <label className="flex items-center gap-1.5">
                      <CornerDownRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>3. Tarea Operativa Específica</span>
                      <span className="text-[10px] text-slate-500 font-normal">(Opcional)</span>
                    </label>
                  </div>
                  <SelectIconicoCobalt
                    valor={selectedTarea}
                    onChange={handleSelectTarea}
                    opciones={opcionesTareas}
                    disabled={!selectedProyecto}
                    placeholder={
                      selectedProyecto
                        ? '-- Imputar al Hito general o seleccionar Tarea --'
                        : 'Primero selecciona un proyecto'
                    }
                  />
                </div>
              </div>
                  )}

                  {/* Notas Vinculadas (Comprobantes, Boletas, Cotizaciones) en modo edición */}
                  {gastoEditar?.codigo_legado && (
                    <SeccionNotasVinculadasModal
                      codigoEntidad={gastoEditar.codigo_legado}
                      tipoEntidad="GASTO"
                      tituloEntidad={descripcion || gastoEditar.descripcion_gasto}
                    />
                  )}
                </div>
              </CollapsibleMotion>
            </div>

            {/* Bento Grid Paritario 1: Categoría del Gasto + Método de Pago */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <SelectIconicoCobalt
                  label="Categoría del Gasto"
                  valor={categoriaGasto}
                  onChange={(nuevaCat) => setCategoriaGasto(nuevaCat)}
                  opciones={OPCIONES_CATEGORIA_GASTO_COBALT}
                />
              </div>
              <div>
                <SelectIconicoCobalt
                  label={modoDual === 'REAL' ? 'Método de Pago (Efectuado)' : 'Método de Débito Previsto'}
                  valor={metodoPago}
                  onChange={(nuevoMetodo) => setMetodoPago(nuevoMetodo)}
                  opciones={OPCIONES_METODO_PAGO_COBALT}
                />
              </div>
            </div>

            {/* Selector opcional de Cuenta / Tarjeta (solo visible si hay cuentas activas) */}
            {cuentasActivas.length > 0 && (
              <div>
                <label htmlFor="select-cuenta-gasto" className="block font-semibold text-slate-300 mb-1">
                  Cuenta / Tarjeta (Opcional)
                </label>
                <select
                  id="select-cuenta-gasto"
                  value={cuentaId}
                  onChange={(e) => setCuentaId(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#040711] border border-slate-800 focus:border-sky-500/70 text-slate-100 text-xs font-medium outline-none cursor-pointer"
                >
                  <option value="" className="bg-[#0D1526]">Sin cuenta asignada</option>
                  {cuentasActivas.map((c) => (
                    <option key={c.id} value={c.id} className="bg-[#0D1526]">
                      {c.nombre} ({c.moneda})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Bento Grid Paritario 2: Fecha (+ Tipo de Cambio si moneda extranjera) */}
            <div className={`grid gap-3.5 items-end ${moneda !== 'PEN' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
              <div>
                <InputFechaCobalt
                  label={modoDual === 'REAL' ? 'Fecha de Pago / Desembolso' : 'Fecha Programada de Vencimiento'}
                  value={fecha}
                  onChange={handleFechaChange}
                  required
                  className="min-h-[42px] rounded-xl px-3 py-2 font-medium"
                />
              </div>
              {moneda !== 'PEN' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-slate-300">Tipo de Cambio</label>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-950/80 text-amber-300 border border-amber-800/60 flex items-center gap-1 font-mono">
                      TC: {tipoCambio.toFixed(3)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={tipoCambio}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const parsed = parseFloat(e.target.value);
                        if (Number.isFinite(parsed) && parsed > 0) {
                          setTipoCambio(parsed);
                        }
                      }}
                      className="w-full min-h-[42px] bg-[#040711] border border-slate-800 focus:border-sky-500/70 focus:ring-1 focus:ring-sky-500/40 text-slate-100 rounded-xl px-3 py-2 font-mono tabular-nums font-bold outline-none transition-colors [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span className="text-[11px] font-mono font-bold text-emerald-400 shrink-0">
                      ≈ S/ {montoPEN}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* RECURRENCIA REAL (Creación) O ALCANCE DE EDICIÓN (Edición de recurrente) */}
            {!gastoEditar ? (
              <div className="p-3.5 rounded-2xl bg-[#040711]/80 border border-slate-800/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-200">
                    <Repeat className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
                    <span>Periodicidad del Gasto</span>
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
                          ? 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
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
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0D1526] border border-slate-800 text-slate-100 text-xs font-medium outline-none focus:border-violet-500/60 cursor-pointer"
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
            ) : gastoEditar.recurrencia_id ? (
              <div className="p-3.5 rounded-2xl bg-violet-950/20 border border-violet-500/30 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-violet-200">
                  <Repeat className="w-3.5 h-3.5 text-violet-400" strokeWidth={1.75} aria-hidden="true" />
                  <span>Alcance de edición (Movimiento Recurrente)</span>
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
                        ? 'bg-violet-500/20 text-violet-200 border-violet-500/40'
                        : 'bg-[#040711]/70 text-slate-400 border-slate-800'
                    }`}
                  >
                    Este y futuros programados
                  </button>
                </div>
              </div>
            ) : null}

            {/* BLOQUE EXCLUSIVO PARA MOVIMIENTOS PROGRAMADOS */}
            {modoDual === 'PROGRAMADO' && (
              <div
                id="bloque-gasto-programado"
                className="p-3.5 rounded-xl bg-amber-950/20 border border-amber-800/60 space-y-3 transform-gpu transition-opacity duration-200"
              >
                <div className="flex items-center gap-2 text-amber-200 font-bold text-xs">
                  <Clock className="w-4 h-4 text-amber-400" />
                  <span>Parámetros de Compromiso Futuro</span>
                </div>

                <div>
                  <InputHoraCobalt
                    label="Hora de Vencimiento"
                    value={hora}
                    onChange={setHora}
                    className="p-2 rounded-lg"
                  />
                </div>

                <div className="pt-1 border-t border-amber-800/40">
                  <SwitchCobalt
                    id="switch-gasto-calendar"
                    checked={agendarCalendar}
                    onChange={setAgendarCalendar}
                    label="Agendar en Google Calendar"
                    sublabel="Recordatorio financiero sincronizado"
                    size="sm"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Footer de Acciones */}
          <div className="shrink-0 sticky bottom-0 bg-[#0D1526] p-3 border-t border-slate-800/80 sm:px-6 z-10 flex items-center justify-between gap-2.5 shadow-lg pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            {gastoEditar ? (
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
                    : gastoEditar
                    ? 'Guardar Cambios'
                    : modoDual === 'REAL'
                    ? 'Registrar Gasto Real'
                    : 'Guardar Gasto Programado'}
                </span>
              </button>
            </div>
          </div>
        </form>
    </ModalMotionShell>
  );
};
