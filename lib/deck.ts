import type { ArchitectureBlueprint, ExtractedFile } from '@/types/analysis';

export const MAX_SLIDE_LINES = 16;
export const MAX_SLIDE_LINE_LENGTH = 120;

export interface DeckLine {
  number: number;
  text: string;
}

export interface DeckSlide {
  title: string;
  description: string;
  path: string;
  startLine: number;
  endLine: number;
  lines: DeckLine[];
  omittedLines: number;
}

export interface Deck {
  overview: string;
  entryPoints: string[];
  slides: DeckSlide[];
}

export function resolveDeckFile(files: ExtractedFile[], targetFile: string): ExtractedFile | null {
  const target = targetFile.trim();
  if (!target) return null;
  const exact = files.find((file) => file.path === target);
  if (exact) return exact;
  const lowered = target.toLowerCase();
  const base = lowered.split('/').pop() ?? '';
  return (
    files.find((file) => file.path.toLowerCase() === lowered) ??
    files.find((file) => {
      const path = file.path.toLowerCase();
      return path === base || path.endsWith(`/${base}`);
    }) ??
    null
  );
}

function excerptLines(content: string, startLine: number, endLine: number) {
  const source = content.split(/\r?\n/);
  const start = Math.max(1, Math.floor(startLine) || 1);
  const requestedEnd = Math.max(start, Math.floor(endLine) || start);
  const availableEnd = Math.min(requestedEnd, source.length);
  const lines: DeckLine[] = [];

  for (let line = start; line <= availableEnd && lines.length < MAX_SLIDE_LINES; line += 1) {
    const raw = (source[line - 1] ?? '').replace(/\t/g, '  ');
    const text =
      raw.length > MAX_SLIDE_LINE_LENGTH ? `${raw.slice(0, MAX_SLIDE_LINE_LENGTH - 1)}…` : raw;
    lines.push({ number: line, text });
  }

  const availableCount = availableEnd >= start ? availableEnd - start + 1 : 0;
  return { lines, omittedLines: Math.max(0, availableCount - lines.length) };
}

export function buildDeck(blueprint: ArchitectureBlueprint, files: ExtractedFile[]): Deck {
  return {
    overview: blueprint.projectOverview,
    entryPoints: blueprint.entryPoints,
    slides: blueprint.slides.map((slide) => {
      const startLine = Math.max(1, Math.floor(Number(slide.startLine)) || 1);
      const endLine = Math.max(startLine, Math.floor(Number(slide.endLine)) || startLine);
      const file = resolveDeckFile(files, slide.targetFile);
      const excerpt = file
        ? excerptLines(file.content, startLine, endLine)
        : { lines: [], omittedLines: 0 };
      return {
        title: slide.title,
        description: slide.description,
        path: slide.targetFile,
        startLine,
        endLine,
        ...excerpt,
      };
    }),
  };
}
