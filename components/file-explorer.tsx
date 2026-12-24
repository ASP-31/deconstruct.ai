'use client';

import { memo, useCallback, useMemo, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'framer-motion';
import { ChevronDown, ChevronRight, File, Folder, FolderOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { FileNode } from '@/utils/file-tree';
import { ScrollArea } from '@/components/ui/scroll-area';

interface FileExplorerProps {
  tree: FileNode;
  activePath: string | null;
  onSelect: (node: FileNode) => void;
}

export const FileExplorer = memo(function FileExplorer({ tree, activePath, onSelect }: FileExplorerProps) {
  // Directories at depth < 2 start open; toggling flips the default for that path.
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
  const flatRows = useMemo(() => flattenVisible(tree, isOpen), [tree, isOpen]);

  if (flatRows.length > 220) {
    return (
      <VirtualFileList
        rows={flatRows}
        activePath={activePath}
        onSelect={onSelect}
        onToggle={toggle}
      />
    );
  }

  return (
    <ScrollArea className="h-full">
      <div className="p-2 text-sm">
        {tree.children.length === 0 && <p className="px-2 py-4 text-xs text-muted-foreground">No files.</p>}
        {tree.children.map((child) => (
          <TreeNode
            key={child.path}
            node={child}
            depth={0}
            activePath={activePath}
            onSelect={onSelect}
            isOpen={isOpen}
            onToggle={toggle}
          />
        ))}
      </div>
    </ScrollArea>
  );
});

interface FlatRow {
  node: FileNode;
  depth: number;
  open: boolean;
}

function flattenVisible(root: FileNode, isOpen: (node: FileNode, depth: number) => boolean): FlatRow[] {
  const rows: FlatRow[] = [];
  const walk = (node: FileNode, depth: number) => {
    for (const child of node.children) {
      const open = child.isDirectory && isOpen(child, depth);
      rows.push({ node: child, depth, open });
      if (open) walk(child, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

function VirtualFileList({
  rows,
  activePath,
  onSelect,
  onToggle,
}: {
  rows: FlatRow[];
  activePath: string | null;
  onSelect: (n: FileNode) => void;
  onToggle: (path: string) => void;
}) {
  const parentRef = useMemo(() => ({ current: null as HTMLDivElement | null }), []);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 12,
  });

  return (
    <div ref={(el) => { parentRef.current = el; }} className="h-full overflow-auto p-2">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((vi) => {
          const row = rows[vi.index];
          const isActive = activePath === row.node.path;
          return (
            <div
              key={vi.key}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: vi.size, transform: `translateY(${vi.start}px)` }}
            >
              <button
                type="button"
                onClick={() => (row.node.isDirectory ? onToggle(row.node.path) : onSelect(row.node))}
                aria-expanded={row.node.isDirectory ? row.open : undefined}
                className={cn('flex w-full items-center gap-1 rounded px-1.5 py-1 text-left text-sm hover:bg-white/5', isActive && 'bg-white/10 text-foreground')}
                style={{ paddingLeft: row.depth * 12 + 8 }}
              >
                {row.node.isDirectory &&
                  (row.open ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ))}
                {row.node.isDirectory ? (
                  row.open ? (
                    <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" />
                  ) : (
                    <Folder className="h-4 w-4 shrink-0 text-sky-400/80" />
                  )
                ) : (
                  <File className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
                <span className="truncate">{row.node.name}</span>
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const TreeNode = memo(function TreeNode({
  node,
  depth,
  activePath,
  onSelect,
  isOpen,
  onToggle,
}: {
  node: FileNode;
  depth: number;
  activePath: string | null;
  onSelect: (node: FileNode) => void;
  isOpen: (node: FileNode, depth: number) => boolean;
  onToggle: (path: string) => void;
}) {
  const isActive = activePath === node.path;

  if (node.isDirectory) {
    const open = isOpen(node, depth);
    return (
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.15 }}>
        <button
          type="button"
          onClick={() => onToggle(node.path)}
          aria-expanded={open}
          className={cn('flex w-full items-center gap-1 rounded px-1.5 py-1 text-left hover:bg-white/5', isActive && 'bg-white/10')}
          style={{ paddingLeft: depth * 12 + 4 }}
        >
          {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
          {open ? <FolderOpen className="h-4 w-4 shrink-0 text-sky-400" /> : <Folder className="h-4 w-4 shrink-0 text-sky-400/80" />}
          <span className="truncate">{node.name}</span>
        </button>
        {open && (
          <div>
            {node.children.map((child) => (
              <TreeNode
                key={child.path}
                node={child}
                depth={depth + 1}
                activePath={activePath}
                onSelect={onSelect}
                isOpen={isOpen}
                onToggle={onToggle}
              />
            ))}
          </div>
        )}
      </motion.div>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={() => onSelect(node)}
      whileHover={{ scale: 1.01 }}
      transition={{ duration: 0.12 }}
      className={cn('flex w-full items-center gap-1 rounded px-1.5 py-1 text-left hover:bg-white/5', isActive && 'bg-white/10 text-foreground')}
      style={{ paddingLeft: depth * 12 + 20 }}
    >
      <File className="h-4 w-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{node.name}</span>
    </motion.button>
  );
});
