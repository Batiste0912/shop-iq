import test from 'node:test';
import assert from 'node:assert';
import http from 'node:http';

test('rest_api: server creates an HTTP server instance and responds to health check', async () => {
  const { createServer } = await import('../src/api/server.ts');
  const server = createServer();
  
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address() as { port: number };
  const port = address.port;

  try {
    const res = await fetch(`http://localhost:${port}/api/health`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.strictEqual(data.status, 'ok');
  } finally {
    server.close();
  }
});

test('rest_api: GET /api/products returns products list and POST /api/products creates a product', async () => {
  const { createServer } = await import('../src/api/server.ts');
  const server = createServer(':memory:');
  
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    // 1. GET products
    const getRes = await fetch(`http://localhost:${port}/api/products`);
    assert.strictEqual(getRes.status, 200);
    const products = await getRes.json();
    assert.ok(Array.isArray(products), 'Products must be an array');
    const initialCount = products.length;

    // 2. POST product
    const postRes = await fetch(`http://localhost:${port}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Thé Chaud Épicé de Noël',
        category: 'Boissons Chaudes',
        price: 5.50,
        cost: 1.20,
        stock: 30,
        threshold: 10,
        perishable: 1,
        expiry_date: '2026-11-20',
        sensitivity: 'Froid'
      })
    });
    assert.strictEqual(postRes.status, 201);
    const created = await postRes.json();
    assert.strictEqual(created.name, 'Thé Chaud Épicé de Noël');

    // 3. GET products again to verify persistence
    const getAgain = await fetch(`http://localhost:${port}/api/products`);
    const updatedProducts = await getAgain.json();
    assert.strictEqual(updatedProducts.length, initialCount + 1);

    // 4. DELETE product
    const delRes = await fetch(`http://localhost:${port}/api/products/${created.id}`, {
      method: 'DELETE'
    });
    assert.strictEqual(delRes.status, 200);
  } finally {
    server.close();
  }
});

test('rest_api: GET /api/context returns Boston weather and events', async () => {
  const { createServer } = await import('../src/api/server.ts');
  const server = createServer(':memory:');
  
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as { port: number }).port;

  try {
    const res = await fetch(`http://localhost:${port}/api/context`);
    assert.strictEqual(res.status, 200);
    const data = await res.json();
    assert.ok(data.weather, 'Must include weather');
    assert.ok(data.events, 'Must include events');
    assert.ok(Array.isArray(data.weather));
    assert.ok(Array.isArray(data.events));
  } finally {
    server.close();
  }
});
