import AdmZip from 'adm-zip';
import { normalizeArchivePath, shouldSkipArchivePath } from './archive-filter';

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.txt',
  '.py',
  '.java',
  '.go',
  '.rs',
  '.c',
  '.h',
  '.cpp',
  '.cc',
  '.cxx',
  '.hpp',
  '.cs',
  '.php',
  '.rb',
  '.sh',
  '.bash',
  '.zsh',
  '.yml',
  '.yaml',
  '.toml',
  '.ini',
  '.html',
  '.htm',
  '.css',
  '.scss',
  '.sass',
  '.less',
  '.sql',
  '.vue',
  '.svelte',
  '.kt',
  '.swift',
  '.m',
  '.mm',
  '.r',
  '.pl',
  '.lua',
  '.ex',
  '.exs',
  '.elm',
  '.clj',
  '.scala',
  '.dart',
  '.gradle',
  '.properties',
  '.gitignore',
  '.gitattributes',
  '.editorconfig',
  '.dockerfile',
]);

const MAX_ENTRY_BYTES = 512 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_FILE_COUNT = 3000;
const MAX_PATH_LENGTH = 512;

export interface CodeFile {
  path: string;
  content: string;
}

export interface CodebaseSummary {
  fileTree: string;
  files: CodeFile[];
}

function hasTraversal(segments: string[]): boolean {
  // '.' segments are harmless normalization artifacts (e.g. './src/index.ts'),
  // but '..' escapes the archive root and must always be rejected.
  return segments.some((segment) => segment === '..');
}

function isProbablyText(buffer: Buffer): boolean {
  if (buffer.length === 0) return true;
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096));
  let suspicious = 0;
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 9 || (byte > 13 && byte < 32 && byte !== 27)) {
      suspicious += 1;
    }
  }
  return suspicious / sample.length < 0.05;
}

export interface ParseLimits {
  maxEntryBytes?: number;
  maxTotalBytes?: number;
  maxFileCount?: number;
  maxPathLength?: number;
  stripTopLevelDir?: boolean;
}

export class UnsafeArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeArchiveError';
  }
}

export async function parseProjectZip(
  fileBuffer: Buffer,
  limits: ParseLimits = {}
): Promise<CodebaseSummary> {
  const maxEntryBytes = limits.maxEntryBytes ?? MAX_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const maxFileCount = limits.maxFileCount ?? MAX_FILE_COUNT;
  const maxPathLength = limits.maxPathLength ?? MAX_PATH_LENGTH;

  let zip: AdmZip;
  try {
    zip = new AdmZip(fileBuffer);
  } catch (err) {
    throw new UnsafeArchiveError('Archive is not a valid ZIP file.');
  }

  const entries = zip.getEntries();
  const files: CodeFile[] = [];
  const structuralPaths: string[] = [];
  let totalBytes = 0;

  for (const entry of entries) {
    if (entry.isDirectory) continue;

    const rawPath = entry.entryName;
    if (!rawPath || rawPath.length > maxPathLength) {
      throw new UnsafeArchiveError('Archive contains an entry with an invalid path length.');
    }

    const normalizedRaw = normalizeArchivePath(rawPath);
    const rawSegments = normalizedRaw.split('/').filter((segment) => segment && segment !== '.');
    if (rawSegments.length === 0 || hasTraversal(rawSegments)) {
      throw new UnsafeArchiveError(
        'Archive contains a path traversal sequence and was rejected.'
      );
    }

    const effectiveSegments =
      limits.stripTopLevelDir && rawSegments.length > 1 ? rawSegments.slice(1) : rawSegments;
    const relativePath = effectiveSegments.join('/');
    if (!relativePath) continue;

    if (shouldSkipArchivePath(relativePath)) continue;

    // Check the declared size and global budgets before decompressing so a
    // hostile archive cannot make us inflate entries we will discard anyway.
    const headerSize = entry.header.size;
    if (headerSize > maxEntryBytes) continue;
    if (files.length >= maxFileCount) break;
    if (totalBytes + headerSize > maxTotalBytes) continue;

    let data: Buffer;
    try {
      data = entry.getData();
    } catch (err) {
      throw new UnsafeArchiveError(`Failed to read entry ${relativePath}.`);
    }

    if (data.length > maxEntryBytes) continue;
    if (!isProbablyText(data)) continue;
    if (totalBytes + data.length > maxTotalBytes) break;

    totalBytes += data.length;
    structuralPaths.push(relativePath);
    files.push({ path: relativePath, content: data.toString('utf8') });
  }

  return { fileTree: buildTreeString(structuralPaths), files };
}

function buildTreeString(paths: string[]): string {
  const tree: Record<string, Record<string, unknown>> = {};

  paths.forEach((p) => {
    const parts = p.split('/');
    let current: Record<string, unknown> = tree;
    parts.forEach((part) => {
      const next = current[part] as Record<string, unknown> | undefined;
      if (!next) {
        const created: Record<string, unknown> = {};
        current[part] = created;
        current = created;
      } else {
        current = next;
      }
    });
  });

  function renderTree(node: Record<string, unknown>, indent = ''): string {
    let result = '';
    const keys = Object.keys(node);
    keys.forEach((key, index) => {
      const isLast = index === keys.length - 1;
      result += `${indent}${isLast ? '└── ' : '├── '}${key}\n`;
      result += renderTree(
        node[key] as Record<string, unknown>,
        indent + (isLast ? '    ' : '│   ')
      );
    });
    return result;
  }

  return renderTree(tree);
}
