export const IGNORED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'out',
  'coverage',
  '.vercel',
  '.cache',
  '.turbo',
  '.idea',
  '.vscode',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  'venv',
  '.venv',
  'env',
  'site-packages',
  'dist-packages',
  '.svelte-kit',
  'target',
  'vendor',
  'Pods',
]);

export const IGNORED_FILES = new Set([
  '.ds_store',
  '__macosx',
  'thumbs.db',
  'desktop.ini',
  'cachedir.tag',
  '.coverage',
  'poetry.lock',
]);

export const IGNORED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.svg',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.mp4',
  '.mov',
  '.mp3',
  '.wav',
  '.pdf',
  '.zip',
  '.tar',
  '.gz',
  '.tgz',
  '.7z',
  '.rar',
  '.lock',
  '.bin',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.class',
  '.jar',
  '.war',
  '.pyc',
  '.pyo',
  '.wasm',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.eot',
  '.csv',
  '.tsv',
  '.log',
  '.sqlite',
  '.db',
  '.parquet',
]);

export function normalizeArchivePath(input: string): string {
  return input.replace(/\\/g, '/').replace(/^\/+/, '');
}

/**
 * Returns true if an archive entry should be skipped because it is a
 * dependency directory, build output, binary/media asset, lockfile, or secret.
 */
export function shouldSkipArchivePath(relativePath: string): boolean {
  const segments = relativePath.split('/').filter((segment) => segment && segment !== '.');
  if (segments.length === 0) return true;
  if (segments.some((segment) => IGNORED_DIRECTORIES.has(segment))) return true;
  if (segments.some((segment) => IGNORED_FILES.has(segment.toLowerCase()))) return true;

  const lowerPath = relativePath.toLowerCase();
  if (
    lowerPath.endsWith('.min.js') ||
    lowerPath.endsWith('.min.css') ||
    lowerPath.endsWith('.js.map') ||
    lowerPath.endsWith('.css.map') ||
    /(^|\/)package-lock\.json$/.test(lowerPath) ||
    /(^|\/)(pnpm-lock\.yaml|yarn\.lock|bun\.lock|bun\.lockb)$/.test(lowerPath)
  ) {
    return true;
  }

  const baseName = (segments[segments.length - 1] ?? '').toLowerCase();
  if (baseName === '.env' || baseName.startsWith('.env.')) return true;

  const dotIndex = baseName.lastIndexOf('.');
  if (dotIndex > 0) {
    const ext = baseName.slice(dotIndex);
    if (IGNORED_EXTENSIONS.has(ext)) return true;
  }

  return false;
}
