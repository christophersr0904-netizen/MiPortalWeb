import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ModalMotionShell } from '../UI/ModalMotionShell';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import {
  Sparkles,
  X,
  Trash2,
  CheckCircle2,
  Flag,
  Briefcase,
  CheckSquare,
  Receipt,
  LayoutTemplate,
  Network,
  ListTodo,
  Wallet,
  Loader2,
  Square
} from 'lucide-react';
import { motion } from 'motion/react';
import { SelectIconicoCobalt } from '../UI/SelectIconicoCobalt';
import { InputFechaCobalt } from '../UI/InputFechaCobalt';
import { PanelValidacionArquitectoIA } from './PanelValidacionArquitectoIA';
import { useGeminiStream } from '../../hooks/useGeminiStream';
import {
  mapearPrioridadIaATareaWiz,
  normalizarPesosPaquetesWP,
  parsearPropuestaArquitectoIA,
  type PropuestaArquitectoIA
} from '../../utils/arquitectoProyectoIaParser';
import {
  OPCIONES_ARQUETIPO,
  OPCIONES_MAGNITUD,
  OPCIONES_ESTADO_PROYECTO,
  OPCIONES_ESTADO_PARTIDA
} from '../../constants/uiMappers';
import { db, registrarTombstone } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import type { ProyectoRecord, HitoWbsRecord, TareaRecord, GastoRecord } from '../../types';
import { generarCodigoCorrelativoSeguro } from '../../utils/entityNormalizer';
import {
  calcularMontoPenPorMoneda,
  normalizarMonedaProyecto,
  type MonedaProyecto
} from '../../utils/monedaHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import { generateSafeUUID } from '../../utils/uuidGenerator';

interface ModalNuevoProyectoProps {
  abierto: boolean;
  onCerrar: () => void;
  onProyectoCreado?: (proyectoCodigo: string) => void;
  proyectoAEditarId?: string | null;
  initialNombre?: string;
  initialDescripcion?: string;
}

interface HitoWizItem {
  id: string;
  codigo: string;
  nombre: string;
  tipo: 'PAQUETE_TRABAJO' | 'HITO_MARCADOR';
  wbsCode: string;
  fase: string;
  pesoPct: number;
  fechaLimite: string;
  presupuesto: number;
}

interface TareaWizItem {
  id: string;
  codigo: string;
  nombre: string;
  hitoCodigo: string;
  prioridad: string;
  horasEstimadas: number;
  fechaProgramada?: string;
}

interface GastoWizItem {
  id: string;
  codigo: string;
  concepto: string;
  monto: number;
  categoria: string;
}

const bloquearTeclasNoNumericasPositivas = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (['-', '+', 'e', 'E'].includes(e.key)) {
    e.preventDefault();
  }
};

const OPCIONES_ESTADO_PROYECTO_CREACION = OPCIONES_ESTADO_PROYECTO.filter(
  (o) => o.valor === '01_Backlog' || o.valor === '02_Planificado'
);

