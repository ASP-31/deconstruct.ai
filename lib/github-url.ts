export interface ParsedGitHubUrl {
  owner: string;
  repo: string;
  branch?: string;
  normalizedUrl: string;
}

export type GitHubUrlValidationResult =
  | { ok: true; data: ParsedGitHubUrl }
  | { ok: false; error: string };

const OWNER_REPO_PATTERN = /^[A-Za-z0-9_.-]+$/;
const MAX_BRANCH_LENGTH = 256;

/** Branch names are interpolated into GitHub API paths, so keep them bounded and printable. */
export function isValidBranchName(branch: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(branch)) return false;
  const value = branch.trim();
  const segments = value.split('/');
  return (
    value.length > 0 &&
    value.length <= MAX_BRANCH_LENGTH &&
    !segments.some((segment) => segment === '' || segment === '.' || segment === '..')
  );
}

/**
 * Validates and parses a public GitHub repository URL.
 * Supports:
 * - https://github.com/owner/repo
 * - https://github.com/owner/repo/
 * - https://github.com/owner/repo.git
 * - https://github.com/owner/repo/tree/branch-name (including branches with '/')
 */
export function parseGitHubUrl(rawInput: string): GitHubUrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please enter a GitHub repository URL.' };
  }

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Invalid URL. Enter a full URL like https://github.com/username/repository.',
    };
  }

  if (url.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Unsupported URL protocol. Use an https://github.com/username/repository URL.',
    };
  }

  const hostname = url.hostname.toLowerCase();
  if (hostname !== 'github.com' && hostname !== 'www.github.com') {
    return {
      ok: false,
      error: 'Only GitHub repository URLs (github.com) are supported.',
    };
  }

  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length < 2) {
    return {
      ok: false,
      error: 'Incomplete GitHub URL. Include both owner and repository name (e.g. https://github.com/owner/repo).',
    };
  }

  const owner = segments[0];
  const rawRepo = segments[1];
  const repo = rawRepo.endsWith('.git') ? rawRepo.slice(0, -4) : rawRepo;

  if (
    !owner ||
    !repo ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    !OWNER_REPO_PATTERN.test(owner) ||
    !OWNER_REPO_PATTERN.test(repo)
  ) {
    return {
      ok: false,
      error: 'Invalid GitHub owner or repository name.',
    };
  }

  if (segments.length === 2) {
    return {
      ok: true,
      data: {
        owner,
        repo,
        normalizedUrl: `https://github.com/${owner}/${repo}`,
      },
    };
  }

  if (segments[2] === 'tree' && segments.length >= 4) {
    let branch: string;
    try {
      branch = decodeURIComponent(segments.slice(3).join('/')).replace(/\/+$/, '');
    } catch {
      return { ok: false, error: 'Invalid branch name in GitHub URL.' };
    }
    if (!branch) {
      return { ok: false, error: 'Branch name is missing after /tree/.' };
    }
    if (!isValidBranchName(branch)) {
      return { ok: false, error: 'Invalid branch name in GitHub URL.' };
    }
    return {
      ok: true,
      data: {
        owner,
        repo,
        branch,
        normalizedUrl: `https://github.com/${owner}/${repo}/tree/${branch}`,
      },
    };
  }

  return {
    ok: false,
    error:
      'Unsupported GitHub URL format. Use https://github.com/owner/repo or https://github.com/owner/repo/tree/branch-name.',
  };
}
