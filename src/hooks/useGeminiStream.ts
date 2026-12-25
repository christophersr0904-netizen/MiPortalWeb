import { useState, useRef, useCallback, useEffect } from 'react';
import { formatFechaIsoLocal } from '../utils/timeFormatters';

export type GeminiAction =
  | 'clarificar_idea'
  | 'desglosar_wbs'
  | 'desglosar_tareas_paquete'
  | 'arquitecto_proyecto_completo'
  | 'resumir_nota'
  | 'nota_a_checklist'
  | 'extraer_tareas_nota'
  | 'clasificar_idea';
export type StreamStatus = 'idle' | 'streaming' | 'completed' | 'error';

export interface UseGeminiStreamReturn {
  streamedText: string;
  status: StreamStatus;
  error: string | null;
  isFallback: boolean;
  startStream: (action: GeminiAction, payload: Record<string, unknown>) => Promise<void>;
  abortStream: () => void;
  reset: () => void;
}

function leerTextoPayload(payload: Record<string, unknown>, ...claves: string[]): string {
  for (const clave of claves) {
    const val = payload[clave];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

function leerNumeroPayload(payload: Record<string, unknown>, clave: string, fallback = 0): number {
  const val = payload[clave];
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const n = Number(val.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function sumarDiasIsoLocal(fechaIso: string, dias: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(fechaIso)
    ? new Date(`${fechaIso}T00:00:00`)
    : new Date();
  base.setDate(base.getDate() + Math.round(dias));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function interpolarFechaIsoLocal(inicio: string, fin: string, ratio: number): string {
  const t0 = new Date(`${inicio}T00:00:00`).getTime();
  const t1 = new Date(`${fin}T00:00:00`).getTime();
  if (Number.isNaN(t0) || Number.isNaN(t1) || t1 <= t0) return inicio;
  const r = Math.min(1, Math.max(0, ratio));
  const dt = new Date(t0 + Math.round((t1 - t0) * r));
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function useGeminiStream(): UseGeminiStreamReturn {
  const [streamedText, setStreamedText] = useState<string>('');
  const [status, setStatus] = useState<StreamStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const runIdRef = useRef<number>(0);

  const abortStream = useCallback(() => {
    runIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setStatus((prev) => (prev === 'streaming' ? 'completed' : prev));
  }, []);

  // REQ-NOTAS-11: Cancelar cualquier fetch/stream activo al desmontar el consumidor
  useEffect(() => {
    return () => {
      abortStream();
    };
  }, [abortStream]);

  const reset = useCallback(() => {
    abortStream();
    setStreamedText('');
    setStatus('idle');
    setError(null);
    setIsFallback(false);
  }, [abortStream]);

  const startStream = useCallback(
    async (action: GeminiAction, payload: Record<string, unknown>) => {
      reset();
      const currentRunId = ++runIdRef.current;
      setStatus('streaming');
      setIsFallback(false);

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

      // Si no hay Supabase URL real configurada o es mock, activar generador de simulación local
      const isMockOrOffline =
        !supabaseUrl ||
        supabaseUrl.includes('mock') ||
        supabaseUrl.includes('tu-proyecto');

      if (isMockOrOffline) {
        setIsFallback(true);
        await simularStreamingLocal(
          action,
          payload,
          setStreamedText,
          setStatus,
          () => runIdRef.current !== currentRunId
        );
        return;
      }

      abortControllerRef.current = new AbortController();

      try {
        const edgeFunctionUrl = `${supabaseUrl}/functions/v1/gemini-orchestrator`;
        const response = await fetch(edgeFunctionUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: supabaseAnonKey || '',
            Authorization: `Bearer ${supabaseAnonKey || ''}`
          },
          body: JSON.stringify({ action, payload }),
          signal: abortControllerRef.current.signal
        });

        const MAX_STREAM_BYTES = 128 * 1024;
        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        const esSse = contentType.includes('text/event-stream');
        const esJson = contentType.includes('application/json');

        if (!response.ok || (!esSse && !esJson)) {
          if (import.meta.env.DEV) {
            console.warn(
              `[useGeminiStream] Edge Function remota respondió HTTP ${response.status} (Content-Type: ${contentType || 'desconocido'}). Conmutando a simulador IA local...`
            );
          }
          if (runIdRef.current !== currentRunId) return;
          setIsFallback(true);
          await simularStreamingLocal(
            action,
            payload,
            setStreamedText,
            setStatus,
            () => runIdRef.current !== currentRunId
          );
          return;
        }

        if (esJson) {
          const jsonText = await response.text();
          if (jsonText.length > MAX_STREAM_BYTES) {
            abortControllerRef.current?.abort();
            if (runIdRef.current === currentRunId) setStatus('completed');
            return;
          }
          if (runIdRef.current === currentRunId) {
            setStreamedText(jsonText);
            setStatus('completed');
          }
          return;
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error('No se pudo inicializar el lector de stream.');
        }

        const decoder = new TextDecoder();
        let acumulado = '';
        let buffer = '';

        while (true) {
          if (runIdRef.current !== currentRunId) {
            await reader.cancel().catch(() => {});
            return;
          }
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed.startsWith('data: ')) {
              try {
                const parsed = JSON.parse(trimmed.slice(6)) as {
                  text?: string;
                  done?: boolean;
                };
                if (parsed.text) {
                  if (acumulado.length + parsed.text.length > MAX_STREAM_BYTES) {
                    const restante = Math.max(0, MAX_STREAM_BYTES - acumulado.length);
                    if (restante > 0) {
                      acumulado += parsed.text.slice(0, restante);
                      setStreamedText(acumulado);
                    }
                    await reader.cancel().catch(() => {});
                    abortControllerRef.current?.abort();
                    if (runIdRef.current === currentRunId) {
                      setStatus('completed');
                    }
                    return;
                  }
                  acumulado += parsed.text;
                  setStreamedText(acumulado);
                }
                if (parsed.done) {
                  setStatus('completed');
                  return;
                }
              } catch {
                // Fragmento parcial ignorado
              }
            }
          }
        }

        if (runIdRef.current === currentRunId) {
          setStatus('completed');
        }
      } catch (err: unknown) {
        const esAbort =
          err instanceof DOMException
            ? err.name === 'AbortError'
            : err instanceof Error && err.name === 'AbortError';
        if (esAbort || runIdRef.current !== currentRunId) {
          if (runIdRef.current === currentRunId) {
            setStatus('completed');
          }
        } else {
          if (import.meta.env.DEV) {
            console.warn(
              '[useGeminiStream] Error de red o CORS al conectar con Edge Function. Conmutando a simulador IA local...',
              err
            );
          }
          setIsFallback(true);
          await simularStreamingLocal(
            action,
            payload,
            setStreamedText,
            setStatus,
            () => runIdRef.current !== currentRunId
          );
        }
      } finally {
        abortControllerRef.current = null;
      }
    },
    [reset]
  );

  return {
    streamedText,
    status,
    error,
    isFallback,
    startStream,
    abortStream,
    reset
  };
}

function construirJsonArquitectoOffline(payload: Record<string, unknown>): string {
  const nombre = leerTextoPayload(payload, 'nombre', 'nombreProyecto') || 'Proyecto Estratégico';
  const objetivo =
    leerTextoPayload(payload, 'objetivo', 'descripcion', 'entregable') ||
    `Completar y validar ${nombre} cumpliendo el alcance, plazo y presupuesto definidos`;
  const tipoIniciativa = leerTextoPayload(payload, 'tipo_iniciativa') || 'Personal / General';
  const refinamiento = leerTextoPayload(payload, 'instruccion_refinamiento');
  const hoyIso = formatFechaIsoLocal(new Date());
  const fechaInicio =
    /^\d{4}-\d{2}-\d{2}$/.test(leerTextoPayload(payload, 'fecha_inicio'))
      ? leerTextoPayload(payload, 'fecha_inicio')
      : hoyIso;
  const fechaFinRaw = leerTextoPayload(payload, 'fecha_fin');
  const fechaFin =
    /^\d{4}-\d{2}-\d{2}$/.test(fechaFinRaw) && fechaFinRaw >= fechaInicio
      ? fechaFinRaw
      : sumarDiasIsoLocal(fechaInicio, 45);
  const presupuestoTope = Math.max(0, leerNumeroPayload(payload, 'presupuesto_tope', 0));
  const monedaBase = leerTextoPayload(payload, 'moneda_base') || 'PEN';

  const tipoLower = tipoIniciativa.toLowerCase();
  const esTech =
    tipoLower.includes('tech') ||
    tipoLower.includes('software') ||
    tipoLower.includes('app') ||
    tipoLower.includes('digital');
  const esHogar =
    tipoLower.includes('hogar') ||
    tipoLower.includes('construc') ||
    tipoLower.includes('inmobili');
  const esFinanzas =
    tipoLower.includes('finanz') ||
    tipoLower.includes('negocio') ||
    tipoLower.includes('comercial') ||
    tipoLower.includes('emprend');

  const p1 = Math.round(presupuestoTope * 0.2 * 100) / 100;
  const p2 = Math.round(presupuestoTope * 0.4 * 100) / 100;
  const p3 = Math.round(presupuestoTope * 0.25 * 100) / 100;
  const p4 = Math.max(0, Math.round((presupuestoTope - p1 - p2 - p3) * 100) / 100);

  const wp1Nombre = esTech
    ? `Arquitectura técnica y alcance MVP de ${nombre}`
    : esHogar
      ? `Levantamiento técnico, planos y cotizaciones de ${nombre}`
      : esFinanzas
        ? `Modelo de negocio, estructura financiera y validación de ${nombre}`
        : `Diagnóstico, alcance y planificación base de ${nombre}`;

  const wp2Nombre = esTech
    ? `Construcción del núcleo funcional e integraciones`
    : esHogar
      ? `Adquisición de materiales y ejecución de obra principal`
      : esFinanzas
        ? `Implementación operativa y adquisición de primeros clientes`
        : `Ejecución del entregable principal y hitos operativos`;

  const wp3Nombre = esTech
    ? `Pruebas QA, seguridad y optimización de rendimiento`
    : esHogar
      ? `Acabados, control de calidad e inspección técnica`
      : esFinanzas
        ? `Ajuste de embudo, control de márgenes y métricas KPI`
        : `Validación de calidad, ajustes y pruebas de aceptación`;

  const wp4Nombre = esTech
    ? `Despliegue a producción, documentación y puesta en marcha`
    : esHogar
      ? `Entrega final, liquidación de partidas y cierre documental`
      : esFinanzas
        ? `Cierre de ciclo piloto, balance financiero y escalamiento`
        : `Cierre operativo, conciliación de presupuesto y entrega final`;

  const sufijoRefinamiento = refinamiento
    ? ` (Ajustado a: ${refinamiento.slice(0, 70)})`
    : '';

  const hitos = [
    {
      id_temp: 'WP-1',
      fase_asociada: 'Fase 1: Planificación',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      nombre_elemento: wp1Nombre,
      peso_pct: 20,
      presupuesto_asignado: p1,
      duracion_dias: 7,
      fecha_limite: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.22)
    },
    {
      id_temp: 'HIT-1',
      fase_asociada: 'Fase 1: Planificación',
      tipo_elemento_wbs: 'HITO_MARCADOR',
      nombre_elemento: 'Aprobación de línea base y presupuesto',
      peso_pct: 0,
      presupuesto_asignado: 0,
      duracion_dias: 0,
      fecha_limite: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.25)
    },
    {
      id_temp: 'WP-2',
      fase_asociada: 'Fase 2: Ejecución Principal',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      nombre_elemento: wp2Nombre,
      peso_pct: 40,
      presupuesto_asignado: p2,
      duracion_dias: 16,
      fecha_limite: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.65)
    },
    {
      id_temp: 'WP-3',
      fase_asociada: 'Fase 3: Verificación y Control',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      nombre_elemento: wp3Nombre,
      peso_pct: 25,
      presupuesto_asignado: p3,
      duracion_dias: 8,
      fecha_limite: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.85)
    },
    {
      id_temp: 'WP-4',
      fase_asociada: 'Fase 4: Cierre',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      nombre_elemento: wp4Nombre,
      peso_pct: 15,
      presupuesto_asignado: p4,
      duracion_dias: 5,
      fecha_limite: fechaFin
    },
    {
      id_temp: 'HIT-2',
      fase_asociada: 'Fase 4: Cierre',
      tipo_elemento_wbs: 'HITO_MARCADOR',
      nombre_elemento: `Entrega oficial y cierre de ${nombre}`,
      peso_pct: 0,
      presupuesto_asignado: 0,
      duracion_dias: 0,
      fecha_limite: fechaFin
    }
  ];

  const tareas = [
    {
      id_temp: 'TAR-1',
      hito_temp_id: 'WP-1',
      nombre_tarea: `Definir requisitos críticos y alcance detallado de ${nombre}`,
      prioridad_eisenhower: 'P1_Hacer_Ya',
      horas_estimadas: 3,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.08)
    },
    {
      id_temp: 'TAR-2',
      hito_temp_id: 'WP-1',
      nombre_tarea: `Validar recursos, proveedores y cronograma maestro (${monedaBase})`,
      prioridad_eisenhower: 'P1_Hacer_Ya',
      horas_estimadas: 2.5,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.18)
    },
    {
      id_temp: 'TAR-3',
      hito_temp_id: 'WP-2',
      nombre_tarea: `Ejecutar bloque operativo central de ${wp2Nombre.toLowerCase()}`,
      prioridad_eisenhower: 'P1_Hacer_Ya',
      horas_estimadas: 8,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.42)
    },
    {
      id_temp: 'TAR-4',
      hito_temp_id: 'WP-2',
      nombre_tarea: `Revisar avance intermedio y destrabar dependencias críticas`,
      prioridad_eisenhower: 'P2_Planificar',
      horas_estimadas: 4,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.58)
    },
    {
      id_temp: 'TAR-5',
      hito_temp_id: 'WP-3',
      nombre_tarea: `Ejecutar checklist de calidad y pruebas contra criterios DoD`,
      prioridad_eisenhower: 'P1_Hacer_Ya',
      horas_estimadas: 4,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.78)
    },
    {
      id_temp: 'TAR-6',
      hito_temp_id: 'WP-4',
      nombre_tarea: `Conciliar gastos reales, documentar lecciones y formalizar cierre`,
      prioridad_eisenhower: 'P2_Planificar',
      horas_estimadas: 2.5,
      fecha_programada: interpolarFechaIsoLocal(fechaInicio, fechaFin, 0.94)
    }
  ];

  const gastosEstimados =
    presupuestoTope > 0
      ? [
          {
            id_temp: 'GAS-1',
            concepto: esTech
              ? 'Infraestructura, dominios y licencias base'
              : esHogar
                ? 'Materiales e insumos principales'
                : 'Recursos y herramientas operativas iniciales',
            categoria: 'Materiales / Recursos',
            monto: Math.round(presupuestoTope * 0.55 * 100) / 100
          },
          {
            id_temp: 'GAS-2',
            concepto: esTech
              ? 'Servicios externos, QA o soporte especializado'
              : esHogar
                ? 'Mano de obra y servicios técnicos'
                : 'Servicios profesionales y terceros',
            categoria: 'Servicios / Terceros',
            monto: Math.round(presupuestoTope * 0.35 * 100) / 100
          },
          {
            id_temp: 'GAS-3',
            concepto: 'Reserva de contingencia (10%)',
            categoria: 'Contingencia',
            monto: Math.round(presupuestoTope * 0.1 * 100) / 100
          }
        ]
      : [];

  return JSON.stringify(
    {
      north_star_okr: `${objetivo.slice(0, 140)}${sufijoRefinamiento}`,
      criterios_aceptacion_dod: `100% de paquetes de trabajo verificados, entregable principal operativo antes del ${fechaFin} y desviación presupuestaria menor al 10%.`,
      hitos,
      tareas,
      gastos_estimados: gastosEstimados
    },
    null,
    2
  );
}

