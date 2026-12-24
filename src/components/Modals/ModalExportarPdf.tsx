/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalExportarPdf.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-PORTAFOLIO-06 (Fase 5 — Reporte Ejecutivo PDF Real y @media print)
 * DESCRIPCIÓN: Modal de compilación ejecutiva real desde Dexie (KPIs EVM, Balance Neto,
 *              WBS/Hitos, Riesgos Activos y Decisiones Trade-Off) con plantilla
 *              imprimible `.print-report-sheet` limpia y cero coerciones `any`.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  X,
  FileText,
  CheckCircle2,
  Printer,
  Layers,
  DollarSign,
  TrendingUp,
  RotateCw,
  FolderKanban,
  ShieldAlert,
  Scale,
  Wallet
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import { SelectIconicoCobalt, type OpcionSelectCobalt } from '../UI/SelectIconicoCobalt';
import { normalizarMonedaProyecto, obtenerSimboloMoneda } from '../../utils/monedaHelpers';
import {
  esIngresoDeProyecto,
  resumirIngresosProyecto,
  calcularRentabilidadProyecto
} from '../../utils/finanzasProyectoHelpers';
import { calcularSeveridadRiesgo } from '../../utils/revisionSemanalHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import type {
  DecisionTradeOffRecord,
  GastoRecord,
  HitoWbsRecord,
  IngresoRecord,
  ProyectoRecord,
  RiesgoProyectoRecord,
  TareaRecord
} from '../../types';

type TabFiltroPdf = 'activos' | 'planificados' | 'cerrados' | 'todos';

interface ModalExportarPdfProps {
  isOpen?: boolean;
  abierto?: boolean;
  onClose?: () => void;
  onCerrar?: () => void;
  proyectoIdSeleccionado?: string | null;
}

interface ResumenProyectoCompilado {
  proyecto: ProyectoRecord;
  simbolo: string;
  avancePct: number;
  bac: number;
  ac: number;
  balanceNeto: number;
  tieneIngresos: boolean;
  hitos: HitoWbsRecord[];
  hitosOmitidos: number;
  riesgosActivos: RiesgoProyectoRecord[];
  decisiones: DecisionTradeOffRecord[];
  decisionesOmitidas: number;
}

interface ReporteCompiladoData {
  fechaGeneracion: string;
  esGlobal: boolean;
  items: ResumenProyectoCompilado[];
}

function esProyectoActivoEstado(estadoRaw: string): boolean {
  const e = estadoRaw.trim().toLowerCase();
  return (
    e === '03_en_ejecucion' ||
    e === '03_en_curso' ||
    e.includes('ejecucion') ||
    e.includes('curso') ||
    e.includes('activo')
  );
}

function esProyectoPlanificadoEstado(estadoRaw: string): boolean {
  const e = estadoRaw.trim().toLowerCase();
  return (
    e === '01_ideacion' ||
    e === '01_backlog' ||
    e === '01_iniciacion' ||
    e === '02_planificado' ||
    e === '02_planificacion' ||
    e === '04_en_pausa' ||
    e.includes('ideacion') ||
    e.includes('backlog') ||
    e.includes('iniciacion') ||
    e.includes('planif') ||
    e.includes('pausa')
  );
}

function esProyectoCerradoEstado(estadoRaw: string): boolean {
  const e = estadoRaw.trim().toLowerCase();
  return (
    e === '05_cerrado' ||
    e === '05_completado' ||
    e === '06_cerrado' ||
    e === '06_completado' ||
    e === '04_cerrado' ||
    e.includes('cerrado') ||
    e.includes('completad') ||
    e.includes('cancel')
  );
}

