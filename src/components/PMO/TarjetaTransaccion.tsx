import React, { memo } from 'react';
import { Check, Edit3, Trash2, CalendarClock, Calendar, Tag, Wallet, FolderKanban } from 'lucide-react';
import { formatearFechaDdMmYyyy } from '../../utils/timeFormatters';
import { abrirGoogleCalendarActividad } from '../../services/calendarSyncService';
import type { ActividadRecurrenciaInput } from '../../utils/recurrenceEngine';
import type { GastoRecord, IngresoRecord } from '../../types';

export type TransaccionRaw = GastoRecord | IngresoRecord | Record<string, unknown>;

export interface TransaccionUnificada {
  id: string;
  tipo: 'INGRESO' | 'GASTO';
  codigo: string;
  fecha: string;
  descripcion: string;
  categoria: string;
  montoPen: number;
  estado: string;
  esConciliado: boolean;
  raw: TransaccionRaw;
}

export interface TarjetaTransaccionProps {
  trx: TransaccionUnificada;
  onToggleConciliar: (trx: TransaccionUnificada) => void;
  onEditar?: (trx: TransaccionUnificada) => void;
  onEliminar?: (trx: TransaccionUnificada) => void;
}

function leerTextoRaw(raw: unknown, ...keys: string[]): string {
  if (!raw || typeof raw !== 'object') return '';
  const rec = raw as Record<string, unknown>;
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return '';
}

