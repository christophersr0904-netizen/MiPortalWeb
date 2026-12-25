/**
 * ============================================================================
 * ARCHIVO: src/utils/adjuntosHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-04 (Fase 4 — Gestor y Visor de Adjuntos)
 * DESCRIPCIÓN: Utilitario compartido (0 `any`, 0 emojis) para compresión de
 *              imágenes vía Canvas, procesamiento de archivos con límite
 *              anti-413, validación de capacidad por nota y descarga segura.
 * ============================================================================
 */

import type { AdjuntoDrive } from '../types';
import { generateSafeUUID } from './uuidGenerator';

export const MAX_ADJUNTOS_POR_NOTA = 4;
export const MAX_BYTES_ADJUNTOS_NOTA = 1_400_000;
export const MAX_BYTES_ADJUNTO_INDIVIDUAL = 450 * 1024;
export const OBJETIVO_IMAGEN_BYTES = 350 * 1024;
const MAX_IMAGEN_ANCHO = 1280;
const CALIDAD_COMPRESION_INICIAL = 0.75;

export const MIME_IMAGENES_PERMITIDOS: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
]);

export const MIME_DOCUMENTOS_PERMITIDOS: ReadonlySet<string> = new Set([
  'application/pdf',
  'text/plain'
]);

const MIME_BLOQUEADOS_EXPLICITOS: ReadonlySet<string> = new Set([
  'image/svg+xml',
  'text/html',
  'application/xhtml+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript'
]);

const DATA_URL_BASE64_REGEX = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i;

export function esMimePermitidoAdjunto(mime: string): boolean {
  const norm = (mime || '').trim().toLowerCase();
  if (!norm || MIME_BLOQUEADOS_EXPLICITOS.has(norm)) return false;
  return MIME_IMAGENES_PERMITIDOS.has(norm) || MIME_DOCUMENTOS_PERMITIDOS.has(norm);
}

/**
 * REQ-NOTAS-08: Allowlist estricta de URLs de adjuntos.
 * Solo permite `https://...` válida (via `new URL`) o `data:<mime-permitido>;base64,<payload>`.
 * Rechaza `javascript:`, `data:image/svg+xml`, `data:text/html`, `http:`, `file:`, `meta://`, etc.
 */
