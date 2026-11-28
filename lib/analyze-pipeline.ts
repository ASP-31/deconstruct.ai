import 'server-only';
import type { CodebaseSummary } from './codeParser';
import { ANALYSIS_MODELS, generateAnalysisText } from './gemini';
import { getRequiredEnv, hasEnv } from './env';
import { logger } from './logger';
import { buildPrompt, buildSystemPrompt } from './prompt';
import { detectPromptInjection } from './security';
import {
  bumpUsage,
  getCachedAnalysisByCodeHash,
  hashCodebase,
  logUpload,
  saveCachedBlueprint,
} from './db/cache';
import type { AnalysisResult, ArchitectureBlueprint } from '@/types/analysis';

let apiKeyBootstrapped = false;

export function ensureGeminiApiKey(): void {
  if (apiKeyBootstrapped) return;
  if (!hasEnv('GEMINI_API_KEY')) {
    throw new Error('Missing GEMINI_API_KEY server configuration.');
  }
  getRequiredEnv('GEMINI_API_KEY');
  apiKeyBootstrapped = true;
}

export interface PipelineOptions {
  codebase: CodebaseSummary;
  requestHeaders: Headers;
  sourceMeta: {
    fileName?: string | null;
    fileSize?: number | null;
    blobUrl?: string | null;
    fileHash?: string;
  };
  parseMs?: number;
  onStage?: (stage: 'preparing' | 'analyzing' | 'generating', message: string) => void;
}

export async function runAnalysisPipeline(opts: PipelineOptions): Promise<AnalysisResult> {
  const { codebase, requestHeaders, sourceMeta, parseMs = 0, onStage } = opts;
  const { fileTree, files } = codebase;

  onStage?.('preparing', 'Preparing codebase…');

  // Layer 2 cache: same code → skip Gemini entirely.
  const codeHash = hashCodebase(files);
  const forwarded = requestHeaders.get('x-forwarded-for');
  const userKey = (
    forwarded?.split(',')[0]?.trim() ||
    requestHeaders.get('x-real-ip') ||
    'unknown'
  ).slice(0, 128);

  void bumpUsage(`analyze:${userKey}`);
  void logUpload({
    codeHash,
    fileName: sourceMeta.fileName ?? null,
    fileSize: sourceMeta.fileSize ?? null,
    blobUrl: sourceMeta.blobUrl ?? null,
  });

  const cached = await getCachedAnalysisByCodeHash(codeHash);
  if (cached) {
    const extracted = cached.extractedFiles ?? files;
    logger.info('analyze', {
      message: 'Cache hit — skipping Gemini',
      codeHash: codeHash.slice(0, 12),
      files: files.length,
      parseMs,
    });
    return { blueprint: cached.blueprint, extractedFiles: extracted, cached: true };
  }

  const { userPrompt, promptChars, includedFiles, totalFiles } = buildPrompt(files, fileTree);
  const systemPrompt = buildSystemPrompt();

  // Prompt-injection markers are logged for review but never reject the
  // upload: the same phrases appear in legitimate security tooling and test
  // code, and the untrusted-data trailers make injection harmless.
  if (detectPromptInjection(userPrompt)) {
    logger.warn(
      'analyze',
      'Upload contains suspected prompt-injection content; proceeding with hardened prompt.'
    );
  }

  logger.info('analyze', {
    message: 'Calling Gemini',
    parseMs,
    promptChars,
    includedFiles,
    totalFiles,
    bufferBytes: sourceMeta.fileSize ?? null,
  });

  onStage?.('analyzing', 'Analysing architecture…');
  const tGen = Date.now();
  const responseText = await generateAnalysisText({
    systemInstruction: systemPrompt,
    userPrompt,
  });
  const geminiMs = Date.now() - tGen;
  logger.info('analyze', {
    message: 'Gemini done',
    geminiMs,
    parseMs,
    totalMs: geminiMs + parseMs,
  });

  onStage?.('generating', 'Generating learning experience…');
  const architectureBlueprint = JSON.parse(responseText);
  validateBlueprint(architectureBlueprint, files);
  void saveCachedBlueprint(
    codeHash,
    architectureBlueprint,
    ANALYSIS_MODELS[0],
    sourceMeta.fileHash,
    files
  );

  return { blueprint: architectureBlueprint, extractedFiles: files, cached: false };
}

function validateBlueprint(
  blueprint: unknown,
  files: Array<{ path: string; content: string }>
): asserts blueprint is ArchitectureBlueprint {
  if (!blueprint || typeof blueprint !== 'object') {
    throw new Error('Invalid blueprint payload.');
  }
  const candidate = blueprint as Record<string, unknown>;
  if (typeof candidate.projectOverview !== 'string') throw new Error('Invalid projectOverview.');
  if (!Array.isArray(candidate.entryPoints)) throw new Error('Invalid entryPoints.');
  if (!Array.isArray(candidate.slides)) throw new Error('Invalid slides.');
  if (!Array.isArray(candidate.quizzes)) throw new Error('Invalid quizzes.');

  const filePaths = new Set(files.map((file) => file.path));
  const fileLineCounts = new Map(files.map((file) => [file.path, file.content.split('\n').length]));

  for (const slide of candidate.slides as Array<Record<string, unknown>>) {
    if (typeof slide.targetFile === 'string') {
      if (!filePaths.has(slide.targetFile)) {
        slide.targetFile = matchClosestFile(slide.targetFile, filePaths);
      }
      const total = fileLineCounts.get(slide.targetFile as string) ?? 0;
      const start = Number(slide.startLine) || 1;
      const end = Number(slide.endLine) || Math.min(total, start + 50);
      const safeStart = Math.max(1, Math.min(start, total || 1));
      slide.startLine = safeStart;
      slide.endLine = Math.max(safeStart, Math.min(end, total || safeStart));
    }
  }

  // Quizzes are repaired defensively: incomplete or malformed questions are
  // dropped, and any answer index outside the options list is clamped so the
  // UI never renders an impossible or empty quiz card.
  const quizzes = candidate.quizzes as Array<Record<string, unknown>>;
  candidate.quizzes = quizzes.filter(
    (quiz) =>
      typeof quiz.question === 'string' &&
      typeof quiz.explanation === 'string' &&
      Array.isArray(quiz.options) &&
      quiz.options.length >= 2 &&
      quiz.options.every((option) => typeof option === 'string' && option.trim().length > 0)
  );
  for (const quiz of candidate.quizzes as Array<Record<string, unknown>>) {
    const maxIndex = (quiz.options as string[]).length - 1;
    if (
      typeof quiz.correctAnswerIndex !== 'number' ||
      !Number.isInteger(quiz.correctAnswerIndex) ||
      quiz.correctAnswerIndex < 0 ||
      quiz.correctAnswerIndex > maxIndex
    ) {
      quiz.correctAnswerIndex = 0;
    }
  }
}

function matchClosestFile(target: string, filePaths: Set<string>): string {
  if (filePaths.has(target)) return target;
  const lowered = target.toLowerCase();
  for (const path of filePaths) {
    if (path.toLowerCase() === lowered) return path;
  }
  const basename = lowered.split('/').pop() ?? lowered;
  for (const path of filePaths) {
    if (path.toLowerCase().endsWith(basename)) return path;
  }
  return target;
}
