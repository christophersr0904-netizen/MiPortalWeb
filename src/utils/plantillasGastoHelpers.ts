/**
 * ============================================================================
 * ARCHIVO: src/utils/plantillasGastoHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-02 (Fase 2 — Plantillas Rápidas, Modo Por Detallar y Agrupación por Día)
 * DESCRIPCIÓN: Helpers puros (0 `any`) para plantillas de gasto de 1 toque,
 *              cola de gastos pendientes de detallar y agrupación cronológica.
 * ============================================================================
 */

export type MonedaPlantilla = 'PEN' | 'USD' | 'EUR';

export interface PlantillaGastoRapido {
  id: string;
  nombre: string;
  categoria_gasto: string;
  metodo_pago: string;
  moneda_original: MonedaPlantilla;
  monto_sugerido?: number | null;
  icono: string;
  orden: number;
}

export const PLANTILLAS_GASTO_CONFIG_KEY = 'pmo_plantillas_gasto_rapido';
export const GASTOS_POR_DETALLAR_CONFIG_KEY = 'pmo_gastos_por_detallar';

export const DEFAULT_PLANTILLAS_GASTO: PlantillaGastoRapido[] = [
  {
    id: 'tpl-almuerzo',
    nombre: 'Almuerzo',
    categoria_gasto: 'Alimentación & Supermercado',
    metodo_pago: 'Yape / Plin',
    moneda_original: 'PEN',
    monto_sugerido: 18,
    icono: 'Utensils',
    orden: 1
  },
  {
    id: 'tpl-taxi',
    nombre: 'Taxi / Movilidad',
    categoria_gasto: 'Transporte & Movilidad',
    metodo_pago: 'Yape / Plin',
    moneda_original: 'PEN',
    monto_sugerido: 15,
    icono: 'Car',
    orden: 2
  },
  {
    id: 'tpl-cafe',
    nombre: 'Café',
    categoria_gasto: 'Ocio, Restaurantes & Suscripciones',
    metodo_pago: 'Yape / Plin',
    moneda_original: 'PEN',
    monto_sugerido: 12,
    icono: 'Coffee',
    orden: 3
  },
  {
    id: 'tpl-yape-rapido',
    nombre: 'Yape Rápido',
    categoria_gasto: 'Varios',
    metodo_pago: 'Yape / Plin',
    moneda_original: 'PEN',
    monto_sugerido: null,
    icono: 'Zap',
    orden: 4
  },
  {
    id: 'tpl-supermercado',
    nombre: 'Supermercado',
    categoria_gasto: 'Alimentación & Supermercado',
    metodo_pago: 'Tarjeta de Crédito',
    moneda_original: 'PEN',
    monto_sugerido: null,
    icono: 'ShoppingBag',
    orden: 5
  }
];

function esMonedaValida(valor: unknown): valor is MonedaPlantilla {
  return valor === 'PEN' || valor === 'USD' || valor === 'EUR';
}

export function normalizarPlantillasGasto(raw: unknown): PlantillaGastoRapido[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PLANTILLAS_GASTO.map((p) => ({ ...p }));
  }

  const normalizadas: PlantillaGastoRapido[] = [];
  const idsVistos = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const nombre = typeof rec.nombre === 'string' ? rec.nombre.trim() : '';
    if (!nombre) continue;

    const idRaw = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `tpl-custom-${i + 1}`;
    if (idsVistos.has(idRaw)) continue;
    idsVistos.add(idRaw);

    const montoNum = rec.monto_sugerido === null || rec.monto_sugerido === undefined || rec.monto_sugerido === ''
      ? null
      : Number(rec.monto_sugerido);

    normalizadas.push({
      id: idRaw,
      nombre,
      categoria_gasto: typeof rec.categoria_gasto === 'string' && rec.categoria_gasto.trim()
        ? rec.categoria_gasto.trim()
        : 'Varios',
      metodo_pago: typeof rec.metodo_pago === 'string' && rec.metodo_pago.trim()
        ? rec.metodo_pago.trim()
        : 'Yape / Plin',
      moneda_original: esMonedaValida(rec.moneda_original) ? rec.moneda_original : 'PEN',
      monto_sugerido: montoNum !== null && Number.isFinite(montoNum) && montoNum > 0 ? montoNum : null,
      icono: typeof rec.icono === 'string' && rec.icono.trim() ? rec.icono.trim() : 'Zap',
      orden: Number.isFinite(Number(rec.orden)) ? Number(rec.orden) : i + 1
    });
  }

  if (normalizadas.length === 0) {
    return DEFAULT_PLANTILLAS_GASTO.map((p) => ({ ...p }));
  }

  return normalizadas.sort((a, b) => a.orden - b.orden);
}

export function normalizarIdsPorDetallar(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const vistos = new Set<string>();
  const resultado: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const limpio = item.trim();
    if (!limpio || vistos.has(limpio)) continue;
    vistos.add(limpio);
    resultado.push(limpio);
  }
  return resultado;
}

