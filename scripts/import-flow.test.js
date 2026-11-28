/**
 * Regression tests for the shared ZIP / GitHub import pipeline.
 *
 * The project has no test runner configured, so these use Node's built-in
 * `node:test` plus a tiny TypeScript require hook (the `typescript` package is
 * already a devDependency). No network calls are made: GitHub responses are
 * mocked at the `fetch` boundary.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const AdmZip = require('adm-zip');

const previousLoad = Module._load;
Module._load = function (request, parent, isMain) {
  // Next.js resolves `server-only` to an empty module; mirror that outside Next.
  if (request === 'server-only') return {};
  return previousLoad.call(this, request, parent, isMain);
};

Module._extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const { outputText } = ts.transpileModule(source, {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      esModuleInterop: true,
    },
  });
  module._compile(outputText, filename);
};

const { parseGitHubUrl, isValidBranchName } = require('../lib/github-url.ts');
const { normalizeArchivePath, shouldSkipArchivePath } = require('../lib/archive-filter.ts');
const { parseProjectZip, UnsafeArchiveError } = require('../lib/codeParser.ts');
const {
  GitHubImportError,
  downloadGitHubArchive,
  inspectGitHubRepository,
} = require('../lib/github.ts');

const originalFetch = globalThis.fetch;

function mockFetch(responses) {
  const calls = [];
  let index = 0;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    const response = responses[index++];
    if (typeof response === 'function') return response(url, init);
    if (!response) throw new Error(`Unexpected fetch: ${url}`);
    return response;
  };
  return calls;
}

function restoreFetch() {
  globalThis.fetch = originalFetch;
}

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const repoResponse = {
  name: 'Hello-World',
  full_name: 'octocat/Hello-World',
  description: 'My first repository on GitHub!',
  private: false,
  default_branch: 'master',
  size: 120,
  html_url: 'https://github.com/octocat/Hello-World',
  owner: { login: 'octocat' },
};

const branchesResponse = [{ name: 'master' }, { name: 'feature/work' }];

const treeResponse = {
  truncated: false,
  tree: [
    { path: 'README', type: 'blob', size: 100 },
    { path: 'src/index.js', type: 'blob', size: 200 },
    { path: 'node_modules/pkg/index.js', type: 'blob', size: 100 },
    { path: 'dist/bundle.js', type: 'blob', size: 100 },
    { path: 'image.png', type: 'blob', size: 100 },
    { path: 'src', type: 'tree' },
  ],
};

function makeZip(entries) {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(entries)) {
    zip.addFile(name, Buffer.isBuffer(content) ? content : Buffer.from(content));
  }
  return zip.toBuffer();
}

/**
 * adm-zip sanitises `..` when creating archives, so patch the filename bytes
 * in-place (same byte length) to simulate a maliciously crafted ZIP.
 */
function makeZipWithRawName(placeholder, realName, content) {
  assert.equal(placeholder.length, realName.length);
  const buffer = makeZip({ [placeholder]: content });
  return Buffer.from(buffer.toString('latin1').split(placeholder).join(realName), 'latin1');
}

/* ---------------------------------- URLs --------------------------------- */

test('parseGitHubUrl accepts supported public repository URLs', () => {
  for (const value of [
    'https://github.com/octocat/Hello-World',
    'https://github.com/octocat/Hello-World/',
    'https://www.github.com/octocat/Hello-World',
    'https://github.com/octocat/Hello-World.git',
  ]) {
    const result = parseGitHubUrl(value);
    assert.equal(result.ok, true, value);
    assert.equal(result.data.owner, 'octocat');
    assert.equal(result.data.repo, 'Hello-World');
    assert.equal(result.data.branch, undefined);
  }

  const tree = parseGitHubUrl('https://github.com/octocat/Hello-World/tree/feature/work');
  assert.equal(tree.ok, true);
  assert.equal(tree.data.branch, 'feature/work');
});

test('parseGitHubUrl rejects invalid, non-GitHub and unsupported URLs', () => {
  const invalid = [
    '',
    'not a url',
    'ftp://github.com/octocat/Hello-World',
    'http://github.com/octocat/Hello-World',
    'https://gitlab.com/octocat/Hello-World',
    'https://github.com/octocat',
    'https://github.com/octocat/Hello-World/blob/master/README.md',
    'https://github.com/octocat/Hello-World/issues/1',
    'https://github.com/octocat/Hello-World/tree/',
    'https://github.com/octocat/../Hello-World',
    `https://github.com/octocat/Hello-World/tree/${'a'.repeat(300)}`,
  ];
  for (const value of invalid) {
    const result = parseGitHubUrl(value);
    assert.equal(result.ok, false, value);
    assert.ok(result.error && result.error.length > 0, value);
  }
});

