import 'server-only';
import { normalizeArchivePath, shouldSkipArchivePath } from './archive-filter';
import { isValidBranchName, parseGitHubUrl } from './github-url';

const GITHUB_API_BASE = 'https://api.github.com';
const METADATA_TIMEOUT_MS = 10_000;
const ARCHIVE_TIMEOUT_MS = 30_000;
// Unauthenticated GitHub allows only 60 core requests/hour per server IP, and
// every import needs the same repo/branches/tree lookups twice (preview + analysis).
// Short-lived shared caching keeps repeated imports well inside that budget.
const METADATA_REVALIDATE_SECONDS = 300;
const MAX_GITHUB_REPO_KB = 150 * 1024; // 150 MB reported by GitHub API
const MAX_GITHUB_ARCHIVE_BYTES = 80 * 1024 * 1024; // 80 MB compressed zipball
const MAX_TREE_ENTRY_BYTES = 512 * 1024;

export interface GitHubRepoMetadata {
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

export class GitHubImportError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'GitHubImportError';
    this.status = status;
  }
}

function buildGitHubHeaders(accept = 'application/vnd.github+json'): HeadersInit {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'Deconstruct-ai/1.0',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const token = process.env.GITHUB_TOKEN?.trim();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function formatRateLimitMessage(res: Response): string {
  const resetHeader = res.headers.get('x-ratelimit-reset');
  const resetSeconds = resetHeader ? Number(resetHeader) : NaN;
  if (Number.isFinite(resetSeconds) && resetSeconds > 0) {
    const waitMinutes = Math.max(1, Math.ceil((resetSeconds * 1000 - Date.now()) / 60_000));
    return `GitHub API rate limit reached. Please try again in about ${waitMinutes} minute${waitMinutes === 1 ? '' : 's'}.`;
  }
  return 'GitHub API rate limit reached. Please wait a few minutes and try again.';
}

async function fetchGitHubJson<T>(url: string, timeoutMs = METADATA_TIMEOUT_MS): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: buildGitHubHeaders(),
      signal: AbortSignal.timeout(timeoutMs),
      next: { revalidate: METADATA_REVALIDATE_SECONDS },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new GitHubImportError('GitHub request timed out. Please try again.', 504);
    }
    throw new GitHubImportError(
      'Unable to reach GitHub right now. Check your connection and try again.',
      503
    );
  }

  if (res.status === 404) {
    throw new GitHubImportError(
      'Repository or branch not found, or the repository is private. Only public GitHub repositories are supported.',
      404
    );
  }
  if (res.status === 401) {
    throw new GitHubImportError(
      'This repository requires authentication or is private. Only public GitHub repositories are supported.',
      403
    );
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || res.status === 429) {
      throw new GitHubImportError(formatRateLimitMessage(res), 429);
    }
    throw new GitHubImportError(
      'Access to this GitHub repository was denied. Only public repositories are supported.',
      403
    );
  }
  if (!res.ok) {
    throw new GitHubImportError(
      `GitHub returned an unexpected error (HTTP ${res.status}). Please try again.`,
      502
    );
  }

  return (await res.json()) as T;
}

interface RawRepoResponse {
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
  default_branch: string;
  size: number;
  html_url: string;
  owner?: { login?: string };
}

interface RawBranchResponse {
  name: string;
}

interface RawTreeResponse {
  truncated?: boolean;
  tree?: Array<{
    path?: string;
    type?: string;
    size?: number;
  }>;
}

