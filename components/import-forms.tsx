'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { upload } from '@vercel/blob/client';
import { unzip, zip, type UnzipOptions } from 'fflate';
import { saveAnalysis } from '@/lib/analysis-cache';
import { normalizeArchivePath, shouldSkipArchivePath } from '@/lib/archive-filter';
import { parseGitHubUrl } from '@/lib/github-url';
import { Button } from '@/components/ui/button';
import { FieldInput, FieldLabel } from '@/components/ui/field';
import { Surface } from '@/components/ui/surface';
import type { AnalysisResult } from '@/types/analysis';

const MAX_BYTES = 500 * 1024 * 1024;
const DIRECT_LIMIT = 4 * 1024 * 1024;
const CLIENT_FILTER_MIN_BYTES = 512 * 1024;
const CLIENT_FILTER_MAX_BYTES = 150 * 1024 * 1024;
const MAX_ENTRY_BYTES = 512 * 1024;

interface GitHubRepoMetadata {
  owner: string;
  repo: string;
  description: string | null;
  defaultBranch: string;
  selectedBranch: string;
  branches: string[];
  estimatedFileCount: number | null;
  treeTruncated: boolean;
}

type StreamEvent =
  | { type: 'status'; stage: string; message: string }
  | { type: 'result'; data: AnalysisResult }
  | { type: 'error'; status?: number; error: string };

function unzipAsync(data: Uint8Array, options: UnzipOptions): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => unzip(data, options, (error, result) => error ? reject(error) : resolve(result)));
}
function zipAsync(data: Record<string, Uint8Array>): Promise<Uint8Array> {
  return new Promise((resolve, reject) => zip(data, { level: 6 }, (error, result) => error ? reject(error) : resolve(result)));
}

async function filterZipInBrowser(file: File): Promise<File> {
  if (file.size <= CLIENT_FILTER_MIN_BYTES || file.size > CLIENT_FILTER_MAX_BYTES) {
    return file;
  }
  try {
    const raw = new Uint8Array(await file.arrayBuffer());
    const entries = await unzipAsync(raw, {
      filter: (info) => {
        if (info.name.endsWith('/')) return false;
        if (info.originalSize > MAX_ENTRY_BYTES) return false;
        return !shouldSkipArchivePath(normalizeArchivePath(info.name));
      },
    });
    if (Object.keys(entries).length === 0) return file;
    const filtered = new File([new Uint8Array(await zipAsync(entries)).buffer], file.name, {
      type: 'application/zip',
    });
    return filtered.size < file.size ? filtered : file;
  } catch {
    return file;
  }
}

