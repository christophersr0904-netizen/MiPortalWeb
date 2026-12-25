/**
 * ============================================================================
 * SUPABASE EDGE FUNCTION: gemini-orchestrator
 * SISTEMA: PMO Personal Modular (Módulo 4 - Streaming SSE & Asistente IA)
 * RUNTIME: Deno / TypeScript
 * ROL: Orquestador seguro de Google Gemini API con streaming Server-Sent Events (SSE)
 * ============================================================================
 */

// Declaración ambiental de tipos de Deno para el analizador TypeScript / IDE
declare const Deno: {
  serve: (handler: (req: Request) => Promise<Response> | Response) => void;
  env: {
    get: (key: string) => string | undefined;
  };
};

const DEFAULT_ALLOWED_ORIGINS = [
  'https://miportalweb-aft.pages.dev',
  'https://miportalweb.pages.dev',
  'capacitor://localhost'
];

function esOrigenPermitido(origin: string | null): boolean {
  if (!origin) return false;
  const clean = origin.trim();
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) return true;
  if (DEFAULT_ALLOWED_ORIGINS.includes(clean)) return true;
  const extraRaw = Deno.env.get('ALLOWED_ORIGINS') || '';
  if (extraRaw) {
    const extras = extraRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (extras.includes(clean)) return true;
  }
  return false;
}

function construirCorsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin = esOrigenPermitido(origin) ? origin! : DEFAULT_ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

const ACCIONES_JSON_ESTRUCTURADO: ReadonlySet<RequestPayload['action']> = new Set([
  'nota_a_checklist',
  'extraer_tareas_nota',
  'clasificar_idea'
]);

interface RequestPayload {
  action:
    | 'clarificar_idea'
    | 'desglosar_wbs'
    | 'desglosar_tareas_paquete'
    | 'arquitecto_proyecto_completo'
    | 'resumir_nota'
    | 'nota_a_checklist'
    | 'extraer_tareas_nota'
    | 'clasificar_idea';
  payload: Record<string, unknown>;
}

const MAX_BODY_BYTES = 32_768;
const MAX_CAMPO_TEXTO_LEN = 4000;
const MAX_INSTRUCCION_LEN = 2000;

function leerCampoTexto(p: Record<string, unknown>, ...claves: string[]): string {
  for (const clave of claves) {
    const val = p[clave];
    const maxLen = clave === 'instruccion_refinamiento' ? MAX_INSTRUCCION_LEN : MAX_CAMPO_TEXTO_LEN;
    if (typeof val === 'string' && val.trim().length > 0) {
      const limpio = val.trim();
      return limpio.length > maxLen ? limpio.slice(0, maxLen) : limpio;
    }
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  }
  return '';
}

