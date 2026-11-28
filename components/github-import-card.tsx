'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  FileCode2,
  GitBranch,
  Github,
  Loader2,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { saveAnalysis } from '@/lib/analysis-cache';
import { parseGitHubUrl } from '@/lib/github-url';
import type { AnalysisResult } from '@/types/analysis';

interface GitHubRepoMetadata {
  owner: string;
  repo: string;
  fullName: string;
  description: string | null;
  defaultBranch: string;
  selectedBranch: string;
  branches: string[];
  sizeKb: number;
  estimatedFileCount: number | null;
  treeTruncated: boolean;
  htmlUrl: string;
}

interface GitHubImportCardProps {
  compact?: boolean;
  className?: string;
}

const STAGE_ORDER = [
  'validating',
  'fetching_info',
  'downloading',
  'filtering',
  'preparing',
  'analyzing',
  'generating',
] as const;

type StreamEvent =
  | { type: 'status'; stage: string; message: string }
  | { type: 'result'; data: AnalysisResult }
  | { type: 'error'; status?: number; error: string };

export function GitHubImportCard({ compact = false, className }: GitHubImportCardProps) {
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [selectedBranch, setSelectedBranch] = useState<string | undefined>(undefined);
  const [metadata, setMetadata] = useState<GitHubRepoMetadata | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [currentStage, setCurrentStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  // Avoid re-fetching the same repository metadata while the user edits the URL
  // or switches branches back and forth (GitHub's unauthenticated limit is low).
  const metadataCacheRef = useRef<Map<string, GitHubRepoMetadata>>(new Map());

  const inspectRepository = useCallback(
    async (targetUrl: string, branch?: string): Promise<GitHubRepoMetadata | null> => {
      const parsed = parseGitHubUrl(targetUrl);
      if (!parsed.ok) {
        setMetadata(null);
        return null;
      }

      const key = `${parsed.data.owner}/${parsed.data.repo}@${(branch ?? parsed.data.branch ?? '').toLowerCase()}`;
      const cached = metadataCacheRef.current.get(key);
      if (cached) {
        setMetadata(cached);
        setSelectedBranch(cached.selectedBranch);
        setError(null);
        return cached;
      }

      inspectAbortRef.current?.abort();
      const controller = new AbortController();
      inspectAbortRef.current = controller;

      setInspecting(true);
      setError(null);
      try {
        const res = await fetch('/api/github/inspect', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, branch }),
          signal: controller.signal,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          setMetadata(null);
          setError(data?.error ?? 'Unable to fetch repository information.');
          return null;
        }
        const meta = data?.metadata as GitHubRepoMetadata | undefined;
        if (meta) {
          metadataCacheRef.current.set(key, meta);
          setMetadata(meta);
          setSelectedBranch(meta.selectedBranch);
          return meta;
        }
        return null;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return null;
        setMetadata(null);
        setError('Network error while checking repository. Please try again.');
        return null;
      } finally {
        if (inspectAbortRef.current === controller) {
          setInspecting(false);
        }
      }
    },
    []
  );

  // Automatically inspect repository metadata when a valid GitHub URL is entered
  useEffect(() => {
    const trimmed = url.trim();
    if (!trimmed) {
      setMetadata(null);
      setSelectedBranch(undefined);
      setError(null);
      return;
    }

    const parsed = parseGitHubUrl(trimmed);
    if (!parsed.ok) {
      setMetadata(null);
      setSelectedBranch(undefined);
      setError(null);
      return;
    }

    const timer = setTimeout(() => {
      void inspectRepository(trimmed, parsed.data.branch);
    }, 450);

    return () => clearTimeout(timer);
  }, [url, inspectRepository]);

  const handleBranchChange = (nextBranch: string) => {
    setSelectedBranch(nextBranch);
    if (url.trim()) {
      void inspectRepository(url.trim(), nextBranch);
    }
  };

  const handleAnalyze = useCallback(async () => {
    const trimmed = url.trim();
    const parsed = parseGitHubUrl(trimmed);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    setError(null);
    setAnalyzing(true);
    setCurrentStage('validating');
    setStatusText('Validating repository…');

    try {
      const branchToUse = selectedBranch ?? parsed.data.branch;
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          githubUrl: trimmed,
          branch: branchToUse,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/x-ndjson') || !res.body) {
        const data = await res.json().catch(() => null);
        if (res.status === 429) {
          const retryAfter = Number(res.headers.get('Retry-After') ?? '10');
          throw new Error(
            data?.error ??
              `Rate limited — slow down. Server says: ${retryAfter}s.`
          );
        }
        throw new Error(data?.error ?? 'Failed to analyze GitHub repository.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let receivedResult: AnalysisResult | null = null;
      let streamDone = false;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine) continue;
            let event: StreamEvent;
            try {
              event = JSON.parse(trimmedLine) as StreamEvent;
            } catch {
              continue;
            }

            if (event.type === 'status') {
              setCurrentStage(event.stage);
              setStatusText(event.message);
            } else if (event.type === 'error') {
              throw new Error(event.error || 'Failed to analyze GitHub repository.');
            } else if (event.type === 'result' && event.data?.blueprint) {
              receivedResult = event.data;
            }
          }
        }
        streamDone = true;
      } finally {
        if (!streamDone) await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }

      if (!receivedResult) {
        throw new Error('Analysis stream ended unexpectedly. Please try again.');
      }

      saveAnalysis(receivedResult);
      router.push('/workspace');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to analyze repository.');
    } finally {
      setAnalyzing(false);
      setStatusText(null);
      setCurrentStage(null);
    }
  }, [url, selectedBranch, router]);

  const stageIndex = currentStage
    ? STAGE_ORDER.indexOf(currentStage as (typeof STAGE_ORDER)[number])
    : -1;
  const isBusy = inspecting || analyzing;

  return (
    <div className={cn('flex h-full w-full flex-col', className)}>
      <motion.div
        whileHover={{ scale: analyzing ? 1 : 1.01 }}
        className={cn(
          'group relative flex h-full flex-col justify-between gap-4 overflow-hidden rounded-xl border border-white/15 bg-zinc-900/40 text-left backdrop-blur-md transition-colors hover:border-indigo-400/40',
          compact ? 'p-5' : 'p-7 sm:p-8',
          analyzing && 'border-indigo-400/40'
        )}
      >
        <div className="bg-grid pointer-events-none absolute inset-0 opacity-20 [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <Sparkles className="pointer-events-none absolute right-4 top-4 h-4 w-4 text-indigo-400/60" />

        <div className="relative flex flex-col items-center text-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-full bg-indigo-500/10 text-indigo-400 shadow-[0_0_20px_rgba(129,140,248,0.18)]">
            {analyzing ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Github className="h-5 w-5" />
            )}
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight">Import from GitHub</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {statusText ?? 'Analyse a repository directly using its URL.'}
            </p>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleAnalyze();
          }}
          className="relative flex w-full flex-col gap-3"
        >
          <div className="flex flex-col gap-1.5">
            <label htmlFor="github-repo-url" className="sr-only">
              GitHub Repository URL
            </label>
            <input
              id="github-repo-url"
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={analyzing}
              placeholder="https://github.com/username/repository"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'github-import-error' : undefined}
              className={cn(
                'h-10 w-full rounded-lg border border-white/15 bg-zinc-950/70 px-3 text-xs text-foreground placeholder:text-muted-foreground/70 transition-colors focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30 disabled:cursor-not-allowed disabled:opacity-60',
                error && 'border-destructive/60 focus:border-destructive focus:ring-destructive/30'
              )}
            />
          </div>

          {inspecting && !metadata && (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-zinc-950/50 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-400" />
              Fetching repository information…
            </div>
          )}

          {metadata && !analyzing && (
            <div className="rounded-lg border border-white/10 bg-zinc-950/60 p-3 text-left text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">
                    <span className="text-muted-foreground">{metadata.owner} / </span>
                    {metadata.repo}
                  </p>
                  {metadata.description && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                      {metadata.description}
                    </p>
                  )}
                </div>
                <Badge variant="outline" className="shrink-0 border-indigo-400/30 bg-indigo-500/10 text-[10px] text-indigo-300">
                  Public
                </Badge>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                  {metadata.branches.length > 1 ? (
                    <select
                      aria-label="Select branch"
                      value={selectedBranch ?? metadata.defaultBranch}
                      onChange={(e) => handleBranchChange(e.target.value)}
                      disabled={isBusy}
                      className="rounded border border-white/10 bg-zinc-900 px-1.5 py-0.5 font-mono text-[11px] text-foreground focus:border-indigo-400 focus:outline-none"
                    >
                      {metadata.branches.map((branchName) => (
                        <option key={branchName} value={branchName}>
                          {branchName}
                          {branchName === metadata.defaultBranch ? ' (default)' : ''}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-mono text-foreground">{metadata.defaultBranch}</span>
                  )}
                </div>

                {metadata.estimatedFileCount !== null && (
                  <div className="flex items-center gap-1 font-mono">
                    <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
                    <span>
                      {metadata.estimatedFileCount}
                      {metadata.treeTruncated ? '+' : ''}{' '}
                      {metadata.estimatedFileCount === 1 ? 'file' : 'files'} selected
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {analyzing && (
            <div className="rounded-lg border border-white/10 bg-zinc-950/60 p-3 text-left">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className="glow h-full w-2/3 animate-pulse rounded-full" />
              </div>
              <ul className="mt-2.5 space-y-1 text-[11px]">
                {STAGE_ORDER.slice(Math.max(0, stageIndex - 1), stageIndex + 2).map((stage) => {
                  const idx = STAGE_ORDER.indexOf(stage);
                  const done = idx < stageIndex;
                  const active = idx === stageIndex;
                  const labels: Record<(typeof STAGE_ORDER)[number], string> = {
                    validating: 'Validating repository',
                    fetching_info: 'Fetching repository information',
                    downloading: 'Downloading source files',
                    filtering: 'Filtering unnecessary files',
                    preparing: 'Preparing codebase',
                    analyzing: 'Analysing architecture',
                    generating: 'Generating learning experience',
                  };
                  return (
                    <li
                      key={stage}
                      className={cn(
                        'flex items-center gap-1.5',
                        active && 'font-medium text-indigo-300',
                        done && 'text-emerald-400/90',
                        !active && !done && 'text-muted-foreground/60'
                      )}
                    >
                      {done ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                      ) : active ? (
                        <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                      ) : (
                        <span className="h-3 w-3 shrink-0 rounded-full border border-white/20" />
                      )}
                      <span>{labels[stage]}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="flex flex-col items-center gap-2 pt-1">
            <div className="flex w-full items-center justify-center gap-2">
              <Button
                type="submit"
                variant="cta"
                size="sm"
                disabled={analyzing || !url.trim()}
                className="w-full sm:w-auto"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Analysing…
                  </>
                ) : (
                  <>
                    <Github className="h-4 w-4" />
                    Analyse Repository
                  </>
                )}
              </Button>
              {error && !analyzing && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleAnalyze()}
                  className="border-white/15 bg-zinc-900/60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </Button>
              )}
            </div>
            <span className="font-mono text-[11px] text-muted-foreground">
              Public repositories · No login required
            </span>
          </div>
        </form>
      </motion.div>
      {error && (
        <p id="github-import-error" role="alert" className="mt-2 text-center text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