/**
 * REQ-FINANZAS-12: Merge sin lost-updates por ID de plantillas rápidas entre dispositivos.
 * Preserva todos los elementos únicos de ambos orígenes; ante colisión de ID prioriza `locales`.
 */
export function mergePlantillasGastoPorId(
  remotas: unknown,
  locales: unknown
): PlantillaGastoRapido[] {
  const arrRem = Array.isArray(remotas) ? normalizarPlantillasGasto(remotas) : [];
  const arrLoc = Array.isArray(locales) ? normalizarPlantillasGasto(locales) : [];
  if (arrRem.length === 0 && arrLoc.length === 0) {
    return DEFAULT_PLANTILLAS_GASTO.map((p) => ({ ...p }));
  }
  const mapa = new Map<string, PlantillaGastoRapido>();
  for (const p of arrRem) {
    mapa.set(p.id, { ...p });
  }
  for (const p of arrLoc) {
    mapa.set(p.id, { ...p });
  }
  return Array.from(mapa.values()).sort((a, b) => a.orden - b.orden);
}

/**
 * REQ-FINANZAS-12: Merge por unión de IDs de gastos "por detallar" sin lost-updates.
 * Si se provee `idsGastosValidos` (con al menos un ID), depura referencias a gastos ya eliminados.
 */
export function mergeGastosPorDetallar(
  remotos: unknown,
  locales: unknown,
  idsGastosValidos?: Set<string>
): string[] {
  const rem = normalizarIdsPorDetallar(remotos);
  const loc = normalizarIdsPorDetallar(locales);
  const union = new Set<string>([...rem, ...loc]);
  if (idsGastosValidos && idsGastosValidos.size > 0) {
    return Array.from(union).filter((id) => idsGastosValidos.has(id));
  }
  return Array.from(union);
}

export function agregarIdPorDetallar(lista: readonly string[], id: string): string[] {
  const limpio = id.trim();
  if (!limpio) return [...lista];
  if (lista.includes(limpio)) return [...lista];
  return [...lista, limpio];
}

export function quitarIdPorDetallar(lista: readonly string[], id: string): string[] {
  const limpio = id.trim();
  if (!limpio) return [...lista];
  return lista.filter((item) => item !== limpio);
}

export type ClaveGrupoTransaccion = 'PROGRAMADOS' | 'HOY' | 'AYER' | 'ANTERIORES';

export interface TransaccionAgrupable {
  fecha: string;
  esConciliado: boolean;
  montoPen: number;
  tipo: 'INGRESO' | 'GASTO';
}

export interface GrupoTransaccionesDia<T extends TransaccionAgrupable> {
  clave: ClaveGrupoTransaccion;
  titulo: string;
  items: T[];
  conteo: number;
  subtotalNetoPen: number;
}

function restarUnDiaIso(fechaIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaIso.trim());
  if (!match) return '';
  const dt = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function agruparTransaccionesPorDia<T extends TransaccionAgrupable>(
  transacciones: readonly T[],
  hoyIso: string
): GrupoTransaccionesDia<T>[] {
  const hoyNorm = hoyIso.trim().split('T')[0];
  const ayerNorm = restarUnDiaIso(hoyNorm);

  const buckets: Record<ClaveGrupoTransaccion, T[]> = {
    PROGRAMADOS: [],
    HOY: [],
    AYER: [],
    ANTERIORES: []
  };

  for (const trx of transacciones) {
    if (!trx.esConciliado) {
      buckets.PROGRAMADOS.push(trx);
      continue;
    }
    const fechaNorm = (trx.fecha || '').trim().split('T')[0];
    if (fechaNorm === hoyNorm) {
      buckets.HOY.push(trx);
    } else if (ayerNorm && fechaNorm === ayerNorm) {
      buckets.AYER.push(trx);
    } else {
      buckets.ANTERIORES.push(trx);
    }
  }

  const definiciones: Array<{ clave: ClaveGrupoTransaccion; titulo: string }> = [
    { clave: 'PROGRAMADOS', titulo: 'Programados Próximos' },
    { clave: 'HOY', titulo: 'Hoy' },
    { clave: 'AYER', titulo: 'Ayer' },
    { clave: 'ANTERIORES', titulo: 'Anteriores' }
  ];

  const grupos: GrupoTransaccionesDia<T>[] = [];
  for (const def of definiciones) {
    const items = buckets[def.clave];
    if (items.length === 0) continue;
    const subtotalNetoPen = items.reduce(
      (acc, item) => acc + (item.tipo === 'INGRESO' ? Number(item.montoPen || 0) : -Number(item.montoPen || 0)),
      0
    );
    grupos.push({
      clave: def.clave,
      titulo: def.titulo,
      items,
      conteo: items.length,
      subtotalNetoPen
    });
  }

  return grupos;
}
