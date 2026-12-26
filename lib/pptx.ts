import type PptxGenJS from 'pptxgenjs';
import type { Deck, DeckSlide } from '@/lib/deck';

const COLORS = {
  paper: 'F6F3EC',
  raised: 'EFEAE1',
  inset: 'E0D6C5',
  ink: '1C1A17',
  muted: '58534C',
  accent: '8A3C24',
};
const SERIF = 'Georgia';
const MONO = 'Consolas';
const SLIDE_W = 13.333;
const MARGIN = 0.72;
const CONTENT_W = SLIDE_W - MARGIN * 2;
const FOOTER_Y = 7.06;

type Pptx = InstanceType<typeof PptxGenJS>;
type PptxSlide = ReturnType<Pptx['addSlide']>;
type TextRun = PptxGenJS.TextProps;

function pad(value: number) {
  return String(value).padStart(2, '0');
}

function clip(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const sentenceEnd = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('.\n'),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? ')
  );
  if (sentenceEnd > max * 0.55) return cut.slice(0, sentenceEnd + 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max * 0.6 ? space : max).trimEnd()}…`;
}

function addFooter(slide: PptxSlide, left: string, page: number, total: number) {
  slide.addText(left, {
    x: MARGIN,
    y: FOOTER_Y,
    w: CONTENT_W - 1.4,
    h: 0.24,
    fontFace: MONO,
    fontSize: 8.5,
    color: COLORS.muted,
    margin: 0,
    valign: 'middle',
    fit: 'shrink',
  });
  slide.addText(`${pad(page)} / ${pad(total)}`, {
    x: SLIDE_W - MARGIN - 1.2,
    y: FOOTER_Y,
    w: 1.2,
    h: 0.24,
    fontFace: SERIF,
    fontSize: 9,
    color: COLORS.muted,
    align: 'right',
    margin: 0,
    valign: 'middle',
  });
}

function addCover(pptx: Pptx, deck: Deck, total: number) {
  const slide = pptx.addSlide();
  slide.background = { color: COLORS.paper };

  slide.addText(clip(deck.overview, 1100) || 'Codebase walkthrough', {
    x: MARGIN,
    y: 1.45,
    w: CONTENT_W,
    h: deck.entryPoints.length ? 3.95 : 4.6,
    fontFace: SERIF,
    fontSize: 27,
    color: COLORS.ink,
    valign: 'top',
    margin: 0,
    fit: 'shrink',
  });

  if (deck.entryPoints.length) {
    slide.addText('Entry points', {
      x: MARGIN,
      y: 5.78,
      w: CONTENT_W,
      h: 0.24,
      fontFace: SERIF,
      fontSize: 10.5,
      color: COLORS.muted,
      margin: 0,
    });
    slide.addText(deck.entryPoints.join('    ·    '), {
      x: MARGIN,
      y: 6.06,
      w: CONTENT_W,
      h: 0.55,
      fontFace: MONO,
      fontSize: 10,
      color: COLORS.ink,
      margin: 0,
      valign: 'top',
      fit: 'shrink',
    });
  }

  addFooter(slide, 'Deconstruct.ai', 1, total);
}

function addPassage(pptx: Pptx, page: DeckSlide, pageNumber: number, total: number) {
  const slide = pptx.addSlide();
  slide.background = { color: COLORS.paper };
  const hasCode = page.lines.length > 0;

  slide.addText(clip(page.title, 110) || 'Passage', {
    x: MARGIN,
    y: 0.62,
    w: CONTENT_W,
    h: 0.78,
    fontFace: SERIF,
    fontSize: 30,
    bold: true,
    color: COLORS.ink,
    margin: 0,
    valign: 'middle',
    fit: 'shrink',
  });

  slide.addText(clip(page.description, hasCode ? 620 : 1500), {
    x: MARGIN,
    y: 1.42,
    w: CONTENT_W,
    h: hasCode ? 1.18 : 4.7,
    fontFace: SERIF,
    fontSize: hasCode ? 14 : 18,
    color: COLORS.ink,
    margin: 0,
    valign: 'top',
    fit: 'shrink',
  });

  if (hasCode) {
    const boxY = 2.82;
    const boxH = 3.88;
    slide.addShape(pptx.ShapeType.rect, {
      x: MARGIN,
      y: boxY,
      w: CONTENT_W,
      h: boxH,
      fill: { color: COLORS.raised },
      line: { color: COLORS.inset, width: 0.75 },
    });
    slide.addShape(pptx.ShapeType.rect, {
      x: MARGIN,
      y: boxY,
      w: 0.055,
      h: boxH,
      fill: { color: COLORS.accent },
      line: { color: COLORS.accent, width: 0 },
    });

    const runs: TextRun[] = [];
    for (const line of page.lines) {
      runs.push({
        text: `${String(line.number).padStart(3, ' ')}  `,
        options: { fontFace: MONO, fontSize: 10, color: COLORS.muted, breakLine: !line.text },
      });
      if (line.text) {
        runs.push({
          text: line.text,
          options: { fontFace: MONO, fontSize: 10, color: COLORS.ink, breakLine: true },
        });
      }
    }
    if (page.omittedLines > 0) {
      runs.push({
        text: `… ${page.omittedLines} more lines`,
        options: { fontFace: MONO, fontSize: 9.5, color: COLORS.muted, italic: true },
      });
    }
    slide.addText(runs, {
      x: MARGIN + 0.3,
      y: boxY + 0.2,
      w: CONTENT_W - 0.55,
      h: boxH - 0.36,
      margin: 0,
      valign: 'top',
      fit: 'shrink',
    });
  }

  slide.addNotes(clip(page.description, 3000));
  addFooter(
    slide,
    page.path ? `${page.path}  ·  lines ${page.startLine}–${page.endLine}` : 'Deconstruct.ai',
    pageNumber,
    total
  );
}

export async function exportDeckPptx(deck: Deck): Promise<void> {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const pptx = new PptxGenJS();
  const total = deck.slides.length + 1;

  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Deconstruct.ai';
  pptx.company = 'Deconstruct.ai';
  pptx.subject = 'Codebase walkthrough';
  pptx.title = 'Codebase walkthrough';

  addCover(pptx, deck, total);
  deck.slides.forEach((slide, index) => addPassage(pptx, slide, index + 2, total));

  const blob = (await pptx.write({ outputType: 'blob' })) as Blob;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'codebase-walkthrough.pptx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