function calcularAcProyecto(
  proyecto: ProyectoRecord,
  gastos: GastoRecord[],
  hitos: HitoWbsRecord[],
  tareas: TareaRecord[]
): number {
  const clavesProy = new Set(
    [proyecto.id, proyecto.codigo_legado].filter(Boolean).map((v) => String(v).toUpperCase())
  );
  const clavesHitos = new Set(
    hitos.flatMap((h) => [h.id, h.codigo_legado]).filter(Boolean).map((v) => String(v).toUpperCase())
  );
  const clavesTareas = new Set(
    tareas.flatMap((t) => [t.id, t.codigo_legado]).filter(Boolean).map((v) => String(v).toUpperCase())
  );

  let suma = 0;
  for (const g of gastos) {
    const idP = String(g.id_proyecto || g.ID_Proyecto || '').toUpperCase();
    const idO = String(g.id_origen_vinculado || '').toUpperCase();
    const idT = String(g.id_tarea || g.ID_Tarea || '').toUpperCase();
    const coincide =
      (idP && clavesProy.has(idP)) ||
      (idO && (clavesProy.has(idO) || clavesHitos.has(idO) || clavesTareas.has(idO))) ||
      (idT && clavesTareas.has(idT));
    if (coincide) {
      suma += Number(g.monto_pen ?? g.monto_original ?? 0) || 0;
    }
  }
  return Math.round(suma * 100) / 100;
}

function calcularAvanceProyectoReal(
  proyecto: ProyectoRecord,
  hitos: HitoWbsRecord[],
  tareas: TareaRecord[]
): number {
  if (tareas.length > 0) {
    const completadas = tareas.filter((t) => t.estado_tarea === '04_Completado').length;
    return Math.round((completadas / tareas.length) * 100);
  }
  if (hitos.length > 0) {
    const completados = hitos.filter((h) => {
      const est = String(h.estado || '').toLowerCase();
      return est.includes('complet') || est.includes('03_');
    }).length;
    return Math.round((completados / hitos.length) * 100);
  }
  return Math.round(Number(proyecto.avance_real_pct) || 0);
}