export function ImportForms() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const metadataCacheRef = useRef<Map<string, GitHubRepoMetadata>>(new Map());
  const [url, setUrl] = useState('');
  const [metadata, setMetadata] = useState<GitHubRepoMetadata | null>(null);
  const [selectedBranch, setSelectedBranch] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const requestAnalysis = useCallback(
    async (init: RequestInit, label: string) => {
      const res = await fetch('/api/analyze', { method: 'POST', ...init });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.blueprint) {
        saveAnalysis(data);
        router.push('/workspace');
        return true;
      }
      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('Retry-After') ?? '10');
        throw new Error(`Rate limited. Try again in ${retryAfter}s.`);
      }
      if (res.status === 503 && label === 'direct') throw new Error('__RETRY_503__');
      throw new Error(data?.error ?? 'Analysis failed');
    },
    [router]
  );

  const checkCache = useCallback(
    async (file: File): Promise<boolean> => {
      if (file.size > 100 * 1024 * 1024) return false;
      try {
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const fileHash = Array.from(new Uint8Array(digest))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const res = await fetch('/api/cache-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fileHash }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data?.hit && data?.blueprint) {
          saveAnalysis({ blueprint: data.blueprint, extractedFiles: data.extractedFiles ?? [], coverage: data.coverage, cached: true });
          router.push('/workspace');
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [router]
  );

  const handleFile = useCallback(
    async (file: File) => {
      setError(null);
      if (!file.name.toLowerCase().endsWith('.zip')) {
        setError('Choose a .zip archive.');
        return;
      }
      if (file.size === 0 || file.size > MAX_BYTES) {
        setError('The archive must be under 500MB.');
        return;
      }

      setLoading(true);
      try {
        setStatus('Checking cache…');
        if (await checkCache(file)) return;

        setStatus('Filtering archive…');
        const uploadFile = await filterZipInBrowser(file);

        if (uploadFile.size <= DIRECT_LIMIT) {
          setStatus('Analyzing…');
          const formData = new FormData();
          formData.append('file', uploadFile);

          let lastError = 'Analysis failed';
          for (let attempt = 0; attempt <= 2; attempt += 1) {
            if (attempt > 0) {
              for (let remaining = 10 * attempt; remaining > 0; remaining -= 1) {
                setStatus(`Retrying in ${remaining}s…`);
                await new Promise((resolve) => setTimeout(resolve, 1000));
              }
            }
            setStatus('Analyzing…');
            try {
              if (await requestAnalysis({ body: formData }, 'direct')) return;
            } catch (err) {
              lastError = (err as Error).message ?? 'Analysis failed';
              if (lastError === '__RETRY_503__') continue;
              throw err;
            }
          }
          throw new Error(lastError);
        }

        const timestamp = Date.now();
        const random = Math.random().toString(36).substring(2, 10);
        const blob = await upload(`uploads/${timestamp}-${random}.zip`, uploadFile, {
          access: 'private',
          handleUploadUrl: '/api/upload/presign',
          multipart: true,
          onUploadProgress: ({ percentage }) => {
            setStatus(`Uploading ${Math.round(percentage)}%…`);
          },
        });
        setStatus('Analyzing…');
        await requestAnalysis(
          {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blobUrl: blob.url }),
          },
          'blob'
        );
      } catch (err) {
        const message = (err as Error).message ?? 'Analysis failed';
        setError(message === '__RETRY_503__' ? 'The analysis service is busy. Try again shortly.' : message);
      } finally {
        setLoading(false);
        setStatus(null);
        if (inputRef.current) inputRef.current.value = '';
      }
    },
    [requestAnalysis, checkCache]
  );

  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      e.preventDefault();
      setDragging(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer?.files?.[0];
      if (file && !loading) void handleFile(file);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFile, loading]);

  const inspectRepository = useCallback(async (targetUrl: string, branch?: string) => {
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
      return cached;
    }

    inspectAbortRef.current?.abort();
    const controller = new AbortController();
    inspectAbortRef.current = controller;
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
        return null;
      }
      const meta = data?.metadata as GitHubRepoMetadata | undefined;
      if (meta) {
        metadataCacheRef.current.set(key, meta);
        setMetadata(meta);
        setSelectedBranch(meta.selectedBranch);
      }
      return meta ?? null;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return null;
      setMetadata(null);
      return null;
    }
  }, []);

  useEffect(() => {
    const trimmed = url.trim();
    const parsed = parseGitHubUrl(trimmed);
    if (!parsed.ok) {
      setMetadata(null);
      setSelectedBranch(undefined);
      return;
    }
    const timer = setTimeout(() => {
      void inspectRepository(trimmed, parsed.data.branch);
    }, 450);
    return () => clearTimeout(timer);
  }, [url, inspectRepository]);

  const handleAnalyze = useCallback(async () => {
    const trimmed = url.trim();
    const parsed = parseGitHubUrl(trimmed);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          githubUrl: trimmed,
          branch: selectedBranch ?? parsed.data.branch,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') ?? '';
      if (!res.ok || !contentType.includes('application/x-ndjson') || !res.body) {
        const data = await res.json().catch(() => null);
        if (res.status === 429) {
          const retryAfter = Number(res.headers.get('Retry-After') ?? '10');
          throw new Error(data?.error ?? `Rate limited. Try again in ${retryAfter}s.`);
        }
        throw new Error(data?.error ?? 'Analysis failed');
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
            if (event.type === 'status') setStatus(event.message);
            else if (event.type === 'error') throw new Error(event.error || 'Analysis failed');
            else if (event.type === 'result' && event.data?.blueprint) receivedResult = event.data;
          }
        }
        streamDone = true;
      } finally {
        if (!streamDone) await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }

      if (!receivedResult) throw new Error('Analysis ended before returning a result.');
      saveAnalysis(receivedResult);
      router.push('/workspace');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setLoading(false);
      setStatus(null);
    }
  }, [url, selectedBranch, router]);

  return (
    <Surface
      tone={dragging ? 'inset' : 'raised'}
      padding="md"
      className="flex flex-col gap-12"
    >
      <div className="flex flex-col items-start gap-3">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={loading}
          className="group flex flex-col items-start gap-3 text-left disabled:opacity-55"
        >
          <span className="bg-ink px-5 py-2.5 text-base font-medium text-paper transition-colors group-hover:bg-accent">
            Choose a .zip file
          </span>
          <span className="text-base text-muted">or drop an archive here</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleAnalyze();
        }}
        className="flex w-full flex-col items-start gap-4"
      >
        <FieldLabel htmlFor="github-repo-url">
          GitHub repository URL
        </FieldLabel>
        <FieldInput
          id="github-repo-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          onChange={(e) => {
            setError(null);
            setStatus(null);
            setUrl(e.target.value);
          }}
          disabled={loading}
          placeholder="https://github.com/owner/repository"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? 'import-error' : undefined}
        />
        {metadata && !loading && (
          <p className="text-base text-muted">
            {metadata.owner} / {metadata.repo}
            {metadata.branches.length > 1 ? (
              <>
                {' · '}
                <select
                  aria-label="Select branch"
                  value={selectedBranch ?? metadata.defaultBranch}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSelectedBranch(next);
                    void inspectRepository(url.trim(), next);
                  }}
                  className="bg-paper text-ink outline-none"
                >
                  {metadata.branches.map((branchName) => (
                    <option key={branchName} value={branchName}>
                      {branchName}
                    </option>
                  ))}
                </select>
              </>
            ) : null}
            {metadata.estimatedFileCount !== null && (
              <> · {metadata.estimatedFileCount}{metadata.treeTruncated ? '+' : ''} files</>
            )}
          </p>
        )}
        <Button type="submit" disabled={loading || !url.trim()}>
          Analyze
        </Button>
      </form>

      {status && <p className="text-base text-muted">{status}</p>}
      {error && (
        <p id="import-error" role="alert" className="text-base text-danger">
          {error}
        </p>
      )}
    </Surface>
  );
}
