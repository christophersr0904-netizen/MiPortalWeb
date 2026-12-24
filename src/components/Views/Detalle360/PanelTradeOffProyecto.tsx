import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Scale,
  RotateCcw,
  Plus,
  Trash2,
  CheckCircle2,
  Check,
  AlertTriangle,
  Sparkles,
  History,
  Cpu,
  Building2,
  Briefcase,
  Coins,
  Eye
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, registrarTombstone } from '../../../db/db';
import { syncManager } from '../../../services/syncManager';
import { SelectIconicoCobalt, type OpcionSelectCobalt } from '../../UI/SelectIconicoCobalt';
import { generarCodigoCorrelativoSeguro } from '../../../utils/entityNormalizer';
import { generateSafeUUID } from '../../../utils/uuidGenerator';
import { formatFechaIsoLocal } from '../../../utils/timeFormatters';
import { mostrarToastCobalt } from '../../../utils/toastCobalt';
import {
  autoBalancearPesosTradeOff,
  calcularMatrizTradeOff
} from '../../../utils/revisionSemanalHelpers';
import type {
  DecisionTradeOffRecord,
  TradeOffCriterioItem,
  TradeOffOpcionItem
} from '../../../types';

interface PanelTradeOffProyectoProps {
  proyectoId: string;
  proyectoCodigo: string;
}

const OPCIONES_TIPO_DILEMA: OpcionSelectCobalt<string>[] = [
  { valor: 'Tecnología / Software', etiqueta: 'Tecnología / Software', icono: Cpu },
  { valor: 'Activo / Infraestructura', etiqueta: 'Activo / Infraestructura', icono: Building2 },
  { valor: 'Servicio Profesional / Contrato', etiqueta: 'Servicio Profesional / Contrato', icono: Briefcase },
  { valor: 'Inversión Patrimonial', etiqueta: 'Inversión Patrimonial', icono: Coins }
];

function crearPlantillaInicial(): {
  criterios: TradeOffCriterioItem[];
  opciones: TradeOffOpcionItem[];
} {
  const c1 = 'crit-costo';
  const c2 = 'crit-plazo';
  const c3 = 'crit-calidad';
  const c4 = 'crit-soporte';
  return {
    criterios: [
      { id: c1, nombre: 'Costo Total de Propiedad (TCO)', peso: 30 },
      { id: c2, nombre: 'Plazo de Entrega / Time-to-Market', peso: 25 },
      { id: c3, nombre: 'Calidad Técnica / Escalabilidad', peso: 25 },
      { id: c4, nombre: 'Garantía / Facilidad de Soporte', peso: 20 }
    ],
    opciones: [
      {
        id: 'opt-a',
        nombre: 'Opción A (Estándar)',
        puntajes: { [c1]: 4, [c2]: 3.5, [c3]: 4.5, [c4]: 4 }
      },
      {
        id: 'opt-b',
        nombre: 'Opción B (Alternativa)',
        puntajes: { [c1]: 3.5, [c2]: 4.5, [c3]: 4, [c4]: 4 }
      }
    ]
  };
}

