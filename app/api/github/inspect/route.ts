import { NextResponse } from 'next/server';
import { GitHubImportError, inspectGitHubRepository } from '@/lib/github';
import { isValidBranchName } from '@/lib/github-url';
import { rateLimit } from '@/lib/rate-limit';
import { logger } from '@/lib/logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;

export async function POST(request: Request) {
  const limit = await rateLimit(request.headers, {
    windowMs: RATE_LIMIT_WINDOW_MS,
    max: RATE_LIMIT_MAX,
    keyPrefix: 'github-inspect',
  });
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many repository lookups. Please wait a moment and try again.' },
      {
        status: 429,
        headers: {
          'Retry-After': Math.ceil(limit.resetMs / 1000).toString(),
          'X-RateLimit-Remaining': '0',
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const candidate = body as Record<string, unknown> | null;
  const url = typeof candidate?.url === 'string' ? candidate.url.trim().slice(0, 2048) : '';
  const branch = typeof candidate?.branch === 'string' ? candidate.branch.trim().slice(0, 256) : undefined;

  if (branch && !isValidBranchName(branch)) {
    return NextResponse.json({ error: 'Invalid branch name.' }, { status: 400 });
  }

  try {
    const metadata = await inspectGitHubRepository(url, branch);
    return NextResponse.json(
      { metadata },
      {
        headers: {
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      }
    );
  } catch (err) {
    if (err instanceof GitHubImportError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    logger.error('github-inspect', err);
    return NextResponse.json(
      { error: 'Failed to retrieve GitHub repository metadata.' },
      { status: 500 }
    );
  }
}

export function GET() {
  return NextResponse.json({ error: 'Method not allowed.' }, { status: 405 });
}
