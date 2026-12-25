/**
 * ============================================================================
 * ARCHIVO: src/components/Ideas/PanelIdeasIntegrado.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-02 (Fase 2 — Pestañas Duales Notas | Ideas)
 * ESTÁNDAR VISUAL: Cobalt Aerodynamic (#040711, #0D1526, border-slate-800/40)
 * ============================================================================
 */

import React, { useMemo, useState, useCallback, useRef, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Lightbulb,
  Plus,
  Search,
  Sparkles,
  Archive,
  CheckCircle2,
  Edit3,
  Check,
  X,
  Trash2,
  ListTodo,
  FolderKanban,
  Repeat,
  FileText,
  ArrowRightLeft,
  Hash,
  Camera,
  Paperclip,
  Loader2
} from 'lucide-react';
import { db, registrarTombstone } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import { useUndoDelete } from '../../hooks/useUndoDelete';
import type { IdeaRecord, NotaRecord, AdjuntoDrive } from '../../types';
import { useGeminiStream } from '../../hooks/useGeminiStream';
import {
  parsearClasificacionIdeaIA,
  type ClasificacionIdeaIA
} from '../../utils/mencionesNotasHelpers';
import { LightboxAdjuntoModal } from '../Notas/LightboxAdjuntoModal';
import {
  construirAdjuntoDesdeIdea,
  esImagenAdjunto,
  procesarArchivoAdjunto
} from '../../utils/adjuntosHelpers';
import { generateSafeUUID } from '../../utils/uuidGenerator';
import { generarCodigoCorrelativoSeguro } from '../../utils/entityNormalizer';
import { marcarIdeaConvertida } from '../../utils/ideasConversionHelpers';
import { mostrarToastCobalt } from '../../utils/toastCobalt';
import {
  clasificarContadoresIdeas,
  extraerHashtagsDeTexto,
  filtrarIdeasPanel,
  generarCodigoIdeaCorrelativo,
  type IdeaConversionPayload,
  type TabIdeasIntegrado
} from '../../utils/panelIdeasHelpers';

export interface PanelIdeasIntegradoProps {
  onConvertirATarea?: (idea: IdeaConversionPayload) => void;
  onConvertirAProyecto?: (idea: IdeaConversionPayload) => void;
  onConvertirAHabito?: (idea: IdeaConversionPayload) => void;
  onConvertirANota?: () => void;
}

