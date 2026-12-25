import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/db';
import type { NotaRecord, VinculoEntidad, TipoEntidadVinculable } from '../../types';
import { vincularNotaAEntidad, crearNotaConVinculo } from '../../hooks/useNotasVinculadas';
import {
  X,
  Search,
  Link2,
  Plus,
  FolderKanban,
  CheckSquare,
  Flame,
  Target,
  DollarSign,
  Lightbulb,
  Check,
  Flag,
  CreditCard,
  FileText
} from 'lucide-react';
import { mostrarToastCobalt } from '../../utils/toastCobalt';

interface ModalVincularEntidadesProps {
  isOpen: boolean;
  onClose: () => void;
  // Modo A: Abierto desde una tarjeta de entidad (para vincularle notas)
  codigoEntidad?: string;
  tipoEntidad?: TipoEntidadVinculable;
  tituloEntidad?: string;
  // Modo B: Abierto desde EditorNotaModal (para asociar entidades a una nota)
  enlacesActuales?: VinculoEntidad[];
  onGuardarEnlaces?: (nuevosEnlaces: VinculoEntidad[]) => void;
  notaId?: string;
}

type TabEntidad =
  | 'PROYECTO'
  | 'HITO'
  | 'TAREA'
  | 'HABITO'
  | 'META'
  | 'GASTO'
  | 'INGRESO'
  | 'CUOTA'
  | 'IDEA'
  | 'NOTA';

const EMPTY_NOTAS_VINC: NotaRecord[] = [];
const EMPTY_ITEMS_MODO_B: Array<{
  tipo: TipoEntidadVinculable;
  codigo: string;
  titulo: string;
  id_entidad?: string;
}> = [];

interface CatalogoModalVincular {
  notasModoA: NotaRecord[];
  itemsModoB: Array<{
    tipo: TipoEntidadVinculable;
    codigo: string;
    titulo: string;
    id_entidad?: string;
  }>;
}

const EMPTY_CATALOGO_VINCULAR: CatalogoModalVincular = {
  notasModoA: EMPTY_NOTAS_VINC,
  itemsModoB: EMPTY_ITEMS_MODO_B
};