// Configuración de Prompts y System Instructions según GeminiParserService
const PROMPTS: Record<RequestPayload['action'], (p: Record<string, unknown>) => string> = {
  clarificar_idea: (p: Record<string, unknown>) => `
Actúa como Asesor Estratégico Senior de Productividad, Arquitectura y PMO Personal.
Analiza con rigor crítico la siguiente idea capturada:
- Enunciado / Título: "${leerCampoTexto(p, 'enunciado', 'titulo')}"
- Detalle / Contexto: "${leerCampoTexto(p, 'detalle', 'contexto')}"
- Duda o Pregunta del Usuario: "${leerCampoTexto(p, 'preguntaUsuario', 'duda') || '¿Cómo estructurar y priorizar esto de forma óptima?'}"

Tu respuesta debe estructurarse con claridad profesional en Markdown conteniendo:
1. **Desglose Esencial:** Núcleo de valor y propósito real de la idea.
2. **Evaluación de Viabilidad:**
   - ¿Es realista?: (Sí/No y por qué)
   - Nivel de Fricción: (BAJO / MEDIO / ALTO)
   - Costos Ocultos y Trade-offs:
   - Tiempo Estimado:
3. **Recomendación de Entidad:** Recomienda enfáticamente si debe convertirse en **PROYECTO**, **TAREA**, **HABITO** o **NOTA**, justificando la decisión.
4. **Primeros 3 Pasos Accionables (Next Physical Actions):**
`,
  desglosar_wbs: (p: Record<string, unknown>) => `
Actúa como Master PMO y Arquitecto de Software Senior para Solopreneurs / Ejecutores Solitarios.
Genera la descomposición jerárquica WBS (Work Breakdown Structure) de nivel 1 a 3 para la siguiente iniciativa:
- Nombre del Proyecto: "${leerCampoTexto(p, 'nombreProyecto', 'nombre')}"
- Descripción y Alcance: "${leerCampoTexto(p, 'descripcion', 'alcance')}"
- Presupuesto Tope: "${leerCampoTexto(p, 'presupuesto') || 'Flexible'}"
- Días / Tiempo Estimado: "${leerCampoTexto(p, 'diasEstimados') || '60 días'}"

Tu respuesta debe estructurarse en Markdown limpio y tabular con:
1. **Resumen Ejecutivo & North Star OKR:** Objetivo central medible.
2. **Desglose de Fases e Hitos (WBS Nivel 1 y 2):**
   - Para cada fase (Iniciación, Planificación, Ejecución, Cierre), define los Paquetes de Trabajo (WP-XXX) con su Peso Porcentual asignado (asegurando que cada fase sume 100%).
   - Criterios de Aceptación (DoD) tangibles y fechas límite relativas.
3. **Tareas Operativas (WBS Nivel 3):**
   - Desglose de 2 a 3 tareas clave por cada paquete de trabajo, con horas estimadas y prioridad (P1-Alta, P2-Media, P3-Baja).
`,
  desglosar_tareas_paquete: (p: Record<string, unknown>) => `
Actúa como Master PMO y Arquitecto Senior de Ejecución.
Desglosa el siguiente Paquete de Trabajo (Entregable WBS) en 3 a 5 tareas operativas de alta precisión:
- Proyecto: "${leerCampoTexto(p, 'nombreProyecto')}"
- Paquete de Trabajo: "${leerCampoTexto(p, 'nombrePaquete')}"
- Criterio de Aceptación (DoD): "${leerCampoTexto(p, 'criterioDoD')}"
- Fase Asociada: "${leerCampoTexto(p, 'fase')}"

Tu respuesta debe contener OBLIGATORIAMENTE un bloque de código JSON válido con el siguiente formato exacto:
\`\`\`json
[
  {
    "nombre": "Acción concreta en infinitivo",
    "prioridad": "01_P1_Alta" | "02_P2_Media" | "03_P3_Baja",
    "horasEstimadas": 4,
    "criterioDoD": "Criterio de validación específico"
  }
]
\`\`\`
`,
  arquitecto_proyecto_completo: (p: Record<string, unknown>) => {
    const nombre = leerCampoTexto(p, 'nombre', 'nombreProyecto') || 'Proyecto sin nombre';
    const objetivo = leerCampoTexto(p, 'objetivo', 'descripcion', 'entregable') || 'Definir y ejecutar el entregable principal';
    const tipoIniciativa = leerCampoTexto(p, 'tipo_iniciativa') || 'Personal / General';
    const fechaInicio = leerCampoTexto(p, 'fecha_inicio') || new Date().toISOString().slice(0, 10);
    const fechaFin = leerCampoTexto(p, 'fecha_fin') || 'Sin fecha fija (proyectar 45 días desde fecha_inicio)';
    const presupuestoTope = leerCampoTexto(p, 'presupuesto_tope') || '0';
    const monedaBase = leerCampoTexto(p, 'moneda_base') || 'PEN';
    const refinamiento = leerCampoTexto(p, 'instruccion_refinamiento');

    return `
Actúa como Arquitecto PMO Senior especialista en descomposición WBS, estimación de esfuerzo y control financiero para ejecutores de alto rendimiento.
Diseña un plan integral realista y accionable para el siguiente proyecto:
- Nombre del Proyecto: "${nombre}"
- Objetivo / Contexto: "${objetivo}"
- Tipo de Iniciativa: "${tipoIniciativa}"
- Fecha de Inicio: "${fechaInicio}"
- Fecha Fin Objetivo: "${fechaFin}"
- Presupuesto Tope: ${presupuestoTope} ${monedaBase}
${refinamiento ? `- Instrucción Específica de Refinamiento del Usuario: "${refinamiento}"` : ''}

REGLAS ESTRICTAS DE SALIDA:
1. Devuelve EXCLUSIVAMENTE un objeto JSON válido (sin texto introductorio, sin explicaciones fuera del JSON).
2. La suma de "peso_pct" de todos los elementos con "tipo_elemento_wbs": "PAQUETE_TRABAJO" debe ser EXACTAMENTE 100.
3. Incluye al menos 1 o 2 elementos de cierre de fase con "tipo_elemento_wbs": "HITO_MARCADOR", cuyo "peso_pct" DEBE ser 0, "presupuesto_asignado" DEBE ser 0 y "duracion_dias" DEBE ser 0.
4. Todas las tareas en "tareas" DEBEN tener "hito_temp_id" apuntando EXCLUSIVAMENTE a un elemento de tipo "PAQUETE_TRABAJO" (NUNCA a un "HITO_MARCADOR").
5. Todas las fechas ("fecha_limite" y "fecha_programada") deben tener formato YYYY-MM-DD dentro del rango [${fechaInicio}, ${fechaFin}].
6. Incluye "gastos_estimados" solo si el presupuesto tope es mayor a 0, con partidas realistas cuya suma no exceda el presupuesto tope.

ESQUEMA JSON OBLIGATORIO:
{
  "north_star_okr": "Objetivo medible y verificable de alto impacto",
  "criterios_aceptacion_dod": "Lista breve de criterios objetivos de aceptación final",
  "hitos": [
    {
      "id_temp": "WP-1",
      "fase_asociada": "Fase 1: Planificación",
      "tipo_elemento_wbs": "PAQUETE_TRABAJO",
      "nombre_elemento": "Nombre concreto del paquete de trabajo",
      "peso_pct": 25,
      "presupuesto_asignado": 0,
      "duracion_dias": 7,
      "fecha_limite": "YYYY-MM-DD"
    },
    {
      "id_temp": "HIT-1",
      "fase_asociada": "Fase 1: Planificación",
      "tipo_elemento_wbs": "HITO_MARCADOR",
      "nombre_elemento": "Cierre y aprobación de Fase 1",
      "peso_pct": 0,
      "presupuesto_asignado": 0,
      "duracion_dias": 0,
      "fecha_limite": "YYYY-MM-DD"
    }
  ],
  "tareas": [
    {
      "id_temp": "TAR-1",
      "hito_temp_id": "WP-1",
      "nombre_tarea": "Verbo en infinitivo + entregable concreto",
      "prioridad_eisenhower": "P1_Hacer_Ya" | "P2_Planificar" | "P3_Delegar" | "P4_Eliminar",
      "horas_estimadas": 3,
      "fecha_programada": "YYYY-MM-DD"
    }
  ],
  "gastos_estimados": [
    {
      "id_temp": "GAS-1",
      "concepto": "Partida estimada",
      "categoria": "Materiales / Recursos",
      "monto": 0
    }
  ]
}
`;
  },
  resumir_nota: (p: Record<string, unknown>) => `
Resume en español de forma ejecutiva y concisa (máximo 3-4 líneas o bullets en Markdown) la siguiente nota:
- Título: "${leerCampoTexto(p, 'titulo')}"
- Contenido:
${leerCampoTexto(p, 'contenido', 'contenido_markdown')}

Devuelve únicamente el resumen en Markdown conciso, sin saludos ni preámbulos.
`,
  nota_a_checklist: (p: Record<string, unknown>) => `
Convierte la siguiente nota en un checklist accionable de 3 a 8 pasos concretos en español:
- Título: "${leerCampoTexto(p, 'titulo')}"
- Contenido:
${leerCampoTexto(p, 'contenido', 'contenido_markdown')}

Devuelve EXCLUSIVAMENTE un arreglo JSON válido de strings (sin texto adicional):
["Paso concreto 1", "Paso concreto 2"]
`,
  extraer_tareas_nota: (p: Record<string, unknown>) => `
Extrae entre 1 y 6 tareas concretas y ejecutables de la siguiente nota:
- Título: "${leerCampoTexto(p, 'titulo')}"
- Contenido:
${leerCampoTexto(p, 'contenido', 'contenido_markdown')}

Devuelve EXCLUSIVAMENTE un arreglo JSON válido con el esquema exacto:
[
  {
    "titulo": "Acción concreta en infinitivo",
    "prioridad": "P1" | "P2" | "P3" | "P4",
    "fecha_sugerida": "YYYY-MM-DD"
  }
]
`,
  clasificar_idea: (p: Record<string, unknown>) => `
Clasifica la siguiente idea en el mejor destino de gestión personal ("TAREA", "PROYECTO", "HABITO" o "NOTA"):
- Enunciado: "${leerCampoTexto(p, 'enunciado', 'titulo')}"
- Contexto: "${leerCampoTexto(p, 'detalle', 'contexto')}"

Devuelve EXCLUSIVAMENTE un objeto JSON válido con este formato exacto:
{
  "destino": "TAREA" | "PROYECTO" | "HABITO" | "NOTA",
  "titulo_sugerido": "Título limpio y accionable",
  "motivo": "Explicación breve en una sola oración (máx. 120 caracteres)"
}
`
};

