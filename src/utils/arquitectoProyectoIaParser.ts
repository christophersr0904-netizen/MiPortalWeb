export type TipoElementoWbsIA = 'PAQUETE_TRABAJO' | 'HITO_MARCADOR';
export type PrioridadEisenhowerIA =
  | 'P1_Hacer_Ya'
  | 'P2_Planificar'
  | 'P3_Delegar'
  | 'P4_Eliminar';

export interface PropuestaHitoIA {
  id_temp: string;
  fase_asociada: string;
  tipo_elemento_wbs: TipoElementoWbsIA;
  nombre_elemento: string;
  peso_pct: number;
  presupuesto_asignado: number;
  duracion_dias: number;
  fecha_limite: string;
  seleccionado: boolean;
}

export interface PropuestaTareaIA {
  id_temp: string;
  hito_temp_id: string;
  nombre_tarea: string;
  prioridad_eisenhower: PrioridadEisenhowerIA;
  horas_estimadas: number;
  fecha_programada: string;
  seleccionado: boolean;
}

export interface PropuestaGastoIA {
  id_temp: string;
  concepto: string;
  categoria: string;
  monto: number;
  seleccionado: boolean;
}

export interface PropuestaArquitectoIA {
  north_star_okr: string;
  criterios_aceptacion_dod: string;
  hitos: PropuestaHitoIA[];
  tareas: PropuestaTareaIA[];
  gastos_estimados?: PropuestaGastoIA[];
}

export interface ContextoArquitectoIA {
  fechaInicio: string;
  fechaFin: string;
  presupuestoTope: number;
}

const REGEX_FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function esFechaIsoValida(valor: string): boolean {
  if (!REGEX_FECHA_ISO.test(valor)) return false;
  const parsed = new Date(`${valor}T00:00:00`);
  return !Number.isNaN(parsed.getTime());
}

