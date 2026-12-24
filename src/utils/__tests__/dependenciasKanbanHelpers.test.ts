import { describe, it, expect } from 'vitest';
import {
  obtenerSucesorasTransitivas,
  generaCicloDependencia,
  type TareaDependenciaLigera
} from '../dependenciasKanbanHelpers';

describe('REQ-KANBAN-15 — Prevención de Ciclos de Dependencias (dependenciasKanbanHelpers)', () => {
  const tareasBase: TareaDependenciaLigera[] = [
    { id: 'id-a', codigo_legado: 'TAR-001', id_dependencia: '' },
    { id: 'id-b', codigo_legado: 'TAR-002', id_dependencia: 'TAR-001' },
    { id: 'id-c', codigo_legado: 'TAR-003', id_dependencia: 'TAR-002' },
    { id: 'id-d', codigo_legado: 'TAR-004', id_dependencia: '' }
  ];

  it('bloquea auto-referencia directa A -> A por id o codigo_legado', () => {
    expect(generaCicloDependencia('id-a', 'TAR-001', tareasBase, 'TAR-001')).toBe(true);
    expect(generaCicloDependencia('id-a', 'id-a', tareasBase, 'TAR-001')).toBe(true);
  });

  it('detecta sucesoras directas y transitivas (A -> B -> C) y bloquea ciclos A -> B -> A y A -> C -> A', () => {
    const sucesorasA = obtenerSucesorasTransitivas('id-a', tareasBase, 'TAR-001');
    expect(sucesorasA.has('TAR-002')).toBe(true);
    expect(sucesorasA.has('ID-B')).toBe(true);
    expect(sucesorasA.has('TAR-003')).toBe(true);
    expect(sucesorasA.has('ID-C')).toBe(true);
    expect(sucesorasA.has('TAR-004')).toBe(false);
    expect(sucesorasA.has('TAR-001')).toBe(false);

    // Ciclo directo: A depende de B (cuando B ya depende de A)
    expect(generaCicloDependencia('id-a', 'TAR-002', tareasBase, 'TAR-001')).toBe(true);
    // Ciclo transitivo: A depende de C (cuando C depende de B y B depende de A)
    expect(generaCicloDependencia('id-a', 'TAR-003', tareasBase, 'TAR-001')).toBe(true);
  });

  it('permite dependencias acíclicas válidas y cadena vacía', () => {
    // A puede depender de D (independiente)
    expect(generaCicloDependencia('id-a', 'TAR-004', tareasBase, 'TAR-001')).toBe(false);
    // D puede depender de C (extiende cadena A -> B -> C -> D sin ciclo)
    expect(generaCicloDependencia('id-d', 'TAR-003', tareasBase, 'TAR-004')).toBe(false);
    // Limpiar dependencia siempre es válido
    expect(generaCicloDependencia('id-a', '', tareasBase, 'TAR-001')).toBe(false);
  });

  it('termina limpiamente sin bucle infinito ante un ciclo preexistente en Dexie', () => {
    const grafoConCicloPrevio: TareaDependenciaLigera[] = [
      { id: 'id-x', codigo_legado: 'TAR-010', id_dependencia: 'TAR-011' },
      { id: 'id-y', codigo_legado: 'TAR-011', id_dependencia: 'TAR-010' }
    ];
    const sucX = obtenerSucesorasTransitivas('id-x', grafoConCicloPrevio, 'TAR-010');
    expect(sucX.has('TAR-011')).toBe(true);
    expect(sucX.has('TAR-010')).toBe(false);
    expect(generaCicloDependencia('id-x', 'TAR-011', grafoConCicloPrevio, 'TAR-010')).toBe(true);
  });
});
