/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalNuevoPlanCuotas.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F5
 * DESCRIPCIÓN: Modal Bento Cobalt Aerodynamic para creación de planes de crédito
 *              bancarios y compromisos a plazos con createPortal y z-[10000].
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useLiveQuery } from 'dexie-react-hooks';
import { X, Building, DollarSign, Layers } from 'lucide-react';
import { db } from '../../db/db';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { crearLoteCuotas, actualizarCuota } from '../../services/cuotasService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { sincronizarCreacionCalendar } from '../../services/calendarSyncService';
import { SelectIconicoCobalt } from '../UI/SelectIconicoCobalt';
import type { OpcionSelectCobalt } from '../UI/SelectIconicoCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { OPCIONES_MONEDA_COBALT } from '../../constants/uiMappers';
import type { CuotaRecord, CuentaFinancieraRecord } from '../../types';

const EMPTY_CUENTAS_CUOTA: CuentaFinancieraRecord[] = [];

function sumarMesesCalendarioIso(fechaIso: string, meses: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaIso.trim());
  if (!match) return fechaIso;
  const anioBase = Number(match[1]);
  const mesBase = Number(match[2]) - 1;
  const diaBase = Number(match[3]);

  const totalMeses = anioBase * 12 + mesBase + meses;
  const anioDestino = Math.floor(totalMeses / 12);
  const mesDestino = totalMeses % 12;
  const ultimoDiaMes = new Date(anioDestino, mesDestino + 1, 0).getDate();
  const diaFinal = Math.min(diaBase, ultimoDiaMes);

  return `${anioDestino}-${String(mesDestino + 1).padStart(2, '0')}-${String(diaFinal).padStart(2, '0')}`;
}

export interface ModalNuevoPlanCuotasProps {
  isOpen: boolean;
  onClose: () => void;
  onCreadoExitoso?: () => void;
  cuotaAEditar?: CuotaRecord | null;
}