const PanelIdeasIntegradoComponent: React.FC<PanelIdeasIntegradoProps> = ({
  onConvertirATarea,
  onConvertirAProyecto,
  onConvertirAHabito,
  onConvertirANota
}) => {
  const [capturaTexto, setCapturaTexto] = useState('');
  const [capturaAdjunto, setCapturaAdjunto] = useState<{
    adjunto: AdjuntoDrive;
    esImagen: boolean;
  } | null>(null);
  const [procesandoAdjunto, setProcesandoAdjunto] = useState(false);
  const [lightboxAdjunto, setLightboxAdjunto] = useState<AdjuntoDrive | null>(null);
  const inputCamaraRef = useRef<HTMLInputElement>(null);
  const inputArchivoRef = useRef<HTMLInputElement>(null);
  const [tabActiva, setTabActiva] = useState<TabIdeasIntegrado>('INBOX');
  const [busqueda, setBusqueda] = useState('');

  // Edición inline controlada
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [editEnunciado, setEditEnunciado] = useState('');
  const [editDetalle, setEditDetalle] = useState('');

  // Fase 5: Sugerencia IA 1-Toque por tarjeta de idea
  const [clasificandoIdeaId, setClasificandoIdeaId] = useState<string | null>(null);
  const [sugerenciasIaPorIdea, setSugerenciasIaPorIdea] = useState<
    Record<string, ClasificacionIdeaIA>
  >({});
  const {
    streamedText: iaStreamedText,
    status: iaStatus,
    startStream: iniciarIaStream,
    reset: resetIaStream
  } = useGeminiStream();

  useEffect(() => {
    if (iaStatus !== 'completed' || !clasificandoIdeaId) return;
    const parsed = parsearClasificacionIdeaIA(iaStreamedText);
    const idTarget = clasificandoIdeaId;
    setClasificandoIdeaId(null);
    if (parsed) {
      setSugerenciasIaPorIdea((prev) => ({ ...prev, [idTarget]: parsed }));
    } else {
      mostrarToastCobalt('No se pudo obtener sugerencia IA para esta idea', 'error');
    }
    resetIaStream();
  }, [iaStatus, clasificandoIdeaId, iaStreamedText, resetIaStream]);

  const handleClasificarIdeaIa = useCallback(
    (idea: IdeaRecord) => {
      setClasificandoIdeaId(idea.id);
      void iniciarIaStream('clasificar_idea', {
        enunciado: idea.enunciado_idea,
        detalle: idea.detalle_contexto || ''
      });
    },
    [iniciarIaStream]
  );

  const { programarEliminacion, estaOculto, hiddenIdsSet } = useUndoDelete();

  const rawIdeas = useLiveQuery(() => db.ideas.toArray(), []) ?? [];

  const ideasVisiblesBase = useMemo(() => {
    return rawIdeas.filter(
      (i) =>
        !hiddenIdsSet.has(i.id) &&
        !hiddenIdsSet.has(i.codigo_legado) &&
        !estaOculto(i.id) &&
        !estaOculto(i.codigo_legado)
    );
  }, [rawIdeas, hiddenIdsSet, estaOculto]);

  const contadores = useMemo(
    () => clasificarContadoresIdeas(ideasVisiblesBase),
    [ideasVisiblesBase]
  );

  const ideasFiltradas = useMemo(
    () => filtrarIdeasPanel(ideasVisiblesBase, tabActiva, busqueda),
    [ideasVisiblesBase, tabActiva, busqueda]
  );

  const previewTags = useMemo(
    () => extraerHashtagsDeTexto(capturaTexto).etiquetas,
    [capturaTexto]
  );

  const handleSeleccionarAdjuntoCaptura = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setProcesandoAdjunto(true);
      try {
        const procesado = await procesarArchivoAdjunto(file);
        setCapturaAdjunto({ adjunto: procesado.adjunto, esImagen: procesado.esImagen });
        if (procesado.degradadoAMeta) {
          mostrarToastCobalt('Archivo > 450 KB: adjuntado como referencia local', 'info');
        } else {
          mostrarToastCobalt(
            procesado.esImagen ? 'Imagen lista para capturar' : 'Archivo adjuntado',
            'success'
          );
        }
      } catch {
        mostrarToastCobalt('No se pudo procesar el adjunto', 'error');
      } finally {
        setProcesandoAdjunto(false);
      }
    },
    []
  );

  const handleEliminarAdjuntoIdea = useCallback(async (idea: IdeaRecord) => {
    const nowIso = new Date().toISOString();
    await db.ideas.update(idea.id, {
      url_adjunto_drive: '',
      tipo_captura: 'TEXTO',
      updated_at: nowIso,
      sync_status: 'pending'
    });
    mostrarToastCobalt('Adjunto eliminado de la idea', 'info');
    void syncManager.syncPendingRecords().catch(() => {});
  }, []);

  const capturandoRef = useRef(false);
  const mutandoIdeaIdsRef = useRef<Set<string>>(new Set());

  const handleCapturarIdea = useCallback(
    async (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (capturandoRef.current) return;
      const { textoLimpio, etiquetas } = extraerHashtagsDeTexto(capturaTexto);
      if (!textoLimpio && !capturaAdjunto) return;

      capturandoRef.current = true;
      try {
        const nowIso = new Date().toISOString();
        const tipoCaptura = capturaAdjunto
          ? capturaAdjunto.esImagen
            ? 'FOTO'
            : 'ARCHIVO'
          : 'TEXTO';
        const nuevaIdea: IdeaRecord = {
          id: generateSafeUUID(),
          user_id: '00000000-0000-0000-0000-000000000001',
          codigo_legado: generarCodigoIdeaCorrelativo(),
          enunciado_idea: textoLimpio || capturaAdjunto?.adjunto.nombre || 'Idea con adjunto',
          tipo_captura: tipoCaptura,
          url_adjunto_drive: capturaAdjunto?.adjunto.url || undefined,
          estado: 'CAPTURA',
          etiquetas,
          fecha_captura: nowIso,
          updated_at: nowIso,
          sync_status: 'pending'
        };

        await db.ideas.put(nuevaIdea);
        setCapturaTexto('');
        setCapturaAdjunto(null);
        setTabActiva('INBOX');
        mostrarToastCobalt('Idea capturada en Inbox', 'success');
        void syncManager.syncPendingRecords().catch(() => {});
      } finally {
        capturandoRef.current = false;
      }
    },
    [capturaTexto, capturaAdjunto]
  );

  const handleIniciarEdicion = useCallback((idea: IdeaRecord) => {
    setEditandoId(idea.id);
    setEditEnunciado(idea.enunciado_idea || '');
    setEditDetalle(idea.detalle_contexto || '');
  }, []);

  const handleCancelarEdicion = useCallback(() => {
    setEditandoId(null);
    setEditEnunciado('');
    setEditDetalle('');
  }, []);

  const handleGuardarEdicion = useCallback(
    async (idea: IdeaRecord) => {
      if (mutandoIdeaIdsRef.current.has(idea.id)) return;
      const { textoLimpio, etiquetas: nuevosTags } = extraerHashtagsDeTexto(editEnunciado);
      if (!textoLimpio) return;

      mutandoIdeaIdsRef.current.add(idea.id);
      try {
        const tagsExistentes = Array.isArray(idea.etiquetas) ? idea.etiquetas : [];
        const tagsCombinados = Array.from(new Set([...tagsExistentes, ...nuevosTags]));
        const nowIso = new Date().toISOString();

        await db.ideas.update(idea.id, {
          enunciado_idea: textoLimpio,
          detalle_contexto: editDetalle.trim() || undefined,
          etiquetas: tagsCombinados,
          updated_at: nowIso,
          sync_status: 'pending'
        });

        setEditandoId(null);
        mostrarToastCobalt('Idea actualizada', 'success');
        void syncManager.syncPendingRecords().catch(() => {});
      } finally {
        mutandoIdeaIdsRef.current.delete(idea.id);
      }
    },
    [editEnunciado, editDetalle]
  );

  const handleCambiarEstado = useCallback(
    async (idea: IdeaRecord, nuevoEstado: 'CAPTURA' | 'INCUBACION') => {
      if (mutandoIdeaIdsRef.current.has(idea.id)) return;
      mutandoIdeaIdsRef.current.add(idea.id);
      try {
        const nowIso = new Date().toISOString();
        await db.ideas.update(idea.id, {
          estado: nuevoEstado,
          updated_at: nowIso,
          sync_status: 'pending'
        });
        mostrarToastCobalt(
          nuevoEstado === 'INCUBACION' ? 'Movida a Incubación' : 'Devuelta a Inbox',
          'info'
        );
        void syncManager.syncPendingRecords().catch(() => {});
      } finally {
        mutandoIdeaIdsRef.current.delete(idea.id);
      }
    },
    []
  );

  const handleEliminarIdea = useCallback(
    (idea: IdeaRecord) => {
      programarEliminacion({
        tabla: 'ideas',
        id: idea.id,
        etiqueta: `Idea: ${idea.enunciado_idea.slice(0, 42)}`,
        tipo: 'IDEA',
        commit: async () => {
          await registrarTombstone('ideas', idea.id);
          await db.ideas.delete(idea.id);
          void syncManager.syncPendingRecords().catch(() => {});
        }
      });
    },
    [programarEliminacion]
  );

  const handleConvertirDirectoANota = useCallback(
    async (idea: IdeaRecord) => {
      if (mutandoIdeaIdsRef.current.has(idea.id)) return;
      mutandoIdeaIdsRef.current.add(idea.id);
      try {
        const codigoNota = await generarCodigoCorrelativoSeguro(db.notas, 'NOT', 5);
        const nowIso = new Date().toISOString();
        const nuevaNota: NotaRecord = {
          id: generateSafeUUID(),
          user_id: '00000000-0000-0000-0000-000000000001',
          codigo_legado: codigoNota,
          titulo: idea.enunciado_idea.trim() || 'Nota desde Idea',
          contenido_markdown: idea.detalle_contexto?.trim() || '',
          tipo_nota: 'TEXTO',
          block_nombre: '',
          color_tema: 'default',
          color: 'default',
          es_fijada: false,
          fijada: false,
          etiquetas: Array.isArray(idea.etiquetas) ? [...idea.etiquetas] : [],
          checklists_json: [],
          adjuntos_drive_json: [],
          enlaces_entidades_json: [],
          version: 1,
          created_at: nowIso,
          updated_at: nowIso,
          sync_status: 'pending'
        };

        await db.notas.put(nuevaNota);
        await marcarIdeaConvertida(idea.id, 'NOTA', codigoNota);
        mostrarToastCobalt(`Idea convertida en Nota (${codigoNota})`, 'success');
        onConvertirANota?.();
      } finally {
        mutandoIdeaIdsRef.current.delete(idea.id);
      }
    },
    [onConvertirANota]
  );

  const tabsConfig: Array<{
    id: TabIdeasIntegrado;
    label: string;
    count: number;
    Icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  }> = [
    { id: 'INBOX', label: 'Inbox', count: contadores.inbox, Icon: Lightbulb },
    { id: 'INCUBACION', label: 'Incubación', count: contadores.incubacion, Icon: Sparkles },
    { id: 'PROCESADAS', label: 'Procesadas', count: contadores.procesadas, Icon: Archive }
  ];

  return (
    <div
      id="panel-ideas-integrado"
      className="flex-1 min-h-0 flex flex-col bg-[#040711] text-slate-100 overflow-hidden"
    >
      {/* Cabecera de Captura Rápida + Filtros */}
      <div className="shrink-0 px-3 sm:px-6 pt-3 pb-3 border-b border-slate-800/40 bg-[#040711]/95 space-y-3">
        <form onSubmit={handleCapturarIdea} className="max-w-4xl mx-auto w-full">
          <div className="flex items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <Lightbulb
                className="w-4 h-4 text-sky-400/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                id="input-captura-rapida-ideas-panel"
                type="text"
                value={capturaTexto}
                onChange={(e) => setCapturaTexto(e.target.value)}
                placeholder="Captura una idea rápida... usa #etiquetas para clasificar"
                className="w-full min-h-[44px] pl-9 pr-3 rounded-xl bg-[#0D1526] border border-slate-800/60 focus:border-sky-500/50 text-base sm:text-sm text-slate-100 placeholder:text-slate-400 outline-none transition-colors"
              />
            </div>
            <input
              ref={inputCamaraRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleSeleccionarAdjuntoCaptura(e)}
              className="hidden"
            />
            <input
              ref={inputArchivoRef}
              type="file"
              onChange={(e) => void handleSeleccionarAdjuntoCaptura(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={procesandoAdjunto}
              onClick={() => inputCamaraRef.current?.click()}
              title="Adjuntar foto con cámara"
              aria-label="Adjuntar foto con cámara"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0D1526] border border-slate-800/60 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 disabled:opacity-40 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <Camera className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              disabled={procesandoAdjunto}
              onClick={() => inputArchivoRef.current?.click()}
              title="Adjuntar archivo"
              aria-label="Adjuntar archivo"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#0D1526] border border-slate-800/60 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 disabled:opacity-40 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <Paperclip className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="submit"
              disabled={!capturaTexto.trim() && !capturaAdjunto}
              className="min-h-[44px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Capturar</span>
            </button>
          </div>

          {capturaAdjunto && (
            <div className="flex items-center gap-2 mt-2 p-2 rounded-xl bg-[#0D1526] border border-sky-500/30 w-fit max-w-full">
              {esImagenAdjunto(capturaAdjunto.adjunto) ? (
                <img
                  src={capturaAdjunto.adjunto.url}
                  alt={capturaAdjunto.adjunto.nombre}
                  className="w-10 h-10 rounded-lg object-cover border border-slate-700/70 shrink-0"
                />
              ) : (
                <FileText className="w-4 h-4 text-sky-400 shrink-0" strokeWidth={1.75} />
              )}
              <span className="text-xs text-slate-200 truncate max-w-[200px]">
                {capturaAdjunto.adjunto.nombre}
              </span>
              <button
                type="button"
                onClick={() => setCapturaAdjunto(null)}
                aria-label="Quitar adjunto de captura"
                className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:w-7 sm:h-7 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}

          {previewTags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {previewTags.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-950/50 border border-sky-500/30 text-[11px] font-mono text-sky-300"
                >
                  <Hash className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                  <span>{tag}</span>
                </span>
              ))}
            </div>
          )}
        </form>

        {/* Barra de Pestañas + Buscador en Vivo */}
        <div className="max-w-4xl mx-auto w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {tabsConfig.map(({ id, label, count, Icon }) => {
              const activa = tabActiva === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTabActiva(id)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                    activa
                      ? 'text-sky-300 bg-sky-950/40 border border-sky-500/30'
                      : 'text-slate-400 hover:text-sky-300 bg-transparent border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                  <span>{label}</span>
                  <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-slate-900/80 text-slate-300 border border-slate-800/60">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar ideas o #etiquetas..."
              className="w-full min-h-[38px] sm:min-h-0 sm:h-9 pl-8 pr-9 rounded-lg bg-[#0D1526]/80 border border-slate-800/60 focus:border-sky-500/50 text-base sm:text-xs text-slate-100 placeholder:text-slate-400 outline-none transition-colors"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                aria-label="Limpiar búsqueda de ideas"
                className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 sm:w-6 sm:h-6 rounded flex items-center justify-center text-slate-400 hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.75} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Lista de Tarjetas de Ideas */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-3 sm:px-6 py-4 pb-[calc(6rem+env(safe-area-inset-bottom,0px))] md:pb-8">
        <div className="max-w-4xl mx-auto w-full space-y-3">
          {ideasFiltradas.length === 0 ? (
            <div className="portal-surface rounded-2xl bg-[#0D1526]/70 border border-slate-800/40 p-8 text-center space-y-3">
              <Lightbulb className="w-7 h-7 text-slate-400 mx-auto" strokeWidth={1.75} aria-hidden="true" />
              <p className="text-sm font-medium text-slate-200">
                {busqueda.trim()
                  ? 'Sin resultados para esta búsqueda'
                  : tabActiva === 'INBOX'
                  ? 'Tu Inbox de ideas está limpio'
                  : tabActiva === 'INCUBACION'
                  ? 'No hay ideas en incubación'
                  : 'Aún no hay ideas procesadas'}
              </p>
              <p className="text-xs text-slate-400">
                Usa la barra superior para capturar pensamientos rápidos con #etiquetas.
              </p>
              <div className="pt-1">
                {busqueda.trim() ? (
                  <button
                    type="button"
                    onClick={() => setBusqueda('')}
                    className="min-h-[44px] sm:min-h-[36px] px-4 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-xs font-semibold inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Limpiar búsqueda</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('input-captura-rapida-ideas-panel');
                      if (el instanceof HTMLInputElement) el.focus();
                    }}
                    className="min-h-[44px] sm:min-h-[36px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Capturar primera idea</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            ideasFiltradas.map((idea) => {
              const estaEditando = editandoId === idea.id;
              const esProcesada =
                idea.estado === 'CONVERTIDA' ||
                idea.estado === 'DESCARTADA' ||
                idea.estado === 'ARCHIVADA';
              const esIncubacion = idea.estado === 'INCUBACION';

              return (
                <article
                  key={idea.id}
                  className="portal-surface cv-auto-tall rounded-2xl bg-[#0D1526] border border-slate-800/40 p-3.5 sm:p-4 space-y-3 transition-transform duration-150"
                >
                  {/* Fila Superior: Código + Estado + Fecha */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono tabular-nums text-[10.5px] font-semibold px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25">
                        {idea.codigo_legado}
                      </span>
                      {idea.estado === 'CONVERTIDA' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                          <CheckCircle2 className="w-3 h-3" strokeWidth={1.75} aria-hidden="true" />
                          <span>
                            {idea.entidad_convertida || 'Convertida'}
                            {idea.id_entidad_destino ? ` · ${idea.id_entidad_destino}` : ''}
                          </span>
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500">
                      {(idea.updated_at || idea.fecha_captura || '').slice(0, 10)}
                    </span>
                  </div>

                  {/* Contenido o Modo Edición Inline */}
                  {estaEditando ? (
                    <div className="space-y-2.5">
                      <input
                        type="text"
                        value={editEnunciado}
                        onChange={(e) => setEditEnunciado(e.target.value)}
                        placeholder="Enunciado de la idea..."
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#040711] border border-slate-700/70 focus:border-sky-500/60 text-sm text-slate-100 outline-none"
                      />
                      <textarea
                        value={editDetalle}
                        onChange={(e) => setEditDetalle(e.target.value)}
                        rows={2}
                        placeholder="Contexto o notas adicionales (opcional)..."
                        className="w-full p-3 rounded-xl bg-[#040711] border border-slate-700/70 focus:border-sky-500/60 text-xs text-slate-200 outline-none resize-none"
                      />
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        {idea.url_adjunto_drive ? (
                          <button
                            type="button"
                            onClick={() => void handleEliminarAdjuntoIdea(idea)}
                            className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Quitar adjunto</span>
                          </button>
                        ) : (
                          <span />
                        )}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCancelarEdicion}
                            className="min-h-[44px] px-3.5 rounded-xl text-xs font-medium text-slate-300 bg-slate-800/70 hover:bg-slate-700/70 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Cancelar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleGuardarEdicion(idea)}
                            className="min-h-[44px] px-4 rounded-xl text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span>Guardar</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="text-sm font-medium text-slate-100 leading-snug break-words">
                        {idea.enunciado_idea}
                      </p>
                      {idea.detalle_contexto && (
                        <p className="text-xs text-slate-400 leading-relaxed whitespace-pre-line break-words">
                          {idea.detalle_contexto}
                        </p>
                      )}
                      {Array.isArray(idea.etiquetas) && idea.etiquetas.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {idea.etiquetas.map((tag) => (
                            <span
                              key={tag}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-slate-900/80 border border-slate-800/70 text-[11px] font-mono text-sky-300/90"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                      {(() => {
                        const adj = construirAdjuntoDesdeIdea(idea);
                        if (!adj) return null;
                        return esImagenAdjunto(adj) ? (
                          <button
                            type="button"
                            onClick={() => setLightboxAdjunto(adj)}
                            className="mt-1.5 block h-20 w-20 rounded-xl overflow-hidden border border-slate-800/70 hover:border-sky-400/60 transition cursor-pointer"
                            title={`Ver ${adj.nombre}`}
                          >
                            <img
                              src={adj.url}
                              alt={adj.nombre}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setLightboxAdjunto(adj)}
                            className="mt-1.5 min-h-[36px] px-2.5 rounded-xl bg-[#040711]/70 border border-slate-800/70 hover:border-sky-400/50 text-xs text-sky-300 inline-flex items-center gap-1.5 transition cursor-pointer"
                            title={`Abrir ${adj.nombre}`}
                          >
                            <Paperclip className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                            <span className="truncate max-w-[220px]">{adj.nombre}</span>
                          </button>
                        );
                      })()}
                    </div>
                  )}

                  {/* Barra de Acciones Táctiles (min-h-[44px]) */}
                  {!estaEditando && (
                    <div className="pt-2 border-t border-slate-800/50 flex flex-wrap items-center justify-between gap-2">
                      {/* Botones de Conversión */}
                      {!esProcesada ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onConvertirATarea?.({
                                id: idea.id,
                                enunciado: idea.enunciado_idea,
                                detalle: idea.detalle_contexto
                              })
                            }
                            className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/70 hover:bg-sky-500/15 border border-slate-800/70 hover:border-sky-500/40 text-xs font-medium text-slate-200 hover:text-sky-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <ListTodo className="w-3.5 h-3.5 text-sky-400" strokeWidth={1.75} />
                            <span>Tarea</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onConvertirAProyecto?.({
                                id: idea.id,
                                enunciado: idea.enunciado_idea,
                                detalle: idea.detalle_contexto
                              })
                            }
                            className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/70 hover:bg-indigo-500/15 border border-slate-800/70 hover:border-indigo-500/40 text-xs font-medium text-slate-200 hover:text-indigo-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <FolderKanban className="w-3.5 h-3.5 text-indigo-400" strokeWidth={1.75} />
                            <span>Proyecto</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onConvertirAHabito?.({
                                id: idea.id,
                                enunciado: idea.enunciado_idea,
                                detalle: idea.detalle_contexto
                              })
                            }
                            className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/70 hover:bg-emerald-500/15 border border-slate-800/70 hover:border-emerald-500/40 text-xs font-medium text-slate-200 hover:text-emerald-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <Repeat className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.75} />
                            <span>Hábito</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleConvertirDirectoANota(idea)}
                            className="min-h-[44px] px-2.5 rounded-xl bg-slate-900/70 hover:bg-violet-500/15 border border-slate-800/70 hover:border-violet-500/40 text-xs font-medium text-slate-200 hover:text-violet-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5 text-violet-400" strokeWidth={1.75} />
                            <span>Nota</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">Registro histórico</span>
                      )}

                      {/* Sugerencia IA 1-Toque */}
                      {!esProcesada && sugerenciasIaPorIdea[idea.id] && (
                        <div className="mt-2 p-2.5 rounded-xl bg-sky-950/30 border border-sky-500/35 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" strokeWidth={1.75} />
                            <span className="text-sky-200 leading-snug">
                              <strong>Sugerencia IA: {sugerenciasIaPorIdea[idea.id].destino}</strong>
                              {' — '}
                              {sugerenciasIaPorIdea[idea.id].motivo}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const sug = sugerenciasIaPorIdea[idea.id];
                              const payload = {
                                id: idea.id,
                                enunciado: sug.titulo_sugerido || idea.enunciado_idea,
                                detalle: idea.detalle_contexto
                              };
                              if (sug.destino === 'TAREA') onConvertirATarea?.(payload);
                              else if (sug.destino === 'PROYECTO') onConvertirAProyecto?.(payload);
                              else if (sug.destino === 'HABITO') onConvertirAHabito?.(payload);
                              else void handleConvertirDirectoANota(idea);
                            }}
                            className="min-h-[34px] px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-[11px] shrink-0 cursor-pointer"
                          >
                            Aplicar ({sugerenciasIaPorIdea[idea.id].destino})
                          </button>
                        </div>
                      )}

                      {/* Controles de Gestión: IA, Incubación, Editar, Eliminar */}
                      <div className="flex items-center gap-1">
                        {!esProcesada && (
                          <button
                            type="button"
                            disabled={iaStatus === 'streaming' && clasificandoIdeaId === idea.id}
                            onClick={() => handleClasificarIdeaIa(idea)}
                            title="Sugerir destino con IA"
                            className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-sky-300 hover:text-sky-200 hover:bg-sky-500/15 border border-transparent hover:border-sky-500/35 inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-40"
                          >
                            {iaStatus === 'streaming' && clasificandoIdeaId === idea.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                            )}
                            <span>IA</span>
                          </button>
                        )}
                        {!esProcesada && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleCambiarEstado(idea, esIncubacion ? 'CAPTURA' : 'INCUBACION')
                            }
                            title={esIncubacion ? 'Devolver a Inbox' : 'Mover a Incubación'}
                            className="min-h-[44px] px-2.5 rounded-xl text-xs font-medium text-slate-300 hover:text-amber-300 hover:bg-amber-500/10 border border-transparent hover:border-amber-500/30 inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <ArrowRightLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                            <span className="hidden sm:inline">
                              {esIncubacion ? 'A Inbox' : 'Incubar'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleIniciarEdicion(idea)}
                          title="Editar idea"
                          aria-label="Editar idea"
                          className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-sky-300 hover:bg-slate-800/70 flex items-center justify-center transition cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminarIdea(idea)}
                          title="Eliminar idea"
                          aria-label="Eliminar idea"
                          className="min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 flex items-center justify-center transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>
      <LightboxAdjuntoModal
        isOpen={lightboxAdjunto !== null}
        adjuntos={lightboxAdjunto ? [lightboxAdjunto] : []}
        indiceInicial={0}
        onClose={() => setLightboxAdjunto(null)}
      />
    </div>
  );
};

export const PanelIdeasIntegrado = React.memo(PanelIdeasIntegradoComponent);