export function esUrlAdjuntoSegura(url: string): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || esAdjuntoMetaSoloReferencia(trimmed)) return false;

  if (/^data:/i.test(trimmed)) {
    const match = DATA_URL_BASE64_REGEX.exec(trimmed);
    if (!match) return false;
    const mime = match[1].toLowerCase();
    return esMimePermitidoAdjunto(mime);
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface ResultadoCompresionImagen {
  dataUri: string;
  pesoBytes: number;
  tipoMime: string;
}

export interface ResultadoProcesamientoAdjunto {
  adjunto: AdjuntoDrive;
  pesoBytes: number;
  esImagen: boolean;
  degradadoAMeta: boolean;
}

export function esAdjuntoMetaSoloReferencia(url: string): boolean {
  return typeof url === 'string' && url.trim().startsWith('meta://');
}

export function esImagenAdjunto(adjunto: { url?: string; mimeType?: string }): boolean {
  const url = (adjunto.url || '').trim();
  if (!url || esAdjuntoMetaSoloReferencia(url)) return false;
  if (!esUrlAdjuntoSegura(url)) return false;

  const mime = (adjunto.mimeType || '').trim().toLowerCase();
  if (mime && MIME_BLOQUEADOS_EXPLICITOS.has(mime)) return false;

  if (/^data:/i.test(url)) {
    const match = DATA_URL_BASE64_REGEX.exec(url);
    if (!match) return false;
    return MIME_IMAGENES_PERMITIDOS.has(match[1].toLowerCase());
  }

  if (mime && MIME_IMAGENES_PERMITIDOS.has(mime)) return true;

  return /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(url);
}

export function calcularBytesDataUri(dataUri: string): number {
  if (!dataUri) return 0;
  if (esAdjuntoMetaSoloReferencia(dataUri)) return dataUri.length;
  const commaIdx = dataUri.indexOf(',');
  const base64 = commaIdx >= 0 ? dataUri.slice(commaIdx + 1) : dataUri;
  return Math.ceil((base64.length * 3) / 4);
}

export function leerArchivoComoDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onabort = () => reject(new Error('Lectura del archivo cancelada.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Comprime una imagen cliente vía Canvas en WebP/JPEG apuntando a < 350 KB.
 */
export async function comprimirImagenCanvas(file: File): Promise<ResultadoCompresionImagen> {
  const objectUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : null;
  const srcUrl = objectUrl ?? (await leerArchivoComoDataUrl(file));

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const imagen = new Image();
      imagen.onload = () => resolve(imagen);
      imagen.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
      imagen.src = srcUrl;
    });

    const natW = img.naturalWidth || img.width || 1;
    const natH = img.naturalHeight || img.height || 1;
    let escala = natW > MAX_IMAGEN_ANCHO ? MAX_IMAGEN_ANCHO / natW : 1;
    let calidad = CALIDAD_COMPRESION_INICIAL;
    let outputMime = 'image/webp';
    let dataUri = '';
    let pesoBytes = 0;

    for (let intento = 0; intento < 4; intento++) {
      const targetW = Math.max(1, Math.round(natW * escala));
      const targetH = Math.max(1, Math.round(natH * escala));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Contexto Canvas 2D no disponible.');
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);

        dataUri = canvas.toDataURL('image/webp', calidad);
        outputMime = 'image/webp';
        if (!dataUri.startsWith('data:image/webp')) {
          dataUri = canvas.toDataURL('image/jpeg', calidad);
          outputMime = 'image/jpeg';
        }

        pesoBytes = calcularBytesDataUri(dataUri);
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (pesoBytes <= OBJETIVO_IMAGEN_BYTES) {
        break;
      }
      escala *= 0.78;
      calidad = Math.max(0.45, calidad - 0.12);
    }

    return { dataUri, pesoBytes, tipoMime: outputMime };
  } finally {
    if (objectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
}

/**
 * Procesa cualquier archivo adjunto (imagen o documento) produciendo un `AdjuntoDrive`
 * canónico `{ id, nombre, url, mimeType }` seguro para Dexie y Supabase.
 */
export async function procesarArchivoAdjunto(file: File): Promise<ResultadoProcesamientoAdjunto> {
  const mimeNormalizado = (file.type || '').trim().toLowerCase();
  const nombre = (file.name || 'archivo').trim();

  if (
    MIME_BLOQUEADOS_EXPLICITOS.has(mimeNormalizado) ||
    /\.(svg|html?|xhtml|js|mjs|cjs)$/i.test(nombre)
  ) {
    throw new Error('Tipo de archivo no permitido por seguridad (SVG, HTML y scripts están bloqueados).');
  }

  const esImagen = MIME_IMAGENES_PERMITIDOS.has(mimeNormalizado);
  const esDocumentoPermitido = MIME_DOCUMENTOS_PERMITIDOS.has(mimeNormalizado);
  const id = `adj_${generateSafeUUID().slice(0, 12)}`;

  if (esImagen) {
    try {
      const comprimido = await comprimirImagenCanvas(file);
      if (comprimido.pesoBytes <= MAX_BYTES_ADJUNTO_INDIVIDUAL && esUrlAdjuntoSegura(comprimido.dataUri)) {
        return {
          adjunto: {
            id,
            nombre,
            url: comprimido.dataUri,
            mimeType: comprimido.tipoMime,
            tamano_bytes: comprimido.pesoBytes
          },
          pesoBytes: comprimido.pesoBytes,
          esImagen: true,
          degradadoAMeta: false
        };
      }
    } catch {
      // Fallback a lectura directa si excede o falla Canvas
    }
  }

  if ((esImagen || esDocumentoPermitido) && file.size <= MAX_BYTES_ADJUNTO_INDIVIDUAL) {
    const dataUrl = await leerArchivoComoDataUrl(file);
    if (esUrlAdjuntoSegura(dataUrl)) {
      const pesoBytes = calcularBytesDataUri(dataUrl);
      return {
        adjunto: {
          id,
          nombre,
          url: dataUrl,
          mimeType: mimeNormalizado,
          tamano_bytes: pesoBytes
        },
        pesoBytes,
        esImagen,
        degradadoAMeta: false
      };
    }
  }

  const mimeFallback = mimeNormalizado || 'application/octet-stream';
  return {
    adjunto: {
      id,
      nombre,
      url: `meta://${nombre}|${file.size}|${mimeFallback}`,
      mimeType: mimeFallback,
      tamano_bytes: file.size
    },
    pesoBytes: file.size,
    esImagen: false,
    degradadoAMeta: true
  };
}

/**
 * Valida que agregar `nuevo` no supere `MAX_ADJUNTOS_POR_NOTA` ni `MAX_BYTES_ADJUNTOS_NOTA`.
 */
export function validarCapacidadAdjuntosNota(
  actuales: readonly AdjuntoDrive[],
  nuevo: AdjuntoDrive
): { permitido: boolean; motivo?: string } {
  if (actuales.length >= MAX_ADJUNTOS_POR_NOTA) {
    return {
      permitido: false,
      motivo: `Máximo ${MAX_ADJUNTOS_POR_NOTA} adjuntos por nota.`
    };
  }

  const bytesActuales = actuales.reduce((acc, a) => acc + (a.url ? a.url.length : 0), 0);
  const bytesNuevo = nuevo.url ? nuevo.url.length : 0;

  if (bytesActuales + bytesNuevo > MAX_BYTES_ADJUNTOS_NOTA) {
    return {
      permitido: false,
      motivo: 'Los adjuntos superan el límite total permitido (1.4 MB) para sincronización segura.'
    };
  }

  return { permitido: true };
}

/**
 * Construye un `AdjuntoDrive` compatible desde una Idea para abrirlo en `LightboxAdjuntoModal`.
 */
export function construirAdjuntoDesdeIdea(idea: {
  id: string;
  codigo_legado?: string;
  enunciado_idea?: string;
  url_adjunto_drive?: string;
  tipo_captura?: string;
}): AdjuntoDrive | null {
  const url = (idea.url_adjunto_drive || '').trim();
  if (!url) return null;

  const esMeta = esAdjuntoMetaSoloReferencia(url);
  if (!esMeta && !esUrlAdjuntoSegura(url)) {
    return null;
  }

  let nombre = idea.codigo_legado ? `Adjunto_${idea.codigo_legado}` : 'Adjunto_Idea';
  let mimeType = idea.tipo_captura === 'FOTO' ? 'image/webp' : 'application/octet-stream';

  if (esMeta) {
    const partes = url.slice('meta://'.length).split('|');
    if (partes[0]) nombre = partes[0];
    if (partes[2]) mimeType = partes[2];
  } else if (url.startsWith('data:')) {
    const matchMime = /^data:([^;]+);/.exec(url);
    if (matchMime?.[1]) {
      mimeType = matchMime[1].toLowerCase();
    }
  }

  return {
    id: `idea_adj_${idea.id}`,
    nombre,
    url,
    mimeType
  };
}

/**
 * Descarga segura de un adjunto en el navegador mediante `<a download>`.
 */
export function descargarAdjunto(adjunto: { nombre: string; url: string }): void {
  if (typeof document === 'undefined') return;
  const url = (adjunto.url || '').trim();
  if (!url || esAdjuntoMetaSoloReferencia(url) || !esUrlAdjuntoSegura(url)) return;

  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = (adjunto.nombre || 'adjunto').trim();
  enlace.rel = 'noopener noreferrer';
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
}