export const ModalNuevoPlanCuotas: React.FC<ModalNuevoPlanCuotasProps> = ({
  isOpen,
  onClose,
  onCreadoExitoso,
  cuotaAEditar = null
}) => {
  useBodyScrollLock(isOpen);

  const [entidad, setEntidad] = useState('');
  const [cuentaId, setCuentaId] = useState<string>('');
  const [totalCuotas, setTotalCuotas] = useState<number>(12);
  const [montoCuota, setMontoCuota] = useState<number>(0);
  const [moneda, setMoneda] = useState<'PEN' | 'USD'>('PEN');
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [agendarCalendar, setAgendarCalendar] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const submittingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cuentasLive =
    useLiveQuery(
      () => (isOpen ? db.cuentas_financieras.toArray() : Promise.resolve(EMPTY_CUENTAS_CUOTA)),
      [isOpen],
      EMPTY_CUENTAS_CUOTA
    ) ?? EMPTY_CUENTAS_CUOTA;
  const cuentasOrdenadas = useMemo(() => {
    const activas = cuentasLive.filter((c) => c.activa !== false);
    return [...activas].sort((a, b) => {
      const aTc = a.tipo_cuenta === 'TARJETA_CREDITO' ? 0 : 1;
      const bTc = b.tipo_cuenta === 'TARJETA_CREDITO' ? 0 : 1;
      return aTc - bTc;
    });
  }, [cuentasLive]);

  const esEdicion = Boolean(cuotaAEditar);

  const opcionesMonedaCuota = useMemo<OpcionSelectCobalt<'PEN' | 'USD'>[]>(() => {
    const res: OpcionSelectCobalt<'PEN' | 'USD'>[] = [];
    for (const opcion of OPCIONES_MONEDA_COBALT) {
      if (opcion.valor === 'PEN' || opcion.valor === 'USD') {
        res.push({
          ...opcion,
          valor: opcion.valor
        });
      }
    }
    return res;
  }, []);

  // Reset / Hidratación en apertura
  useEffect(() => {
    if (!isOpen) return;
    setGuardando(false);
    setErrorMsg(null);

    if (cuotaAEditar) {
      setEntidad(cuotaAEditar.entidad_financiera || '');
      setCuentaId(cuotaAEditar.cuenta_id || '');
      setTotalCuotas(Math.max(1, Number(cuotaAEditar.total_cuotas) || 1));
      setMontoCuota(Number(cuotaAEditar.monto_cuota) || 0);
      setMoneda(cuotaAEditar.moneda === 'USD' ? 'USD' : 'PEN');
      setFechaVencimiento(cuotaAEditar.fecha_vencimiento || formatFechaIsoLocal(new Date()));
      setAgendarCalendar(Boolean(cuotaAEditar.id_evento_calendar));
    } else {
      setEntidad('');
      setCuentaId('');
      setTotalCuotas(12);
      setMontoCuota(0);
      setMoneda('PEN');
      setFechaVencimiento(formatFechaIsoLocal(new Date()));
      setAgendarCalendar(true);
    }
  }, [isOpen, cuotaAEditar]);

  // Listener de Escape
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

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current || guardando) return;
    const totalCuotasSeguro = Math.min(120, Math.max(1, Math.round(totalCuotas)));
    if (
      !entidad.trim() ||
      !Number.isFinite(montoCuota) ||
      montoCuota <= 0 ||
      montoCuota > 999_999_999_999.99 ||
      !Number.isFinite(totalCuotas) ||
      totalCuotas < 1 ||
      totalCuotas > 120
    ) {
      setErrorMsg('Ingresa una entidad válida, monto positivo y entre 1 y 120 cuotas.');
      return;
    }
    submittingRef.current = true;
    setErrorMsg(null);
    setGuardando(true);

    try {
      const fechaBase = fechaVencimiento || formatFechaIsoLocal(new Date());

      if (cuotaAEditar) {
        const totalEditSeguro = Math.min(120, Math.max(cuotaAEditar.numero_cuota || 1, totalCuotasSeguro));
        await actualizarCuota(cuotaAEditar.id, {
          entidad_financiera: entidad.trim(),
          cuenta_id: cuentaId || null,
          total_cuotas: totalEditSeguro,
          monto_cuota: montoCuota,
          moneda,
          fecha_vencimiento: fechaBase
        });
      } else {
        const idCreditoPadre = generateSafeUUID();
        const cuotasTotal = totalCuotasSeguro;
        const itemsLote = Array.from({ length: cuotasTotal }, (_, idx) => ({
          id_credito_padre: idCreditoPadre,
          cuenta_id: cuentaId || null,
          entidad_financiera: entidad.trim(),
          numero_cuota: idx + 1,
          total_cuotas: cuotasTotal,
          monto_cuota: montoCuota,
          moneda,
          fecha_vencimiento: sumarMesesCalendarioIso(fechaBase, idx),
          estado_cuota: 'PENDIENTE' as const
        }));
        const creadas = await crearLoteCuotas(itemsLote);
        const primeraCuota = creadas[0] ?? null;

        if (agendarCalendar && primeraCuota) {
          sincronizarCreacionCalendar({
            ...primeraCuota,
            nombre_actividad: `Vencimiento Cuota 1/${cuotasTotal} - ${entidad.trim()}`,
            fecha_programada: fechaBase,
            hora_inicio: '09:00',
            duracion_horas: 0.5,
            categoria_vida: 'Finanzas',
            tipo_compromiso: 'PUNTUAL',
            agendado_calendar: 'Sí'
          }).catch((err) => {
            if (import.meta.env.DEV) console.warn('[ModalNuevoPlanCuotas] Error al sincronizar con Calendar:', err);
          });
        }
      }

      if (onCreadoExitoso) onCreadoExitoso();
      onClose();
    } catch (err) {
      if (import.meta.env.DEV) console.error('[ModalNuevoPlanCuotas] Error guardando cuota:', err);
      setErrorMsg('No se pudo guardar el plan de cuotas. Intenta nuevamente.');
    } finally {
      submittingRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-nuevo-plan-cuotas"
      cardId="modal-plan-cuotas-card"
      ariaLabel={esEdicion ? 'Editar cuota' : 'Nuevo plan de crédito y cuotas'}
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-md max-h-[92dvh] flex flex-col bg-[#0D1526] rounded-t-3xl sm:rounded-2xl border border-slate-800/80 shadow-cobalt-3 p-4 sm:p-5 text-slate-100 overflow-hidden"
    >
        {/* Cabecera Bento Cobalt */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-violet-500 shadow-[0_0_8px_#8b5cf6]" />
            <div>
              <h3 className="font-bold text-sm text-slate-100 flex items-center gap-1.5">
                <Building className="w-4 h-4 text-violet-400" strokeWidth={1.75} />
                {esEdicion && cuotaAEditar
                  ? `Editar Cuota ${cuotaAEditar.numero_cuota}/${cuotaAEditar.total_cuotas}`
                  : 'Nuevo Plan de Crédito & Deudas'}
              </h3>
              <p className="text-[10px] text-slate-400">
                {esEdicion ? 'Actualiza entidad, monto o fecha de vencimiento' : 'Genera automáticamente todas las cuotas mensuales del plan'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 sm:p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer"
            title="Cerrar (Esc)"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Micro-banner de Error Inline */}
        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between transition-opacity duration-150">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-400 hover:text-rose-200 text-xs ml-2 cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        <form onSubmit={handleGuardar} className="flex-1 overflow-y-auto overscroll-contain space-y-3.5 text-xs custom-scrollbar">
          {cuentasOrdenadas.length > 0 && (
            <div>
              <label className="block text-slate-400 font-semibold mb-1">Tarjeta / Cuenta Asociada (Opcional)</label>
              <select
                value={cuentaId}
                onChange={(e) => {
                  const selId = e.target.value;
                  setCuentaId(selId);
                  const cuenta = cuentasOrdenadas.find((c) => c.id === selId);
                  if (cuenta) {
                    if (!entidad.trim() || cuenta.tipo_cuenta === 'TARJETA_CREDITO') {
                      setEntidad(cuenta.entidad_financiera || cuenta.nombre);
                    }
                    if (cuenta.moneda === 'PEN' || cuenta.moneda === 'USD') {
                      setMoneda(cuenta.moneda);
                    }
                  }
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-100 outline-none focus:ring-1 focus:ring-violet-500 cursor-pointer"
              >
                <option value="" className="bg-[#0D1526]">Sin vincular a tarjeta</option>
                {cuentasOrdenadas.map((c) => (
                  <option key={c.id} value={c.id} className="bg-[#0D1526]">
                    {c.tipo_cuenta === 'TARJETA_CREDITO' ? '[TC] ' : ''}{c.nombre} ({c.moneda})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-slate-400 font-semibold mb-1">Entidad Financiera / Banco</label>
            <input
              type="text"
              required
              value={entidad}
              onChange={(e) => setEntidad(e.target.value)}
              placeholder="Ej. BCP, BBVA, Interbank, Tarjeta..."
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-100 placeholder-slate-500 outline-none focus:ring-1 focus:ring-violet-500 font-medium transition"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 font-semibold mb-1 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                N° de Cuotas
              </label>
              <input
                type="number"
                min="1"
                max="120"
                required
                value={totalCuotas || ''}
                onKeyDown={(e) => {
                  if (['-', '+', 'e', 'E', '.', ','].includes(e.key)) e.preventDefault();
                }}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10);
                  setTotalCuotas(Number.isFinite(n) ? Math.min(120, Math.max(1, n)) : 1);
                }}
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-100 outline-none focus:ring-1 focus:ring-violet-500 font-mono tabular-nums font-bold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
            </div>

            <div>
              <label className="block text-slate-400 font-semibold mb-1 flex items-center gap-1">
                <DollarSign className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                Monto por Cuota
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={montoCuota || ''}
                onKeyDown={(e) => {
                  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                }}
                onChange={(e) => {
                  const n = parseFloat(e.target.value);
                  setMontoCuota(Number.isFinite(n) && n >= 0 ? Math.min(999_999_999_999.99, n) : 0);
                }}
                placeholder="0.00"
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-slate-100 outline-none focus:ring-1 focus:ring-violet-500 font-mono tabular-nums font-bold [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <SelectIconicoCobalt<'PEN' | 'USD'>
                label="Moneda"
                valor={moneda}
                onChange={(nuevaMoneda) => setMoneda(nuevaMoneda)}
                opciones={opcionesMonedaCuota}
              />
            </div>

            <div>
              <InputFechaCobalt
                label={esEdicion ? 'Fecha Vencimiento' : 'Fecha 1ra Cuota'}
                value={fechaVencimiento}
                onChange={setFechaVencimiento}
                className="min-h-[42px] rounded-xl px-3 py-2"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-800/60">
            <SwitchCobalt
              id="switch-cuotas-calendar"
              checked={agendarCalendar}
              onChange={setAgendarCalendar}
              label="Agendar en Google Calendar"
              sublabel="Recordatorio financiero sincronizado"
              size="sm"
            />
          </div>

          <div className="pt-3 pb-[calc(0.5rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800 flex items-center justify-end gap-2 sticky bottom-0 bg-[#0D1526] z-10">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer text-xs font-semibold"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="min-h-[44px] sm:min-h-[36px] px-5 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-violet-600 via-violet-500 to-indigo-500 shadow-[0_0_20px_rgba(139,92,246,0.25)] hover:shadow-[0_0_25px_rgba(139,92,246,0.4)] active:scale-95 transition-[transform,box-shadow] duration-150 flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              {guardando ? 'Guardando...' : esEdicion ? 'Guardar Cambios' : 'Registrar Plan'}
            </button>
          </div>
        </form>
    </ModalMotionShell>
  );
};