Deno.serve(async (req: Request) => {
  const origin = req.headers.get('Origin');
  const corsHeaders = construirCorsHeaders(origin);

  // Manejo de preflight CORS
  if (req.method === 'OPTIONS') {
    if (origin && !esOrigenPermitido(origin)) {
      return new Response('Origen no permitido', { status: 403, headers: corsHeaders });
    }
    return new Response('ok', { headers: corsHeaders });
  }

  if (origin && !esOrigenPermitido(origin)) {
    return new Response(
      JSON.stringify({ error: 'Origen no autorizado.' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    // Guard de autenticación / Local-First: exigir header Authorization Bearer o apikey válido
    const authHeader = (req.headers.get('Authorization') || '').trim();
    const apiKeyHeader = (req.headers.get('apikey') || '').trim();
    const tieneBearer = /^Bearer\s+\S+$/i.test(authHeader);
    if (!tieneBearer && apiKeyHeader.length < 16) {
      return new Response(
        JSON.stringify({ error: 'Credenciales de acceso requeridas.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'Servicio IA no disponible temporalmente.' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const rawBody = await req.text();
    const bodyBytes = new TextEncoder().encode(rawBody).length;
    if (bodyBytes > MAX_BODY_BYTES) {
      return new Response(
        JSON.stringify({ error: 'El payload excede el tamaño máximo permitido (32 KB).' }),
        { status: 413, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let parsedBody: RequestPayload;
    try {
      parsedBody = JSON.parse(rawBody) as RequestPayload;
    } catch {
      return new Response(
        JSON.stringify({ error: 'JSON inválido en el cuerpo de la solicitud.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { action, payload } = parsedBody || ({} as RequestPayload);
    if (!action || !PROMPTS[action]) {
      return new Response(
        JSON.stringify({ error: `Acción '${action}' no soportada.` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const promptText = PROMPTS[action](payload || {});

    // Invocación al endpoint de Streaming de Gemini (API key exclusivamente en header HTTP)
    const model = 'gemini-2.5-flash';
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`;

    const geminiResponse = await fetch(geminiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiApiKey
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: promptText }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: action === 'arquitecto_proyecto_completo' ? 4096 : 2048,
          ...(ACCIONES_JSON_ESTRUCTURADO.has(action)
            ? { responseMimeType: 'application/json' }
            : {})
        }
      })
    });

    if (!geminiResponse.ok) {
      const statusSalida = geminiResponse.status === 429 ? 429 : 502;
      return new Response(
        JSON.stringify({ error: 'Error al procesar solicitud con el motor IA.' }),
        { status: statusSalida, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // TransformStream para retransmitir SSE de Gemini hacia el cliente
    const textEncoder = new TextEncoder();
    const textDecoder = new TextDecoder();

    const procesarLineaSse = (
      line: string,
      controller: ReadableStreamDefaultController<Uint8Array>
    ) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data: ')) return;
      const jsonStr = trimmed.slice(6).trim();
      if (!jsonStr || jsonStr === '[DONE]') return;
      try {
        const parsed = JSON.parse(jsonStr);
        const textPart = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (textPart) {
          controller.enqueue(
            textEncoder.encode(`data: ${JSON.stringify({ text: textPart, done: false })}\n\n`)
          );
        }
      } catch (_e) {
        // Fragmento parcial en streaming
      }
    };

    const stream = new ReadableStream({
      async start(controller) {
        const reader = geminiResponse.body?.getReader();
        if (!reader) {
          controller.close();
          return;
        }

        let buffer = '';
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += textDecoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              procesarLineaSse(line, controller);
            }
          }

          // Vaciar cualquier remanente pendiente en buffer tras EOF
          buffer += textDecoder.decode();
          if (buffer.trim()) {
            for (const line of buffer.split('\n')) {
              procesarLineaSse(line, controller);
            }
          }

          // Enviar señal de fin de stream
          controller.enqueue(
            textEncoder.encode(`data: ${JSON.stringify({ text: '', done: true })}\n\n`)
          );
          controller.close();
        } catch (streamErr) {
          controller.error(streamErr);
        }
      }
    });

    return new Response(stream, {
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
      }
    });
  } catch {
    return new Response(
      JSON.stringify({ error: 'Error interno al procesar la solicitud IA.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
