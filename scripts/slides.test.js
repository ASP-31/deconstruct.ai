const fs = require('node:fs');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    filename
  );
};

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  buildDeck,
  resolveDeckFile,
  MAX_SLIDE_LINES,
  MAX_SLIDE_LINE_LENGTH,
} = require('../lib/deck.ts');

const files = [
  { path: 'src/app.ts', content: 'alpha\n\tbeta\n\ngamma\ndelta' },
  {
    path: 'src/lib/util.ts',
    content: Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n'),
  },
  { path: 'src/data.ts', content: 'const data = 1;' },
  { path: 'src/a.ts', content: `const long = "${'x'.repeat(MAX_SLIDE_LINE_LENGTH + 20)}";` },
];

const blueprint = {
  projectOverview: 'A small project.',
  entryPoints: ['src/app.ts'],
  slides: [
    { title: 'Entry', description: 'Starts here', targetFile: 'src/app.ts', startLine: 2, endLine: 4 },
    { title: 'Loop', description: 'Reads lines', targetFile: 'util.ts', startLine: 1, endLine: 30 },
    { title: 'End', description: 'Clamps range', targetFile: 'src/app.ts', startLine: 4, endLine: 999 },
    { title: 'Long', description: 'Truncates width', targetFile: 'src/a.ts', startLine: 1, endLine: 1 },
    { title: 'Missing', description: 'No source', targetFile: 'nope.ts', startLine: 1, endLine: 3 },
  ],
  quizzes: [],
};

test('builds a deck with line-numbered excerpts', () => {
  const deck = buildDeck(blueprint, files);
  assert.equal(deck.overview, 'A small project.');
  assert.deepEqual(deck.entryPoints, ['src/app.ts']);
  assert.deepEqual(deck.slides[0].lines, [
    { number: 2, text: '  beta' },
    { number: 3, text: '' },
    { number: 4, text: 'gamma' },
  ]);
  assert.equal(deck.slides[0].omittedLines, 0);
});

test('falls back to a basename match and caps long excerpts', () => {
  const deck = buildDeck(blueprint, files);
  const loop = deck.slides[1];
  assert.equal(loop.lines.length, MAX_SLIDE_LINES);
  assert.deepEqual(loop.lines[0], { number: 1, text: 'line 1' });
  assert.deepEqual(loop.lines[MAX_SLIDE_LINES - 1], {
    number: MAX_SLIDE_LINES,
    text: `line ${MAX_SLIDE_LINES}`,
  });
  assert.equal(loop.omittedLines, 30 - MAX_SLIDE_LINES);
  assert.equal(resolveDeckFile(files, 'a.ts')?.path, 'src/a.ts');
  assert.equal(resolveDeckFile(files, 'data.ts')?.path, 'src/data.ts');
  assert.equal(resolveDeckFile([{ path: 'src/data.ts', content: '' }], 'a.ts'), null);
});

test('clamps ranges, truncates long lines and tolerates missing files', () => {
  const deck = buildDeck(blueprint, files);
  const end = deck.slides[2];
  assert.deepEqual(end.lines, [
    { number: 4, text: 'gamma' },
    { number: 5, text: 'delta' },
  ]);
  assert.equal(end.omittedLines, 0);
  const long = deck.slides[3].lines[0].text;
  assert.equal(long.length, MAX_SLIDE_LINE_LENGTH);
  assert.ok(long.endsWith('…'));
  assert.deepEqual(deck.slides[4].lines, []);
  assert.equal(deck.slides[4].omittedLines, 0);
});
