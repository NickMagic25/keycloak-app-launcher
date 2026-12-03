import test from 'node:test';
import assert from 'node:assert/strict';
import { assignedApplications, displayName, httpsUrl, searchApplications, validateConfig } from '../src/logic.js';

const config = () => ({
  version: 1,
  keycloak: { url: 'https://sso.example.test', realm: 'home', clientId: 'app-launcher' },
  applications: [
    { id: 'account', name: 'Account', description: 'Your account settings.', url: 'https://sso.example.test/realms/home/account/', authenticated: true, roles: [] },
    { id: 'romm', name: 'RomM', description: 'Your game library.', url: 'https://romm.example.test', authenticated: false, roles: ['romm-admin', 'romm-viewer'] },
    { id: 'grafana', name: 'Grafana', description: 'Metrics and dashboards.', url: 'https://grafana.example.test', authenticated: false, roles: ['grafana-admin'] },
  ],
});
const ids = (apps) => apps.map((app) => app.id);

test('unauthenticated users see no applications, including authenticated-only entries', () => {
  assert.deepEqual(assignedApplications(validateConfig(config()).applications, { app_roles: ['romm-admin'] }, false), []);
});

test('only authenticated entries or an exact configured role grant visibility', () => {
  const apps = validateConfig(config()).applications;
  assert.deepEqual(ids(assignedApplications(apps, { app_roles: ['romm-viewer', 'other-admin'] }, true)), ['account', 'romm']);
  assert.deepEqual(ids(assignedApplications(apps, { app_roles: ['super-admin'], realm_access: { roles: ['grafana-admin'] } }, true)), ['account']);
});

test('every malformed or missing app_roles claim hides all role-gated apps', () => {
  const apps = validateConfig(config()).applications;
  for (const claims of [undefined, null, {}, [], { app_roles: null }, { app_roles: 'romm-admin' },
    { app_roles: { 0: 'romm-admin' } }, { app_roles: ['romm-admin', null] }, { app_roles: ['romm-admin', 1] },
    { app_roles: ['romm-admin', ''] }, Object.create({ app_roles: ['romm-admin'] })]) {
    assert.deepEqual(ids(assignedApplications(apps, claims, true)), ['account']);
  }
});

test('role comparison never accepts prefixes, wildcard strings, or different case', () => {
  const apps = validateConfig(config()).applications;
  for (const role of ['*', 'romm-*', 'romm', 'ROMM-ADMIN', ' romm-admin']) {
    assert.deepEqual(ids(assignedApplications(apps, { app_roles: [role] }, true)), ['account']);
  }
});

test('unsafe URLs, embedded credentials, and relative URLs are rejected', () => {
  for (const url of ['http://romm.example.test', '//romm.example.test', '/app', 'javascript:alert(1)',
    'data:text/html,app', 'https://name:secret@romm.example.test', 'https://name@romm.example.test']) {
    assert.throws(() => httpsUrl(url));
    const raw = config(); raw.applications[1].url = url;
    assert.throws(() => validateConfig(raw));
  }
});

test('identity configuration cannot contain URL queries, fragments, or a malformed realm', () => {
  for (const override of [{ url: 'http://sso.example.test' }, { url: 'https://sso.example.test/?secret=x' },
    { url: 'https://sso.example.test/#x' }, { realm: '../master' }, { clientId: 'has\nnewline' }]) {
    const raw = config(); Object.assign(raw.keycloak, override);
    assert.throws(() => validateConfig(raw));
  }
});

test('malformed access policies and duplicate app IDs fail configuration validation', () => {
  for (const override of [{ authenticated: 'true' }, { authenticated: null }, { roles: 'romm-admin' },
    { roles: [false] }, { roles: [''] }, { id: 'account' }, { id: '../romm' }]) {
    const raw = config(); Object.assign(raw.applications[1], override);
    assert.throws(() => validateConfig(raw));
  }
});

test('configuration is normalized without mutating input or retaining unknown values', () => {
  const raw = config(); raw.keycloak.url += '/'; raw.unused = 'ignored';
  const result = validateConfig(raw);
  assert.equal(result.keycloak.url, 'https://sso.example.test');
  assert.equal(result.applications[1].url, 'https://romm.example.test/');
  assert.equal(result.unused, undefined);
  assert.ok(Object.isFrozen(result.applications[1].roles));
  assert.equal(raw.applications[1].url, 'https://romm.example.test');
});

test('search works only against already-assigned apps and their descriptions', () => {
  const assigned = assignedApplications(validateConfig(config()).applications, { app_roles: ['romm-viewer'] }, true);
  assert.deepEqual(ids(searchApplications(assigned, ' GaMe ')), ['romm']);
  assert.deepEqual(searchApplications(assigned, 'Grafana'), []);
  assert.equal(searchApplications(assigned, '').length, 2);
});

test('display names use string claims and fall back safely', () => {
  assert.equal(displayName({ name: ' Alex ', preferred_username: 'alex' }), 'Alex');
  assert.equal(displayName({ name: {}, preferred_username: 'alex' }), 'alex');
  assert.equal(displayName({ name: null }), 'Your account');
});
