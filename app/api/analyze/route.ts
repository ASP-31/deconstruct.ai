import { NextResponse } from 'next/server';
import { parseProjectZip, UnsafeArchiveError, type CodebaseSummary } from '@/lib/codeParser';
import { rateLimit } from '@/lib/rate-limit';
import { logger } from '@/lib/logger';
import { deleteBlob, fetchBlobBuffer, isBlobUrl, MAX_BLOB_BYTES } from '@/lib/blob';
import { hashFileBuffer } from '@/lib/db/cache';
import { ensureGeminiApiKey, runAnalysisPipeline } from '@/lib/analyze-pipeline';
import { isValidBranchName, parseGitHubUrl } from '@/lib/github-url';
import {
  downloadGitHubArchive,
  GitHubImportError,
  inspectGitHubRepository,
} from '@/lib/github';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_JSON_BYTES = 16 * 1024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 5;

function clientError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function isAcceptableFile(file: File): boolean {
  if (file.size === 0) return false;
  if (file.size > MAX_REQUEST_BYTES) return false;
  const name = file.name.toLowerCase();
  if (!name.endsWith('.zip')) return false;
  const type = file.type.toLowerCase();
  if (type && !/(zip|octet-stream|application\/x-zip)/.test(type)) return false;
  return true;
}

function publicError(err: unknown): { status: number; message: string } {
  if (err instanceof GitHubImportError) {
    return { status: err.status, message: err.message };
  }
  if (err instanceof UnsafeArchiveError) {
    return { status: 400, message: err.message };
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') return { status: 499, message: 'Request aborted.' };
    if (err.message.includes('API key')) return { status: 503, message: 'Service unavailable.' };
    if (/fetch failed|ECONN|UND_ERR|timeout|timed out|deadline|network/i.test(err.message)) {
      return {
        status: 503,
        message:
          'The AI backend is temporarily unreachable. Please wait a moment and try again.',
      };
    }
    if (err.message.includes('Blob not configured')) {
      return { status: 503, message: 'Storage not configured for large uploads. Use a ZIP under 4MB.' };
    }
    if (/PerDay|RESOURCE_EXHAUSTED|check your plan and billing/i.test(err.message)) {
      return {
        status: 429,
        message:
          'Daily AI analysis quota exhausted. Free tier allows 20 analyses per day — try again tomorrow or upgrade the Gemini API plan.',
      };
    }
    if (/truncated|MAX_TOKENS/i.test(err.message)) {
      return {
        status: 422,
        message:
          'The codebase snapshot was too large for a single AI response. Try trimming large generated files from the archive.',
      };
    }
    if (
      /\b(429|500|502|503|504)\b|UNAVAILABLE|overloaded|high demand|rate.?limit/i.test(
        err.message
      )
    ) {
      return {
        status: 503,
        message:
          'The AI backend is temporarily overloaded. Please wait a moment and try again.',
      };
    }
  }
  return { status: 500, message: 'Failed to analyze project architecture.' };
}

async function handleGitHubAnalysis(opts: {
  githubUrl: string;
  requestedBranch?: string;
  requestHeaders: Headers;
  onStage?: (stage: string, message: string) => void;
}) {
  const { githubUrl, requestedBranch, requestHeaders, onStage } = opts;

  onStage?.('validating', 'Validating repository…');
  const parsed = parseGitHubUrl(githubUrl);
  if (!parsed.ok) {
    throw new GitHubImportError(parsed.error, 400);
  }

  onStage?.('fetching_info', 'Fetching repository information…');
  const metadata = await inspectGitHubRepository(githubUrl, requestedBranch);

  onStage?.('downloading', 'Downloading source files…');
  const archiveBuffer = await downloadGitHubArchive(
    metadata.owner,
    metadata.repo,
    metadata.selectedBranch
  );

  onStage?.('filtering', 'Filtering unnecessary files…');
  const t0 = Date.now();
  const codebase = await parseProjectZip(archiveBuffer, { stripTopLevelDir: true });
  const parseMs = Date.now() - t0;

  if (codebase.files.length === 0) {
    throw new GitHubImportError(
      'No supported source files were found in this repository after filtering build outputs and binaries.',
      400
    );
  }

  const fileHash = hashFileBuffer(archiveBuffer);
  return runAnalysisPipeline({
    codebase,
    requestHeaders,
    parseMs,
    sourceMeta: {
      fileName: `${metadata.fullName}@${metadata.selectedBranch}.zip`,
      fileSize: archiveBuffer.byteLength,
      fileHash,
    },
    onStage: (stage, message) => onStage?.(stage, message),
  });
}

