import React, { useMemo, useRef, useState } from 'react';
import {
  Sparkles,
  WifiOff,
  Check,
  RefreshCw,
  CheckCircle2,
  Flag,
  Layers,
  ListTodo,
  Receipt,
  Calendar,
  X
} from 'lucide-react';
import {
  normalizarPesosPaquetesWP,
  type PropuestaArquitectoIA,
  type PropuestaHitoIA,
  type PropuestaTareaIA
} from '../../utils/arquitectoProyectoIaParser';
import { obtenerSimboloMoneda, type MonedaProyecto } from '../../utils/monedaHelpers';

interface PanelValidacionArquitectoIAProps {
  propuesta: PropuestaArquitectoIA;
  isFallback: boolean;
  monedaBase: MonedaProyecto;
  cargandoRefinamiento: boolean;
  onChangePropuesta: (siguiente: PropuestaArquitectoIA) => void;
  onRefinar: (instruccion: string) => void;
  onAplicar: (propuestaNormalizada: PropuestaArquitectoIA) => void;
  onDescartar: () => void;
}

const ETIQUETA_PRIORIDAD: Record<PropuestaTareaIA['prioridad_eisenhower'], { texto: string; clase: string }> = {
  P1_Hacer_Ya: {
    texto: 'P1',
    clase: 'bg-rose-500/15 text-rose-300 border-rose-500/30'
  },
  P2_Planificar: {
    texto: 'P2',
    clase: 'bg-sky-500/15 text-sky-300 border-sky-500/30'
  },
  P3_Delegar: {
    texto: 'P3',
    clase: 'bg-amber-500/15 text-amber-300 border-amber-500/30'
  },
  P4_Eliminar: {
    texto: 'P4',
    clase: 'bg-slate-700/40 text-slate-300 border-slate-600/40'
  }
};

