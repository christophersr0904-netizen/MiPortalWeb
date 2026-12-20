/**
 * ============================================================================
 * ARCHIVO: src/components/UI/CollapsibleMotion.tsx
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FLUIDEZ-03 (Fase 3 — Acordeones Suaves GPU-Friendly)
 * DESCRIPCIÓN: Micro-componente ligero para secciones colapsables con
 *              AnimatePresence, respeto a prefers-reduced-motion y liberación
 *              de overflow al finalizar la apertura para no recortar popovers.
 * ============================================================================
 */

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { EASE_IOS, EASE_IOS_EXIT } from '../../constants/motionPresets';

export interface CollapsibleMotionProps {
  isOpen: boolean;
  children: React.ReactNode;
  className?: string;
  duration?: number;
  id?: string;
  permitirOverflowAlAbrir?: boolean;
}

export const CollapsibleMotion: React.FC<CollapsibleMotionProps> = ({
  isOpen,
  children,
  className = '',
  duration = 0.2,
  id,
  permitirOverflowAlAbrir = true
}) => {
  const reduceMotion = useReducedMotion();
  const [overflowVisible, setOverflowVisible] = useState<boolean>(
    Boolean(isOpen && permitirOverflowAlAbrir)
  );

  useEffect(() => {
    if (!isOpen) {
      setOverflowVisible(false);
    } else if (reduceMotion && permitirOverflowAlAbrir) {
      setOverflowVisible(true);
    }
  }, [isOpen, reduceMotion, permitirOverflowAlAbrir]);

  const initialProps = reduceMotion
    ? { opacity: 0 }
    : { height: 0, opacity: 0 };

  const animateProps = reduceMotion
    ? { opacity: 1, transition: { duration: 0.1, ease: EASE_IOS } }
    : {
        height: 'auto',
        opacity: 1,
        transition: { duration, ease: EASE_IOS }
      };

  const exitProps = reduceMotion
    ? { opacity: 0, transition: { duration: 0.08, ease: EASE_IOS_EXIT } }
    : {
        height: 0,
        opacity: 0,
        transition: { duration: Number((duration * 0.8).toFixed(3)), ease: EASE_IOS_EXIT }
      };

  return (
    <AnimatePresence initial={false}>
      {isOpen && (
        <motion.div
          key={id || 'collapsible-motion-body'}
          id={id}
          initial={initialProps}
          animate={animateProps}
          exit={exitProps}
          onAnimationStart={() => {
            if (permitirOverflowAlAbrir) {
              setOverflowVisible(false);
            }
          }}
          onAnimationComplete={() => {
            if (isOpen && permitirOverflowAlAbrir) {
              setOverflowVisible(true);
            }
          }}
          style={{
            overflow: overflowVisible ? 'visible' : 'hidden'
          }}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
};
