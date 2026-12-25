'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { FileExplorer } from '@/components/file-explorer';
import { MonacoViewer } from '@/components/monaco-viewer';
import { ImportForms } from '@/components/import-forms';
import { CommandPalette, type Destination } from '@/components/command-palette';
import { buildFileTree, type FileNode } from '@/utils/file-tree';
import { detectLanguageFromPath } from '@/utils/language';
import { sanitizeMultiline, sanitizeFilePath } from '@/utils/sanitize';
import { cn } from '@/lib/utils';
import { loadAnalysis, clearAnalysis } from '@/lib/analysis-cache';
import type {
  AnalysisResult,
  ArchitectureBlueprint,
  ArchitectureQuiz,
  ArchitectureSlide,
  ExtractedFile,
} from '@/types/analysis';

interface ResolvedFile extends ExtractedFile {
  language: string;
}

function isAnalysisResult(value: unknown): value is AnalysisResult {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  const blueprint = candidate.blueprint as ArchitectureBlueprint | undefined;
  const files = candidate.extractedFiles;
  if (!blueprint) return false;
  if (typeof blueprint.projectOverview !== 'string') return false;
  if (!Array.isArray(blueprint.entryPoints)) return false;
  if (!Array.isArray(blueprint.slides)) return false;
  if (!Array.isArray(blueprint.quizzes)) return false;
  if (!Array.isArray(files)) return false;
  return files.every(
    (file) =>
      file &&
      typeof file === 'object' &&
      typeof (file as ExtractedFile).path === 'string' &&
      typeof (file as ExtractedFile).content === 'string'
  );
}

function sanitizeBlueprint(blueprint: ArchitectureBlueprint): ArchitectureBlueprint {
  return {
    projectOverview: sanitizeMultiline(blueprint.projectOverview, 12_000),
    entryPoints: blueprint.entryPoints
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => sanitizeFilePath(entry, 256))
      .filter(Boolean),
    slides: blueprint.slides
      .filter((slide): slide is ArchitectureSlide => !!slide && typeof slide === 'object')
      .map((slide) => ({
        title: sanitizeMultiline(slide.title ?? '', 200),
        description: sanitizeMultiline(slide.description ?? '', 4000),
        targetFile: sanitizeFilePath(slide.targetFile ?? ''),
        startLine: Math.max(1, Math.min(Number(slide.startLine) || 1, 1_000_000)),
        endLine: Math.max(1, Math.min(Number(slide.endLine) || 1, 1_000_000)),
      })),
    quizzes: blueprint.quizzes
      .filter((quiz): quiz is ArchitectureQuiz => !!quiz && typeof quiz === 'object')
      .map((quiz) => ({
        question: sanitizeMultiline(quiz.question ?? '', 1000),
        options: (Array.isArray(quiz.options) ? quiz.options : [])
          .map((option) => sanitizeMultiline(String(option ?? ''), 500))
          .filter(Boolean),
        correctAnswerIndex: Math.max(0, Math.floor(Number(quiz.correctAnswerIndex) || 0)),
        explanation: sanitizeMultiline(quiz.explanation ?? '', 2000),
      })),
  };
}

