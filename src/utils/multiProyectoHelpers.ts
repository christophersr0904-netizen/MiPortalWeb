import type {
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord,
  TareaRecord,
  TipoRelacionProyecto
} from '../types';

export interface TareaProyectoConOrigen {
  tarea: TareaRecord;
  esCompartida: boolean;
  proyectoOrigenCodigo: string;
}

/**
 * Impide auto-vínculos (origen === destino) y detecta ciclos dirigidos en relaciones
 * jerárquicas/de dependencia ('DEPENDE_DE' y 'PROGRAMA_PADRE').
 * Devuelve `true` si agregar (origenId -> destinoId) genera auto-vínculo o ciclo.
 */
export function detectarCicloRelacionProyecto(
  relaciones: ProyectoRelacionRecord[],
  origenId: string,
  destinoId: string,
  tipo: TipoRelacionProyecto
): boolean {
  const origen = origenId.trim();
  const destino = destinoId.trim();
  if (!origen || !destino) return true;
  if (origen === destino) return true;

  // 'RELACIONADO_CON' es una asociación simétrica sin dirección de bloqueo
  if (tipo === 'RELACIONADO_CON') {
    return false;
  }

  // Construir grafo dirigido para el mismo tipo dirigido (o dependencias combinadas)
  const adyacencia = new Map<string, string[]>();
  for (const rel of relaciones) {
    if (rel.tipo_relacion !== tipo) continue;
    const lista = adyacencia.get(rel.proyecto_origen_id) || [];
    lista.push(rel.proyecto_destino_id);
    adyacencia.set(rel.proyecto_origen_id, lista);
  }

  // Verificar si desde destinoId se puede alcanzar origenId (lo que cerraría un ciclo)
  const visitados = new Set<string>();
  const cola: string[] = [destino];

  while (cola.length > 0) {
    const actual = cola.shift() as string;
    if (actual === origen) return true;
    if (visitados.has(actual)) continue;
    visitados.add(actual);
    const vecinos = adyacencia.get(actual) || [];
    for (const v of vecinos) {
      if (!visitados.has(v)) {
        cola.push(v);
      }
    }
  }

  return false;
}

/**
 * Combina tareas primarias del proyecto + tareas compartidas vía `tareas_proyectos_vinculos`
 * sin duplicar por `id`, etiquetando `esCompartida` y `proyectoOrigenCodigo`.
 */
export function combinarTareasDeProyecto(
  tareasPrimarias: TareaRecord[],
  vinculos: TareaProyectoVinculoRecord[],
  todasLasTareas: TareaRecord[]
): TareaProyectoConOrigen[] {
  const resultado: TareaProyectoConOrigen[] = [];
  const idsIncluidos = new Set<string>();

  for (const t of tareasPrimarias) {
    if (!t.id || idsIncluidos.has(t.id)) continue;
    idsIncluidos.add(t.id);
    resultado.push({
      tarea: t,
      esCompartida: false,
      proyectoOrigenCodigo: t.proyecto_codigo || ''
    });
  }

  if (vinculos.length === 0) return resultado;

  const mapaTareasPorId = new Map<string, TareaRecord>();
  const mapaTareasPorCod = new Map<string, TareaRecord>();
  for (const t of todasLasTareas) {
    if (t.id) mapaTareasPorId.set(t.id, t);
    if (t.codigo_legado) mapaTareasPorCod.set(t.codigo_legado.toUpperCase(), t);
  }

  for (const vinc of vinculos) {
    const tarea =
      mapaTareasPorId.get(vinc.tarea_id) ||
      mapaTareasPorCod.get(String(vinc.tarea_id || '').toUpperCase());
    if (!tarea || !tarea.id || idsIncluidos.has(tarea.id)) continue;
    if (tarea.estado_tarea === '05_Archivado' || tarea.archivado) continue;

    idsIncluidos.add(tarea.id);
    resultado.push({
      tarea,
      esCompartida: true,
      proyectoOrigenCodigo: tarea.proyecto_codigo || 'Sin proyecto'
    });
  }

  return resultado;
}

/**
 * Calcula la posición porcentual acotada (0..100) de una fecha ISO dentro de [inicioRango, finRango].
 */
export function calcularPosicionEnLineaTiempo(
  fechaStr: string | undefined | null,
  inicioRango: string,
  finRango: string
): number {
  if (!fechaStr) return 0;
  const f = fechaStr.trim().slice(0, 10);
  const ini = inicioRango.trim().slice(0, 10);
  const fin = finRango.trim().slice(0, 10);

  const tFecha = new Date(`${f}T00:00:00`).getTime();
  const tInicio = new Date(`${ini}T00:00:00`).getTime();
  const tFin = new Date(`${fin}T00:00:00`).getTime();

  if (Number.isNaN(tFecha) || Number.isNaN(tInicio) || Number.isNaN(tFin)) {
    return 0;
  }
  if (tFin <= tInicio) return 0;

  const ratio = ((tFecha - tInicio) / (tFin - tInicio)) * 100;
  if (ratio <= 0) return 0;
  if (ratio >= 100) return 100;
  return Math.round(ratio * 100) / 100;
}
