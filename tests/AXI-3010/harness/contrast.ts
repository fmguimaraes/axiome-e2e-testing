import type { Locator } from '@playwright/test';

export interface Contrast { checked: number; low: string[] }

/** Every visible text of `root` whose colour is too close to what is behind it (WCAG 2.1 AA, 1.4.3). */
export function lowContrast(root: Locator): Promise<Contrast> {
  return root.evaluate((panel) => {
    type Colour = [number, number, number, number];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const pen = canvas.getContext('2d', { willReadFrequently: true })!;
    // Drawn, so that any way of writing a colour is read.
    const read = (css: string): Colour => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = css;
      pen.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const over = ([r, g, b, a]: Colour, below: Colour): Colour => [r, g, b].map((each, at) => each * a + below[at] * (1 - a)).concat(1) as Colour;
    const behind = (element: Element | null): Colour => {
      if (!element) return [255, 255, 255, 1];
      const own = read(getComputedStyle(element).backgroundColor);
      return own[3] === 1 ? own : over(own, behind(element.parentElement));
    };
    const light = (colour: Colour) => {
      const [r, g, b] = colour.slice(0, 3).map((each) => each / 255).map((each) => (each <= 0.04045 ? each / 12.92 : ((each + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const isFaded = (element: Element) => element.closest('[disabled], [aria-disabled="true"]') !== null;
    const texts = Array.from(panel.querySelectorAll('*')).filter((element) => {
      const holdsText = Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      const { width, height } = element.getBoundingClientRect();
      return holdsText && width > 1 && height > 1 && getComputedStyle(element).visibility === 'visible' && !isFaded(element);
    });
    const low = texts.flatMap((element) => {
      const style = getComputedStyle(element);
      const back = behind(element);
      const [one, two] = [light(over(read(style.color), back)), light(back)].sort((a, b) => b - a);
      const ratio = (one + 0.05) / (two + 0.05);
      const size = parseFloat(style.fontSize);
      const needed = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      return ratio < needed ? [`${ratio.toFixed(2)} “${element.textContent!.trim().slice(0, 40)}”`] : [];
    });
    return { checked: texts.length, low };
  });
}