export function Workspace() {
  const [data, setData] = useState<AnalysisResult | null>(null);
  const [activeFile, setActiveFile] = useState<ResolvedFile | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [activeHighlight, setActiveHighlight] = useState<{
    startLine: number;
    endLine: number;
  } | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showFiles, setShowFiles] = useState(false);
  const overviewRef = useRef<HTMLDivElement | null>(null);
  const questionsRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const stored = loadAnalysis();
    if (!stored || !isAnalysisResult(stored)) {
      clearAnalysis();
      return;
    }
    setData({
      blueprint: sanitizeBlueprint(stored.blueprint),
      extractedFiles: stored.extractedFiles,
    });
    const first =
      stored.extractedFiles.find(
        (file) => file.path === stored.blueprint.slides[0]?.targetFile
      ) ?? stored.extractedFiles[0];
    if (first) {
      setActiveFile({ ...first, language: detectLanguageFromPath(first.path) });
    }
  }, []);

  const tree = useMemo(() => {
    if (!data) return null;
    return buildFileTree(data.extractedFiles);
  }, [data]);

  const resolvedFiles = useMemo<ResolvedFile[] | null>(() => {
    if (!data) return null;
    return data.extractedFiles.map((file) => ({
      ...file,
      language: detectLanguageFromPath(file.path),
    }));
  }, [data]);

  const fileByPath = useMemo(() => {
    const map = new Map<string, ResolvedFile>();
    resolvedFiles?.forEach((file) => map.set(file.path, file));
    return map;
  }, [resolvedFiles]);

  const findFileForSlide = useCallback(
    (slide: ArchitectureSlide): ResolvedFile | null => {
      if (!resolvedFiles) return null;
      const exact = fileByPath.get(slide.targetFile);
      if (exact) return exact;
      const lowered = slide.targetFile.toLowerCase();
      return (
        resolvedFiles.find((file) => file.path.toLowerCase() === lowered) ??
        resolvedFiles.find((file) =>
          file.path.toLowerCase().endsWith(lowered.split('/').pop() ?? '')
        ) ??
        null
      );
    },
    [fileByPath, resolvedFiles]
  );

  const openCode = useCallback((file: ResolvedFile | null, highlight: { startLine: number; endLine: number } | null) => {
    setActiveFile(file);
    setActiveHighlight(highlight);
    setShowFiles(false);
    setDrawerOpen(true);
  }, []);

  const handleSelectNode = useCallback((node: FileNode) => {
    if (node.isDirectory || !node.file) return;
    openCode({ ...node.file, language: detectLanguageFromPath(node.file.path) }, null);
  }, [openCode]);

  const handleJumpToSlide = useCallback(
    (slide: ArchitectureSlide, index: number) => {
      setActiveSlideIndex(index);
      const file = findFileForSlide(slide);
      openCode(file, file ? { startLine: slide.startLine, endLine: slide.endLine } : null);
    },
    [findFileForSlide, openCode]
  );

  const handleJump = useCallback((destination: Destination) => {
    setDrawerOpen(false);
    const target = destination === 'overview' ? overviewRef.current : questionsRef.current;
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === 'Escape' && drawerOpen && !cmdOpen) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, cmdOpen]);

  const slides = useMemo(() => data?.blueprint.slides ?? [], [data]);

  useEffect(() => {
    if (!data || cmdOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], .monaco-editor, [role="dialog"]'
        )
      ) {
        return;
      }
      const next = activeSlideIndex + (e.key === 'ArrowRight' ? 1 : -1);
      if (next < 0 || next >= slides.length) return;
      e.preventDefault();
      const slide = slides[next];
      const file = findFileForSlide(slide);
      setActiveSlideIndex(next);
      slideRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (drawerOpen) openCode(file, file ? { startLine: slide.startLine, endLine: slide.endLine } : null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, cmdOpen, activeSlideIndex, slides, findFileForSlide, drawerOpen, openCode]);

  const chrome = (
    <header className="mx-auto flex max-w-5xl items-baseline justify-between px-8 py-10 sm:px-14">
      <Link href="/" className="text-lg transition-colors hover:text-accent">
        Deconstruct.ai
      </Link>
      {data && (
        <nav className="flex items-baseline gap-8 text-base">
          <button
            type="button"
            onClick={() => {
              setShowFiles(true);
              setDrawerOpen(true);
            }}
            className="text-muted transition-colors hover:text-accent"
          >
            Files
          </button>
          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="text-muted transition-colors hover:text-accent"
          >
            Search
          </button>
        </nav>
      )}
    </header>
  );

  if (!data) {
    return (
      <div className="min-h-screen bg-paper text-ink">
        {chrome}
        <main className="mx-auto max-w-[68ch] px-8 pb-40 pt-24 sm:px-14">
          <p className="text-xl text-muted">No analysis loaded.</p>
          <div className="mt-16 max-w-lg">
            <ImportForms />
          </div>
        </main>
      </div>
    );
  }

  const { blueprint, extractedFiles } = data;

  return (
    <div className="min-h-screen bg-paper text-ink">
      {chrome}

      <main className="mx-auto max-w-[68ch] px-8 pb-28 pt-12 sm:px-14">
        <div ref={overviewRef} className="scroll-mt-16">
          <p className="whitespace-pre-wrap break-words text-xl leading-relaxed sm:text-2xl">
            {blueprint.projectOverview}
          </p>
          {blueprint.entryPoints.length > 0 && (
            <ul className="mt-10 space-y-1 text-base text-muted">
              {blueprint.entryPoints.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="mt-24 space-y-24">
          {blueprint.slides.map((slide, index) => {
            const safeTitle = sanitizeMultiline(slide.title, 200);
            const safeDescription = sanitizeMultiline(slide.description, 4000);
            const safePath = sanitizeFilePath(slide.targetFile);
            return (
              <section
                key={`${slide.targetFile}-${index}`}
                ref={(el) => { slideRefs.current[index] = el; }}
              >
                <h2 className="text-3xl font-normal leading-snug tracking-tight">
                  {safeTitle}
                </h2>
                <p className="mt-5 whitespace-pre-wrap break-words text-lg leading-relaxed text-ink/90">
                  {safeDescription}
                </p>
                {safePath && (
                  <button
                    type="button"
                    onClick={() => handleJumpToSlide(slide, index)}
                    className={cn(
                      'mt-6 text-base transition-colors hover:text-accent',
                      index === activeSlideIndex ? 'text-accent' : 'text-muted'
                    )}
                  >
                    {safePath}, lines {slide.startLine}–{slide.endLine}
                  </button>
                )}
              </section>
            );
          })}
        </div>

        <div ref={questionsRef} className="mt-28 scroll-mt-16 space-y-20">
          {blueprint.quizzes.map((quiz, index) => (
            <Quiz key={`quiz-${index}`} quiz={quiz} />
          ))}
        </div>
      </main>

      {drawerOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-ink/20"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[min(56vw,760px)] flex-col bg-paper">
            <div className="flex items-baseline justify-between px-8 py-8 text-base">
              <div className="flex items-baseline gap-8">
                <button
                  type="button"
                  onClick={() => setShowFiles(false)}
                  className={cn(
                    'transition-colors hover:text-accent',
                    !showFiles ? 'text-accent' : 'text-muted'
                  )}
                >
                  Code
                </button>
                <button
                  type="button"
                  onClick={() => setShowFiles(true)}
                  className={cn(
                    'transition-colors hover:text-accent',
                    showFiles ? 'text-accent' : 'text-muted'
                  )}
                >
                  Files
                </button>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="text-muted transition-colors hover:text-accent"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1">
              {showFiles ? (
                tree && (
                  <FileExplorer
                    tree={tree}
                    activePath={activeFile?.path ?? null}
                    onSelect={handleSelectNode}
                  />
                )
              ) : activeFile ? (
                <MonacoViewer
                  value={activeFile.content}
                  language={activeFile.language}
                  path={activeFile.path}
                  highlightLines={activeHighlight}
                />
              ) : (
                <p className="p-8 text-muted">No file selected.</p>
              )}
            </div>
            {!showFiles && activeFile && (
              <p className="truncate px-8 py-6 text-sm text-muted">
                {sanitizeFilePath(activeFile.path)}
                {activeHighlight &&
                  `, lines ${activeHighlight.startLine}–${activeHighlight.endLine}`}
              </p>
            )}
          </aside>
        </>
      )}

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        files={extractedFiles}
        slides={slides}
        onSelectFile={(f) => openCode({ ...f, language: detectLanguageFromPath(f.path) }, null)}
        onSelectSlide={handleJumpToSlide}
        onJump={handleJump}
      />
    </div>
  );
}

function Quiz({ quiz }: { quiz: ArchitectureQuiz }) {
  const [selected, setSelected] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);

  const safeQuestion = sanitizeMultiline(quiz.question, 1000);
  const safeExplanation = sanitizeMultiline(quiz.explanation, 2000);
  const options = (Array.isArray(quiz.options) ? quiz.options : []).map((o) =>
    sanitizeMultiline(String(o ?? ''), 500)
  );
  const correctIndex =
    Number.isInteger(quiz.correctAnswerIndex) &&
    quiz.correctAnswerIndex >= 0 &&
    quiz.correctAnswerIndex < options.length
      ? quiz.correctAnswerIndex
      : 0;

  return (
    <div className="space-y-6">
      <p className="text-2xl font-normal leading-snug">{safeQuestion}</p>
      <div className="space-y-2">
        {options.map((option, index) => {
          const isCorrect = revealed && index === correctIndex;
          const isWrong = revealed && selected === index && index !== correctIndex;
          return (
            <button
              key={index}
              type="button"
              disabled={revealed}
              onClick={() => setSelected(index)}
              className={cn(
                'block w-full text-left text-lg leading-relaxed transition-colors',
                !revealed && selected === index && 'text-accent',
                !revealed && selected !== index && 'text-muted hover:text-ink',
                isCorrect && 'text-accent',
                isWrong && 'text-faint'
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
      {revealed && safeExplanation && (
        <p className="text-base leading-relaxed text-muted">{safeExplanation}</p>
      )}
      <button
        type="button"
        disabled={selected === null && !revealed}
        onClick={() => {
          if (revealed) {
            setSelected(null);
            setRevealed(false);
          } else {
            setRevealed(true);
          }
        }}
        className="bg-ink px-4 py-1.5 text-base text-paper transition-colors hover:bg-accent disabled:opacity-55"
      >
        {revealed ? 'Try again' : 'Check answer'}
      </button>
    </div>
  );
}