function obtenerFechaHoyIso(): string {
  const hoy = new Date();
  const y = hoy.getFullYear();
  const m = String(hoy.getMonth() + 1).padStart(2, '0');
  const d = String(hoy.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sumarDiasIso(fechaIso: string, dias: number): string {
  const base = esFechaIsoValida(fechaIso)
    ? new Date(`${fechaIso}T00:00:00`)
    : new Date();
  base.setDate(base.getDate() + Math.round(dias));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function interpolarFechaIso(inicio: string, fin: string, ratio: number): string {
  const tInicio = new Date(`${inicio}T00:00:00`).getTime();
  const tFin = new Date(`${fin}T00:00:00`).getTime();
  if (Number.isNaN(tInicio) || Number.isNaN(tFin) || tFin <= tInicio) {
    return inicio;
  }
  const r = Math.min(1, Math.max(0, ratio));
  const target = new Date(tInicio + Math.round((tFin - tInicio) * r));
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function acotarFechaEnRango(
  fechaRaw: unknown,
  fechaInicio: string,
  fechaFin: string,
  fallback: string
): string {
  const inicioOk = esFechaIsoValida(fechaInicio) ? fechaInicio : obtenerFechaHoyIso();
  const finOk =
    esFechaIsoValida(fechaFin) && fechaFin >= inicioOk
      ? fechaFin
      : sumarDiasIso(inicioOk, 30);
  const fallbackOk =
    esFechaIsoValida(fallback) && fallback >= inicioOk && fallback <= finOk
      ? fallback
      : finOk;

  if (typeof fechaRaw !== 'string') return fallbackOk;
  const limpia = fechaRaw.trim().slice(0, 10);
  if (!esFechaIsoValida(limpia)) return fallbackOk;
  if (limpia < inicioOk) return inicioOk;
  if (limpia > finOk) return finOk;
  return limpia;
}

function extraerBloqueJson(rawText: string): string | null {
  const texto = rawText.trim();
  if (!texto) return null;

  // 1. Intentar bloque ```json ... ``` o ``` ... ```
  const matchFence = texto.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (matchFence && matchFence[1]) {
    const interno = matchFence[1].trim();
    if (interno.startsWith('{') && interno.endsWith('}')) {
      return interno;
    }
  }

  // 2. Fallback: extraer desde la primera '{' hasta la última '}'
  const firstBrace = texto.indexOf('{');
  const lastBrace = texto.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return texto.slice(firstBrace, lastBrace + 1).trim();
  }

  return null;
}

function normalizarTipoWbs(raw: unknown): TipoElementoWbsIA {
  const txt = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (txt === 'HITO_MARCADOR' || txt === 'HITO' || txt === 'MILESTONE') {
    return 'HITO_MARCADOR';
  }
  return 'PAQUETE_TRABAJO';
}

function normalizarPrioridadEisenhower(raw: unknown): PrioridadEisenhowerIA {
  const txt = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (
    txt === 'P1_HACER_YA' ||
    txt === '01_P1_ALTA' ||
    txt.startsWith('P1') ||
    txt.includes('ALTA') ||
    txt.includes('CRITIC')
  ) {
    return 'P1_Hacer_Ya';
  }
  if (
    txt === 'P3_DELEGAR' ||
    txt === '03_P3_BAJA' ||
    txt.startsWith('P3') ||
    txt.includes('DELEGAR')
  ) {
    return 'P3_Delegar';
  }
  if (
    txt === 'P4_ELIMINAR' ||
    txt === '04_P4' ||
    txt.startsWith('P4') ||
    txt.includes('BAJA')
  ) {
    return 'P4_Eliminar';
  }
  return 'P2_Planificar';
}

export function mapearPrioridadIaATareaWiz(
  prioridad: PrioridadEisenhowerIA
): '01_P1_Alta' | '02_P2_Media' | '03_P3_Baja' {
  switch (prioridad) {
    case 'P1_Hacer_Ya':
      return '01_P1_Alta';
    case 'P2_Planificar':
      return '02_P2_Media';
    case 'P3_Delegar':
    case 'P4_Eliminar':
      return '03_P3_Baja';
  }
}

function numeroPositivoSeguro(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    const n = Number(raw.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return fallback;
}

/**
 * Normaliza los pesos porcentuales de los PAQUETE_TRABAJO para que sumen exactamente 100
 * y fuerza peso_pct = 0 (y presupuesto_asignado = 0) en todo HITO_MARCADOR.
 */
export function normalizarPesosPaquetesWP(
  hitos: PropuestaHitoIA[],
  soloSeleccionados = false
): PropuestaHitoIA[] {
  const resultado = hitos.map((h) => ({ ...h }));
  const indicesWP: number[] = [];

  for (let i = 0; i < resultado.length; i++) {
    const h = resultado[i];
    if (h.tipo_elemento_wbs === 'HITO_MARCADOR') {
      h.peso_pct = 0;
      h.presupuesto_asignado = 0;
    } else if (!soloSeleccionados || h.seleccionado) {
      indicesWP.push(i);
    } else {
      h.peso_pct = 0;
    }
  }

  if (indicesWP.length === 0) return resultado;

  const sumaOriginal = indicesWP.reduce(
    (acc, idx) => acc + Math.max(0, Number(resultado[idx].peso_pct) || 0),
    0
  );

  if (sumaOriginal <= 0) {
    const base = Math.floor(100 / indicesWP.length);
    let resto = 100 - base * indicesWP.length;
    for (const idx of indicesWP) {
      resultado[idx].peso_pct = base + (resto > 0 ? 1 : 0);
      if (resto > 0) resto -= 1;
    }
    return resultado;
  }

  let acumulado = 0;
  for (let k = 0; k < indicesWP.length; k++) {
    const idx = indicesWP[k];
    if (k === indicesWP.length - 1) {
      resultado[idx].peso_pct = Math.max(0, 100 - acumulado);
    } else {
      const crudo = Math.max(0, Number(resultado[idx].peso_pct) || 0);
      const escalado = Math.round((crudo / sumaOriginal) * 100);
      const acotado = Math.min(escalado, Math.max(0, 100 - acumulado));
      resultado[idx].peso_pct = acotado;
      acumulado += acotado;
    }
  }

  // Ajuste de seguridad si por redondeo quedó algún desvío
  const sumaFinal = indicesWP.reduce((acc, idx) => acc + resultado[idx].peso_pct, 0);
  if (sumaFinal !== 100 && indicesWP.length > 0) {
    const ultimoIdx = indicesWP[indicesWP.length - 1];
    resultado[ultimoIdx].peso_pct = Math.max(
      0,
      resultado[ultimoIdx].peso_pct + (100 - sumaFinal)
    );
  }

  return resultado;
}

function esObjeto(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function encontrarPaqueteMasCercano(
  hitos: PropuestaHitoIA[],
  idOriginal: string
): PropuestaHitoIA | null {
  const paquetes = hitos.filter((h) => h.tipo_elemento_wbs === 'PAQUETE_TRABAJO');
  if (paquetes.length === 0) return null;

  const indiceOriginal = hitos.findIndex((h) => h.id_temp === idOriginal);
  if (indiceOriginal === -1) return paquetes[0];

  const hitoOriginal = hitos[indiceOriginal];
  if (hitoOriginal.tipo_elemento_wbs === 'PAQUETE_TRABAJO') {
    return hitoOriginal;
  }

  // 1. Buscar un PAQUETE_TRABAJO en la misma fase más cercano al marcador
  let mejorMismaFase: PropuestaHitoIA | null = null;
  let menorDistMismaFase = Number.POSITIVE_INFINITY;
  for (let i = 0; i < hitos.length; i++) {
    const candidato = hitos[i];
    if (
      candidato.tipo_elemento_wbs === 'PAQUETE_TRABAJO' &&
      candidato.fase_asociada.toLowerCase() === hitoOriginal.fase_asociada.toLowerCase()
    ) {
      const dist = Math.abs(i - indiceOriginal);
      if (dist < menorDistMismaFase) {
        menorDistMismaFase = dist;
        mejorMismaFase = candidato;
      }
    }
  }
  if (mejorMismaFase) return mejorMismaFase;

  // 2. Fallback: PAQUETE_TRABAJO más cercano por posición
  let mejorGlobal = paquetes[0];
  let menorDistGlobal = Number.POSITIVE_INFINITY;
  for (let i = 0; i < hitos.length; i++) {
    const candidato = hitos[i];
    if (candidato.tipo_elemento_wbs === 'PAQUETE_TRABAJO') {
      const dist = Math.abs(i - indiceOriginal);
      if (dist < menorDistGlobal) {
        menorDistGlobal = dist;
        mejorGlobal = candidato;
      }
    }
  }
  return mejorGlobal;
}

export function parsearPropuestaArquitectoIA(
  rawText: string,
  contexto: ContextoArquitectoIA
): PropuestaArquitectoIA | null {
  const bloqueJson = extraerBloqueJson(rawText);
  if (!bloqueJson) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(bloqueJson);
  } catch {
    return null;
  }

  if (!esObjeto(parsed)) return null;

  const fechaInicio = esFechaIsoValida(contexto.fechaInicio)
    ? contexto.fechaInicio
    : obtenerFechaHoyIso();
  const fechaFin =
    esFechaIsoValida(contexto.fechaFin) && contexto.fechaFin >= fechaInicio
      ? contexto.fechaFin
      : sumarDiasIso(fechaInicio, 45);
  const presupuestoTope = Math.max(0, Number(contexto.presupuestoTope) || 0);

  const northStar =
    typeof parsed.north_star_okr === 'string' ? parsed.north_star_okr.trim() : '';
  const criteriosDoD =
    typeof parsed.criterios_aceptacion_dod === 'string'
      ? parsed.criterios_aceptacion_dod.trim()
      : '';

  const hitosCrudos = Array.isArray(parsed.hitos) ? parsed.hitos : [];
  if (hitosCrudos.length === 0) return null;

  const hitosLimpios: PropuestaHitoIA[] = [];
  const idsUsados = new Set<string>();

  for (let idx = 0; idx < hitosCrudos.length; idx++) {
    const item = hitosCrudos[idx];
    if (!esObjeto(item)) continue;

    const nombre =
      typeof item.nombre_elemento === 'string' ? item.nombre_elemento.trim() : '';
    if (!nombre) continue;

    const tipo = normalizarTipoWbs(item.tipo_elemento_wbs);
    let idTemp =
      typeof item.id_temp === 'string' && item.id_temp.trim().length > 0
        ? item.id_temp.trim()
        : `${tipo === 'HITO_MARCADOR' ? 'HIT' : 'WP'}-${idx + 1}`;
    if (idsUsados.has(idTemp)) {
      idTemp = `${idTemp}-${idx + 1}`;
    }
    idsUsados.add(idTemp);

    const fase =
      typeof item.fase_asociada === 'string' && item.fase_asociada.trim().length > 0
        ? item.fase_asociada.trim()
        : 'Fase 1: Ejecución';

    const ratio = (idx + 1) / Math.max(1, hitosCrudos.length);
    const fechaSugerida = interpolarFechaIso(fechaInicio, fechaFin, ratio);
    const fechaLimite = acotarFechaEnRango(
      item.fecha_limite,
      fechaInicio,
      fechaFin,
      fechaSugerida
    );

    const duracionRaw = numeroPositivoSeguro(
      item.duracion_dias,
      tipo === 'HITO_MARCADOR' ? 0 : 7
    );
    const pesoRaw =
      tipo === 'HITO_MARCADOR' ? 0 : numeroPositivoSeguro(item.peso_pct, 10);
    const presupuestoRaw =
      tipo === 'HITO_MARCADOR'
        ? 0
        : Math.round(numeroPositivoSeguro(item.presupuesto_asignado, 0) * 100) / 100;

    hitosLimpios.push({
      id_temp: idTemp,
      fase_asociada: fase,
      tipo_elemento_wbs: tipo,
      nombre_elemento: nombre,
      peso_pct: pesoRaw,
      presupuesto_asignado: presupuestoRaw,
      duracion_dias: tipo === 'HITO_MARCADOR' ? 0 : Math.max(1, Math.round(duracionRaw)),
      fecha_limite: fechaLimite,
      seleccionado: true,
    });
  }

  // Garantizar al menos un PAQUETE_TRABAJO para evitar WBS degenerado
  if (hitosLimpios.length === 0) return null;
  const hayPaquete = hitosLimpios.some((h) => h.tipo_elemento_wbs === 'PAQUETE_TRABAJO');
  if (!hayPaquete) {
    hitosLimpios[0].tipo_elemento_wbs = 'PAQUETE_TRABAJO';
    hitosLimpios[0].peso_pct = 100;
    hitosLimpios[0].duracion_dias = Math.max(1, hitosLimpios[0].duracion_dias);
  }

  // Normalizar pesos de PAQUETE_TRABAJO para sumar exactamente 100 y marcadores en 0
  const hitosNormalizados = normalizarPesosPaquetesWP(hitosLimpios, false);

  // Si existe presupuestoTope > 0 y la suma de presupuestos en WPs supera 0 o es 0, asegurar coherencia
  if (presupuestoTope > 0) {
    const sumaPresupuesto = hitosNormalizados.reduce(
      (acc, h) => acc + (h.tipo_elemento_wbs === 'PAQUETE_TRABAJO' ? h.presupuesto_asignado : 0),
      0
    );
    if (sumaPresupuesto === 0) {
      for (const h of hitosNormalizados) {
        if (h.tipo_elemento_wbs === 'PAQUETE_TRABAJO') {
          h.presupuesto_asignado = Math.round((presupuestoTope * (h.peso_pct / 100)) * 100) / 100;
        }
      }
    }
  }

  const mapaHitos = new Map<string, PropuestaHitoIA>(
    hitosNormalizados.map((h) => [h.id_temp, h])
  );

  // Procesar tareas garantizando vínculo exclusivo a PAQUETE_TRABAJO
  const tareasCrudas = Array.isArray(parsed.tareas) ? parsed.tareas : [];
  const tareasNormalizadas: PropuestaTareaIA[] = [];

  for (let idx = 0; idx < tareasCrudas.length; idx++) {
    const item = tareasCrudas[idx];
    if (!esObjeto(item)) continue;

    const nombre =
      typeof item.nombre_tarea === 'string' ? item.nombre_tarea.trim() : '';
    if (!nombre) continue;

    const rawHitoId =
      typeof item.hito_temp_id === 'string' ? item.hito_temp_id.trim() : '';
    const destinoWP = encontrarPaqueteMasCercano(hitosNormalizados, rawHitoId);
    if (!destinoWP) continue;

    const hitoRef = mapaHitos.get(destinoWP.id_temp) ?? destinoWP;
    const fechaProgramada = acotarFechaEnRango(
      item.fecha_programada,
      fechaInicio,
      fechaFin,
      hitoRef.fecha_limite
    );

    const horas = Math.max(
      0.5,
      Math.round(numeroPositivoSeguro(item.horas_estimadas, 2) * 10) / 10
    );

    const idTemp =
      typeof item.id_temp === 'string' && item.id_temp.trim().length > 0
        ? item.id_temp.trim()
        : `TAR-${idx + 1}`;

    tareasNormalizadas.push({
      id_temp: idTemp,
      hito_temp_id: destinoWP.id_temp,
      nombre_tarea: nombre,
      prioridad_eisenhower: normalizarPrioridadEisenhower(item.prioridad_eisenhower),
      horas_estimadas: horas,
      fecha_programada: fechaProgramada,
      seleccionado: true,
    });
  }

  // Procesar gastos estimados opcionales
  const gastosCrudos = Array.isArray(parsed.gastos_estimados)
    ? parsed.gastos_estimados
    : [];
  const gastosNormalizados: PropuestaGastoIA[] = [];

  for (let idx = 0; idx < gastosCrudos.length; idx++) {
    const item = gastosCrudos[idx];
    if (!esObjeto(item)) continue;

    const concepto =
      typeof item.concepto === 'string' ? item.concepto.trim() : '';
    const monto = Math.round(numeroPositivoSeguro(item.monto, 0) * 100) / 100;
    if (!concepto || monto <= 0) continue;

    const categoria =
      typeof item.categoria === 'string' && item.categoria.trim().length > 0
        ? item.categoria.trim()
        : 'Operativo';

    const idTemp =
      typeof item.id_temp === 'string' && item.id_temp.trim().length > 0
        ? item.id_temp.trim()
        : `GAS-${idx + 1}`;

    gastosNormalizados.push({
      id_temp: idTemp,
      concepto,
      categoria,
      monto,
      seleccionado: true,
    });
  }

  const propuesta: PropuestaArquitectoIA = {
    north_star_okr: northStar,
    criterios_aceptacion_dod: criteriosDoD,
    hitos: hitosNormalizados,
    tareas: tareasNormalizadas,
  };

  if (gastosNormalizados.length > 0) {
    propuesta.gastos_estimados = gastosNormalizados;
  }

  return propuesta;
}