test('isValidBranchName rejects control characters and traversal-ish names', () => {
  assert.equal(isValidBranchName('main'), true);
  assert.equal(isValidBranchName('feature/work'), true);
  assert.equal(isValidBranchName(''), false);
  assert.equal(isValidBranchName('../main'), false);
  assert.equal(isValidBranchName('main\n'), false);
  assert.equal(isValidBranchName('a'.repeat(257)), false);
});

/* ------------------------------ Filter rules ----------------------------- */

test('archive filter skips generated, binary, secret and lock files', () => {
  assert.equal(normalizeArchivePath('\\src\\index.ts'), 'src/index.ts');
  for (const p of [
    'node_modules/pkg/index.js',
    '.git/config',
    'dist/bundle.js',
    'build/out.js',
    '.next/server.js',
    'coverage/lcov.info',
    'vendor/lib.php',
    'src/logo.png',
    'src/app.min.js',
    'package-lock.json',
    '.env.local',
    '.DS_Store',
    'src/bundle.js.map',
  ]) {
    assert.equal(shouldSkipArchivePath(normalizeArchivePath(p)), true, p);
  }
  for (const p of ['src/index.ts', 'README.md', 'package.json', 'docs/guide.md', '.gitignore']) {
    assert.equal(shouldSkipArchivePath(normalizeArchivePath(p)), false, p);
  }
});

/* ------------------------------ ZIP parsing ------------------------------ */

test('parseProjectZip keeps only supported source files', async () => {
  const buffer = makeZip({
    'src/index.ts': 'export const answer = 42;',
    'README.md': '# Hello',
    'src/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]),
    'node_modules/pkg/index.js': 'module.exports = 1;',
    'dist/bundle.js': 'console.log(1);',
    '.env.local': 'SECRET=1',
  });
  const { files, fileTree } = await parseProjectZip(buffer);
  assert.deepEqual(
    files.map((file) => file.path).sort(),
    ['README.md', 'src/index.ts']
  );
  assert.match(fileTree, /index\.ts/);
  assert.doesNotMatch(fileTree, /node_modules/);
});

test('parseProjectZip strips the single GitHub zipball root directory', async () => {
  const buffer = makeZip({
    'Hello-World-abc123/src/index.js': 'const x = 1;',
    'Hello-World-abc123/README.md': '# Demo',
  });
  const raw = await parseProjectZip(buffer);
  const stripped = await parseProjectZip(buffer, { stripTopLevelDir: true });
  assert.deepEqual(raw.files.map((f) => f.path).sort(), [
    'Hello-World-abc123/README.md',
    'Hello-World-abc123/src/index.js',
  ]);
  assert.deepEqual(stripped.files.map((f) => f.path).sort(), ['README.md', 'src/index.js']);
});

test('parseProjectZip rejects path traversal entries', async () => {
  const buffer = makeZipWithRawName('aa/evil.ts', '../evil.ts', 'export const evil = true;');
  assert.equal(new AdmZip(buffer).getEntries()[0].entryName, '../evil.ts');
  await assert.rejects(() => parseProjectZip(buffer), UnsafeArchiveError);

  const nested = makeZipWithRawName(
    'repo/aa/aa/evil.ts',
    'repo/../../evil.ts',
    'export const evil = true;'
  );
  await assert.rejects(
    () => parseProjectZip(nested, { stripTopLevelDir: true }),
    UnsafeArchiveError
  );
});

test('parseProjectZip enforces file count and rejects invalid archives', async () => {
  const buffer = makeZip({
    'a.ts': 'const a = 1;',
    'b.ts': 'const b = 2;',
    'c.ts': 'const c = 3;',
  });
  const limited = await parseProjectZip(buffer, { maxFileCount: 2 });
  assert.equal(limited.files.length, 2);
  await assert.rejects(() => parseProjectZip(Buffer.from('not a zip')), UnsafeArchiveError);
  const empty = await parseProjectZip(makeZip({}));
  assert.equal(empty.files.length, 0);
});

/* ---------------------------- GitHub metadata ---------------------------- */

