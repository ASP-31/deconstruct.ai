'use client';

import { memo, useCallback, useMemo, useState } from 'react';
import { cn } from '@/lib/utils';
import type { FileNode } from '@/utils/file-tree';

interface FileExplorerProps {
  tree: FileNode;
  activePath: string | null;
  onSelect: (node: FileNode) => void;
}

interface FlatRow {
  node: FileNode;
  depth: number;
  open: boolean;
}

export const FileExplorer = memo(function FileExplorer({ tree, activePath, onSelect }: FileExplorerProps) {
  const [toggled, setToggled] = useState<Set<string>>(() => new Set());
  const toggle = useCallback((path: string) => {
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);
  const isOpen = useCallback(
    (node: FileNode, depth: number) => (depth < 2) !== toggled.has(node.path),
    [toggled]
  );

  const rows = useMemo(() => {
    const out: FlatRow[] = [];
    const walk = (node: FileNode, depth: number) => {
      for (const child of node.children) {
        const open = child.isDirectory && isOpen(child, depth);
        out.push({ node: child, depth, open });
        if (open) walk(child, depth + 1);
      }
    };
    walk(tree, 0);
    return out;
  }, [tree, isOpen]);

  return (
    <div className="h-full overflow-y-auto px-6 py-8">
      {rows.map(({ node, depth, open }) => {
        const active = activePath === node.path;
        return (
          <button
            key={node.path}
            type="button"
            aria-expanded={node.isDirectory ? open : undefined}
            onClick={() => (node.isDirectory ? toggle(node.path) : onSelect(node))}
            style={{ paddingLeft: depth * 16 }}
            className={cn(
              'block w-full py-0.5 text-left text-base leading-snug transition-colors',
              node.isDirectory ? 'text-ink' : 'text-muted',
              active && 'text-accent'
            )}
          >
            {node.name}
            {node.isDirectory && (open ? ' −' : ' +')}
          </button>
        );
      })}
    </div>
  );
});
