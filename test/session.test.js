import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../src/session.js';

function fixture(overrides = {}, rolesClaim = 'app_roles') {
  const events = [];
  const adapter = {
    authenticated: true, token: 'test-in-memory-token', tokenParsed: { name: 'Test person', app_roles: ['romm-viewer'] },
    isTokenExpired: () => false,
    updateToken: async (validity) => { events.push(['refresh', validity]); return true; },
    clearToken: async () => { events.push(['clear']); adapter.token = undefined; adapter.authenticated = false; },
    ...overrides,
  };
  let tick;
  const session = createSession({
    adapter, rolesClaim,
    applications: [{ id: 'romm', authenticated: false, roles: ['romm-viewer'] }, { id: 'account', authenticated: true, roles: [] }],
    onReady: (value) => events.push(['ready', value]),
    onChecking: () => events.push(['checking']),
    onFailure: () => events.push(['failure']),
    schedule: (callback, delay) => { tick = callback; events.push(['schedule', delay]); return 1; },
    cancel: (id) => events.push(['cancel', id]),
  });
  return { adapter, session, events, tick: () => tick() };
}

test('initial dashboard render waits for a forced token refresh', async () => {
  const f = fixture();
  await f.session.start();
  assert.deepEqual(f.events.map((event) => event[0]), ['checking', 'refresh', 'ready', 'schedule']);
  assert.equal(f.events[1][1], -1);
  assert.equal(f.events[3][1], 30_000);
  assert.deepEqual(f.events[2][1].applications.map((app) => app.id), ['romm', 'account']);
});

test('role revocation is recomputed on the next refresh', async () => {
  const f = fixture(); await f.session.start();
  f.adapter.tokenParsed.app_roles = [];
  await f.session.refresh();
  assert.deepEqual(f.events.filter((event) => event[0] === 'ready').at(-1)[1].applications.map((app) => app.id), ['account']);
});

test('a configured nested claim is used on every refresh without top-level fallback', async () => {
  const f = fixture({ tokenParsed: { name: 'Test person', claims: { roles: ['romm-viewer'] }, app_roles: ['romm-viewer'] } }, 'claims.roles');
  await f.session.start();
  assert.deepEqual(f.events.filter((event) => event[0] === 'ready').at(-1)[1].applications.map((app) => app.id), ['romm', 'account']);
  f.adapter.tokenParsed.claims.roles = [];
  await f.session.refresh();
  assert.deepEqual(f.events.filter((event) => event[0] === 'ready').at(-1)[1].applications.map((app) => app.id), ['account']);
});

test('malformed refreshed claims remove role-gated cards', async () => {
  const f = fixture(); await f.session.start();
  f.adapter.tokenParsed.app_roles = ['romm-viewer', {}];
  await f.session.refresh();
  assert.deepEqual(f.events.filter((event) => event[0] === 'ready').at(-1)[1].applications.map((app) => app.id), ['account']);
});

test('refresh failure hides content, clears tokens, and stops polling', async () => {
  const f = fixture(); await f.session.start();
  f.adapter.updateToken = async () => { throw new Error('network unavailable'); };
  assert.equal(await f.session.refresh(true), false);
  assert.equal(f.adapter.token, undefined);
  assert.deepEqual(f.events.slice(-4).map((event) => event[0]), ['checking', 'cancel', 'failure', 'clear']);
  const count = f.events.length;
  await f.session.refresh();
  assert.equal(f.events.length, count);
});

test('an expired or unauthenticated adapter cannot publish cards despite refresh success', async () => {
  for (const override of [{ authenticated: false }, { token: undefined }, { tokenParsed: undefined }, { isTokenExpired: () => true }]) {
    const f = fixture(override); await f.session.start();
    assert.equal(f.events.some((event) => event[0] === 'ready'), false);
    assert.equal(f.events.some((event) => event[0] === 'failure'), true);
    assert.equal(f.events.some((event) => event[0] === 'schedule'), false);
  }
});

test('a response finishing after logout never restores apps', async () => {
  let resolve;
  const f = fixture({ updateToken: () => new Promise((done) => { resolve = done; }) });
  const pending = f.session.refresh(true);
  f.session.stop(); resolve(true);
  assert.equal(await pending, false);
  assert.equal(f.events.some((event) => event[0] === 'ready'), false);
  assert.equal(f.adapter.token, undefined);
});

test('a late refresh cannot repopulate tokens after expiration cleared them', async () => {
  let resolve;
  const f = fixture();
  f.adapter.updateToken = () => new Promise((done) => {
    resolve = () => { f.adapter.token = 'late-in-memory-token'; f.adapter.authenticated = true; done(true); };
  });
  const pending = f.session.refresh();
  f.session.expire();
  await Promise.resolve();
  assert.equal(f.adapter.token, undefined);
  resolve();
  assert.equal(await pending, false);
  assert.equal(f.adapter.token, undefined);
  assert.equal(f.events.some((event) => event[0] === 'ready'), false);
});

test('simultaneous focus and periodic checks share a single refresh', async () => {
  let resolve;
  let calls = 0;
  const f = fixture({ updateToken: () => { calls += 1; return new Promise((done) => { resolve = done; }); } });
  const a = f.session.refresh();
  const b = f.session.refresh(true);
  assert.equal(calls, 1);
  assert.equal(f.events.some((event) => event[0] === 'checking'), true);
  resolve(true);
  assert.deepEqual(await Promise.all([a, b]), [true, true]);
  assert.equal(f.events.filter((event) => event[0] === 'ready').length, 1);
});

test('logout callback recursion clears tokens and reports failure only once', () => {
  const f = fixture();
  f.adapter.clearToken = () => { f.events.push(['clear']); f.session.expire(); };
  f.session.expire();
  assert.deepEqual(f.events.map((event) => event[0]), ['failure', 'clear']);
});
