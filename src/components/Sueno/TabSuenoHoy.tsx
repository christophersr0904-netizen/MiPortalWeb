import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Moon,
  Plus,
  Sparkles,
  Sun,
  Trash2
} from 'lucide-react';
import type {
  EtiquetaContextoSueno,
  PlanSuenoConfig,
  RegistroSuenoRecord
} from '../../types';
import {
  agregarSiestaLocal,
  eliminarRegistroSuenoLocal,
  eliminarSiestaLocal,
  guardarRegistroSuenoLocal
} from '../../services/suenoService';
import { obtenerPlanParaFecha } from '../../utils/suenoConfigHelpers';
import {
  calcularDesfaseHorarioMin,
  calcularDuracionEntreHorasMin,
  detectarAlertaSiestaTardia,
  evaluarEstadoSueno,
  formatearDuracionHorasMin,
  horaAMinutos,
  minutosAHora
} from '../../utils/suenoHelpers';
import {
  calcularCoordenadasBandaSueno,
  desplazarFechaIso,
  ETIQUETAS_CONTEXTO_SUENO_META,
  SUENO_ESTADO_STYLES
} from '../../utils/suenoUiHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { triggerHaptic } from '../../utils/haptics';
import { mostrarToastCobalt } from '../../utils/toastCobalt';

interface TabSuenoHoyProps {
  fechaClave: string;
  onCambiarFecha: (nuevaFecha: string) => void;
  registroActual: RegistroSuenoRecord | null;
  planConfig: PlanSuenoConfig;
}

const MARCAS_EJE_HOY = [
  { label: '18:00', pct: 0 },
  { label: '00:00', pct: 33.33 },
  { label: '06:00', pct: 66.67 },
  { label: '12:00', pct: 100 }
] as const;

function obtenerHoraInicioSiestaRapida(fechaClave: string, hoyIso: string): string {
  if (fechaClave !== hoyIso) return '14:00';
  const ahora = new Date();
  const minTotales = ahora.getHours() * 60 + ahora.getMinutes();
  const redondeado = Math.floor(minTotales / 5) * 5;
  return minutosAHora(redondeado);
}

