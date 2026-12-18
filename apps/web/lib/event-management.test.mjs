import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');

// Load the same TypeScript API module used by the pages without adding a test
// framework to the web app's dependency tree.
require.extensions['.ts'] = (module, filename) => {
  const source = readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  module._compile(compiled.outputText, filename);
};

const { adminEventApi, organizerEventApi } = require('./event-management.ts');

async function withApiResponse(responseBody, run) {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    requests.push({ url: String(input), init });
    return new Response(JSON.stringify(responseBody), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await run(requests);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test('organizer dashboard/list requests use the authenticated organizer collection and query filters', async () => {
  const response = { items: [], page: 2, pageSize: 10, total: 0, totalPages: 1 };
  await withApiResponse(response, async (requests) => {
    const query = new URLSearchParams({ page: '2', pageSize: '10', search: 'arts & tech' });
    const result = await organizerEventApi.list(query);

    assert.deepEqual(result, response);
    assert.equal(requests[0].url, '/api/organizer/events?page=2&pageSize=10&search=arts+%26+tech');
    assert.equal(requests[0].init.method, 'GET');
  });
});

test('organizer event details are loaded from the organizer-owned detail endpoint', async () => {
  await withApiResponse({ event: { id: 'event-1' } }, async (requests) => {
    await organizerEventApi.detail('event-1');
    assert.equal(requests[0].url, '/api/organizer/events/event-1');
    assert.equal(requests[0].init.method, 'GET');
  });
});

test('event creation posts access settings to the organizer API without an organizerId field', async () => {
  await withApiResponse({ event: { id: 'event-1' } }, async (requests) => {
    const payload = {
      title: 'Campus workshop',
      access: 'EXTERNAL_ALLOWED',
      ticketTypes: [{ name: 'General', price: 0, quantity: 25 }],
    };
    await organizerEventApi.create(payload);

    assert.equal(requests[0].url, '/api/organizer/events');
    assert.equal(requests[0].init.method, 'POST');
    assert.deepEqual(JSON.parse(requests[0].init.body), payload);
    assert.equal('organizerId' in JSON.parse(requests[0].init.body), false);
  });
});

test('event editing sends updated access settings to the organizer-owned event route', async () => {
  await withApiResponse({ event: { id: 'event-1' } }, async (requests) => {
    const payload = { access: 'OPEN_TO_ALL' };
    await organizerEventApi.update('event-1', payload);

    assert.equal(requests[0].url, '/api/organizer/events/event-1');
    assert.equal(requests[0].init.method, 'PATCH');
    assert.deepEqual(JSON.parse(requests[0].init.body), payload);
  });
});

test('the shared form and detail APIs retain the existing administrator event namespace', async () => {
  await withApiResponse({ event: { id: 'event-1' } }, async (requests) => {
    await adminEventApi.create({ title: 'Admin event', access: 'INSTITUTION_ONLY' });
    await adminEventApi.detail('event-1');
    await adminEventApi.update('event-1', { title: 'Updated admin event' });
    await adminEventApi.setStatus('event-1', 'publish');
    await adminEventApi.remove('event-1');
    await adminEventApi.removePoster('event-1');

    assert.equal(requests[0].url, '/api/admin/events');
    assert.equal(requests[0].init.method, 'POST');
    assert.equal(requests[1].url, '/api/admin/events/event-1');
    assert.equal(requests[1].init.method, 'GET');
    assert.equal(requests[2].url, '/api/admin/events/event-1');
    assert.equal(requests[2].init.method, 'PATCH');
    assert.equal(requests[3].url, '/api/admin/events/event-1/publish');
    assert.equal(requests[3].init.method, 'PATCH');
    assert.equal(requests[4].url, '/api/admin/events/event-1');
    assert.equal(requests[4].init.method, 'DELETE');
    assert.equal(requests[5].url, '/api/admin/events/event-1/poster');
    assert.equal(requests[5].init.method, 'DELETE');
  });
});

test('organizer status changes stay inside the organizer API namespace', async () => {
  await withApiResponse({ event: { id: 'event-1' } }, async (requests) => {
    for (const [index, action] of ['publish', 'unpublish', 'cancel'].entries()) {
      await organizerEventApi.setStatus('event-1', action);
      assert.equal(requests[index].url, `/api/organizer/events/event-1/${action}`);
      assert.equal(requests[index].init.method, 'PATCH');
    }
  });
});
