import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { createApp } from '../../app.js';
import { getDb, initDb } from '../../db/index.js';
import { mintDashboardToken } from '../helpers/auth.js';

let app: Express;
let dashboardToken = '';

async function patchFreeRouting(id: string | number, body: unknown, token = dashboardToken) {
  const server = app.listen(0, '127.0.0.1');
  if (!server.listening) await new Promise<void>(resolve => server.once('listening', resolve));
  const address = server.address() as { port: number };

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/models/${id}/free-routing`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as any };
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

describe('PATCH /api/models/:id/free-routing', () => {
  let modelId: number;

  beforeAll(() => {
    process.env.ENCRYPTION_KEY = '0'.repeat(64);
    initDb(':memory:');
    app = createApp();
    dashboardToken = mintDashboardToken();

    const inserted = getDb().prepare(`
      INSERT INTO models (
        platform, model_id, display_name, intelligence_rank, speed_rank, size_label, enabled
      ) VALUES ('groq', 'free-routing-api-test', 'Free routing API test', 9999, 9999, 'Small', 1)
    `).run();
    modelId = Number(inserted.lastInsertRowid);
  });

  afterAll(() => {
    // The in-memory database is owned by this test process; no persistent state
    // or provider credentials are changed by these endpoint tests.
  });

  it('requires dashboard authentication', async () => {
    const response = await patchFreeRouting(modelId, { approved: true }, '');
    expect(response.status).toBe(401);
  });

  it('rejects invalid, non-positive and non-integer model ids', async () => {
    for (const id of ['0', '-1', '1.5', 'not-a-number']) {
      const response = await patchFreeRouting(id, { approved: true });
      expect(response.status, `id=${id}`).toBe(400);
      expect(response.body.error.message).toBe('Invalid id');
    }
  });

  it('rejects missing, non-boolean and additional body properties', async () => {
    for (const body of [{}, { approved: 'true' }, { approved: 1 }, { approved: true, source: 'verified' }]) {
      const response = await patchFreeRouting(modelId, body);
      expect(response.status).toBe(400);
      expect(response.body.error.message).toBeTruthy();
    }
  });

  it('returns 404 for an unknown model id', async () => {
    const response = await patchFreeRouting(2_000_000_000, { approved: true });
    expect(response.status).toBe(404);
    expect(response.body.error.message).toContain('Unknown model');
  });

  it('approves and revokes a model, persists both states, and exposes the flag in GET /api/models', async () => {
    const approved = await patchFreeRouting(modelId, { approved: true });
    expect(approved).toEqual({
      status: 200,
      body: { id: modelId, freeRoutingApproved: true },
    });
    expect((getDb().prepare('SELECT free_routing_approved FROM models WHERE id = ?')
      .get(modelId) as { free_routing_approved: number }).free_routing_approved).toBe(1);

    const listedServer = app.listen(0, '127.0.0.1');
    if (!listedServer.listening) await new Promise<void>(resolve => listedServer.once('listening', resolve));
    const address = listedServer.address() as { port: number };
    try {
      const listed = await fetch(`http://127.0.0.1:${address.port}/api/models`, {
        headers: { Authorization: `Bearer ${dashboardToken}` },
      });
      expect(listed.status).toBe(200);
      const models = await listed.json() as Array<{ id: number; freeRoutingApproved: boolean }>;
      expect(models.find(model => model.id === modelId)?.freeRoutingApproved).toBe(true);
    } finally {
      await new Promise<void>((resolve, reject) => listedServer.close(error => error ? reject(error) : resolve()));
    }

    const revoked = await patchFreeRouting(modelId, { approved: false });
    expect(revoked).toEqual({
      status: 200,
      body: { id: modelId, freeRoutingApproved: false },
    });
    expect((getDb().prepare('SELECT free_routing_approved FROM models WHERE id = ?')
      .get(modelId) as { free_routing_approved: number }).free_routing_approved).toBe(0);
  });
});
