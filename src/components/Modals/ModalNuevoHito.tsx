/**
 * ============================================================================
 * ARCHIVO: src/components/Modals/ModalNuevoHito.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-V360-GRAFOS-ROUTING-MODAL-EXEC-54
 * DESCRIPCIÓN: Modal Bento Canónico Cobalt Aerodynamic para creación de
 *              Paquetes de Trabajo (WP) e Hitos Marcadores (HIT) con validación
 *              de fase, código WBS, cálculo de correlativo, métricas CPM,
 *              definición de Definition of Done (DoD) y persistencia Local-First.
 * ============================================================================
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  X,
  Layers,
  Flag,
  Briefcase,
  DollarSign,
  Clock,
  Percent,
  GitBranch,
  FileCheck,
  CalendarCheck
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import { detectarCicloDependenciaHito } from '../../services/cpmService';
import { sincronizarHitoCalendar } from '../../services/calendarSyncService';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import type { TipoElementoWBS, HitoWbsRecord } from '../../types';
import { SeccionNotasVinculadasModal } from '../Notas/SeccionNotasVinculadasModal';
import { SelectIconicoCobalt, type OpcionSelectCobalt } from '../UI/SelectIconicoCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { SwitchCobalt } from '../UI/SwitchCobalt';
import { construirOpcionesFasesWbs } from '../../constants/uiMappers';

type HitoWbsCompat = HitoWbsRecord & { proyecto_codigo?: string; duracion_dias?: number };

export interface ModalNuevoHitoProps {
  isOpen?: boolean;
  abierto?: boolean;
  onClose?: () => void;
  onCerrar?: () => void;
  proyectoId: string;
  proyectoCodigo?: string;
  faseSugerida?: string;
  fasesDisponibles?: string[];
  hitoAEditar?: HitoWbsRecord | null;
  onHitoCreado?: () => void;
}

const FASES_DEFAULT = [
  '01_INICIACION',
  '02_PLANIFICACION',
  '03_EJECUCION',
  '04_CONTROL',
  '05_CIERRE'
];

const EMPTY_HITOS_MODAL: HitoWbsRecord[] = [];

export const ModalNuevoHito: React.FC<ModalNuevoHitoProps> = ({
  isOpen,
  abierto,
  onClose,
  onCerrar,
  proyectoId,
  proyectoCodigo,
  faseSugerida,
  fasesDisponibles = [],
  hitoAEditar = null,
  onHitoCreado
}) => {
  const visible = abierto ?? isOpen ?? false;
  const cerrar = onCerrar ?? onClose ?? (() => {});
  const esEdicion = Boolean(hitoAEditar);

  useBodyScrollLock(visible);

  // Consulta de hitos existentes para precedencias y conteo correlativo (bypass cuando !visible)
  const hitosExistentes = useLiveQuery(
    async () => {
      if (!visible || !proyectoId) return EMPTY_HITOS_MODAL;
      return db.hitos_wbs
        .filter((h) => {
          const hProyCod = (h as HitoWbsRecord & { proyecto_codigo?: string }).proyecto_codigo;
          return h.proyecto_id === proyectoId || (Boolean(proyectoCodigo) && (h.proyecto_id === proyectoCodigo || hProyCod === proyectoCodigo));
        })
        .toArray();
    },
    [visible, proyectoId, proyectoCodigo],
    EMPTY_HITOS_MODAL
  ) ?? EMPTY_HITOS_MODAL;

  // Form states
  const [tipoElemento, setTipoElemento] = useState<TipoElementoWBS>('PAQUETE_TRABAJO');
  const [nombre, setNombre] = useState('');
  const [faseAsociada, setFaseAsociada] = useState('');
  const [wbsCode, setWbsCode] = useState('');
  const [pesoPct, setPesoPct] = useState<number>(10);
  const [duracionDias, setDuracionDias] = useState<number>(5);
  const [presupuesto, setPresupuesto] = useState<number>(0);
  const [fechaLimite, setFechaLimite] = useState('');
  const [criterioDod, setCriterioDod] = useState('');
  const [dependenciaHitoId, setDependenciaHitoId] = useState('');
  const [agendarCalendar, setAgendarCalendar] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorValidacion, setErrorValidacion] = useState<string | null>(null);

  // Lista unificada de fases disponibles y mapeador visual Cobalt
  const listaFases = useMemo(
    () =>
      Array.from(
        new Set([
          ...(faseSugerida ? [faseSugerida] : []),
          ...fasesDisponibles,
          ...FASES_DEFAULT
        ])
      ).filter(Boolean),
    [faseSugerida, fasesDisponibles]
  );

  const opcionesFases = useMemo(() => construirOpcionesFasesWbs(listaFases), [listaFases]);

  // Opciones memoizadas para Predecesores CPM con íconos Cobalt
  const opcionesPredecesores = useMemo<OpcionSelectCobalt[]>(() => {
    const lista: OpcionSelectCobalt[] = [
      {
        valor: '',
        etiqueta: 'Sin predecesor (Inicio paralelo)',
        subtitulo: 'Sin dependencia en la red CPM',
        icono: GitBranch
      }
    ];
    hitosExistentes.forEach((h) => {
      if (hitoAEditar && h.id === hitoAEditar.id) return;
      const cod = h.codigo_legado || h.id;
      const nombreHito = h.nombre_elemento || h.nombre_hito || 'Hito';
      lista.push({
        valor: cod,
        etiqueta: `${cod} - ${nombreHito}`,
        badge: cod,
        colorBadge: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/60 font-mono',
        icono: GitBranch
      });
    });
    return lista;
  }, [hitosExistentes, hitoAEditar]);

  // Sincronizar defaults o hidratar hito en edición al abrir
  useEffect(() => {
    if (!visible) return;
    setErrorValidacion(null);
    setGuardando(false);

    if (hitoAEditar) {
      const tipoRaw = String(hitoAEditar.tipo_elemento_wbs || hitoAEditar.Tipo_Elemento_WBS || '').toUpperCase();
      setTipoElemento(tipoRaw === 'HITO_MARCADOR' ? 'HITO_MARCADOR' : 'PAQUETE_TRABAJO');
      setNombre(hitoAEditar.nombre_elemento || hitoAEditar.nombre_hito || '');
      setFaseAsociada(
        hitoAEditar.fase_asociada || hitoAEditar.Fase_Asociada || faseSugerida || fasesDisponibles[0] || FASES_DEFAULT[0]
      );
      setWbsCode(hitoAEditar.wbs_code || '');
      const pesoRaw = Number(hitoAEditar.peso_pct ?? hitoAEditar.peso_ponderado_pct ?? 0) || 0;
      setPesoPct(pesoRaw > 0 && pesoRaw <= 1 ? Math.round(pesoRaw * 100) : Math.round(pesoRaw));
      const hitoCompatEdit = hitoAEditar as HitoWbsCompat;
      setDuracionDias(Number(hitoCompatEdit.duracion_estimada_dias ?? hitoCompatEdit.duracion_dias ?? 5) || 0);
      setPresupuesto(Number(hitoAEditar.presupuesto_asignado ?? 0) || 0);
      setFechaLimite(hitoAEditar.fecha_limite || hitoAEditar.fecha_limite_plan || formatFechaIsoLocal(new Date()));
      setCriterioDod(hitoAEditar.criterio_dod || hitoAEditar.criterio_aceptacion_dod || '');
      setDependenciaHitoId(hitoAEditar.dependencia_hito_id || '');
      setAgendarCalendar(
        hitoAEditar.agendado_calendar === 'Si' ||
          hitoAEditar.agendado_calendar === 'Sí' ||
          Boolean(hitoAEditar.id_evento_calendar)
      );
      return;
    }

    setNombre('');
    setTipoElemento('PAQUETE_TRABAJO');
    setFaseAsociada(faseSugerida || fasesDisponibles[0] || FASES_DEFAULT[0]);
    setPesoPct(10);
    setDuracionDias(5);
    setPresupuesto(0);
    setCriterioDod('');
    setDependenciaHitoId('');
    setAgendarCalendar(false);

    // Fecha límite sugerida: hoy + 14 días
    const hoy = new Date();
    hoy.setDate(hoy.getDate() + 14);
    setFechaLimite(formatFechaIsoLocal(hoy));

    // Sugerir código WBS
    const totalExistentes = hitosExistentes.length;
    setWbsCode(`1.${totalExistentes + 1}`);
  }, [visible, hitoAEditar, faseSugerida, fasesDisponibles, hitosExistentes.length]);

  // Manejo de ESC con protección LIFO ante modales secundarios de notas
  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (
          e.defaultPrevented ||
          (typeof document !== 'undefined' &&
            document.querySelector('[data-modal-notas-secundario="true"]'))
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        cerrar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, cerrar]);

  const submitLockRef = useRef(false);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) {
      setErrorValidacion('El nombre del hito o entregable es obligatorio.');
      return;
    }

    if (
      dependenciaHitoId &&
      detectarCicloDependenciaHito(hitoAEditar || null, dependenciaHitoId, hitosExistentes)
    ) {
      const msgCiclo =
        'Dependencia inválida: genera un ciclo o auto-referencia en la red WBS del proyecto.';
      setErrorValidacion(msgCiclo);
      mostrarToastCobalt(msgCiclo, 'error', 3500);
      return;
    }

    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    setErrorValidacion(null);

    try {
      const nowIso = new Date().toISOString();
      const pesoNormalizado = Number((pesoPct / 100).toFixed(4));
      const duracionReal = tipoElemento === 'HITO_MARCADOR' ? 0 : Math.max(0, duracionDias);
      const presupuestoReal = tipoElemento === 'HITO_MARCADOR' ? 0 : Math.max(0, presupuesto);
      const fechaFinal = fechaLimite || formatFechaIsoLocal(new Date());

      if (hitoAEditar) {
        const versionActual = Math.max(1, Number(hitoAEditar.version) || 1);
        const cambiosHito: Partial<HitoWbsCompat> = {
          tipo_elemento_wbs: tipoElemento,
          wbs_code: wbsCode.trim() || hitoAEditar.wbs_code || '1.1',
          fase_asociada: faseAsociada || 'Fase General',
          nombre_elemento: nombre.trim(),
          nombre_hito: nombre.trim(),
          peso_pct: pesoNormalizado,
          peso_ponderado_pct: pesoNormalizado,
          fecha_limite: fechaFinal,
          fecha_limite_plan: fechaFinal,
          presupuesto_asignado: presupuestoReal,
          duracion_estimada_dias: duracionReal,
          duracion_dias: duracionReal,
          criterio_dod: criterioDod.trim() || undefined,
          dependencia_hito_id: dependenciaHitoId || undefined,
          agendado_calendar: agendarCalendar && Boolean(fechaFinal) ? 'Si' : 'No',
          version: versionActual + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        };

        await db.hitos_wbs.update(hitoAEditar.id, cambiosHito);
        if (agendarCalendar && fechaFinal) {
          sincronizarHitoCalendar({ ...hitoAEditar, ...cambiosHito } as HitoWbsRecord, 'UPSERT').catch(() => {});
        } else if (!agendarCalendar && hitoAEditar.id_evento_calendar) {
          sincronizarHitoCalendar({ ...hitoAEditar, ...cambiosHito } as HitoWbsRecord, 'DELETE').catch(() => {});
        }
        syncManager.syncPendingRecords().catch((errSync) => {
          if (import.meta.env.DEV) {
            console.warn('[ModalNuevoHito] Error en syncPendingRecords tras editar hito:', errSync);
          }
        });

        mostrarToastCobalt(
          `Hito ${hitoAEditar.codigo_legado} (${nombre.trim()}) actualizado con éxito`,
          'success',
          2500
        );

        onHitoCreado?.();
        cerrar();
        return;
      }

      // Calcular correlativo según tipo
      const prefijo = tipoElemento === 'HITO_MARCADOR' ? 'HIT' : 'WP';
      const elementosMismoTipo = hitosExistentes.filter((h) =>
        (h.tipo_elemento_wbs || '').toUpperCase() === tipoElemento.toUpperCase() ||
        (h.codigo_legado || '').startsWith(prefijo)
      );
      const correlativoNum = elementosMismoTipo.length + 1;
      const nuevoCodigo = `${prefijo}-${String(correlativoNum).padStart(3, '0')}`;

      const nuevoHito: HitoWbsCompat = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: nuevoCodigo,
        proyecto_id: proyectoId,
        proyecto_codigo: proyectoCodigo,
        tipo_elemento_wbs: tipoElemento,
        wbs_code: wbsCode.trim() || `1.${correlativoNum}`,
        fase_asociada: faseAsociada || 'Fase General',
        nombre_elemento: nombre.trim(),
        nombre_hito: nombre.trim(),
        estado: '01_Pendiente',
        peso_pct: pesoNormalizado,
        peso_ponderado_pct: pesoNormalizado,
        fecha_limite: fechaFinal,
        fecha_limite_plan: fechaFinal,
        presupuesto_asignado: presupuestoReal,
        duracion_estimada_dias: duracionReal,
        duracion_dias: duracionReal,
        criterio_dod: criterioDod.trim() || undefined,
        dependencia_hito_id: dependenciaHitoId || undefined,
        agendado_calendar: agendarCalendar && Boolean(fechaFinal) ? 'Si' : 'No',
        created_at: nowIso,
        updated_at: nowIso,
        version: 1,
        sync_status: 'pending'
      };

      await db.hitos_wbs.add(nuevoHito);
      if (agendarCalendar && fechaFinal) {
        sincronizarHitoCalendar(nuevoHito, 'UPSERT').catch(() => {});
      }
      syncManager.syncPendingRecords().catch((errSync) => {
        if (import.meta.env.DEV) {
          console.warn('[ModalNuevoHito] Error en syncPendingRecords tras crear hito:', errSync);
        }
      });

      mostrarToastCobalt(
        `Hito ${nuevoCodigo} (${nuevoHito.nombre_elemento}) registrado con éxito`,
        'success',
        2500
      );

      onHitoCreado?.();
      cerrar();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error desconocido';
      if (import.meta.env.DEV) {
        console.error('[ModalNuevoHito] Error al guardar hito:', err);
      }
      setErrorValidacion('Error al guardar el entregable en Dexie: ' + msg);
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  return (
    <ModalMotionShell
      isOpen={visible}
      onClose={cerrar}
      id="modal-nuevo-hito-backdrop"
      ariaLabelledBy="modal-nuevo-hito-titulo"
      backdropClassName="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center p-0 sm:p-3 md:p-6 bg-slate-950/80 backdrop-blur-sm"
      cardClassName="relative w-full max-w-2xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#0D1526] border border-slate-800/80 shadow-[0_20px_50px_rgba(2,6,23,0.9),0_0_30px_rgba(56,189,248,0.12)] overflow-hidden"
    >
        {/* Cabecera Bento */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800/80 bg-slate-900/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 shrink-0">
              <Layers className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="min-w-0">
              <h2
                id="modal-nuevo-hito-titulo"
                className="text-base font-bold text-slate-100 flex items-center gap-2 truncate"
              >
                <span>{esEdicion ? 'Editar Hito / Entregable WBS' : 'Nuevo Hito / Entregable WBS'}</span>
                {proyectoCodigo && (
                  <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300">
                    {proyectoCodigo}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-400 truncate">
                Estructuración de paquetes de trabajo, checkpoints DoD y cotas CPM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={cerrar}
            className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-8 sm:h-8 p-2 sm:p-0 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors cursor-pointer"
            aria-label="Cerrar modal"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Formulario Bento con Scroll Interno */}
        <form onSubmit={handleGuardar} className="flex-1 overflow-y-auto p-6 space-y-5">
          {errorValidacion && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-medium">
              {errorValidacion}
            </div>
          )}

          {/* Tarjeta Bento 1: Tipo de Elemento WBS */}
          <div className="p-4 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-3">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400">
              Tipo de Elemento WBS
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTipoElemento('PAQUETE_TRABAJO')}
                className={`p-3 rounded-xl border text-left transition-[transform,color,background-color,border-color] duration-150 active:scale-[0.98] flex items-start gap-3 cursor-pointer ${
                  tipoElemento === 'PAQUETE_TRABAJO'
                    ? 'bg-sky-500/10 border-sky-500/50 shadow-[0_0_15px_rgba(56,189,248,0.15)] ring-1 ring-sky-500/40'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 text-slate-400'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    tipoElemento === 'PAQUETE_TRABAJO'
                      ? 'bg-sky-500/20 text-sky-400'
                      : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  <Briefcase className="w-4 h-4" strokeWidth={1.75} />
                </div>
                <div>
                  <div
                    className={`text-xs font-bold ${
                      tipoElemento === 'PAQUETE_TRABAJO' ? 'text-sky-300' : 'text-slate-300'
                    }`}
                  >
                    Paquete de Trabajo
                  </div>
                  <div className="text-[11px] text-slate-400 leading-tight mt-0.5">
                    Entregable con desglose de tareas, presupuesto y asignación.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTipoElemento('HITO_MARCADOR');
                  setPresupuesto(0);
                  setDuracionDias(0);
                }}
                className={`p-3 rounded-xl border text-left transition-[transform,color,background-color,border-color] duration-150 active:scale-[0.98] flex items-start gap-3 cursor-pointer ${
                  tipoElemento === 'HITO_MARCADOR'
                    ? 'bg-amber-500/10 border-amber-500/50 shadow-[0_0_15px_rgba(245,158,11,0.15)] ring-1 ring-amber-500/40'
                    : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 text-slate-400'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    tipoElemento === 'HITO_MARCADOR'
                      ? 'bg-amber-500/20 text-amber-400'
                      : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  <Flag className="w-4 h-4" strokeWidth={1.75} />
                </div>
                <div>
                  <div
                    className={`text-xs font-bold ${
                      tipoElemento === 'HITO_MARCADOR' ? 'text-amber-300' : 'text-slate-300'
                    }`}
                  >
                    Hito de Control
                  </div>
                  <div className="text-[11px] text-slate-400 leading-tight mt-0.5">
                    Checkpoint clave de control / DoD sin coste directo (duración 0).
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* Tarjeta Bento 2: Jerarquía y Ubicación */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <SelectIconicoCobalt
                label="Fase Padre Asociada"
                valor={faseAsociada}
                onChange={(val) => setFaseAsociada(val)}
                opciones={opcionesFases}
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                Código WBS
              </label>
              <input
                type="text"
                value={wbsCode}
                onChange={(e) => setWbsCode(e.target.value)}
                placeholder="1.1"
                className="w-full min-h-[42px] bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-100 font-mono focus:outline-none focus:border-sky-500 transition"
              />
            </div>
          </div>

          {/* Tarjeta Bento 3: Nombre y Criterio DoD */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                Nombre del Entregable / Hito <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Ej. Arquitectura del Modelo de Datos y Esquemas Dexie"
                className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3.5 py-2.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 transition shadow-inner"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <FileCheck className="w-3.5 h-3.5 text-slate-400" strokeWidth={1.75} />
                  <span>Criterio de Aceptación / Definition of Done (DoD)</span>
                </span>
                <span className="text-[10px] text-slate-500 font-normal">Opcional</span>
              </label>
              <textarea
                rows={2}
                value={criterioDod}
                onChange={(e) => setCriterioDod(e.target.value)}
                placeholder="Condiciones específicas requeridas para dar por aprobado este hito..."
                className="w-full bg-slate-900 border border-slate-700/80 rounded-xl p-3 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500 transition resize-none"
              />
            </div>
          </div>

          {/* Tarjeta Bento 4: Métricas Numéricas CPM & Finanzas */}
          <div className="p-4 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              {/* Ponderación */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                  <Percent className="w-3 h-3 text-sky-400" strokeWidth={1.75} />
                  <span>Ponderación</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={pesoPct}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPesoPct(Number.isFinite(val) ? Math.max(1, Math.min(100, val)) : 1);
                    }}
                    className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 pr-7 text-xs text-slate-100 font-mono tabular-nums font-bold focus:outline-none focus:border-sky-500 transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="absolute right-2.5 top-2 text-xs text-slate-500 font-mono">%</span>
                </div>
              </div>

              {/* Duración Días */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-indigo-400" strokeWidth={1.75} />
                  <span>Duración (CPM)</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={365}
                    disabled={tipoElemento === 'HITO_MARCADOR'}
                    value={duracionDias}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setDuracionDias(Number.isFinite(val) ? Math.max(0, Math.min(365, val)) : 0);
                    }}
                    className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 pr-10 text-xs text-slate-100 font-mono tabular-nums font-bold disabled:opacity-50 disabled:bg-slate-950 focus:outline-none focus:border-sky-500 transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="absolute right-2.5 top-2 text-xs text-slate-500 font-mono">días</span>
                </div>
              </div>

              {/* Presupuesto */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                  <DollarSign className="w-3 h-3 text-emerald-400" strokeWidth={1.75} />
                  <span>Presupuesto</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    step={10}
                    disabled={tipoElemento === 'HITO_MARCADOR'}
                    value={presupuesto}
                    onKeyDown={(e) => {
                      if (['-', '+', 'e', 'E'].includes(e.key)) e.preventDefault();
                    }}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setPresupuesto(Number.isFinite(val) ? Math.max(0, val) : 0);
                    }}
                    placeholder="0.00"
                    className="w-full bg-slate-900 border border-slate-700/80 rounded-xl px-3 py-2 pr-9 text-xs text-slate-100 font-mono tabular-nums font-bold disabled:opacity-50 disabled:bg-slate-950 focus:outline-none focus:border-sky-500 transition [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="absolute right-2.5 top-2 text-xs text-slate-500 font-mono">PEN</span>
                </div>
              </div>

              {/* Fecha Límite */}
              <div>
                <InputFechaCobalt
                  label="Fecha Límite"
                  value={fechaLimite}
                  onChange={setFechaLimite}
                  className="rounded-xl px-3 py-2 text-xs"
                />
              </div>
            </div>

            {/* Selector de Predecesor CPM con SelectIconicoCobalt */}
            <div className="pt-2 border-t border-slate-800/80 space-y-3">
              <SelectIconicoCobalt
                label="Predecesor Directo (Cálculo de Red de Dependencias CPM)"
                sublabel="Ruta Crítica CPM"
                valor={dependenciaHitoId}
                onChange={(val) => setDependenciaHitoId(val)}
                opciones={opcionesPredecesores}
                placeholder="Seleccionar predecesor..."
              />

              {Boolean(fechaLimite) && (
                <div className="p-3 rounded-xl bg-[#040711]/70 border border-slate-800/70 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CalendarCheck className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-200 block">
                        Sincronizar con Google Calendar
                      </span>
                      <span className="text-[11px] text-slate-400 block truncate">
                        Agendar como evento de día completo en su fecha límite ({fechaLimite})
                      </span>
                    </div>
                  </div>
                  <SwitchCobalt
                    id="switch-gcal-hito-wbs"
                    checked={agendarCalendar}
                    onChange={setAgendarCalendar}
                  />
                </div>
              )}
            </div>

            {esEdicion && hitoAEditar?.codigo_legado && (
              <SeccionNotasVinculadasModal
                codigoEntidad={hitoAEditar.codigo_legado}
                tipoEntidad="HITO"
                tituloEntidad={nombre || hitoAEditar.nombre_elemento}
              />
            )}
          </div>

          {/* Footer Bento */}
          <div className="flex items-center justify-end gap-3 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800">
            <button
              type="button"
              onClick={cerrar}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800/60 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-600 via-sky-500 to-cyan-500 text-slate-950 text-xs font-black flex items-center gap-2 shadow-[0_0_20px_rgba(56,189,248,0.4)] hover:shadow-[0_0_28px_rgba(56,189,248,0.6)] transition-[transform,box-shadow] duration-150 cursor-pointer disabled:opacity-50 active:scale-95"
            >
              {tipoElemento === 'PAQUETE_TRABAJO' ? (
                <Briefcase className="w-4 h-4 text-slate-950" strokeWidth={2} />
              ) : (
                <Flag className="w-4 h-4 text-slate-950" strokeWidth={2} />
              )}
              <span>
                {guardando
                  ? 'Guardando...'
                  : esEdicion
                    ? 'Guardar Cambios'
                    : tipoElemento === 'PAQUETE_TRABAJO'
                      ? 'Crear Paquete WBS'
                      : 'Crear Hito Marcador'}
              </span>
            </button>
          </div>
        </form>
    </ModalMotionShell>
  );
};
