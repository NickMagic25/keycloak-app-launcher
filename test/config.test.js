import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConfigYaml } from '../src/config.js';
import { assignedApplications, validateConfig } from '../src/logic.js';

const yaml = `version: 1
keycloak:
  url: https://identity.example.test
  realm: home
  clientId: app-launcher
applications: []
`;

test('minimal YAML uses safe generic branding, claim, and empty-catalog defaults', () => {
  const config = parseConfigYaml(yaml);
  assert.equal(config.version, 1);
  assert.deepEqual(config.branding, { name: 'App Launcher', subtitle: 'Your apps, in one place.', footer: '' });
  assert.equal(config.keycloak.rolesClaim, 'app_roles');
  assert.deepEqual(config.applications, []);
});

test('app defaults never grant access without an explicit policy', () => {
  const config = parseConfigYaml(yaml.replace('applications: []', `applications:
  - id: docs
    name: Documentation
    url: https://docs.example.test`));
  assert.equal(config.applications[0].authenticated, false);
  assert.deepEqual(config.applications[0].roles, []);
  assert.equal(config.applications[0].description, '');
  assert.deepEqual(assignedApplications(config.applications, { app_roles: ['admin'] }, true), []);
});

test('schema version 1 is required as a number', () => {
  for (const source of [yaml.replace('version: 1\n', ''), yaml.replace('version: 1', 'version: 2'),
    yaml.replace('version: 1', 'version: "1"'), yaml.replace('version: 1', 'version: true')]) {
    assert.throws(() => parseConfigYaml(source));
  }
});

test('malformed YAML, duplicate keys, multiple documents, and unsupported tags hard-fail', () => {
  for (const source of ['keycloak: [', 'hello', '- first\n- second', `${yaml}\n---\nversion: 1`,
    yaml.replace('version: 1', 'version: 1\nversion: 1'),
    yaml.replace('  realm: home', '  realm: home\n  realm: other'),
    `${yaml}extra: !unsafe value\n`, `%YAML 1.1\n---\n${yaml}`]) {
    assert.throws(() => parseConfigYaml(source));
  }
});

test('aliases are prohibited even inside otherwise unused metadata', () => {
  for (const extra of [
    'anchor: &role viewer\nreference: *role\n',
    'anchor: &roles [viewer, admin]\nreference: *roles\n',
    'anchor: &recursive [*recursive]\n',
    'anchor: &base { role: viewer }\nreference: { <<: *base }\n',
  ]) assert.throws(() => parseConfigYaml(`${yaml}${extra}`));
});

test('oversized YAML is rejected before parsing', () => {
  assert.throws(() => parseConfigYaml(`${yaml}#${'x'.repeat(262_144)}`));
});

test('explicit null or malformed optional fields do not silently use defaults', () => {
  for (const source of [`${yaml}branding: null`, `${yaml}branding: { name: '' }`, `${yaml}branding: { subtitle: true }`,
    yaml.replace('  realm: home', '  realm: home\n  rolesClaim: null')]) {
    assert.throws(() => parseConfigYaml(source));
  }
  const config = parseConfigYaml(yaml);
  for (const override of [{ authenticated: null }, { roles: null }, { description: null }]) {
    assert.throws(() => validateConfig({ ...config, applications: [
      { id: 'docs', name: 'Docs', url: 'https://docs.example.test', ...override },
    ] }));
  }
});

test('configured nested role paths use own properties at every level', () => {
  const config = parseConfigYaml(yaml.replace('  realm: home', '  realm: home\n  rolesClaim: resource_access.launcher.roles'));
  const apps = [{ id: 'admin', authenticated: false, roles: ['app-admin'] }];
  const visible = (claims) => assignedApplications(apps, claims, true, config.keycloak.rolesClaim);
  assert.deepEqual(visible({ resource_access: { launcher: { roles: ['app-admin'] } } }), apps);
  assert.deepEqual(visible({ app_roles: ['app-admin'] }), []);
  assert.deepEqual(visible(Object.create({ resource_access: { launcher: { roles: ['app-admin'] } } })), []);
  assert.deepEqual(visible({ resource_access: Object.create({ launcher: { roles: ['app-admin'] } }) }), []);
  assert.deepEqual(visible({ resource_access: { launcher: Object.create({ roles: ['app-admin'] }) } }), []);
  assert.deepEqual(visible({ resource_access: { launcher: { roles: ['app-admin', null] } } }), []);
  assert.deepEqual(visible({ resource_access: [] }), []);
});

test('prototype-sensitive or malformed claim paths are rejected and fail closed at runtime', () => {
  const config = parseConfigYaml(yaml);
  for (const rolesClaim of ['__proto__.roles', 'claims.__proto__', 'constructor.roles', 'claims.prototype.roles',
    'claims.constructor.roles', '', '.app_roles', 'claims..roles', 'claims.roles.', 'claims[roles]', 'claims roles']) {
    assert.throws(() => validateConfig({ ...config, keycloak: { ...config.keycloak, rolesClaim } }));
    assert.deepEqual(assignedApplications([{ id: 'admin', roles: ['admin'], authenticated: false }],
      { app_roles: ['admin'] }, true, rolesClaim), []);
  }
});
