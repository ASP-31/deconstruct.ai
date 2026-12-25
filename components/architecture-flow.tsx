'use client';

import { ArrowDown } from 'lucide-react';
import type { ArchitectureSlide } from '@/types/analysis';

export function ArchitectureFlow({ slides, onSelect }: {
  slides: ArchitectureSlide[];
  onSelect: (slide: ArchitectureSlide, index: number) => void;
}) {
  if (!slides.length) return null;
  return (
    <section className="mt-10 rounded-2xl border border-insetStrong bg-inset p-5 sm:p-7" aria-label="Architecture walkthrough">
      <div className="mb-5">
        <p className="text-caption font-semibold uppercase tracking-widest text-accent">Architecture</p>
        <h2 className="mt-2 text-heading font-semibold text-ink">Explore the flow</h2>
        <p className="mt-1 text-sm text-muted">Select a step to open its source lines. Connections follow the slide order.</p>
      </div>
      <ol className="mx-auto flex max-w-2xl flex-col">
        {slides.map((slide, index) => (
          <li key={slide.targetFile + ':' + index} className="flex min-w-0 flex-col">
            <button type="button" onClick={() => onSelect(slide, index)}
              className="group flex w-full items-start gap-3 rounded-xl border border-insetStrong bg-paper p-4 text-left transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-insetStrong font-mono text-xs text-accent">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="min-w-0">
                <span className="block break-words font-semibold text-ink group-hover:text-accent">{slide.title}</span>
                <span className="mt-1 block break-all font-mono text-xs text-muted">{slide.targetFile}</span>
                <span className="mt-2 block text-xs text-muted">Lines {slide.startLine}-{slide.endLine}</span>
              </span>
            </button>
            {index < slides.length - 1 && (
              <span aria-hidden="true" className="py-1 text-center text-accent"><ArrowDown className="mx-auto h-4 w-4" /></span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
