import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Moon, Sliders } from 'lucide-react';
import type { PlanSuenoConfig } from '../../types';
import { guardarPlanSuenoConfigLocal } from '../../services/suenoService';
import {
  calcularDuracionEntreHorasMin,
  formatearDuracionHorasMin
} from '../../utils/suenoHelpers';
import { triggerHaptic } from '../../utils/haptics';
import { mostrarToastCobalt } from '../../utils/toastCobalt';

interface TabSuenoPlanProps {
  planConfig: PlanSuenoConfig;
}

const PRESETS_WIND_DOWN = [15, 30, 45, 60] as const;

export const TabSuenoPlan: React.FC<TabSuenoPlanProps> = ({ planConfig }) => {
  const [lvDormir, setLvDormir] = useState(planConfig.lv_hora_dormir);
  const [lvDespertar, setLvDespertar] = useState(planConfig.lv_hora_despertar);
  const [sdDormir, setSdDormir] = useState(planConfig.sd_hora_dormir);
  const [sdDespertar, setSdDespertar] = useState(planConfig.sd_hora_despertar);
  const [windDownMin, setWindDownMin] = useState(planConfig.wind_down_min);
  const [incluirSiestas, setIncluirSiestas] = useState(planConfig.incluir_siestas_en_balance);
  const [umbralSiestaMin, setUmbralSiestaMin] = useState(planConfig.umbral_siesta_tardia_min);
  const [guardando, setGuardando] = useState(false);
  const submitLockRef = useRef(false);

  useEffect(() => {
    setLvDormir(planConfig.lv_hora_dormir);
    setLvDespertar(planConfig.lv_hora_despertar);
    setSdDormir(planConfig.sd_hora_dormir);
    setSdDespertar(planConfig.sd_hora_despertar);
    setWindDownMin(planConfig.wind_down_min);
    setIncluirSiestas(planConfig.incluir_siestas_en_balance);
    setUmbralSiestaMin(planConfig.umbral_siesta_tardia_min);
  }, [planConfig]);

  const durLvMin = useMemo(
    () => calcularDuracionEntreHorasMin(lvDormir, lvDespertar, 0),
    [lvDormir, lvDespertar]
  );
  const durSdMin = useMemo(
    () => calcularDuracionEntreHorasMin(sdDormir, sdDespertar, 0),
    [sdDormir, sdDespertar]
  );
  const metaSemanalMin = durLvMin * 5 + durSdMin * 2;

  const handleGuardarPlan = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    try {
      await guardarPlanSuenoConfigLocal({
        lv_hora_dormir: lvDormir,
        lv_hora_despertar: lvDespertar,
        sd_hora_dormir: sdDormir,
        sd_hora_despertar: sdDespertar,
        wind_down_min: windDownMin,
        incluir_siestas_en_balance: incluirSiestas,
        umbral_siesta_tardia_min: umbralSiestaMin
      });
      triggerHaptic('medium');
      mostrarToastCobalt('Plan base de sueno actualizado', 'success');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Resumen de meta semanal */}
      <div className="rounded-xl bg-[#040711]/80 border border-slate-800/50 p-3.5 flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-slate-400">
            Meta semanal proyectada (5 L-V + 2 S-D)
          </p>
          <p className="text-lg font-semibold font-mono tabular-nums text-sky-300 mt-0.5">
            {formatearDuracionHorasMin(metaSemanalMin)}
          </p>
        </div>
        <div className="text-right text-[11px] font-mono tabular-nums text-slate-400">
          <div>L-V: {formatearDuracionHorasMin(durLvMin)}/noche</div>
          <div>S-D: {formatearDuracionHorasMin(durSdMin)}/noche</div>
        </div>
      </div>

      {/* Horarios objetivo L-V y S-D */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl bg-[#040711]/60 border border-slate-800/50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200 inline-flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
              Entre semana (L-V)
            </span>
            <span className="text-[11px] font-mono tabular-nums text-sky-300">
              {formatearDuracionHorasMin(durLvMin)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Dormir</span>
              <input
                type="time"
                value={lvDormir}
                onChange={(e) => setLvDormir(e.target.value)}
                className="min-h-[44px] rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 text-sm font-mono tabular-nums text-slate-100 [color-scheme:dark]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Despertar</span>
              <input
                type="time"
                value={lvDespertar}
                onChange={(e) => setLvDespertar(e.target.value)}
                className="min-h-[44px] rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 text-sm font-mono tabular-nums text-slate-100 [color-scheme:dark]"
              />
            </label>
          </div>
        </div>

        <div className="rounded-xl bg-[#040711]/60 border border-slate-800/50 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200 inline-flex items-center gap-1.5">
              <Moon className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.75} />
              Fin de semana (S-D)
            </span>
            <span className="text-[11px] font-mono tabular-nums text-indigo-300">
              {formatearDuracionHorasMin(durSdMin)}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Dormir</span>
              <input
                type="time"
                value={sdDormir}
                onChange={(e) => setSdDormir(e.target.value)}
                className="min-h-[44px] rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 text-sm font-mono tabular-nums text-slate-100 [color-scheme:dark]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[10px] text-slate-400">Despertar</span>
              <input
                type="time"
                value={sdDespertar}
                onChange={(e) => setSdDespertar(e.target.value)}
                className="min-h-[44px] rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 text-sm font-mono tabular-nums text-slate-100 [color-scheme:dark]"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Preferencias avanzadas */}
      <div className="rounded-xl bg-[#040711]/60 border border-slate-800/50 p-3.5 space-y-3.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <Sliders className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
          Reglas de descanso y alertas
        </div>

        {/* Wind-down */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300">Margen de desconexion previo (wind-down)</span>
            <span className="font-mono tabular-nums text-sky-300">{windDownMin} min</span>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {PRESETS_WIND_DOWN.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setWindDownMin(preset);
                }}
                className={`min-h-[40px] px-3 rounded-lg border text-xs font-mono tabular-nums transition cursor-pointer ${
                  windDownMin === preset
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/45'
                    : 'bg-[#0D1526] text-slate-400 border-slate-800/60 hover:text-slate-200'
                }`}
              >
                {preset}m
              </button>
            ))}
            <input
              type="number"
              min={0}
              max={180}
              value={windDownMin}
              onKeyDown={(e) => {
                if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
              }}
              onChange={(e) => {
                const parsed = Number(e.target.value);
                const v = Number.isFinite(parsed) ? Math.min(180, Math.max(0, parsed)) : 0;
                setWindDownMin(v);
              }}
              className="min-h-[40px] w-20 rounded-lg bg-[#0D1526] border border-slate-800/60 px-2.5 text-xs font-mono tabular-nums text-slate-100"
              aria-label="Minutos de desconexion"
            />
          </div>
        </div>

        {/* Toggle incluir siestas */}
        <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
          <div>
            <span className="text-xs text-slate-200 block">Incluir siestas en balance semanal</span>
            <span className="text-[11px] text-slate-500 block">
              Suma la duracion de las siestas al total efectivo contra tu meta.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={incluirSiestas}
            onClick={() => {
              triggerHaptic('selection');
              setIncluirSiestas((prev) => !prev);
            }}
            className={`relative w-11 h-6 rounded-full border transition shrink-0 cursor-pointer ${
              incluirSiestas
                ? 'bg-sky-500/30 border-sky-400/60'
                : 'bg-slate-800/80 border-slate-700/60'
            }`}
          >
            <span
              className={`block w-4 h-4 rounded-full transition-transform ${
                incluirSiestas ? 'translate-x-5 bg-sky-300' : 'translate-x-1 bg-slate-400'
              }`}
            />
          </button>
        </label>

        {/* Umbral siesta tardía */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-300">Alerta de siesta tardia (ventana previa a dormir)</span>
            <span className="font-mono tabular-nums text-amber-300">
              {formatearDuracionHorasMin(umbralSiestaMin)} antes
            </span>
          </div>
          <input
            type="number"
            min={120}
            max={720}
            step={30}
            value={umbralSiestaMin}
            onKeyDown={(e) => {
              if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
            }}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              const v = Number.isFinite(parsed) ? Math.min(720, Math.max(120, parsed)) : 360;
              setUmbralSiestaMin(v);
            }}
            className="min-h-[44px] w-full sm:w-40 rounded-lg bg-[#0D1526] border border-slate-800/60 px-3 text-sm font-mono tabular-nums text-slate-100"
          />
        </div>
      </div>

      <button
        type="button"
        disabled={guardando}
        onClick={handleGuardarPlan}
        className="min-h-[44px] w-full sm:w-auto px-5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition active:scale-[0.99] cursor-pointer disabled:opacity-50"
      >
        <Check className="w-4 h-4" strokeWidth={1.75} />
        {guardando ? 'Guardando...' : 'Guardar plan base'}
      </button>
    </div>
  );
};
