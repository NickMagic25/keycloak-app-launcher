import { assignedApplications, displayName } from './logic.js';

export function createSession({ adapter, applications, rolesClaim = 'app_roles', onReady, onChecking, onFailure,
  schedule = setInterval, cancel = clearInterval }) {
  let stopped = false;
  let pending;
  let timer;

  function stop() {
    stopped = true;
    if (timer !== undefined) cancel(timer);
  }

  function expire() {
    if (stopped) return;
    stop();
    onFailure();
    // Clear tokens even on transient network failure: a stale list must not
    // remain visible while we can no longer confirm the authenticated session.
    void Promise.resolve(adapter.clearToken()).catch(() => {});
  }

  function refresh(conceal = false) {
    if (stopped) return Promise.resolve(false);
    if (conceal) onChecking();
    if (pending) return pending;
    pending = (async () => {
      try {
        // Force refresh so removed assignments are reflected within 30 seconds,
        // rather than waiting for the previous access token's expiry.
        await adapter.updateToken(-1);
        if (stopped) {
          // A refresh may finish after logout/pagehide already cleared tokens.
          // Clear the newly returned values as well as keeping the UI hidden.
          await adapter.clearToken();
          return false;
        }
        if (!adapter.authenticated || !adapter.token || !adapter.tokenParsed || adapter.isTokenExpired(0)) {
          throw new Error('Session unavailable');
        }
        onReady({
          applications: assignedApplications(applications, adapter.tokenParsed, true, rolesClaim),
          name: displayName(adapter.tokenParsed),
        });
        return true;
      } catch {
        expire();
        return false;
      } finally {
        pending = undefined;
      }
    })();
    return pending;
  }

  return {
    refresh,
    expire,
    stop,
    async start() {
      if (await refresh(true)) timer = schedule(() => { void refresh(); }, 30_000);
    },
  };
}
