# Owner-only website access

The server checks access **before** serving the application, static files, audio,
documents and APIs. A React login screen alone would not provide this protection.
The Netlify Edge function covers `/*`, runs before redirects and calls downstream
content only after checking the signed session. Its error policy is `fail`.

## Activate on Netlify

1. In the Netlify project that serves your domain, open **Project configuration →
   Environment variables**. Set `KNOWLEDGE_OWNER_EMAIL` to your own login address
   and `KNOWLEDGE_OWNER_PASSWORD` to a unique random password of at least 20
   characters. Use runtime **Functions** scope, for production and any deploy
   preview or branch context you intend to use. Never prefix these with `VITE_`.
   Do not paste the password into chat, source code or GitHub.
2. Merge/deploy the access-control change using the repository's `netlify.toml`.
   Confirm the deployment includes the `private-site` Edge function on `/*`.
   Uploading only `dist/` to a static host does **not** deploy this protection.
3. Open `/knowledge` in a fresh private browser window. It must show `/login`,
   never the dashboard. Missing/weak owner configuration must return **503** with
   only a generic setup message. Fix the server configuration rather than removing
   the access check.
4. Verify the correct owner credentials open the app and incorrect credentials do
   not. Open `/knowledge/settings` and use **Verrouiller et se déconnecter** /
   **قفل المساحة وتسجيل الخروج**. A new anonymous request must be refused.
5. Without cookies, test the root, `/knowledge`, an actual built `/assets/*.js`,
   an actual audio/document URL, `/api/knowledge-brain/status`, and
   `/.netlify/functions/knowledge-brain/status`. HTML requests redirect to login;
   other requests return 401. All protected responses must have `no-store` cache
   headers. Verify the custom domain, Netlify hostname and current deploy URL.

No live deployment or production privacy is established by passing local tests.
At implementation time (2026-12-12), the production URL serves public HTML and
does not have owner credentials configured; Netlify management is unavailable to
the agent. The configured sandbox password is too short for the existing 20-character
minimum, so its preview correctly returns 503 until a valid password is supplied.

## Development and preview

Copy `.env.example` to the ignored `.env` file, fill the two owner variables locally,
then run the normal Vite development command. The first Vite middleware applies the
same gate to development and `vite preview`; it also disables HMR connections.
Use HTTPS in hosted previews. Cookies are Secure, and localhost is supported by
browsers' localhost secure-cookie exception. Plain HTTP on other hosts is unsupported.
Credential values are server environment variables, never browser storage or
client-side Vite variables. Gemini and Composio remain optional for local records.

## Session, background work and data preservation

- Only the configured owner can sign in; there is no registration endpoint.
- Signed sessions expire after eight hours. The root-scoped `__Host-uko_site`
  cookie is HttpOnly, Secure and SameSite=Strict. POST login/logout require the
  same Origin. Redirect targets are restricted to local paths.
- Incorrect logins are limited to five per IP per 15 minutes **within a worker**.
  This is not a globally distributed abuse limiter; use host-level protection for
  stronger rate limiting. Server errors and missing credentials do not expose files.
- Logging out clears the site and assistant cookies and the browser HTTP cache.
  It does not delete IndexedDB, localStorage, notes, backups or push enrollment.
  It closes this browser session; a copied cookie remains valid until its expiry.
  Pages already loaded in another tab may remain visible until navigation/reload.
- The existing assistant still requires its own API login and sharing consent.
  Signed, timestamped server background dispatch retains its separate five-minute
  authorization. The daily scheduler runs through the Netlify runtime.
- The owner password is also the existing assistant cloud encryption key. If cloud
  records already exist, follow the migration/backup guidance in KNOWLEDGE-BRAIN.md
  before changing it. Do not rotate it casually to end a session.

## What this cannot undo

A private repository and a private deployed website are separate controls.
`universal-knowledge-os` is private. GitHub rejected the agent's attempt to make
`youtube-creator-tools` private with HTTP 403; its owner must change repository
visibility in GitHub settings if desired.

Previously published source/history, downloads, browser caches and old deployment
permalinks are not erased by this change. Restrict or remove old deploys and branch
deployments using Netlify's access/deploy settings. If immediate containment is
needed before the change is deployed, disable public serving in the Netlify project.
Never put personal records into committed seed data or `public/`.

Browser-local IndexedDB records are not automatically shared with other visitors,
but are also not encrypted by this login gate. Anyone using the same unlocked
browser/device may inspect them. Keep private backups and device access protected.

Official deployment references:
- https://docs.netlify.com/build/edge-functions/api/
- https://docs.netlify.com/build/edge-functions/declarations/
- https://docs.netlify.com/build/edge-functions/optional-configuration/