export async function POST(request: Request) {
  const limit = await rateLimit(request.headers, {
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX,
    keyPrefix: 'analyze',
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please slow down and try again shortly.' },
      {
        status: 429,
        headers: {
          'Retry-After': Math.ceil(limit.resetMs / 1000).toString(),
          'X-RateLimit-Remaining': '0',
        },
      }
    );
  }

  let blobUrlToCleanup: string | null = null;
  let uploadFileName: string | null = null;

  try {
    ensureGeminiApiKey();

    const contentType = request.headers.get('content-type') ?? '';
    let buffer: Buffer;

    if (contentType.toLowerCase().includes('application/json')) {
      const contentLengthHeader = request.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_JSON_BYTES) {
        return clientError('Request body is too large.');
      }

      const body = await request.json().catch(() => null);
      const githubUrl = typeof body?.githubUrl === 'string' ? body.githubUrl.trim().slice(0, 2048) : null;

      if (githubUrl !== null) {
        const requestedBranch = typeof body?.branch === 'string' ? body.branch.trim().slice(0, 256) : undefined;
        const wantsStream = body?.stream === true;

        if (requestedBranch && !isValidBranchName(requestedBranch)) {
          return clientError('Invalid branch name.');
        }

        const parsed = parseGitHubUrl(githubUrl);
        if (!parsed.ok) {
          return clientError(parsed.error, 400);
        }

        if (wantsStream) {
          const encoder = new TextEncoder();
          const stream = new ReadableStream({
            async start(controller) {
              const send = (payload: Record<string, unknown>) => {
                controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
              };
              try {
                const result = await handleGitHubAnalysis({
                  githubUrl,
                  requestedBranch,
                  requestHeaders: request.headers,
                  onStage: (stage, message) => send({ type: 'status', stage, message }),
                });
                send({ type: 'result', data: result });
              } catch (err) {
                logger.error('analyze-github', err);
                const { status, message } = publicError(err);
                send({ type: 'error', status, error: message });
              } finally {
                controller.close();
              }
            },
          });

          return new Response(stream, {
            headers: {
              'Content-Type': 'application/x-ndjson; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          });
        }

        const result = await handleGitHubAnalysis({
          githubUrl,
          requestedBranch,
          requestHeaders: request.headers,
        });

        return NextResponse.json(result, {
          headers: {
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'X-Cache-Hit': String(Boolean(result.cached)),
          },
        });
      }

      const blobUrl = typeof body?.blobUrl === 'string' ? body.blobUrl : null;
      if (!blobUrl || !isBlobUrl(blobUrl)) {
        return clientError('Invalid blob URL. Upload the file first, then analyze it.');
      }
      blobUrlToCleanup = blobUrl;
      logger.info('analyze', { message: 'Fetching blob for analysis', blobUrl });
      buffer = await fetchBlobBuffer(blobUrl);
      if (buffer.byteLength > MAX_BLOB_BYTES) {
        return clientError('Upload exceeds the 500MB limit.');
      }
    } else if (contentType.toLowerCase().includes('multipart/form-data')) {
      const contentLengthHeader = request.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_REQUEST_BYTES) {
        return clientError('Upload exceeds the 4MB direct limit. Larger files upload via Blob first.');
      }

      let formData: FormData;
      try {
        formData = await request.formData();
      } catch {
        return clientError('Could not parse the uploaded form data.');
      }

      const file = formData.get('file');
      if (!(file instanceof File)) {
        return clientError('No project archive file provided.');
      }
      uploadFileName = file.name || null;
      if (!isAcceptableFile(file)) {
        return clientError('Please upload a non-empty .zip archive under 4MB.');
      }

      const arrayBuffer = await file.arrayBuffer();
      if (arrayBuffer.byteLength > MAX_REQUEST_BYTES) {
        return clientError('Upload exceeds the 4MB limit (Vercel free tier).');
      }
      buffer = Buffer.from(arrayBuffer);
    } else {
      return clientError('Expected a multipart/form-data or JSON request.');
    }

    const t0 = Date.now();
    const codebase: CodebaseSummary = await parseProjectZip(buffer);
    const parseMs = Date.now() - t0;

    if (codebase.files.length === 0) {
      return clientError('No parseable source files found in the archive.');
    }

    const fileHash = hashFileBuffer(buffer);
    const result = await runAnalysisPipeline({
      codebase,
      requestHeaders: request.headers,
      parseMs,
      sourceMeta: {
        fileName: uploadFileName,
        fileSize: buffer.byteLength,
        blobUrl: blobUrlToCleanup,
        fileHash,
      },
    });

    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'X-Cache-Hit': String(Boolean(result.cached)),
      },
    });
  } catch (err) {
    logger.error('analyze', err);
    const { status, message } = publicError(err);
    return NextResponse.json({ error: message }, { status });
  } finally {
    if (blobUrlToCleanup) {
      await deleteBlob(blobUrlToCleanup);
    }
  }
}

export function GET() {
  return NextResponse.json({ error: 'Method not allowed.' }, { status: 405 });
}