export const ModalNuevoProyecto: React.FC<ModalNuevoProyectoProps> = ({
  abierto,
  onCerrar,
  onProyectoCreado,
  proyectoAEditarId,
  initialNombre,
  initialDescripcion
}) => {
  // Bloqueo incondicional de scroll de fondo según abierto
  useBodyScrollLock(abierto);

  const [tabActiva, setTabActiva] = useState<'datos' | 'hitos' | 'tareas' | 'gastos'>('datos');

  // Datos Generales
  const [codigoProyecto, setCodigoProyecto] = useState('');
  const [nombreProyecto, setNombreProyecto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [estadoProyecto, setEstadoProyecto] = useState('01_Backlog');
  const [estadoPartida, setEstadoPartida] = useState('Cero Absoluto (Greenfield)');
  const [perfilEjecutor, setPerfilEjecutor] = useState('Ejecutor Directo');
  const [recursosMateriales, setRecursosMateriales] = useState('');
  const [restricciones, setRestricciones] = useState('');
  const [tipoIniciativa, setTipoIniciativa] = useState('Hogar / Construcción');
  const [magnitudComplejidad, setMagnitudComplejidad] = useState('Medium');
  const [arquetipoProyecto, setArquetipoProyecto] = useState('1_Infraestructura');
  const [monedaBase, setMonedaBase] = useState<MonedaProyecto>('PEN');
  const [presupuestoTope, setPresupuestoTope] = useState<string>('');
  const [fechaInicioPlan, setFechaInicioPlan] = useState('');
  const [fechaFinPlan, setFechaFinPlan] = useState('');
  const [northStarOKR, setNorthStarOKR] = useState('');
  const [entregableTangible, setEntregableTangible] = useState('');
  const [criteriosDoD, setCriteriosDoD] = useState('');
  const [metodologia, setMetodologia] = useState('');

  // Estructuras WBS
  const [hitosWiz, setHitosWiz] = useState<HitoWizItem[]>([]);
  const [tareasWiz, setTareasWiz] = useState<TareaWizItem[]>([]);
  const [gastosWiz, setGastosWiz] = useState<GastoWizItem[]>([]);
  const hitosOriginalesIdsRef = useRef<Set<string>>(new Set());
  const tareasOriginalesIdsRef = useRef<Set<string>>(new Set());
  const gastosOriginalesIdsRef = useRef<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Arquitecto IA (Captura Express)
  const {
    streamedText: textoStreamIA,
    status: estadoStreamIA,
    isFallback: iaEsFallback,
    startStream: iniciarStreamIA,
    abortStream: abortarStreamIA,
    reset: resetStreamIA
  } = useGeminiStream();
  const [propuestaIA, setPropuestaIA] = useState<PropuestaArquitectoIA | null>(null);
  const [errorParseoIA, setErrorParseoIA] = useState<string | null>(null);

  // Limpiar estado de Arquitecto IA al cerrar modal o entrar en modo edición
  useEffect(() => {
    if (!abierto || proyectoAEditarId) {
      resetStreamIA();
      setPropuestaIA(null);
      setErrorParseoIA(null);
    }
  }, [abierto, proyectoAEditarId, resetStreamIA]);

  // Parsear propuesta estructurada al completar el stream
  useEffect(() => {
    if (estadoStreamIA !== 'completed' || !textoStreamIA.trim() || proyectoAEditarId) return;
    const hoyLocal = formatFechaIsoLocal(new Date());
    const parseada = parsearPropuestaArquitectoIA(textoStreamIA, {
      fechaInicio: fechaInicioPlan || hoyLocal,
      fechaFin: fechaFinPlan,
      presupuestoTope: Number(presupuestoTope) || 0
    });
    if (parseada) {
      setPropuestaIA(parseada);
      setErrorParseoIA(null);
    } else {
      setPropuestaIA(null);
      setErrorParseoIA(
        'No se pudo estructurar la propuesta recibida. Intenta regenerar o ajustar la descripción del proyecto.'
      );
    }
  }, [estadoStreamIA, textoStreamIA, proyectoAEditarId, fechaInicioPlan, fechaFinPlan, presupuestoTope]);

  // Resolutores limpios de información IA basados en uiMappers
  const arquetipoInfo = useMemo(
    () => OPCIONES_ARQUETIPO.find((o) => o.valor === arquetipoProyecto),
    [arquetipoProyecto]
  );

  const magnitudInfo = useMemo(
    () => OPCIONES_MAGNITUD.find((o) => o.valor === magnitudComplejidad),
    [magnitudComplejidad]
  );

  // Inicializar o cargar datos del proyecto reactivamente
  useEffect(() => {
    if (abierto) {
      setErrorMsg(null);
      if (proyectoAEditarId) {
        const cargarProyectoAEditar = async () => {
          let proy = await db.proyectos.get(proyectoAEditarId);
          if (!proy) {
            proy = await db.proyectos.where('codigo_legado').equals(proyectoAEditarId).first();
          }
          if (proy) {
            setCodigoProyecto(proy.codigo_legado || '');
            setNombreProyecto(proy.nombre_proyecto || '');
            setDescripcion(proy.descripcion || '');
            setEstadoProyecto(proy.estado_proyecto || '01_Backlog');
            setTipoIniciativa(proy.tipo_iniciativa || 'Hogar / Construcción');
            setMagnitudComplejidad(proy.magnitud_complejidad || 'Medium');
            setArquetipoProyecto(proy.arquetipo_proyecto || '1_Infraestructura');
            setMonedaBase(normalizarMonedaProyecto(proy.moneda_base));
            setPresupuestoTope(proy.presupuesto_tope ? String(proy.presupuesto_tope) : '');
            setFechaInicioPlan(proy.fecha_inicio_plan || '');
            setFechaFinPlan(proy.fecha_fin_plan || '');
            setNorthStarOKR(proy.north_star_okr || '');
            setCriteriosDoD(proy.criterios_aceptacion_dod || '');
            setEntregableTangible(proy.entregable_tangible_objeto || '');

            const clavesProyecto = new Set(
              [proy.codigo_legado, proy.id].filter(Boolean).map((v) => String(v).trim().toUpperCase())
            );

            const [hitosExistentes, todasTareas, todosGastos] = await Promise.all([
              db.hitos_wbs
                .where('proyecto_id')
                .equals(proy.codigo_legado)
                .or('proyecto_id')
                .equals(proy.id)
                .toArray(),
              db.tareas.toArray(),
              db.gastos.toArray()
            ]);

            hitosOriginalesIdsRef.current = new Set(hitosExistentes.map((h) => h.id));
            if (hitosExistentes.length > 0) {
              setHitosWiz(
                hitosExistentes.map((h) => ({
                  id: h.id,
                  codigo: h.codigo_legado,
                  nombre: h.nombre_elemento,
                  tipo:
                    h.tipo_elemento_wbs === 'HITO_MARCADOR'
                      ? 'HITO_MARCADOR'
                      : 'PAQUETE_TRABAJO',
                  wbsCode: h.wbs_code || '',
                  fase: h.fase_asociada || '',
                  pesoPct: (h.peso_pct || 0) <= 1 ? (h.peso_pct || 0) * 100 : (h.peso_pct || 0),
                  fechaLimite: h.fecha_limite || '',
                  presupuesto: h.presupuesto_asignado || 0
                }))
              );
            } else {
              setHitosWiz([]);
            }

            const tareasExistentes = todasTareas.filter((t) => {
              const cod = String(t.proyecto_codigo || '').trim().toUpperCase();
              if (!cod || !clavesProyecto.has(cod)) return false;
              return t.estado_tarea !== '05_Archivado' && !t.archivado;
            });
            tareasOriginalesIdsRef.current = new Set(tareasExistentes.map((t) => t.id));
            setTareasWiz(
              tareasExistentes.map((t) => ({
                id: t.id,
                codigo: t.codigo_legado,
                nombre: t.nombre_tarea_actividad,
                hitoCodigo: t.hito_codigo || '',
                prioridad: t.prioridad_eisenhower || '02_P2_Media',
                horasEstimadas: Number(t.horas_estimadas) || 0
              }))
            );

            const gastosExistentes = todosGastos.filter((g) => {
              const idP = String(g.id_proyecto || g.ID_Proyecto || '').trim().toUpperCase();
              const idOrig = String(g.id_origen_vinculado || '').trim().toUpperCase();
              return (Boolean(idP) && clavesProyecto.has(idP)) || (Boolean(idOrig) && clavesProyecto.has(idOrig));
            });
            gastosOriginalesIdsRef.current = new Set(gastosExistentes.map((g) => g.id));
            setGastosWiz(
              gastosExistentes.map((g) => ({
                id: g.id,
                codigo: g.codigo_legado,
                concepto: g.descripcion_gasto || 'Partida de gasto',
                monto: Number(g.monto_original ?? g.monto_pen ?? 0) || 0,
                categoria: g.categoria_gasto || 'Materiales / Recursos'
              }))
            );
          }
        };
        void cargarProyectoAEditar();
        setTabActiva('datos');
      } else {
        const initCorrelativo = async () => {
          const nuevoCodigo = await generarCodigoCorrelativoSeguro(db.proyectos, 'PRO', 3);
          setCodigoProyecto(nuevoCodigo);
        };
        void initCorrelativo();
        const hoy = formatFechaIsoLocal(new Date());
        setFechaInicioPlan(hoy);
        setFechaFinPlan('');
        setNombreProyecto(initialNombre?.trim() || '');
        setDescripcion(initialDescripcion?.trim() || '');
        setEstadoProyecto('01_Backlog');
        setEstadoPartida('Cero Absoluto (Greenfield)');
        setPerfilEjecutor('Ejecutor Directo');
        setRecursosMateriales('');
        setRestricciones('');
        setTipoIniciativa('Hogar / Construcción');
        setMagnitudComplejidad('Medium');
        setArquetipoProyecto('1_Infraestructura');
        setMonedaBase('PEN');
        setPresupuestoTope('');
        setNorthStarOKR('');
        setCriteriosDoD('');
        setEntregableTangible('');
        setMetodologia('');
        hitosOriginalesIdsRef.current = new Set();
        tareasOriginalesIdsRef.current = new Set();
        gastosOriginalesIdsRef.current = new Set();
        setHitosWiz([]);
        setTareasWiz([]);
        setGastosWiz([]);
        setTabActiva('datos');
      }
    }
  }, [abierto, proyectoAEditarId, initialNombre, initialDescripcion]);

  // Arquitecto IA: invocación real con streaming + validación interactiva
  const lanzarArquitectoIA = (instruccionRefinamiento?: string) => {
    if (proyectoAEditarId) return;
    const nombreLimpio = nombreProyecto.trim();
    if (!nombreLimpio) {
      setTabActiva('datos');
      setErrorMsg('Ingresa al menos el Nombre del Proyecto para que el Arquitecto IA diseñe el plan.');
      mostrarToastCobalt('Ingresa el Nombre del Proyecto antes de generar el plan con IA', 'error');
      return;
    }

    setErrorMsg(null);
    setErrorParseoIA(null);
    setPropuestaIA(null);
    setTabActiva('datos');

    const hoyLocal = formatFechaIsoLocal(new Date());
    const payload: Record<string, unknown> = {
      nombre: nombreLimpio,
      objetivo: descripcion.trim() || entregableTangible.trim() || nombreLimpio,
      tipo_iniciativa: tipoIniciativa,
      fecha_inicio: fechaInicioPlan || hoyLocal,
      fecha_fin: fechaFinPlan || '',
      presupuesto_tope: Number(presupuestoTope) || 0,
      moneda_base: monedaBase
    };
    if (instruccionRefinamiento && instruccionRefinamiento.trim().length > 0) {
      payload.instruccion_refinamiento = instruccionRefinamiento.trim();
    }

    void iniciarStreamIA('arquitecto_proyecto_completo', payload);
  };

  const aplicarPropuestaArquitectoAlWizard = (propuestaFinal: PropuestaArquitectoIA) => {
    const proyCode = codigoProyecto || 'PRO-999';
    const hitosConPesos = normalizarPesosPaquetesWP(propuestaFinal.hitos, true);
    const hitosSeleccionados = hitosConPesos.filter((h) => h.seleccionado);

    const mapaWpTempACodigo = new Map<string, string>();
    const nuevosHitos: HitoWizItem[] = hitosSeleccionados.map((h, index) => {
      const esMarcador = h.tipo_elemento_wbs === 'HITO_MARCADOR';
      const prefijo = esMarcador ? 'HIT' : 'WP';
      const codigoGenerado = `${prefijo}-${proyCode}-${String(index + 1).padStart(2, '0')}`;
      if (!esMarcador) {
        mapaWpTempACodigo.set(h.id_temp, codigoGenerado);
      }
      return {
        id: generateSafeUUID(),
        codigo: codigoGenerado,
        nombre: h.nombre_elemento,
        tipo: h.tipo_elemento_wbs,
        wbsCode: `1.${index + 1}`,
        fase: h.fase_asociada || 'Fase 1: Planificación',
        pesoPct: esMarcador ? 0 : h.peso_pct,
        fechaLimite: h.fecha_limite || fechaFinPlan || fechaInicioPlan,
        presupuesto: esMarcador ? 0 : h.presupuesto_asignado
      };
    });

    const tareasSeleccionadas = propuestaFinal.tareas.filter(
      (t) => t.seleccionado && mapaWpTempACodigo.has(t.hito_temp_id)
    );
    const nuevasTareas: TareaWizItem[] = tareasSeleccionadas.map((t, index) => ({
      id: generateSafeUUID(),
      codigo: `TAR-${proyCode}-${String(index + 1).padStart(2, '0')}`,
      nombre: t.nombre_tarea,
      hitoCodigo: mapaWpTempACodigo.get(t.hito_temp_id) || '',
      prioridad: mapearPrioridadIaATareaWiz(t.prioridad_eisenhower),
      horasEstimadas: t.horas_estimadas,
      fechaProgramada: t.fecha_programada
    }));

    const gastosSeleccionados = (propuestaFinal.gastos_estimados || []).filter(
      (g) => g.seleccionado && g.monto > 0
    );
    const nuevosGastos: GastoWizItem[] = gastosSeleccionados.map((g, index) => ({
      id: generateSafeUUID(),
      codigo: `GAS-${proyCode}-${String(index + 1).padStart(2, '0')}`,
      concepto: g.concepto,
      monto: g.monto,
      categoria: g.categoria || 'Materiales / Recursos'
    }));

    setHitosWiz(nuevosHitos);
    setTareasWiz(nuevasTareas);
    if (nuevosGastos.length > 0) {
      setGastosWiz(nuevosGastos);
    }
    if (propuestaFinal.north_star_okr.trim()) {
      setNorthStarOKR(propuestaFinal.north_star_okr.trim());
    }
    if (propuestaFinal.criterios_aceptacion_dod.trim()) {
      setCriteriosDoD(propuestaFinal.criterios_aceptacion_dod.trim());
    }

    setPropuestaIA(null);
    setErrorParseoIA(null);
    resetStreamIA();
    setTabActiva('hitos');
    mostrarToastCobalt(
      `Plan aplicado: ${nuevosHitos.length} elementos WBS y ${nuevasTareas.length} tareas cargadas`,
      'success'
    );
  };

  const agregarHito = (tipo: 'PAQUETE_TRABAJO' | 'HITO_MARCADOR') => {
    const num = hitosWiz.length + 1;
    const prefix = tipo === 'PAQUETE_TRABAJO' ? 'WP' : 'HIT';
    const nuevo: HitoWizItem = {
      id: generateSafeUUID(),
      codigo: `${prefix}-${codigoProyecto}-${String(num).padStart(2, '0')}`,
      nombre: `Nuevo ${tipo === 'PAQUETE_TRABAJO' ? 'Paquete de Trabajo' : 'Hito Marcador'}`,
      tipo,
      wbsCode: `1.${num}`,
      fase: '02_Ejecucion',
      pesoPct: 0,
      fechaLimite: fechaFinPlan || fechaInicioPlan,
      presupuesto: 0
    };
    setHitosWiz([...hitosWiz, nuevo]);
  };

  const eliminarHito = (id: string) => {
    setHitosWiz(hitosWiz.filter((h) => h.id !== id));
  };

  const agregarTarea = () => {
    const num = tareasWiz.length + 1;
    const nuevo: TareaWizItem = {
      id: generateSafeUUID(),
      codigo: `TAR-${codigoProyecto}-${String(num).padStart(2, '0')}`,
      nombre: 'Nueva Tarea Táctica',
      hitoCodigo: hitosWiz[0]?.codigo || '',
      prioridad: '02_P2_Media',
      horasEstimadas: 4
    };
    setTareasWiz([...tareasWiz, nuevo]);
  };

  const eliminarTarea = (id: string) => {
    setTareasWiz(tareasWiz.filter((t) => t.id !== id));
  };

  const agregarGasto = () => {
    const num = gastosWiz.length + 1;
    const nuevo: GastoWizItem = {
      id: generateSafeUUID(),
      codigo: `GAS-${codigoProyecto}-${String(num).padStart(2, '0')}`,
      concepto: 'Partida de gasto estimada',
      monto: 0,
      categoria: 'Materiales / Recursos'
    };
    setGastosWiz([...gastosWiz, nuevo]);
  };

  const eliminarGasto = (id: string) => {
    setGastosWiz(gastosWiz.filter((g) => g.id !== id));
  };

  const submitLockRef = useRef(false);

  const guardarProyecto = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!nombreProyecto.trim()) {
      setErrorMsg('Por favor ingresa el nombre del proyecto.');
      setTabActiva('datos');
      return;
    }
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setGuardando(true);
    setErrorMsg(null);
    try {
      const nowIso = new Date().toISOString();
      const hoyLocal = formatFechaIsoLocal(new Date());
      const presNum = Math.max(0, parseFloat(presupuestoTope) || 0);

      // MODO EDICIÓN
      if (proyectoAEditarId) {
        let targetId = proyectoAEditarId;
        let proyExistente = await db.proyectos.get(proyectoAEditarId);
        if (!proyExistente) {
          proyExistente = await db.proyectos.where('codigo_legado').equals(proyectoAEditarId).first();
          if (proyExistente) targetId = proyExistente.id;
        }
        const proyCodFinal = proyExistente?.codigo_legado || codigoProyecto;
        const userIdBase = proyExistente?.user_id || '00000000-0000-0000-0000-000000000001';

        const idsHitosActuales = new Set(hitosWiz.map((h) => h.id));
        const idsTareasActuales = new Set(tareasWiz.map((t) => t.id));
        const idsGastosActuales = new Set(gastosWiz.map((g) => g.id));

        const hitosEliminados = Array.from(hitosOriginalesIdsRef.current).filter(
          (id) => !idsHitosActuales.has(id)
        );
        const tareasEliminadas = Array.from(tareasOriginalesIdsRef.current).filter(
          (id) => !idsTareasActuales.has(id)
        );
        const gastosEliminados = Array.from(gastosOriginalesIdsRef.current).filter(
          (id) => !idsGastosActuales.has(id)
        );

        await db.transaction('rw', [db.proyectos, db.hitos_wbs, db.tareas, db.gastos], async () => {
          await db.proyectos.update(targetId, {
            nombre_proyecto: nombreProyecto.trim(),
            descripcion: descripcion.trim() || undefined,
            tipo_iniciativa: tipoIniciativa,
            categoria_tshirt:
              magnitudComplejidad === 'Light'
                ? 'S-Light'
                : magnitudComplejidad === 'Heavy'
                ? 'L-Heavy'
                : 'M-Medium',
            magnitud_complejidad: magnitudComplejidad,
            arquetipo_proyecto: arquetipoProyecto,
            estado_proyecto: estadoProyecto,
            moneda_base: monedaBase,
            presupuesto_tope: presNum,
            fecha_inicio_plan: fechaInicioPlan || undefined,
            fecha_fin_plan: fechaFinPlan || undefined,
            north_star_okr: northStarOKR.trim() || undefined,
            criterios_aceptacion_dod: criteriosDoD.trim() || undefined,
            entregable_tangible_objeto: entregableTangible.trim() || undefined,
            version: (proyExistente?.version || 1) + 1,
            updated_at: nowIso,
            sync_status: 'pending'
          });

          // Persistir altas/ediciones/bajas de Hitos WBS
          for (const hId of hitosEliminados) {
            await db.hitos_wbs.delete(hId);
          }
          for (const h of hitosWiz) {
            const pesoNorm = h.pesoPct > 1 ? h.pesoPct / 100 : h.pesoPct;
            if (hitosOriginalesIdsRef.current.has(h.id)) {
              const hitoPrev = await db.hitos_wbs.get(h.id);
              await db.hitos_wbs.update(h.id, {
                codigo_legado: h.codigo,
                tipo_elemento_wbs: h.tipo,
                wbs_code: h.wbsCode,
                fase_asociada: h.fase,
                nombre_elemento: h.nombre,
                peso_pct: pesoNorm,
                fecha_limite: h.fechaLimite || fechaFinPlan || hoyLocal,
                presupuesto_asignado: h.presupuesto,
                version: (hitoPrev?.version || 1) + 1,
                updated_at: nowIso,
                sync_status: 'pending'
              });
            } else {
              const hitoRecord: HitoWbsRecord = {
                id: h.id,
                user_id: userIdBase,
                codigo_legado: h.codigo,
                proyecto_id: proyCodFinal,
                tipo_elemento_wbs: h.tipo,
                wbs_code: h.wbsCode,
                fase_asociada: h.fase,
                nombre_elemento: h.nombre,
                estado: '01_Pendiente',
                peso_pct: pesoNorm,
                fecha_limite: h.fechaLimite || fechaFinPlan || hoyLocal,
                presupuesto_asignado: h.presupuesto,
                updated_at: nowIso,
                version: 1,
                sync_status: 'pending'
              };
              await db.hitos_wbs.add(hitoRecord);
            }
          }

          // Persistir altas/ediciones/bajas de Tareas
          for (const tId of tareasEliminadas) {
            await db.tareas.delete(tId);
          }
          for (const t of tareasWiz) {
            if (tareasOriginalesIdsRef.current.has(t.id)) {
              const tareaPrev = await db.tareas.get(t.id);
              await db.tareas.update(t.id, {
                codigo_legado: t.codigo,
                hito_codigo: t.hitoCodigo || undefined,
                nombre_tarea_actividad: t.nombre,
                prioridad_eisenhower: t.prioridad,
                horas_estimadas: t.horasEstimadas,
                version: (tareaPrev?.version || 1) + 1,
                updated_at: nowIso,
                sync_status: 'pending'
              });
            } else {
              const tareaRecord: TareaRecord = {
                id: t.id,
                user_id: userIdBase,
                codigo_legado: t.codigo,
                proyecto_codigo: proyCodFinal,
                hito_codigo: t.hitoCodigo || undefined,
                nombre_tarea_actividad: t.nombre,
                estado_tarea: '01_Backlog',
                prioridad_eisenhower: t.prioridad,
                horas_estimadas: t.horasEstimadas,
                horas_reales: 0,
                fecha_programada: fechaInicioPlan || hoyLocal,
                updated_at: nowIso,
                sync_status: 'pending'
              };
              await db.tareas.add(tareaRecord);
            }
          }

          // Persistir altas/ediciones/bajas de Gastos
          for (const gId of gastosEliminados) {
            await db.gastos.delete(gId);
          }
          for (const g of gastosWiz) {
            const { monedaOriginal, tipoCambio, montoPen } = calcularMontoPenPorMoneda(g.monto, monedaBase);
            if (gastosOriginalesIdsRef.current.has(g.id)) {
              const gastoPrev = await db.gastos.get(g.id);
              await db.gastos.update(g.id, {
                codigo_legado: g.codigo,
                categoria_gasto: g.categoria,
                monto_original: g.monto,
                moneda_original: monedaOriginal,
                tipo_cambio: tipoCambio,
                monto_pen: montoPen,
                descripcion_gasto: g.concepto,
                version: (gastoPrev?.version || 1) + 1,
                updated_at: nowIso,
                sync_status: 'pending'
              });
            } else {
              const gastoRecord: GastoRecord = {
                id: g.id,
                user_id: userIdBase,
                codigo_legado: g.codigo,
                id_proyecto: proyCodFinal,
                tipo_origen: 'PROYECTO',
                id_origen_vinculado: proyCodFinal,
                categoria_gasto: g.categoria,
                fecha_gasto: fechaInicioPlan || hoyLocal,
                monto_original: g.monto,
                moneda_original: monedaOriginal,
                tipo_cambio: tipoCambio,
                monto_pen: montoPen,
                descripcion_gasto: g.concepto,
                estado_pago: 'PROGRAMADO',
                metodo_pago: 'Transferencia',
                updated_at: nowIso,
                sync_status: 'pending'
              };
              await db.gastos.add(gastoRecord);
            }
          }
        });

        for (const hId of hitosEliminados) {
          await registrarTombstone('hitos_wbs', hId);
        }
        for (const tId of tareasEliminadas) {
          await registrarTombstone('tareas', tId);
        }
        for (const gId of gastosEliminados) {
          await registrarTombstone('gastos', gId);
        }

        syncManager.syncPendingRecords().catch((err) => {
          console.warn('[ModalNuevoProyecto] Error al sincronizar cambios de edición:', err);
        });

        mostrarToastCobalt('Proyecto actualizado con éxito', 'success', 2500);
        if (onProyectoCreado) {
          onProyectoCreado(proyCodFinal);
        }
        onCerrar();
        return;
      }

      // MODO CREACIÓN NUEVO
      const pId = generateSafeUUID();

      const nuevoProyecto: ProyectoRecord = {
        id: pId,
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoProyecto,
        nombre_proyecto: nombreProyecto.trim(),
        descripcion: descripcion.trim() || undefined,
        tipo_iniciativa: tipoIniciativa,
        categoria_tshirt: magnitudComplejidad === 'Light' ? 'S-Light' : magnitudComplejidad === 'Heavy' ? 'L-Heavy' : 'M-Medium',
        magnitud_complejidad: magnitudComplejidad,
        arquetipo_proyecto: arquetipoProyecto,
        estado_proyecto: estadoProyecto,
        avance_real_pct: 0,
        fecha_inicio_plan: fechaInicioPlan || undefined,
        fecha_fin_plan: fechaFinPlan || undefined,
        moneda_base: monedaBase,
        presupuesto_tope: presNum,
        costo_ejecutado_real_pen: 0,
        costo_ejecutado_real_usd: 0,
        north_star_okr: northStarOKR.trim() || undefined,
        criterios_aceptacion_dod: criteriosDoD.trim() || undefined,
        entregable_tangible_objeto: entregableTangible.trim() || undefined,
        health_status: 'Saludable',
        updated_at: nowIso,
        sync_status: 'pending'
      };

      await db.transaction('rw', [db.proyectos, db.hitos_wbs, db.tareas, db.gastos], async () => {
        await db.proyectos.add(nuevoProyecto);

        // Guardar hitos
        for (const h of hitosWiz) {
          const hitoRecord: HitoWbsRecord = {
            id: h.id,
            user_id: '00000000-0000-0000-0000-000000000001',
            codigo_legado: h.codigo,
            proyecto_id: codigoProyecto,
            tipo_elemento_wbs: h.tipo,
            wbs_code: h.wbsCode,
            fase_asociada: h.fase,
            nombre_elemento: h.nombre,
            estado: '01_Pendiente',
            peso_pct: h.pesoPct > 1 ? h.pesoPct / 100 : h.pesoPct,
            fecha_limite: h.fechaLimite || fechaFinPlan || hoyLocal,
            presupuesto_asignado: h.presupuesto,
            updated_at: nowIso,
            version: 1,
            sync_status: 'pending'
          };
          await db.hitos_wbs.add(hitoRecord);
        }

        // Guardar tareas
        for (const t of tareasWiz) {
          const tareaRecord: TareaRecord = {
            id: t.id,
            user_id: '00000000-0000-0000-0000-000000000001',
            codigo_legado: t.codigo,
            proyecto_codigo: codigoProyecto,
            hito_codigo: t.hitoCodigo || undefined,
            nombre_tarea_actividad: t.nombre,
            estado_tarea: '01_Backlog',
            prioridad_eisenhower: t.prioridad,
            horas_estimadas: t.horasEstimadas,
            horas_reales: 0,
            fecha_programada: t.fechaProgramada || fechaInicioPlan || hoyLocal,
            updated_at: nowIso,
            sync_status: 'pending'
          };
          await db.tareas.add(tareaRecord);
        }

        // Guardar gastos si existen
        for (const g of gastosWiz) {
          const { monedaOriginal, tipoCambio, montoPen } = calcularMontoPenPorMoneda(g.monto, monedaBase);
          const gastoRecord: GastoRecord = {
            id: g.id,
            user_id: '00000000-0000-0000-0000-000000000001',
            codigo_legado: g.codigo,
            id_proyecto: codigoProyecto,
            tipo_origen: 'PROYECTO',
            id_origen_vinculado: codigoProyecto,
            categoria_gasto: g.categoria,
            fecha_gasto: fechaInicioPlan || hoyLocal,
            monto_original: g.monto,
            moneda_original: monedaOriginal,
            tipo_cambio: tipoCambio,
            monto_pen: montoPen,
            descripcion_gasto: g.concepto,
            estado_pago: 'PROGRAMADO',
            metodo_pago: 'Transferencia',
            updated_at: nowIso,
            sync_status: 'pending'
          };
          await db.gastos.add(gastoRecord);
        }
      });

      syncManager.syncPendingRecords().catch((err) => {
        console.warn('[ModalNuevoProyecto] Error al sincronizar registros pendientes:', err);
      });

      if (onProyectoCreado) {
        onProyectoCreado(codigoProyecto);
      }
      onCerrar();
    } catch (err) {
      console.error('Error al guardar proyecto:', err);
      setErrorMsg('Error al guardar proyecto en base de datos local.');
    } finally {
      submitLockRef.current = false;
      setGuardando(false);
    }
  };

  // Atajos de teclado: Escape para cerrar, Ctrl+Enter / Cmd+Enter para guardar
  useEffect(() => {
    if (!abierto) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        onCerrar();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        guardarProyecto();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [abierto, onCerrar, guardarProyecto]);

  return (
    <ModalMotionShell
      isOpen={abierto}
      onClose={onCerrar}
      id="modal-proyecto-wizard"
      cardId="modal-proyecto-wizard-card"
      ariaLabel={proyectoAEditarId ? 'Editar Proyecto' : 'Nuevo Proyecto'}
      backdropClassName="fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      cardClassName="w-full max-w-4xl max-h-[92dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-800/60 shadow-cobalt-2 relative bg-[#0D1526] text-slate-100"
    >
        {/* CABECERA PRINCIPAL (STICKY) CON BOTÓN ÚNICO DE IA */}
        <div className="shrink-0 px-5 sm:px-6 py-3.5 border-b border-slate-800 flex flex-wrap justify-between items-center bg-[#0A101D] gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-600 to-cyan-500 flex items-center justify-center text-white shadow-md shadow-sky-950/40 shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-black text-slate-100 text-sm md:text-base">
                  {proyectoAEditarId ? `Editar Proyecto: ${codigoProyecto || ''}` : 'Nuevo Proyecto & Estructura WBS'}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono tabular-nums font-extrabold bg-sky-500/10 text-sky-400 border border-sky-500/30">
                  {codigoProyecto || 'PRO-XXX'}
                </span>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-800/60 text-slate-300 border border-slate-700/60">
                  {proyectoAEditarId ? 'Modo Edición' : 'Asistido por IA'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Define los datos clave o genera la estructura completa (Hitos, Tareas y Gastos) con asistencia inteligente
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!proyectoAEditarId && tabActiva !== 'datos' && (
              <button
                type="button"
                onClick={() => lanzarArquitectoIA()}
                disabled={estadoStreamIA === 'streaming'}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 font-bold text-xs flex items-center gap-1.5 border border-sky-500/35 transition-colors cursor-pointer disabled:opacity-50"
                title="Abrir Arquitecto IA y diseñar estructura WBS"
              >
                <Sparkles className="w-3.5 h-3.5 text-sky-300 shrink-0" strokeWidth={1.75} />
                <span className="hidden sm:inline">Arquitecto IA</span>
              </button>
            )}
            <button
              type="button"
              onClick={onCerrar}
              className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 p-2 sm:p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              title="Cerrar ventana"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* NAVEGACIÓN POR PESTAÑAS STICKY CON MICRO-INTERACCIONES */}
        <div className="sticky top-0 z-20 px-6 py-2 bg-[#090E1A] border-b border-slate-800 flex items-center gap-2 shrink-0 overflow-x-auto text-xs font-bold custom-scrollbar">
          {(
            [
              { id: 'datos', label: 'General', icono: LayoutTemplate },
              { id: 'hitos', label: 'Estructura WBS', icono: Network, count: hitosWiz.length },
              { id: 'tareas', label: 'Tareas', icono: ListTodo, count: tareasWiz.length },
              { id: 'gastos', label: 'Presupuesto', icono: Wallet, count: gastosWiz.length }
            ] as Array<{
              id: 'datos' | 'hitos' | 'tareas' | 'gastos';
              label: string;
              icono: typeof LayoutTemplate;
              count?: number;
            }>
          ).map((tab) => {
            const IconoTab = tab.icono;
            const esActivo = tabActiva === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTabActiva(tab.id)}
                className={`relative px-3.5 py-2 rounded-xl transition-colors duration-150 flex items-center gap-2 font-bold shrink-0 cursor-pointer active:scale-95 ${
                  esActivo
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                }`}
              >
                {esActivo && (
                  <motion.div
                    layoutId="tab-indicator-proyecto"
                    className="absolute inset-0 bg-sky-500 rounded-xl shadow-sm shadow-sky-950/50"
                    transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                  />
                )}
                <span className="relative z-10 flex items-center gap-1.5">
                  <IconoTab className={`w-3.5 h-3.5 ${esActivo ? 'text-white' : 'text-slate-400'}`} strokeWidth={1.75} />
                  <span>{tab.label}</span>
                  {typeof tab.count === 'number' && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                        esActivo ? 'bg-sky-950/60 text-white border border-sky-300/30' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {/* CUERPO PRINCIPAL CON SCROLL INDEPENDIENTE */}
        <form
          id="form-wizard-proyecto"
          className="flex-1 overflow-y-auto max-h-[68vh] p-4 md:p-6 custom-scrollbar bg-[#040711] space-y-4 text-xs"
          onSubmit={guardarProyecto}
        >
          {/* TAB 1: DATOS GENERALES */}
          {tabActiva === 'datos' && (
            <div className="space-y-4">
              {/* ARQUITECTO IA (CAPTURA EXPRESS) — SOLO EN MODO CREACIÓN */}
              {!proyectoAEditarId && (
                <div className="space-y-3">
                  <div className="p-4 bg-[#0D1526] border border-sky-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_10px_25px_-5px_rgba(2,6,23,0.8),0_8px_10px_-6px_rgba(30,58,138,0.18)]">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0 mt-0.5">
                        <Sparkles className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
                      </div>
                      <div className="text-[11px] leading-relaxed text-slate-300 min-w-0">
                        <p className="font-extrabold text-slate-100 text-xs">
                          Arquitecto IA (Captura Express)
                        </p>
                        <p className="mt-0.5">
                          Completa el <strong className="text-sky-300 font-semibold">Nombre</strong>,{' '}
                          <strong className="text-sky-300 font-semibold">Descripción / Objetivo</strong> y (opcional) fechas/presupuesto. La IA propondrá OKR, DoD, WBS (100% normalizado) y tareas listas para validar antes de guardar.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {estadoStreamIA === 'streaming' ? (
                        <button
                          type="button"
                          onClick={abortarStreamIA}
                          className="min-h-[44px] px-4 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-bold text-xs border border-rose-500/35 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer w-full sm:w-auto"
                        >
                          <Square className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span>Detener</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id="btn-ia-generar-propuesta"
                          onClick={() => lanzarArquitectoIA()}
                          className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-sky-500 via-indigo-500 to-sky-400 hover:from-sky-400 hover:to-indigo-400 text-white font-bold text-xs shadow-md shadow-sky-950/60 inline-flex items-center justify-center gap-2 border border-sky-300/40 transition-[transform,box-shadow] duration-150 active:scale-[0.98] cursor-pointer w-full sm:w-auto"
                        >
                          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" strokeWidth={1.75} />
                          <span>Diseñar Plan con IA</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* INDICADOR DE PROGRESO EN STREAMING */}
                  {estadoStreamIA === 'streaming' && (
                    <div className="p-3.5 rounded-2xl bg-[#0D1526] border border-sky-500/30 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Loader2
                          className="w-4 h-4 text-sky-400 animate-spin shrink-0"
                          strokeWidth={1.75}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-100">
                            Diseñando estructura WBS, hitos y tareas operativas...
                          </p>
                          <p className="text-[11px] text-slate-400 truncate">
                            Validando pesos porcentuales (100%) y vínculo exclusivo a paquetes de trabajo
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-lg bg-[#040711] border border-slate-800/60 text-[10px] font-mono tabular-nums text-sky-300 shrink-0">
                        {textoStreamIA.length} chars
                      </span>
                    </div>
                  )}

                  {/* ERROR CONTROLADO DE PARSEO IA */}
                  {errorParseoIA && estadoStreamIA !== 'streaming' && (
                    <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                      <span>{errorParseoIA}</span>
                      <button
                        type="button"
                        onClick={() => lanzarArquitectoIA()}
                        className="min-h-[36px] px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-100 font-bold text-[11px] border border-amber-400/30 cursor-pointer"
                      >
                        Reintentar
                      </button>
                    </div>
                  )}

                  {/* PANEL INTERACTIVO DE VALIDACIÓN ANTES DE APLICAR */}
                  {propuestaIA && estadoStreamIA !== 'streaming' && (
                    <PanelValidacionArquitectoIA
                      propuesta={propuestaIA}
                      isFallback={iaEsFallback}
                      monedaBase={monedaBase}
                      cargandoRefinamiento={false}
                      onChangePropuesta={setPropuestaIA}
                      onRefinar={(instruccion) => lanzarArquitectoIA(instruccion)}
                      onAplicar={aplicarPropuestaArquitectoAlWizard}
                      onDescartar={() => {
                        setPropuestaIA(null);
                        setErrorParseoIA(null);
                        resetStreamIA();
                      }}
                    />
                  )}
                </div>
              )}

              {/* BANNER GLASSMORPHISM DE CLASIFICACIÓN ADAPTATIVA IA */}
              <div
                id="wiz-ia-clasificacion-banner"
                className="relative overflow-hidden p-4 bg-gradient-to-br from-[#0D1526]/95 via-[#0c1427]/90 to-[#101c36]/95 border border-sky-500/30 rounded-2xl shadow-[0_8px_32px_rgba(2,6,23,0.8),0_0_20px_rgba(56,189,248,0.1)] backdrop-blur-xl space-y-2.5"
              >
                {/* Destello ambiental en esquina */}
                <div className="absolute -top-10 -right-10 w-28 h-28 bg-sky-400/10 rounded-full blur-2xl pointer-events-none" />

                <div className="flex flex-wrap items-center justify-between gap-2.5 relative z-10">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                      <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse" strokeWidth={1.75} />
                    </div>
                    <span className="font-extrabold text-xs text-slate-100 tracking-tight">
                      Clasificación Adaptativa IA
                    </span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping shrink-0" />
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    {/* Píldora Arquetipo con Ícono Mapeado */}
                    <span
                      id="wiz-badge-arquetipo-sugerido"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30 shadow-xs"
                    >
                      {arquetipoInfo?.icono && (
                        <arquetipoInfo.icono className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                      )}
                      <span>{arquetipoInfo?.etiqueta || arquetipoProyecto}</span>
                    </span>

                    {/* Píldora Magnitud con Badge T-Shirt Mapeado */}
                    <span
                      id="wiz-badge-magnitud-sugerida"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/30 shadow-xs"
                    >
                      <span className="font-mono font-bold text-[10px] px-1.5 py-0.5 rounded bg-teal-950/70 border border-teal-400/40 text-teal-300">
                        {magnitudInfo?.badge || 'M'}
                      </span>
                      <span>{magnitudInfo?.etiqueta || magnitudComplejidad}</span>
                    </span>
                  </div>
                </div>

                <p id="wiz-texto-justificacion-clasificacion" className="text-[11px] leading-relaxed text-slate-400 relative z-10">
                  Estructura inferida automáticamente según el alcance, complejidad estimada y recursos definidos.
                </p>
              </div>

              <div className="bg-[#0D1526] rounded-2xl border border-slate-800/80 p-5 shadow-2xs space-y-4">
                {/* Código PRO-XXX (solo lectura informativo) y Nombre del Proyecto */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-bold text-slate-200 flex items-center gap-1.5">
                        <span>Código</span>
                      </span>
                    </div>
                    <div className="w-full rounded-xl border border-slate-800/40 bg-[#040711]/50 px-3 py-2.5 flex items-center justify-between cursor-default">
                      <span className="font-mono tabular-nums text-xs font-semibold text-sky-400/90 select-all">
                        {codigoProyecto || 'PRO-XXX'}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">
                        Auto
                      </span>
                    </div>
                  </div>
                  <div className="sm:col-span-3">
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="font-bold text-slate-200 flex items-center gap-1.5">
                        <span>Nombre del Proyecto</span>
                        <span className="text-rose-500 font-bold">*</span>
                      </label>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/30">
                        Requerido
                      </span>
                    </div>
                    <input
                      type="text"
                      id="wiz-nombreProyecto"
                      required
                      value={nombreProyecto}
                      onChange={(e) => {
                        setNombreProyecto(e.target.value);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder="Ej: Construcción de segundo piso / Lanzamiento de Tienda Online / Certificación PMP"
                      className="w-full border border-slate-800 bg-slate-900/60 rounded-xl p-2.5 font-bold outline-none text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:ring-1 focus:ring-sky-500/50"
                    />
                    {/* Contenedor Anti-CLS con altura fija reservada */}
                    <div className="min-h-[22px] flex items-center mt-1">
                      <p
                        className={`text-rose-400 text-xs font-semibold transition-opacity duration-200 ${
                          errorMsg && tabActiva === 'datos' ? 'opacity-100' : 'opacity-0 pointer-events-none'
                        }`}
                      >
                        {errorMsg || ''}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Descripción / Alcance */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-bold text-slate-200">
                      Descripción / Alcance / Problema a Resolver
                    </label>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800/60 text-slate-300 border border-slate-700/60">
                      Recomendado
                    </span>
                  </div>

                  {/* Micro-guía de contexto ideal */}
                  <div className="mb-2 p-2.5 bg-[#040711] border border-dashed border-slate-800 rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-300">
                    <div className="flex items-start gap-1.5">
                      <span className="text-sky-400 font-bold">1.</span>
                      <div><strong className="text-slate-100">Resultado:</strong> Entregable final tangible, obra, producto o servicio concluido.</div>
                    </div>
                    <div className="flex items-start gap-1.5">
                      <span className="text-amber-400 font-bold">2.</span>
                      <div><strong className="text-slate-100">Restricciones:</strong> Plazos límite, presupuesto disponible o trámites externos.</div>
                    </div>
                    <div className="flex items-start gap-1.5">
                      <span className="text-emerald-400 font-bold">3.</span>
                      <div><strong className="text-slate-100">Enfoque:</strong> Ejecución propia, con contratistas o colaborativa.</div>
                    </div>
                  </div>

                  <textarea
                    id="wiz-descripcion"
                    rows={3}
                    value={descripcion}
                    onChange={(e) => setDescripcion(e.target.value)}
                    placeholder="Describe el objetivo, entregables esperados, contexto operativo y condiciones clave..."
                    className="w-full border border-slate-800 bg-slate-900/60 rounded-xl p-2.5 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/50 text-xs"
                  />
                </div>

                {/* Contexto Operativo de Ejecución */}
                <div className="p-4 bg-[#0A101D] rounded-2xl border border-slate-800/80 space-y-3">
                  <h5 className="font-extrabold text-slate-100 text-xs">
                    Contexto Operativo de Ejecución
                  </h5>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Estado de partida */}
                    <div>
                      <label className="font-semibold text-slate-300 text-[11px] block mb-1">
                        1. Estado Actual de Partida
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        {OPCIONES_ESTADO_PARTIDA.map((opt) => {
                          const IconoOpt = opt.icono;
                          const esActivo = estadoPartida === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setEstadoPartida(opt.id)}
                              className={`p-2 rounded-xl border text-left transition-[transform,color,background-color,border-color] duration-150 font-semibold cursor-pointer flex items-center gap-2 active:scale-95 ${
                                esActivo
                                  ? 'border-sky-500 bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/30 shadow-[0_0_12px_rgba(56,189,248,0.15)]'
                                  : 'border-slate-800 bg-[#040711] text-slate-300 hover:border-slate-700 hover:bg-[#070c18]'
                              }`}
                            >
                              <IconoOpt className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                              <div className="flex flex-col min-w-0">
                                <span className="truncate leading-tight text-xs">{opt.titulo}</span>
                                <span className="text-[10px] text-slate-400 truncate font-normal">{opt.subtitulo}</span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Modalidad Ejecutor */}
                    <div>
                      <label className="font-semibold text-slate-300 text-[11px] block mb-1">
                        2. Modalidad o Rol del Ejecutor
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        {[
                          'Ejecutor Directo',
                          'Con Contratistas',
                          'Equipo Colaborativo',
                          'Consultor / Asesor'
                        ].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setPerfilEjecutor(opt)}
                            className={`p-2 rounded-xl border text-left transition font-semibold cursor-pointer truncate ${
                              perfilEjecutor === opt
                                ? 'border-sky-500 bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/30'
                                : 'border-slate-800 bg-[#040711] text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="font-semibold text-slate-300 text-[11px] block mb-1">
                        3. Recursos o Materiales Clave
                      </label>
                      <input
                        type="text"
                        value={recursosMateriales}
                        onChange={(e) => setRecursosMateriales(e.target.value)}
                        placeholder="Ej. Contratista y ferretería / Notaría / React & Supabase..."
                        className="w-full border border-slate-800 bg-[#040711] rounded-xl p-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
                      />
                    </div>
                    <div>
                      <label className="font-semibold text-slate-300 text-[11px] block mb-1">
                        4. Restricciones Críticas & Trámites
                      </label>
                      <input
                        type="text"
                        value={restricciones}
                        onChange={(e) => setRestricciones(e.target.value)}
                        placeholder="Ej: Licencia municipal / Presupuesto tope estricto..."
                        className="w-full border border-slate-800 bg-[#040711] rounded-xl p-2 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Metodología / Enfoque de Ejecución */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-semibold text-slate-300 flex items-center gap-1.5">
                      <span>Metodología / Enfoque de Ejecución</span>
                    </label>
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                      Inferencia Automática
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {[
                      { id: '', label: 'Automático' },
                      { id: 'Scrum / Ágil', label: 'Scrum / Ágil' },
                      { id: 'Cascada / Tradicional', label: 'Faseado / Cascada' },
                      { id: 'Iterativo / Kanban', label: 'Iterativo / Kanban' }
                    ].map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setMetodologia(m.id)}
                        className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition cursor-pointer flex items-center gap-1.5 active:scale-98 ${
                          metodologia === m.id
                            ? 'border-sky-500 bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/30 font-bold'
                            : 'border-slate-800 bg-[#040711] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <span>{m.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tipo de Iniciativa */}
                <div>
                  <label className="font-semibold text-slate-300 block mb-1.5">
                    Tipo de Iniciativa
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      'Hogar / Construcción',
                      'Negocio',
                      'Salud / Bienestar',
                      'Inversiones',
                      'Desarrollo Web',
                      'Profesional',
                      'Marketing',
                      'Infraestructura'
                    ].map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setTipoIniciativa(opt)}
                        className={`p-2 rounded-xl border text-left transition font-semibold cursor-pointer truncate ${
                          tipoIniciativa === opt
                            ? 'border-sky-500 bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/30'
                            : 'border-slate-800 bg-[#040711] text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Magnitud / T-Shirt & Arquetipo & Estado */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <SelectIconicoCobalt
                    label="Magnitud (T-Shirt)"
                    valor={magnitudComplejidad}
                    onChange={(val) => setMagnitudComplejidad(val)}
                    opciones={OPCIONES_MAGNITUD}
                  />

                  <SelectIconicoCobalt
                    label="Arquetipo de Proyecto"
                    valor={arquetipoProyecto}
                    onChange={(val) => setArquetipoProyecto(val)}
                    opciones={OPCIONES_ARQUETIPO}
                  />

                  <SelectIconicoCobalt
                    label="Estado del Proyecto"
                    valor={estadoProyecto}
                    onChange={(val) => setEstadoProyecto(val)}
                    opciones={proyectoAEditarId ? OPCIONES_ESTADO_PROYECTO : OPCIONES_ESTADO_PROYECTO_CREACION}
                  />
                </div>

                {/* Moneda y Presupuesto */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-300 block mb-1.5">
                      Moneda Base
                    </label>
                    <div className="grid grid-cols-3 gap-1.5 text-xs">
                      {(['PEN', 'USD', 'EUR'] as const).map((mon) => (
                        <button
                          key={mon}
                          type="button"
                          onClick={() => setMonedaBase(mon)}
                          className={`py-2 px-2 rounded-xl border text-center font-bold cursor-pointer transition ${
                            monedaBase === mon
                              ? 'border-sky-500 bg-sky-500/10 text-sky-300 ring-1 ring-sky-500/30'
                              : 'border-slate-800 bg-[#040711] text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {mon}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="font-semibold text-slate-300 block mb-1.5">
                      Presupuesto Estimado / Tope (BAC)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 font-mono">
                        {monedaBase === 'USD' ? '$' : monedaBase === 'EUR' ? '€' : 'S/.'}
                      </span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={presupuestoTope}
                        onKeyDown={bloquearTeclasNoNumericasPositivas}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === '' || (!raw.startsWith('-') && Number(raw) >= 0)) {
                            setPresupuestoTope(raw);
                          }
                        }}
                        placeholder="0.00"
                        className="w-full border border-slate-800 bg-slate-900/60 rounded-xl py-2 pl-9 pr-3 font-mono tabular-nums text-slate-100 font-bold text-xs outline-none focus:border-sky-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Fechas Planificadas */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <InputFechaCobalt
                    label="Fecha Inicio Plan"
                    value={fechaInicioPlan}
                    onChange={setFechaInicioPlan}
                    className="p-2.5 rounded-xl text-xs"
                  />
                  <InputFechaCobalt
                    label="Fecha Fin Estimada"
                    value={fechaFinPlan}
                    onChange={setFechaFinPlan}
                    className="p-2.5 rounded-xl text-xs"
                  />
                </div>
              </div>

              {/* Gobernanza & Metas */}
              <div className="bg-[#0D1526] rounded-2xl border border-slate-800/80 p-5 shadow-2xs space-y-3.5">
                <h4 className="font-bold text-slate-200 text-xs">
                  Gobernanza & Criterios de Aceptación
                </h4>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    North Star OKR (Objetivo Estratégico)
                  </label>
                  <input
                    type="text"
                    value={northStarOKR}
                    onChange={(e) => setNorthStarOKR(e.target.value)}
                    placeholder="Lograr la implementación exitosa en tiempo y forma..."
                    className="w-full border border-slate-800 bg-slate-900/60 rounded-xl p-2.5 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Entregable Tangible / Objeto Final
                  </label>
                  <input
                    type="text"
                    value={entregableTangible}
                    onChange={(e) => setEntregableTangible(e.target.value)}
                    placeholder="Documento, obra física o producto funcional verificable..."
                    className="w-full border border-slate-800 bg-slate-900/60 rounded-xl p-2.5 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Criterios de Aceptación (Definition of Done - DoD)
                  </label>
                  <textarea
                    rows={2}
                    value={criteriosDoD}
                    onChange={(e) => setCriteriosDoD(e.target.value)}
                    placeholder="1. Pruebas superadas. 2. Repositorio en Drive. 3. Balance financiero cuadrado."
                    className="w-full border border-slate-800 bg-slate-900/60 rounded-xl p-2.5 text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: HITOS */}
          {tabActiva === 'hitos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#0D1526] rounded-xl border border-slate-800 shadow-2xs">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-400">Total Hitos:</span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums font-bold bg-slate-800 text-slate-300 border border-slate-700">
                    {hitosWiz.length}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => agregarHito('PAQUETE_TRABAJO')}
                    className="px-3 py-1.5 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 hover:border-sky-400 rounded-xl font-bold text-xs shadow-sm shadow-sky-950/40 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 hover:shadow-[0_0_15px_rgba(56,189,248,0.2)] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Briefcase className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                    <span>Nuevo Paquete</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => agregarHito('HITO_MARCADOR')}
                    className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 hover:border-amber-400 rounded-xl font-bold text-xs shadow-sm shadow-amber-950/40 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 hover:shadow-[0_0_15px_rgba(245,158,11,0.2)] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5 text-amber-400 shrink-0" strokeWidth={1.75} />
                    <span>Nuevo Hito</span>
                  </button>
                </div>
              </div>

              {hitosWiz.length === 0 ? (
                <div className="text-center py-10 bg-[#0D1526]/40 rounded-xl border border-slate-800 text-slate-400">
                  <p className="font-bold">No hay hitos agregados aún.</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Agrega un paquete de trabajo o genera la estructura completa con IA.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {hitosWiz.map((h, idx) => (
                    <div
                      key={h.id}
                      className="p-3 bg-[#0D1526] rounded-xl border border-slate-800/80 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {h.codigo}
                        </span>
                        <input
                          type="text"
                          value={h.nombre}
                          onChange={(e) => {
                            const copy = [...hitosWiz];
                            copy[idx].nombre = e.target.value;
                            setHitosWiz(copy);
                          }}
                          className="font-bold text-slate-200 bg-transparent border-b border-transparent hover:border-slate-600 focus:border-sky-500 outline-none flex-1 min-w-[140px] text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">Peso %:</span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          inputMode="decimal"
                          value={h.pesoPct}
                          onKeyDown={bloquearTeclasNoNumericasPositivas}
                          onChange={(e) => {
                            const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                            setHitosWiz((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, pesoPct: val } : item))
                            );
                          }}
                          className="w-16 p-1 rounded bg-[#040711] border border-slate-800 text-center font-mono tabular-nums font-bold text-xs text-slate-100 outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => eliminarHito(h.id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: TAREAS */}
          {tabActiva === 'tareas' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#0D1526] rounded-xl border border-slate-800 shadow-2xs">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-400">Total Tareas:</span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums font-bold bg-slate-800 text-slate-300 border border-slate-700">
                    {tareasWiz.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={agregarTarea}
                  className="px-3 py-1.5 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 border border-sky-500/40 hover:border-sky-400 rounded-xl font-bold text-xs shadow-sm shadow-sky-950/40 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 hover:shadow-[0_0_15px_rgba(56,189,248,0.2)] flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                  <span>Añadir Tarea</span>
                </button>
              </div>

              {tareasWiz.length === 0 ? (
                <div className="text-center py-10 bg-[#0D1526]/40 rounded-xl border border-slate-800 text-slate-400">
                  <p className="font-bold">No hay tareas agregadas aún.</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Crea tareas accionables vinculadas a tus hitos o deja que la IA las genere.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {tareasWiz.map((t, idx) => (
                    <div
                      key={t.id}
                      className="p-3 bg-[#0D1526] rounded-xl border border-slate-800/80 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {t.codigo}
                        </span>
                        <input
                          type="text"
                          value={t.nombre}
                          onChange={(e) => {
                            const copy = [...tareasWiz];
                            copy[idx].nombre = e.target.value;
                            setTareasWiz(copy);
                          }}
                          className="font-semibold text-slate-200 bg-transparent border-b border-transparent hover:border-slate-600 focus:border-sky-500 outline-none flex-1 min-w-[140px] text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">Horas:</span>
                        <input
                          type="number"
                          min="0"
                          inputMode="decimal"
                          value={t.horasEstimadas}
                          onKeyDown={bloquearTeclasNoNumericasPositivas}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setTareasWiz((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, horasEstimadas: val } : item))
                            );
                          }}
                          className="w-14 p-1 rounded bg-[#040711] border border-slate-800 text-center font-mono tabular-nums font-bold text-xs text-slate-100 outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => eliminarTarea(t.id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: GASTOS */}
          {tabActiva === 'gastos' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-[#0D1526] rounded-xl border border-slate-800 shadow-2xs">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-slate-400">Partidas Planificadas:</span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-mono tabular-nums font-bold bg-slate-800 text-slate-300 border border-slate-700">
                    {gastosWiz.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={agregarGasto}
                  className="px-3 py-1.5 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 hover:border-emerald-400 rounded-xl font-bold text-xs shadow-sm shadow-emerald-950/40 transition-[transform,color,background-color,border-color] duration-150 active:scale-95 hover:shadow-[0_0_15px_rgba(16,185,129,0.2)] flex items-center gap-1.5 cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5 text-emerald-400 shrink-0" strokeWidth={1.75} />
                  <span>Añadir Gasto</span>
                </button>
              </div>

              {gastosWiz.length === 0 ? (
                <div className="text-center py-10 bg-[#0D1526]/40 rounded-xl border border-slate-800 text-slate-400">
                  <p className="font-bold">No hay gastos planificados aún.</p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Puedes presupuestar materiales, honorarios o trámites.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {gastosWiz.map((g, idx) => (
                    <div
                      key={g.id}
                      className="p-3 bg-[#0D1526] rounded-xl border border-slate-800/80 flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="font-mono tabular-nums font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">
                          {g.codigo}
                        </span>
                        <input
                          type="text"
                          value={g.concepto}
                          onChange={(e) => {
                            const copy = [...gastosWiz];
                            copy[idx].concepto = e.target.value;
                            setGastosWiz(copy);
                          }}
                          className="font-semibold text-slate-200 bg-transparent border-b border-transparent hover:border-slate-600 focus:border-sky-500 outline-none flex-1 min-w-[140px] text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-slate-400">Monto:</span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={g.monto}
                          onKeyDown={bloquearTeclasNoNumericasPositivas}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setGastosWiz((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, monto: val } : item))
                            );
                          }}
                          className="w-20 p-1 rounded bg-[#040711] border border-slate-800 text-center font-mono tabular-nums font-bold text-xs text-slate-100 outline-none focus:border-sky-500"
                        />
                        <button
                          type="button"
                          onClick={() => eliminarGasto(g.id)}
                          className="p-1 text-slate-500 hover:text-rose-400 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </form>

        {/* PIE DEL MODAL (STICKY) */}
        <div className="sticky bottom-0 z-20 px-6 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] border-t border-slate-800 flex items-center justify-between bg-[#0A101D] shrink-0 gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onCerrar}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800/60 transition cursor-pointer"
            >
              Cancelar
            </button>
            {/* Contenedor Anti-CLS con altura fija reservada */}
            <div className="min-h-[22px] flex items-center">
              <p
                className={`text-rose-400 text-xs font-semibold transition-opacity duration-200 ${
                  errorMsg ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                {errorMsg || ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => guardarProyecto()}
            disabled={guardando}
            className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold shadow-md shadow-sky-950/50 flex items-center gap-2 transition-[transform,box-shadow] duration-150 active:scale-95 hover:shadow-[0_0_20px_rgba(56,189,248,0.4)] cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4 text-slate-950" strokeWidth={2} />
            <span>{guardando ? 'Guardando...' : proyectoAEditarId ? 'Guardar Cambios' : 'Guardar Proyecto'}</span>
          </button>
        </div>
    </ModalMotionShell>
  );
};