export const ModalVincularEntidades: React.FC<ModalVincularEntidadesProps> = ({
  isOpen,
  onClose,
  codigoEntidad,
  tipoEntidad,
  tituloEntidad,
  enlacesActuales,
  onGuardarEnlaces,
  notaId
}) => {
  // Estado para Modo A: Vincular nota existente o nueva a una tarjeta
  const [modoCrearNueva, setModoCrearNueva] = useState(false);
  const [nuevoTituloNota, setNuevoTituloNota] = useState('');
  const [nuevoMarkdown, setNuevoMarkdown] = useState('');
  const [busqueda, setBusqueda] = useState('');

  // Estado para Modo B: Seleccionar entidades desde EditorNotaModal
  const [tabActiva, setTabActiva] = useState<TabEntidad>('TAREA');
  const [seleccionadosLocal, setSeleccionadosLocal] = useState<VinculoEntidad[]>(
    enlacesActuales || []
  );

  const vinculandoRef = useRef(false);

  // Sincronización de seleccionadosLocal y reset de borrador al abrir el modal
  useEffect(() => {
    if (isOpen) {
      vinculandoRef.current = false;
      setSeleccionadosLocal(enlacesActuales || []);
      setBusqueda('');
      setModoCrearNueva(false);
      setNuevoTituloNota('');
      setNuevoMarkdown('');
    }
  }, [isOpen, enlacesActuales]);

  const esModoEntidad = Boolean(codigoEntidad && tipoEntidad);

  // REQ-NOTAS-11: Suscripción única acotada a la tabla activa (0 consultas cuando !isOpen)
  const catalogoActivo =
    useLiveQuery(
      async (): Promise<CatalogoModalVincular> => {
        if (!isOpen) return EMPTY_CATALOGO_VINCULAR;
        if (esModoEntidad) {
          const notasModoA = await db.notas.toArray();
          return { notasModoA, itemsModoB: EMPTY_ITEMS_MODO_B };
        }
        if (tabActiva === 'TAREA') {
          const rows = await db.tareas.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((t) => ({
              tipo: 'TAREA',
              codigo: t.codigo_legado,
              titulo: t.nombre_tarea_actividad || 'Tarea sin nombre',
              id_entidad: t.id
            }))
          };
        }
        if (tabActiva === 'HABITO') {
          const rows = await db.actividades_personales.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((a) => ({
              tipo: 'HABITO',
              codigo: a.codigo_legado,
              titulo: a.nombre_actividad || 'Hábito sin nombre',
              id_entidad: a.id
            }))
          };
        }
        if (tabActiva === 'META') {
          const rows = await db.metas_planes.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((m) => ({
              tipo: 'META',
              codigo: m.codigo_legado,
              titulo: m.nombre_meta || 'Meta sin nombre',
              id_entidad: m.id
            }))
          };
        }
        if (tabActiva === 'PROYECTO') {
          const rows = await db.proyectos.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((p) => ({
              tipo: 'PROYECTO',
              codigo: p.codigo_legado,
              titulo: p.nombre_proyecto || 'Proyecto sin nombre',
              id_entidad: p.id
            }))
          };
        }
        if (tabActiva === 'HITO') {
          const rows = await db.hitos_wbs.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((h) => ({
              tipo: 'HITO',
              codigo: h.codigo_legado,
              titulo: h.nombre_elemento || 'Hito WBS',
              id_entidad: h.id
            }))
          };
        }
        if (tabActiva === 'GASTO') {
          const rows = await db.gastos.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((g) => ({
              tipo: 'GASTO',
              codigo: g.codigo_legado,
              titulo: g.descripcion_gasto || 'Gasto',
              id_entidad: g.id
            }))
          };
        }
        if (tabActiva === 'INGRESO') {
          const rows = await db.ingresos.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((i) => ({
              tipo: 'INGRESO',
              codigo: i.codigo_legado,
              titulo: i.descripcion_ingreso || 'Ingreso',
              id_entidad: i.id
            }))
          };
        }
        if (tabActiva === 'CUOTA') {
          const rows = await db.cuotas.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((c) => ({
              tipo: 'CUOTA',
              codigo: c.codigo_legado,
              titulo: `${c.entidad_financiera || 'Cuota'} (${c.numero_cuota}/${c.total_cuotas})`,
              id_entidad: c.id
            }))
          };
        }
        if (tabActiva === 'IDEA') {
          const rows = await db.ideas.toArray();
          return {
            notasModoA: EMPTY_NOTAS_VINC,
            itemsModoB: rows.map((id) => ({
              tipo: 'IDEA',
              codigo: id.codigo_legado,
              titulo: id.enunciado_idea || 'Idea',
              id_entidad: id.id
            }))
          };
        }
        const rows = await db.notas.toArray();
        return {
          notasModoA: EMPTY_NOTAS_VINC,
          itemsModoB: rows
            .filter((n) => (!notaId || n.id !== notaId) && (!codigoEntidad || n.codigo_legado !== codigoEntidad))
            .map((n) => ({
              tipo: 'NOTA',
              codigo: n.codigo_legado,
              titulo: n.titulo || 'Nota sin título',
              id_entidad: n.id
            }))
        };
      },
      [isOpen, esModoEntidad, tabActiva, notaId, codigoEntidad],
      EMPTY_CATALOGO_VINCULAR
    ) ?? EMPTY_CATALOGO_VINCULAR;

  const notasRaw = catalogoActivo.notasModoA;

  const itemsFiltradosModoB = useMemo(() => {
    if (esModoEntidad) return EMPTY_ITEMS_MODO_B;
    const q = busqueda.toLowerCase().trim();
    if (!q) return catalogoActivo.itemsModoB;
    return catalogoActivo.itemsModoB.filter(
      (it) => it.codigo.toLowerCase().includes(q) || it.titulo.toLowerCase().includes(q)
    );
  }, [esModoEntidad, catalogoActivo.itemsModoB, busqueda]);

  // Lista filtrada de notas para Modo A
  const notasFiltradas = useMemo(() => {
    if (!esModoEntidad) return [];
    const q = busqueda.toLowerCase().trim();
    return notasRaw.filter((n) => {
      // Excluir notas que ya estén vinculadas a este código
      const yaVinculada = n.enlaces_entidades_json?.some(
        (e) => e.codigo.trim() === codigoEntidad?.trim()
      );
      if (yaVinculada) return false;
      if (!q) return true;
      return (
        (n.titulo || '').toLowerCase().includes(q) ||
        (n.codigo_legado || '').toLowerCase().includes(q) ||
        (n.contenido_markdown || '').toLowerCase().includes(q)
      );
    });
  }, [notasRaw, codigoEntidad, busqueda, esModoEntidad]);

  // Manejo de Vinculación en Modo A
  const handleVincularNotaExistente = async (nota: NotaRecord) => {
    if (!codigoEntidad || !tipoEntidad || vinculandoRef.current) return;
    vinculandoRef.current = true;
    try {
      await vincularNotaAEntidad(nota.id, {
        tipo: tipoEntidad,
        codigo: codigoEntidad,
        titulo: tituloEntidad || codigoEntidad
      });

      mostrarToastCobalt(`Nota asociada a ${codigoEntidad}`, 'success');

      onClose();
    } finally {
      vinculandoRef.current = false;
    }
  };

  const handleCrearYNuevoVincular = async () => {
    if (!nuevoTituloNota.trim() || !codigoEntidad || !tipoEntidad || vinculandoRef.current) return;
    vinculandoRef.current = true;
    try {
      await crearNotaConVinculo(
        {
          titulo: nuevoTituloNota.trim(),
          contenido_markdown: nuevoMarkdown.trim()
        },
        {
          tipo: tipoEntidad,
          codigo: codigoEntidad,
          titulo: tituloEntidad || codigoEntidad
        }
      );

      mostrarToastCobalt(`Nota creada y vinculada a ${codigoEntidad}`, 'success');

      setModoCrearNueva(false);
      setNuevoTituloNota('');
      setNuevoMarkdown('');
      onClose();
    } finally {
      vinculandoRef.current = false;
    }
  };

  // Manejo de Toggle en Modo B (EditorNotaModal)
  const handleToggleSeleccion = (item: { tipo: TipoEntidadVinculable; codigo: string; titulo: string; id_entidad?: string }) => {
    setSeleccionadosLocal((prev) => {
      const existe = prev.some((p) => p.codigo === item.codigo);
      if (existe) {
        return prev.filter((p) => p.codigo !== item.codigo);
      }
      return [...prev, item];
    });
  };

  const handleGuardarModoB = () => {
    if (onGuardarEnlaces) {
      onGuardarEnlaces(seleccionadosLocal);
    }
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return typeof document !== 'undefined'
    ? createPortal(
        <div
          data-modal-notas-secundario="true"
          className="fixed inset-0 z-[100001] flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-sm transition-opacity duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <div
            className="w-full max-w-2xl bg-[#0D1526] border border-slate-700/70 rounded-2xl shadow-cobalt-3 overflow-hidden flex flex-col max-h-[90dvh] pb-[env(safe-area-inset-bottom,0px)] transform-gpu transition-[transform,opacity] duration-150 ease-out"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="px-5 py-3.5 border-b border-slate-800/70 flex items-center justify-between bg-slate-950/60 shrink-0">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-sky-400" strokeWidth={1.75} />
                <h4 className="font-semibold text-slate-100 text-sm">
                  {esModoEntidad
                    ? `Vincular Nota a ${codigoEntidad}`
                    : 'Vincular Entidades a la Nota'}
                </h4>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar selector de vínculos"
                className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 sm:p-1 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-colors cursor-pointer"
                title="Cerrar (Esc)"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

        {/* CUERPO MODO A: Vincular nota a una entidad específica */}
        {esModoEntidad ? (
          <div className="p-4 flex-1 flex flex-col min-h-0 overflow-y-auto space-y-4">
            {/* Toggle Crear vs Seleccionar Existente */}
            <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
              <button
                type="button"
                onClick={() => setModoCrearNueva(false)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  !modoCrearNueva
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Vincular Nota Existente
              </button>
              <button
                type="button"
                onClick={() => setModoCrearNueva(true)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-1 ${
                  modoCrearNueva
                    ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Crear Nueva Nota Vinculada</span>
              </button>
            </div>

            {modoCrearNueva ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Título de la Nueva Nota
                  </label>
                  <input
                    type="text"
                    value={nuevoTituloNota}
                    onChange={(e) => setNuevoTituloNota(e.target.value)}
                    placeholder={`Ej. Minuta técnica de ${codigoEntidad}`}
                    className="w-full bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                    Contenido / Apunte Inicial (Markdown opcional)
                  </label>
                  <textarea
                    rows={4}
                    value={nuevoMarkdown}
                    onChange={(e) => setNuevoMarkdown(e.target.value)}
                    placeholder="Escribe aquí los detalles, checklist o acuerdos..."
                    className="w-full bg-slate-900/80 border border-slate-800 rounded-xl p-3 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-500 resize-none"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setModoCrearNueva(false)}
                    className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleCrearYNuevoVincular}
                    disabled={!nuevoTituloNota.trim()}
                    className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold text-xs transition cursor-pointer shadow-sm"
                  >
                    Crear y Vincular
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 flex-1 flex flex-col min-h-0">
                {/* Buscador */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar notas por título o palabra clave..."
                    className="w-full bg-slate-900/80 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-base sm:text-xs text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-500"
                  />
                </div>

                {/* Lista de Notas Disponibles */}
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {notasFiltradas.length === 0 ? (
                    <div className="text-center py-6 text-slate-400 text-xs">
                      No se encontraron notas disponibles para vincular.
                    </div>
                  ) : (
                    notasFiltradas.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => handleVincularNotaExistente(n)}
                        className="p-2.5 rounded-xl bg-slate-900/50 hover:bg-slate-800/60 border border-slate-800/60 hover:border-sky-500/40 transition cursor-pointer flex items-center justify-between gap-3 group"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="font-mono text-[10px] text-slate-400">
                              {n.codigo_legado}
                            </span>
                            <span className="font-semibold text-xs text-slate-200 group-hover:text-sky-300 truncate">
                              {n.titulo}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 line-clamp-1">
                            {n.contenido_markdown || 'Sin contenido de texto.'}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/20 text-[10.5px] font-bold shrink-0 group-hover:bg-sky-500 group-hover:text-white transition"
                        >
                          Vincular
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* CUERPO MODO B: Seleccionar entidades para vincular a la nota (Editor) */
          <div className="p-4 flex-1 flex flex-col min-h-0 space-y-3 overflow-hidden">
            {/* Pestañas de Tipo de Entidad */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-slate-800 pb-2 shrink-0">
              {(
                [
                  { id: 'TAREA', label: 'Tareas', icon: CheckSquare },
                  { id: 'PROYECTO', label: 'Proyectos', icon: FolderKanban },
                  { id: 'HITO', label: 'Hitos WBS', icon: Flag },
                  { id: 'HABITO', label: 'Hábitos', icon: Flame },
                  { id: 'META', label: 'Meta / Plan', icon: Target },
                  { id: 'GASTO', label: 'Gastos', icon: DollarSign },
                  { id: 'INGRESO', label: 'Ingresos', icon: DollarSign },
                  { id: 'CUOTA', label: 'Cuotas', icon: CreditCard },
                  { id: 'IDEA', label: 'Ideas', icon: Lightbulb },
                  { id: 'NOTA', label: 'Notas', icon: FileText }
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTabActiva(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition shrink-0 flex items-center gap-1.5 cursor-pointer ${
                      tabActiva === tab.id
                        ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Buscador */}
            <div className="relative shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar por código o descripción..."
                className="w-full bg-slate-900/80 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500"
              />
            </div>

            {/* Lista Dinámica de Entidades (memoizada) */}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[220px]">
              {itemsFiltradosModoB.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-xs">
                  No se encontraron elementos en esta categoría.
                </div>
              ) : (
                itemsFiltradosModoB.map((it) => {
                  const seleccionado = seleccionadosLocal.some(
                    (s) => s.codigo === it.codigo
                  );

                  return (
                    <div
                      key={it.codigo}
                      onClick={() => handleToggleSeleccion(it)}
                      className={`p-2.5 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                        seleccionado
                          ? 'bg-sky-500/15 border-sky-500/40 text-slate-100'
                          : 'bg-slate-900/50 hover:bg-slate-800/60 border-slate-800/60 text-slate-300'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] text-sky-400 font-bold">
                            {it.codigo}
                          </span>
                          <span className="font-semibold text-xs truncate">
                            {it.titulo}
                          </span>
                        </div>
                      </div>

                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition shrink-0 ${
                          seleccionado
                            ? 'bg-sky-500 border-sky-400 text-white'
                            : 'border-slate-700 bg-slate-800'
                        }`}
                      >
                        {seleccionado && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer con entidades seleccionadas y botón Guardar */}
            <div className="pt-2 border-t border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs text-slate-400 font-mono tabular-nums">
                {seleccionadosLocal.length} entidad(es) seleccionada(s)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleGuardarModoB}
                  className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs transition cursor-pointer shadow-sm"
                >
                  Aplicar Vínculos
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  ) : null;
};
