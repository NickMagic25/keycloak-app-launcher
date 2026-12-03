const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const reservedClaimKeys = new Set(['__proto__', 'prototype', 'constructor']);

function text(value, label, max = 160, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > max || (!allowEmpty && !value.trim())) {
    throw new Error(`Invalid ${label}`);
  }
  return value.trim();
}

export function httpsUrl(value, label = 'URL') {
  const parsed = new URL(text(value, label, 2048));
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
    throw new Error(`Invalid ${label}`);
  }
  return parsed.href;
}

export function validateConfig(value) {
  if (!isRecord(value) || value.version !== 1 || !isRecord(value.keycloak) || !Array.isArray(value.applications)) {
    throw new Error('Invalid launcher configuration');
  }
  const rawBranding = Object.hasOwn(value, 'branding') ? value.branding : {};
  if (!isRecord(rawBranding)) throw new Error('Invalid branding');
  const brandValue = (key, fallback) => Object.hasOwn(rawBranding, key) ? rawBranding[key] : fallback;
  const branding = Object.freeze({
    name: text(brandValue('name', 'App Launcher'), 'branding name'),
    subtitle: text(brandValue('subtitle', 'Your apps, in one place.'), 'branding subtitle', 400, true),
    footer: text(brandValue('footer', ''), 'branding footer', 400, true),
  });
  const issuer = new URL(httpsUrl(value.keycloak.url, 'identity URL'));
  if (issuer.search || issuer.hash) throw new Error('Invalid identity URL');
  const realm = text(value.keycloak.realm, 'realm');
  const clientId = text(value.keycloak.clientId, 'client ID');
  if (!/^[\w.-]+$/.test(realm) || /[\s\u0000-\u001f]/.test(clientId)) {
    throw new Error('Invalid identity configuration');
  }
  const rolesClaim = Object.hasOwn(value.keycloak, 'rolesClaim') ? value.keycloak.rolesClaim : 'app_roles';
  if (!claimPath(rolesClaim)) throw new Error('Invalid roles claim path');
  const ids = new Set();
  const applications = value.applications.map((app) => {
    if (!isRecord(app)) throw new Error('Invalid application');
    const id = text(app.id, 'application ID');
    if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || ids.has(id)) throw new Error('Invalid application ID');
    ids.add(id);
    const authenticated = Object.hasOwn(app, 'authenticated') ? app.authenticated : false;
    const rawRoles = Object.hasOwn(app, 'roles') ? app.roles : [];
    if (typeof authenticated !== 'boolean' || !Array.isArray(rawRoles)) {
      throw new Error('Invalid application access policy');
    }
    const roles = rawRoles.map((role) => text(role, 'application role', 255));
    return Object.freeze({
      id,
      name: text(app.name, 'application name'),
      description: text(Object.hasOwn(app, 'description') ? app.description : '', 'application description', 400, true),
      url: httpsUrl(app.url, 'application URL'),
      authenticated,
      roles: Object.freeze(roles),
    });
  });
  return Object.freeze({
    version: 1,
    branding,
    keycloak: Object.freeze({ url: issuer.href.replace(/\/$/, ''), realm, clientId, rolesClaim }),
    applications: Object.freeze(applications),
  });
}

function claimPath(path) {
  if (typeof path !== 'string' || path.length > 255 || !/^[\w-]+(?:\.[\w-]+)*$/.test(path)) return null;
  const parts = path.split('.');
  return parts.some((part) => reservedClaimKeys.has(part)) ? null : parts;
}

export function rolesFromClaims(claims, path = 'app_roles') {
  const parts = claimPath(path);
  if (!parts) return new Set();
  let current = claims;
  for (const part of parts) {
    if (!isRecord(current) || !Object.hasOwn(current, part)) return new Set();
    current = current[part];
  }
  // An invalid array invalidates the entire claim. Do not coerce values or
  // infer access from any claim other than the configured own-property path.
  return Array.isArray(current) && current.every((role) => typeof role === 'string' && role.length > 0)
    ? new Set(current) : new Set();
}

export function assignedApplications(applications, claims, authenticated, rolesClaim = 'app_roles') {
  if (authenticated !== true) return [];
  const roles = rolesFromClaims(claims, rolesClaim);
  return applications.filter((app) => app.authenticated === true || app.roles.some((role) => roles.has(role)));
}

export function searchApplications(applications, query) {
  const normalized = String(query).trim().toLocaleLowerCase();
  if (!normalized) return applications;
  return applications.filter((app) => `${app.name} ${app.description}`.toLocaleLowerCase().includes(normalized));
}

export function displayName(claims) {
  for (const candidate of [claims?.name, claims?.preferred_username]) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim().slice(0, 160);
  }
  return 'Your account';
}
