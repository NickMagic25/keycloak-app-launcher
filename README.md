# Keycloak App Launcher

A small, static homepage for the apps available to a Keycloak user. Configure
links, visibility and branding in one YAML file. Run the published container or
serve the built files behind your own HTTPS web server.

The launcher uses Keycloak's official JavaScript adapter with authorization code
flow, S256 PKCE and nonce checking. It supports the sign-in methods configured
in your realm, including passkeys and security keys. No database, client secret
or backend API is needed.

## Run with Docker Compose

1. Download [compose.yaml](compose.yaml) and [config.example.yaml](config.example.yaml).
2. Copy `config.example.yaml` to `config.yaml` and set your Keycloak details and app links.
3. Configure a public Keycloak client as described below.
4. Run `docker compose up -d` and put an HTTPS reverse proxy in front of port 8080.

The Compose file binds the container to `127.0.0.1:8080`, runs as user 101 with a
read-only root filesystem, and mounts only the YAML file. `/tmp` is temporary
writable storage. The image is published for Linux amd64 and arm64:

```text
ghcr.io/nickmagic25/keycloak-app-launcher:v0.1.0
```

For another container runtime, mount your file at
`/usr/share/nginx/html/config.yaml`, expose port 8080, and provide writable
`/tmp`. Keep the image's other web assets in place. Pin a release or image digest
for production; `latest` follows the newest stable release.

## Configure the homepage

```yaml
version: 1
branding:
  name: My Apps
  subtitle: Your apps, in one place.
keycloak:
  url: https://sso.example.com
  realm: example
  clientId: app-launcher
  rolesClaim: app_roles
applications:
  - id: dashboards
    name: Dashboards
    description: Metrics and observability.
    url: https://dashboards.example.com/
    authenticated: true
  - id: library
    name: Library
    description: Your media collection.
    url: https://library.example.com/
    roles: [library-admin, library-viewer]
```

`authenticated: true` shows a link to every signed-in user. Otherwise, at least
one entry in `roles` must exactly match a role in the configured access-token
claim. If both are omitted, the app stays hidden. These policies are an OR:
setting `authenticated: true` means everyone signed in can see that link, even
when `roles` is also present. Composite role expansion comes from Keycloak.

`rolesClaim` defaults to `app_roles`. You can use a nested path such as
`realm_access.roles` or `resource_access.my-client.roles`. Every path segment
must be an object's own property; missing, malformed and inherited claims hide
role-gated links. The launcher never infers access from a username or treats a
role name as a wildcard.

Branding accepts `name`, `subtitle` and `footer`. Empty application lists are
valid. Application links and the Keycloak URL must use HTTPS without embedded
credentials. The Keycloak URL must not include a query string or fragment.
YAML 1.2 is required; duplicate keys, multiple documents, custom tags and aliases
are rejected. Configuration is limited to 256 KiB of text.

This configuration is delivered to browsers and is public metadata. Do not add
passwords, client secrets or API tokens. Link visibility does not grant or deny
access to a target service: each app must enforce its own authorization.

A [JSON Schema](config.schema.json) is available for editor completion. The
runtime validator also checks URL safety, duplicate app IDs and role-claim paths.
After installing the locked dependencies, validate a file with the same parser
used by the browser:

```sh
npm ci --ignore-scripts
npm run validate-config -- /path/to/config.yaml
```

To check configuration in a GitHub Actions workflow, check out your repository
and use the bundled validation action (pin a commit in production):

```yaml
- uses: actions/checkout@v7
- uses: NickMagic25/keycloak-app-launcher@v0.1.0
  with:
    config: path/to/config.yaml
```

The browser fetches `/config.yaml` on each page load. Reload after editing a
mounted file; with Kubernetes, use a hashed ConfigMap to trigger a rollout.

## Configure Keycloak

Create an OpenID Connect client for the launcher:

- Turn **Client authentication** off: this must be a public client.
- Enable **Standard flow**. Disable implicit flow, direct access grants and service accounts.
- Require **PKCE S256**.
- Set the exact valid redirect URI to your launcher's root, for example `https://apps.example.com/`.
- Set **Web origins** to its origin, for example `https://apps.example.com`.
- Allow the same root URL as a post-logout redirect.
- Include the `basic`, `profile` and `email` scopes.

For a dedicated `app_roles` claim, add a multivalued **User Realm Role** protocol
mapper to the client's dedicated scope. Set the token claim name to `app_roles`
and enable it in the access token. Disable **Full scope allowed**, then add only
the app roles the launcher needs to the client's role scope mappings. Include
each individual role that may be inherited from a composite administrator role.

If you use Keycloak's standard `roles` client scope instead, set
`rolesClaim: realm_access.roles` and restrict the client's role scope mappings
accordingly. A missing or empty role claim is safe: only links explicitly marked
`authenticated: true` remain visible. The launcher itself requests
`openid profile email`; the role mapper should belong to a default client scope
or the client's dedicated scope.

HTTPS is required in production. For local development, browsers allow Web
Crypto on `http://localhost`; register its exact origin and root redirect in a
separate development client. The configured Keycloak and target-app URLs still
use HTTPS. The realm controls enrollment, MFA and sign-in policy; the launcher
does not weaken or replace those settings.

## Kubernetes

Create a ConfigMap with a `config.yaml` key and mount that key at
`/usr/share/nginx/html/config.yaml` with `subPath`. Mount an `emptyDir` at `/tmp`.
Use port 8080 and `/healthz` for probes. The published image supports a read-only
root, non-root user 101, dropped Linux capabilities and no service account token.

A small reusable deployment example is provided in [examples/kubernetes.yaml](examples/kubernetes.yaml).
Configure your own Gateway or Ingress and certificate for the launcher hostname.
The app has no Kubernetes API dependency.

## Build and test

Node 22 or later and Docker are needed for the full test suite:

```sh
npm ci --ignore-scripts
npm test
npm run validate-config -- config.example.yaml
npm run build
npm run build:check
docker build -t keycloak-app-launcher:test .
bash scripts/test-container.sh keycloak-app-launcher:test
```

The build creates exactly `dist/index.html`, `dist/app.js` and `dist/app.css`.
Both the Keycloak adapter and YAML parser are bundled locally with their license
notices. No external scripts, fonts, icons or styles are loaded. You can host
these files and `config.yaml` on another static web server; reproduce the cache
and security headers from [nginx.conf](nginx.conf), especially `no-store` for the
configuration and document. A restrictive same-origin script policy is required.
The bundled server permits HTTPS identity-server connections through its CSP.

Tokens stay in adapter memory. App assignments refresh before the first render,
every 30 seconds and when the tab regains focus. Session failures and logout
clear the catalogue and identity. No app tokens are sent to the static server.

GitHub Actions tests source and the hardened container on pushes and pull
requests. Stable `vMAJOR.MINOR.PATCH` tags publish a multiarch GHCR image with
provenance and an SBOM. Releases also provide a static-site archive.

## License

Apache License 2.0. The bundled Keycloak adapter uses Apache 2.0, and the bundled
`yaml` library uses ISC. See [LICENSE](LICENSE), [NOTICE](NOTICE) and the license
notices embedded in the browser bundle.