export const PanelTradeOffProyecto: React.FC<PanelTradeOffProyectoProps> = ({
  proyectoId,
  proyectoCodigo
}) => {
  const inicial = useMemo(() => crearPlantillaInicial(), []);

  const [titulo, setTitulo] = useState('Evaluación de Proveedor / Arquitectura Clave');
  const [tipoDilema, setTipoDilema] = useState('Tecnología / Software');
  const [justificacion, setJustificacion] = useState('');
  const [criterios, setCriterios] = useState<TradeOffCriterioItem[]>(inicial.criterios);
  const [opciones, setOpciones] = useState<TradeOffOpcionItem[]>(inicial.opciones);
  const [guardando, setGuardando] = useState(false);

  const historialDecisiones = useLiveQuery(async () => {
    if (!db.decisiones_tradeoff) return [] as DecisionTradeOffRecord[];
    const rows = await db.decisiones_tradeoff
      .where('proyecto_id')
      .equals(proyectoId)
      .reverse()
      .sortBy('fecha_decision');
    return rows;
  }, [proyectoId]) ?? [];

  const evaluacion = useMemo(
    () => calcularMatrizTradeOff(criterios, opciones),
    [criterios, opciones]
  );

  // Operaciones inmutables sobre criterios
  const actualizarCriterio = (
    criterioId: string,
    campo: 'nombre' | 'peso',
    valor: string | number
  ) => {
    setCriterios((prev) =>
      prev.map((c) => {
        if (c.id !== criterioId) return c;
        if (campo === 'peso') {
          const num = Number(valor);
          return { ...c, peso: Number.isFinite(num) ? Math.max(0, Math.min(100, num)) : 0 };
        }
        return { ...c, nombre: String(valor) };
      })
    );
  };

  const agregarCriterio = () => {
    const nuevoId = `crit-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    setCriterios((prev) => [
      ...prev,
      { id: nuevoId, nombre: `Criterio ${prev.length + 1}`, peso: 0 }
    ]);
    setOpciones((prev) =>
      prev.map((op) => ({
        ...op,
        puntajes: { ...op.puntajes, [nuevoId]: 3 }
      }))
    );
  };

  const eliminarCriterio = (criterioId: string) => {
    if (criterios.length <= 1) {
      mostrarToastCobalt('Debe existir al menos 1 criterio de evaluación', 'error');
      return;
    }
    setCriterios((prev) => prev.filter((c) => c.id !== criterioId));
    setOpciones((prev) =>
      prev.map((op) => {
        const siguientesPuntajes: Record<string, number> = {};
        for (const [k, v] of Object.entries(op.puntajes)) {
          if (k !== criterioId) siguientesPuntajes[k] = v;
        }
        return { ...op, puntajes: siguientesPuntajes };
      })
    );
  };

  // Operaciones inmutables sobre opciones
  const actualizarNombreOpcion = (opcionId: string, nuevoNombre: string) => {
    setOpciones((prev) =>
      prev.map((op) => (op.id === opcionId ? { ...op, nombre: nuevoNombre } : op))
    );
  };

  const actualizarPuntaje = (opcionId: string, criterioId: string, rawVal: string) => {
    const num = parseFloat(rawVal);
    const acotado = Number.isFinite(num) ? Math.min(5, Math.max(0, num)) : 0;
    setOpciones((prev) =>
      prev.map((op) =>
        op.id === opcionId
          ? { ...op, puntajes: { ...op.puntajes, [criterioId]: acotado } }
          : op
      )
    );
  };

  const agregarOpcion = () => {
    const letra = String.fromCharCode(65 + opciones.length);
    const nuevoId = `opt-${Date.now()}-${opciones.length + 1}`;
    const puntajesIniciales: Record<string, number> = {};
    for (const c of criterios) {
      puntajesIniciales[c.id] = 3;
    }
    setOpciones((prev) => [
      ...prev,
      { id: nuevoId, nombre: `Opción ${letra}`, puntajes: puntajesIniciales }
    ]);
  };

  const eliminarOpcion = (opcionId: string) => {
    if (opciones.length <= 2) {
      mostrarToastCobalt('Se requieren al menos 2 alternativas para comparar', 'error');
      return;
    }
    setOpciones((prev) => prev.filter((op) => op.id !== opcionId));
  };

  const handleAutoBalancear = () => {
    setCriterios((prev) => autoBalancearPesosTradeOff(prev));
  };

  const handleRestablecer = () => {
    const fresh = crearPlantillaInicial();
    setCriterios(fresh.criterios);
    setOpciones(fresh.opciones);
    setJustificacion('');
  };

  const submitLockRef = useRef(false);
  const [confirmandoEliminarId, setConfirmandoEliminarId] = useState<string | null>(null);
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    };
  }, []);

  const solicitarConfirmacionEliminar = (id: string) => {
    setConfirmandoEliminarId(id);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      setConfirmandoEliminarId((prev) => (prev === id ? null : prev));
    }, 4000);
  };

  const handleGuardarDecision = async () => {
    if (!titulo.trim()) {
      mostrarToastCobalt('Ingresa un título para la decisión antes de guardar', 'error');
      return;
    }
    if (!evaluacion.esValido || !evaluacion.ganadora) {
      mostrarToastCobalt('La suma de pesos debe ser exactamente 100% para guardar', 'error');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;

    setGuardando(true);
    try {
      const nowIso = new Date().toISOString();
      const fechaHoy = formatFechaIsoLocal(new Date());
      const codigoLegado = await generarCodigoCorrelativoSeguro(
        db.decisiones_tradeoff,
        'DTO',
        3
      );

      const criteriosCopia = criterios.map((c) => ({ ...c }));
      const opcionesCopia = opciones.map((op) => ({
        ...op,
        puntajes: { ...op.puntajes }
      }));

      const matrizResumen: Record<string, unknown> = {
        puntajes_finales: evaluacion.resultadosPorOpcion,
        justificacion: justificacion.trim() || undefined
      };

      const record: DecisionTradeOffRecord = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        proyecto_id: proyectoId,
        titulo_decision: titulo.trim(),
        arquetipo_activo: tipoDilema,
        criterios_json: criteriosCopia,
        alternativas_json: opcionesCopia,
        opciones_json: opcionesCopia,
        matriz_evaluacion_json: matrizResumen,
        alternativa_recomendada: evaluacion.ganadora.nombre,
        opcion_ganadora: evaluacion.ganadora.nombre,
        score_ganador: evaluacion.ganadora.puntaje,
        puntaje_ganador: evaluacion.ganadora.puntaje,
        justificacion: justificacion.trim() || undefined,
        estado_decision: 'Aprobada',
        fecha_registro: nowIso,
        fecha_decision: fechaHoy,
        created_at: nowIso,
        updated_at: nowIso,
        sync_status: 'pending'
      };

      await db.decisiones_tradeoff.add(record);
      syncManager.syncPendingRecords().catch(() => {});

      mostrarToastCobalt(
        `Decisión guardada (${proyectoCodigo}): ${evaluacion.ganadora.nombre} (${evaluacion.ganadora.puntaje.toFixed(2)}/5.00)`,
        'success'
      );
      setJustificacion('');
    } catch (err) {
      console.error('[PanelTradeOffProyecto] Error al persistir decisión:', err);
      mostrarToastCobalt('No se pudo guardar la decisión en Dexie', 'error');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  const handleCargarDecision = (dec: DecisionTradeOffRecord) => {
    const crits = Array.isArray(dec.criterios_json) ? dec.criterios_json : [];
    const opts = Array.isArray(dec.alternativas_json) && dec.alternativas_json.length >= 2
      ? dec.alternativas_json
      : Array.isArray(dec.opciones_json)
        ? dec.opciones_json
        : [];
    if (crits.length === 0 || opts.length < 2) {
      mostrarToastCobalt('Esta decisión histórica no tiene matriz editable completa', 'error');
      return;
    }
    setTitulo(dec.titulo_decision || '');
    setTipoDilema(dec.arquetipo_activo || 'Tecnología / Software');
    setJustificacion(dec.justificacion || '');
    setCriterios(crits.map((c) => ({ ...c })));
    setOpciones(opts.map((op) => ({ ...op, puntajes: { ...(op.puntajes || {}) } })));
    mostrarToastCobalt(`Decisión "${dec.titulo_decision}" cargada para revisión`, 'info');
  };

  const handleEliminarDecision = async (dec: DecisionTradeOffRecord) => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    try {
      await registrarTombstone('decisiones_tradeoff', dec.id);
      await db.decisiones_tradeoff.delete(dec.id);
      syncManager.syncPendingRecords().catch(() => {});
      mostrarToastCobalt(`Decisión "${dec.titulo_decision}" eliminada`, 'info');
    } catch (err) {
      console.error('[PanelTradeOffProyecto] Error al eliminar decisión:', err);
      mostrarToastCobalt('Error al eliminar la decisión', 'error');
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <div className="space-y-6">
      {/* CABECERA MATRIZ TRADE-OFF */}
      <div className="portal-surface bg-[#0D1526] p-5 rounded-2xl border border-slate-800/40 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Scale className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
            <h2 className="text-base font-black text-slate-100">
              Matriz de Decisión Ponderada (Trade-Off Analysis)
            </h2>
            <span className="text-[10px] bg-sky-950/60 text-sky-300 font-bold px-2 py-0.5 rounded-full border border-sky-800/70">
              Persistente · {proyectoCodigo}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Evalúa alternativas con criterios ponderados (suma exacta 100%) y conserva el historial de decisiones clave del proyecto.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRestablecer}
          className="min-h-[40px] px-3 rounded-xl border border-slate-800/60 bg-[#040711]/70 hover:border-sky-500/40 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>Restablecer Plantilla</span>
        </button>
      </div>

      {/* EVALUADOR MULTICRITERIO INMUTABLE */}
      <div className="portal-surface bg-[#0D1526] p-5 sm:p-6 rounded-2xl space-y-5 border border-slate-800/40">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label
              htmlFor="tradeoff-titulo-decision"
              className="block text-xs font-semibold text-slate-300 mb-1"
            >
              Título de la Decisión / Dilema
            </label>
            <input
              id="tradeoff-titulo-decision"
              type="text"
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej. Selección de proveedor cloud o arquitectura base"
              className="w-full min-h-[40px] border border-slate-800/80 bg-[#040711] rounded-xl px-3 text-xs text-slate-100 outline-none focus:border-sky-500/60"
            />
          </div>
          <div>
            <SelectIconicoCobalt
              label="Tipo de Dilema"
              valor={tipoDilema}
              onChange={(val) => setTipoDilema(val)}
              opciones={OPCIONES_TIPO_DILEMA}
            />
          </div>
        </div>

        {/* ALTERNATIVAS DINÁMICAS */}
        <div className="space-y-2.5 pt-3 border-t border-slate-800/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Alternativas a Evaluar ({opciones.length})
            </span>
            <button
              type="button"
              onClick={agregarOpcion}
              className="min-h-[36px] px-3 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Añadir Opción</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {opciones.map((op, idx) => (
              <div
                key={op.id}
                className="flex items-center gap-1.5 bg-[#040711] border border-slate-800/70 rounded-xl px-2.5 py-1.5"
              >
                <span className="text-[10px] font-mono tabular-nums font-bold text-sky-400 shrink-0">
                  #{idx + 1}
                </span>
                <input
                  type="text"
                  value={op.nombre}
                  onChange={(e) => actualizarNombreOpcion(op.id, e.target.value)}
                  aria-label={`Nombre de opción ${idx + 1}`}
                  className="flex-1 min-w-0 bg-transparent text-xs text-slate-100 outline-none"
                />
                {opciones.length > 2 && (
                  <button
                    type="button"
                    onClick={() => eliminarOpcion(op.id)}
                    className="min-h-[32px] min-w-[32px] rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    title="Eliminar alternativa"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* TABLA DE CRITERIOS Y PUNTAJES */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Criterios de Ponderación
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-bold border ${
                  evaluacion.pesoTotal === 100
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                }`}
              >
                Suma: {evaluacion.pesoTotal}%
              </span>
              {evaluacion.pesoTotal !== 100 && (
                <button
                  type="button"
                  id="btn-autobalancear-tradeoff"
                  onClick={handleAutoBalancear}
                  className="min-h-[32px] px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" strokeWidth={1.75} />
                  <span>Auto-balancear 100%</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={agregarCriterio}
              className="min-h-[36px] px-3 rounded-lg bg-slate-800/70 hover:bg-slate-800 border border-slate-700/60 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
              <span>Añadir Criterio</span>
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800/70">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#080E1B] text-slate-300 border-b border-slate-800/70">
                <tr>
                  <th className="p-3 font-bold min-w-[200px]">Criterio</th>
                  <th className="p-3 font-bold text-center w-24">Peso (%)</th>
                  {opciones.map((op) => (
                    <th key={op.id} className="p-3 font-bold text-center min-w-[110px]">
                      <span className="truncate block max-w-[140px] mx-auto" title={op.nombre}>
                        {op.nombre || 'Opción'}
                      </span>
                    </th>
                  ))}
                  <th className="p-3 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 bg-[#040711]/70 font-mono tabular-nums">
                {criterios.map((c) => (
                  <tr key={c.id}>
                    <td className="p-2.5 font-sans">
                      <input
                        type="text"
                        value={c.nombre}
                        onChange={(e) => actualizarCriterio(c.id, 'nombre', e.target.value)}
                        className="w-full bg-transparent text-slate-200 font-medium focus:outline-none focus:border-b focus:border-sky-500/60"
                      />
                    </td>
                    <td className="p-2.5 text-center">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={c.peso}
                        onKeyDown={(e) => {
                          if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                        }}
                        onChange={(e) => actualizarCriterio(c.id, 'peso', e.target.value)}
                        aria-label={`Peso de ${c.nombre}`}
                        className="w-16 h-8 bg-[#0D1526] rounded-lg text-center text-xs font-mono tabular-nums font-bold text-slate-100 border border-slate-800/80 focus:border-sky-500/60 outline-none"
                      />
                    </td>
                    {opciones.map((op) => (
                      <td key={`${op.id}-${c.id}`} className="p-2.5 text-center">
                        <input
                          type="number"
                          min={0}
                          max={5}
                          step={0.5}
                          value={op.puntajes[c.id] ?? 0}
                          onKeyDown={(e) => {
                            if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                          }}
                          onChange={(e) => actualizarPuntaje(op.id, c.id, e.target.value)}
                          aria-label={`Puntaje ${op.nombre} en ${c.nombre}`}
                          className="w-16 h-8 bg-[#0D1526] rounded-lg text-center text-xs font-mono tabular-nums font-bold text-sky-300 border border-slate-800/80 focus:border-sky-500/60 outline-none"
                        />
                      </td>
                    ))}
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        disabled={criterios.length <= 1}
                        onClick={() => eliminarCriterio(c.id)}
                        className="min-h-[32px] min-w-[32px] rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30"
                        title="Eliminar criterio"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#080E1B] border-t border-slate-800/80 font-mono tabular-nums">
                <tr>
                  <td className="p-3 font-sans font-bold text-slate-300">Puntaje Ponderado</td>
                  <td className="p-3 text-center font-bold text-slate-300">
                    {evaluacion.pesoTotal}%
                  </td>
                  {evaluacion.resultadosPorOpcion.map((res) => {
                    const esGanadora = evaluacion.ganadora?.opcionId === res.opcionId;
                    return (
                      <td
                        key={res.opcionId}
                        className={`p-3 text-center font-bold ${
                          esGanadora ? 'text-emerald-400' : 'text-slate-300'
                        }`}
                      >
                        {res.puntaje.toFixed(2)} / 5.00
                      </td>
                    );
                  })}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* JUSTIFICACIÓN BREVE */}
        <div>
          <label
            htmlFor="tradeoff-justificacion"
            className="block text-xs font-semibold text-slate-300 mb-1"
          >
            Justificación / Contexto de la Decisión (opcional)
          </label>
          <textarea
            id="tradeoff-justificacion"
            rows={2}
            value={justificacion}
            onChange={(e) => setJustificacion(e.target.value)}
            placeholder="Resume por qué se adopta esta opción, supuestos clave o condiciones de reversibilidad..."
            className="w-full rounded-xl bg-[#040711] border border-slate-800/80 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500/60 resize-none"
          />
        </div>

        {/* BANNER DE GANADORA Y BOTÓN DE GUARDADO */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-800/60">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                evaluacion.esValido
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-400'
              }`}
            >
              {evaluacion.esValido ? (
                <CheckCircle2 className="w-5 h-5" strokeWidth={1.75} />
              ) : (
                <AlertTriangle className="w-5 h-5" strokeWidth={1.75} />
              )}
            </div>
            <div className="min-w-0">
              <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider block">
                {evaluacion.esValido
                  ? 'Alternativa Ganadora Recomendada'
                  : 'Ajusta los pesos para sumar exactamente 100%'}
              </span>
              {evaluacion.ganadora && (
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <b className="text-sm font-black text-slate-100 truncate">
                    {evaluacion.ganadora.nombre}
                  </b>
                  <span className="font-mono tabular-nums text-xs font-bold text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-800/70">
                    {evaluacion.ganadora.puntaje.toFixed(2)} / 5.00
                  </span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            id="btn-guardar-decision-tradeoff"
            disabled={!evaluacion.esValido || guardando}
            onClick={() => void handleGuardarDecision()}
            className="min-h-[44px] px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-extrabold inline-flex items-center gap-2 shadow-md shadow-sky-950/50 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Check className="w-4 h-4" strokeWidth={2} />
            <span>{guardando ? 'Guardando...' : 'Guardar Decisión'}</span>
          </button>
        </div>
      </div>

      {/* HISTORIAL REAL PERSISTIDO EN DEXIE */}
      <div className="portal-surface bg-[#0D1526] p-5 rounded-2xl space-y-3 border border-slate-800/40">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <History className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
            <span>Historial de Decisiones Persistidas</span>
          </h3>
          <span className="text-[11px] font-mono tabular-nums text-slate-400">
            {historialDecisiones.length} {historialDecisiones.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {historialDecisiones.length === 0 ? (
          <div className="p-4 text-center text-slate-500 bg-[#040711]/70 border border-slate-800/50 rounded-xl text-xs">
            Aún no se han guardado decisiones Trade-Off para este proyecto.
          </div>
        ) : (
          <div className="space-y-2">
            {historialDecisiones.map((dec) => {
              const ganadoraTxt = dec.opcion_ganadora || dec.alternativa_recomendada || 'Sin ganadora';
              const puntajeVal = dec.puntaje_ganador ?? dec.score_ganador ?? 0;
              return (
                <div
                  key={dec.id}
                  className="p-3.5 rounded-xl bg-[#040711]/80 border border-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono tabular-nums text-[10px] font-bold text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/30">
                        {dec.codigo_legado}
                      </span>
                      <span className="font-bold text-slate-100 break-words">
                        {dec.titulo_decision}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {dec.fecha_decision} · {dec.arquetipo_activo || 'Decisión Estratégica'}
                    </div>
                    {dec.justificacion && (
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {dec.justificacion}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono tabular-nums font-bold text-emerald-400 bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-800/70">
                      {ganadoraTxt} ({Number(puntajeVal).toFixed(2)}/5.00)
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCargarDecision(dec)}
                      aria-label={`Cargar decisión ${dec.titulo_decision} en el evaluador`}
                      className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-800 bg-[#0D1526] text-slate-300 hover:text-sky-300 hover:border-sky-500/40 inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                      title="Cargar esta decisión en el evaluador"
                    >
                      <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                    {confirmandoEliminarId === dec.id ? (
                      <div className="inline-flex items-center gap-1 bg-rose-950/50 border border-rose-500/40 rounded-lg px-2 py-0.5">
                        <span className="text-[10px] font-bold text-rose-200">¿Eliminar?</span>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmandoEliminarId(null);
                            void handleEliminarDecision(dec);
                          }}
                          className="min-h-[32px] px-2 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmandoEliminarId(null)}
                          className="min-h-[32px] px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => solicitarConfirmacionEliminar(dec.id)}
                        aria-label={`Eliminar decisión ${dec.titulo_decision}`}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-400 hover:text-rose-300 hover:border-rose-500/40 inline-flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
                        title="Eliminar decisión"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
