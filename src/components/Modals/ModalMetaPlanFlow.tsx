import React, { useState, useEffect, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import {
  Target,
  X,
  Plus,
  Trash2,
  Calendar,
  Layers,
  Activity,
  Flame,
  ArrowRight,
  ArrowLeft,
  Save,
  CheckSquare,
  FolderKanban
} from 'lucide-react';
import {
  CATEGORIAS_VIDA_MAP,
  type ActividadPersonal,
  type CategoriaVida,
  type MetaPlanRecord,
  type ModoComputoVinculo,
  type ProyectoRecord,
  type TipoEnfoqueMeta,
  type TipoMeta
} from '../../types';

const EMPTY_ACTIVIDADES_META_FLOW: ActividadPersonal[] = [];
const EMPTY_PROYECTOS_META_FLOW: ProyectoRecord[] = [];
import { guardarMetaPlanLocal, resolverEnfoqueMeta } from '../../services/metasService';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';

interface ModalMetaPlanFlowProps {
  isOpen: boolean;
  onClose: () => void;
  metaParaEditar?: MetaPlanRecord | null;
  onGuardado?: () => void;
}

interface HitoLocalState {
  id?: string;
  codigo_legado?: string;
  titulo_hito: string;
  orden_secuencia: number;
  fecha_objetivo?: string;
  peso_relativo: number;
  completado: boolean;
}

interface VinculoLocalState {
  id?: string;
  habito_id: string;
  modo_computo: ModoComputoVinculo;
  factor_conversion: number;
  peso_contribucion_pct: number;
  meta_volumen_esperada: number;
}

export const ModalMetaPlanFlow: React.FC<ModalMetaPlanFlowProps> = ({
  isOpen,
  onClose,
  metaParaEditar,
  onGuardado
}) => {
  useBodyScrollLock(isOpen);

  const [tabActiva, setTabActiva] = useState<'datos' | 'hitos' | 'habitos'>('datos');

  // Estado del Formulario - Tab 1: Datos
  const [nombreMeta, setNombreMeta] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [categoriaVida, setCategoriaVida] = useState<CategoriaVida>('DESARROLLO_ESTUDIO');
  const [tipoMeta, setTipoMeta] = useState<TipoMeta>('CUANTITATIVA');
  const [tipoEnfoque, setTipoEnfoque] = useState<TipoEnfoqueMeta>('META_FINITA');
  const [unidadMedida, setUnidadMedida] = useState('unidades');
  const [metaObjetivoTotal, setMetaObjetivoTotal] = useState<number>(100);
  const [valorAcumuladoActual, setValorAcumuladoActual] = useState<number>(0);
  const [nivelRescateMinimo, setNivelRescateMinimo] = useState<number>(20);
  const [pesoHitosPct, setPesoHitosPct] = useState<number>(50);
  const [pesoHabitosPct, setPesoHabitosPct] = useState<number>(50);
  const [fechaInicio, setFechaInicio] = useState(() => formatFechaIsoLocal(new Date()));
  const [fechaFin, setFechaFin] = useState('');
  const [estado, setEstado] = useState('02_En_Progreso');
  const [proyectoId, setProyectoId] = useState('');

  // Estado de Hitos - Tab 2
  const [hitos, setHitos] = useState<HitoLocalState[]>([]);
  const [nuevoHitoTitulo, setNuevoHitoTitulo] = useState('');
  const [nuevoHitoFecha, setNuevoHitoFecha] = useState('');
  const [nuevoHitoPeso, setNuevoHitoPeso] = useState<number>(1.0);

  // Estado de Vínculos de Hábitos - Tab 3
  const [vinculos, setVinculos] = useState<VinculoLocalState[]>([]);
  const [habitoSeleccionadoId, setHabitoSeleccionadoId] = useState('');
  const [modoComputoSel, setModoComputoSel] = useState<ModoComputoVinculo>('VOLUMEN_DIRECTO');
  const [factorConvSel, setFactorConvSel] = useState<number>(1.0);
  const [metaVolumenSel, setMetaVolumenSel] = useState<number>(50);
  const [pesoContribSel, setPesoContribSel] = useState<number>(100);

  // Hábitos y Proyectos consolidados en 1 único useLiveQuery con bypass cuando está cerrado
  const catalogosMetaLive = useLiveQuery(
    async () => {
      if (!isOpen) return null;
      const [actsArr, proysArr] = await Promise.all([
        db.actividades_personales.toArray(),
        db.proyectos.toArray()
      ]);
      return {
        actsArr,
        proysArr: proysArr.filter((p) => p.estado_proyecto !== '05_Archivado')
      };
    },
    [isOpen]
  );
  const actividadesDisponibles = catalogosMetaLive?.actsArr ?? EMPTY_ACTIVIDADES_META_FLOW;
  const proyectosDisponibles = catalogosMetaLive?.proysArr ?? EMPTY_PROYECTOS_META_FLOW;

  // Cargar datos si se recibe metaParaEditar (con guarda cancelled anti-stale)
  useEffect(() => {
    let cancelled = false;
    if (metaParaEditar) {
      setNombreMeta(metaParaEditar.nombre_meta || '');
      setDescripcion(metaParaEditar.descripcion || '');
      setCategoriaVida(metaParaEditar.categoria_vida || 'DESARROLLO_ESTUDIO');
      const tipoValido: TipoMeta =
        metaParaEditar.tipo_meta === 'CUALITATIVA' || metaParaEditar.tipo_meta === 'PROYECTO_ASOCIADO'
          ? metaParaEditar.tipo_meta
          : 'CUANTITATIVA';
      setTipoMeta(tipoValido);
      setTipoEnfoque(resolverEnfoqueMeta(metaParaEditar));
      setUnidadMedida(metaParaEditar.unidad_medida || 'unidades');
      setMetaObjetivoTotal(metaParaEditar.meta_objetivo_total || 0);
      setValorAcumuladoActual(metaParaEditar.valor_acumulado_actual || 0);
      setNivelRescateMinimo(metaParaEditar.nivel_rescate_minimo || 0);
      setPesoHitosPct(metaParaEditar.peso_hitos_pct ?? 50);
      setPesoHabitosPct(metaParaEditar.peso_habitos_pct ?? 50);
      setFechaInicio(metaParaEditar.fecha_inicio || formatFechaIsoLocal(new Date()));
      setFechaFin(metaParaEditar.fecha_fin || '');
      setEstado(metaParaEditar.estado || '02_En_Progreso');
      setProyectoId(metaParaEditar.proyecto_id || '');

      // Cargar hitos y vínculos existentes
      db.planes_accion_hitos
        .where('meta_id')
        .equals(metaParaEditar.id)
        .toArray()
        .then((items) => {
          if (cancelled) return;
          setHitos(
            items.map((h) => ({
              id: h.id,
              codigo_legado: h.codigo_legado,
              titulo_hito: h.titulo_hito,
              orden_secuencia: h.orden_secuencia,
              fecha_objetivo: h.fecha_objetivo,
              peso_relativo: h.peso_relativo,
              completado: h.completado
            }))
          );
        });

      db.habitos_metas_vinculos
        .where('meta_id')
        .equals(metaParaEditar.id)
        .toArray()
        .then((items) => {
          if (cancelled) return;
          setVinculos(
            items.map((v) => ({
              id: v.id,
              habito_id: v.habito_id,
              modo_computo: v.modo_computo as ModoComputoVinculo,
              factor_conversion: v.factor_conversion,
              peso_contribucion_pct: v.peso_contribucion_pct,
              meta_volumen_esperada: v.meta_volumen_esperada
            }))
          );
        });
    } else {
      // Valores por defecto para nueva meta
      setNombreMeta('');
      setDescripcion('');
      setCategoriaVida('DESARROLLO_ESTUDIO');
      setTipoMeta('CUANTITATIVA');
      setTipoEnfoque('META_FINITA');
      setUnidadMedida('unidades');
      setMetaObjetivoTotal(100);
      setValorAcumuladoActual(0);
      setNivelRescateMinimo(20);
      setPesoHitosPct(50);
      setPesoHabitosPct(50);
      setFechaInicio(formatFechaIsoLocal(new Date()));
      setFechaFin('');
      setEstado('02_En_Progreso');
      setProyectoId('');
      setHitos([]);
      setVinculos([]);
    }
    setTabActiva('datos');
    return () => {
      cancelled = true;
    };
  }, [metaParaEditar, isOpen]);

  // Manejo de teclado Escape respetando gobernanza LIFO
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

  // Acciones en Hitos
  const handleAgregarHito = () => {
    if (!nuevoHitoTitulo.trim()) return;
    const nuevo: HitoLocalState = {
      titulo_hito: nuevoHitoTitulo.trim(),
      orden_secuencia: hitos.length + 1,
      fecha_objetivo: nuevoHitoFecha || undefined,
      peso_relativo: nuevoHitoPeso > 0 ? nuevoHitoPeso : 1.0,
      completado: false
    };
    setHitos([...hitos, nuevo]);
    setNuevoHitoTitulo('');
    setNuevoHitoFecha('');
    setNuevoHitoPeso(1.0);
  };

  const handleEliminarHito = (index: number) => {
    setHitos(hitos.filter((_, i) => i !== index));
  };

  const handleToggleHitoCheck = (index: number) => {
    setHitos(
      hitos.map((h, i) => (i === index ? { ...h, completado: !h.completado } : h))
    );
  };

  // Acciones en Vínculos de Hábitos
  const handleAgregarVinculo = () => {
    if (!habitoSeleccionadoId) return;
    // Evitar duplicados
    if (vinculos.some((v) => v.habito_id === habitoSeleccionadoId)) {
      mostrarToastCobalt('Este hábito ya se encuentra vinculado a la meta', 'warning');
      return;
    }

    const nuevoV: VinculoLocalState = {
      habito_id: habitoSeleccionadoId,
      modo_computo: modoComputoSel,
      factor_conversion: factorConvSel > 0 ? factorConvSel : 1.0,
      peso_contribucion_pct: pesoContribSel > 0 ? pesoContribSel : 100,
      meta_volumen_esperada: metaVolumenSel > 0 ? metaVolumenSel : 0
    };
    setVinculos([...vinculos, nuevoV]);
    setHabitoSeleccionadoId('');
  };

  const handleEliminarVinculo = (index: number) => {
    setVinculos(vinculos.filter((_, i) => i !== index));
  };

  const [isSaving, setIsSaving] = useState(false);
  const submitLockRef = useRef(false);

  // Guardado Final Atómico con lock síncrono
  const handleGuardar = async () => {
    if (!nombreMeta.trim()) {
      mostrarToastCobalt('Por favor asigna un título descriptivo a la meta.', 'warning');
      setTabActiva('datos');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSaving(true);

    try {
      await guardarMetaPlanLocal(
        {
          id: metaParaEditar?.id,
          codigo_legado: metaParaEditar?.codigo_legado,
          nombre_meta: nombreMeta.trim(),
          descripcion: descripcion.trim(),
          categoria_vida: categoriaVida,
          tipo_meta: tipoMeta,
          tipo_enfoque: tipoEnfoque,
          unidad_medida: unidadMedida.trim() || 'unidades',
          meta_objetivo_total: Number.isFinite(metaObjetivoTotal) ? metaObjetivoTotal : 0,
          valor_acumulado_actual: valorAcumuladoActual,
          nivel_rescate_minimo: nivelRescateMinimo,
          peso_hitos_pct: pesoHitosPct,
          peso_habitos_pct: pesoHabitosPct,
          fecha_inicio: fechaInicio,
          fecha_fin: fechaFin || undefined,
          estado: estado,
          proyecto_id: proyectoId || null
        },
        hitos,
        vinculos
      );

      mostrarToastCobalt(metaParaEditar ? 'Meta actualizada con éxito' : 'Nueva Meta & Plan creados', 'success');

      if (onGuardado) onGuardado();
      onClose();
    } catch (error) {
      console.error('Error al guardar meta:', import.meta.env.DEV ? error : (error instanceof Error ? error.message : 'Error interno'));
      mostrarToastCobalt('No se pudo guardar la meta en Dexie Local-First.', 'error');
    } finally {
      submitLockRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={isOpen}
      onClose={onClose}
      id="modal-meta-plan-backdrop"
      cardId="modal-meta-plan-container"
      ariaLabel="Meta y Plan de Accion"
      backdropClassName="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm"
      cardClassName="w-full max-w-3xl max-h-[92dvh] rounded-t-3xl sm:rounded-2xl bg-[#0D1526] border-t sm:border border-slate-700/60 shadow-cobalt-3 overflow-hidden flex flex-col text-slate-100"
      cardStyle={{
        boxShadow: '0 20px 40px -10px rgba(2, 6, 23, 0.9), 0 10px 20px -5px rgba(30, 58, 138, 0.25)'
      }}
    >
        {/* CABECERA MODAL BENTO */}
        <div className="px-5 py-4 border-b border-slate-800/70 flex items-center justify-between shrink-0 bg-[#090E1A]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-500/10 border border-teal-500/30 flex items-center justify-center text-teal-400">
              <Target className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                <span>{metaParaEditar ? 'Editar Meta & Plan' : 'Configurador de Meta & Plan Estratégico'}</span>
                {metaParaEditar && (
                  <span className="text-[10px] font-mono font-normal px-2 py-0.5 rounded-full bg-slate-800 text-teal-400 border border-slate-700">
                    {metaParaEditar.codigo_legado}
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-400 font-medium">
                Despliegue bimodal: Hitos de ejecución + Hábitos motores continuos
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-8 sm:h-8 p-2 sm:p-0 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/60 flex items-center justify-center transition-colors cursor-pointer"
            title="Cerrar modal (Esc)"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* SELECTOR DE PESTAÑAS (COBALT TABS) */}
        <div className="px-5 py-2.5 bg-[#0A101D] border-b border-slate-800/60 flex items-center justify-between gap-2 overflow-x-auto shrink-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTabActiva('datos')}
              className={`px-3 py-1.5 rounded-xl transition flex items-center gap-2 cursor-pointer ${
                tabActiva === 'datos'
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <Target className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>1. Datos & Alcance</span>
            </button>

            <button
              type="button"
              onClick={() => setTabActiva('hitos')}
              className={`px-3 py-1.5 rounded-xl transition flex items-center gap-2 cursor-pointer ${
                tabActiva === 'hitos'
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>2. Hitos del Plan ({hitos.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setTabActiva('habitos')}
              className={`px-3 py-1.5 rounded-xl transition flex items-center gap-2 cursor-pointer ${
                tabActiva === 'habitos'
                  ? 'bg-teal-500/20 text-teal-300 border border-teal-500/40 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
              }`}
            >
              <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>3. Hábitos Motores ({vinculos.length})</span>
            </button>
          </div>

          <div className="text-[11px] font-mono text-slate-400 hidden sm:block">
            Bimodal: <span className="text-teal-400 font-bold">{pesoHitosPct}%</span> hitos /{' '}
            <span className="text-emerald-400 font-bold">{pesoHabitosPct}%</span> hábitos
          </div>
        </div>

        {/* CONTENIDO DEL CUERPO CON SCROLL */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 scrollbar-thin scrollbar-thumb-slate-800">
          {/* TAB 1: DATOS GENERALES */}
          {tabActiva === 'datos' && (
            <div className="space-y-4 transform-gpu transition-opacity duration-150">
              {/* Selector Dual de Enfoque (META_FINITA vs PLAN_PROGRESIVO) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Enfoque Estratégico
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    id="btn-enfoque-meta-finita"
                    onClick={() => setTipoEnfoque('META_FINITA')}
                    className={`min-h-[44px] p-3 rounded-xl border text-left transition flex items-start gap-2.5 cursor-pointer ${
                      tipoEnfoque === 'META_FINITA'
                        ? 'bg-sky-950/40 border-sky-500/60 text-sky-200 ring-1 ring-sky-500/30'
                        : 'bg-slate-900/40 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <Target className="w-4 h-4 mt-0.5 shrink-0 text-sky-400" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-white">Meta Finita</span>
                      <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                        Resultado medible con valor objetivo y fecha límite.
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    id="btn-enfoque-plan-progresivo"
                    onClick={() => setTipoEnfoque('PLAN_PROGRESIVO')}
                    className={`min-h-[44px] p-3 rounded-xl border text-left transition flex items-start gap-2.5 cursor-pointer ${
                      tipoEnfoque === 'PLAN_PROGRESIVO'
                        ? 'bg-indigo-950/40 border-indigo-500/60 text-indigo-200 ring-1 ring-indigo-500/30'
                        : 'bg-slate-900/40 border-slate-800/80 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                    }`}
                  >
                    <Layers className="w-4 h-4 mt-0.5 shrink-0 text-indigo-400" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <span className="block text-xs font-bold text-white">Plan Progresivo</span>
                      <span className="block text-[11px] text-slate-400 leading-snug mt-0.5">
                        Sistema continuo por niveles/hitos y hábitos motores, sin techo obligatorio.
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Título de la Meta */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Nombre de la Meta / Objetivo <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={nombreMeta}
                  onChange={(e) => setNombreMeta(e.target.value)}
                  placeholder="Ej: Correr Media Maratón (21 km), Aprender Alemán B1..."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700/80 text-base sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition"
                  autoFocus
                />
              </div>

              {/* Selector de Categoría de Vida (6 Pilares) */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1.5">
                  Categoría de Vida / Pilar
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(CATEGORIAS_VIDA_MAP) as CategoriaVida[]).map((catKey) => {
                    const cfg = CATEGORIAS_VIDA_MAP[catKey];
                    const seleccionada = categoriaVida === catKey;
                    return (
                      <button
                        key={catKey}
                        type="button"
                        onClick={() => setCategoriaVida(catKey)}
                        className={`p-2 rounded-xl border text-left transition flex items-center gap-2 cursor-pointer ${
                          seleccionada
                            ? `${cfg.badgeClase} border-teal-500/70 shadow-xs ring-1 ring-teal-500/40`
                            : 'bg-slate-900/40 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                        }`}
                      >
                        <span className="text-xs font-bold truncate">{cfg.nombre}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Selector Opcional: Proyecto Ejecutor Vinculado (UUID) */}
              <div>
                <label
                  htmlFor="select-meta-proyecto-vinculado"
                  className="text-xs font-bold text-slate-300 mb-1 flex items-center gap-1.5"
                >
                  <FolderKanban className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                  <span>Proyecto ejecutor vinculado (opcional)</span>
                </label>
                <select
                  id="select-meta-proyecto-vinculado"
                  value={proyectoId}
                  onChange={(e) => setProyectoId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-900/80 border border-slate-700 text-xs text-white focus:outline-none focus:border-sky-500"
                >
                  <option value="">Sin proyecto vinculado</option>
                  {(proyectosDisponibles || []).map((proy) => (
                    <option key={proy.id} value={proy.id}>
                      {proy.codigo_legado ? `${proy.codigo_legado} · ` : ''}
                      {proy.nombre_proyecto}
                    </option>
                  ))}
                </select>
              </div>

              {/* Descripción / Macro objetivo */}
              <div>
                <label className="block text-xs font-bold text-slate-300 mb-1">
                  Descripción / Contexto Estratégico
                </label>
                <textarea
                  rows={2}
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="¿Por qué es crucial esta meta? ¿Qué entregable o transformación persigue?"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-900/80 border border-slate-700/80 text-base sm:text-xs text-white placeholder-slate-500 focus:outline-none focus:border-teal-500 focus:ring-1 focus:ring-teal-500 transition resize-none"
                />
              </div>

              {/* Parámetros Cuantitativos */}
              <div className="p-3.5 rounded-xl bg-slate-900/50 border border-slate-800/80 space-y-3">
                <span className="text-xs font-bold text-teal-400 flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Métricas y Metas de Volumen</span>
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Unidad de Medida
                    </label>
                    <input
                      type="text"
                      value={unidadMedida}
                      onChange={(e) => setUnidadMedida(e.target.value)}
                      placeholder="km, páginas, horas..."
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      {tipoEnfoque === 'PLAN_PROGRESIVO' ? 'Acumulado Base / Techo (opcional)' : 'Meta Objetivo Total'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={metaObjetivoTotal}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setMetaObjetivoTotal(Number.isFinite(n) ? Math.max(0, n) : 0);
                      }}
                      placeholder={tipoEnfoque === 'PLAN_PROGRESIVO' ? '0 (sin techo)' : '100'}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono tabular-nums text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Nivel de Rescate Mínimo
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={nivelRescateMinimo}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setNivelRescateMinimo(Number.isFinite(n) ? Math.max(0, n) : 0);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono tabular-nums text-amber-400"
                    />
                  </div>
                </div>

                {/* Balance Bimodal Ponderado */}
                <div className="pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-bold text-slate-300">Ponderación de Progreso:</span>
                    <span className="font-mono text-[11px] text-teal-400">
                      Hitos: {pesoHitosPct}% | Hábitos: {pesoHabitosPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={pesoHitosPct}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPesoHitosPct(val);
                      setPesoHabitosPct(100 - val);
                    }}
                    className="w-full accent-teal-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Fechas de Cronograma y Estado */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <InputFechaCobalt
                    label="Fecha de Inicio"
                    value={fechaInicio}
                    onChange={setFechaInicio}
                    className="rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <InputFechaCobalt
                    label={tipoEnfoque === 'PLAN_PROGRESIVO' ? 'Fecha Límite (opcional)' : 'Fecha Límite / Cierre'}
                    value={fechaFin}
                    onChange={setFechaFin}
                    className="rounded-xl px-3 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 mb-1">Estado Operativo</label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-900/80 border border-slate-700 text-xs text-white"
                  >
                    <option value="01_Backlog">01 Backlog</option>
                    <option value="02_En_Progreso">02 En Progreso</option>
                    <option value="03_Completado">03 Completado</option>
                    <option value="04_En_Pausa">04 En Pausa</option>
                    <option value="05_Archivado">05 Archivado</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: HITOS DEL PLAN */}
          {tabActiva === 'hitos' && (
            <div className="space-y-4 transform-gpu transition-opacity duration-150">
              <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-xs text-slate-400">
                Los hitos representan etapas verificables y secuenciales para consolidar el plan.
              </div>

              {/* Formulario rápido para añadir hito */}
              <div className="p-3.5 rounded-xl bg-slate-900/40 border border-slate-800 flex flex-col sm:flex-row items-center gap-2.5">
                <input
                  type="text"
                  value={nuevoHitoTitulo}
                  onChange={(e) => setNuevoHitoTitulo(e.target.value)}
                  placeholder="Título del hito (ej: Completar fase de pre-entrenamiento 10K)"
                  className="flex-1 w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white placeholder-slate-500"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAgregarHito();
                    }
                  }}
                />
                <div className="w-full sm:w-44">
                  <InputFechaCobalt
                    value={nuevoHitoFecha}
                    onChange={setNuevoHitoFecha}
                    placeholder="Fecha objetivo"
                    className="px-2.5 py-1.5 rounded-lg text-xs"
                  />
                </div>
                <input
                  type="number"
                  min={0.1}
                  step={0.5}
                  value={nuevoHitoPeso}
                  onKeyDown={(e) => {
                    if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setNuevoHitoPeso(Number.isFinite(n) ? Math.min(999.99, Math.max(0.1, n)) : 1);
                  }}
                  className="w-full sm:w-20 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                  title="Peso relativo del hito (ej: 1.0)"
                />
                <button
                  type="button"
                  onClick={handleAgregarHito}
                  className="w-full sm:w-auto px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Añadir Hito</span>
                </button>
              </div>

              {/* Lista de Hitos Configurados */}
              {hitos.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  Aún no has agregado hitos. Registra al menos un hito clave para el plan.
                </div>
              ) : (
                <div className="space-y-2">
                  {hitos.map((h, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 hover:border-slate-700 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleToggleHitoCheck(idx)}
                          aria-label={h.completado ? `Desmarcar hito ${h.titulo_hito}` : `Completar hito ${h.titulo_hito}`}
                          className={`min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 sm:w-5 sm:h-5 rounded-md flex items-center justify-center transition cursor-pointer shrink-0 ${
                            h.completado
                              ? 'bg-emerald-500 text-white'
                              : 'bg-slate-800 border border-slate-700 text-slate-400 hover:border-teal-500'
                          }`}
                        >
                          <CheckSquare className="w-3.5 h-3.5" strokeWidth={2} />
                        </button>
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">#{idx + 1}</span>
                        <div className="min-w-0">
                          <p
                            className={`text-xs font-semibold truncate ${
                              h.completado ? 'line-through text-slate-500' : 'text-slate-200'
                            }`}
                          >
                            {h.titulo_hito}
                          </p>
                          <div className="flex items-center gap-2 text-[10px] text-slate-400 font-mono">
                            {h.fecha_objetivo && (
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-500" strokeWidth={1.75} />
                                {h.fecha_objetivo}
                              </span>
                            )}
                            <span>Peso: {h.peso_relativo}x</span>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleEliminarHito(idx)}
                        aria-label={`Eliminar hito ${h.titulo_hito}`}
                        className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-rose-400 p-1.5 transition cursor-pointer"
                        title="Eliminar hito"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: HÁBITOS MOTORES */}
          {tabActiva === 'habitos' && (
            <div className="space-y-4 transform-gpu transition-opacity duration-150">
              <div className="p-3 bg-slate-900/60 rounded-xl border border-slate-800 text-xs text-slate-400">
                Vincula hábitos existentes para que cada sesión o repetición sume automáticamente al avance de la meta.
              </div>

              {/* Formulario de vinculación */}
              <div className="p-3.5 rounded-xl bg-slate-900/40 border border-slate-800 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Seleccionar Hábito de Vida
                    </label>
                    <select
                      value={habitoSeleccionadoId}
                      onChange={(e) => setHabitoSeleccionadoId(e.target.value)}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    >
                      <option value="">-- Elige un hábito registrado --</option>
                      {(actividadesDisponibles || []).map((act) => (
                        <option key={act.id} value={act.id}>
                          {act.nombre_actividad} ({act.categoria_vida})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Modo de Cómputo
                    </label>
                    <select
                      value={modoComputoSel}
                      onChange={(e) => setModoComputoSel(e.target.value as ModoComputoVinculo)}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
                    >
                      <option value="VOLUMEN_DIRECTO">Volumen Directo (Suma Unidades)</option>
                      <option value="TASA_CONVERSION">Tasa de Conversión (Multiplicador)</option>
                      <option value="CHECK_BINARIO">Check Binario (Compleción Sí/No)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Factor Conversión
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={factorConvSel}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setFactorConvSel(Number.isFinite(n) ? Math.min(999.99, Math.max(0, n)) : 1);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Volumen Esperado
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={metaVolumenSel}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setMetaVolumenSel(Number.isFinite(n) ? Math.max(0, n) : 0);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Contribución %
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={pesoContribSel}
                      onKeyDown={(e) => {
                        if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                      }}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setPesoContribSel(Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-xs font-mono text-white"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleAgregarVinculo}
                  disabled={!habitoSeleccionadoId}
                  className="w-full px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Vincular Hábito Motor a la Meta</span>
                </button>
              </div>

              {/* Lista de vínculos */}
              {vinculos.length === 0 ? (
                <div className="py-8 text-center text-slate-500 text-xs">
                  Sin hábitos motores vinculados aún. Puedes conectar hábitos de lectura, running, estudio, etc.
                </div>
              ) : (
                <div className="space-y-2">
                  {vinculos.map((v, idx) => {
                    const habito = (actividadesDisponibles || []).find((a) => a.id === v.habito_id);
                    return (
                      <div
                        key={idx}
                        className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 flex items-center justify-between gap-3 hover:border-slate-700 transition"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center shrink-0">
                            <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">
                              {habito?.nombre_actividad || 'Hábito vinculado'}
                            </p>
                            <p className="text-[10px] text-slate-400 font-mono">
                              Modo: {v.modo_computo} | Factor: {v.factor_conversion}x | Peso: {v.peso_contribucion_pct}%
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleEliminarVinculo(idx)}
                          aria-label={`Desvincular hábito ${habito?.nombre_actividad || 'vinculado'}`}
                          className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-rose-400 p-1.5 transition cursor-pointer"
                          title="Desvincular hábito"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* PIE DEL MODAL DE ACCIONES */}
        <div className="sticky bottom-0 shrink-0 bg-[#0D1526]/95 backdrop-blur-md p-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800/80 flex items-center justify-between">
          <div>
            {tabActiva !== 'datos' ? (
              <button
                type="button"
                onClick={() => setTabActiva(tabActiva === 'habitos' ? 'hitos' : 'datos')}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>Anterior</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-xl text-slate-400 hover:text-white text-xs font-semibold transition cursor-pointer"
              >
                Cancelar
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {tabActiva !== 'habitos' ? (
              <button
                type="button"
                onClick={() => setTabActiva(tabActiva === 'datos' ? 'hitos' : 'habitos')}
                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-400 text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
              >
                <span>Siguiente</span>
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            ) : null}

            <button
              type="button"
              disabled={isSaving}
              onClick={handleGuardar}
              className="px-4 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-md shadow-teal-900/40 cursor-pointer disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>{isSaving ? 'Guardando...' : 'Guardar Meta & Plan'}</span>
            </button>
          </div>
        </div>
    </ModalMotionShell>
  );
};
