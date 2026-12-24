/**
 * ============================================================================
 * ARCHIVO: src/utils/dependenciasKanbanHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-KANBAN-15 (Fase B — Prevención de Ciclos de Dependencias)
 * DESCRIPCIÓN: Helpers puros BFS/DFS para detectar sucesoras transitivas y
 *              prevenir ciclos (A -> A, A -> B -> A, A -> B -> C -> A) en el
 *              grafo de dependencias del tablero Kanban.
 * ============================================================================
 */

export interface TareaDependenciaLigera {
  id: string;
  codigo_legado?: string;
  id_dependencia?: string;
  dependencia_tarea_id?: string;
}

function normalizarClave(valor?: string | null): string {
  return String(valor || '').trim().toUpperCase();
}

function extraerTokensDependencia(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/[\s,;|]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Recolecta en un `Set` todas las claves normalizadas (tanto `id` como `codigo_legado`)
 * de las tareas que dependen directa o transitivamente de `tareaId`.
 * Protegido contra ciclos preexistentes mediante conjunto `visitados`.
 */
export function obtenerSucesorasTransitivas(
  tareaId: string,
  todasLasTareas: TareaDependenciaLigera[],
  codigoLegadoOpcional?: string
): Set<string> {
  const resultado = new Set<string>();
  const claveInicioId = normalizarClave(tareaId);
  const claveInicioCod = normalizarClave(codigoLegadoOpcional);

  if (!claveInicioId && !claveInicioCod) return resultado;

  // Mapa de clave (id o codigo_legado) -> conjunto de tareas que la tienen como predecesora
  const sucesorasDirectas = new Map<string, TareaDependenciaLigera[]>();

  // Resolver también el código legado de la tarea raíz si no se pasó explícitamente
  const clavesRaiz = new Set<string>();
  if (claveInicioId) clavesRaiz.add(claveInicioId);
  if (claveInicioCod) clavesRaiz.add(claveInicioCod);

  for (const t of todasLasTareas) {
    const tId = normalizarClave(t.id);
    const tCod = normalizarClave(t.codigo_legado);
    if ((claveInicioId && (tId === claveInicioId || tCod === claveInicioId)) ||
        (claveInicioCod && (tId === claveInicioCod || tCod === claveInicioCod))) {
      if (tId) clavesRaiz.add(tId);
      if (tCod) clavesRaiz.add(tCod);
    }

    const depRaw = t.id_dependencia || t.dependencia_tarea_id || '';
    const tokens = extraerTokensDependencia(depRaw);
    for (const token of tokens) {
      const lista = sucesorasDirectas.get(token);
      if (lista) {
        lista.push(t);
      } else {
        sucesorasDirectas.set(token, [t]);
      }
    }
  }

  // BFS desde todas las claves de la tarea raíz
  const cola: string[] = Array.from(clavesRaiz);
  const visitados = new Set<string>(clavesRaiz);

  while (cola.length > 0) {
    const actual = cola.shift()!;
    const dependientes = sucesorasDirectas.get(actual);
    if (!dependientes) continue;

    for (const depTask of dependientes) {
      const dId = normalizarClave(depTask.id);
      const dCod = normalizarClave(depTask.codigo_legado);

      if (dId && !clavesRaiz.has(dId)) {
        resultado.add(dId);
      }
      if (dCod && !clavesRaiz.has(dCod)) {
        resultado.add(dCod);
      }

      if (dId && !visitados.has(dId)) {
        visitados.add(dId);
        cola.push(dId);
      }
      if (dCod && !visitados.has(dCod)) {
        visitados.add(dCod);
        cola.push(dCod);
      }
    }
  }

  return resultado;
}

/**
 * Retorna `true` si asignar `nuevaDependenciaRaw` como predecesora de `tareaId`
 * introduce una auto-referencia (`A -> A`) o un ciclo directo/transitivo (`A -> B -> ... -> A`).
 */
export function generaCicloDependencia(
  tareaId: string,
  nuevaDependenciaRaw: string,
  todasLasTareas: TareaDependenciaLigera[],
  codigoLegadoOpcional?: string
): boolean {
  const tokensNuevaDep = extraerTokensDependencia(nuevaDependenciaRaw);
  if (tokensNuevaDep.length === 0) return false;

  const clavesPropias = new Set<string>();
  const idNorm = normalizarClave(tareaId);
  const codNorm = normalizarClave(codigoLegadoOpcional);
  if (idNorm) clavesPropias.add(idNorm);
  if (codNorm) clavesPropias.add(codNorm);

  for (const t of todasLasTareas) {
    const tId = normalizarClave(t.id);
    const tCod = normalizarClave(t.codigo_legado);
    if ((idNorm && (tId === idNorm || tCod === idNorm)) ||
        (codNorm && (tId === codNorm || tCod === codNorm))) {
      if (tId) clavesPropias.add(tId);
      if (tCod) clavesPropias.add(tCod);
    }
  }

  // 1. Auto-referencia directa (A -> A)
  for (const tok of tokensNuevaDep) {
    if (clavesPropias.has(tok)) return true;
  }

  // 2. Ciclo directo o transitivo (la nueva predecesora es sucesora de esta tarea)
  const sucesoras = obtenerSucesorasTransitivas(tareaId, todasLasTareas, codigoLegadoOpcional);
  for (const tok of tokensNuevaDep) {
    if (sucesoras.has(tok)) return true;
  }

  return false;
}
