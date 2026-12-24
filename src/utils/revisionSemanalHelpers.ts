import type {
  NivelImpactoRiesgo,
  NivelProbabilidadRiesgo,
  TradeOffCriterioItem,
  TradeOffOpcionItem
} from '../types';

export type SaludSugerida360 = 'VERDE' | 'AMBAR' | 'ROJO';

export interface ContextoSaludProyecto {
  spi: number;
  cpi: number;
  hitosVencidos: number;
  riesgosAltosActivos: number;
  tareasVencidas?: number;
  burnPct?: number;
}

export interface ResultadoSaludSugerida {
  salud: SaludSugerida360;
  motivos: string[];
}

export interface ResultadoOpcionTradeOff {
  opcionId: string;
  nombre: string;
  puntaje: number;
}

export interface ResultadoMatrizTradeOff {
  pesoTotal: number;
  esValido: boolean;
  resultadosPorOpcion: ResultadoOpcionTradeOff[];
  ganadora: ResultadoOpcionTradeOff | null;
}

/**
 * Calcula la suma total de pesos de criterios de la Matriz Trade-Off.
 */
export function calcularPesoTotalTradeOff(criterios: TradeOffCriterioItem[]): number {
  const suma = criterios.reduce((acc, c) => {
    const val = Number(c.peso);
    return acc + (Number.isFinite(val) && val >= 0 ? val : 0);
  }, 0);
  return Math.round(suma * 100) / 100;
}

/**
 * Devuelve una nueva lista inmutable de criterios con sus pesos balanceados a exactamente 100%.
 */
export function autoBalancearPesosTradeOff(
  criterios: TradeOffCriterioItem[]
): TradeOffCriterioItem[] {
  if (criterios.length === 0) return [];
  const copia = criterios.map((c) => {
    const val = Number(c.peso);
    const pesoFinito = Number.isFinite(val) && val > 0 ? val : 0;
    return { ...c, peso: pesoFinito };
  });
  const sumaActual = copia.reduce((acc, c) => acc + c.peso, 0);

  if (!Number.isFinite(sumaActual) || sumaActual <= 0) {
    const base = Math.floor(100 / copia.length);
    let resto = 100 - base * copia.length;
    return copia.map((c) => {
      const extra = resto > 0 ? 1 : 0;
      if (resto > 0) resto -= 1;
      return { ...c, peso: base + extra };
    });
  }

  let acumulado = 0;
  return copia.map((c, idx) => {
    if (idx === copia.length - 1) {
      return { ...c, peso: Math.max(0, 100 - acumulado) };
    }
    const escalado = Math.round((c.peso / sumaActual) * 100);
    const acotado = Math.min(escalado, Math.max(0, 100 - acumulado));
    acumulado += acotado;
    return { ...c, peso: acotado };
  });
}

/**
 * Calcula puntajes ponderados (escala 0..5) y valida pesoTotal === 100.
 */
export function calcularMatrizTradeOff(
  criterios: TradeOffCriterioItem[],
  opciones: TradeOffOpcionItem[]
): ResultadoMatrizTradeOff {
  const pesoTotal = calcularPesoTotalTradeOff(criterios);
  const esValido = pesoTotal === 100 && criterios.length >= 1 && opciones.length >= 2;

  const resultadosPorOpcion: ResultadoOpcionTradeOff[] = opciones.map((op) => {
    const puntajeCrudo = criterios.reduce((acc, crit) => {
      const peso = Number(crit.peso);
      const rawScore = Number(op.puntajes[crit.id]);
      const pesoSeguro = Number.isFinite(peso) && peso > 0 ? peso : 0;
      const scoreSeguro = Number.isFinite(rawScore) ? Math.min(5, Math.max(0, rawScore)) : 0;
      return acc + (pesoSeguro / 100) * scoreSeguro;
    }, 0);

    return {
      opcionId: op.id,
      nombre: op.nombre.trim() || 'Opción sin nombre',
      puntaje: Math.round(puntajeCrudo * 100) / 100
    };
  });

  let ganadora: ResultadoOpcionTradeOff | null = null;
  for (const res of resultadosPorOpcion) {
    if (!ganadora || res.puntaje > ganadora.puntaje) {
      ganadora = res;
    }
  }

  return {
    pesoTotal,
    esValido,
    resultadosPorOpcion,
    ganadora
  };
}

