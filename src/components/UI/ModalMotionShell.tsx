/**
 * ============================================================================
 * ARCHIVO: src/components/UI/ModalMotionShell.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-UX-MOTION-IOS-F3 / REQ-FLUIDEZ-02 (Fase 2)
 * DESCRIPCIÓN: Contenedor portal reutilizable con física iOS sobria (60-120 FPS,
 *              100% GPU transform/opacity) para modales Bento y bottom sheets,
 *              con soporte drag="y" swipe-to-dismiss seguro vía useDragControls,
 *              respeto estricto a prefers-reduced-motion y safe-area-inset-bottom.
 * ============================================================================
 */

import React from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  motion,
  useDragControls,
  useReducedMotion
} from 'motion/react';
import {
  EASE_IOS,
  EASE_IOS_EXIT,
  SPRING_IOS_SHEET
} from '../../constants/motionPresets';
import { triggerHaptic } from '../../utils/haptics';

/**
 * Helper puro para decidir si un gesto vertical (drag="y") debe disparar el cierre
 * del Bottom Sheet. Nunca cierra al arrastrar hacia arriba (offsetY < 0).
 */
export function debeCerrarSheetPorDrag(
  offsetY: number,
  velocityY: number,
  umbralPx: number = 96,
  umbralVel: number = 520
): boolean {
  if (!Number.isFinite(offsetY) || !Number.isFinite(velocityY)) return false;
  if (offsetY < 0) return false;
  return offsetY > umbralPx || velocityY > umbralVel;
}

export interface ModalMotionShellProps {
  isOpen: boolean;
  onClose?: () => void;
  variant?: 'dialog' | 'sheet';
  id?: string;
  cardId?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  backdropClassName?: string;
  cardClassName?: string;
  cardStyle?: React.CSSProperties;
  closeOnBackdropClick?: boolean;
  permitirDragCerrar?: boolean;
  mostrarManijaMovil?: boolean;
  umbralCierrePx?: number;
  umbralVelocidadPxS?: number;
  children: React.ReactNode;
  portalSiblings?: React.ReactNode;
}

export const ModalMotionShell: React.FC<ModalMotionShellProps> = ({
  isOpen,
  onClose,
  variant = 'dialog',
  id,
  cardId,
  ariaLabel,
  ariaLabelledBy,
  backdropClassName = 'fixed inset-0 z-[10000] bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4',
  cardClassName = '',
  cardStyle,
  closeOnBackdropClick = true,
  permitirDragCerrar,
  mostrarManijaMovil,
  umbralCierrePx = 96,
  umbralVelocidadPxS = 520,
  children,
  portalSiblings
}) => {
  const dragControls = useDragControls();
  const reduceMotion = useReducedMotion();

  const esMovil = typeof window !== 'undefined' && window.innerWidth < 640;
  const usarSheet = variant === 'sheet' || esMovil;
  const dragHabilitado =
    Boolean(usarSheet && (permitirDragCerrar ?? esMovil) && onClose && !reduceMotion);
  const mostrarManija = Boolean(usarSheet && (mostrarManijaMovil ?? esMovil));

  const initialCard = reduceMotion
    ? { opacity: 0 }
    : usarSheet
    ? { opacity: 0, y: 28 }
    : { opacity: 0, scale: 0.965, y: 8 };

  const animateCard = reduceMotion
    ? { opacity: 1, transition: { duration: 0.12, ease: EASE_IOS } }
    : usarSheet
    ? { opacity: 1, y: 0, transition: SPRING_IOS_SHEET }
    : { opacity: 1, scale: 1, y: 0, transition: SPRING_IOS_SHEET };

  const exitCard = reduceMotion
    ? { opacity: 0, transition: { duration: 0.1, ease: EASE_IOS_EXIT } }
    : usarSheet
    ? { opacity: 0, y: 24, transition: { duration: 0.14, ease: EASE_IOS_EXIT } }
    : { opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.12, ease: EASE_IOS_EXIT } };

  const content = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key={id || 'modal-motion-backdrop'}
          id={id}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          initial={{ opacity: 0 }}
          animate={{
            opacity: 1,
            transition: { duration: 0.15, ease: EASE_IOS }
          }}
          exit={{
            opacity: 0,
            transition: { duration: 0.12, ease: EASE_IOS_EXIT }
          }}
          onClick={(e) => {
            if (closeOnBackdropClick && onClose && e.target === e.currentTarget) {
              onClose();
            }
          }}
          className={`${backdropClassName} will-change-[opacity]`}
        >
          <motion.div
            id={cardId}
            style={cardStyle}
            initial={initialCard}
            animate={animateCard}
            exit={exitCard}
            drag={dragHabilitado ? 'y' : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.65 }}
            dragMomentum={false}
            dragSnapToOrigin={dragHabilitado}
            onDragEnd={(_, info) => {
              if (
                dragHabilitado &&
                onClose &&
                debeCerrarSheetPorDrag(
                  info.offset.y,
                  info.velocity.y,
                  umbralCierrePx,
                  umbralVelocidadPxS
                )
              ) {
                triggerHaptic('light');
                onClose();
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className={`${cardClassName} ${
              usarSheet ? 'pb-[env(safe-area-inset-bottom,0px)] sm:pb-0' : ''
            } transform-gpu will-change-[transform,opacity]`}
          >
            {mostrarManija && (
              <div
                onPointerDown={(e) => {
                  if (dragHabilitado) {
                    dragControls.start(e);
                  }
                }}
                className="sm:hidden shrink-0 w-full min-h-[28px] flex items-center justify-center touch-none cursor-grab active:cursor-grabbing select-none"
                aria-hidden="true"
              >
                <span className="w-10 h-1 rounded-full bg-slate-600/60" />
              </div>
            )}
            {children}
          </motion.div>
          {portalSiblings}
        </motion.div>
      )}
    </AnimatePresence>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(content, document.body);
  }
  return content;
};
