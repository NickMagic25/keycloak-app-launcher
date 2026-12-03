import test from 'node:test';
import assert from 'node:assert/strict';
import { applyBranding } from '../src/branding.js';
import { parseConfigYaml } from '../src/config.js';
import { startLauncher } from '../src/app.js';

function mockDocument() {
  const nodes = new Map();
  function getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, {
      textContent: '', hidden: false, value: '', attributes: {}, children: [],
      set innerHTML(_) { throw new Error('Unsafe HTML assignment'); },
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; },
      addEventListener() {}, focus() {},
      replaceChildren(...children) { this.children = children; },
      classList: { toggle() {} },
    });
    return nodes.get(id);
  }
  return { title: '', documentElement: { dataset: {} }, getElementById };
}

test('branding is rendered as literal text, including markup-shaped values', () => {
  const document = mockDocument();
  const branding = {
    name: '<img src=x onerror=alert(1)>',
    subtitle: '</p><script>alert(1)</script>',
    footer: '<a href="javascript:alert(1)">Open</a>',
  };
  applyBranding(document, branding);
  assert.equal(document.title, branding.name);
  assert.equal(document.getElementById('brand-name').textContent, branding.name);
  assert.equal(document.getElementById('workspace-description').textContent, branding.subtitle);
  assert.equal(document.getElementById('page-description').attributes.content, branding.subtitle);
  assert.equal(document.getElementById('footer-message').textContent, branding.footer);
  assert.equal(document.getElementById('footer-message').hidden, false);
});

test('default footer stays hidden and default brand is generic', () => {
  const config = parseConfigYaml(`version: 1
keycloak: { url: https://identity.example.test, realm: home, clientId: launcher }
applications: []`);
  const document = mockDocument();
  applyBranding(document, config.branding);
  assert.equal(document.getElementById('footer-message').hidden, true);
  assert.equal(document.getElementById('brand-name').textContent, 'App Launcher');
});

test('a bad YAML response fails before authentication and never attempts a JSON fallback', async () => {
  const document = mockDocument();
  let adapterCreated = false;
  const requests = [];
  await startLauncher({
    document,
    window: { location: { origin: 'https://apps.example.test' } },
    createAdapter: () => { adapterCreated = true; throw new Error('Must not authenticate'); },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { ok: true, text: async () => 'version: [', json: () => { throw new Error('JSON fallback used'); } };
    },
  });
  assert.equal(adapterCreated, false);
  assert.deepEqual(requests.map((request) => request.url), ['/config.yaml']);
  assert.match(requests[0].options.headers.Accept, /yaml/);
  assert.equal(document.getElementById('dashboard').hidden, true);
  assert.equal(document.getElementById('account-controls').hidden, true);
  assert.equal(document.getElementById('app-grid').children.length, 0);
  assert.equal(document.getElementById('retry-button').hidden, false);
});