export const PanelValidacionArquitectoIA: React.FC<PanelValidacionArquitectoIAProps> = ({
  propuesta,
  isFallback,
  monedaBase,
  cargandoRefinamiento,
  onChangePropuesta,
  onRefinar,
  onAplicar,
  onDescartar
}) => {
  const [instruccionRefinamiento, setInstruccionRefinamiento] = useState('');
  const simbolo = obtenerSimboloMoneda(monedaBase);

  // Recalcular vista previa de pesos normalizados para los WPs seleccionados
  const hitosConPesoEfectivo = useMemo(
    () => normalizarPesosPaquetesWP(propuesta.hitos, true),
    [propuesta.hitos]
  );

  const mapaPesoEfectivo = useMemo(
    () => new Map<string, number>(hitosConPesoEfectivo.map((h) => [h.id_temp, h.peso_pct])),
    [hitosConPesoEfectivo]
  );

  const fasesAgrupadas = useMemo(() => {
    const orden: string[] = [];
    const mapa = new Map<string, PropuestaHitoIA[]>();
    for (const hito of propuesta.hitos) {
      const clave = hito.fase_asociada || 'Fase General';
      if (!mapa.has(clave)) {
        orden.push(clave);
        mapa.set(clave, []);
      }
      mapa.get(clave)?.push(hito);
    }
    return orden.map((fase) => ({ fase, hitos: mapa.get(fase) || [] }));
  }, [propuesta.hitos]);

  const tareasPorHito = useMemo(() => {
    const mapa = new Map<string, PropuestaTareaIA[]>();
    for (const t of propuesta.tareas) {
      const lista = mapa.get(t.hito_temp_id) || [];
      lista.push(t);
      mapa.set(t.hito_temp_id, lista);
    }
    return mapa;
  }, [propuesta.tareas]);

  const resumenSeleccion = useMemo(() => {
    const wpsSeleccionados = propuesta.hitos.filter(
      (h) => h.seleccionado && h.tipo_elemento_wbs === 'PAQUETE_TRABAJO'
    );
    const idsWpActivos = new Set(wpsSeleccionados.map((h) => h.id_temp));
    const marcadoresSeleccionados = propuesta.hitos.filter(
      (h) => h.seleccionado && h.tipo_elemento_wbs === 'HITO_MARCADOR'
    ).length;
    const tareasSeleccionadas = propuesta.tareas.filter(
      (t) => t.seleccionado && idsWpActivos.has(t.hito_temp_id)
    ).length;
    const gastosSeleccionados = (propuesta.gastos_estimados || []).filter(
      (g) => g.seleccionado
    ).length;
    const presupuestoAsignadoTotal = wpsSeleccionados.reduce(
      (acc, h) => acc + (Number(h.presupuesto_asignado) || 0),
      0
    );
    return {
      wps: wpsSeleccionados.length,
      marcadores: marcadoresSeleccionados,
      tareas: tareasSeleccionadas,
      gastos: gastosSeleccionados,
      presupuestoAsignadoTotal
    };
  }, [propuesta]);

  const toggleHito = (idTemp: string) => {
    const target = propuesta.hitos.find((h) => h.id_temp === idTemp);
    if (!target) return;
    const nuevoEstado = !target.seleccionado;
    const hitosActualizados = propuesta.hitos.map((h) =>
      h.id_temp === idTemp ? { ...h, seleccionado: nuevoEstado } : h
    );
    const tareasActualizadas = propuesta.tareas.map((t) =>
      t.hito_temp_id === idTemp ? { ...t, seleccionado: nuevoEstado } : t
    );
    onChangePropuesta({
      ...propuesta,
      hitos: hitosActualizados,
      tareas: tareasActualizadas
    });
  };

  const actualizarCampoHito = (
    idTemp: string,
    campo: 'presupuesto_asignado' | 'fecha_limite',
    valor: number | string
  ) => {
    const hitosActualizados = propuesta.hitos.map((h) => {
      if (h.id_temp !== idTemp) return h;
      if (campo === 'presupuesto_asignado') {
        const num = typeof valor === 'number' && Number.isFinite(valor) ? Math.max(0, valor) : 0;
        return { ...h, presupuesto_asignado: h.tipo_elemento_wbs === 'HITO_MARCADOR' ? 0 : num };
      }
      return { ...h, fecha_limite: String(valor) };
    });
    onChangePropuesta({ ...propuesta, hitos: hitosActualizados });
  };

  const toggleTarea = (idTemp: string) => {
    const tareasActualizadas = propuesta.tareas.map((t) =>
      t.id_temp === idTemp ? { ...t, seleccionado: !t.seleccionado } : t
    );
    onChangePropuesta({ ...propuesta, tareas: tareasActualizadas });
  };

  const toggleGasto = (idTemp: string) => {
    if (!propuesta.gastos_estimados) return;
    const gastosActualizados = propuesta.gastos_estimados.map((g) =>
      g.id_temp === idTemp ? { ...g, seleccionado: !g.seleccionado } : g
    );
    onChangePropuesta({ ...propuesta, gastos_estimados: gastosActualizados });
  };

  const applyLockRef = useRef(false);

  const handleAplicar = () => {
    if (applyLockRef.current) return;
    applyLockRef.current = true;
    try {
      const hitosNormalizados = normalizarPesosPaquetesWP(propuesta.hitos, true);
      onAplicar({
        ...propuesta,
        hitos: hitosNormalizados
      });
    } finally {
      applyLockRef.current = false;
    }
  };

  return (
    <div
      id="panel-validacion-arquitecto-ia"
      className="rounded-2xl bg-[#0D1526] border border-sky-500/35 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.8),0_8px_10px_-6px_rgba(30,58,138,0.18)] overflow-hidden"
    >
      {/* CABECERA DEL PANEL DE VALIDACIÓN */}
      <div className="px-4 py-3 border-b border-slate-800/60 bg-[#0A101D] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
          <span className="text-xs font-extrabold text-slate-100 truncate">
            Propuesta del Arquitecto IA — Revisión Previa
          </span>
          {isFallback ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-300 border border-amber-500/30 shrink-0">
              <WifiOff className="w-3 h-3" strokeWidth={1.75} />
              <span>Modo Offline Local</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/35 shrink-0">
              <Sparkles className="w-3 h-3" strokeWidth={1.75} />
              <span>Gemini IA</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onDescartar}
          className="min-h-[36px] min-w-[36px] px-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 inline-flex items-center justify-center transition-colors cursor-pointer"
          title="Descartar propuesta IA"
        >
          <X className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="p-4 space-y-4">
        {/* RESUMEN COMPACTO DE ELEMENTOS SELECCIONADOS */}
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          <span className="px-2.5 py-1 rounded-lg bg-[#040711] border border-slate-800/60 text-sky-300">
            {resumenSeleccion.wps} WP (100%)
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#040711] border border-slate-800/60 text-amber-300">
            {resumenSeleccion.marcadores} Hitos
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#040711] border border-slate-800/60 text-emerald-300">
            {resumenSeleccion.tareas} Tareas
          </span>
          {resumenSeleccion.presupuestoAsignadoTotal > 0 && (
            <span className="px-2.5 py-1 rounded-lg bg-[#040711] border border-slate-800/60 text-slate-200">
              WBS: {simbolo} {resumenSeleccion.presupuestoAsignadoTotal.toLocaleString('es-PE', { maximumFractionDigits: 2 })}
            </span>
          )}
        </div>

        {/* OKR NORTH STAR Y CRITERIOS DOD EDITABLES */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label
              htmlFor="ia-propuesta-okr"
              className="block text-[11px] font-bold text-slate-300"
            >
              OKR North Star sugerido
            </label>
            <textarea
              id="ia-propuesta-okr"
              rows={2}
              value={propuesta.north_star_okr}
              onChange={(e) =>
                onChangePropuesta({ ...propuesta, north_star_okr: e.target.value })
              }
              className="w-full rounded-xl bg-[#040711] border border-slate-800/60 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60 resize-none"
              placeholder="Objetivo medible de alto impacto..."
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor="ia-propuesta-dod"
              className="block text-[11px] font-bold text-slate-300"
            >
              Criterios de Aceptación (DoD)
            </label>
            <textarea
              id="ia-propuesta-dod"
              rows={2}
              value={propuesta.criterios_aceptacion_dod}
              onChange={(e) =>
                onChangePropuesta({
                  ...propuesta,
                  criterios_aceptacion_dod: e.target.value
                })
              }
              className="w-full rounded-xl bg-[#040711] border border-slate-800/60 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-sky-500/60 resize-none"
              placeholder="Criterios objetivos de cierre..."
            />
          </div>
        </div>

        {/* FASES, PAQUETES WP, HITOS Y TAREAS ANIDADAS */}
        <div className="space-y-3">
          {fasesAgrupadas.map(({ fase, hitos }) => (
            <div
              key={fase}
              className="rounded-xl bg-[#040711]/90 border border-slate-800/50 overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-slate-800/40 bg-[#0A101D]/70 flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                <span className="text-[11px] font-bold text-slate-200 tracking-wide">
                  {fase}
                </span>
              </div>

              <div className="divide-y divide-slate-800/40">
                {hitos.map((hito) => {
                  const esMarcador = hito.tipo_elemento_wbs === 'HITO_MARCADOR';
                  const pesoEfectivo = mapaPesoEfectivo.get(hito.id_temp) ?? 0;
                  const tareasHijas = tareasPorHito.get(hito.id_temp) || [];

                  return (
                    <div
                      key={hito.id_temp}
                      className={`p-3 space-y-2 transition-opacity ${
                        hito.seleccionado ? 'opacity-100' : 'opacity-45'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleHito(hito.id_temp)}
                            aria-pressed={hito.seleccionado}
                            aria-label={`Incluir ${hito.nombre_elemento}`}
                            className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              hito.seleccionado
                                ? 'bg-sky-500/20 border-sky-400/60 text-sky-300'
                                : 'bg-slate-900/80 border-slate-700/70 text-slate-500'
                            }`}
                          >
                            {hito.seleccionado && <Check className="w-4 h-4" strokeWidth={2} />}
                          </button>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {esMarcador ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
                                  <Flag className="w-3 h-3" strokeWidth={1.75} />
                                  <span>Hito</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/15 text-sky-300 border border-sky-500/30 font-mono tabular-nums">
                                  WP · {pesoEfectivo}%
                                </span>
                              )}
                              <span className="text-xs font-bold text-slate-100 break-words">
                                {hito.nombre_elemento}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* EDICIÓN RÁPIDA DE PRESUPUESTO Y FECHA LÍMITE */}
                        <div className="flex flex-wrap items-center gap-2 pl-11 sm:pl-0 shrink-0">
                          {!esMarcador && (
                            <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0D1526] border border-slate-800/60 text-[11px] font-mono tabular-nums text-slate-300">
                              <span className="text-slate-500">{simbolo}</span>
                              <input
                                type="number"
                                min={0}
                                step="any"
                                value={hito.presupuesto_asignado}
                                onKeyDown={(e) => {
                                  if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                                }}
                                onChange={(e) => {
                                  const parsed = Number(e.target.value);
                                  actualizarCampoHito(
                                    hito.id_temp,
                                    'presupuesto_asignado',
                                    Number.isFinite(parsed) ? Math.max(0, parsed) : 0
                                  );
                                }}
                                aria-label={`Presupuesto para ${hito.nombre_elemento}`}
                                className="w-20 bg-transparent text-right text-slate-100 focus:outline-none"
                              />
                            </label>
                          )}

                          <label className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#0D1526] border border-slate-800/60 text-[11px] font-mono tabular-nums text-slate-300">
                            <Calendar className="w-3 h-3 text-slate-500 shrink-0" strokeWidth={1.75} />
                            <input
                              type="date"
                              value={hito.fecha_limite}
                              onChange={(e) =>
                                actualizarCampoHito(hito.id_temp, 'fecha_limite', e.target.value)
                              }
                              aria-label={`Fecha límite para ${hito.nombre_elemento}`}
                              className="bg-transparent text-slate-100 focus:outline-none [color-scheme:dark]"
                            />
                          </label>
                        </div>
                      </div>

                      {/* TAREAS ANIDADAS DEL PAQUETE DE TRABAJO */}
                      {tareasHijas.length > 0 && (
                        <div className="pl-5 sm:pl-11 space-y-1.5 pt-1">
                          {tareasHijas.map((tarea) => {
                            const badgePrio = ETIQUETA_PRIORIDAD[tarea.prioridad_eisenhower];
                            const habilitada = hito.seleccionado && tarea.seleccionado;
                            return (
                              <div
                                key={tarea.id_temp}
                                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 border border-slate-800/40 bg-[#0D1526]/70 ${
                                  habilitada ? 'opacity-100' : 'opacity-45'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    disabled={!hito.seleccionado}
                                    onClick={() => toggleTarea(tarea.id_temp)}
                                    aria-pressed={habilitada}
                                    aria-label={`Incluir tarea ${tarea.nombre_tarea}`}
                                    className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed ${
                                      habilitada
                                        ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                                        : 'bg-slate-900/70 border-slate-700/60 text-slate-500'
                                    }`}
                                  >
                                    {habilitada && <Check className="w-3.5 h-3.5" strokeWidth={2} />}
                                  </button>
                                  <ListTodo
                                    className="w-3.5 h-3.5 text-slate-500 shrink-0 hidden sm:block"
                                    strokeWidth={1.75}
                                  />
                                  <span className="text-[11px] text-slate-200 truncate">
                                    {tarea.nombre_tarea}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums text-[10px]">
                                  <span
                                    className={`px-1.5 py-0.5 rounded border font-bold ${badgePrio.clase}`}
                                  >
                                    {badgePrio.texto}
                                  </span>
                                  <span className="text-slate-400">{tarea.horas_estimadas}h</span>
                                  <span className="text-slate-500 hidden sm:inline">
                                    {tarea.fecha_programada}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* GASTOS ESTIMADOS OPCIONALES */}
        {propuesta.gastos_estimados && propuesta.gastos_estimados.length > 0 && (
          <div className="rounded-xl bg-[#040711]/90 border border-slate-800/50 overflow-hidden">
            <div className="px-3 py-2 border-b border-slate-800/40 bg-[#0A101D]/70 flex items-center gap-2">
              <Receipt className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
              <span className="text-[11px] font-bold text-slate-200">
                Partidas de Presupuesto Sugeridas ({resumenSeleccion.gastos})
              </span>
            </div>
            <div className="divide-y divide-slate-800/40 p-2 space-y-1">
              {propuesta.gastos_estimados.map((gasto) => (
                <div
                  key={gasto.id_temp}
                  className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg ${
                    gasto.seleccionado ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleGasto(gasto.id_temp)}
                      aria-pressed={gasto.seleccionado}
                      aria-label={`Incluir gasto ${gasto.concepto}`}
                      className={`min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        gasto.seleccionado
                          ? 'bg-sky-500/15 border-sky-400/50 text-sky-300'
                          : 'bg-slate-900/70 border-slate-700/60 text-slate-500'
                      }`}
                    >
                      {gasto.seleccionado && <Check className="w-3.5 h-3.5" strokeWidth={2} />}
                    </button>
                    <div className="min-w-0">
                      <p className="text-[11px] text-slate-200 truncate">{gasto.concepto}</p>
                      <p className="text-[10px] text-slate-500 truncate">{gasto.categoria}</p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums font-bold text-slate-200 shrink-0">
                    {simbolo} {gasto.monto.toLocaleString('es-PE', { maximumFractionDigits: 2 })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* REFINAMIENTO RÁPIDO Y ACCIONES PRINCIPALES */}
        <div className="pt-2 border-t border-slate-800/60 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={instruccionRefinamiento}
              onChange={(e) => setInstruccionRefinamiento(e.target.value)}
              placeholder="Ej. Detalla más la fase 2 o reduce a 4 semanas"
              className="flex-1 min-h-[44px] rounded-xl bg-[#040711] border border-slate-800/60 px-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60"
            />
            <button
              type="button"
              disabled={cargandoRefinamiento}
              onClick={() => onRefinar(instruccionRefinamiento.trim())}
              className="min-h-[44px] px-4 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/60 text-slate-200 font-bold text-xs inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-sky-400 ${cargandoRefinamiento ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              <span>Regenerar / Refinar</span>
            </button>
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              onClick={onDescartar}
              className="min-h-[44px] px-4 rounded-xl bg-transparent hover:bg-slate-800/50 border border-slate-800/60 text-slate-400 hover:text-slate-200 font-bold text-xs transition-colors cursor-pointer"
            >
              Descartar
            </button>
            <button
              type="button"
              id="btn-aplicar-plan-arquitecto-ia"
              disabled={resumenSeleccion.wps === 0 || cargandoRefinamiento}
              onClick={handleAplicar}
              className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-extrabold text-xs inline-flex items-center justify-center gap-2 shadow-md shadow-sky-950/50 transition-colors cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" strokeWidth={1.75} />
              <span>Aplicar Plan al Proyecto</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
