import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import type { ActividadPersonal, SubtareaPaso, AlcanceRecurrencia, MetaPlanRecord } from '../../types';
import { CATEGORIAS_VIDA_MAP } from '../../types';
import { ListaSubtareas } from '../Subtareas/ListaSubtareas';
import {
  Check, Flame, Calendar, Clock, Trash2, Edit3,
  HeartPulse, BookOpen, Briefcase, Wallet, Users, Coffee, AlertTriangle,
  Target, ListTodo, Repeat, TrendingUp, CalendarCheck2, ShieldCheck, Play, Timer
} from 'lucide-react';
import { BadgeNotasVinculadas } from '../Notas/BadgeNotasVinculadas';
import { formatFechaIsoLocal, formatearFechaDdMmYyyy, formatearFechaDdMm } from '../../utils/timeFormatters';
import { esActividadCompletadaHoy } from '../../services/habitosService';
import { abrirGoogleCalendarActividad } from '../../services/calendarSyncService';

/** Traduce el código técnico de recurrencia a etiqueta humana para tooltips. */
const formatearCicloLegible = (frecuencia?: string, regla?: string): string => {
  const f = String(frecuencia || '').toUpperCase().trim();
  const base =
    f === 'DIARIA' ? 'Diario' :
      f === 'DIARIA_LABORAL' ? 'Lunes a Viernes' :
        f === 'FIN_SEMANA' ? 'Fines de semana' :
          f === 'SEMANAL' ? 'Semanal' :
            f === 'QUINCENAL' ? 'Quincenal' :
              f === 'MENSUAL' ? 'Mensual' :
                f === 'PERSONALIZADA' ? 'Personalizada' :
                  f ? f.replace(/_/g, ' ').toLowerCase() : 'Recurrente';
  const r = String(regla || '').trim();
  return r ? `${base} (${r.replace(/^DIAS:/i, '')})` : base;
};

/** Formatea ISO YYYY-MM-DD a DD/MM compacto para reducir texto en tarjetas móviles. */
const formatearFechaCortaHabito = (fechaIso?: string): string => {
  return formatearFechaDdMm(fechaIso, 'S/F');
};

export const renderIconoCategoriaVida = (icono: string, className = "w-3 h-3") => {
  switch (icono) {
    case 'HeartPulse': return <HeartPulse className={className} strokeWidth={1.75} />;
    case 'BookOpen': return <BookOpen className={className} strokeWidth={1.75} />;
    case 'Briefcase': return <Briefcase className={className} strokeWidth={1.75} />;
    case 'Wallet': return <Wallet className={className} strokeWidth={1.75} />;
    case 'Users': return <Users className={className} strokeWidth={1.75} />;
    case 'Coffee': return <Coffee className={className} strokeWidth={1.75} />;
    default: return <HeartPulse className={className} strokeWidth={1.75} />;
  }
};

export interface ActividadVinculadaLigera {
  id?: string;
  codigo_legado?: string;
  nombre_actividad?: string;
  descripcion_paso?: string;
  nombre?: string;
  estado?: string;
  completado?: boolean;
}

function leerTextoExtra(obj: unknown, key: string): string {
  if (!obj || typeof obj !== 'object') return '';
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'string' ? val : '';
}

function leerNumeroExtra(obj: unknown, key: string): number | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  const val = (obj as Record<string, unknown>)[key];
  return typeof val === 'number' ? val : undefined;
}

function leerValorExtra(obj: unknown, key: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  return (obj as Record<string, unknown>)[key];
}