test('inspectGitHubRepository returns metadata and counts only source files', async () => {
  mockFetch([jsonResponse(repoResponse), jsonResponse(branchesResponse), jsonResponse(treeResponse)]);
  try {
    const metadata = await inspectGitHubRepository('https://github.com/octocat/Hello-World');
    assert.equal(metadata.owner, 'octocat');
    assert.equal(metadata.repo, 'Hello-World');
    assert.equal(metadata.defaultBranch, 'master');
    assert.equal(metadata.selectedBranch, 'master');
    assert.equal(metadata.description, repoResponse.description);
    assert.equal(metadata.estimatedFileCount, 2);
    assert.equal(metadata.treeTruncated, false);
  } finally {
    restoreFetch();
  }
});

test('inspectGitHubRepository honours a branch URL and a requested branch', async () => {
  const calls = mockFetch([
    jsonResponse(repoResponse),
    jsonResponse(branchesResponse),
    jsonResponse(treeResponse),
    jsonResponse(repoResponse),
    jsonResponse([{ name: 'master' }]),
    jsonResponse({ name: 'feature/work' }),
    jsonResponse(treeResponse),
  ]);
  try {
    const fromUrl = await inspectGitHubRepository(
      'https://github.com/octocat/Hello-World/tree/feature/work'
    );
    assert.equal(fromUrl.selectedBranch, 'feature/work');

    const requested = await inspectGitHubRepository(
      'https://github.com/octocat/Hello-World',
      'feature/work'
    );
    assert.equal(requested.selectedBranch, 'feature/work');
    assert.ok(calls.some((call) => call.url.includes('/branches/feature%2Fwork')));
  } finally {
    restoreFetch();
  }
});

test('inspectGitHubRepository maps GitHub failures to user-facing errors', async () => {
  const cases = [
    {
      responses: [jsonResponse({}, 404)],
      status: 404,
      pattern: /not found|private/i,
    },
    {
      responses: [jsonResponse({ ...repoResponse, private: true })],
      status: 403,
      pattern: /private/i,
    },
    {
      responses: [
        jsonResponse({}, 403, {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 180),
        }),
      ],
      status: 429,
      pattern: /rate limit/i,
    },
    {
      responses: [jsonResponse({ ...repoResponse, size: 200 * 1024 })],
      status: 413,
      pattern: /too large/i,
    },
    {
      responses: [jsonResponse(repoResponse), jsonResponse([]), jsonResponse(treeResponse)],
      status: 400,
      pattern: /empty/i,
    },
  ];

  for (const { responses, status, pattern } of cases) {
    mockFetch(responses);
    try {
      await assert.rejects(
        () => inspectGitHubRepository('https://github.com/octocat/Hello-World'),
        (error) => {
          assert.ok(error instanceof GitHubImportError);
          assert.equal(error.status, status);
          assert.match(error.message, pattern);
          return true;
        }
      );
    } finally {
      restoreFetch();
    }
  }
});

test('inspectGitHubRepository reports when no supported files exist', async () => {
  mockFetch([
    jsonResponse(repoResponse),
    jsonResponse(branchesResponse),
    jsonResponse({ truncated: false, tree: [{ path: 'image.png', type: 'blob', size: 10 }] }),
  ]);
  try {
    await assert.rejects(
      () => inspectGitHubRepository('https://github.com/octocat/Hello-World'),
      (error) => {
        assert.ok(error instanceof GitHubImportError);
        assert.equal(error.status, 400);
        assert.match(error.message, /No supported source files/i);
        return true;
      }
    );
  } finally {
    restoreFetch();
  }
});

/* --------------------------- GitHub archive ------------------------------ */

test('downloadGitHubArchive returns downloaded bytes', async () => {
  mockFetch([
    () =>
      new Response(Buffer.from('zip-bytes'), {
        status: 200,
        headers: { 'content-length': '9' },
      }),
  ]);
  try {
    const buffer = await downloadGitHubArchive('octocat', 'Hello-World', 'master');
    assert.equal(buffer.toString(), 'zip-bytes');
  } finally {
    restoreFetch();
  }
});

test('downloadGitHubArchive rejects oversized and missing archives', async () => {
  mockFetch([
    () =>
      new Response('', {
        status: 200,
        headers: { 'content-length': String(81 * 1024 * 1024) },
      }),
  ]);
  try {
    await assert.rejects(
      () => downloadGitHubArchive('octocat', 'Hello-World', 'master'),
      (error) => error instanceof GitHubImportError && error.status === 413
    );
  } finally {
    restoreFetch();
  }

  mockFetch([new Response('', { status: 404 })]);
  try {
    await assert.rejects(
      () => downloadGitHubArchive('octocat', 'Hello-World', 'master'),
      (error) => error instanceof GitHubImportError && error.status === 404
    );
  } finally {
    restoreFetch();
  }
});
