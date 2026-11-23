import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';

const WORKTREE_ROOT = path.resolve(import.meta.dirname, '..');
const PUBLIC_DIR = path.join(WORKTREE_ROOT, 'public');

async function withServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const { createServer } = await import('../src/api/server.ts');
  const server: http.Server = createServer(':memory:');
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const baseUrl = `http://localhost:${address.port}`;

  try {
    await fn(baseUrl);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function withTempPublicFile(relPath: string, content: string | Buffer): () => void {
  const targetPath = path.join(PUBLIC_DIR, relPath);
  if (fs.existsSync(targetPath)) {
    return () => {};
  }

  const createdDirs: string[] = [];
  let currentDir = path.dirname(targetPath);
  while (currentDir.startsWith(WORKTREE_ROOT) && currentDir !== WORKTREE_ROOT && !fs.existsSync(currentDir)) {
    createdDirs.push(currentDir);
    currentDir = path.dirname(currentDir);
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content);

  return () => {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    for (const dir of createdDirs) {
      if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
        fs.rmdirSync(dir);
      }
    }
  };
}

test('design_foundation: public/styles/tokens.css exists and defines CSS custom properties', () => {
  const tokensPath = path.join(PUBLIC_DIR, 'styles', 'tokens.css');
  assert.strictEqual(fs.existsSync(tokensPath), true, 'public/styles/tokens.css must exist');
  const css = fs.readFileSync(tokensPath, 'utf8');
  assert.ok(css.trim().length > 0, 'tokens.css must not be empty');
  assert.ok(css.includes('--'), 'tokens.css must define CSS custom properties');
});

test('design_foundation: public/fonts/sailors-slant.ttf exists and is non-empty', () => {
  const fontPath = path.join(PUBLIC_DIR, 'fonts', 'sailors-slant.ttf');
  assert.strictEqual(fs.existsSync(fontPath), true, 'public/fonts/sailors-slant.ttf must exist');
  const stat = fs.statSync(fontPath);
  assert.ok(stat.size > 0, 'sailors-slant.ttf must not be empty');
});

test('design_foundation: GET /styles/tokens.css serves 200 with text/css MIME type', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/styles/tokens.css`);
    assert.strictEqual(res.status, 200);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(contentType.includes('text/css'), `Expected text/css, got "${contentType}"`);
  });
});

test('design_foundation: GET /fonts/sailors-slant.ttf serves 200 with font/ttf MIME type', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/fonts/sailors-slant.ttf`);
    assert.strictEqual(res.status, 200);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(contentType.includes('font/ttf'), `Expected font/ttf, got "${contentType}"`);
  });
});

test('design_foundation: GET /fonts/sailors-slant.ttf returns intact binary bytes', async () => {
  const expected = fs.readFileSync(path.join(PUBLIC_DIR, 'fonts', 'sailors-slant.ttf'));
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/fonts/sailors-slant.ttf`);
    assert.strictEqual(res.status, 200);
    const actual = Buffer.from(await res.arrayBuffer());
    assert.strictEqual(Buffer.compare(actual, expected), 0, 'Served .ttf bytes must match file on disk');
  });
});

test('design_foundation: server serves .woff2 files with font/woff2 MIME type', async () => {
  const cleanup = withTempPublicFile(path.join('fonts', '__test_fixture__.woff2'), Buffer.from('wOF2fixture'));
  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/fonts/__test_fixture__.woff2`);
      assert.strictEqual(res.status, 200);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      assert.ok(contentType.includes('font/woff2'), `Expected font/woff2, got "${contentType}"`);
    });
  } finally {
    cleanup();
  }
});

test('design_foundation: server serves .svg files with image/svg+xml MIME type', async () => {
  const svgContent = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"></svg>';
  const cleanup = withTempPublicFile('__test_fixture__.svg', svgContent);
  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/__test_fixture__.svg`);
      assert.strictEqual(res.status, 200);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      assert.ok(contentType.includes('image/svg+xml'), `Expected image/svg+xml, got "${contentType}"`);
    });
  } finally {
    cleanup();
  }
});

test('design_foundation: GET / serves HTML with status 200', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/`);
    assert.strictEqual(res.status, 200);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(contentType.includes('text/html'), `Expected text/html, got "${contentType}"`);
    const body = await res.text();
    assert.ok(body.toLowerCase().includes('<html'), 'Response body must contain HTML markup');
  });
});

test('design_foundation: GET /auth.html serves HTML with status 200', async () => {
  const cleanup = withTempPublicFile('auth.html', '<!doctype html><html><body>auth-fixture</body></html>');
  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/auth.html`);
      assert.strictEqual(res.status, 200);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      assert.ok(contentType.includes('text/html'), `Expected text/html, got "${contentType}"`);
      const body = await res.text();
      assert.ok(body.toLowerCase().includes('<html'), 'Response body must contain HTML markup');
    });
  } finally {
    cleanup();
  }
});

test('design_foundation: GET /app.html serves HTML with status 200', async () => {
  const cleanup = withTempPublicFile('app.html', '<!doctype html><html><body>app-fixture</body></html>');
  try {
    await withServer(async (baseUrl) => {
      const res = await fetch(`${baseUrl}/app.html`);
      assert.strictEqual(res.status, 200);
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      assert.ok(contentType.includes('text/html'), `Expected text/html, got "${contentType}"`);
      const body = await res.text();
      assert.ok(body.toLowerCase().includes('<html'), 'Response body must contain HTML markup');
    });
  } finally {
    cleanup();
  }
});

test('design_foundation: GET /api/health continues to return 200 JSON { status: "ok" }', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.strictEqual(res.status, 200);
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    assert.ok(contentType.includes('application/json'), `Expected application/json, got "${contentType}"`);
    const data = await res.json();
    assert.strictEqual(data.status, 'ok');
  });
});

test('design_foundation: GET /api/products continues to return 200 JSON array', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/products`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(Array.isArray(data), true, 'GET /api/products must return an array');
  });
});

test('design_foundation: unknown /api/* route still returns 404 instead of static HTML', async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.strictEqual(res.status, 404);
  });
});
