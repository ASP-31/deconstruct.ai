'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Code2,
  Compass,
  FileCode2,
  GraduationCap,
  Layout,
  Network,
  Search,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from '@/components/ui/resizable';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { FileExplorer } from '@/components/file-explorer';
import { MonacoViewer } from '@/components/monaco-viewer';
import { SlideCard } from '@/components/slide-card';
import { QuizCard } from '@/components/quiz-card';
import { ImportHub } from '@/components/import-hub';
import { CommandPalette } from '@/components/command-palette';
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

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return isMobile;
}

export function Workspace() {
  const isMobile = useIsMobile();
  const [data, setData] = useState<AnalysisResult | null>(null);
  const [activeFile, setActiveFile] = useState<ResolvedFile | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [activeHighlight, setActiveHighlight] = useState<{
    startLine: number;
    endLine: number;
  } | null>(null);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'slides' | 'quizzes'>('slides');
  const [showExplorer, setShowExplorer] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [mobilePane, setMobilePane] = useState<'files' | 'code' | 'learn'>('code');
  const [shortcutLabel, setShortcutLabel] = useState('⌘K');

  useEffect(() => {
    if (!/Mac|iPhone|iPad|iPod/i.test(navigator.userAgent)) setShortcutLabel('Ctrl K');
  }, []);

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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

  const handleSelectNode = useCallback((node: FileNode) => {
    if (node.isDirectory || !node.file) return;
    const resolved: ResolvedFile = {
      ...node.file,
      language: detectLanguageFromPath(node.file.path),
    };
    setActiveFile(resolved);
    setActiveHighlight(null);
    setMobilePane('code');
  }, []);

  const handleJumpToSlide = useCallback(
    (slide: ArchitectureSlide, index: number) => {
      const file = findFileForSlide(slide);
      if (file) setActiveFile(file);
      setActiveSlideIndex(index);
      setActiveHighlight(file ? { startLine: slide.startLine, endLine: slide.endLine } : null);
      setMobilePane('code');
    },
    [findFileForSlide]
  );

  useEffect(() => {
    if (!data || cmdOpen) return;
    const slides = data.blueprint.slides;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, [contenteditable="true"], .monaco-editor, [role="dialog"], [role="tablist"]'
        )
      ) {
        return;
      }
      const next = activeSlideIndex + (e.key === 'ArrowRight' ? 1 : -1);
      if (next < 0 || next >= slides.length) return;
      e.preventDefault();
      handleJumpToSlide(slides[next], next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, cmdOpen, activeSlideIndex, handleJumpToSlide]);

  if (!data) {
    return (
      <div className="mx-auto flex min-h-screen max-w-4xl flex-col items-center justify-center gap-6 px-6 py-12 text-center">
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-[0_0_32px_rgba(56,189,248,0.3)]">
          <Sparkles className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">No analysis loaded</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Upload a project ZIP or import a public GitHub repository to generate a structured learning session.
          </p>
        </div>
        <ImportHub />
        <Button asChild variant="ghost" size="sm">
          <Link href="/">
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>
        </Button>
      </div>
    );
  }

  const { blueprint, extractedFiles } = data;
  const slides = blueprint.slides;
  const activeSlide = slides[activeSlideIndex];
  const safeHeaderPath = activeFile ? sanitizeFilePath(activeFile.path) : '';

  const paneClass =
    'flex h-full min-h-0 min-w-0 shrink-0 flex-col overflow-hidden bg-zinc-900/30 backdrop-blur-md';

  const explorerBody = (
    <>
      <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <FileCode2 className="h-3.5 w-3.5" />
        File Explorer
      </div>
      <div className="min-h-0 flex-1">
        {tree && (
          <FileExplorer
            tree={tree}
            activePath={activeFile?.path ?? null}
            onSelect={handleSelectNode}
          />
        )}
      </div>
    </>
  );

  const editorBody = (
    <section className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-[#0a0a0a]">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-zinc-900/30 px-4 py-2 text-xs backdrop-blur-md">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <FileCode2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />
          <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
            {safeHeaderPath || 'Select a file to inspect'}
          </span>
        </div>
        {activeHighlight && (
          <span className="ml-3 shrink-0 font-mono text-sky-400">
            L{activeHighlight.startLine}–L{activeHighlight.endLine}
          </span>
        )}
      </div>
      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#0a0a0a]">
        {activeFile ? (
          <MonacoViewer
            value={activeFile.content}
            language={activeFile.language}
            path={activeFile.path}
            highlightLines={activeHighlight}
          />
        ) : (
          <EmptyEditor
            onPickFirstFile={() => {
              if (resolvedFiles && resolvedFiles.length > 0) {
                setActiveFile(resolvedFiles[0]);
              }
            }}
            hasFiles={Boolean(resolvedFiles && resolvedFiles.length > 0)}
          />
        )}
      </div>
      {/* Mobile file picker (horizontal layout) */}
      <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-white/10 bg-zinc-900/30 p-2 md:hidden">
        {resolvedFiles?.slice(0, 40).map((f) => (
          <button
            key={f.path}
            type="button"
            onClick={() => { setActiveFile(f); setActiveHighlight(null); }}
            className={cn('inline-flex min-h-10 shrink-0 items-center rounded-full border border-white/10 bg-white/5 px-3 font-mono text-xs', activeFile?.path === f.path && 'border-sky-400/60 bg-sky-500/10 text-sky-300')}
          >
            {f.path.split('/').pop()}
          </button>
        ))}
      </div>
      {activeSlide && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          title="Use ← / → to step through slides"
          className="pointer-events-none absolute bottom-14 right-3 z-20 max-w-[min(90%,480px)] truncate rounded-full border border-white/10 bg-zinc-900/80 px-4 py-1.5 font-mono text-xs text-muted-foreground shadow-2xl backdrop-blur-md md:bottom-4 md:right-6"
        >
          Step {activeSlideIndex + 1} / {slides.length} · {activeSlide.title}
        </motion.div>
      )}
    </section>
  );

  const studyBody = (
    <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)} className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-white/10 px-2 py-3 sm:px-4">
        <TabsList className="w-full min-w-0">
          <TabsTrigger value="overview" className="min-w-0 flex-1 text-xs">
            <Compass className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Overview</span>
          </TabsTrigger>
          <TabsTrigger value="slides" className="min-w-0 flex-1 text-xs">
            <Layout className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Slides</span>
          </TabsTrigger>
          <TabsTrigger value="quizzes" className="min-w-0 flex-1 text-xs">
            <GraduationCap className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Quizzes</span>
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="overview" className="m-0 min-h-0 min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full w-full">
          <div className="min-w-0 space-y-4 p-4">
            <Card className="border-white/10 bg-zinc-900/40 backdrop-blur-md">
              <CardContent className="space-y-3 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-sky-400">
                  <BookOpen className="h-3.5 w-3.5" />
                  Project Overview
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                  {blueprint.projectOverview}
                </p>
              </CardContent>
            </Card>
            <Card className="border-white/10 bg-zinc-900/40 backdrop-blur-md">
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-sky-400">
                  <Network className="h-3.5 w-3.5" />
                  Entry Points
                </div>
                <ul className="space-y-1.5 text-sm">
                  {blueprint.entryPoints.map((entry) => (
                    <li key={entry} className="flex items-center gap-2 rounded bg-white/5 px-2 py-1.5 font-mono text-xs">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      {entry}
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent value="slides" className="m-0 min-h-0 min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full w-full">
          <div className="min-w-0 space-y-3 p-4">
            {slides.map((slide, index) => (
              <SlideCard
                key={`${slide.targetFile}-${index}`}
                slide={slide}
                index={index}
                active={index === activeSlideIndex}
                resolved={Boolean(findFileForSlide(slide))}
                onJump={() => handleJumpToSlide(slide, index)}
              />
            ))}
          </div>
        </ScrollArea>
      </TabsContent>

      <TabsContent value="quizzes" className="m-0 min-h-0 min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full w-full">
          <div className="min-w-0 space-y-3 p-4">
            {blueprint.quizzes.map((quiz, index) => (
              <QuizCard key={`quiz-${index}`} quiz={quiz} index={index} />
            ))}
          </div>
        </ScrollArea>
      </TabsContent>
    </Tabs>
  );

  return (
    <TooltipProvider>
      <div className="flex h-screen w-full flex-col overflow-hidden bg-[#09090b] text-foreground">
        <header className="flex shrink-0 items-center justify-between border-b border-white/10 bg-zinc-900/40 px-4 py-3 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="sm">
              <Link href="/">
                <ArrowLeft className="h-4 w-4" />
                Home
              </Link>
            </Button>
            <Separator orientation="vertical" className="h-5" />
            <div className="flex items-center gap-2">
              <div className="grid h-8 w-8 place-items-center rounded-md bg-gradient-to-br from-sky-400 to-indigo-500 text-white shadow-[0_0_16px_rgba(56,189,248,0.25)]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="leading-tight">
                <p className="text-sm font-semibold tracking-tight">Deconstruct Workspace</p>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {extractedFiles.length} files · {slides.length} slides · {blueprint.quizzes.length} quizzes
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={() => setCmdOpen(true)}>
                  <Search className="h-4 w-4" />
                  <span className="text-muted-foreground">Search</span>
                  <kbd className="ml-2 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{shortcutLabel}</kbd>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Command palette — jump to file/slide</TooltipContent>
            </Tooltip>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowExplorer((v) => !v)}
              className="hidden md:inline-flex"
              aria-pressed={showExplorer}
            >
              Explorer
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowRight((v) => !v)}
              className="hidden md:inline-flex"
              aria-pressed={showRight}
            >
              Panel
            </Button>
            <span className="hidden text-xs text-muted-foreground lg:inline">
              {blueprint.entryPoints.length} entry points
            </span>
          </div>
        </header>

        {isMobile ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 gap-1 border-b border-white/10 bg-zinc-900/40 p-1.5">
              {([
                { id: 'files', label: 'Files', icon: FileCode2 },
                { id: 'code', label: 'Code', icon: Code2 },
                { id: 'learn', label: 'Learn', icon: GraduationCap },
              ] as const).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMobilePane(id)}
                  aria-pressed={mobilePane === id}
                  className={cn(
                    'flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                    mobilePane === id ? 'bg-sky-500/15 text-sky-300' : 'text-muted-foreground hover:bg-white/5'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              {mobilePane === 'files' && <aside className={paneClass}>{explorerBody}</aside>}
              {mobilePane === 'code' && editorBody}
              {mobilePane === 'learn' && <aside className={paneClass}>{studyBody}</aside>}
            </div>
          </div>
        ) : (
          <ResizablePanelGroup direction="horizontal" className="min-h-0 w-full flex-1 overflow-hidden">
            {showExplorer && (
              <ResizablePanel id="explorer" order={1} defaultSize={20} minSize={12} maxSize={35}>
                <aside className={cn(paneClass, 'border-r border-white/10')}>{explorerBody}</aside>
              </ResizablePanel>
            )}
            {showExplorer && <ResizableHandle id="explorer-handle" withHandle={showRight} />}
            <ResizablePanel
              id="editor"
              order={2}
              defaultSize={showRight ? (showExplorer ? 52 : 72) : showExplorer ? 80 : 100}
              minSize={30}
            >
              {editorBody}
            </ResizablePanel>
            {showRight && (
              <>
                <ResizableHandle id="study-handle" withHandle />
                <ResizablePanel
                  id="study"
                  order={3}
                  defaultSize={28}
                  minSize={20}
                  maxSize={45}
                >
                  <aside className={cn(paneClass, 'border-l border-white/10')}>{studyBody}</aside>
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        )}

        <CommandPalette
          open={cmdOpen}
          onOpenChange={setCmdOpen}
          files={extractedFiles}
          slides={slides}
          onSelectFile={(f) => {
            const resolved = { ...f, language: detectLanguageFromPath(f.path) };
            setActiveFile(resolved);
            setActiveHighlight(null);
            setMobilePane('code');
          }}
          onSelectSlide={(s, i) => handleJumpToSlide(s, i)}
          onSwitchTab={(t) => {
            setActiveTab(t);
            setMobilePane('learn');
          }}
        />
      </div>
    </TooltipProvider>
  );
}

function EmptyEditor({
  onPickFirstFile,
  hasFiles,
}: {
  onPickFirstFile: () => void;
  hasFiles: boolean;
}) {
  return (
    <div className="grid h-full place-items-center text-center">
      <div className="space-y-3">
        <FileCode2 className="mx-auto h-6 w-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Select a file from the explorer.</p>
        {hasFiles && (
          <Button size="sm" variant="outline" onClick={onPickFirstFile}>
            Open the first file
          </Button>
        )}
      </div>
    </div>
  );
}
