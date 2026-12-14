import { describe, it, expect } from 'vitest';
import type { AdjuntoDrive, NotaRecord } from '../../types';
import {
  esImagenAdjunto,
  esAdjuntoMetaSoloReferencia,
  validarCapacidadAdjuntosNota,
  construirAdjuntoDesdeIdea,
  MAX_ADJUNTOS_POR_NOTA,
  MAX_BYTES_ADJUNTOS_NOTA
} from '../adjuntosHelpers';
import { sanitizarNotaPayload } from '../../services/syncPayloadSanitizer';

describe('REQ-NOTAS-04: adjuntosHelpers y Blindaje Sync (Fase 4)', () => {
  it('esImagenAdjunto clasifica correctamente DataURL imagen, MIME imagen, PDF y meta://', () => {
    expect(esImagenAdjunto({ url: 'data:image/webp;base64,AAAA', mimeType: 'image/webp' })).toBe(true);
    expect(esImagenAdjunto({ url: 'https://cdn.local/foto.jpg', mimeType: 'image/jpeg' })).toBe(true);
    expect(esImagenAdjunto({ url: 'data:application/pdf;base64,JVBER', mimeType: 'application/pdf' })).toBe(false);
    expect(esImagenAdjunto({ url: 'meta://foto.png|900000|image/png', mimeType: 'image/png' })).toBe(false);
    expect(esAdjuntoMetaSoloReferencia('meta://doc.pdf|700000|application/pdf')).toBe(true);
    expect(esAdjuntoMetaSoloReferencia('data:image/png;base64,123')).toBe(false);
  });

  it('validarCapacidadAdjuntosNota aplica límites de cantidad (MAX_ADJUNTOS_POR_NOTA) y peso total (MAX_BYTES_ADJUNTOS_NOTA)', () => {
    const base: AdjuntoDrive[] = Array.from({ length: MAX_ADJUNTOS_POR_NOTA }, (_, i) => ({
      id: `adj_${i}`,
      nombre: `foto_${i}.webp`,
      url: 'data:image/webp;base64,AAAA',
      mimeType: 'image/webp'
    }));

    const excedeCantidad = validarCapacidadAdjuntosNota(base, {
      id: 'adj_extra',
      nombre: 'extra.webp',
      url: 'data:image/webp;base64,BBBB',
      mimeType: 'image/webp'
    });
    expect(excedeCantidad.permitido).toBe(false);
    expect(excedeCantidad.motivo).toContain(String(MAX_ADJUNTOS_POR_NOTA));

    const adjuntoGrande: AdjuntoDrive = {
      id: 'adj_big',
      nombre: 'grande.bin',
      url: 'x'.repeat(MAX_BYTES_ADJUNTOS_NOTA + 100),
      mimeType: 'application/octet-stream'
    };
    const excedeBytes = validarCapacidadAdjuntosNota([], adjuntoGrande);
    expect(excedeBytes.permitido).toBe(false);

    const valido = validarCapacidadAdjuntosNota(base.slice(0, 2), {
      id: 'adj_ok',
      nombre: 'ok.webp',
      url: 'data:image/webp;base64,CCCC',
      mimeType: 'image/webp'
    });
    expect(valido.permitido).toBe(true);
  });

  it('sanitizarNotaPayload preserva adjuntos válidos y degrada a meta:// adjuntos > 500KB para prevenir HTTP 413', () => {
    const nota: NotaRecord = {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'NOT-00001',
      titulo: 'Nota con adjuntos',
      contenido_markdown: 'Contenido',
      tipo_nota: 'MODULAR',
      block_nombre: '',
      color_tema: 'default',
      color: 'default',
      es_fijada: false,
      fijada: false,
      checklists_json: [],
      enlaces_entidades_json: [],
      etiquetas: [],
      adjuntos_drive_json: [
        {
          id: 'adj_ok',
          nombre: 'mini.webp',
          url: 'data:image/webp;base64,AAAA',
          mimeType: 'image/webp'
        },
        {
          id: 'adj_gigante',
          nombre: 'plano_pesado.png',
          url: `data:image/png;base64,${'A'.repeat(520 * 1024)}`,
          mimeType: 'image/png'
        }
      ],
      version: 1,
      created_at: '2026-12-13T10:00:00.000Z',
      updated_at: '2026-12-13T10:00:00.000Z',
      sync_status: 'pending'
    };

    const sanitizado = sanitizarNotaPayload(nota);
    expect(sanitizado.adjuntos_drive_json).toHaveLength(2);
    expect(sanitizado.adjuntos_drive_json[0].url).toBe('data:image/webp;base64,AAAA');
    expect(sanitizado.adjuntos_drive_json[1].url).toBe('meta://plano_pesado.png');
  });

  it('construirAdjuntoDesdeIdea extrae nombre y mimeType desde meta:// o data URI', () => {
    const metaAdj = construirAdjuntoDesdeIdea({
      id: 'idea-9',
      codigo_legado: 'IDE-261213-ABCD',
      url_adjunto_drive: 'meta://contrato.pdf|620000|application/pdf',
      tipo_captura: 'ARCHIVO'
    });
    expect(metaAdj).toEqual({
      id: 'idea_adj_idea-9',
      nombre: 'contrato.pdf',
      url: 'meta://contrato.pdf|620000|application/pdf',
      mimeType: 'application/pdf'
    });
  });
});
