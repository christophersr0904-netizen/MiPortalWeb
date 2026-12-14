import { describe, it, expect } from 'vitest';
import { resolverDestinoNavegacionEntidad } from '../mencionesNotasHelpers';
import { normalizeNota } from '../entityNormalizer';

describe('REQ-NOTAS-06: Trazabilidad Global de Notas e Ideas (Fase 6)', () => {
  it('resolverDestinoNavegacionEntidad resuelve correctamente NOTA, IDEA, HITO, CUOTA, EVENTO_GCAL y META', () => {
    expect(resolverDestinoNavegacionEntidad({ tipo: 'NOTA', codigo: 'NOT-00012' })).toBe('NOTA');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'NOT-00099' })).toBe('NOTA');

    expect(resolverDestinoNavegacionEntidad({ tipo: 'IDEA', codigo: 'IDE-261214-AB12' })).toBe('IDEA');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'IDE-261214-ZZ99' })).toBe('IDEA');

    expect(resolverDestinoNavegacionEntidad({ tipo: 'HITO', codigo: 'HIT-003' })).toBe('HITO');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'WP-007' })).toBe('HITO');

    expect(resolverDestinoNavegacionEntidad({ tipo: 'CUOTA', codigo: 'CUO-002' })).toBe('FINANZAS');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'CUO-009' })).toBe('FINANZAS');

    expect(resolverDestinoNavegacionEntidad({ tipo: 'EVENTO_GCAL', codigo: 'GCAL:abc123' })).toBe('EVENTO_GCAL');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'GCAL:xyz789' })).toBe('EVENTO_GCAL');

    expect(resolverDestinoNavegacionEntidad({ tipo: 'META', codigo: 'MET-004' })).toBe('META');
    expect(resolverDestinoNavegacionEntidad({ codigo: 'MET-008' })).toBe('META');
  });

  it('normalizeNota preserva enlaces polimórficos HITO, CUOTA, EVENTO_GCAL, META y NOTA sin degradación', () => {
    const raw = {
      id: '22222222-2222-4222-8222-222222222222',
      codigo_legado: 'NOT-00010',
      titulo: 'Nota de Trazabilidad Completa',
      contenido_markdown: 'Referencias múltiples',
      enlaces_entidades_json: [
        { tipo: 'HITO', codigo: 'WP-001', titulo: 'Paquete Inicial' },
        { tipo: 'CUOTA', codigo: 'CUO-001', titulo: 'Cuota Laptop 1/6' },
        { tipo: 'EVENTO_GCAL', codigo: 'GCAL:evt-1', titulo: 'Reunión Cliente' },
        { tipo: 'META', codigo: 'MET-002', titulo: 'Certificación Cloud' },
        { tipo: 'NOTA', codigo: 'NOT-00002', titulo: 'Nota Relacionada' }
      ]
    };

    const normalizada = normalizeNota(raw);
    expect(normalizada.enlaces_entidades_json.map((e) => e.tipo)).toEqual([
      'HITO',
      'CUOTA',
      'EVENTO_GCAL',
      'META',
      'NOTA'
    ]);
    expect(normalizada.enlaces_entidades_json.map((e) => e.codigo)).toEqual([
      'WP-001',
      'CUO-001',
      'GCAL:evt-1',
      'MET-002',
      'NOT-00002'
    ]);
  });
});
