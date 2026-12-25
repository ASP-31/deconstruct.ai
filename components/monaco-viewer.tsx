'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import type * as Monaco from 'monaco-editor';
import { useTheme } from '@/components/theme-provider';
import { detectLanguageFromPath } from '@/utils/language';

const Editor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

const PAPER_THEME: Monaco.editor.IStandaloneThemeData = {
  base: 'vs',
  inherit: true,
  rules: [
    { token: '', foreground: '1c1a17' },
    { token: 'comment', foreground: '6e685f', fontStyle: 'italic' },
    { token: 'keyword', foreground: '8a3c24' },
    { token: 'string', foreground: '4b6140' },
    { token: 'number', foreground: '8a3c24' },
    { token: 'type', foreground: '3f4d63' },
    { token: 'delimiter', foreground: '58534c' },
  ],
  colors: {
    'editor.background': '#f6f3ec',
    'editor.foreground': '#1c1a17',
    'editorLineNumber.foreground': '#6e685f',
    'editorLineNumber.activeForeground': '#8a3c24',
    'editor.selectionBackground': '#e0d6c5',
    'editor.inactiveSelectionBackground': '#efeae1',
    'editor.lineHighlightBackground': '#efeae1',
    'editorCursor.foreground': '#8a3c24',
    'editorIndentGuide.background1': '#e0d6c5',
    'scrollbarSlider.background': '#e0d6c580',
    'scrollbarSlider.hoverBackground': '#d4c6b0',
  },
};

interface MonacoViewerProps {
  value: string;
  language?: string;
  path: string;
  highlightLines?: { startLine: number; endLine: number } | null;
  className?: string;
}

const SKELETON_WIDTHS = ['w-2/5', 'w-3/4', 'w-1/2', 'w-5/6', 'w-2/3', 'w-1/3', 'w-4/5', 'w-3/5'];

function CodeSkeleton() {
  return (
    <div className="h-full w-full bg-paper p-8" aria-label="Loading code" role="status">
      <div className="space-y-3.5">
        {SKELETON_WIDTHS.map((width, index) => (
          <div key={index} className="flex items-center gap-5">
            <span className="h-3.5 w-6 shrink-0 bg-inset/70" />
            <span className={`h-3.5 ${width} animate-pulse bg-inset/80`} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MonacoViewer({
  value,
  language,
  path,
  highlightLines,
  className,
}: MonacoViewerProps) {
  const theme = useTheme();
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('./monaco-setup')
      .then(() => {
        if (!cancelled) setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleMount = (editor: Monaco.editor.IStandaloneCodeEditor, monaco: typeof Monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    setMounted(true);
    editor.updateOptions({
      readOnly: true,
      fontSize: 14,
      fontFamily: 'Consolas, Menlo, monospace',
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderLineHighlight: 'none',
      lineNumbers: 'on',
      lineNumbersMinChars: 3,
      lineDecorationsWidth: 12,
      glyphMargin: true,
      wordWrap: 'on',
      padding: { top: 20, bottom: 20 },
      automaticLayout: true,
      contextmenu: false,
      occurrencesHighlight: 'off',
      selectionHighlight: false,
      renderWhitespace: 'none',
      scrollbar: { vertical: 'auto', horizontal: 'auto', useShadows: false },
    });
  };

  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;

    const safeStart = Math.max(1, highlightLines?.startLine ?? 1);
    const safeEnd = Math.max(safeStart, highlightLines?.endLine ?? safeStart);

    decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
      {
        range: new monaco.Range(safeStart, 1, safeEnd, 1),
        options: {
          isWholeLine: true,
          className: 'deconstruct-highlight-line',
          marginClassName: 'deconstruct-highlight-margin',
        },
      },
    ]);

    if (highlightLines) {
      editor.revealLineInCenterIfOutsideViewport(safeStart);
    }
  }, [mounted, highlightLines, value, path]);

  return (
    <div className={`h-full w-full overflow-hidden ${className ?? ''}`}>
      {!ready ? (
        <CodeSkeleton />
      ) : (
        <Editor
          height="100%"
          path={path}
          value={value}
          language={language ?? detectLanguageFromPath(path)}
          theme={theme === 'dark' ? 'vs-dark' : 'deconstruct-paper'}
          beforeMount={(monaco) => monaco.editor.defineTheme('deconstruct-paper', PAPER_THEME)}
          onMount={handleMount}
          loading={<CodeSkeleton />}
          options={{ readOnly: true, domReadOnly: true }}
        />
      )}
    </div>
  );
}
