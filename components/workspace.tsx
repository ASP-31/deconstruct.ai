'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useScroll, useSpring } from 'framer-motion';
import { DependencyExplorer } from '@/components/dependency-explorer';
import { ArchitectureFlow } from '@/components/architecture-flow';
import { FileExplorer } from '@/components/file-explorer';
import { MonacoViewer } from '@/components/monaco-viewer';
import { ImportForms } from '@/components/import-forms';
import { SlideDeck } from '@/components/slide-deck';
import { CommandPalette, type Destination } from '@/components/command-palette';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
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

type Section = 'overview' | number | 'questions';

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
  const [activeSection, setActiveSection] = useState<Section>('overview');
  const [activeHighlight, setActiveHighlight] = useState<{
    startLine: number;
    endLine: number;
  } | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [slidesOpen, setSlidesOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerWidth, setDrawerWidth] = useState(58);
  const [showFiles, setShowFiles] = useState(false);
  const [contentsOpen, setContentsOpen] = useState(false);
  const overviewRef = useRef<HTMLDivElement | null>(null);
  const questionsRef = useRef<HTMLDivElement | null>(null);
  const slideRefs = useRef<(HTMLElement | null)[]>([]);
  const { scrollYProgress } = useScroll();
  const progressScale = useSpring(scrollYProgress, { stiffness: 260, damping: 32, restDelta: 0.001 });

  useEffect(() => {
    const stored = loadAnalysis();
    if (!stored || !isAnalysisResult(stored)) {
      clearAnalysis();
      return;
    }
    setData({
      blueprint: sanitizeBlueprint(stored.blueprint),
      extractedFiles: stored.extractedFiles,
      coverage: stored.coverage,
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

  const openPath = useCallback((path: string) => {
    const file =
      fileByPath.get(path) ??
      resolvedFiles?.find((f) => f.path.toLowerCase().endsWith(path.toLowerCase().split('/').pop() ?? '')) ??
      null;
    if (file) openCode(file, null);
  }, [fileByPath, resolvedFiles, openCode]);

  const handleSelectNode = useCallback((node: FileNode) => {
    if (node.isDirectory || !node.file) return;
    openCode({ ...node.file, language: detectLanguageFromPath(node.file.path) }, null);
  }, [openCode]);

  const handleJumpToSlide = useCallback(
    (slide: ArchitectureSlide, index: number) => {
      setActiveSection(index);
      const file = findFileForSlide(slide);
      openCode(file, file ? { startLine: slide.startLine, endLine: slide.endLine } : null);
    },
    [findFileForSlide, openCode]
  );

  const handleScrollToSlide = useCallback((index: number) => {
    setActiveSection(index);
    setContentsOpen(false);
    slideRefs.current[index]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleJump = useCallback((destination: Destination) => {
    setDrawerOpen(false);
    setContentsOpen(false);
    setActiveSection(destination);
    const target = destination === 'overview' ? overviewRef.current : questionsRef.current;
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!slidesOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
      if (e.key === 'Escape' && drawerOpen && !cmdOpen && !slidesOpen) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, cmdOpen, slidesOpen]);

  const slides = useMemo(() => data?.blueprint.slides ?? [], [data]);

  useEffect(() => {
    const nodes = [
      overviewRef.current,
      ...slideRefs.current.slice(0, slides.length),
      questionsRef.current,
    ].filter((el): el is HTMLElement => !!el);
    if (!nodes.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const section = (entry.target as HTMLElement).dataset.section;
          if (section === 'overview' || section === 'questions') setActiveSection(section);
          else if (section !== undefined) setActiveSection(Number(section));
        }
      },
      { rootMargin: '-18% 0px -65% 0px' }
    );
    nodes.forEach((node) => observer.observe(node));

    const onScrollEdge = () => {
      if (window.scrollY < 40) {
        setActiveSection('overview');
        return;
      }
      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24;
      if (atBottom) {
        if (questionsRef.current) setActiveSection('questions');
        else if (slides.length > 0) setActiveSection(slides.length - 1);
      }
    };
    window.addEventListener('scroll', onScrollEdge, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', onScrollEdge);
    };
  }, [data, slides.length]);

  useEffect(() => {
    if (!data || cmdOpen || slidesOpen) return;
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
      const current = typeof activeSection === 'number' ? activeSection : 0;
      const next = current + (e.key === 'ArrowRight' ? 1 : -1);
      if (next < 0 || next >= slides.length) return;
      e.preventDefault();
      const slide = slides[next];
      const file = findFileForSlide(slide);
      setActiveSection(next);
      slideRefs.current[next]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (drawerOpen) openCode(file, file ? { startLine: slide.startLine, endLine: slide.endLine } : null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, cmdOpen, slidesOpen, activeSection, slides, findFileForSlide, drawerOpen, openCode]);

  const openSlides = useCallback(() => {
    setDrawerOpen(false);
    setContentsOpen(false);
    setSlidesOpen(true);
  }, []);
  const closeSlides = useCallback(() => setSlidesOpen(false), []);

  const chrome = (
    <header className="sticky top-0 z-20 bg-paper">
      <div className="mx-auto flex max-w-canvas items-center justify-between gap-6 px-6 py-7 sm:px-14 sm:py-8">
        <Link href="/" className="flex items-baseline gap-3 transition-opacity hover:opacity-75">
          <span className="inline-grid h-8 w-8 place-items-center bg-ink text-lg italic text-paper">
            D
          </span>
          <span className="hidden text-xl font-medium tracking-tight sm:inline">Deconstruct.ai</span>
        </Link>
        {data && (
          <nav className="flex items-baseline gap-5 text-base font-medium sm:gap-8">
            <button
              type="button"
              onClick={() => setContentsOpen((v) => !v)}
              className="text-muted transition-colors hover:text-accent lg:hidden"
              aria-expanded={contentsOpen}
            >
              Contents
            </button>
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
              onClick={openSlides}
              className="text-muted transition-colors hover:text-accent"
            >
              Slides
            </button>
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="inline-flex items-baseline gap-2 text-muted transition-colors hover:text-accent"
            >
              <span>Search</span>
              <kbd className="hidden font-mono text-caption text-subtle sm:inline">⌘K</kbd>
            </button>
          </nav>
        )}
      </div>
      {data && (
        <div className="h-[2px] w-full bg-inset/60">
          <motion.div
            className="h-full origin-left bg-accent"
            style={{ scaleX: progressScale }}
          />
        </div>
      )}
      {data && contentsOpen && (
        <div className="flex flex-col gap-1 bg-raised px-10 py-6 sm:px-14 lg:hidden">
          <RailItem active={activeSection === 'overview'} onClick={() => handleJump('overview')}>
            Overview
          </RailItem>
          {slides.map((slide, index) => (
            <RailItem
              key={`${slide.targetFile}-${index}`}
              index={index}
              active={activeSection === index}
              onClick={() => handleScrollToSlide(index)}
            >
              {sanitizeMultiline(slide.title, 200)}
            </RailItem>
          ))}
          {data.blueprint.quizzes.length > 0 && (
            <RailItem active={activeSection === 'questions'} onClick={() => handleJump('questions')}>
              Questions
            </RailItem>
          )}
        </div>
      )}
    </header>
  );

  if (!data) {
    return (
      <div className="min-h-screen bg-paper text-ink">
        {chrome}
        <main className="mx-auto max-w-3xl px-10 pb-24 pt-16 sm:px-14">
          <Surface tone="raised" padding="lg">
            <p className="text-3xl font-semibold leading-snug tracking-tight">
              No analysis loaded
            </p>
            <p className="mt-3 text-lg text-muted">
              Import a ZIP or a public GitHub repository.
            </p>
            <div className="mt-10 max-w-xl">
              <ImportForms />
            </div>
          </Surface>
        </main>
      </div>
    );
  }

  const { blueprint, extractedFiles } = data;
  const rail = (
    <nav className="sticky top-32 flex flex-col gap-1 pr-6" aria-label="Contents">
      <RailItem active={activeSection === 'overview'} onClick={() => handleJump('overview')}>
        Overview
      </RailItem>
      {slides.map((slide, index) => (
        <RailItem
          key={`${slide.targetFile}-${index}`}
          index={index}
          active={activeSection === index}
          onClick={() => handleScrollToSlide(index)}
        >
          {sanitizeMultiline(slide.title, 200)}
        </RailItem>
      ))}
      {blueprint.quizzes.length > 0 && (
        <div className="mt-3">
          <RailItem active={activeSection === 'questions'} onClick={() => handleJump('questions')}>
            Questions
          </RailItem>
        </div>
      )}
      <p className="mt-8 border-t border-inset pt-4 text-caption text-muted">
        {extractedFiles.length} {extractedFiles.length === 1 ? 'file' : 'files'} · {slides.length}{' '}
        {slides.length === 1 ? 'passage' : 'passages'}
      </p>
    </nav>
  );

  return (
    <div className="min-h-screen bg-paper text-ink">
      {chrome}

      <main className="mx-auto grid max-w-canvas grid-cols-1 gap-12 px-10 pb-32 pt-10 sm:px-14 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-16">
        <div className="hidden lg:block">{rail}</div>

        <div className="min-w-0 max-w-prose">
          <Surface
            ref={overviewRef}
            data-section="overview"
            tone="raised"
            padding="lg"
            className="scroll-mt-32"
          >
            <p className="text-caption font-semibold uppercase tracking-[0.08em] text-accent">
              Overview
            </p>
            <p className="mt-4 whitespace-pre-wrap break-words text-3xl font-normal leading-snug tracking-tight sm:text-4xl">
              {blueprint.projectOverview}
            </p>
            {data?.coverage && (data.coverage.includedFiles < data.coverage.totalFiles || data.coverage.shortenedFiles > 0) && (
              <p className="mt-4 text-sm text-muted">
                Analysis sampled {data.coverage.includedFiles} of {data.coverage.totalFiles} files.
                {' '}{data.coverage.shortenedFiles} included files were shortened.
              </p>
            )}
            {blueprint.entryPoints.length > 0 && (
              <div className="mt-10 border-t border-inset pt-8">
                <p className="text-caption font-semibold uppercase tracking-[0.08em] text-muted">
                  Entry points
                </p>
                <ul className="mt-4 flex flex-wrap gap-2.5">
                  {blueprint.entryPoints.map((entry) => (
                    <li key={entry}>
                      <button
                        type="button"
                        onClick={() => openPath(entry)}
                        className="inline-flex items-center gap-2 bg-inset px-3.5 py-1.5 font-mono text-caption font-medium text-ink transition-colors hover:bg-insetStrong hover:text-accent"
                      >
                        <span>{entry}</span>
                        <span aria-hidden="true" className="text-muted">→</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Surface>

          <ArchitectureFlow slides={blueprint.slides} onSelect={handleJumpToSlide} />
          <DependencyExplorer files={extractedFiles} onOpen={openPath} />

          <div className="mt-16 space-y-16">
            {blueprint.slides.map((slide, index) => {
              const safeTitle = sanitizeMultiline(slide.title, 200);
              const safeDescription = sanitizeMultiline(slide.description, 4000);
              const safePath = sanitizeFilePath(slide.targetFile);
              const isActive = activeSection === index;
              return (
                <section
                  key={`${slide.targetFile}-${index}`}
                  data-section={index}
                  ref={(el) => { slideRefs.current[index] = el; }}
                  className={cn(
                    'scroll-mt-32 border-l-2 pl-6 transition-colors',
                    isActive ? 'border-accent' : 'border-transparent hover:border-insetStrong'
                  )}
                >
                  <p className="font-mono text-caption font-medium text-muted">
                    {String(index + 1).padStart(2, '0')}
                  </p>
                  <h2 className="mt-2 text-heading font-semibold leading-snug tracking-tight sm:text-title">
                    {safeTitle}
                  </h2>
                  <p className="mt-4 whitespace-pre-wrap break-words text-body leading-relaxed text-ink/90">
                    {safeDescription}
                  </p>
                  {safePath && (
                    <button
                      type="button"
                      onClick={() => handleJumpToSlide(slide, index)}
                      className={cn(
                        'group mt-6 inline-flex items-center gap-3 bg-inset px-4 py-2 text-base font-medium transition-colors hover:bg-insetStrong',
                        isActive ? 'text-accent' : 'text-ink'
                      )}
                    >
                      <span className="font-mono text-sm">{safePath}</span>
                      <span className="text-sm text-muted">
                        lines {slide.startLine}–{slide.endLine}
                      </span>
                      <span className="text-sm text-accent transition-transform group-hover:translate-x-0.5">
                        Open →
                      </span>
                    </button>
                  )}
                </section>
              );
            })}
          </div>

          {blueprint.quizzes.length > 0 && (
            <Surface
              ref={questionsRef}
              data-section="questions"
              tone="raised"
              padding="lg"
              className="mt-20 scroll-mt-32"
            >
              <div className="flex items-baseline justify-between gap-4 border-b border-inset pb-6">
                <p className="text-caption font-semibold uppercase tracking-[0.08em] text-accent">
                  Questions
                </p>
                <p className="text-caption text-muted">
                  {blueprint.quizzes.length}{' '}
                  {blueprint.quizzes.length === 1 ? 'question' : 'questions'}
                </p>
              </div>
              <div className="mt-10 space-y-12">
                {blueprint.quizzes.map((quiz, index) => (
                  <div
                    key={`quiz-${index}`}
                    className={index > 0 ? 'border-t border-inset pt-12' : undefined}
                  >
                    <Quiz quiz={quiz} index={index} total={blueprint.quizzes.length} />
                  </div>
                ))}
              </div>
            </Surface>
          )}
        </div>
      </main>

      <AnimatePresence>
        {drawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-30 bg-ink/20"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              style={{ '--drawer-width': drawerWidth + 'vw' } as React.CSSProperties}
              className="fixed inset-y-0 right-0 z-40 flex w-full min-w-[min(100vw,360px)] md:w-[var(--drawer-width)] flex-col bg-raised shadow-drawer"
            >
              <div role="separator" aria-label="Resize code panel" aria-orientation="vertical"
                aria-valuemin={35} aria-valuemax={90} aria-valuenow={drawerWidth} tabIndex={0}
                className="absolute inset-y-0 left-0 hidden w-2 cursor-col-resize touch-none hover:bg-accent/30 focus-visible:bg-accent md:block"
                onKeyDown={(event) => {
                  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                    event.preventDefault();
                    setDrawerWidth(w => Math.max(35, Math.min(90, w + (event.key === 'ArrowLeft' ? 5 : -5))));
                  }
                }}
                onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
                onPointerMove={event => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    setDrawerWidth(Math.max(35, Math.min(90, Math.round(100 * (window.innerWidth - event.clientX) / window.innerWidth))));
                  }
                }}
                onPointerUp={event => event.currentTarget.releasePointerCapture(event.pointerId)}
              />
              <div className="flex items-baseline justify-between gap-6 px-10 py-8">
                <p className="min-w-0 flex-1 truncate font-mono text-sm font-medium text-muted">
                  {activeFile ? sanitizeFilePath(activeFile.path) : showFiles ? 'Files' : 'Code'}
                </p>
                <div className="flex shrink-0 items-baseline gap-8 text-base font-medium">
                  <button
                    type="button"
                    onClick={() => setShowFiles((v) => !v)}
                    className="text-accent transition-colors hover:text-ink"
                  >
                    {showFiles ? 'Code' : 'Files'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="text-muted transition-colors hover:text-accent"
                  >
                    Close
                  </button>
                </div>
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
                  <p className="p-10 text-muted">No file selected.</p>
                )}
              </div>
              {!showFiles && activeFile && activeHighlight && (
                <p className="px-10 py-6 text-sm font-medium text-muted">
                  lines {activeHighlight.startLine}–{activeHighlight.endLine}
                </p>
              )}
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        files={extractedFiles}
        slides={slides}
        onSelectFile={(f) => openCode({ ...f, language: detectLanguageFromPath(f.path) }, null)}
        onSelectSlide={handleJumpToSlide}
        onJump={handleJump}
      />

      <SlideDeck
        open={slidesOpen}
        onClose={closeSlides}
        blueprint={blueprint}
        files={extractedFiles}
      />
    </div>
  );
}

function RailItem({
  active,
  index,
  onClick,
  children,
}: {
  active: boolean;
  index?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-baseline gap-2.5 border-l-2 py-1.5 pl-4 text-left text-sm leading-snug transition-colors',
        active
          ? 'border-accent font-medium text-accent'
          : 'border-transparent text-muted hover:border-inset hover:text-ink'
      )}
    >
      {index !== undefined && (
        <span className="shrink-0 font-mono text-caption text-subtle">
          {String(index + 1).padStart(2, '0')}
        </span>
      )}
      <span className="truncate">{children}</span>
    </button>
  );
}

function Quiz({
  quiz,
  index,
  total,
}: {
  quiz: ArchitectureQuiz;
  index: number;
  total: number;
}) {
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
      <div className="space-y-2">
        <p className="font-mono text-caption text-muted">
          Question {index + 1} of {total}
        </p>
        <p className="text-subhead font-semibold leading-snug">{safeQuestion}</p>
      </div>
      <div className="flex flex-col gap-1.5">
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
                'flex w-full items-baseline justify-between gap-4 px-5 py-3.5 text-left text-lg leading-relaxed transition-colors',
                !revealed && selected === index && 'bg-inset font-medium text-ink',
                !revealed && selected !== index && 'text-muted hover:bg-inset/60 hover:text-ink',
                isCorrect && 'bg-inset font-medium text-accent',
                isWrong && 'text-muted'
              )}
            >
              <span>{option}</span>
              {isCorrect && <span className="shrink-0 text-sm font-medium text-accent">Correct</span>}
              {isWrong && <span className="shrink-0 text-sm font-medium text-danger">Incorrect</span>}
            </button>
          );
        })}
      </div>
      {revealed && safeExplanation && (
        <p className="bg-inset p-5 text-base leading-relaxed text-ink/90">{safeExplanation}</p>
      )}
      <Button
        variant="secondary"
        disabled={selected === null && !revealed}
        onClick={() => {
          if (revealed) {
            setSelected(null);
            setRevealed(false);
          } else {
            setRevealed(true);
          }
        }}
      >
        {revealed ? 'Try again' : 'Check answer'}
      </Button>
    </div>
  );
}