export const ModalExportarPdf: React.FC<ModalExportarPdfProps> = ({
  isOpen,
  abierto,
  onClose,
  onCerrar,
  proyectoIdSeleccionado
}) => {
  const visible = abierto ?? isOpen ?? false;
  const cerrar = onCerrar ?? onClose ?? (() => {});

  const [tabPdf, setTabPdf] = useState<TabFiltroPdf>('todos');
  const [proyectoId, setProyectoId] = useState<string>(proyectoIdSeleccionado || '');
  const [cargando, setCargando] = useState(false);
  const [reporteCompilado, setReporteCompilado] = useState<ReporteCompiladoData | null>(null);

  useBodyScrollLock(visible);

  useEffect(() => {
    if (visible) {
      setProyectoId(proyectoIdSeleccionado || '');
      setReporteCompilado(null);
    }
  }, [visible, proyectoIdSeleccionado]);

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        cerrar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, cerrar]);

  const { estaOculto } = useUndoDelete();
  const rawProyectos = useLiveQuery(() => db.proyectos.toArray(), []) ?? [];
  const proyectos = useMemo(
    () =>
      rawProyectos.filter(
        (p: ProyectoRecord) => !estaOculto(p.id) && !estaOculto(p.codigo_legado)
      ),
    [rawProyectos, estaOculto]
  );

  const proyectosFiltrados = useMemo(() => {
    return proyectos.filter((p) => {
      const estado = p.estado_proyecto || '';
      if (tabPdf === 'activos') return esProyectoActivoEstado(estado);
      if (tabPdf === 'planificados') return esProyectoPlanificadoEstado(estado);
      if (tabPdf === 'cerrados') return esProyectoCerradoEstado(estado);
      return true;
    });
  }, [proyectos, tabPdf]);

  const opcionesProyectos: OpcionSelectCobalt<string>[] = useMemo(() => {
    const base: OpcionSelectCobalt<string>[] = [
      {
        valor: '',
        etiqueta: 'Todos los Proyectos (Compilado Ejecutivo)',
        subtitulo: `${proyectosFiltrados.length} iniciativas en el filtro actual`,
        icono: FileText,
        badge: 'GLOBAL',
        colorBadge: 'bg-sky-500/20 text-sky-300 border-sky-500/30'
      }
    ];

    const items: OpcionSelectCobalt<string>[] = proyectosFiltrados.map((p) => {
      const rawH = String(p.health_status || '').toLowerCase();
      const isCrit = rawH.includes('bloq') || rawH.includes('crit') || rawH.includes('rojo');
      const isRiesgo = rawH.includes('riesgo') || rawH.includes('alerta') || rawH.includes('ambar');

      return {
        valor: p.id,
        etiqueta: `${p.codigo_legado} · ${p.nombre_proyecto}`,
        subtitulo: `${p.tipo_iniciativa || 'Iniciativa'} · ${p.avance_real_pct ?? 0}% avance`,
        icono: FolderKanban,
        badge: (p.estado_proyecto || 'En Ejecución').replace(/^\d+_/, '').replace(/_/g, ' '),
        colorBadge: isCrit
          ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
          : isRiesgo
            ? 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
      };
    });

    return [...base, ...items];
  }, [proyectosFiltrados]);

  const proyectoSeleccionado = proyectos.find(
    (p) => p.id === proyectoId || p.codigo_legado === proyectoId
  );

  const handleCompilarPdf = async () => {
    setCargando(true);
    try {
      const objetivos = proyectoSeleccionado ? [proyectoSeleccionado] : proyectosFiltrados;
      const [
        todosHitos,
        todasTareas,
        todosGastos,
        todosIngresos,
        todosRiesgos,
        todasDecisiones
      ] = await Promise.all([
        db.hitos_wbs.toArray(),
        db.tareas.toArray(),
        db.gastos.toArray(),
        db.ingresos.toArray(),
        db.riesgos_proyecto ? db.riesgos_proyecto.toArray() : Promise.resolve([] as RiesgoProyectoRecord[]),
        db.decisiones_tradeoff ? db.decisiones_tradeoff.toArray() : Promise.resolve([] as DecisionTradeOffRecord[])
      ]);

      const items: ResumenProyectoCompilado[] = objetivos.map((proy) => {
        const claves = new Set(
          [proy.id, proy.codigo_legado].filter(Boolean).map((v) => String(v).toUpperCase())
        );

        const hitosProy = todosHitos.filter((h) =>
          claves.has(String(h.proyecto_id || '').toUpperCase())
        );
        const tareasProy = todasTareas.filter(
          (t) =>
            claves.has(String(t.proyecto_codigo || t.proyecto_id || '').toUpperCase()) &&
            t.estado_tarea !== '05_Archivado' &&
            !t.archivado
        );
        const ingresosProy = todosIngresos.filter((ing: IngresoRecord) =>
          esIngresoDeProyecto(ing, proy.id, proy.codigo_legado)
        );
        const resumenIng = resumirIngresosProyecto(ingresosProy);
        const ac = calcularAcProyecto(proy, todosGastos, hitosProy, tareasProy);
        const rentabilidad = calcularRentabilidadProyecto({
          ac,
          ingresosCobrados: resumenIng.ingresosCobrados,
          ingresosPendientes: resumenIng.ingresosPendientes
        });
        const avancePct = calcularAvanceProyectoReal(proy, hitosProy, tareasProy);

        const riesgosActivos = todosRiesgos.filter(
          (r) =>
            claves.has(String(r.proyecto_id || '').toUpperCase()) &&
            (r.estado === 'ACTIVO' || r.estado === 'MATERIALIZADO')
        );
        const decisionesTodas = todasDecisiones
          .filter((d) => claves.has(String(d.proyecto_id || '').toUpperCase()))
          .sort((a, b) => String(b.fecha_decision).localeCompare(String(a.fecha_decision)));
        const decisiones = decisionesTodas.slice(0, 5);

        const moneda = normalizarMonedaProyecto(proy.moneda_base);
        return {
          proyecto: proy,
          simbolo: obtenerSimboloMoneda(moneda),
          avancePct,
          bac: Number(proy.presupuesto_tope) || 0,
          ac,
          balanceNeto: rentabilidad.balanceNetoReal,
          tieneIngresos: rentabilidad.ingresosTotales > 0,
          hitos: hitosProy.slice(0, 12),
          hitosOmitidos: Math.max(0, hitosProy.length - 12),
          riesgosActivos,
          decisiones,
          decisionesOmitidas: Math.max(0, decisionesTodas.length - 5)
        };
      });

      setReporteCompilado({
        fechaGeneracion: formatFechaIsoLocal(new Date()),
        esGlobal: !proyectoSeleccionado,
        items
      });
    } finally {
      setCargando(false);
    }
  };

  const handleImprimirOVisualizar = () => {
    window.print();
  };

  const modalBody = (
    <>
        <div className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-sky-500 via-cyan-400 to-sky-600 shadow-[0_0_12px_rgba(56,189,248,0.5)] z-20 pointer-events-none" />
        <div className="w-12 h-1.5 bg-slate-700 rounded-full mx-auto my-2.5 block sm:hidden shrink-0" />

        {/* ENCABEZADO */}
        <div className="shrink-0 px-5 sm:px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-[#0D1526]/80">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-sky-950/60 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
              <FileText className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="font-bold text-slate-100 text-sm md:text-base">
                Exportar Informe Ejecutivo (PDF)
              </h3>
              <p className="text-[11px] text-slate-400">
                Compilación real desde Dexie: KPIs, WBS, Riesgos Activos y Decisiones Trade-Off
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cerrar}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center text-slate-400 hover:text-white p-2 sm:p-1.5 rounded-xl hover:bg-slate-800/60 transition-colors cursor-pointer"
            title="Cerrar modal"
          >
            <X className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {/* PESTAÑAS DE FILTRO */}
        <div className="shrink-0 px-5 pt-3 pb-2 bg-[#080D1A] border-b border-slate-800/60">
          <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-900/80 border border-slate-800/60 rounded-xl text-xs font-semibold">
            {(
              [
                { id: 'activos', label: 'Activos' },
                { id: 'planificados', label: 'Planificados' },
                { id: 'cerrados', label: 'Cerrados' },
                { id: 'todos', label: 'Todos' }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                id={`tab-pdf-${t.id}`}
                onClick={() => {
                  setTabPdf(t.id);
                  setReporteCompilado(null);
                }}
                className={`min-h-[36px] px-2 rounded-lg text-center truncate transition-colors cursor-pointer text-[11px] ${
                  tabPdf === t.id
                    ? 'bg-sky-950/50 text-sky-300 border border-sky-500/40 font-bold'
                    : 'text-slate-400 hover:text-sky-300 border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* CUERPO */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-4 min-h-0 space-y-4 custom-scrollbar text-xs pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
          <div>
            <SelectIconicoCobalt
              id="selector-proyecto-pdf"
              valor={proyectoId}
              onChange={(val) => {
                setProyectoId(val);
                setReporteCompilado(null);
              }}
              opciones={opcionesProyectos}
              label="Seleccionar Proyecto para Ficha"
              sublabel="Filtra por estado arriba o compila el portafolio completo"
              placeholder="Seleccionar proyecto..."
            />
          </div>

          {proyectoSeleccionado && (
            <div className="p-3.5 rounded-xl border border-slate-800/80 bg-[#040711]/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums font-bold text-xs text-sky-400 bg-sky-950/50 border border-sky-800/60 px-2 py-0.5 rounded-md">
                  {proyectoSeleccionado.codigo_legado}
                </span>
                <span className="text-[11px] font-semibold text-slate-400 bg-slate-800/50 px-2 py-0.5 rounded-full">
                  {proyectoSeleccionado.estado_proyecto}
                </span>
              </div>
              <h4 className="font-bold text-slate-200 text-xs truncate">
                {proyectoSeleccionado.nombre_proyecto}
              </h4>
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-800/40 text-[11px]">
                <div className="space-y-0.5">
                  <span className="text-slate-400 text-[10px] flex items-center gap-1">
                    <TrendingUp className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                    <span>Avance</span>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-200">
                    {proyectoSeleccionado.avance_real_pct ?? 0}%
                  </span>
                </div>
                <div className="space-y-0.5">
                  <span className="text-slate-400 text-[10px] flex items-center gap-1">
                    <DollarSign className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                    <span>BAC Tope</span>
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-200">
                    {obtenerSimboloMoneda(normalizarMonedaProyecto(proyectoSeleccionado.moneda_base))}{' '}
                    {Number(proyectoSeleccionado.presupuesto_tope || 0).toLocaleString('es-PE', {
                      minimumFractionDigits: 2
                    })}
                  </span>
                </div>
                <div className="space-y-0.5">
                  <span className="text-slate-400 text-[10px] flex items-center gap-1">
                    <Layers className="w-3 h-3 text-indigo-400" strokeWidth={1.75} />
                    <span>Iniciativa</span>
                  </span>
                  <span className="font-semibold text-slate-300 truncate block">
                    {proyectoSeleccionado.tipo_iniciativa}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* VISTA PREVIA COMPILADA REAL */}
          {reporteCompilado && (
            <div
              id="box-resultado-pdf"
              className="p-4 bg-[#040711]/90 border border-emerald-500/35 rounded-xl space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" strokeWidth={1.75} />
                  <span>
                    Informe compilado ({reporteCompilado.items.length}{' '}
                    {reporteCompilado.items.length === 1 ? 'proyecto' : 'proyectos'})
                  </span>
                </span>
                <button
                  type="button"
                  id="link-abrir-pdf-directo"
                  onClick={handleImprimirOVisualizar}
                  className="min-h-[40px] px-3.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer text-xs"
                >
                  <Printer className="w-4 h-4" strokeWidth={2} />
                  <span>Imprimir / Guardar PDF</span>
                </button>
              </div>

              <div className="space-y-2 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                {reporteCompilado.items.map((item) => (
                  <div
                    key={item.proyecto.id}
                    className="p-3 rounded-lg bg-[#0D1526] border border-slate-800/60 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-100 truncate">
                        {item.proyecto.codigo_legado} · {item.proyecto.nombre_proyecto}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] font-bold text-sky-300 shrink-0">
                        {item.avancePct}% · {item.proyecto.health_status || 'Saludable'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-300">
                      <span>
                        AC (PEN): S/ {item.ac.toLocaleString('es-PE')} · BAC: {item.simbolo} {item.bac.toLocaleString('es-PE')}
                      </span>
                      {item.tieneIngresos && (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <Wallet className="w-3 h-3" strokeWidth={1.75} />
                          <span>
                            Neto (PEN): {item.balanceNeto >= 0 ? '+' : ''}
                            S/ {item.balanceNeto.toLocaleString('es-PE')}
                          </span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-amber-300">
                        <ShieldAlert className="w-3 h-3" strokeWidth={1.75} />
                        <span>{item.riesgosActivos.length} riesgos</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300">
                        <Scale className="w-3 h-3" strokeWidth={1.75} />
                        <span>{item.decisiones.length} Trade-Off</span>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            id="btn-compilar-pdf"
            disabled={cargando}
            onClick={() => void handleCompilarPdf()}
            className={`min-h-[44px] w-full rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              cargando
                ? 'bg-sky-950/40 text-sky-300 border border-sky-500/30 cursor-wait'
                : 'bg-sky-500 hover:bg-sky-400 text-slate-950 shadow-md shadow-sky-950/50'
            }`}
          >
            {cargando ? (
              <>
                <RotateCw className="w-4 h-4 animate-spin text-sky-400" strokeWidth={2} />
                <span className="font-mono">Compilando datos desde Dexie...</span>
              </>
            ) : (
              <>
                <FileText className="w-4 h-4" strokeWidth={2} />
                <span>Compilar Ficha Ejecutiva (PDF)</span>
              </>
            )}
          </button>
        </div>
    </>
  );

  // Plantilla imprimible real montada como hija directa de body para `@media print`
  const printSheetNode = reporteCompilado ? (
    <div className="print-report-sheet hidden print:block text-slate-900 bg-white font-sans">
      <div className="border-b-2 border-slate-900 pb-3 mb-5 flex items-end justify-between">
        <div>
          <p className="text-[11px] uppercase tracking-widest text-slate-500 font-bold">
            MiPortalWeb · PMO Personal &amp; Life OS
          </p>
          <h1 className="text-xl font-black text-slate-950">
            {reporteCompilado.esGlobal
              ? 'Informe Ejecutivo de Portafolio PMO'
              : `Ficha Ejecutiva 360° — ${reporteCompilado.items[0]?.proyecto.codigo_legado || ''}`}
          </h1>
        </div>
        <div className="text-right font-mono tabular-nums text-xs text-slate-600">
          <div>Fecha: {reporteCompilado.fechaGeneracion}</div>
          <div>Iniciativas: {reporteCompilado.items.length}</div>
        </div>
      </div>

      <div className="space-y-6">
        {reporteCompilado.items.map((item) => (
          <section
            key={item.proyecto.id}
            className="print-avoid-break border border-slate-300 rounded-lg p-4 space-y-3"
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-2">
              <div>
                <h2 className="text-base font-bold text-slate-950">
                  {item.proyecto.codigo_legado} · {item.proyecto.nombre_proyecto}
                </h2>
                <p className="text-xs text-slate-600">
                  {item.proyecto.tipo_iniciativa} · Estado: {item.proyecto.estado_proyecto} · Salud:{' '}
                  <strong>{item.proyecto.health_status || 'Saludable'}</strong>
                </p>
              </div>
              <div className="text-right font-mono tabular-nums text-xs text-slate-700">
                <div>Inicio: {item.proyecto.fecha_inicio_plan || '-'}</div>
                <div>Fin: {item.proyecto.fecha_fin_plan || '-'}</div>
              </div>
            </div>

            {/* KPIS */}
            <div className="grid grid-cols-4 gap-2 text-xs font-mono tabular-nums">
              <div className="border border-slate-200 rounded p-2">
                <div className="text-[10px] font-sans uppercase text-slate-500">Avance Real</div>
                <div className="text-sm font-bold">{item.avancePct}%</div>
              </div>
              <div className="border border-slate-200 rounded p-2">
                <div className="text-[10px] font-sans uppercase text-slate-500">Presupuesto (BAC)</div>
                <div className="text-sm font-bold">
                  {item.simbolo} {item.bac.toLocaleString('es-PE', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2">
                <div className="text-[10px] font-sans uppercase text-slate-500">Ejecutado (AC · PEN)</div>
                <div className="text-sm font-bold">
                  S/ {item.ac.toLocaleString('es-PE', { maximumFractionDigits: 2 })}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2">
                <div className="text-[10px] font-sans uppercase text-slate-500">Balance Neto (PEN)</div>
                <div className="text-sm font-bold">
                  {item.tieneIngresos
                    ? `${item.balanceNeto >= 0 ? '+' : ''}S/ ${item.balanceNeto.toLocaleString('es-PE', { maximumFractionDigits: 2 })}`
                    : 'N/A'}
                </div>
              </div>
            </div>

            {item.proyecto.north_star_okr && (
              <div className="text-xs">
                <strong>North Star OKR:</strong> {item.proyecto.north_star_okr}
              </div>
            )}

            {/* WBS / HITOS */}
            {item.hitos.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-[11px] font-bold uppercase text-slate-700">
                  Estructura WBS / Hitos Clave ({item.hitos.length})
                </h3>
                <table className="w-full text-[11px] border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-slate-100 text-left">
                      <th className="p-1.5 border border-slate-200">Elemento</th>
                      <th className="p-1.5 border border-slate-200">Fase</th>
                      <th className="p-1.5 border border-slate-200 text-right">Peso</th>
                      <th className="p-1.5 border border-slate-200">Límite</th>
                      <th className="p-1.5 border border-slate-200">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.hitos.map((h) => {
                      const pesoNorm = (h.peso_pct || 0) <= 1 ? Math.round((h.peso_pct || 0) * 100) : Math.round(h.peso_pct || 0);
                      return (
                        <tr key={h.id}>
                          <td className="p-1.5 border border-slate-200 font-medium">
                            {h.nombre_elemento}
                          </td>
                          <td className="p-1.5 border border-slate-200">{h.fase_asociada || '-'}</td>
                          <td className="p-1.5 border border-slate-200 text-right font-mono tabular-nums">
                            {pesoNorm}%
                          </td>
                          <td className="p-1.5 border border-slate-200 font-mono tabular-nums">
                            {h.fecha_limite || '-'}
                          </td>
                          <td className="p-1.5 border border-slate-200">{h.estado}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {item.hitosOmitidos > 0 && (
                  <p className="text-[10px] italic text-slate-500 pt-1">
                    + {item.hitosOmitidos} {item.hitosOmitidos === 1 ? 'elemento adicional' : 'elementos adicionales'} en el portal
                  </p>
                )}
              </div>
            )}

            {/* RIESGOS ACTIVOS */}
            {item.riesgosActivos.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-[11px] font-bold uppercase text-slate-700">
                  Riesgos Activos ({item.riesgosActivos.length})
                </h3>
                <ul className="list-disc pl-5 text-[11px] space-y-0.5">
                  {item.riesgosActivos.map((r) => {
                    const sev = calcularSeveridadRiesgo(r.probabilidad, r.impacto);
                    return (
                      <li key={r.id}>
                        <strong>
                          [{sev.nivel} {sev.score}/9] {r.titulo}
                        </strong>
                        {r.plan_mitigacion ? ` — Mitigación: ${r.plan_mitigacion}` : ''}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* ÚLTIMAS DECISIONES TRADE-OFF */}
            {item.decisiones.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-[11px] font-bold uppercase text-slate-700">
                  Últimas Decisiones Trade-Off ({item.decisiones.length})
                </h3>
                <ul className="list-disc pl-5 text-[11px] space-y-0.5">
                  {item.decisiones.map((d) => (
                    <li key={d.id}>
                      <strong>{d.titulo_decision}</strong> ({d.fecha_decision}):{' '}
                      {d.opcion_ganadora || d.alternativa_recomendada} — Score{' '}
                      <span className="font-mono tabular-nums">
                        {Number(d.puntaje_ganador ?? d.score_ganador ?? 0).toFixed(2)}/5.00
                      </span>
                    </li>
                  ))}
                </ul>
                {item.decisionesOmitidas > 0 && (
                  <p className="text-[10px] italic text-slate-500 pt-1">
                    + {item.decisionesOmitidas} {item.decisionesOmitidas === 1 ? 'decisión adicional' : 'decisiones adicionales'} en el portal
                  </p>
                )}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <ModalMotionShell
      isOpen={visible}
      onClose={cerrar}
      id="modal-exportar-pdf"
      cardId="modal-exportar-pdf-card"
      ariaLabel="Exportar Informe Ejecutivo PDF"
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      cardClassName="portal-surface elevation-3 w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-800/80 shadow-[0_20px_50px_rgba(2,6,23,0.9),0_0_30px_rgba(56,189,248,0.15)] relative bg-[#0D1526]/95 backdrop-blur-xl text-slate-100"
      portalSiblings={printSheetNode}
    >
      {modalBody}
    </ModalMotionShell>
  );
};
