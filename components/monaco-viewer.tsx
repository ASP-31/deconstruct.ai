'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import type * as Monaco from 'monaco-editor';
import { detectLanguageFromPath } from '@/utils/language';

const Editor = dynamic(() => import('@monaco-editor/react'), { ssr: false });

interface MonacoViewerProps {
  value: string;
  language?: string;
  path: string;
  highlightLines?: { startLine: number; endLine: number } | null;
  className?: string;
}

export function MonacoViewer({
  value,
  language,
  path,
  highlightLines,
  className,
}: MonacoViewerProps) {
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

  const resolvedLanguage = language ?? detectLanguageFromPath(path);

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
      glyphMargin: true,
      wordWrap: 'on',
      padding: { top: 16, bottom: 16 },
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
        <p className="p-8 text-muted">Loading…</p>
      ) : (
        <Editor
          height="100%"
          path={path}
          value={value}
          language={resolvedLanguage}
          theme="vs"
          onMount={handleMount}
          loading={<p className="p-8 text-muted">Loading…</p>}
          options={{ readOnly: true, domReadOnly: true }}
        />
      )}
    </div>
  );
}