function leerNumeroRaw(raw: unknown, key: string): number {
  if (!raw || typeof raw !== 'object') return 0;
  const val = (raw as Record<string, unknown>)[key];
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function tieneCalendarRaw(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  return (
    rec.agendado_calendar === 'Sí' ||
    Boolean(rec.agendar_calendar) ||
    Boolean(rec.id_evento_calendar)
  );
}

const TarjetaTransaccionComponent: React.FC<TarjetaTransaccionProps> = ({
  trx,
  onToggleConciliar,
  onEditar,
  onEliminar
}) => {
  const esIngreso = trx.tipo === 'INGRESO';
  const tieneGCal = tieneCalendarRaw(trx.raw);
  const metodoOCuenta = leerTextoRaw(trx.raw, 'metodo_pago', 'metodo_cobro', 'cuenta_destino');
  const proyectoVinculado = leerTextoRaw(trx.raw, 'id_proyecto', 'id_origen_vinculado');
  const monedaOrig = leerTextoRaw(trx.raw, 'moneda_original');
  const montoOrig = leerNumeroRaw(trx.raw, 'monto_original');

  const barraLateralColor = !trx.esConciliado
    ? 'bg-amber-500'
    : esIngreso
      ? 'bg-emerald-400'
      : 'bg-rose-500';

  return (
    <div
      id={`tarjeta-trx-${trx.id}`}
      className="portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-3.5 pl-4 relative group transition-colors duration-200 flex flex-col justify-between text-slate-100"
    >
      {/* Barra lateral absoluta según tipo/estado (ADN TarjetaProyecto) */}
      <div
        className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraLateralColor} pointer-events-none`}
      />

      <div className="space-y-2">
        {/* Cabecera: Pill violeta de código, GCal opcional y Micro-LED Orgánico de Estado */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
              {trx.codigo}
            </span>
            <span
              className={`text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded border shrink-0 ${
                trx.esConciliado
                  ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              {trx.estado}
            </span>
            {tieneGCal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirGoogleCalendarActividad(trx.raw as ActividadRecurrenciaInput);
                }}
                className="inline-flex items-center justify-center p-1 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-400 hover:text-sky-300 hover:bg-sky-500/20 transition cursor-pointer shrink-0"
                title="Agendado en Google Calendar (clic para abrir)"
                aria-label="Abrir en Google Calendar"
              >
                <CalendarClock className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Micro-LED Orgánico con Tooltip Nativo */}
          <span
            title={`Estado: ${trx.estado} (${trx.esConciliado ? 'Conciliado en Tesorería' : 'Pendiente / Programado'})`}
            className={`w-2.5 h-2.5 rounded-full shrink-0 transition-colors duration-150 ${
              trx.esConciliado
                ? 'bg-emerald-500 shadow-[0_0_8px_#10b981]'
                : 'bg-amber-500 shadow-[0_0_8px_#f59e0b] animate-pulse'
            }`}
          />
        </div>

        {/* Concepto + Monto Protagonista a la Derecha */}
        <div className="flex items-start justify-between gap-2.5">
          <h4 className="text-[13px] font-bold text-slate-100 group-hover:text-sky-300 transition-colors line-clamp-2 leading-snug min-w-0">
            {trx.descripcion}
          </h4>
          <div className="text-right shrink-0">
            <div
              className={`font-mono tabular-nums font-bold text-sm tracking-tight ${
                esIngreso ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {esIngreso ? '+' : '-'}S/ {trx.montoPen.toFixed(2)}
            </div>
            {monedaOrig === 'USD' && montoOrig > 0 && (
              <div className="font-mono tabular-nums text-[10px] text-slate-400">
                USD {montoOrig.toFixed(2)}
              </div>
            )}
          </div>
        </div>

        {/* Sub-Chips Profundos de Metadatos */}
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
          <span className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-300">
            <Calendar className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{formatearFechaDdMmYyyy(trx.fecha)}</span>
          </span>
          <span className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-300 max-w-full truncate">
            <Tag className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="font-sans truncate">{trx.categoria}</span>
          </span>
          {metodoOCuenta && (
            <span className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-400 max-w-full truncate">
              <Wallet className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span className="font-sans truncate">{metodoOCuenta}</span>
            </span>
          )}
          {proyectoVinculado && (
            <span className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-sky-300">
              <FolderKanban className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{proyectoVinculado}</span>
            </span>
          )}
        </div>
      </div>

      {/* Footer: Acciones Secundarias (Hover Puro Desktop) y Toggle Conciliación Siempre Visible */}
      <div className="flex items-center justify-between pt-2.5 mt-3 border-t border-slate-800/80 gap-2">
        <div className="flex items-center gap-1 opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
          {onEditar && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditar(trx);
              }}
              title="Editar movimiento"
              aria-label="Editar movimiento"
              className="min-w-[32px] min-h-[32px] md:min-w-0 md:min-h-0 p-1.5 text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
            >
              <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {onEliminar && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEliminar(trx);
              }}
              title="Eliminar movimiento (Deshacer disponible)"
              aria-label="Eliminar movimiento"
              className="min-w-[32px] min-h-[32px] md:min-w-0 md:min-h-0 p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Botón de Conciliación en 1 clic (siempre visible) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleConciliar(trx);
          }}
          title={trx.esConciliado ? 'Marcar como pendiente' : 'Conciliar movimiento'}
          className={`h-7 px-2.5 rounded-lg text-[11px] font-mono tabular-nums font-semibold flex items-center gap-1 transition cursor-pointer active:scale-95 shrink-0 ${
            trx.esConciliado
              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 hover:bg-emerald-500/25'
              : 'bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25'
          }`}
        >
          <Check className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          <span>{trx.esConciliado ? 'Conciliado' : 'Conciliar'}</span>
        </button>
      </div>
    </div>
  );
};

function areTrxPropsEqual(
  prevProps: TarjetaTransaccionProps,
  nextProps: TarjetaTransaccionProps
): boolean {
  return (
    prevProps.trx.id === nextProps.trx.id &&
    prevProps.trx.montoPen === nextProps.trx.montoPen &&
    prevProps.trx.esConciliado === nextProps.trx.esConciliado &&
    prevProps.trx.estado === nextProps.trx.estado &&
    prevProps.trx.fecha === nextProps.trx.fecha &&
    prevProps.trx.descripcion === nextProps.trx.descripcion &&
    prevProps.trx.categoria === nextProps.trx.categoria &&
    prevProps.trx.tipo === nextProps.trx.tipo
  );
}

export const TarjetaTransaccion = memo(TarjetaTransaccionComponent, areTrxPropsEqual);

