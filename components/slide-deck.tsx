'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { buildDeck, type Deck, type DeckSlide } from '@/lib/deck';
import { cn } from '@/lib/utils';
import type { ArchitectureBlueprint, ExtractedFile } from '@/types/analysis';

interface SlideDeckProps {
  open: boolean;
  onClose: () => void;
  blueprint: ArchitectureBlueprint;
  files: ExtractedFile[];
}

function pad(value: number) {
  return String(value).padStart(2, '0');
}

export function SlideDeck({ open, onClose, blueprint, files }: SlideDeckProps) {
  const [index, setIndex] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const deck = useMemo(
    () => (open ? buildDeck(blueprint, files) : null),
    [open, blueprint, files]
  );
  const total = deck ? deck.slides.length + 1 : 1;
  const last = total - 1;

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setExportError(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        setIndex((current) => Math.min(total - 1, current + 1));
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        setIndex((current) => Math.max(0, current - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, total]);

  const handleDownload = async () => {
    if (!deck || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const { exportDeckPptx } = await import('@/lib/pptx');
      await exportDeckPptx(deck);
    } catch {
      setExportError('The deck could not be saved. Try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={contentRef}
          tabIndex={-1}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            contentRef.current?.focus();
          }}
          className="fixed inset-0 z-50 flex flex-col bg-paper text-ink outline-none"
        >
          <DialogPrimitive.Title className="sr-only">
            {deck && index > 0 ? deck.slides[index - 1]?.title : 'Slides'}
          </DialogPrimitive.Title>

          <header className="flex shrink-0 items-baseline justify-between gap-6 px-6 py-5 sm:px-10 sm:py-6">
            <p className="font-mono text-caption text-muted">
              {pad(index + 1)} / {pad(total)}
            </p>
            <div className="flex items-baseline gap-6 text-base font-medium sm:gap-8">
              <button
                type="button"
                onClick={handleDownload}
                disabled={exporting || !deck}
                className="text-accent transition-colors hover:text-ink disabled:opacity-55"
              >
                {exporting ? 'Preparing…' : 'Download .pptx'}
              </button>
              <DialogPrimitive.Close className="text-muted transition-colors hover:text-accent">
                Close
              </DialogPrimitive.Close>
            </div>
          </header>

          {exportError && (
            <p role="alert" className="px-6 pb-2 text-sm text-danger sm:px-10">
              {exportError}
            </p>
          )}

          {deck && (
            <>
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto px-5 py-2 sm:px-10">
                <div className="w-full max-w-[1120px] bg-raised p-7 sm:p-10 lg:h-[min(70vh,630px)] lg:p-12">
                  {index === 0 ? (
                    <CoverSlide deck={deck} />
                  ) : (
                    <PassageSlide slide={deck.slides[index - 1]} />
                  )}
                </div>
              </div>

              <footer className="flex shrink-0 items-baseline justify-end gap-8 px-6 py-5 text-base font-medium sm:px-10 sm:py-6">
                <button
                  type="button"
                  onClick={() => setIndex((current) => Math.max(0, current - 1))}
                  disabled={index === 0}
                  className="text-ink transition-colors hover:text-accent disabled:opacity-35 disabled:hover:text-ink"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (index === last) onClose();
                    else setIndex((current) => Math.min(last, current + 1));
                  }}
                  className="text-accent transition-colors hover:text-ink"
                >
                  {index === last ? 'Done' : 'Next'}
                </button>
              </footer>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function CoverSlide({ deck }: { deck: Deck }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 items-center">
        <p className="max-h-full overflow-y-auto whitespace-pre-wrap pr-2 text-2xl font-normal leading-snug tracking-tight sm:text-3xl lg:text-[2.1rem] lg:leading-[1.35]">
          {deck.overview}
        </p>
      </div>
      {deck.entryPoints.length > 0 && (
        <div className="mt-8 shrink-0">
          <p className="text-base text-muted">Entry points</p>
          <p className="mt-2 flex flex-wrap gap-x-6 gap-y-1 font-mono text-caption text-ink">
            {deck.entryPoints.map((entry) => (
              <span key={entry} className="break-all">
                {entry}
              </span>
            ))}
          </p>
        </div>
      )}
    </div>
  );
}

function PassageSlide({ slide }: { slide: DeckSlide }) {
  const hasCode = slide.lines.length > 0;
  return (
    <div
      className={cn(
        'flex h-full min-h-0 flex-col gap-7 lg:flex-row lg:gap-10',
        !hasCode && 'max-w-[68ch]'
      )}
    >
      <div className="flex min-w-0 flex-col lg:w-[42%] lg:shrink-0">
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          <h2 className="whitespace-pre-wrap text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
            {slide.title}
          </h2>
          <p className="mt-4 whitespace-pre-wrap break-words text-base leading-relaxed text-ink/90 sm:text-lg">
            {slide.description}
          </p>
        </div>
        {slide.path && (
          <p className="mt-6 shrink-0 font-mono text-caption text-muted">
            <span className="break-all text-ink">{slide.path}</span>
            <span> · lines {slide.startLine}–{slide.endLine}</span>
          </p>
        )}
      </div>

      {hasCode && (
        <div className="min-h-0 min-w-0 overflow-auto border-l-2 border-accent bg-inset p-5 font-mono text-[13px] leading-6 sm:p-6 lg:flex-1">
          {slide.lines.map((line) => (
            <div key={line.number} className="flex">
              <span className="w-8 shrink-0 select-none pr-4 text-right text-subtle">
                {line.number}
              </span>
              <span className="whitespace-pre text-ink">{line.text || '\u00a0'}</span>
            </div>
          ))}
          {slide.omittedLines > 0 && (
            <p className="mt-3 pl-12 text-caption text-muted">+{slide.omittedLines} more lines</p>
          )}
        </div>
      )}
    </div>
  );
}