export interface TarjetaHabitoProps {
  actividad: ActividadPersonal;
  subtareas: SubtareaPaso[];
  metaVinculada?: MetaPlanRecord;
  actividadesVinculadas?: ActividadVinculadaLigera[];
  optimisticCompletado?: boolean;
  onToggleCompletar: (actividad: ActividadPersonal, completadoDeseado: boolean) => Promise<{ actividadActualizada: ActividadPersonal; esRepetida: boolean; nuevaRacha: number }>;
  onRegistrarAvance?: (actividad: ActividadPersonal, valor: number) => Promise<{ actividadActualizada: ActividadPersonal; rachaRescatada: boolean; metaCompletada: boolean }>;
  onAvanceRapidoInline?: (actividad: ActividadPersonal, incremento: number, esRescate?: boolean) => void;
  onAbrirAvance?: (actividad: ActividadPersonal) => void;
  onToggleSubtarea: (idSubtarea: string, deseado?: boolean) => Promise<{ success: boolean; error?: string }>;
  onEditar?: (actividad: ActividadPersonal, alcance?: AlcanceRecurrencia) => void;
  onVerDetalle?: (actividad: ActividadPersonal) => void;
  onEliminar?: (actividad: ActividadPersonal, alcance?: AlcanceRecurrencia) => void;
  onAbrirMeta360?: (meta: MetaPlanRecord) => void;
  onIniciarPomodoro?: (actividad: ActividadPersonal) => void;
  pomodoroActivo?: boolean;
}

