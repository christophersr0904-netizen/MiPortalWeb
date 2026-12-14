import { describe, it, expect } from 'vitest';
import type { IdeaRecord } from '../../../types';
import {
  clasificarContadoresIdeas,
  extraerHashtagsDeTexto,
  filtrarIdeasPanel,
  generarCodigoIdeaCorrelativo
} from '../../../utils/panelIdeasHelpers';

const crearIdeaMock = (overrides: Partial<IdeaRecord>): IdeaRecord => ({
  id: 'idea-1',
  user_id: '00000000-0000-0000-0000-000000000001',
  codigo_legado: 'IDE-261213-AAAA',
  enunciado_idea: 'Idea base',
  tipo_captura: 'TEXTO',
  estado: 'CAPTURA',
  fecha_captura: '2026-12-13T10:00:00.000Z',
  updated_at: '2026-12-13T10:00:00.000Z',
  sync_status: 'synced',
  ...overrides
});

describe('REQ-NOTAS-02: panelIdeasHelpers (Fase 2)', () => {
  it('extraerHashtagsDeTexto extrae etiquetas en minúsculas sin duplicados y limpia el enunciado', () => {
    const res = extraerHashtagsDeTexto('Diseñar dashboard móvil #UX #Finanzas #ux #Análisis');
    expect(res.textoLimpio).toBe('Diseñar dashboard móvil');
    expect(res.etiquetas).toEqual(['ux', 'finanzas', 'análisis']);

    const soloTags = extraerHashtagsDeTexto('#ideas #roadmap');
    expect(soloTags.etiquetas).toEqual(['ideas', 'roadmap']);
    expect(soloTags.textoLimpio).toBe('#ideas #roadmap');
  });

  it('clasificarContadoresIdeas agrupa correctamente Inbox, Incubación y Procesadas', () => {
    const ideas: IdeaRecord[] = [
      crearIdeaMock({ id: '1', estado: 'CAPTURA' }),
      crearIdeaMock({ id: '2', estado: 'CAPTURA' }),
      crearIdeaMock({ id: '3', estado: 'INCUBACION' }),
      crearIdeaMock({ id: '4', estado: 'CONVERTIDA' }),
      crearIdeaMock({ id: '5', estado: 'DESCARTADA' })
    ];

    expect(clasificarContadoresIdeas(ideas)).toEqual({
      inbox: 2,
      incubacion: 1,
      procesadas: 2
    });
  });

  it('filtrarIdeasPanel filtra por pestaña y busca por enunciado, contexto y #etiqueta', () => {
    const ideas: IdeaRecord[] = [
      crearIdeaMock({
        id: '1',
        codigo_legado: 'IDE-261213-0001',
        enunciado_idea: 'Automatizar reportes semanales',
        detalle_contexto: 'Conectar con flujo financiero',
        estado: 'CAPTURA',
        etiquetas: ['automatizacion', 'finanzas'],
        updated_at: '2026-12-13T09:00:00.000Z'
      }),
      crearIdeaMock({
        id: '2',
        codigo_legado: 'IDE-261213-0002',
        enunciado_idea: 'Plan de lectura trimestral',
        estado: 'INCUBACION',
        etiquetas: ['habitos'],
        updated_at: '2026-12-13T11:00:00.000Z'
      }),
      crearIdeaMock({
        id: '3',
        codigo_legado: 'IDE-261213-0003',
        enunciado_idea: 'Rediseño Kanban móvil',
        estado: 'CONVERTIDA',
        entidad_convertida: 'Proyecto',
        updated_at: '2026-12-13T12:00:00.000Z'
      })
    ];

    expect(filtrarIdeasPanel(ideas, 'INBOX', '').map((i) => i.id)).toEqual(['1']);
    expect(filtrarIdeasPanel(ideas, 'INCUBACION', '').map((i) => i.id)).toEqual(['2']);
    expect(filtrarIdeasPanel(ideas, 'PROCESADAS', '').map((i) => i.id)).toEqual(['3']);

    // Búsqueda por #etiqueta y por contexto
    expect(filtrarIdeasPanel(ideas, 'INBOX', '#finanzas').map((i) => i.id)).toEqual(['1']);
    expect(filtrarIdeasPanel(ideas, 'INBOX', 'flujo financiero').map((i) => i.id)).toEqual(['1']);
    expect(filtrarIdeasPanel(ideas, 'INCUBACION', 'habitos').map((i) => i.id)).toEqual(['2']);
    expect(filtrarIdeasPanel(ideas, 'INBOX', 'inexistente')).toEqual([]);
  });

  it('generarCodigoIdeaCorrelativo respeta el patrón IDE-YYMMDD-XXXX', () => {
    const codigo = generarCodigoIdeaCorrelativo(new Date(2026, 11, 13));
    expect(codigo).toMatch(/^IDE-261213-[A-Z0-9]{4}$/);
  });
});
