import React, { memo } from 'react';
import { motion, useReducedMotion, type PanInfo } from 'motion/react';
import { Check, CheckCircle2, Edit3, Trash2, CalendarClock, Calendar, Tag, Wallet, FolderKanban, Repeat } from 'lucide-react';
import { formatearFechaDdMmYyyy } from '../../utils/timeFormatters';
import { abrirGoogleCalendarActividad } from '../../services/calendarSyncService';
import { triggerHaptic } from '../../utils/haptics';
import { BadgeNotasVinculadas } from '../Notas/BadgeNotasVinculadas';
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
  porDetallar?: boolean;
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
  porDetallar = false,
  onToggleConciliar,
  onEditar,
  onEliminar
}) => {
  const prefersReducedMotion = useReducedMotion();
  const esIngreso = trx.tipo === 'INGRESO';
  const tieneGCal = tieneCalendarRaw(trx.raw);
  const metodoOCuenta = leerTextoRaw(trx.raw, 'metodo_pago', 'metodo_cobro', 'cuenta_destino');
  const proyectoVinculado = leerTextoRaw(trx.raw, 'id_proyecto', 'id_origen_vinculado');
  const recurrenciaId = leerTextoRaw(trx.raw, 'recurrencia_id');
  const monedaOrig = leerTextoRaw(trx.raw, 'moneda_original');
  const montoOrig = leerNumeroRaw(trx.raw, 'monto_original');

  const swipeHabilitado = !trx.esConciliado && !prefersReducedMotion;

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!swipeHabilitado) return;
    if (info.offset.x >= 64) {
      triggerHaptic('success');
      onToggleConciliar(trx);
    }
  };

  const barraLateralColor = !trx.esConciliado
    ? 'bg-amber-500'
    : esIngreso
      ? 'bg-emerald-400'
      : 'bg-rose-500';

  const tarjetaContenido = (
    <div
      id={`tarjeta-trx-${trx.id}`}
      className="portal-surface bg-[#0D1526]/95 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-3.5 pl-4 relative group transition-colors duration-200 flex flex-col justify-between text-slate-100"
    >
      {/* Barra lateral absoluta según tipo/estado (ADN TarjetaProyecto) */}
      <div
        className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraLateralColor} pointer-events-none`}
      />

      <div className="space-y-2">
        {/* Cabecera: Pill violeta de código, GCal opcional, Por detallar y Micro-LED Orgánico */}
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
            {porDetallar && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/30 shrink-0">
                Por detallar
              </span>
            )}
            {recurrenciaId && (
              <span
                title="Movimiento recurrente"
                className="inline-flex items-center justify-center p-1 rounded-md bg-violet-500/10 border border-violet-500/25 text-violet-300 shrink-0"
              >
                <Repeat className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
              </span>
            )}
            {trx.codigo && (
              <BadgeNotasVinculadas
                codigo={trx.codigo}
                tipo={trx.tipo}
                tituloEntidad={trx.descripcion}
              />
            )}
            {tieneGCal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  abrirGoogleCalendarActividad(trx.raw as ActividadRecurrenciaInput);
                }}
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center p-1.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-sky-400 hover:text-sky-300 hover:bg-sky-500/20 transition cursor-pointer shrink-0"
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
            {(monedaOrig === 'USD' || monedaOrig === 'EUR') && montoOrig > 0 && (
              <div className="font-mono tabular-nums text-[10px] text-slate-400">
                {monedaOrig} {montoOrig.toFixed(2)}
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

      {/* Footer: Acciones Secundarias (40px móvil / Hover Desktop) y Toggle Conciliación 44px */}
      <div className="flex items-center justify-between pt-2.5 mt-3 border-t border-slate-800/80 gap-2">
        <div className="flex items-center gap-1 opacity-90 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
          {onEditar && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEditar(trx);
              }}
              title="Editar movimiento"
              aria-label="Editar movimiento"
              className="min-w-[40px] min-h-[40px] md:min-w-[32px] md:min-h-[32px] p-1.5 text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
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
              className="min-w-[40px] min-h-[40px] md:min-w-[32px] md:min-h-[32px] p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer flex items-center justify-center"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Botón de Conciliación en 1 clic (44px mínimo táctil) */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            triggerHaptic('light');
            onToggleConciliar(trx);
          }}
          title={trx.esConciliado ? 'Marcar como pendiente' : 'Conciliar movimiento'}
          className={`min-h-[44px] min-w-[44px] md:min-h-[34px] px-3 rounded-lg text-[11px] font-mono tabular-nums font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-95 shrink-0 ${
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

  if (!swipeHabilitado) {
    return tarjetaContenido;
  }

  return (
    <div className="relative rounded-xl overflow-hidden">
      {/* Fondo esmeralda revelado al deslizar hacia la derecha */}
      <div
        aria-hidden="true"
        className="absolute inset-0 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-start pl-4 gap-2 text-emerald-300"
      >
        <CheckCircle2 className="w-5 h-5 shrink-0" strokeWidth={1.75} />
        <span className="text-xs font-bold tracking-tight">Conciliar</span>
      </div>

      <motion.div
        drag="x"
        dragConstraints={{ left: 0, right: 96 }}
        dragElastic={0.12}
        dragSnapToOrigin
        onDragEnd={handleDragEnd}
        className="relative z-10 touch-pan-y"
      >
        {tarjetaContenido}
      </motion.div>
    </div>
  );
};

function leerMontoOriginalRaw(raw: unknown): number {
  if (!raw || typeof raw !== 'object') return 0;
  const val = Number((raw as Record<string, unknown>).monto_original ?? 0);
  return Number.isFinite(val) ? val : 0;
}

export function areTrxPropsEqual(
  prevProps: TarjetaTransaccionProps,
  nextProps: TarjetaTransaccionProps
): boolean {
  return (
    prevProps.trx.id === nextProps.trx.id &&
    prevProps.trx.codigo === nextProps.trx.codigo &&
    prevProps.trx.montoPen === nextProps.trx.montoPen &&
    leerMontoOriginalRaw(prevProps.trx.raw) === leerMontoOriginalRaw(nextProps.trx.raw) &&
    prevProps.trx.esConciliado === nextProps.trx.esConciliado &&
    prevProps.trx.estado === nextProps.trx.estado &&
    prevProps.trx.fecha === nextProps.trx.fecha &&
    prevProps.trx.descripcion === nextProps.trx.descripcion &&
    prevProps.trx.categoria === nextProps.trx.categoria &&
    prevProps.trx.tipo === nextProps.trx.tipo &&
    prevProps.porDetallar === nextProps.porDetallar &&
    leerTextoRaw(prevProps.trx.raw, 'moneda_original') === leerTextoRaw(nextProps.trx.raw, 'moneda_original') &&
    leerTextoRaw(prevProps.trx.raw, 'metodo_pago', 'metodo_cobro', 'cuenta_destino') === leerTextoRaw(nextProps.trx.raw, 'metodo_pago', 'metodo_cobro', 'cuenta_destino') &&
    leerTextoRaw(prevProps.trx.raw, 'id_proyecto', 'id_origen_vinculado') === leerTextoRaw(nextProps.trx.raw, 'id_proyecto', 'id_origen_vinculado') &&
    leerTextoRaw(prevProps.trx.raw, 'recurrencia_id') === leerTextoRaw(nextProps.trx.raw, 'recurrencia_id') &&
    tieneCalendarRaw(prevProps.trx.raw) === tieneCalendarRaw(nextProps.trx.raw)
  );
}

export const TarjetaTransaccion = memo(TarjetaTransaccionComponent, areTrxPropsEqual);