/**
 * Calcula severidad de riesgo (Probabilidad × Impacto en escala 1..9).
 */
export function calcularSeveridadRiesgo(
  probabilidad: NivelProbabilidadRiesgo,
  impacto: NivelImpactoRiesgo
): { score: number; nivel: 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA' } {
  const mapaProb: Record<NivelProbabilidadRiesgo, number> = {
    BAJA: 1,
    MEDIA: 2,
    ALTA: 3
  };
  const mapaImp: Record<NivelImpactoRiesgo, number> = {
    BAJO: 1,
    MEDIO: 2,
    ALTO: 3
  };
  const score = (mapaProb[probabilidad] ?? 2) * (mapaImp[impacto] ?? 2);
  if (score >= 6) return { score, nivel: 'CRITICA' };
  if (score >= 4) return { score, nivel: 'ALTA' };
  if (score >= 2) return { score, nivel: 'MEDIA' };
  return { score, nivel: 'BAJA' };
}

/**
 * Sugiere semáforo ejecutivo (VERDE / AMBAR / ROJO) a partir de SPI, CPI, hitos vencidos,
 * riesgos altos/críticos activos y desviaciones operativas.
 */
export function sugerirSaludProyecto(ctx: ContextoSaludProyecto): ResultadoSaludSugerida {
  const motivosCriticos: string[] = [];
  const motivosAlerta: string[] = [];

  if (Number.isFinite(ctx.spi) && ctx.spi > 0 && ctx.spi < 0.75) {
    motivosCriticos.push(`SPI crítico (${ctx.spi.toFixed(2)})`);
  } else if (Number.isFinite(ctx.spi) && ctx.spi > 0 && ctx.spi < 0.92) {
    motivosAlerta.push(`SPI bajo presión (${ctx.spi.toFixed(2)})`);
  }

  if (Number.isFinite(ctx.cpi) && ctx.cpi > 0 && ctx.cpi < 0.8) {
    motivosCriticos.push(`CPI en sobrecosto severo (${ctx.cpi.toFixed(2)})`);
  } else if (Number.isFinite(ctx.cpi) && ctx.cpi > 0 && ctx.cpi < 0.95) {
    motivosAlerta.push(`CPI ajustado (${ctx.cpi.toFixed(2)})`);
  }

  if (ctx.hitosVencidos >= 2) {
    motivosCriticos.push(`${ctx.hitosVencidos} hitos vencidos`);
  } else if (ctx.hitosVencidos === 1) {
    motivosAlerta.push('1 hito vencido');
  }

  if (ctx.riesgosAltosActivos >= 2) {
    motivosCriticos.push(`${ctx.riesgosAltosActivos} riesgos altos/críticos activos`);
  } else if (ctx.riesgosAltosActivos === 1) {
    motivosAlerta.push('1 riesgo alto/crítico activo');
  }

  if (typeof ctx.burnPct === 'number' && Number.isFinite(ctx.burnPct) && ctx.burnPct > 105) {
    motivosCriticos.push(`Burn Rate excedido (${ctx.burnPct}%)`);
  } else if (typeof ctx.burnPct === 'number' && Number.isFinite(ctx.burnPct) && ctx.burnPct > 85) {
    motivosAlerta.push(`Burn Rate elevado (${ctx.burnPct}%)`);
  }

  if (typeof ctx.tareasVencidas === 'number' && ctx.tareasVencidas >= 2) {
    motivosAlerta.push(`${ctx.tareasVencidas} tareas vencidas`);
  }

  if (motivosCriticos.length > 0) {
    return {
      salud: 'ROJO',
      motivos: [...motivosCriticos, ...motivosAlerta]
    };
  }

  if (motivosAlerta.length > 0) {
    return {
      salud: 'AMBAR',
      motivos: motivosAlerta
    };
  }

  return {
    salud: 'VERDE',
    motivos: ['Cronograma, presupuesto y riesgos dentro de parámetros saludables']
  };
}

export function normalizarHealthStatusASalud360(raw?: string): SaludSugerida360 {
  const lower = String(raw || '').toLowerCase();
  if (lower.includes('rojo') || lower.includes('crit') || lower.includes('bloq')) {
    return 'ROJO';
  }
  if (lower.includes('ambar') || lower.includes('ámbar') || lower.includes('riesgo') || lower.includes('amarillo') || lower.includes('alerta')) {
    return 'AMBAR';
  }
  return 'VERDE';
}
