'use client';

import { useMemo, useState } from 'react';
import type { ExtractedFile } from '@/types/analysis';

function resolveImport(from: string, specifier: string, paths: Set<string>): string | undefined {
  if (!specifier.startsWith('.')) return undefined;
  const parts = from.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  const base = parts.join('/');
  return ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.json', '/index.ts', '/index.tsx', '/index.js']
    .map(ext => base + ext).find(path => paths.has(path));
}

export function DependencyExplorer({ files, onOpen }: {
  files: ExtractedFile[];
  onOpen: (path: string) => void;
}) {
  const edges = useMemo(() => {
    const paths = new Set(files.map(f => f.path));
    const result: Array<{ from: string; to: string }> = [];
    for (const file of files) {
      if (!/\.[cm]?[jt]sx?$/.test(file.path)) continue;
      const imports = /(?:\b(?:import|export)\s+(?:[^;\n]*?\s+from\s*)?|\b(?:require|import)\s*\(\s*)['"]([^'"]+)['"]/g;
      const seen = new Set<string>();
      for (const match of file.content.matchAll(imports)) {
        const target = resolveImport(file.path, match[1], paths);
        if (target && target !== file.path && !seen.has(target)) {
          seen.add(target);
          result.push({ from: file.path, to: target });
        }
      }
    }
    return result;
  }, [files]);
  const [selected, setSelected] = useState('');
  const nodes = useMemo(() => [...new Set(edges.flatMap(e => [e.from, e.to]))].sort(), [edges]);
  const current = nodes.includes(selected) ? selected : nodes[0];
  if (!nodes.length) return <p className="mt-8 text-sm text-muted">No supported relative JavaScript or TypeScript imports found.</p>;
  return (
    <section className="mt-10 rounded-2xl border border-insetStrong bg-inset p-5 sm:p-7">
      <p className="text-caption font-semibold uppercase tracking-widest text-accent">Dependencies</p>
      <h2 className="mt-2 text-heading font-semibold">Explore module connections</h2>
      <p className="mt-2 text-sm text-muted">Select a module to inspect its incoming and outgoing relative imports.</p>
      <div className="mt-5 grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="max-h-80 overflow-auto rounded-xl bg-paper p-2" aria-label="Modules">
          {nodes.map(path => (
            <button key={path} type="button" aria-pressed={current === path} onClick={() => setSelected(path)}
              className={'block w-full rounded-lg px-3 py-2 text-left font-mono text-xs break-all ' +
                (current === path ? 'bg-raised text-accent' : 'text-muted hover:bg-raised')}>
              {path}
            </button>
          ))}
        </div>
        <div className="min-w-0 rounded-xl bg-paper p-4">
          <p className="break-all font-mono text-sm text-ink">{current}</p>
          <button type="button" onClick={() => onOpen(current)} className="mt-2 text-sm text-accent">Open source</button>
          {(['Outgoing', 'Incoming'] as const).map(direction => {
            const related = edges.filter(e => direction === 'Outgoing' ? e.from === current : e.to === current);
            return <div key={direction} className="mt-5 border-t border-inset pt-3">
              <h3 className="text-sm font-semibold">{direction} ({related.length})</h3>
              {related.map(e => {
                const path = direction === 'Outgoing' ? e.to : e.from;
                return <button key={path} type="button" onClick={() => setSelected(path)}
                  className="mt-2 block w-full break-all text-left font-mono text-xs text-accent hover:underline">{path}</button>;
              })}
            </div>;
          })}
        </div>
      </div>
    </section>
  );
}