/**
 * Simulador de streaming realista local (0 ms de latencia inicial) para desarrollo offline
 */
async function simularStreamingLocal(
  action: GeminiAction,
  payload: Record<string, unknown>,
  setText: React.Dispatch<React.SetStateAction<string>>,
  setStatus: React.Dispatch<React.SetStateAction<StreamStatus>>,
  isCancelled: () => boolean
): Promise<void> {
  let contenidoMock = '';

  if (action === 'arquitecto_proyecto_completo') {
    contenidoMock = construirJsonArquitectoOffline(payload);
  } else if (action === 'clarificar_idea') {
    const enunciado = leerTextoPayload(payload, 'enunciado', 'titulo') || 'Iniciativa Sin Título';
    contenidoMock = `### Diagnóstico Estratégico de la Idea

**Enunciado Analizado:** "${enunciado}"

---

#### 1. Desglose Esencial
La iniciativa aborda la optimización de procesos mediante arquitectura modular. El valor central radica en reducir la dispersión mental del solopreneur y consolidar métricas tangibles en un panel unificado con latencia cero.

#### 2. Evaluación de Viabilidad
- **¿Es Realista?:** **Sí**, técnicamente factible con la pila actual (React + Dexie + Supabase).
- **Nivel de Fricción:** <span class="text-amber-400 font-bold">MEDIO</span> (requiere disciplina de captura diaria y reglas de transición claras).
- **Costos Ocultos y Trade-offs:** Curva de adopción inicial estimada en 3 a 5 días y necesidad de estandarizar nombres de entidades.
- **Tiempo Estimado de Maduración:** 2 semanas para el MVP funcional.

#### 3. Recomendación de Entidad
> **Veredicto:** Se recomienda convertir en **PROYECTO** de mediana escala (Fase de Iniciación), desglosando un charter mínimo antes de emitir tareas directas.

#### 4. Primeros 3 Pasos Accionables (Next Physical Actions)
1. **Paso 1:** Redactar los 3 criterios DoD (Definition of Done) no negociables.
2. **Paso 2:** Crear el paquete de trabajo preliminar \`WP-001\` en el módulo WBS.
3. **Paso 3:** Agendar un bloque de trabajo profundo de 90 minutos para la prueba de concepto.`;
  } else if (action === 'desglosar_wbs') {
    const nombreProyecto =
      leerTextoPayload(payload, 'nombreProyecto', 'nombre') || 'Proyecto de Infraestructura';
    contenidoMock = `### Estructura de Desglose de Trabajo (WBS) Sugerida

**Iniciativa:** "${nombreProyecto}"

---

#### 1. Resumen Ejecutivo & North Star OKR
*Desplegar una arquitectura de alta resiliencia con soporte offline nativo y sincronización automática LWW.*

#### 2. Paquetes de Trabajo e Hitos de Proyecto

| Código WBS | Fase | Tipo Elemento | Peso % | Entregable / Criterio DoD |
| :--- | :--- | :--- | :--- | :--- |
| **WP-01** | \`01_INICIACION\` | Paquete Trabajo | **40%** | Arquitectura y diagrama de entidades C4 aprobado |
| **WP-02** | \`01_INICIACION\` | Paquete Trabajo | **60%** | Configuración base y esquema Dexie v2 verificado |
| **HIT-01** | \`01_INICIACION\` | Hito Marcador | **0%** | Kickoff formal de la iniciativa |
| **WP-03** | \`02_PLANIFICACION\`| Paquete Trabajo | **50%** | Especificación CPM y cálculo de ruta crítica acíclico |
| **WP-04** | \`02_PLANIFICACION\`| Paquete Trabajo | **50%** | Matriz de riesgos y mitigaciones documentada |
| **HIT-02** | \`02_PLANIFICACION\`| Hito Marcador | **0%** | Congelamiento de línea base (Triple Restricción) |

#### 3. Tareas Operativas Inmediatas
- [ ] Implementar validación topológica con Algoritmo de Kahn (P1 - Alta, 4h).
- [ ] Diseñar el drawer interactivo con estética Cobalt Aerodynamic (P2 - Media, 3h).
- [ ] Ejecutar auditoría de regresión sobre archivos legacy (P1 - Alta, 2h).`;
  } else if (action === 'resumir_nota') {
    const titulo = leerTextoPayload(payload, 'titulo') || 'Nota';
    const contenido = leerTextoPayload(payload, 'contenido', 'contenido_markdown');
    const primeraLinea = contenido.split('\n').map((l) => l.trim()).filter(Boolean)[0] || titulo;
    contenidoMock = `- **Idea central:** ${titulo}.\n- **Punto clave:** ${primeraLinea.slice(0, 140)}.\n- **Acción sugerida:** Revisar acuerdos y convertir los pendientes críticos en tareas.`;
  } else if (action === 'nota_a_checklist') {
    const titulo = leerTextoPayload(payload, 'titulo') || 'Nota';
    const lineas = leerTextoPayload(payload, 'contenido', 'contenido_markdown')
      .split('\n')
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((l) => l.length > 3)
      .slice(0, 5);
    const items =
      lineas.length > 0
        ? lineas
        : [
            `Definir alcance de ${titulo}`,
            'Revisar recursos y dependencias',
            'Ejecutar entregable principal',
            'Verificar cierre y documentar'
          ];
    contenidoMock = JSON.stringify(items, null, 2);
  } else if (action === 'extraer_tareas_nota') {
    const titulo = leerTextoPayload(payload, 'titulo') || 'Nota';
    const hoyLocalIso = formatFechaIsoLocal(new Date());
    const hoyIso = sumarDiasIsoLocal(hoyLocalIso, 1);
    const proxIso = sumarDiasIsoLocal(hoyLocalIso, 3);
    contenidoMock = JSON.stringify(
      [
        {
          titulo: `Ejecutar acción principal de: ${titulo.slice(0, 50)}`,
          prioridad: 'P1',
          fecha_sugerida: hoyIso
        },
        {
          titulo: `Validar seguimiento y cierre de ${titulo.slice(0, 45)}`,
          prioridad: 'P2',
          fecha_sugerida: proxIso
        }
      ],
      null,
      2
    );
  } else if (action === 'clasificar_idea') {
    const enunciado = leerTextoPayload(payload, 'enunciado', 'titulo') || 'Nueva idea';
    const lower = enunciado.toLowerCase();
    let destino: 'TAREA' | 'PROYECTO' | 'HABITO' | 'NOTA' = 'TAREA';
    let motivo = 'Acción concreta ejecutable en uno o pocos pasos dentro del Kanban.';
    if (/(diario|cada día|semanal|rutina|leer|correr|entrenar|hábito|habito)/.test(lower)) {
      destino = 'HABITO';
      motivo = 'Implica repetición periódica ideal para seguimiento en Hábitos.';
    } else if (/(sistema|lanzar|rediseño|proyecto|plan|arquitectura|construir|app|web)/.test(lower)) {
      destino = 'PROYECTO';
      motivo = 'Requiere múltiples hitos, entregables y seguimiento de alcance.';
    } else if (/(apunte|referencia|lista|resumen|libro|artículo|articulo|investigar)/.test(lower)) {
      destino = 'NOTA';
      motivo = 'Funciona mejor como documento de referencia estructurado en Notas.';
    }
    contenidoMock = JSON.stringify(
      {
        destino,
        titulo_sugerido: enunciado.slice(0, 80),
        motivo
      },
      null,
      2
    );
  } else {
    // action === 'desglosar_tareas_paquete'
    const nom = leerTextoPayload(payload, 'nombrePaquete') || 'Paquete de Trabajo';
    const dod = leerTextoPayload(payload, 'criterioDoD') || 'Entregable verificado al 100%';
    const proy = leerTextoPayload(payload, 'nombreProyecto') || 'Proyecto';

    contenidoMock = `### Desglose de Tareas Operativas WBS
**Entregable:** "${nom}" (${proy})
**Criterio DoD:** ${dod}

\`\`\`json
[
  {
    "nombre": "Planificación y diseño técnico de ${nom}",
    "prioridad": "01_P1_Alta",
    "horasEstimadas": 4,
    "criterioDoD": "Especificaciones y alcance aprobados"
  },
  {
    "nombre": "Construcción y despliegue operativo de ${nom}",
    "prioridad": "01_P1_Alta",
    "horasEstimadas": 8,
    "criterioDoD": "Componentes ensamblados y operativos"
  },
  {
    "nombre": "Control de calidad y verificación DoD (${dod.slice(0, 35)})",
    "prioridad": "02_P2_Media",
    "horasEstimadas": 4,
    "criterioDoD": "Pruebas de aceptación superadas"
  },
  {
    "nombre": "Documentación técnica, conciliación y entrega final",
    "prioridad": "03_P3_Baja",
    "horasEstimadas": 2,
    "criterioDoD": "Checklist de entrega final registrado"
  }
]
\`\`\``;
  }

  const chunks =
    action === 'arquitecto_proyecto_completo'
      ? contenidoMock.match(/[\s\S]{1,180}/g) || [contenidoMock]
      : contenidoMock.split('\n\n');
  let acumulado = '';

  for (const chunk of chunks) {
    if (isCancelled()) return;
    acumulado +=
      action === 'arquitecto_proyecto_completo'
        ? chunk
        : (acumulado ? '\n\n' : '') + chunk;
    setText(acumulado);
    await new Promise((r) => setTimeout(r, action === 'arquitecto_proyecto_completo' ? 45 : 90));
  }

  if (!isCancelled()) {
    setStatus('completed');
  }
}
