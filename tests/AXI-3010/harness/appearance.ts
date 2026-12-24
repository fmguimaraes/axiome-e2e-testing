import type { Locator } from '@playwright/test';

export interface Appearance {
  /** Elements that were looked at, so that an empty list of faults means something. */
  checked: number;
  shadows: string[];
  /** The names of the icons drawn in the accent colour, and anything else that has it. */
  accents: string[];
  /** Headings, labels, buttons and choices, as they are read. */
  labels: string[];
}

/** NFR3: how everything under `root` is painted. A focus ring is no shadow: it has no offset and no blur. */
export function appearanceOf(root: Locator): Promise<Appearance> {
  return root.evaluate((panel) => {
    const probe = panel.ownerDocument.body.appendChild(document.createElement('i'));
    const colourOf = (value: string) => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const accent = new Set(['var(--color-accent)', 'var(--color-accent-deep)'].map(colourOf));
    const isShown = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      return width > 1 && height > 1 && getComputedStyle(element).visibility === 'visible';
    };
    const nameOf = (element: Element) => element.getAttribute('data-testid') ?? `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`;
    const casts = (shadow: string) => shadow !== 'none' && shadow.split(/,(?![^(]*\))/).some((layer) => {
      const lengths = layer.replace(/\w+\([^)]*\)/, '').match(/-?[\d.]+px/g) ?? [];
      const isClear = /rgba\([^)]*,\s*0\)/.test(layer);
      return !isClear && lengths.slice(0, 3).some((length) => parseFloat(length) !== 0);
    });
    const paints = (element: Element) => {
      const { color, backgroundColor, borderTopColor, borderTopWidth, borderLeftColor, borderLeftWidth } = getComputedStyle(element);
      const holdsText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      const drawn = [backgroundColor, ...(holdsText || element.matches('svg') ? [color] : [])];
      if (parseFloat(borderTopWidth) > 0) drawn.push(borderTopColor);
      if (parseFloat(borderLeftWidth) > 0) drawn.push(borderLeftColor);
      return drawn;
    };
    const all = [panel, ...Array.from(panel.querySelectorAll('*'))].filter((element) => isShown(element) && !element.parentElement?.closest('svg'));
    const shadows = all.filter((element) => {
      const { boxShadow, textShadow, filter } = getComputedStyle(element);
      return casts(boxShadow) || textShadow !== 'none' || filter.includes('drop-shadow');
    });
    const coloured = all.filter((element) => paints(element).some((colour) => accent.has(colour)));
    const iconOf = (element: Element) => (element.matches('svg') ? /lucide-([a-z-]+)/.exec(element.getAttribute('class') ?? '')?.[1] : undefined);
    const labels = all.filter((element) => element.matches('h1, h2, h3, h4, label, button, option, dt, legend')).map((element) => (element as HTMLElement).innerText.trim());
    probe.remove();
    return { checked: all.length, shadows: shadows.map(nameOf), accents: coloured.map((element) => iconOf(element) ?? nameOf(element)), labels: labels.filter(Boolean) };
  });
}

/** Written in capitals, or with a capital inside a sentence. `names` are what people called things, and names of the product. */
export function notSentenceCase(labels: string[], names: string[]): string[] {
  const without = (label: string) => names.reduce((text, name) => text.replaceAll(name, ''), label);
  // What a skill needs is a list of labels, each with a capital of its own.
  const parts = (line: string) => line.split(line.startsWith('Needs: ') ? /[:,]\s+/ : /[.:!?]\s+/);
  const sentences = (label: string) => without(label).split(/\n+/).flatMap(parts);
  const isWrong = (sentence: string) => /^[^\p{Ll}]*\p{Lu}{5,}[^\p{Ll}]*$/u.test(sentence) || sentence.trim().split(/\s+/).slice(1).some((word) => /^\p{Lu}\p{Ll}/u.test(word));
  return labels.filter((label) => sentences(label).some(isWrong));
}