const TarjetaHabitoComponent: React.FC<TarjetaHabitoProps> = ({
  actividad,
  subtareas,
  metaVinculada,
  actividadesVinculadas,
  optimisticCompletado,
  onToggleCompletar,
  onAvanceRapidoInline,
  onAbrirAvance,
  onToggleSubtarea,
  onEditar,
  onVerDetalle,
  onEliminar,
  onAbrirMeta360,
  onIniciarPomodoro,
  pomodoroActivo = false
}) => {
  // FIX-HABITOS-CARD-TITLE-RENDER-106: Resolución defensiva del título y código del hábito
  const tituloHabito =
    actividad.nombre_actividad ||
    leerTextoExtra(actividad, 'nombre') ||
    leerTextoExtra(actividad, 'Nombre_Actividad') ||
    leerTextoExtra(actividad, 'Nombre') ||
    leerTextoExtra(actividad, 'titulo') ||
    leerTextoExtra(actividad, 'Titulo') ||
    leerTextoExtra(actividad, 'actividad') ||
    leerTextoExtra(actividad, 'descripcion') ||
    leerTextoExtra(actividad, 'nombre_tarea_actividad') ||
    'Hábito sin título';

  const codigoHabito =
    actividad.codigo_legado ||
    leerTextoExtra(actividad, 'codigo') ||
    leerTextoExtra(actividad, 'Codigo') ||
    '';

  const catConfig = (actividad.categoria_vida && CATEGORIAS_VIDA_MAP[actividad.categoria_vida]) || {
    clave: 'PERSONAL_DESCANSO' as const,
    nombre: 'Sin pilar',
    icono: 'Compass',
    colorBarra: 'bg-slate-500',
    badgeClase: 'bg-slate-800/60 text-slate-300 border-slate-700/60',
    accentBorder: 'hover:border-slate-500/50'
  };
  const hoyStr = formatFechaIsoLocal();
  const tieneRecurrencia = Boolean(
    (actividad.frecuencia_ciclo && actividad.frecuencia_ciclo !== 'NINGUNA') ||
    (actividad.regla_repeticion && actividad.regla_repeticion.trim() !== '')
  );
  const esRutinaria = actividad.tipo_compromiso === 'HABITUAL' || tieneRecurrencia;

  // Cálculo de días de mora
  const diferenciaEnDias = (fHoy: string, fProg?: string): number => {
    if (!fProg || fProg >= fHoy) return 0;
    const pProg = fProg.split(/[\sT]/)[0].split('-');
    const pHoy = fHoy.split('-');
    if (pProg.length !== 3 || pHoy.length !== 3) return 0;
    const dProg = new Date(parseInt(pProg[0], 10), parseInt(pProg[1], 10) - 1, parseInt(pProg[2], 10), 12, 0, 0);
    const dHoy = new Date(parseInt(pHoy[0], 10), parseInt(pHoy[1], 10) - 1, parseInt(pHoy[2], 10), 12, 0, 0);
    return Math.max(0, Math.floor((dHoy.getTime() - dProg.getTime()) / 86400000));
  };
  const diasMora = diferenciaEnDias(hoyStr, actividad.fecha_programada);

  const esCumplidoHoy = esActividadCompletadaHoy(actividad, hoyStr);

  // UI Optimista de completado (0ms) con fallback a la evaluación calculada
  const esCompletada = optimisticCompletado !== undefined ? optimisticCompletado : esCumplidoHoy;
  const esHabitual = actividad.tipo_compromiso === 'HABITUAL';
  const racha = actividad.racha_actual || 0;
  const [toggleInFlight, setToggleInFlight] = useState(false);

  // Handlers de acción
  const handleSolicitarEditar = (e: React.MouseEvent) => {
    e.stopPropagation();
    const actConTitulo: ActividadPersonal = {
      ...actividad,
      nombre_actividad: tituloHabito
    };
    if (onEditar) {
      onEditar(actConTitulo);
    } else if (onVerDetalle) {
      onVerDetalle(actConTitulo);
    }
  };

  const handleSolicitarEliminar = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onEliminar) return;
    const actConTitulo = { ...actividad, nombre_actividad: tituloHabito };
    onEliminar(actConTitulo);
  };

  const toggleLockRef = useRef(false);

  // Toggle de check-in con lock síncrono anti doble clic rápido y micro-háptica móvil sobria
  const handleToggleCheck = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (toggleLockRef.current || toggleInFlight) return;
    toggleLockRef.current = true;
    setToggleInFlight(true);
    try {
      const nuevoEstadoDeseado = !esCompletada;
      triggerHaptic(nuevoEstadoDeseado ? 'success' : 'light');
      await onToggleCompletar(actividad, nuevoEstadoDeseado);
    } finally {
      toggleLockRef.current = false;
      setToggleInFlight(false);
    }
  };

  const metaAsociada = metaVinculada || actividad.metaVinculada;
  const actividadesAsociadas: ActividadVinculadaLigera[] =
    actividadesVinculadas ||
    (Array.isArray(actividad.actividadesVinculadas) ? (actividad.actividadesVinculadas as ActividadVinculadaLigera[]) : []);

  // Evitar duplicar pasos ya gestionados en ListaSubtareas (db.subtareas_pasos)
  const pasosChecklistExclusivos = useMemo(() => {
    if (!actividadesAsociadas.length) return [];
    const llavesReales = new Set<string>();
    for (const s of subtareas || []) {
      if (s.id) llavesReales.add(String(s.id));
      if (s.codigo_legado) llavesReales.add(String(s.codigo_legado));
      if (s.descripcion_paso) llavesReales.add(s.descripcion_paso.trim().toLowerCase());
    }
    return actividadesAsociadas.filter((actItem) => {
      const idIt = String(actItem.id || '');
      const codIt = String(actItem.codigo_legado || '');
      const nomIt = String(actItem.nombre_actividad || actItem.descripcion_paso || actItem.nombre || '').trim().toLowerCase();
      return !llavesReales.has(idIt) && !llavesReales.has(codIt) && !llavesReales.has(nomIt);
    });
  }, [actividadesAsociadas, subtareas]);

  // Normalización unificada de meta
  const metaEfectiva = {
    titulo: metaAsociada?.nombre_meta || actividad.meta_macro_nombre || 'Meta Cuantificable',
    total: metaAsociada?.meta_objetivo_total || actividad.meta_objetivo_total || 0,
    actual: actividad.valor_acumulado_actual || 0,
    unidad: metaAsociada?.unidad_medida || actividad.unidad_medida || 'unidades',
    rescateMin: metaAsociada?.nivel_rescate_minimo || actividad.nivel_rescate_minimo || 0
  };

  const progresoMetaCalculado = useMemo(() => {
    if (!metaAsociada) return null;
    const pct = leerNumeroExtra(metaAsociada, 'porcentaje_completado');
    if (typeof pct === 'number') {
      return pct;
    }
    if (metaAsociada.meta_objetivo_total && metaAsociada.meta_objetivo_total > 0) {
      const act = metaAsociada.valor_acumulado_actual || leerNumeroExtra(metaAsociada, 'valor_acumulado') || 0;
      return Math.min(100, Math.round((act / metaAsociada.meta_objetivo_total) * 100));
    }
    if (metaAsociada.estado === '03_Logrado') {
      return 100;
    }
    return null;
  }, [metaAsociada]);

  const metaTotal = metaEfectiva.total;
  const valorAcum = metaEfectiva.actual;
  const pctAvance = metaTotal > 0 ? Math.min(100, Math.round((valorAcum / metaTotal) * 100)) : 0;
  const rescateMin = metaEfectiva.rescateMin;
  const uMed = metaEfectiva.unidad;

  const prioHabito = (
    leerTextoExtra(actividad, 'prioridad_eisenhower') ||
    leerTextoExtra(actividad, 'Prioridad_Eisenhower')
  ).toUpperCase();
  const esAltaPrioridad =
    prioHabito.includes('P1') ||
    prioHabito.includes('01') ||
    prioHabito.includes('ALTA') ||
    prioHabito.includes('DO_FIRST');

  const barraLateralColor = esCompletada
    ? 'bg-emerald-400'
    : diasMora > 0 || esAltaPrioridad
      ? 'bg-amber-500'
      : catConfig.colorBarra;

  const tieneEventoCalendar = Boolean(
    actividad.agendado_calendar === 'Sí' || leerValorExtra(actividad, 'id_evento_calendar')
  );

  const handleAbrirAvanceModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onAbrirAvance) {
      onAbrirAvance(actividad);
    }
  };

  return (
    <motion.div
      style={{ contain: 'layout paint' }}
      whileHover={{ y: -1, transition: { duration: 0.12, ease: [0.22, 1, 0.36, 1] } }}
      whileTap={{ scale: 0.992, transition: { duration: 0.08 } }}
      className={`group shrink-0 h-auto portal-surface bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 rounded-xl p-3.5 pl-4 space-y-2.5 transition-colors duration-200 relative will-change-[transform,opacity] select-none ${esCompletada ? 'opacity-80' : ''
        }`}
    >
      {/* Barra lateral absoluta izquierda (w-1 ADN TarjetaProyecto/Kanban) */}
      <div
        className={`!mt-0 absolute left-0 top-0 bottom-0 w-1 rounded-l-xl ${barraLateralColor} pointer-events-none`}
        title={`Categoría: ${catConfig.nombre}`}
      />

      {/* FILA 1: Código, Categoría, Racha, Notas y Acciones Secundarias */}
      <div className="!mt-0 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          {/* Badge de código canónico (pill violeta estándar) */}
          {codigoHabito ? (
            <span
              className="font-mono tabular-nums text-[10px] font-bold bg-violet-500/15 text-violet-300 border border-violet-500/30 px-1.5 py-0.5 rounded select-none shrink-0"
              title={`Código: ${codigoHabito}`}
            >
              {codigoHabito}
            </span>
          ) : null}

          {/* Icono de categoría con tooltip */}
          <span
            className={`inline-flex items-center justify-center w-5 h-5 rounded-md border ${catConfig.badgeClase} shrink-0`}
            title={`Categoría: ${catConfig.nombre}`}
          >
            {renderIconoCategoriaVida(catConfig.icono, 'w-3 h-3')}
          </span>

          {/* Cápsula compacta de mora */}
          {diasMora > 0 && !esCompletada && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-500/10 text-rose-400 border border-rose-500/30 text-[10px] font-mono tabular-nums font-bold shrink-0"
              title={`Retraso acumulado: ${diasMora} día(s)`}
            >
              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" strokeWidth={1.75} />
              <span>+{diasMora}d</span>
            </span>
          )}

          {(esHabitual || tieneRecurrencia) && ((actividad.frecuencia_ciclo && actividad.frecuencia_ciclo !== 'DIARIA' && actividad.frecuencia_ciclo !== 'NINGUNA') || Boolean(actividad.regla_repeticion && actividad.regla_repeticion.trim())) && (
            <span
              className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-[#040711]/70 text-slate-300 border border-slate-800/80 shrink-0"
              title={`Ciclo: ${formatearCicloLegible(actividad.frecuencia_ciclo, actividad.regla_repeticion)}`}
            >
              <Repeat className="w-3 h-3" strokeWidth={1.75} />
            </span>
          )}
        </div>

        {/* Racha + Notas + Acciones Secundarias (hover puro desktop, accesible móvil) */}
        <div className="flex items-center gap-1 shrink-0 ml-auto">
          {racha > 0 ? (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md shrink-0 bg-amber-500/10 border border-amber-500/30 text-amber-300"
              title={`Racha consecutiva: ${racha} días`}
            >
              <Flame
                className={`w-3 h-3 text-amber-400 ${racha >= 7 ? 'animate-pulse' : ''}`}
                strokeWidth={1.75}
              />
              <span>{racha}d</span>
            </span>
          ) : esRutinaria ? (
            <span
              className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md shrink-0 bg-[#040711]/70 border border-slate-800/80 text-slate-400"
              title="Sin racha activa aún (0 días)"
            >
              <Flame className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
              <span>0d</span>
            </span>
          ) : null}

          <BadgeNotasVinculadas
            codigo={actividad.codigo_legado}
            tipo="HABITO"
            tituloEntidad={tituloHabito}
          />

          {/* Acciones Secundarias: accesibles en móvil, hover puro + focus-within en escritorio */}
          {(onEditar || onVerDetalle || onEliminar) && (
            <div className="flex items-center gap-0.5 shrink-0 opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
              {(onEditar || onVerDetalle) && (
                <button
                  type="button"
                  onClick={handleSolicitarEditar}
                  aria-label="Editar hábito"
                  className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] p-1 rounded-md text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
                  title="Editar hábito"
                >
                  <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              )}
              {onEliminar && (
                <button
                  type="button"
                  onClick={handleSolicitarEliminar}
                  aria-label="Eliminar hábito"
                  className="min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] p-1 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition-colors active:scale-95 cursor-pointer"
                  title="Eliminar hábito"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* NIVEL 2: Check Diario 1-Clic + Título Protagonista */}
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={handleToggleCheck}
          disabled={toggleInFlight}
          aria-busy={toggleInFlight}
          aria-label={esCompletada ? 'Marcar como pendiente' : 'Completar avance diario'}
          className={`motion-ios-tactile group/chk min-w-[44px] min-h-[44px] -m-3 p-3 sm:min-w-[28px] sm:min-h-[28px] sm:-m-1 sm:p-1 flex items-center justify-center shrink-0 ${toggleInFlight ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}
          title={esCompletada ? 'Completado hoy (clic para desmarcar)' : 'Marcar como completado hoy'}
        >
          <span
            className={`w-5 h-5 rounded-md flex items-center justify-center border transition-[transform,background-color,border-color,box-shadow] duration-[160ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${esCompletada
              ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300 shadow-[0_0_10px_rgba(16,185,129,0.22)]'
              : 'bg-[#040711]/60 border-slate-700 group-hover/chk:border-sky-400 text-slate-300'
            }`}
          >
            <motion.span
              initial={false}
              animate={{ scale: esCompletada ? 1 : 0.72, opacity: esCompletada ? 1 : 0 }}
              transition={SPRING_IOS_TIGHT}
              className="flex items-center justify-center will-change-[transform,opacity]"
            >
              <Check className="w-3 h-3 text-emerald-300" strokeWidth={2.2} />
            </motion.span>
          </span>
        </button>

        <h4
          role={onEditar ? 'button' : undefined}
          tabIndex={onEditar ? 0 : undefined}
          onClick={handleSolicitarEditar}
          onKeyDown={onEditar ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleSolicitarEditar(e as unknown as React.MouseEvent);
            }
          } : undefined}
          className={`text-[13.5px] font-bold leading-snug line-clamp-2 flex-1 select-none transition-colors mb-0 break-words ${esCompletada ? 'line-through text-slate-400' : 'text-slate-100'
            } ${onEditar ? 'cursor-pointer hover:text-sky-300' : ''}`}
          title={onEditar ? `${tituloHabito} (Click para editar)` : tituloHabito}
        >
          {tituloHabito}
        </h4>
      </div>

      {/* NIVEL 3A: Bloque Unificado de Meta Estratégica & Progreso Cuantitativo 360° */}
      {(metaAsociada || (actividad.meta_macro_nombre && actividad.meta_macro_nombre.trim() !== '') || metaTotal > 0 || valorAcum > 0 || rescateMin > 0) && (
        <div className="bg-[#040711]/60 border border-slate-800/80 rounded-xl p-2.5 space-y-2 text-xs">
          {/* Fila superior: Chip violeta de Meta + % global + Botón 360° */}
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            <div
              role={metaAsociada && onAbrirMeta360 ? 'button' : undefined}
              tabIndex={metaAsociada && onAbrirMeta360 ? 0 : undefined}
              onClick={(e) => {
                if (metaAsociada && onAbrirMeta360) {
                  e.stopPropagation();
                  onAbrirMeta360(metaAsociada);
                }
              }}
              onKeyDown={(e) => {
                if (metaAsociada && onAbrirMeta360 && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  e.stopPropagation();
                  onAbrirMeta360(metaAsociada);
                }
              }}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-violet-300 min-w-0 max-w-full ${metaAsociada && onAbrirMeta360 ? 'cursor-pointer hover:bg-violet-500/25 transition-colors' : ''
                }`}
              title={metaAsociada ? `${metaAsociada.nombre_meta} (Clic para Vista 360°)` : metaEfectiva.titulo}
            >
              <Target className="w-3 h-3 text-violet-300 shrink-0" strokeWidth={1.75} />
              <span className="font-semibold truncate text-[11px]">
                {metaAsociada?.nombre_meta || actividad.meta_macro_nombre || metaEfectiva.titulo}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {progresoMetaCalculado !== null ? (
                <span className="font-mono tabular-nums text-[10px] font-bold text-sky-300 bg-[#040711]/80 px-1.5 py-0.5 rounded border border-slate-800/80">
                  {progresoMetaCalculado}%
                </span>
              ) : metaAsociada?.estado ? (
                <span className="text-[10px] font-mono text-slate-400 uppercase">
                  {metaAsociada.estado.replace(/^\d+_/, '')}
                </span>
              ) : null}

              {metaAsociada && onAbrirMeta360 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onAbrirMeta360(metaAsociada);
                  }}
                  className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 font-mono font-bold shrink-0 transition cursor-pointer"
                  title="Abrir Vista Detallada 360° de la Meta"
                >
                  360°
                </button>
              )}
            </div>
          </div>

          {/* Fila cuantitativa: Ratio tabular + Barra sólida + Rescate mínimo + Botón Avance */}
          {(metaTotal > 0 || valorAcum > 0 || rescateMin > 0 || Boolean(onAbrirAvance)) && (
            <div className="space-y-1.5 pt-1.5 border-t border-slate-800/70">
              {metaTotal > 0 && (
                <div className="w-full bg-slate-800/70 h-1.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-300 ease-out ${pctAvance >= 100 ? 'bg-emerald-400' : 'bg-sky-500'
                      }`}
                    style={{ width: `${pctAvance}%` }}
                  />
                </div>
              )}

              <div className="flex items-center justify-between gap-1.5 flex-wrap">
                <div className="flex items-center gap-1.5 min-w-0 font-mono tabular-nums">
                  <span className="font-semibold text-slate-200 text-[11px]">
                    {valorAcum}{metaTotal > 0 ? `/${metaTotal}` : ''} {uMed}
                  </span>
                  {rescateMin > 0 && (
                    <span
                      className="inline-flex items-center text-[10px] px-1.5 py-0.5 rounded bg-[#040711]/80 text-sky-300 border border-slate-800/80 font-semibold"
                      title={`Nivel mínimo de rescate: ${rescateMin} ${uMed}`}
                    >
                      ≥ {rescateMin} {uMed}
                    </span>
                  )}
                </div>

                {onAbrirAvance && (
                  <button
                    type="button"
                    onClick={handleAbrirAvanceModal}
                    aria-label="Registrar avance"
                    className="ml-auto min-w-[40px] min-h-[40px] sm:min-w-[32px] sm:min-h-[32px] rounded-lg border border-sky-500/30 bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 inline-flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0"
                    title="Registrar avance"
                  >
                    <TrendingUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>

              {/* REQ-HABITOS-05: Micro-barra táctil de Check-in Cuantitativo Inline (+1, +5, Rescate) */}
              {onAvanceRapidoInline &&
                !esCompletada &&
                (metaTotal > 0 || (actividad.meta_diaria_estandar || 0) > 0) && (
                  <div
                    className="flex items-center gap-1.5 flex-wrap pt-1.5 border-t border-slate-800/60"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('light');
                        onAvanceRapidoInline(actividad, 1, false);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1526] hover:bg-sky-500/20 border border-slate-700/80 hover:border-sky-500/40 text-sky-300 text-xs font-mono tabular-nums font-bold inline-flex items-center justify-center transition active:scale-95 cursor-pointer"
                      title={`Sumar +1 ${uMed}`}
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerHaptic('light');
                        onAvanceRapidoInline(actividad, 5, false);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#0D1526] hover:bg-sky-500/20 border border-slate-700/80 hover:border-sky-500/40 text-sky-300 text-xs font-mono tabular-nums font-bold inline-flex items-center justify-center transition active:scale-95 cursor-pointer"
                      title={`Sumar +5 ${uMed}`}
                    >
                      +5
                    </button>
                    {rescateMin > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic('medium');
                          onAvanceRapidoInline(actividad, rescateMin, true);
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg bg-amber-950/35 hover:bg-amber-900/40 border border-amber-500/35 text-amber-300 text-[11px] font-mono tabular-nums font-semibold inline-flex items-center gap-1 transition active:scale-95 cursor-pointer"
                        title={`Registrar nivel de rescate mínimo (+${rescateMin} ${uMed})`}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                        <span>Rescate (+{rescateMin})</span>
                      </button>
                    )}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* NIVEL 3B: Subtareas / Checklist Procedural Unificado (Sin Duplicación) */}
      {subtareas && subtareas.length > 0 && (
        <ListaSubtareas
          idPadre={actividad.codigo_legado}
          pasos={subtareas}
          onTogglePaso={onToggleSubtarea}
        />
      )}

      {pasosChecklistExclusivos.length > 0 && (
        <div className="space-y-1.5 p-2.5 rounded-xl bg-[#040711]/70 border border-slate-800/80 text-[10px]">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 text-sky-300">
              <ListTodo className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
              <span className="font-semibold hidden sm:inline">Checklist</span>
            </div>
            <span className="font-mono tabular-nums text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-[#040711]/80 text-sky-300 border border-slate-800/80">
              {pasosChecklistExclusivos.length}
            </span>
          </div>

          <div className="flex flex-wrap gap-1 pt-0.5">
            {pasosChecklistExclusivos.slice(0, 3).map((actItem, idx: number) => {
              const nombre = actItem.nombre_actividad || actItem.descripcion_paso || actItem.nombre || `Paso ${idx + 1}`;
              const completado = actItem.estado === '04_Completado' || actItem.completado === true;
              return (
                <span
                  key={actItem.id || idx}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-mono border transition-colors ${completado
                      ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 line-through opacity-75'
                      : 'bg-[#040711]/80 text-slate-300 border-slate-800/80'
                    }`}
                  title={nombre}
                >
                  <span className="truncate max-w-[120px]">{nombre}</span>
                </span>
              );
            })}
            {pasosChecklistExclusivos.length > 3 && (
              <span className="text-[10px] text-slate-400 font-mono tabular-nums self-center px-0.5">
                +{pasosChecklistExclusivos.length - 3}
              </span>
            )}
          </div>
        </div>
      )}

      {/* NIVEL 4: Pie de Metadatos con Sub-Chips Profundos Contrastados */}
      <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-800/80 font-mono tabular-nums">
        {esCompletada ? (
          <span
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 text-[11px] font-medium"
            title={`Próxima ejecución: ${actividad.proxima_fecha_programada ? formatearFechaDdMmYyyy(actividad.proxima_fecha_programada) : 'Mañana'}`}
          >
            <Calendar className="w-3 h-3 text-emerald-400 shrink-0" strokeWidth={1.75} />
            <span>{actividad.proxima_fecha_programada ? formatearFechaCortaHabito(actividad.proxima_fecha_programada) : 'OK'}</span>
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] ${diasMora > 0
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-400 font-medium'
                : 'bg-[#040711]/70 border-slate-800/80 text-slate-300'
              }`}
            title={`Fecha programada: ${actividad.proxima_fecha_programada ? formatearFechaDdMmYyyy(actividad.proxima_fecha_programada) : (actividad.fecha_programada ? formatearFechaDdMmYyyy(actividad.fecha_programada) : 'Sin fecha')}`}
          >
            <Calendar
              className={`w-3 h-3 shrink-0 ${diasMora > 0 ? 'text-rose-400' : 'text-slate-400'}`}
              strokeWidth={1.75}
            />
            <span>
              {formatearFechaCortaHabito(
                esRutinaria && (actividad.proxima_fecha_programada || actividad.fecha_programada > hoyStr)
                  ? actividad.proxima_fecha_programada || actividad.fecha_programada
                  : actividad.fecha_programada
              )}
            </span>
          </span>
        )}

        {actividad.hora_inicio && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-sky-500/25 text-[11px] text-sky-300">
            <Clock className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} />
            <span>{actividad.hora_inicio}</span>
          </span>
        )}

        {tieneEventoCalendar && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              abrirGoogleCalendarActividad(actividad);
            }}
            className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-md bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 transition-colors cursor-pointer"
            title="Agendado en Google Calendar (clic para abrir)"
            aria-label="Abrir en Google Calendar"
          >
            <CalendarCheck2 className="w-3 h-3" strokeWidth={1.75} />
          </button>
        )}

        {typeof actividad.monto_gasto_asociado === 'number' && actividad.monto_gasto_asociado > 0 && (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 font-semibold text-[11px]">
            S/ {actividad.monto_gasto_asociado.toFixed(2)}
          </span>
        )}

        {/* REQ-HABITOS-06: Botón Play Pomodoro (Esfuerzo Real en Hábitos) */}
        {onIniciarPomodoro && !esCompletada && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              triggerHaptic('medium');
              onIniciarPomodoro(actividad);
            }}
            aria-label={pomodoroActivo ? `Hábito en foco: ${tituloHabito}` : `Iniciar Pomodoro para ${tituloHabito}`}
            title={pomodoroActivo ? 'Sesión Pomodoro activa' : 'Iniciar sesión de enfoque Pomodoro'}
            className={`ml-auto min-h-[36px] sm:min-h-[30px] px-2 rounded-lg border font-sans text-[11px] font-semibold inline-flex items-center gap-1 transition active:scale-95 cursor-pointer shrink-0 ${
              pomodoroActivo
                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                : 'border-slate-700/80 bg-[#040711]/70 text-slate-300 hover:border-sky-500/40 hover:text-sky-300'
            }`}
          >
            {pomodoroActivo ? (
              <>
                <Timer className="w-3.5 h-3.5 text-sky-300 shrink-0" strokeWidth={1.75} />
                <span>En foco</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} />
                <span>Foco</span>
              </>
            )}
          </button>
        )}
      </div>
    </motion.div>
  );
};

// Comparador atómico de props primitivos (60-120 FPS sin regresiones de reconciliación)
export const areHabitoPropsEqual = (prev: TarjetaHabitoProps, next: TarjetaHabitoProps): boolean => {
  return (
    prev.actividad.id === next.actividad.id &&
    prev.actividad.updated_at === next.actividad.updated_at &&
    prev.actividad.estado === next.actividad.estado &&
    prev.actividad.racha_actual === next.actividad.racha_actual &&
    prev.actividad.valor_acumulado_actual === next.actividad.valor_acumulado_actual &&
    prev.actividad.fecha_programada === next.actividad.fecha_programada &&
    prev.actividad.agendado_calendar === next.actividad.agendado_calendar &&
    leerValorExtra(prev.actividad, 'id_evento_calendar') === leerValorExtra(next.actividad, 'id_evento_calendar') &&
    prev.actividad.ultima_fecha_completado === next.actividad.ultima_fecha_completado &&
    prev.optimisticCompletado === next.optimisticCompletado &&
    prev.pomodoroActivo === next.pomodoroActivo &&
    prev.subtareas?.length === next.subtareas?.length &&
    (prev.subtareas?.filter((s) => s.completado).length ?? 0) ===
      (next.subtareas?.filter((s) => s.completado).length ?? 0) &&
    prev.metaVinculada?.id === next.metaVinculada?.id &&
    (prev.metaVinculada?.valor_acumulado_actual ?? leerNumeroExtra(prev.metaVinculada, 'valor_acumulado')) ===
    (next.metaVinculada?.valor_acumulado_actual ?? leerNumeroExtra(next.metaVinculada, 'valor_acumulado'))
  );
};

export const TarjetaHabito = React.memo(TarjetaHabitoComponent, areHabitoPropsEqual);
