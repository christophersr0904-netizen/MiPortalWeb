import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_IOS, EASE_IOS_EXIT, SPRING_IOS_SHEET, SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';
import {
  Columns,
  CalendarDays,
  HeartPulse,
  Plus,
  FileText,
  Layers,
  X,
  CheckSquare,
  Activity,
  Receipt,
  FolderKanban,
  Wallet,
  Compass,
  ChevronRight,
  Archive
} from 'lucide-react';
import type { VistaGlobal } from './HeaderMaestro';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

interface BottomNavMobileProps {
  vistaActiva: VistaGlobal;
  onCambiarVista: (vista: VistaGlobal) => void;
  onCrearTareaRapida?: () => void;
  onCrearHabitoRapido?: () => void;
  onCrearNotaRapida?: () => void;
  onCrearGastoRapido?: () => void;
  onAbrirDrawerArchivados?: () => void;
}

export const BottomNavMobile: React.FC<BottomNavMobileProps> = ({
  vistaActiva,
  onCambiarVista,
  onCrearTareaRapida,
  onCrearHabitoRapido,
  onCrearNotaRapida,
  onCrearGastoRapido,
  onAbrirDrawerArchivados
}) => {
  const [sheetAccionAbierto, setSheetAccionAbierto] = useState(false);
  const [sheetMasAbierto, setSheetMasAbierto] = useState(false);
  const [tecladoVisible, setTecladoVisible] = useState(false);

  useBodyScrollLock(sheetAccionAbierto || sheetMasAbierto);

  // Ocultamiento reactivo cuando el teclado virtual emerge
  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        setTecladoVisible(true);
      }
    };

    const handleFocusOut = () => {
      setTecladoVisible(false);
    };

    window.addEventListener('focusin', handleFocusIn);
    window.addEventListener('focusout', handleFocusOut);

    return () => {
      window.removeEventListener('focusin', handleFocusIn);
      window.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const cerrarSheets = () => {
    setSheetAccionAbierto(false);
    setSheetMasAbierto(false);
  };

  const tabMovilActivo: 'kanban' | 'habitos' | 'calendario' | 'mas' = sheetMasAbierto
    ? 'mas'
    : vistaActiva === 'kanban'
    ? 'kanban'
    : vistaActiva === 'habitos'
    ? 'habitos'
    : vistaActiva === 'calendario'
    ? 'calendario'
    : 'mas';

  return (
    <>
      {/* Barra Fija Inferior (< 768px) con Touch Targets de 48px y Safe-Area */}
      <nav
        id="bottom-navigation-bar"
        className={`fixed bottom-0 inset-x-0 z-[9999] md:hidden bg-slate-900/95 dark:bg-slate-950/95 backdrop-blur-xl border-t border-slate-800/80 shadow-[0_-8px_25px_rgba(0,0,0,0.35)] px-3 pt-1 safe-area-bottom flex items-center justify-around select-none transition-[transform,opacity] duration-200 ${
          tecladoVisible ? 'translate-y-full opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
        }`}
        style={{
          paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))'
        }}
      >
        {/* Botón 1: Kanban (min-h-[48px]) */}
        <button
          type="button"
          id="bottom-nav-kanban"
          onClick={() => {
            triggerHaptic('light');
            cerrarSheets();
            onCambiarVista('kanban');
          }}
          className={`relative min-h-[48px] py-1.5 flex flex-col items-center justify-center flex-1 transition-colors group cursor-pointer active:scale-95 ${
            vistaActiva === 'kanban' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Tablero Kanban"
        >
          {tabMovilActivo === 'kanban' && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_IOS_TIGHT}
              aria-hidden="true"
              className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)] pointer-events-none"
            />
          )}
          <Columns className="w-5 h-5 transition-transform group-hover:scale-110" strokeWidth={1.75} />
          <span className="text-[10px] font-semibold mt-1 tracking-tight">Kanban</span>
        </button>

        {/* Botón 2: Hábitos (min-h-[48px]) */}
        <button
          type="button"
          id="bottom-nav-habitos"
          onClick={() => {
            triggerHaptic('light');
            cerrarSheets();
            onCambiarVista('habitos');
          }}
          className={`relative min-h-[48px] py-1.5 flex flex-col items-center justify-center flex-1 transition-colors group cursor-pointer active:scale-95 ${
            vistaActiva === 'habitos' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Hábitos & Vida"
        >
          {tabMovilActivo === 'habitos' && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_IOS_TIGHT}
              aria-hidden="true"
              className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)] pointer-events-none"
            />
          )}
          <HeartPulse className="w-5 h-5 transition-transform group-hover:scale-110" strokeWidth={1.75} />
          <span className="text-[10px] font-semibold mt-1 tracking-tight">Hábitos</span>
        </button>

        {/* Botón Central (+): Acción Rápida Elevada (48x48px) */}
        <div className="flex flex-col items-center justify-center -mt-5 px-1 shrink-0">
          <button
            type="button"
            id="bottom-nav-add"
            onClick={() => {
              triggerHaptic('light');
              const abrir = !sheetAccionAbierto;
              setSheetMasAbierto(false);
              setSheetAccionAbierto(abrir);
            }}
            className="w-12 h-12 min-w-[48px] min-h-[48px] rounded-full bg-gradient-to-tr from-sky-600 via-sky-500 to-blue-600 text-white flex items-center justify-center shadow-lg shadow-sky-600/40 ring-4 ring-slate-900 dark:ring-slate-950 active:scale-90 transition-[transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            title="Crear Nuevo Registro"
          >
            <Plus className="w-6 h-6" strokeWidth={1.75} />
          </button>
          <span className="text-[9px] font-bold text-sky-400 dark:text-sky-300 mt-0.5 tracking-tight">
            Nuevo
          </span>
        </div>

        {/* Botón 4: Calendario Maestro — Herramienta Estratégica (min-h-[48px]) */}
        <button
          type="button"
          id="bottom-nav-calendario"
          onClick={() => {
            triggerHaptic('light');
            cerrarSheets();
            onCambiarVista('calendario');
          }}
          className={`relative min-h-[48px] py-1.5 flex flex-col items-center justify-center flex-1 transition-colors group cursor-pointer active:scale-95 ${
            vistaActiva === 'calendario' ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Calendario Maestro"
          aria-label="Abrir Calendario Maestro"
        >
          {tabMovilActivo === 'calendario' && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_IOS_TIGHT}
              aria-hidden="true"
              className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)] pointer-events-none"
            />
          )}
          <CalendarDays className="w-5 h-5 transition-transform group-hover:scale-110" strokeWidth={1.75} />
          <span className="text-[10px] font-semibold mt-1 tracking-tight">Agenda</span>
        </button>

        {/* Botón 5: Más / Proyectos, Notas & Finanzas (min-h-[48px]) */}
        <button
          type="button"
          id="bottom-nav-mas"
          onClick={() => {
            triggerHaptic('light');
            const abrir = !sheetMasAbierto;
            setSheetAccionAbierto(false);
            setSheetMasAbierto(abrir);
          }}
          className={`relative min-h-[48px] py-1.5 flex flex-col items-center justify-center flex-1 transition-colors group cursor-pointer active:scale-95 ${
            sheetMasAbierto || vistaActiva === 'portafolio' || vistaActiva === 'financiero' || vistaActiva === 'detalle' || vistaActiva === 'notas'
              ? 'text-sky-400'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          title="Más Módulos"
        >
          {tabMovilActivo === 'mas' && (
            <motion.span
              layoutId="mobile-nav-indicator"
              transition={SPRING_IOS_TIGHT}
              aria-hidden="true"
              className="absolute top-0 inset-x-3 h-[2px] rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)] pointer-events-none"
            />
          )}
          <Layers className="w-5 h-5 transition-transform group-hover:scale-110" strokeWidth={1.75} />
          <span className="text-[10px] font-semibold mt-1 tracking-tight">Más</span>
        </button>
      </nav>

      {/* Backdrop Compartido */}
      <AnimatePresence>
        {(sheetAccionAbierto || sheetMasAbierto) && (
          <motion.div
            key="bottom-sheet-backdrop"
            id="bottom-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.15, ease: EASE_IOS } }}
            exit={{ opacity: 0, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            onClick={cerrarSheets}
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-[99990] md:hidden will-change-[opacity]"
          />
        )}
      </AnimatePresence>

      {/* 1. Bottom Sheet: Acción Rápida (+) */}
      <AnimatePresence>
        {sheetAccionAbierto && (
          <motion.div
            key="bottom-sheet-accion-rapida"
            id="bottom-sheet-accion-rapida"
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_IOS_SHEET }}
            exit={{ opacity: 0, y: 20, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            className="fixed inset-x-0 bottom-0 z-[99995] bg-slate-900/98 dark:bg-slate-950/98 border-t border-slate-700/80 rounded-t-3xl p-5 safe-area-bottom shadow-2xl md:hidden flex flex-col transform-gpu will-change-[transform,opacity]"
            style={{
              paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))'
            }}
          >
          <div className="w-10 h-1 bg-slate-700/80 rounded-full mx-auto mb-4 shrink-0" />

          <div className="flex items-center justify-between mb-4 shrink-0">
            <div>
              <h3 className="text-sm font-black text-slate-100 tracking-tight">Acción Rápida</h3>
              <p className="text-[11px] text-slate-400">Crear un nuevo registro en el sistema</p>
            </div>
            <button
              type="button"
              onClick={cerrarSheets}
              className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-[color,background-color] duration-150 cursor-pointer"
              aria-label="Cerrar panel de acción rápida"
            >
              <X className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 mb-2">
            {/* Tarea */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                if (onCrearTareaRapida) onCrearTareaRapida();
                else onCambiarVista('kanban');
              }}
              className="p-3.5 rounded-2xl flex flex-col items-start gap-2 bg-slate-850/60 dark:bg-slate-900/60 border border-slate-800/80 hover:border-sky-500/50 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform text-left cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 group-hover:bg-sky-500 group-hover:text-white transition-colors">
                <CheckSquare className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-xs font-black text-slate-100">Nueva Tarea</div>
                <div className="text-[10px] text-slate-400">Al Backlog Kanban</div>
              </div>
            </button>

            {/* Hábito */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                if (onCrearHabitoRapido) onCrearHabitoRapido();
                else onCambiarVista('habitos');
              }}
              className="p-3.5 rounded-2xl flex flex-col items-start gap-2 bg-slate-850/60 dark:bg-slate-900/60 border border-slate-800/80 hover:border-emerald-500/50 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform text-left cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 group-hover:bg-emerald-500 group-hover:text-white transition-colors">
                <Activity className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-xs font-black text-slate-100">Nuevo Hábito</div>
                <div className="text-[10px] text-slate-400">Salud & Vida Personal</div>
              </div>
            </button>

            {/* Nota */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                if (onCrearNotaRapida) onCrearNotaRapida();
                else onCambiarVista('notas');
              }}
              className="p-3.5 rounded-2xl flex flex-col items-start gap-2 bg-slate-850/60 dark:bg-slate-900/60 border border-slate-800/80 hover:border-amber-500/50 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform text-left cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 group-hover:bg-amber-500 group-hover:text-white transition-colors">
                <FileText className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-xs font-black text-slate-100">Nueva Nota</div>
                <div className="text-[10px] text-slate-400">Checklist & Captura</div>
              </div>
            </button>

            {/* Gasto */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                if (onCrearGastoRapido) onCrearGastoRapido();
                else onCambiarVista('financiero');
              }}
              className="p-3.5 rounded-2xl flex flex-col items-start gap-2 bg-slate-850/60 dark:bg-slate-900/60 border border-slate-800/80 hover:border-rose-500/50 active:scale-95 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform text-left cursor-pointer group"
            >
              <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0 group-hover:bg-rose-500 group-hover:text-white transition-colors">
                <Receipt className="w-5 h-5" strokeWidth={1.75} />
              </div>
              <div>
                <div className="text-xs font-black text-slate-100">Nuevo Gasto</div>
                <div className="text-[10px] text-slate-400">Movimiento Financiero</div>
              </div>
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 2. Bottom Sheet: Más Módulos */}
      <AnimatePresence>
        {sheetMasAbierto && (
          <motion.div
            key="bottom-sheet-mas"
            id="bottom-sheet-mas"
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0, transition: SPRING_IOS_SHEET }}
            exit={{ opacity: 0, y: 20, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }}
            className="fixed inset-x-0 bottom-0 z-[99995] bg-slate-900/98 dark:bg-slate-950/98 border-t border-slate-700/80 rounded-t-3xl p-5 safe-area-bottom shadow-2xl md:hidden flex flex-col transform-gpu will-change-[transform,opacity]"
            style={{
              paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))'
            }}
          >
          <div className="w-10 h-1 bg-slate-700/80 rounded-full mx-auto mb-4 shrink-0" />

          <div className="flex items-center justify-between mb-4 shrink-0">
            <div>
              <h3 className="text-sm font-black text-slate-100 tracking-tight">Más Módulos</h3>
              <p className="text-[11px] text-slate-400">Gestión estratégica y gobernanza</p>
            </div>
            <button
              type="button"
              onClick={cerrarSheets}
              className="min-w-[44px] min-h-[44px] p-2.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center transition-[color,background-color] duration-150 cursor-pointer"
              aria-label="Cerrar panel de módulos"
            >
              <X className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </div>

          <div className="space-y-2 mb-2">
            {/* Notas Inteligentes */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                onCambiarVista('notas');
              }}
              className="w-full p-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800/80 border border-slate-700/60 flex items-center justify-between text-left active:scale-98 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">Bóveda de Notas</div>
                  <div className="text-[10px] text-slate-400">Notas inteligentes, checklists y wishlists</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
            </button>

            {/* Portafolio */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                onCambiarVista('portafolio');
              }}
              className="w-full p-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800/80 border border-slate-700/60 flex items-center justify-between text-left active:scale-98 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center shrink-0">
                  <FolderKanban className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">Portafolio de Proyectos</div>
                  <div className="text-[10px] text-slate-400">Iniciativas, carteras e hitos WBS</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
            </button>

            {/* Finanzas */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                onCambiarVista('financiero');
              }}
              className="w-full p-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800/80 border border-slate-700/60 flex items-center justify-between text-left active:scale-98 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                  <Wallet className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">Flujo de Caja & Finanzas</div>
                  <div className="text-[10px] text-slate-400">Ingresos, egresos, cuotas y liquidez</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
            </button>

            {/* Detalle 360 */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                onCambiarVista('detalle');
              }}
              className="w-full p-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800/80 border border-slate-700/60 flex items-center justify-between text-left active:scale-98 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
                  <Compass className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">Detalle 360° de Proyecto</div>
                  <div className="text-[10px] text-slate-400">Visión profunda, hitos y gobernanza</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
            </button>

            {/* Bóveda de Archivados */}
            <button
              type="button"
              onClick={() => {
                cerrarSheets();
                if (onAbrirDrawerArchivados) onAbrirDrawerArchivados();
              }}
              className="w-full p-3 rounded-2xl bg-slate-800/40 hover:bg-slate-800/80 border border-slate-700/60 flex items-center justify-between text-left active:scale-98 transition-[color,background-color,border-color,transform] duration-150 transform-gpu will-change-transform cursor-pointer"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                  <Archive className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-100">Bóveda de Archivados</div>
                  <div className="text-[10px] text-slate-400">Historial de tareas y registros cerrados (+10 días)</div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400" strokeWidth={1.75} />
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