export async function inspectGitHubRepository(
  rawUrl: string,
  requestedBranch?: string
): Promise<GitHubRepoMetadata> {
  const parsed = parseGitHubUrl(rawUrl);
  if (!parsed.ok) {
    throw new GitHubImportError(parsed.error, 400);
  }

  const { owner, repo, branch: urlBranch } = parsed.data;
  if (requestedBranch && !isValidBranchName(requestedBranch)) {
    throw new GitHubImportError('Invalid branch name.', 400);
  }

  const repoData = await fetchGitHubJson<RawRepoResponse>(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
  );

  if (repoData.private) {
    throw new GitHubImportError(
      'Private repositories are not supported yet. Please import a public GitHub repository.',
      403
    );
  }

  if (typeof repoData.size === 'number' && repoData.size > MAX_GITHUB_REPO_KB) {
    throw new GitHubImportError(
      'This repository is too large to analyze in-browser/serverless (over 150MB). Try a smaller repository or upload a filtered ZIP.',
      413
    );
  }

  const branchesData = await fetchGitHubJson<RawBranchResponse[]>(
    `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=30`
  );

  if (!Array.isArray(branchesData) || branchesData.length === 0) {
    throw new GitHubImportError(
      'This repository is empty and has no commits or source files to analyze.',
      400
    );
  }

  const branchNames = branchesData.map((b) => b.name).filter(Boolean);
  const defaultBranch = repoData.default_branch || branchNames[0];
  const targetBranch = requestedBranch?.trim() || urlBranch || defaultBranch;

  if (!branchNames.includes(targetBranch)) {
    // Verify branch exists even if not in top 30 branches
    try {
      await fetchGitHubJson<RawBranchResponse>(
        `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches/${encodeURIComponent(targetBranch)}`
      );
      branchNames.unshift(targetBranch);
    } catch (err) {
      if (err instanceof GitHubImportError && err.status === 404) {
        throw new GitHubImportError(
          `Branch "${targetBranch}" was not found in ${owner}/${repo}.`,
          404
        );
      }
      throw err;
    }
  }

  let estimatedFileCount: number | null = null;
  let treeTruncated = false;

  try {
    const treeData = await fetchGitHubJson<RawTreeResponse>(
      `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/git/trees/${encodeURIComponent(targetBranch)}?recursive=1`
    );
    treeTruncated = Boolean(treeData.truncated);
    if (Array.isArray(treeData.tree)) {
      const selectable = treeData.tree.filter((item) => {
        if (item.type !== 'blob' || !item.path) return false;
        if (typeof item.size === 'number' && item.size > MAX_TREE_ENTRY_BYTES) return false;
        return !shouldSkipArchivePath(normalizeArchivePath(item.path));
      });
      estimatedFileCount = selectable.length;
      if (selectable.length === 0 && !treeTruncated) {
        throw new GitHubImportError(
          'No supported source files were found in this repository after filtering build outputs and binaries.',
          400
        );
      }
    }
  } catch (err) {
    if (err instanceof GitHubImportError) {
      // Empty tree or no supported files should surface directly
      if (err.status === 400) throw err;
    }
    // Non-fatal for tree count preview; archive download will still validate files
  }

  return {
    owner: repoData.owner?.login || owner,
    repo: repoData.name || repo,
    fullName: repoData.full_name || `${owner}/${repo}`,
    description: repoData.description ?? null,
    defaultBranch,
    selectedBranch: targetBranch,
    branches: branchNames,
    sizeKb: repoData.size ?? 0,
    estimatedFileCount,
    treeTruncated,
    htmlUrl: repoData.html_url || `https://github.com/${owner}/${repo}`,
  };
}

export async function downloadGitHubArchive(
  owner: string,
  repo: string,
  branch: string
): Promise<Buffer> {
  const archiveUrl = `${GITHUB_API_BASE}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/zipball/${encodeURIComponent(branch)}`;

  let res: Response;
  try {
    res = await fetch(archiveUrl, {
      headers: buildGitHubHeaders('application/vnd.github+json'),
      signal: AbortSignal.timeout(ARCHIVE_TIMEOUT_MS),
      redirect: 'follow',
      cache: 'no-store',
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new GitHubImportError(
        'Downloading the repository timed out. The repository may be too large.',
        504
      );
    }
    throw new GitHubImportError(
      'Network error while downloading repository source files from GitHub.',
      503
    );
  }

  if (res.status === 404) {
    throw new GitHubImportError(
      'Repository or branch not found, or the repository is private.',
      404
    );
  }
  if (res.status === 403 || res.status === 429) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    if (remaining === '0' || res.status === 429) {
      throw new GitHubImportError(formatRateLimitMessage(res), 429);
    }
    throw new GitHubImportError('Unable to download this repository from GitHub.', 403);
  }
  if (!res.ok) {
    throw new GitHubImportError(
      `Failed to download repository archive from GitHub (HTTP ${res.status}).`,
      502
    );
  }

  const contentLength = res.headers.get('content-length');
  if (contentLength && Number(contentLength) > MAX_GITHUB_ARCHIVE_BYTES) {
    throw new GitHubImportError(
      'Repository archive exceeds the 80MB download limit.',
      413
    );
  }

  if (!res.body) {
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength > MAX_GITHUB_ARCHIVE_BYTES) {
      throw new GitHubImportError('Repository archive exceeds the 80MB download limit.', 413);
    }
    return Buffer.from(arrayBuf);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_GITHUB_ARCHIVE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new GitHubImportError(
        'Repository archive exceeds the 80MB download limit.',
        413
      );
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks);
}
