import { httpsUrl, searchApplications } from './logic.js';
import { parseConfigYaml } from './config.js';
import { applyBranding } from './branding.js';
import { createSession } from './session.js';

export async function startLauncher({ createAdapter, document = globalThis.document,
  window = globalThis.window, fetch = globalThis.fetch }) {
  const byId = (id) => document.getElementById(id);
  const redirectUri = new URL('/', window.location.origin).href;
  const dashboard = byId('dashboard');
  const account = byId('account-controls');
  const status = byId('status');
  const grid = byId('app-grid');
  const search = byId('app-search');
  let assigned = [];
  let adapter;
  let session;

  function clearWorkspace() {
    assigned = [];
    grid.replaceChildren();
    dashboard.hidden = true;
    account.hidden = true;
    byId('user-name').textContent = '';
    byId('user-initial').textContent = '';
    byId('account-link').removeAttribute('href');
    search.value = '';
  }

  function showStatus(title, message, { retry = false, error = false } = {}) {
    clearWorkspace();
    status.hidden = false;
    status.classList.toggle('is-error', error);
    byId('status-title').textContent = title;
    byId('status-message').textContent = message;
    byId('retry-button').hidden = !retry;
    if (error) byId('status-title').focus({ preventScroll: true });
  }

  function showSessionError() {
    showStatus('Let’s get you signed in', 'Your session could not be confirmed. Sign in again to open your apps.',
      { retry: true, error: true });
  }

  function renderApplications() {
    const visible = searchApplications(assigned, search.value);
    const fragment = document.createDocumentFragment();
    for (const app of visible) {
      const item = document.createElement('li');
      item.className = 'app-card';
      const link = document.createElement('a');
      link.href = app.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', `${app.name} (opens in a new tab)`);
      const initial = document.createElement('span');
      initial.className = 'app-initial';
      initial.setAttribute('aria-hidden', 'true');
      initial.textContent = Array.from(app.name)[0]?.toLocaleUpperCase() || 'E';
      const name = document.createElement('h2');
      name.textContent = app.name;
      const description = document.createElement('p');
      description.className = 'app-description';
      description.textContent = app.description;
      const domain = document.createElement('span');
      domain.className = 'app-domain';
      domain.textContent = new URL(app.url).hostname;
      link.append(initial, name, description, domain);
      item.append(link);
      fragment.append(item);
    }
    grid.replaceChildren(fragment);
    byId('app-count').textContent = `${visible.length} ${visible.length === 1 ? 'app' : 'apps'}`;
    const empty = byId('empty-state');
    empty.hidden = visible.length > 0;
    byId('empty-title').textContent = assigned.length ? 'No matching apps' : 'A little quiet here';
    byId('empty-message').textContent = assigned.length
      ? 'Try another name or a shorter search.'
      : 'There are no apps assigned to your account yet. Ask your administrator to add the apps you need.';
    byId('clear-search').hidden = !assigned.length;
  }

  byId('retry-button').addEventListener('click', () => window.location.replace(redirectUri));
  search.addEventListener('input', renderApplications);
  byId('clear-search').addEventListener('click', () => {
    search.value = '';
    renderApplications();
    search.focus();
  });
  byId('theme-button').addEventListener('click', () => {
    const dark = document.documentElement.dataset.theme
      ? document.documentElement.dataset.theme === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'light' : 'dark';
    byId('theme-button').setAttribute('aria-label', `Use ${dark ? 'dark' : 'light'} appearance`);
  });
  byId('signout-button').addEventListener('click', async () => {
    try {
      // Build with the adapter before clearing its in-memory ID token. No
      // application code constructs an OAuth/OIDC logout request.
      const logoutUrl = httpsUrl(adapter.createLogoutUrl({ redirectUri }));
      session.stop();
      showStatus('Signing you out', 'Closing your workspace.');
      await adapter.clearToken();
      window.location.assign(logoutUrl);
    } catch {
      session?.expire();
      showSessionError();
    }
  });

  try {
    const response = await fetch('/config.yaml', {
      cache: 'no-store', credentials: 'omit', redirect: 'error',
      headers: { Accept: 'application/yaml, text/yaml, text/plain' }, signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('Configuration unavailable');
    const config = parseConfigYaml(await response.text());
    applyBranding(document, config.branding);
    const { rolesClaim, ...identity } = config.keycloak;
    adapter = createAdapter(identity);
    session = createSession({
      adapter, applications: config.applications, rolesClaim,
      onChecking: () => showStatus('Opening your workspace', 'Checking your session…'),
      onFailure: showSessionError,
      onReady: ({ applications, name }) => {
        const accountUrl = httpsUrl(adapter.createAccountUrl({ redirectUri }));
        assigned = applications;
        status.hidden = true;
        dashboard.hidden = false;
        account.hidden = false;
        byId('user-name').textContent = name;
        byId('user-initial').textContent = Array.from(name)[0]?.toLocaleUpperCase() || 'E';
        byId('account-link').href = accountUrl;
        renderApplications();
      },
    });
    adapter.onAuthLogout = session.expire;
    adapter.onAuthRefreshError = session.expire;
    adapter.onAuthError = session.expire;
    adapter.onTokenExpired = () => { void session.refresh(true); };
    const authenticated = await adapter.init({
      flow: 'standard', pkceMethod: 'S256', responseMode: 'fragment',
      redirectUri, scope: 'profile email', useNonce: true,
      checkLoginIframe: false, enableLogging: false,
    });
    // Using the adapter's explicit login keeps clearToken() from starting a
    // new redirect loop after a refresh error, so the retry state stays usable.
    if (!authenticated) {
      await adapter.login({ redirectUri });
      return;
    }
    await session.start();
    const refresh = () => {
      if (document.visibilityState === 'visible') void session.refresh(true);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pagehide', () => {
      session.stop();
      clearWorkspace();
      void adapter.clearToken();
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) window.location.replace(redirectUri);
    });
  } catch {
    session?.expire();
    if (adapter) {
      void adapter.clearToken();
      showSessionError();
    } else {
      showStatus('We couldn’t open your workspace', 'Please try signing in again. If this continues, contact your administrator.',
        { retry: true, error: true });
    }
  }
}
