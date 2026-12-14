import { describe, it, expect } from 'vitest';
import type { NotaRecord, VinculoEntidad } from '../../types';
import {
  calcularBacklinksDeNota,
  detectarQueryMencionEnCursor,
  fusionarEnlaceSinDuplicados,
  inferirTipoEntidadDesdeCodigo,
  parsearChecklistDesdeIA,
  parsearClasificacionIdeaIA,
  parsearTareasDesdeIA
} from '../mencionesNotasHelpers';

const crearNotaMock = (overrides: Partial<NotaRecord>): NotaRecord => ({
  id: 'nota-1',
  user_id: '00000000-0000-0000-0000-000000000001',
  codigo_legado: 'NOT-00001',
  titulo: 'Nota base',
  contenido_markdown: '',
  tipo_nota: 'MODULAR',
  block_nombre: '',
  color_tema: 'default',
  color: 'default',
  es_fijada: false,
  fijada: false,
  checklists_json: [],
  adjuntos_drive_json: [],
  enlaces_entidades_json: [],
  etiquetas: [],
  version: 1,
  created_at: '2026-12-13T10:00:00.000Z',
  updated_at: '2026-12-13T10:00:00.000Z',
  sync_status: 'synced',
  ...overrides
});

describe('REQ-NOTAS-05: mencionesNotasHelpers y Parsers IA (Fase 5)', () => {
  it('detectarQueryMencionEnCursor detecta @ tras inicio/espacio e ignora correos electrónicos', () => {
    expect(detectarQueryMencionEnCursor('@PRO', 4)).toEqual({
      activo: true,
      query: 'PRO',
      startIndex: 0
    });

    expect(detectarQueryMencionEnCursor('Revisar @TAR-01', 15)).toEqual({
      activo: true,
      query: 'TAR-01',
      startIndex: 8
    });

    expect(detectarQueryMencionEnCursor('Contacto user@mail.com', 18)).toEqual({
      activo: false,
      query: '',
      startIndex: -1
    });
  });

  it('inferirTipoEntidadDesdeCodigo mapea los 9 prefijos canónicos', () => {
    expect(inferirTipoEntidadDesdeCodigo('PRO-001')).toBe('PROYECTO');
    expect(inferirTipoEntidadDesdeCodigo('@PROY-002')).toBe('PROYECTO');
    expect(inferirTipoEntidadDesdeCodigo('TAR-010')).toBe('TAREA');
    expect(inferirTipoEntidadDesdeCodigo('HIT-003')).toBe('HITO');
    expect(inferirTipoEntidadDesdeCodigo('WP-004')).toBe('HITO');
    expect(inferirTipoEntidadDesdeCodigo('ACT-005')).toBe('HABITO');
    expect(inferirTipoEntidadDesdeCodigo('MET-006')).toBe('META');
    expect(inferirTipoEntidadDesdeCodigo('GAS-007')).toBe('GASTO');
    expect(inferirTipoEntidadDesdeCodigo('ING-008')).toBe('INGRESO');
    expect(inferirTipoEntidadDesdeCodigo('IDE-261213-ABCD')).toBe('IDEA');
    expect(inferirTipoEntidadDesdeCodigo('@NOT-00001')).toBe('NOTA');
  });

  it('fusionarEnlaceSinDuplicados evita duplicados case-insensitive y calcularBacklinksDeNota detecta enlaces JSON y @NOT- en Markdown', () => {
    const iniciales: VinculoEntidad[] = [
      { tipo: 'PROYECTO', codigo: 'PRO-001', titulo: 'Proyecto Uno' }
    ];
    const sinDuplicar = fusionarEnlaceSinDuplicados(iniciales, {
      tipo: 'PROYECTO',
      codigo: 'pro-001',
      titulo: 'Duplicado'
    });
    expect(sinDuplicar).toHaveLength(1);

    const agregado = fusionarEnlaceSinDuplicados(iniciales, {
      tipo: 'NOTA',
      codigo: 'NOT-00002',
      titulo: 'Nota Dos'
    });
    expect(agregado).toHaveLength(2);

    const notas: NotaRecord[] = [
      crearNotaMock({ id: 'n1', codigo_legado: 'NOT-00001', contenido_markdown: 'Auto @NOT-00001' }),
      crearNotaMock({
        id: 'n2',
        codigo_legado: 'NOT-00002',
        enlaces_entidades_json: [{ tipo: 'NOTA', codigo: 'NOT-00001', titulo: 'Nota Uno' }]
      }),
      crearNotaMock({
        id: 'n3',
        codigo_legado: 'NOT-00003',
        contenido_markdown: 'Ver detalle en @NOT-00001 para contexto.'
      }),
      crearNotaMock({
        id: 'n4',
        codigo_legado: 'NOT-00004',
        contenido_markdown: 'Nota sin referencia.'
      })
    ];

    const backlinks = calcularBacklinksDeNota('NOT-00001', notas);
    expect(backlinks.map((b) => b.codigo_legado)).toEqual(['NOT-00002', 'NOT-00003']);
  });

  it('parsearChecklistDesdeIA, parsearTareasDesdeIA y parsearClasificacionIdeaIA soportan fences Markdown y entradas inválidas', () => {
    const checklist = parsearChecklistDesdeIA('```json\n["Paso 1", "Paso 2", "paso 1"]\n```');
    expect(checklist).toEqual(['Paso 1', 'Paso 2']);
    expect(parsearChecklistDesdeIA('texto sin json')).toEqual([]);

    const tareas = parsearTareasDesdeIA(
      '```json\n[{"titulo":"Revisar contrato","prioridad":"P1","fecha_sugerida":"2026-12-20"},{"titulo":"Enviar correo","prioridad":"P3"}]\n```'
    );
    expect(tareas).toEqual([
      { titulo: 'Revisar contrato', prioridad: 'P1', fecha_sugerida: '2026-12-20' },
      { titulo: 'Enviar correo', prioridad: 'P3' }
    ]);
    expect(parsearTareasDesdeIA('invalido')).toEqual([]);

    const clasif = parsearClasificacionIdeaIA(
      '```json\n{"destino":"HABITO","titulo_sugerido":"Leer 20 minutos","motivo":"Es una práctica diaria."}\n```'
    );
    expect(clasif).toEqual({
      destino: 'HABITO',
      titulo_sugerido: 'Leer 20 minutos',
      motivo: 'Es una práctica diaria.'
    });
    expect(parsearClasificacionIdeaIA('{"destino":"OTRO"}')).toBeNull();
  });
});
