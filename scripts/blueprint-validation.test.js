const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText, filename);
};
const { validateBlueprint } = require('../lib/blueprint-validation.ts');
const files = [{ path: 'src/main.ts', content: 'first\nsecond' }];
const slide = { title: 'Entry', description: 'Starts here', targetFile: 'src/main.ts', startLine: 1, endLine: 2 };
const quiz = { question: 'Where?', options: ['Here', 'There'], correctAnswerIndex: 0, explanation: 'Here' };
const base = { projectOverview: 'Overview', entryPoints: ['src/main.ts'], slides: [slide], quizzes: [quiz] };

test('accepts valid source-linked slides and quizzes', () => {
  assert.deepEqual(validateBlueprint(base, files), base);
});
test('rejects missing, unknown and out-of-range slide targets', () => {
  for (const patch of [{ targetFile: 'other/main.ts' }, { startLine: 0 }, { endLine: 3 }, { startLine: 1.5 }, { endLine: 0 }]) {
    assert.throws(() => validateBlueprint({ ...base, slides: [{ ...slide, ...patch }] }, files));
  }
});
test('drops invalid quizzes without inventing an answer', () => {
  const result = validateBlueprint({ ...base, quizzes: [null, { ...quiz, correctAnswerIndex: 9 }, quiz] }, files);
  assert.deepEqual(result.quizzes, [quiz]);
});
test('rejects malformed responses and filters unknown entry points', () => {
  assert.throws(() => validateBlueprint(null, files));
  assert.deepEqual(validateBlueprint({ ...base, entryPoints: ['missing', 'src/main.ts'] }, files).entryPoints, ['src/main.ts']);
});
