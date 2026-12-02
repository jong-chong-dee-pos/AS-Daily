import { saveFile } from './save';

/**
 * File name for a chart picture: the title's Latin letters and digits only
 * (some browsers drop a download name that has Thai letters and save it as "download").
 */
export const chartFileName = (title: string) => {
  const ascii = title.normalize('NFKD').replace(/[^A-Za-z0-9.&+-]+/g, '_').replace(/^_+|_+$/g, '').replace(/_+/g, '_');
  return `${ascii || 'chart'}.png`;
};

/**
 * Saves one chart card (title, subtitle, legend and chart) as a sharp PNG on white.
 * The download button and the hover tooltip are left out of the picture.
 */
export async function downloadChart(fig: HTMLElement, title: string) {
  const { default: html2canvas } = await import('html2canvas');
  const font = getComputedStyle(fig).fontFamily;
  const canvas = await html2canvas(fig, {
    scale: 3, backgroundColor: '#ffffff', logging: false,
    ignoreElements: (el) => el.classList.contains('chart-dl') || el.classList.contains('recharts-tooltip-wrapper'),
    onclone: (doc, el) => {
      // Picture look: plain white card, no shadow or hover state; SVG text keeps the page font.
      el.style.boxShadow = 'none'; el.style.background = '#ffffff'; el.style.cursor = 'default';
      el.querySelectorAll('svg').forEach((s) => { s.style.fontFamily = font; });
      el.querySelectorAll<SVGTextElement>('svg text').forEach((t) => { if (!t.getAttribute('font-family')) t.setAttribute('font-family', font); });
      doc.body.style.background = '#ffffff';
    },
  });
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
  await saveFile(blob, chartFileName(title));
}
