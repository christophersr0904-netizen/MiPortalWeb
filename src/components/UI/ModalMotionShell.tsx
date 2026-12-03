/**
 * ============================================================================
 * ARCHIVO: src/components/UI/ModalMotionShell.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-UX-MOTION-IOS-F3
 * DESCRIPCIÓN: Contenedor portal reutilizable con física iOS sobria (60-120 FPS,
 *              100% GPU transform/opacity) para modales Bento y bottom sheets.
 *              Preserva z-index, role="dialog", aria-modal y cierre por backdrop.
 * ============================================================================
 */

import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_IOS, EASE_IOS_EXIT, SPRING_IOS_SHEET } from '../../constants/motionPresets';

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
  children,
  portalSiblings
}) => {
  const esMovil = typeof window !== 'undefined' && window.innerWidth < 640;
  const usarSheet = variant === 'sheet' || esMovil;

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
            initial={
              usarSheet
                ? { opacity: 0, y: 28 }
                : { opacity: 0, scale: 0.965, y: 8 }
            }
            animate={
              usarSheet
                ? { opacity: 1, y: 0, transition: SPRING_IOS_SHEET }
                : { opacity: 1, scale: 1, y: 0, transition: SPRING_IOS_SHEET }
            }
            exit={
              usarSheet
                ? { opacity: 0, y: 20, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }
                : { opacity: 0, scale: 0.97, y: 6, transition: { duration: 0.12, ease: EASE_IOS_EXIT } }
            }
            onClick={(e) => e.stopPropagation()}
            className={`${cardClassName} transform-gpu will-change-[transform,opacity]`}
          >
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
