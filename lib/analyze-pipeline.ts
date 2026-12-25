import 'server-only';
import type { CodebaseSummary } from './codeParser';
import { generateAnalysisText } from './gemini';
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
import type { AnalysisResult } from '@/types/analysis';
import { validateBlueprint } from './blueprint-validation';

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
    const { includedFiles, totalFiles, shortenedFiles } = buildPrompt(files, fileTree);
    return { blueprint: cached.blueprint, extractedFiles: extracted, cached: true,
      coverage: { includedFiles, totalFiles, shortenedFiles } };
  }

  const { userPrompt, promptChars, includedFiles, totalFiles, shortenedFiles } = buildPrompt(files, fileTree);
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
  const generation = await generateAnalysisText({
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
  const architectureBlueprint = validateBlueprint(JSON.parse(generation.text), files);
  void saveCachedBlueprint(
    codeHash,
    architectureBlueprint,
    generation.model,
    sourceMeta.fileHash,
    files
  );

  return { blueprint: architectureBlueprint, extractedFiles: files, cached: false, coverage: { includedFiles, totalFiles, shortenedFiles } };
}