export const TabSuenoHoy: React.FC<TabSuenoHoyProps> = ({
  fechaClave,
  onCambiarFecha,
  registroActual,
  planConfig
}) => {
  const hoyIso = useMemo(() => formatFechaIsoLocal(new Date()), []);
  const planDia = useMemo(
    () => obtenerPlanParaFecha(fechaClave, planConfig),
    [fechaClave, planConfig]
  );

  const [horaDormir, setHoraDormir] = useState<string>(
    registroActual?.hora_dormir || planDia.horaDormir
  );
  const [horaDespertar, setHoraDespertar] = useState<string>(
    registroActual?.hora_despertar || planDia.horaDespertar
  );
  const [calidad, setCalidad] = useState<number | undefined>(registroActual?.calidad_1_5);
  const [etiquetas, setEtiquetas] = useState<EtiquetaContextoSueno[]>(
    registroActual?.etiquetas_contexto || []
  );
  const [nota, setNota] = useState<string>(registroActual?.nota || '');
  const [guardando, setGuardando] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);
  const [confirmandoSiestaId, setConfirmandoSiestaId] = useState<string | null>(null);
  const confirmSiestaTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmSiestaTimerRef.current !== null) {
        window.clearTimeout(confirmSiestaTimerRef.current);
      }
    };
  }, []);

  const solicitarConfirmacionSiesta = (siestaId: string) => {
    if (confirmSiestaTimerRef.current !== null) window.clearTimeout(confirmSiestaTimerRef.current);
    setConfirmandoSiestaId(siestaId);
    confirmSiestaTimerRef.current = window.setTimeout(() => {
      setConfirmandoSiestaId(null);
      confirmSiestaTimerRef.current = null;
    }, 4000);
  };

  // Estado formulario manual de siesta
  const [mostrarSiestaManual, setMostrarSiestaManual] = useState(false);
  const [siestaInicio, setSiestaInicio] = useState('14:00');
  const [siestaFin, setSiestaFin] = useState('14:30');
  const [siestaNota, setSiestaNota] = useState('');

  useEffect(() => {
    setHoraDormir(registroActual?.hora_dormir || planDia.horaDormir);
    setHoraDespertar(registroActual?.hora_despertar || planDia.horaDespertar);
    setCalidad(registroActual?.calidad_1_5);
    setEtiquetas(registroActual?.etiquetas_contexto || []);
    setNota(registroActual?.nota || '');
    setConfirmandoEliminar(false);
  }, [fechaClave, registroActual?.id, registroActual?.updated_at, planDia.horaDormir, planDia.horaDespertar]);

  const tieneRegistroNocturno = Boolean(registroActual?.hora_dormir && registroActual?.hora_despertar);

  const duracionPreviewMin = useMemo(
    () => calcularDuracionEntreHorasMin(horaDormir, horaDespertar, registroActual?.despertares_min || 0),
    [horaDormir, horaDespertar, registroActual?.despertares_min]
  );

  const evaluacion = useMemo(
    () => evaluarEstadoSueno(tieneRegistroNocturno ? duracionPreviewMin : duracionPreviewMin, planDia.duracionMetaMin),
    [duracionPreviewMin, planDia.duracionMetaMin, tieneRegistroNocturno]
  );

  const estiloEstado = tieneRegistroNocturno
    ? SUENO_ESTADO_STYLES[evaluacion.estado]
    : SUENO_ESTADO_STYLES.SIN_REGISTRO;

  const desfaseDormir = useMemo(
    () => calcularDesfaseHorarioMin(horaDormir, planDia.horaDormir),
    [horaDormir, planDia.horaDormir]
  );
  const desfaseDespertar = useMemo(
    () => calcularDesfaseHorarioMin(horaDespertar, planDia.horaDespertar),
    [horaDespertar, planDia.horaDespertar]
  );

  const bandaPlan = useMemo(
    () => calcularCoordenadasBandaSueno(planDia.horaDormir, planDia.horaDespertar),
    [planDia.horaDormir, planDia.horaDespertar]
  );
  const bandaReal = useMemo(
    () => calcularCoordenadasBandaSueno(horaDormir, horaDespertar),
    [horaDormir, horaDespertar]
  );

  const siestas = useMemo(
    () => (Array.isArray(registroActual?.siestas_json) ? registroActual.siestas_json : []),
    [registroActual?.siestas_json]
  );

  const alertaSiesta = useMemo(
    () => detectarAlertaSiestaTardia(siestas, planDia.horaDormir, planConfig.umbral_siesta_tardia_min),
    [siestas, planDia.horaDormir, planConfig.umbral_siesta_tardia_min]
  );

  const toggleEtiqueta = (id: EtiquetaContextoSueno) => {
    triggerHaptic('selection');
    setEtiquetas((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleUsarPlan = () => {
    triggerHaptic('light');
    setHoraDormir(planDia.horaDormir);
    setHoraDespertar(planDia.horaDespertar);
  };

  const submitLockRef = useRef(false);

  const handleGuardarDescanso = async () => {
    if (!horaDormir || !horaDespertar || submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      await guardarRegistroSuenoLocal({
        id: registroActual?.id,
        fecha_clave: fechaClave,
        hora_dormir: horaDormir,
        hora_despertar: horaDespertar,
        calidad_1_5: calidad,
        etiquetas_contexto: etiquetas,
        nota
      });
      triggerHaptic('medium');
      mostrarToastCobalt(
        `Descanso guardado (${formatearDuracionHorasMin(duracionPreviewMin)})`,
        'success'
      );
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const handleEliminarRegistro = async () => {
    if (!registroActual || submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      await eliminarRegistroSuenoLocal(registroActual.id);
      triggerHaptic('light');
      setConfirmandoEliminar(false);
      mostrarToastCobalt('Registro de sueno eliminado', 'info');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const handleAgregarSiestaRapida = async (duracionMin: number, tipo: 'POWER_NAP' | 'CICLO') => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      const inicio = obtenerHoraInicioSiestaRapida(fechaClave, hoyIso);
      const fin = minutosAHora(horaAMinutos(inicio) + duracionMin);
      await agregarSiestaLocal(fechaClave, {
        hora_inicio: inicio,
        hora_fin: fin,
        duracion_min: duracionMin,
        tipo
      });
      triggerHaptic('medium');
      mostrarToastCobalt(`Siesta de ${duracionMin}m registrada`, 'success');
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleAgregarSiestaManual = async () => {
    const dur = calcularDuracionEntreHorasMin(siestaInicio, siestaFin, 0);
    if (dur <= 0 || dur > 360) {
      mostrarToastCobalt('Ajusta el rango de la siesta (1 a 360 min)', 'warning');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await agregarSiestaLocal(fechaClave, {
        hora_inicio: siestaInicio,
        hora_fin: siestaFin,
        duracion_min: dur,
        tipo: 'MANUAL',
        nota: siestaNota.trim() || undefined
      });
      triggerHaptic('medium');
      setSiestaNota('');
      setMostrarSiestaManual(false);
      mostrarToastCobalt(`Siesta manual (${dur}m) registrada`, 'success');
    } finally {
      submitLockRef.current = false;
    }
  };

  const handleEliminarSiesta = async (siestaId: string) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await eliminarSiestaLocal(fechaClave, siestaId);
      triggerHaptic('light');
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. Navegador de fecha */}
      <div className="flex items-center justify-between gap-2 bg-[#040711]/70 border border-slate-800/50 rounded-xl p-1.5">
        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onCambiarFecha(desplazarFechaIso(fechaClave, -1));
          }}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.04] transition cursor-pointer"
          aria-label="Dia anterior"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <input
            type="date"
            value={fechaClave}
            onChange={(e) => {
              if (e.target.value) onCambiarFecha(e.target.value);
            }}
            className="bg-transparent text-xs sm:text-sm font-mono tabular-nums text-slate-100 border border-slate-800/60 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-sky-500/50 [color-scheme:dark]"
            aria-label="Fecha de despertar"
          />
          {fechaClave !== hoyIso && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onCambiarFecha(hoyIso);
              }}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 transition cursor-pointer"
            >
              Hoy
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('selection');
            onCambiarFecha(desplazarFechaIso(fechaClave, 1));
          }}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-sky-300 hover:bg-white/[0.04] transition cursor-pointer"
          aria-label="Dia siguiente"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      {/* 2. Comparativa Visual Planeado vs. Real */}
      <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">
              Planeado vs. Real ({planDia.esFinDeSemana ? 'Fin de semana' : 'Entre semana'})
            </p>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span className="text-xl font-semibold font-mono tabular-nums text-slate-100">
                {formatearDuracionHorasMin(duracionPreviewMin)}
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                / meta {formatearDuracionHorasMin(planDia.duracionMetaMin)}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${estiloEstado.badgeClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${estiloEstado.dotClass}`} />
            {tieneRegistroNocturno ? evaluacion.etiqueta : 'Sin registrar'}
          </span>
        </div>

        {/* Eje 18:00 -> 12:00 con banda fantasma (Plan) y banda sólida (Real) */}
        <div className="space-y-1.5">
          <div className="relative h-4 text-[10px] font-mono tabular-nums text-slate-500">
            {MARCAS_EJE_HOY.map((m) => (
              <span
                key={m.label}
                style={{
                  left: `${m.pct}%`,
                  transform: m.pct === 0 ? 'none' : m.pct === 100 ? 'translateX(-100%)' : 'translateX(-50%)'
                }}
                className="absolute top-0"
              >
                {m.label}
              </span>
            ))}
          </div>

          <div className="relative h-9 rounded-lg bg-slate-900/80 border border-slate-800/60 overflow-hidden">
            {/* Banda fantasma del Plan */}
            <div
              style={{ left: `${bandaPlan.leftPct}%`, width: `${bandaPlan.widthPct}%` }}
              className="absolute top-1 bottom-1 rounded-md border border-dashed border-slate-500/70 bg-slate-700/15"
              title={`Plan: ${planDia.horaDormir} - ${planDia.horaDespertar}`}
            />
            {/* Banda sólida Real / Preview */}
            <div
              style={{ left: `${bandaReal.leftPct}%`, width: `${bandaReal.widthPct}%` }}
              className={`absolute top-2 bottom-2 rounded-md border transition-colors duration-150 ${
                tieneRegistroNocturno
                  ? SUENO_ESTADO_STYLES[evaluacion.estado].barClass
                  : 'bg-sky-500/40 border-sky-400/50'
              }`}
              title={`Real: ${horaDormir} - ${horaDespertar}`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
            <span>
              Dormir: {horaDormir} ({formatearDuracionHorasMin(desfaseDormir, true)})
            </span>
            <span>
              Despertar: {horaDespertar} ({formatearDuracionHorasMin(desfaseDespertar, true)})
            </span>
          </div>
        </div>
      </div>

      {/* 3. Controles de Registro Nocturno */}
      <div className="rounded-xl bg-[#040711]/60 border border-slate-800/50 p-3.5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-200 inline-flex items-center gap-1.5">
            <Moon className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.75} />
            Descanso nocturno
          </span>
          <button
            type="button"
            onClick={handleUsarPlan}
            className="min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-medium text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 transition cursor-pointer"
          >
            Usar plan ({planDia.horaDormir} - {planDia.horaDespertar})
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Moon className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
              Hora dormir
            </span>
            <input
              type="time"
              value={horaDormir}
              onChange={(e) => setHoraDormir(e.target.value)}
              className="min-h-[44px] w-full rounded-lg bg-[#0D1526] border border-slate-800/60 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500/60 [color-scheme:dark]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
              <Sun className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
              Hora despertar
            </span>
            <input
              type="time"
              value={horaDespertar}
              onChange={(e) => setHoraDespertar(e.target.value)}
              className="min-h-[44px] w-full rounded-lg bg-[#0D1526] border border-slate-800/60 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-sky-500/60 [color-scheme:dark]"
            />
          </label>
        </div>

        {/* Calidad al despertar 1-5 */}
        <div className="space-y-1.5">
          <span className="text-[11px] text-slate-400 block">Calidad al despertar (opcional)</span>
          <div className="grid grid-cols-5 gap-1.5">
            {[1, 2, 3, 4, 5].map((nivel) => {
              const activo = calidad === nivel;
              return (
                <button
                  key={nivel}
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setCalidad(activo ? undefined : nivel);
                  }}
                  className={`min-h-[44px] rounded-lg border text-xs font-mono tabular-nums font-medium transition cursor-pointer ${
                    activo
                      ? 'bg-sky-500/20 text-sky-200 border-sky-400/50'
                      : 'bg-[#0D1526]/70 text-slate-400 border-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  {nivel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Chips de contexto */}
        <div className="space-y-1.5">
          <span className="text-[11px] text-slate-400 block">Factores de contexto</span>
          <div className="flex flex-wrap gap-1.5">
            {ETIQUETAS_CONTEXTO_SUENO_META.map((item) => {
              const seleccionada = etiquetas.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleEtiqueta(item.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                    seleccionada
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/45'
                      : 'bg-[#0D1526]/60 text-slate-400 border-slate-800/60 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Nota breve */}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">Nota breve</span>
          <input
            type="text"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            maxLength={240}
            placeholder="Ej. Desperte despejado, sin alarma..."
            className="min-h-[44px] w-full rounded-lg bg-[#0D1526] border border-slate-800/60 px-3 text-base sm:text-xs text-slate-200 placeholder:text-slate-400 focus:outline-none focus:border-sky-500/60"
          />
        </label>

        {/* Acciones de guardado / eliminación */}
        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
          <button
            type="button"
            disabled={guardando}
            onClick={handleGuardarDescanso}
            className="min-h-[44px] flex-1 sm:flex-initial px-4 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.99] cursor-pointer disabled:opacity-50"
          >
            <Check className="w-4 h-4" strokeWidth={1.75} />
            {guardando ? 'Guardando...' : 'Guardar descanso'}
          </button>

          {registroActual && (
            confirmandoEliminar ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleEliminarRegistro}
                  className="min-h-[40px] px-3 rounded-lg bg-rose-500/20 text-rose-300 border border-rose-500/40 text-xs font-medium cursor-pointer"
                >
                  Confirmar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmandoEliminar(false)}
                  className="min-h-[40px] px-2.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmandoEliminar(true)}
                className="min-h-[40px] px-3 rounded-lg text-xs text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                Eliminar registro
              </button>
            )
          )}
        </div>
      </div>

      {/* 4. Bloque Independiente de Siestas */}
      <div className="rounded-xl bg-[#040711]/60 border border-slate-800/50 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-medium text-slate-200 inline-flex items-center gap-1.5">
            <Coffee className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
            Siestas del dia
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => handleAgregarSiestaRapida(20, 'POWER_NAP')}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-mono tabular-nums font-medium bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/25 transition cursor-pointer"
            >
              +20m Power Nap
            </button>
            <button
              type="button"
              onClick={() => handleAgregarSiestaRapida(90, 'CICLO')}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-mono tabular-nums font-medium bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/25 transition cursor-pointer"
            >
              +90m Ciclo
            </button>
            <button
              type="button"
              onClick={() => setMostrarSiestaManual((prev) => !prev)}
              className="min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-slate-700/60 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <Plus className="w-3 h-3" strokeWidth={1.75} />
              Manual
            </button>
          </div>
        </div>

        {alertaSiesta.alerta && alertaSiesta.minutosAntesDeDormir !== null && (
          <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" strokeWidth={1.75} />
            <span>
              Siesta tardia detectada: finalizo{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatearDuracionHorasMin(alertaSiesta.minutosAntesDeDormir)}
              </span>{' '}
              antes de tu hora planificada ({planDia.horaDormir}). Puede dificultar conciliar el sueno.
            </span>
          </div>
        )}

        {mostrarSiestaManual && (
          <div className="rounded-lg bg-[#0D1526]/80 border border-slate-800/60 p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-400">Inicio</span>
                <input
                  type="time"
                  value={siestaInicio}
                  onChange={(e) => setSiestaInicio(e.target.value)}
                  className="min-h-[40px] rounded-lg bg-[#040711] border border-slate-800/60 px-2.5 text-xs font-mono tabular-nums text-slate-100 [color-scheme:dark]"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-400">Fin</span>
                <input
                  type="time"
                  value={siestaFin}
                  onChange={(e) => setSiestaFin(e.target.value)}
                  className="min-h-[40px] rounded-lg bg-[#040711] border border-slate-800/60 px-2.5 text-xs font-mono tabular-nums text-slate-100 [color-scheme:dark]"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={siestaNota}
                onChange={(e) => setSiestaNota(e.target.value)}
                placeholder="Nota opcional..."
                className="min-h-[38px] flex-1 rounded-lg bg-[#040711] border border-slate-800/60 px-2.5 text-base sm:text-xs text-slate-200 placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={handleAgregarSiestaManual}
                className="min-h-[38px] px-3 rounded-lg bg-sky-500/20 text-sky-200 border border-sky-500/35 text-xs font-medium cursor-pointer"
              >
                Agregar
              </button>
            </div>
          </div>
        )}

        {siestas.length === 0 ? (
          <p className="text-[11px] text-slate-500 inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-slate-600" strokeWidth={1.75} />
            Sin siestas registradas para esta fecha.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {siestas.map((s) => (
              <li
                key={s.id}
                className="flex items-center justify-between gap-2 rounded-lg bg-[#0D1526]/70 border border-slate-800/50 px-2.5 py-1.5"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                  <span className="text-xs font-mono tabular-nums text-slate-200">
                    {s.hora_inicio} - {s.hora_fin}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono tabular-nums">
                    +{s.duracion_min}m
                  </span>
                  {s.nota && (
                    <span className="text-[11px] text-slate-400 truncate">{s.nota}</span>
                  )}
                </div>
                {confirmandoSiestaId === s.id ? (
                  <div className="inline-flex items-center gap-1 rounded-lg bg-rose-950/50 border border-rose-500/40 px-1.5 py-0.5 shrink-0">
                    <span className="text-[10px] text-rose-200 font-medium">¿Eliminar?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmandoSiestaId(null);
                        void handleEliminarSiesta(s.id);
                      }}
                      className="min-h-[32px] px-2 rounded bg-rose-500/30 hover:bg-rose-500/50 text-rose-100 text-[10px] font-bold transition cursor-pointer"
                    >
                      Sí
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmandoSiestaId(null)}
                      className="min-h-[32px] px-1.5 rounded text-slate-300 hover:text-white text-[10px] transition cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => solicitarConfirmacionSiesta(s.id)}
                    className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition cursor-pointer shrink-0"
                    aria-label="Eliminar siesta"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
