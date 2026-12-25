import type { ArchitectureBlueprint } from '../types/analysis';

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

// Discard invalid cards so a partial response cannot create incorrect navigation
// or invent a quiz answer. Reject responses with no usable slides.
export function validateBlueprint(value: unknown, files: Array<{ path: string; content: string }>): ArchitectureBlueprint {
  if (!record(value) || !text(value.projectOverview) || !Array.isArray(value.entryPoints) ||
      !Array.isArray(value.slides) || !Array.isArray(value.quizzes)) {
    throw new Error('Invalid analysis response. Please retry.');
  }
  const counts = new Map(files.map(file => [file.path, file.content.split('\n').length]));
  const slides: ArchitectureBlueprint['slides'] = [];
  for (const slide of value.slides) {
    if (!record(slide) || !text(slide.title) || !text(slide.description) ||
        typeof slide.targetFile !== 'string' || !counts.has(slide.targetFile) ||
        typeof slide.startLine !== 'number' || !Number.isInteger(slide.startLine) ||
        typeof slide.endLine !== 'number' || !Number.isInteger(slide.endLine) ||
        slide.startLine < 1 || slide.endLine < slide.startLine ||
        slide.endLine > counts.get(slide.targetFile)!) continue;
    slides.push({ title: slide.title, description: slide.description, targetFile: slide.targetFile,
      startLine: slide.startLine, endLine: slide.endLine });
  }
  if (!slides.length) throw new Error('No valid source-linked slides were generated. Please retry.');
  const quizzes: ArchitectureBlueprint['quizzes'] = [];
  for (const quiz of value.quizzes) {
    if (!record(quiz) || !text(quiz.question) || !text(quiz.explanation) ||
        !Array.isArray(quiz.options) || quiz.options.length < 2 || !quiz.options.every(text) ||
        typeof quiz.correctAnswerIndex !== 'number' || !Number.isInteger(quiz.correctAnswerIndex) ||
        quiz.correctAnswerIndex < 0 || quiz.correctAnswerIndex >= quiz.options.length) continue;
    quizzes.push({ question: quiz.question, explanation: quiz.explanation,
      options: quiz.options, correctAnswerIndex: quiz.correctAnswerIndex });
  }
  return { projectOverview: value.projectOverview, entryPoints: value.entryPoints.filter(
    (entry): entry is string => typeof entry === 'string' && counts.has(entry)), slides, quizzes };
}
