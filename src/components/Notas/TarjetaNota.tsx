import React, { memo, useMemo, useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import type { AdjuntoDrive, NotaRecord, VinculoEntidad } from '../../types';
import { actualizarNota } from '../../services/notasService';
import { serializarNotaATextoPlano, sanitizarUrlExterna } from '../../utils/entityNormalizer';
import { toastCobalt } from '../../utils/toastCobalt';
import { esImagenAdjunto } from '../../utils/adjuntosHelpers';
import {
  extraerMencionesUnicasDeTexto,
  inferirTipoEntidadDesdeCodigo
} from '../../utils/mencionesNotasHelpers';
import {
  Pin,
  CheckSquare,
  Square,
  DollarSign,
  Link2,
  Trash2,
  Edit3,
  ExternalLink,
  ArrowUpRight,
  BookOpen,
  Activity,
  Briefcase,
  Target,
  Copy,
  Check,
  Clock,
  Paperclip,
  CalendarCheck,
  CreditCard,
  FileText,
  Flag
} from 'lucide-react';

export interface TarjetaNotaProps {
  nota: NotaRecord;
  onEditar: (nota: NotaRecord) => void;
  onEliminar: (id: string) => void;
  onAbrirEntidad?: (vinculo: VinculoEntidad) => void;
  onConvertirEnGasto?: (nota: NotaRecord) => void;
  onAbrirLightbox?: (adjuntos: AdjuntoDrive[], indice: number) => void;
  modoVista?: 'masonry' | 'lista';
}

// 16 Tonos Tailwind Canónicos para la barra lateral absoluta w-1 y micro-dot
const COLOR_BARRA_TONO: Record<string, string> = {
  slate: 'bg-slate-400',
  red: 'bg-red-500',
  orange: 'bg-orange-500',
  amber: 'bg-amber-500',
  yellow: 'bg-yellow-400',
  lime: 'bg-lime-500',
  green: 'bg-green-500',
  emerald: 'bg-emerald-400',
  teal: 'bg-teal-400',
  cyan: 'bg-cyan-400',
  sky: 'bg-sky-500',
  blue: 'bg-blue-500',
  indigo: 'bg-indigo-500',
  violet: 'bg-violet-500',
  purple: 'bg-purple-500',
  rose: 'bg-rose-500'
};

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Formatea ISO a fecha compacta DD/MM para ahorrar anchura cognitiva en Bento móvil. */
const formatearFechaCortaNota = (fechaIso?: string): string => {
  if (!fechaIso) return '--/--';
  const raw = fechaIso.trim();
  const normalizada = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw;
  const d = new Date(normalizada);
  if (Number.isNaN(d.getTime())) return '--/--';
  const dia = String(d.getDate()).padStart(2, '0');
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}`;
};

const TarjetaNotaComponent: React.FC<TarjetaNotaProps> = ({
  nota,
  onEditar,
  onEliminar,
  onAbrirEntidad,
  onConvertirEnGasto,
  onAbrirLightbox,
  modoVista = 'masonry'
}) => {
  const temaColor = (nota.color_tema || nota.color || 'default').trim();
  const esColorHex = HEX_COLOR_REGEX.test(temaColor);
  const barraLateralClase = esColorHex
    ? ''
    : COLOR_BARRA_TONO[temaColor] || (nota.block_nombre ? 'bg-sky-500/80' : 'bg-slate-600/80');
  const barraLateralStyle = esColorHex ? { backgroundColor: temaColor } : undefined;

  const [copiado, setCopiado] = useState(false);
  const copiadoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (copiadoTimerRef.current) {
        clearTimeout(copiadoTimerRef.current);
        copiadoTimerRef.current = null;
      }
    };
  }, []);

  // Manejadores Drag and Drop Nativo (Arrastrar nota hacia Cuadernos Temáticos)
  const handleDragStart = (e: React.DragEvent) => {
    const target = e.target as HTMLElement;
    // Inhibir si el arrastre se origina en botones, enlaces, inputs o zonas no arrastrables
    if (target.closest('button, a, input, textarea, [role="button"], .not-draggable')) {
      e.preventDefault();
      return;
    }
    // Inhibir si el usuario está seleccionando texto
    if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('application/x-miportal-nota-id', nota.id);
    e.dataTransfer.setData('text/plain', nota.id);
    e.dataTransfer.effectAllowed = 'move';
    setIsDragging(true);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  // Copiado omnicanal al portapapeles con serializador canónico
  const handleCopiarNota = (e: React.MouseEvent) => {
    e.stopPropagation();
    const textoPlano = serializarNotaATextoPlano(nota);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(textoPlano);
    }
    setCopiado(true);
    toastCobalt.exito('Nota copiada al portapapeles');
    if (copiadoTimerRef.current) clearTimeout(copiadoTimerRef.current);
    copiadoTimerRef.current = setTimeout(() => {
      setCopiado(false);
      copiadoTimerRef.current = null;
    }, 1500);
  };

  // Toggle de fijado/pin optimista en Dexie
  const handleTogglePin = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await actualizarNota(nota.id, {
      es_fijada: !nota.es_fijada,
      version: (nota.version || 1) + 1
    });
  };

  // Toggle de checkbox interactivo en checklists_json y en markdown
  const handleToggleChecklist = async (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updatedChecklist = (nota.checklists_json || []).map((c) =>
      c.id === itemId ? { ...c, completado: !c.completado } : c
    );

    let nuevoMarkdown = nota.contenido_markdown || '';
    const targetItem = (nota.checklists_json || []).find((c) => c.id === itemId);
    if (targetItem) {
      const regexOld = targetItem.completado
        ? new RegExp(`- \\[x\\]\\s*${escapeRegExp(targetItem.texto)}`, 'i')
        : new RegExp(`- \\[ \\]\\s*${escapeRegExp(targetItem.texto)}`, 'i');
      const replacement = targetItem.completado
        ? `- [ ] ${targetItem.texto}`
        : `- [x] ${targetItem.texto}`;
      nuevoMarkdown = nuevoMarkdown.replace(regexOld, replacement);
    }

    await actualizarNota(nota.id, {
      checklists_json: updatedChecklist,
      contenido_markdown: nuevoMarkdown,
      version: (nota.version || 1) + 1
    });
  };

  // Despacho de conversión de Wishlist al modal elevado de VisorNotas
  const handleAbrirConvertirGasto = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onConvertirEnGasto) {
      onConvertirEnGasto(nota);
    }
  };

  // Eliminación directa con UndoDelete (despacho sin Swal)
  const handleEliminarDirecto = (e: React.MouseEvent) => {
    e.stopPropagation();
    onEliminar(nota.id);
  };

  // Menciones únicas extraídas sin duplicar el cuerpo del Markdown
  const mencionesUnicas = useMemo(
    () => extraerMencionesUnicasDeTexto(nota.contenido_markdown || ''),
    [nota.contenido_markdown]
  );

  const renderChipsMenciones = () => {
    if (mencionesUnicas.length === 0) return null;
    return mencionesUnicas.map((cod) => {
      const tipo = inferirTipoEntidadDesdeCodigo(cod);
      return (
        <button
          key={cod}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            window.dispatchEvent(
              new CustomEvent('pmo:abrir-entidad', { detail: { tipo, codigo: cod } })
            );
          }}
          title={`Abrir ${tipo} ${cod}`}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 text-sky-300 text-[11px] font-mono tabular-nums font-medium transition cursor-pointer"
        >
          <Link2 className="w-2.5 h-2.5 shrink-0 text-sky-400" strokeWidth={1.75} />
          <span>@{cod}</span>
        </button>
      );
    });
  };

  // Memoización del AST Markdown para evitar recálculos en filtros de búsqueda
  const markdownRendered = useMemo(() => {
    if (!nota.contenido_markdown || !nota.contenido_markdown.trim()) return null;
    return (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        components={{
          a: ({ href, children }) => {
            const urlSegura = sanitizarUrlExterna(href || '');
            if (!urlSegura) {
              return <span className="text-slate-400 underline decoration-dotted">{children}</span>;
            }
            return (
              <a
                href={urlSegura}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-sky-400 hover:text-sky-300 underline"
              >
                {children}
              </a>
            );
          }
        }}
      >
        {nota.contenido_markdown}
      </ReactMarkdown>
    );
  }, [nota.contenido_markdown]);

  // Cálculos de porcentaje de checklist
  const totalItems = (nota.checklists_json || []).length;
  const itemsCompletados = (nota.checklists_json || []).filter((c) => c.completado).length;
  const pctChecklist = totalItems > 0 ? Math.round((itemsCompletados / totalItems) * 100) : 0;

  // Cálculos seguros de porcentaje de wishlist
  const metaWishlist = Number(nota.wishlist_json?.costoEstimado || 0);
  const gastadoWishlist = Number(nota.wishlist_json?.montoRealGastado || 0);
  const pctWishlist = metaWishlist > 0 ? Math.min(Math.round((gastadoWishlist / metaWishlist) * 100), 100) : 0;
  const tieneWishlistValido = metaWishlist > 0;

  const tieneTexto = Boolean(nota.contenido_markdown && nota.contenido_markdown.trim() !== '');
  const tieneChecklist = totalItems > 0;
  const totalAdjuntos = (nota.adjuntos_drive_json || []).length;

  // Renderizado optimizado para Vista de Lista Compacta Bento (ADN .portal-surface)
  if (modoVista === 'lista') {
    return (
      <div
        draggable={true}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onClick={() => onEditar(nota)}
        className={`portal-surface h-12 w-full pl-4 pr-3 py-1.5 relative flex items-center justify-between gap-3 rounded-xl bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200 cursor-grab active:cursor-grabbing group select-none ${
          isDragging ? 'opacity-40 scale-[0.98] border-dashed border-sky-500/50' : ''
        }`}
      >
        {/* Barra lateral absoluta según tono/color (TONOS_16 + #HEX) */}
        <div
          className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl pointer-events-none ${barraLateralClase}`}
          style={barraLateralStyle}
        />

        <div className="flex items-center gap-2 min-w-0 flex-1">
          {nota.es_fijada && (
            <Pin className="w-3 h-3 text-amber-400 fill-amber-400 rotate-45 shrink-0" strokeWidth={1.75} aria-label="Nota fijada" />
          )}
          {nota.codigo_legado && (
            <span className="font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
              {nota.codigo_legado}
            </span>
          )}
          {nota.block_nombre && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[#040711]/70 text-sky-300 border border-slate-800/80 shrink-0 hidden sm:inline-flex items-center gap-1">
              <BookOpen className="w-3 h-3 text-sky-400" strokeWidth={1.75} aria-hidden="true" />
              {nota.block_nombre}
            </span>
          )}
          <span className="text-xs font-bold text-slate-100 group-hover:text-sky-300 transition-colors truncate">
            {nota.titulo}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {tieneChecklist && (
            <span className="font-mono tabular-nums text-[10.5px] text-sky-300 bg-[#040711]/70 px-2 py-0.5 rounded-md border border-slate-800/80">
              {itemsCompletados}/{totalItems}
            </span>
          )}
          {tieneWishlistValido && (
            <span className="font-mono tabular-nums text-[10.5px] text-purple-300 bg-[#040711]/70 px-2 py-0.5 rounded-md border border-slate-800/80">
              {nota.wishlist_json?.moneda || 'PEN'} {metaWishlist.toFixed(0)}
            </span>
          )}
          {totalAdjuntos > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 font-mono tabular-nums text-[10.5px] text-slate-300 bg-[#040711]/70 px-2 py-0.5 rounded-md border border-slate-800/80">
              <Paperclip className="w-3 h-3 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
              {totalAdjuntos}
            </span>
          )}
          <span className="hidden sm:inline-flex items-center gap-1 font-mono tabular-nums text-[10.5px] text-slate-400 bg-[#040711]/70 px-2 py-0.5 rounded-md border border-slate-800/80">
            <Clock className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {formatearFechaCortaNota(nota.updated_at)}
          </span>
          <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
            <button
              type="button"
              onClick={handleCopiarNota}
              title="Copiar texto plano al portapapeles"
              aria-label="Copiar texto plano"
              className="min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors active:scale-90 cursor-pointer"
            >
              {copiado ? (
                <Check className="w-3.5 h-3.5 text-emerald-400 kinetic-pop-bounce" strokeWidth={1.75} />
              ) : (
                <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
              )}
            </button>
            <button
              type="button"
              onClick={handleEliminarDirecto}
              title="Eliminar Nota"
              aria-label="Eliminar Nota"
              className="min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors active:scale-90 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      draggable={true}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onClick={() => onEditar(nota)}
      className={`nota-card ${nota.es_fijada ? 'nota-card-pinned' : ''} portal-surface break-inside-avoid mb-3 sm:mb-4 p-3.5 pl-4 flex flex-col justify-between rounded-xl cursor-grab active:cursor-grabbing bg-[#0D1526]/90 border border-slate-800/80 hover:border-sky-500/40 transition-colors duration-200 group relative ${
        isDragging ? 'opacity-40 scale-[0.98] border-dashed border-sky-500/50' : ''
      }`}
    >
      {/* Barra lateral absoluta según tono/color personalizado (TONOS_16 + #HEX) */}
      <div
        className={`absolute left-0 top-0 bottom-0 w-1 rounded-l-xl pointer-events-none ${barraLateralClase}`}
        style={barraLateralStyle}
      />

      {/* Botón Pin Flotante Canónico (siempre visible si está fijada; hover puro desktop si no) */}
      <button
        type="button"
        id="btn-pin-nota"
        onClick={handleTogglePin}
        title={nota.es_fijada ? 'Desfijar nota' : 'Fijar nota en la parte superior'}
        aria-label={nota.es_fijada ? 'Desfijar nota' : 'Fijar nota'}
        className={`absolute top-2 right-2 rounded-lg transition-[opacity,transform,color,background-color] duration-150 cursor-pointer min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center ${
          nota.es_fijada
            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/35 opacity-100'
            : 'text-slate-400 hover:text-amber-300 hover:bg-slate-800/80 border border-transparent opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto'
        }`}
      >
        <Pin className={`w-3.5 h-3.5 transition-transform duration-200 ease-out hover:-rotate-12 ${nota.es_fijada ? 'fill-amber-400 rotate-45' : ''}`} strokeWidth={1.75} />
      </button>

      {/* Header: Código Legado (Pill Violeta) + Cuaderno + Resumen Checklist/Wishlist */}
      <div className="pr-9 mb-2">
        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
          {nota.codigo_legado && (
            <span className="font-mono tabular-nums text-[10px] font-bold px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 shrink-0">
              {nota.codigo_legado}
            </span>
          )}
          {nota.block_nombre && (
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[#040711]/70 text-sky-300 border border-slate-800/80 inline-flex items-center gap-1">
              <BookOpen className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{nota.block_nombre}</span>
            </span>
          )}
          {tieneChecklist && (
            <span
              title={`Checklist: ${itemsCompletados}/${totalItems} completados`}
              className="text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-[#040711]/70 text-sky-300 border border-slate-800/80 inline-flex items-center gap-1"
            >
              <CheckSquare className="w-3 h-3 text-sky-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{itemsCompletados}/{totalItems}</span>
            </span>
          )}
          {tieneWishlistValido && (
            <span
              title={`Wishlist: ${nota.wishlist_json?.moneda === 'USD' ? '$' : 'S/'} ${metaWishlist.toFixed(2)}`}
              className="text-[10px] font-mono tabular-nums font-semibold px-2 py-0.5 rounded-md bg-[#040711]/70 text-purple-300 border border-purple-500/30 inline-flex items-center gap-1"
            >
              <DollarSign className="w-3 h-3 text-purple-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{pctWishlist}%</span>
            </span>
          )}
        </div>
        <h3 className="text-sm font-bold text-slate-100 group-hover:text-sky-300 transition-colors leading-snug">
          {nota.titulo}
        </h3>
      </div>

      {/* DOCUMENTO MODULAR INTEGRADO: Texto + Checklists + Wishlist (No Excluyentes) */}
      <div className="space-y-2.5 my-1">
        {/* 1. Sección Texto / Markdown si existe */}
        {tieneTexto && (
          <div className="text-xs text-slate-300 prose prose-invert prose-sky max-w-none line-clamp-6 font-normal leading-relaxed overflow-hidden">
            {markdownRendered}
            {mencionesUnicas.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap gap-1 not-prose">
                {renderChipsMenciones()}
              </div>
            )}
          </div>
        )}

        {/* 2. Sección Checklist Interactiva si contiene items */}
        {tieneChecklist && (
          <div className="space-y-1.5 bg-[#040711]/60 p-2.5 rounded-lg border border-slate-800/80 not-draggable">
            {/* Barra de progreso de subtareas */}
            <div className="flex items-center justify-between text-[10.5px] text-slate-400 font-mono tabular-nums mb-1">
              <span className="font-sans">Progreso</span>
              <span className="font-semibold text-slate-200">{pctChecklist}%</span>
            </div>
            <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden mb-2">
              <div
                className="bg-emerald-400 h-full rounded-full transition-[width] duration-300 ease-out"
                style={{ width: `${pctChecklist}%` }}
              />
            </div>

            {nota.checklists_json.map((chk) => (
              <div
                key={chk.id}
                onClick={(e) => handleToggleChecklist(chk.id, e)}
                className="flex items-start gap-2 text-xs cursor-pointer group/item hover:bg-slate-900/60 p-1 rounded-md transition-colors"
              >
                <div className="mt-0.5 text-sky-400 shrink-0">
                  {chk.completado ? (
                    <CheckSquare className="w-3.5 h-3.5 text-emerald-400 fill-emerald-500/20 kinetic-pop-bounce" strokeWidth={1.75} />
                  ) : (
                    <Square className="w-3.5 h-3.5 text-slate-500 group-hover/item:text-slate-300 transition-colors" strokeWidth={1.75} />
                  )}
                </div>
                <span
                  className={`leading-relaxed text-[11.5px] ${
                    chk.completado
                      ? 'line-through text-slate-500 decoration-slate-600'
                      : 'text-slate-200'
                  }`}
                >
                  {chk.texto}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* 3. Bloque Wishlist Canónico Blindado (Sub-caja profunda) */}
        {tieneWishlistValido && nota.wishlist_json && (
          <div className="bg-[#040711]/60 border border-purple-500/30 rounded-lg p-3 space-y-2 text-xs font-mono tabular-nums not-draggable">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-purple-300 flex items-center gap-1 font-sans font-bold">
                <DollarSign className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Meta de Ahorro:</span>
              </span>
              <span className="font-bold text-slate-100">
                {nota.wishlist_json.moneda === 'USD' ? '$' : 'S/'}{' '}
                {metaWishlist.toFixed(2)}
              </span>
            </div>

            {/* Barra de progreso de ahorro/gasto */}
            <div className="w-full bg-slate-800/60 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-purple-500 h-full rounded-full transition-[width] duration-300 ease-out"
                style={{ width: `${pctWishlist}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[10.5px] text-slate-400 pt-0.5">
              <span>
                Acumulado: {nota.wishlist_json.moneda === 'USD' ? '$' : 'S/'}{' '}
                <strong className="text-slate-200">{gastadoWishlist.toFixed(2)}</strong>
              </span>
              <span className="font-bold text-purple-300">{pctWishlist}%</span>
            </div>

            {/* Acciones de Wishlist */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 gap-2">
              {sanitizarUrlExterna(nota.wishlist_json.urlReferencia) ? (
                <a
                  href={sanitizarUrlExterna(nota.wishlist_json.urlReferencia)}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1 text-[10.5px] text-sky-400 hover:text-sky-300 underline font-sans"
                >
                  <ExternalLink className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>Ver Enlace</span>
                </a>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={handleAbrirConvertirGasto}
                className="ml-auto px-2.5 py-1 rounded-md text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 transition cursor-pointer font-sans inline-flex items-center gap-1"
              >
                <ArrowUpRight className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                <span>Convertir en Gasto</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Enlaces y Menciones a Entidades con Navegación Inversa */}
      {nota.enlaces_entidades_json && nota.enlaces_entidades_json.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-slate-800/80">
          {nota.enlaces_entidades_json.map((v, i) => {
            const t = (v.tipo || 'PROYECTO').toUpperCase();
            const badgeColor =
              t === 'TAREA' || t === 'EVENTO_GCAL'
                ? 'bg-sky-500/10 text-sky-300 border-sky-500/30 hover:bg-sky-500/20 hover:border-sky-400'
                : t === 'HABITO' || t === 'ACTIVIDAD'
                ? 'bg-pink-500/10 text-pink-300 border-pink-500/30 hover:bg-pink-500/20 hover:border-pink-400'
                : t === 'META'
                ? 'bg-teal-500/10 text-teal-300 border-teal-500/30 hover:bg-teal-500/20 hover:border-teal-400'
                : t === 'PROYECTO'
                ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/20 hover:border-indigo-400'
                : t === 'HITO'
                ? 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/20 hover:border-cyan-400'
                : t === 'NOTA'
                ? 'bg-slate-700/30 text-indigo-200 border-indigo-400/30 hover:bg-indigo-500/15 hover:border-indigo-400/60'
                : t === 'GASTO' || t === 'INGRESO' || t === 'FINANZAS'
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-400'
                : t === 'CUOTA'
                ? 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-400'
                : 'bg-amber-500/10 text-amber-300 border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-400';

            const renderIcono = () => {
              if (t === 'TAREA') return <CheckSquare className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'EVENTO_GCAL') return <CalendarCheck className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'HABITO' || t === 'ACTIVIDAD') return <Activity className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'META') return <Target className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'PROYECTO') return <Briefcase className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'HITO') return <Flag className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'NOTA') return <FileText className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'CUOTA') return <CreditCard className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              if (t === 'GASTO' || t === 'INGRESO' || t === 'FINANZAS') return <DollarSign className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
              return <Link2 className="w-3 h-3 shrink-0" strokeWidth={1.75} />;
            };

            const handleClickChip = (e: React.MouseEvent) => {
              e.stopPropagation();
              if (onAbrirEntidad) {
                onAbrirEntidad(v);
              }
              if (typeof window !== 'undefined') {
                window.dispatchEvent(
                  new CustomEvent('pmo:abrir-entidad', { detail: v })
                );
              }
            };

            return (
              <button
                type="button"
                key={`${v.codigo}-${i}`}
                onClick={handleClickChip}
                title={`Ir a ${v.tipo}: ${v.titulo || v.codigo} (Clic para abrir)`}
                className={`inline-flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums px-2 py-0.5 rounded-md border transition active:scale-95 cursor-pointer max-w-full ${badgeColor}`}
              >
                {renderIcono()}
                <span className="font-bold">{v.codigo}</span>
                {v.titulo && v.titulo.trim() !== v.codigo.trim() && (
                  <span className="hidden sm:inline font-sans font-normal truncate max-w-[110px] opacity-80 text-[10px]">
                    · {v.titulo}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Tira Compacta de Miniaturas Reales de Adjuntos (hasta 3 + pill +N) */}
      {Array.isArray(nota.adjuntos_drive_json) && nota.adjuntos_drive_json.length > 0 && (
        <div
          className="flex items-center gap-1.5 mt-2.5 flex-wrap"
          onClick={(e) => e.stopPropagation()}
        >
          {nota.adjuntos_drive_json.slice(0, 3).map((adj, idx) => {
            const esImg = esImagenAdjunto(adj);
            return esImg ? (
              <button
                key={adj.id || idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAbrirLightbox?.(nota.adjuntos_drive_json || [], idx);
                }}
                title={`Ver ${adj.nombre}`}
                className="h-14 w-14 rounded-lg overflow-hidden border border-slate-800/60 hover:border-sky-400/60 transition cursor-pointer shrink-0"
              >
                <img
                  src={adj.url}
                  alt={adj.nombre}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
              </button>
            ) : (
              <button
                key={adj.id || idx}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onAbrirLightbox?.(nota.adjuntos_drive_json || [], idx);
                }}
                title={`Abrir ${adj.nombre}`}
                className="h-10 max-w-[130px] px-2 rounded-lg bg-[#040711]/70 border border-slate-800/60 hover:border-sky-400/50 text-[11px] text-slate-300 inline-flex items-center gap-1 transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{adj.nombre}</span>
              </button>
            );
          })}
          {nota.adjuntos_drive_json.length > 3 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAbrirLightbox?.(nota.adjuntos_drive_json || [], 3);
              }}
              className="h-14 px-2.5 rounded-lg bg-[#040711]/80 border border-slate-800/70 hover:border-sky-400/50 font-mono tabular-nums text-xs font-semibold text-sky-300 cursor-pointer"
              title="Ver adjuntos restantes"
            >
              +{nota.adjuntos_drive_json.length - 3}
            </button>
          )}
        </div>
      )}

      {/* Etiquetas / Tags en Sub-Chips Profundos */}
      {nota.etiquetas && nota.etiquetas.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {nota.etiquetas.map((tag) => (
            <span
              key={tag}
              className="text-[10.5px] font-mono tabular-nums font-medium px-2 py-0.5 rounded-md bg-[#040711]/70 border border-slate-800/80 text-slate-300"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Pie de Metadatos y Acciones Secundarias (Hover Puro Desktop) */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 mt-3 pt-2.5 border-t border-slate-800/80">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-400">
            <Clock className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span>{formatearFechaCortaNota(nota.updated_at)}</span>
          </span>
          {totalAdjuntos > 0 && (
            <span
              title={`${totalAdjuntos} ${totalAdjuntos === 1 ? 'adjunto' : 'adjuntos'}`}
              className="inline-flex items-center gap-1 bg-[#040711]/70 border border-slate-800/80 rounded-md px-2 py-0.5 text-[11px] font-mono tabular-nums text-slate-300"
            >
              <Paperclip className="w-3 h-3 text-slate-400 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              <span>{totalAdjuntos}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 opacity-80 md:opacity-0 md:pointer-events-none md:group-hover:opacity-100 md:group-hover:pointer-events-auto md:focus-within:opacity-100 md:focus-within:pointer-events-auto transition-opacity duration-150">
          <button
            type="button"
            onClick={handleCopiarNota}
            title="Copiar texto plano al portapapeles"
            aria-label="Copiar texto plano"
            className="min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors active:scale-90 cursor-pointer"
          >
            {copiado ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 kinetic-pop-bounce" strokeWidth={1.75} />
            ) : (
              <Copy className="w-3.5 h-3.5" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEditar(nota);
            }}
            title="Editar Nota"
            aria-label="Editar Nota"
            className="min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 rounded-lg transition-colors active:scale-90 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={handleEliminarDirecto}
            title="Eliminar Nota"
            aria-label="Eliminar Nota"
            className="min-h-[40px] min-w-[40px] md:min-h-[28px] md:min-w-[28px] md:w-7 md:h-7 flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors active:scale-90 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
};

export function arePropsEqual(prevProps: TarjetaNotaProps, nextProps: TarjetaNotaProps): boolean {
  return (
    prevProps.nota.id === nextProps.nota.id &&
    prevProps.nota.updated_at === nextProps.nota.updated_at &&
    prevProps.modoVista === nextProps.modoVista
  );
}

export const TarjetaNota = memo(TarjetaNotaComponent, arePropsEqual);

function escapeRegExp(string: string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
