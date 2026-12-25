import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { useLiveQuery } from 'dexie-react-hooks';
import { FileText, Lightbulb } from 'lucide-react';
import { db } from '../../db/db';
import { SPRING_IOS_TIGHT } from '../../constants/motionPresets';
import { VisorNotas } from '../Notas/VisorNotas';
import { PanelIdeasIntegrado } from '../Ideas/PanelIdeasIntegrado';
import type { IdeaConversionPayload } from '../../utils/panelIdeasHelpers';

export interface ViewNotasProps {
  onConvertirIdeaATarea?: (idea: IdeaConversionPayload) => void;
  onConvertirIdeaAProyecto?: (idea: IdeaConversionPayload) => void;
  onConvertirIdeaAHabito?: (idea: IdeaConversionPayload) => void;
  tabInicial?: 'notas' | 'ideas';
  onConsumirTabInicial?: () => void;
}

export const ViewNotas: React.FC<ViewNotasProps> = ({
  onConvertirIdeaATarea,
  onConvertirIdeaAProyecto,
  onConvertirIdeaAHabito,
  tabInicial,
  onConsumirTabInicial
}) => {
  const [tabActiva, setTabActiva] = useState<'notas' | 'ideas'>(tabInicial ?? 'notas');

  useEffect(() => {
    if (!tabInicial) return;
    setTabActiva(tabInicial);
    onConsumirTabInicial?.();
  }, [tabInicial, onConsumirTabInicial]);

  const ideasInboxCount =
    useLiveQuery(
      () =>
        db.ideas
          .filter((i) => !i.estado || (i.estado || '').toUpperCase() === 'CAPTURA')
          .count(),
      []
    ) ?? 0;

  return (
    <div
      id="vista-notas-container"
      className="flex-1 flex flex-col h-full w-full min-h-0 overflow-hidden bg-[#040711]"
    >
      {/* Cabecera Segmented Control Cobalt: Notas | Ideas */}
      <div className="shrink-0 px-3 sm:px-6 pt-2.5 pb-2 border-b border-slate-800/40 bg-[#040711] flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Secciones de conocimiento"
          className="inline-flex items-center p-1 rounded-xl bg-[#0D1526] border border-slate-800/60"
        >
          <button
            type="button"
            role="tab"
            id="tab-view-notas-notas"
            aria-selected={tabActiva === 'notas'}
            onClick={() => setTabActiva('notas')}
            className={`relative min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tabActiva === 'notas' ? 'text-sky-200' : 'text-slate-400 hover:text-sky-300'
            }`}
          >
            {tabActiva === 'notas' && (
              <motion.span
                layoutId="view-notas-tab-pill"
                transition={SPRING_IOS_TIGHT}
                className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
              />
            )}
            <FileText className="w-3.5 h-3.5 relative z-10 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="relative z-10">Notas</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-view-notas-ideas"
            aria-selected={tabActiva === 'ideas'}
            onClick={() => setTabActiva('ideas')}
            className={`relative min-h-[36px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              tabActiva === 'ideas' ? 'text-sky-200' : 'text-slate-400 hover:text-sky-300'
            }`}
          >
            {tabActiva === 'ideas' && (
              <motion.span
                layoutId="view-notas-tab-pill"
                transition={SPRING_IOS_TIGHT}
                className="absolute inset-0 rounded-lg bg-sky-500/15 border border-sky-500/35"
              />
            )}
            <Lightbulb className="w-3.5 h-3.5 relative z-10 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="relative z-10">Ideas</span>
            {ideasInboxCount > 0 && (
              <span
                id="badge-view-notas-ideas-inbox"
                className="relative z-10 font-mono tabular-nums text-[10px] px-1.5 py-0.5 leading-none rounded-full bg-sky-500/20 text-sky-300 border border-sky-500/35"
              >
                {ideasInboxCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {tabActiva === 'notas' ? (
        <VisorNotas />
      ) : (
        <PanelIdeasIntegrado
          onConvertirATarea={onConvertirIdeaATarea}
          onConvertirAProyecto={onConvertirIdeaAProyecto}
          onConvertirAHabito={onConvertirIdeaAHabito}
          onConvertirANota={() => setTabActiva('notas')}
        />
      )}
    </div>
  );
};
