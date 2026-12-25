import { describe, it, expect } from 'vitest';
import {
  esUrlAdjuntoSegura,
  esImagenAdjunto,
  construirAdjuntoDesdeIdea
} from '../adjuntosHelpers';
import { sanitizarUrlExterna, normalizeNota } from '../entityNormalizer';
import {
  sanitizarNotaPayload,
  sanitizarIdeaPayload,
  DEFAULT_USER_ID
} from '../../services/syncPayloadSanitizer';
import { calcularReferenciaLiquidezWishlist } from '../wishlistFinanzasHelpers';
import type { IdeaRecord, NotaRecord } from '../../types';

const AUTH_USER_UUID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

describe('REQ-NOTAS-08 (Fase A) — Seguridad Adjuntos, URLs, Sanitizers y Wishlist', () => {
  it('esUrlAdjuntoSegura y esImagenAdjunto aceptan raster/PDF/https y bloquean SVG, HTML y javascript:', () => {
    expect(esUrlAdjuntoSegura('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(esUrlAdjuntoSegura('data:application/pdf;base64,JVBERi0xLjQ=')).toBe(true);
    expect(esUrlAdjuntoSegura('https://cdn.miportalweb.dev/docs/manual.pdf')).toBe(true);

    expect(esUrlAdjuntoSegura('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(esUrlAdjuntoSegura('data:text/html;base64,PHNjcmlwdD4=')).toBe(false);
    expect(esUrlAdjuntoSegura('javascript:alert(1)')).toBe(false);
    expect(esUrlAdjuntoSegura('http://insecure.example.com/a.png')).toBe(false);

    expect(
      esImagenAdjunto({ url: 'data:image/png;base64,iVBORw0KGgo=', mimeType: 'image/png' })
    ).toBe(true);
    expect(
      esImagenAdjunto({ url: 'data:image/svg+xml;base64,PHN2Zz4=', mimeType: 'image/svg+xml' })
    ).toBe(false);
    expect(
      esImagenAdjunto({ url: 'javascript:alert(1)', mimeType: 'image/png' })
    ).toBe(false);

    expect(
      construirAdjuntoDesdeIdea({
        id: 'idea-1',
        url_adjunto_drive: 'data:image/svg+xml;base64,PHN2Zz4='
      })
    ).toBeNull();
  });

  it('sanitizarUrlExterna aplica allowlist estricta (https/http/mailto) y rechaza esquemas peligrosos o malformados', () => {
    expect(sanitizarUrlExterna('https://amazon.com/dp/B001')).toBe('https://amazon.com/dp/B001');
    expect(sanitizarUrlExterna('http://localhost:5173/notas')).toBe('http://localhost:5173/notas');
    expect(sanitizarUrlExterna('javascript:alert(1)')).toBeUndefined();
    expect(sanitizarUrlExterna('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(sanitizarUrlExterna('ftp://files.example.com/a')).toBeUndefined();
    expect(sanitizarUrlExterna('no es una url')).toBeUndefined();
  });

  it('sanitizarNotaPayload y sanitizarIdeaPayload resuelven user_id autenticado y acotan campos sobredimensionados', () => {
    const notaOffline: NotaRecord = {
      id: '11111111-2222-4333-8444-555555555555',
      user_id: DEFAULT_USER_ID,
      codigo_legado: 'NOT-00001',
      titulo: 'Nota de prueba',
      contenido_markdown: 'Contenido',
      checklists_json: [],
      wishlist_json: undefined,
      color_tema: 'default',
      es_fijada: false,
      tipo_nota: 'GENERAL',
      block_nombre: 'General',
      version: 1,
      adjuntos_drive_json: [],
      enlaces_entidades_json: [],
      etiquetas: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    };

    const notaPayload = sanitizarNotaPayload(notaOffline, AUTH_USER_UUID);
    expect(notaPayload.user_id).toBe(AUTH_USER_UUID);

    const ideaOffline: IdeaRecord = {
      id: '22222222-3333-4444-8555-666666666666',
      user_id: DEFAULT_USER_ID,
      codigo_legado: 'IDE-261225-0001',
      enunciado_idea: 'A'.repeat(1500),
      detalle_contexto: 'B'.repeat(9000),
      transcripcion_texto: 'C'.repeat(9000),
      tipo_captura: 'TEXTO',
      url_adjunto_drive: 'https://example.com/' + 'x'.repeat(520 * 1024),
      estado: 'CAPTURA',
      fecha_captura: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      sync_status: 'pending'
    };

    const ideaPayload = sanitizarIdeaPayload(ideaOffline, AUTH_USER_UUID);
    expect(ideaPayload.user_id).toBe(AUTH_USER_UUID);
    expect(String(ideaPayload.enunciado_idea || '').length).toBeLessThanOrEqual(1000);
    expect(String(ideaPayload.detalle_contexto || '').length).toBeLessThanOrEqual(8000);
    expect(String(ideaPayload.transcripcion_texto || '').length).toBeLessThanOrEqual(8000);
    expect(ideaPayload.url_adjunto_drive).toBe('meta://adjunto');

    const notaNorm = normalizeNota({
      id: 'nota-norm-1',
      titulo: 'Normalizada',
      adjuntos_drive_json: [
        { id: 'a1', nombre: 'doc.pdf', url: 'https://cdn.local/doc.pdf', mime_type: 'application/pdf', tamano_bytes: 2048 }
      ]
    });
    expect(notaNorm.adjuntos_drive_json[0].mimeType).toBe('application/pdf');
    expect(notaNorm.adjuntos_drive_json[0].tamano_bytes).toBe(2048);
  });

  it('calcularReferenciaLiquidezWishlist rechaza Infinity y montos negativos de forma segura', () => {
    const resInf = calcularReferenciaLiquidezWishlist({
      montoEstimado: Number.POSITIVE_INFINITY,
      moneda: 'PEN',
      cuentas: [],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: []
    });
    expect(Number.isFinite(resInf.montoPen)).toBe(true);
    expect(resInf.montoPen).toBe(0);

    const resNeg = calcularReferenciaLiquidezWishlist({
      montoEstimado: -500,
      moneda: 'USD',
      cuentas: [],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: [],
      tcUsd: Number.NaN
    });
    expect(Number.isFinite(resNeg.montoPen)).toBe(true);
    expect(resNeg.montoPen).toBe(0);
  });
});
