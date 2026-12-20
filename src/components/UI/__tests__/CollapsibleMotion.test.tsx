import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { CollapsibleMotion } from '../CollapsibleMotion';
import { SkeletonVistaCobalt } from '../SkeletonVistaCobalt';

describe('CollapsibleMotion y SkeletonVistaCobalt (REQ-FLUIDEZ-03)', () => {
  it('renderiza children cuando isOpen={true} y los omite cuando isOpen={false}', () => {
    const htmlOpen = renderToStaticMarkup(
      <CollapsibleMotion isOpen={true} id="acordeon-test">
        <span>Contenido visible</span>
      </CollapsibleMotion>
    );
    expect(htmlOpen).toContain('Contenido visible');
    expect(htmlOpen).toContain('acordeon-test');

    const htmlClosed = renderToStaticMarkup(
      <CollapsibleMotion isOpen={false} id="acordeon-test">
        <span>Contenido oculto</span>
      </CollapsibleMotion>
    );
    expect(htmlClosed).not.toContain('Contenido oculto');
  });

  it('SkeletonVistaCobalt expone role="status", aria-label y 0 emojis', () => {
    const html = renderToStaticMarkup(<SkeletonVistaCobalt />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Cargando vista"');
    const emojiRegex = /\p{Extended_Pictographic}/u;
    expect(emojiRegex.test(html)).toBe(false);
  });
});
