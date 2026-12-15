# AntiRecurso

AntiRecurso is the web frontend for NEI ISEP's exam-preparation platform. It gives students a browser-based interface to practice subject-specific exams, review results, track rankings, browse study notes, and access profile and admin features through a hosted authentication flow.

## Key Features

- Subject-based exam practice with multiple answering modes
- Scoreboards and personal score tracking
- Protected notes area for authenticated users
- Hosted authentication flow backed by NextAuth and Zitadel/AuthNEI
- Admin dashboard for activity, comments, reports, notes, and users
- Cookie consent, changelog popup, theming, and responsive UI

## Tech Stack

- **Runtime**: Node.js 20.9+ and pnpm 12.6.0
- **Framework**: Next.js 16 App Router
- **UI**: React 19, Tailwind CSS, Framer Motion
- **Auth**: NextAuth 4 with the Zitadel provider
- **Validation**: Zod
- **Charts**: Chart.js and react-chartjs-2
- **Data Fetching**: native `fetch` plus SWR where needed
- **Language**: TypeScript

## Architecture Overview

This repository is a frontend application, not the full AntiRecurso platform.

- The UI is rendered by Next.js in [`src/app`](src/app/).
- Authentication is handled through NextAuth in [`src/lib/auth.ts`](src/lib/auth.ts) with a hosted Zitadel/AuthNEI login flow.
- Business data such as users, subjects, exams, scores, notes, and admin stats comes from an external backend API defined by `NEXT_PUBLIC_BASE_URL`.
- Authenticated browser requests use [`/api/protected`](src/app/api/protected/), which forwards the signed-in user's access token to Adonis. Coolify routes `/api/backend` to Adonis at the ingress.
- Admin routes are guarded by [`src/proxy.ts`](src/proxy.ts), which checks the session token and validates backend admin access before allowing the request through.

### Main Route Groups

- `/` - landing page
- `/exams` - subject picker for exam sessions
- `/exams/[id]/answer` - exam answering flow
- `/exams/[id]/review` - answer review flow
- `/scoreboard` - subject picker for rankings
- `/notes` - subject picker for study notes
- `/profile` - authenticated user profile and previous results
- `/admin` - protected admin dashboard
- `/login` and `/register` start hosted AuthNEI directly, including when opened from a bookmark.
- `/reset-password` - hosted recovery entry point

### Authentication Notes

Guests can generate and submit random (`default`) and realistic (`realistic`) exams, matching the
Adonis API. New, wrong, hard, and custom exam modes require login. Saved exam history and detailed
review remain authenticated features.

This codebase no longer supports password-based local auth forms.

- `POST /api/auth/login`
- `POST /api/auth/register`
- `POST /api/auth/reset-password`
- `POST /api/auth/reset-password/send`

These endpoints intentionally return `410 Gone` and direct users to the hosted AuthNEI flow instead.

## Repository Structure

```text
.
├── assets/                 Legacy README screenshots and static media
├── public/                 Favicons, logos, images, manifest
├── scripts/                Utility scripts
├── src/
│   ├── app/                App Router pages, layouts, route handlers
│   ├── components/         UI components by domain
│   ├── config/             App constants and feature flags
│   ├── contexts/           React context providers
│   ├── hooks/              Custom React hooks
│   ├── lib/                Auth and server-side session helpers
│   ├── schemas/            Zod schemas
│   ├── services/           Backend-facing service functions
│   ├── styles/             Global and shared styles
│   ├── types/              TypeScript domain types
│   └── utils/              Shared helpers
├── .env.example            Sample environment configuration
├── next.config.js          Next.js configuration
├── package.json            Scripts and dependencies
└── tailwind.config.js      Tailwind setup
```

## Prerequisites

Install the following before running the project locally:

- Node.js `>=20.9.0`
- pnpm `12.6.0` (via Corepack)
- Access to a running AntiRecurso backend API
- Access to a Zitadel/AuthNEI client configuration for local login testing

If you use `nvm`, the repository includes [`.nvmrc`](.nvmrc).

## Getting Started

### 1. Clone the repository

```bash
git clone <your-fork-or-origin-url>
cd antirecurso
```

### 2. Select the Node version

```bash
nvm use
```

If you do not use `nvm`, install a compatible Node.js version manually.

### 3. Install dependencies

The project enforces pnpm via `only-allow`.

```bash
pnpm install
```

### 4. Create your local environment file

Copy the example file:

```bash
cp .env.example .env.local
```

Next.js also works with `.env`, but `.env.local` is the preferred local-development file.

### 5. Configure environment variables

At minimum, define the variables below before starting the app.

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_BASE_URL` | Yes | Base URL of the current AdonisJS AntiRecurso backend API. It is documented in `.env.example`. |
| `NEXTAUTH_URL` | Production | Canonical public URL of the deployed AntiRecurso frontend used by NextAuth and as the origin for canonical URLs, `sitemap.xml` and `robots.txt`. |
| `AUTH_SECRET` | Yes | NextAuth secret used to sign and decrypt session tokens. |
| `AUTH_ISSUER_URL` | Yes | Zitadel/AuthNEI issuer URL. |
| `AUTH_CLIENT_ID` | Yes | OAuth client ID for the hosted login flow. |
| `AUTH_CLIENT_SECRET` | Usually | OAuth client secret for the Zitadel provider. |
| `AUTH_SCOPES` | Production | OIDC scopes. Keep `offline_access` for refresh tokens and include `urn:zitadel:iam:org:project:id:<ANTIRECURSO_PROJECT_ID>:aud` so the access token carries the AntiRecurso Project audience expected by the API. |
| `AUTH_ROLE_CLAIM` | No | Override for the AntiRecurso Project's ZITADEL role claim. Defaults to `urn:zitadel:iam:org:project:roles`. |
| `AUTH_POST_LOGOUT_REDIRECT_URI` | Recommended | Absolute return URL for shared AuthNEI sign-out. Register the same URL on the AuthNEI client. |
| `AUTH_DEBUG` | No | Set to `true` to enable verbose auth logging. |
| `ANALYTICS_ENABLED` | No | Explicit override (`true`/`false`) for Umami analytics. Defaults to off outside production and on in production only when script URL and website ID are configured. |
| `ANALYTICS_UMAMI_SCRIPT_URL` | No | HTTPS Umami `script.js` URL on a separate origin with anonymous CORS (loopback `http://` allowed only when `ANALYTICS_ENABLED=true`). |
| `ANALYTICS_UMAMI_WEBSITE_ID` | No | Umami website identifier (`data-website-id`). |
| `ANALYTICS_UMAMI_DOMAINS` | No | Optional comma-separated list of hostnames passed to Umami `data-domains`. |

`APP_BASE_URL` and `AUTH_REDIRECT_URI` are not runtime configuration for this frontend and are intentionally omitted from `.env.example`. The effective NextAuth callback URL is derived from `NEXTAUTH_URL`; register `<NEXTAUTH_URL>/api/auth/callback/zitadel` on the ZITADEL application.

Do not include leading or trailing whitespace in credentials or URLs. In particular, whitespace in `AUTH_CLIENT_SECRET` changes the secret value and will make OAuth token exchanges fail.

Example local configuration:

```dotenv
NEXT_PUBLIC_BASE_URL=http://localhost:4000
NEXTAUTH_URL=http://localhost:3000
AUTH_SECRET=replace-with-a-long-random-secret
AUTH_ISSUER_URL=https://auth.example.com
AUTH_CLIENT_ID=replace-with-your-client-id
AUTH_CLIENT_SECRET=replace-with-your-client-secret
AUTH_SCOPES="openid email profile offline_access urn:zitadel:iam:org:project:id:<ANTIRECURSO_PROJECT_ID>:aud"
AUTH_POST_LOGOUT_REDIRECT_URI=http://localhost:3000
AUTH_DEBUG=false
```

### 6. Start the development server

```bash
pnpm dev
```

The app runs on [http://localhost:3000](http://localhost:3000) by default.

## Available Scripts

Defined in [`package.json`](package.json):

- `pnpm dev` - start the Next.js development server
- `pnpm build` - create a production build
- `pnpm start` - start the production server
- `pnpm lint` - run ESLint
- `pnpm typecheck` - run TypeScript without emitting files
- `pnpm test` - run the Vitest regression suite
- `pnpm test:e2e:auth` - exercise sign-in and protected exam/note recovery against local fixtures
- `pnpm test:e2e` - run the Playwright Chromium workflows

The authenticated browser check starts its own local web server and mock OIDC/API service. Run `pnpm exec playwright install chromium` once before `pnpm test:e2e:auth`; set `CHROME` to a compatible Chromium executable to use an existing browser instead. It uses synthetic accounts and does not contact production.

### Browser workflows

Install Chromium with `pnpm exec playwright install chromium`. Build with
`NEXT_PUBLIC_BASE_URL=/api/public pnpm build`, then run `pnpm test:e2e`.
The suite starts the production build on localhost port 43188 and a
loopback fixture API on port 43189. It checks guest, student and admin flows
through the frontend using a fresh local-only session secret and in-memory
cookies. PR CI runs the same suite. Keep real credentials and browser state
out of the fixtures and repository.

After deploying a reviewed build to staging, sign in through AuthNEI with a
disposable staging account, verify the signed-in UI, run the affected exam and
notes workflows, and sign out. Repeat with a staging administrator for admin
access and a regular user for denial. Use the existing authenticated smoke
command for direct API checks with that staging session.

## Development Notes

### Backend Dependency

Most meaningful pages depend on a live backend:

- subject lists are fetched from the API
- profile data is fetched from `/user`
- scoreboard data comes from backend score endpoints
- admin pages call protected admin endpoints

Without a reachable backend and valid auth configuration, the app will render incompletely or redirect away from protected routes.

### Session Model

The app uses a JWT session strategy:

- NextAuth stores provider access and refresh tokens in its encrypted JWT. Deployments use Secure session cookies over HTTPS.
- The web client also requests ZITADEL's `urn:zitadel:iam:org:project:id:zitadel:aud` scope so it can check the original AuthNEI session before granting access. Existing web sessions created before this change require signing in again.
- server helpers in [`src/lib/server-auth.ts`](src/lib/server-auth.ts) read those tokens from cookies
- authenticated server components fetch user data from the backend before rendering
- `/api/protected/*` attaches the provider access token on the server and checks `Origin` against `NEXTAUTH_URL` for mutations. Signed-in exam generation uses POST. `/api/public/*` forwards requests without credentials.
- The proxy streams request bodies with a 1 MiB limit for normal bodies and a 64 MiB limit for authenticated PDF uploads with a declared length.
- Logout requests revocation in Adonis and AuthNEI before NextAuth clears its cookie. The browser receives a non-cacheable provider end-session URL with the registered client ID and redirect URI.
- Signing out of AuthNEI invalidates protected web requests. An open AntiRecurso tab checks on return to the tab and once per minute while visible. On staging, sign out from the AuthNEI account tab, return to AntiRecurso, and verify that the profile menu disappears and a protected request returns `401`.
- concurrent refreshes are deduplicated within each web process while the refresh is in flight
- writable requests persist refreshed session cookies. A failed refresh marks the session expired and protected requests reject it.

### Theming and Global UX

The root layout in [`src/app/layout.tsx`](src/app/layout.tsx) wires up:

- global styles
- the top navigation bar
- auth context
- theme provider
- consent-gated Umami analytics provider
- cookie consent banner

### Website Analytics and Privacy

AntiRecurso uses **Umami** (cookieless, zero npm dependencies, dynamically loaded with `defer`/`async` only after consent) for product analytics, kept strictly separate from operational request logs and correlation IDs.

- **Consent-gated**: No analytics script is loaded until a visitor explicitly chooses **Accept analytics** in the cookie banner or enables **Usage analytics** on `/preferences`. Legacy essential-only confirmations (`yes`) are treated as essential-only and never opted in silently. Turning analytics off in `/preferences` removes the script and stops tracking immediately.
  If the browser cannot save the opt-out, analytics stops for the current page and Preferences explains how to clear the stored choice.
- **Environment behavior**:
  - **Local development & tests**: Disabled by default, even if URL/ID are present. Set `ANALYTICS_ENABLED=true` explicitly to test locally.
  - **Staging**: Set `ANALYTICS_ENABLED=false` to disable analytics when a tracker URL and website ID are present in a production-mode container. To measure staging traffic, use a separate staging website ID and restrict `ANALYTICS_UMAMI_DOMAINS` to the staging hostname.
  - **Production**: Active when `ANALYTICS_UMAMI_SCRIPT_URL` and `ANALYTICS_UMAMI_WEBSITE_ID` are set and `ANALYTICS_ENABLED` is not `false`.
- **Privacy & data minimization**:
  - Automatic tracking is disabled (`data-auto-track="false"`), search queries are excluded (`data-exclude-search="true"`), and browser Do Not Track is respected (`data-do-not-track="true"`).
  - Page views and events include only the configured website ID, hostname, sanitized path, and the allowlisted event fields when applicable. Referrers and document titles are omitted.
  - The site's `strict-origin` referrer policy keeps paths and query strings out of browser referrer headers, including requests to a same-origin collector. Consented product events wait in a bounded in-memory queue while the tracker loads and are discarded on opt-out.
  - The tracker script must use a separate origin and allow anonymous CORS. Its GET and the collector POST omit session cookies. A supplied hostname allowlist with no valid entries disables analytics.
  - `/admin/*`, `/api/*`, `/login`, `/register`, `/reset-password/*`, `/account/*`, and `/conta/*` are excluded from page views. Private exam attempt IDs in `/exams/[id]/review` and `/exams/[id]/points` are masked to `[id]`.
  - Only five allowlisted product events are sent: `exam_started` (`subject_id`, `mode`, `resumed`, `authenticated`), `exam_completed` (`subject_id`, `mode`, `passed`, `authenticated`), `note_opened` (`subject_id`), `note_liked` (`subject_id`, `liked`), and `language_changed` (`from`, `to`). No access tokens, account identifiers, emails, question text, or exam answers are ever sent.

## Deployment Guidance

The committed `Dockerfile` and `compose.yml` support Coolify deployment. Docker installs dependencies with `NODE_ENV=development`, builds with `NODE_ENV=production`, and runs with `NODE_ENV=production`. Do not configure `NODE_ENV` in Coolify; the deployment files set it for each stage.

For production you need:

- a Node-compatible host capable of running `next build` and `next start`
- all auth-related environment variables, including a unique `AUTH_SECRET` or the Coolify-generated `SERVICE_REALBASE64_64_AUTH`
- a reachable backend API URL for `NEXT_PUBLIC_BASE_URL`
- a correctly configured callback and logout setup in Zitadel/AuthNEI

A typical production build flow is:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

If you deploy behind a reverse proxy or managed platform, ensure:

- HTTPS is enabled
- `NEXTAUTH_URL` matches the canonical public frontend URL
- your auth issuer accepts the production callback URL
- `AUTH_POST_LOGOUT_REDIRECT_URI` uses the canonical deployed frontend URL and is registered as a post-logout redirect on the AuthNEI client.

GitHub CI does not itself deploy. It requires a frozen install, lint, typecheck, Vitest, Playwright, production and Docker builds, production dependency audit, and Gitleaks. After a reviewed merge, verify the deployed commit in the hosting control plane and smoke the root plus login/refresh/logout and the affected exam flow. On the profile page, open the AuthNEI account link, then close its tab and confirm the original profile is still open. When a web change depends on the Adonis API, deploy the API and its migrations first. For legacy account recovery, deploy the compatible web release first. It handles both the previous pending-account response and the new `ACCOUNT_RECOVERY_REQUIRED` response. Then deploy the API that automatically links approved accounts and returns the new response for unresolved matches. With a disposable staging account, verify that logout invalidates the current bearer, clears the web session and ends the AuthNEI browser session. Check application logs for an incomplete revocation signal without collecting credentials.

### Antirecurso project board automation

Link the issue through the pull request's **Development** sidebar. The board moves
linked issue cards to **In Review**. The board sync workflow scans every five
minutes for linked PRs merged into `dev` in the web or Adonis API repository and
moves matching issue cards already on Project 10 to **Done**. GitHub may delay
scheduled runs. The board's existing Auto-close issue workflow handles closure
when a card moves to **Done**.

To activate the sync after it reaches `main`:

1. Install a private organization GitHub App on `antirecurso` and
   `antirecurso-api-adonis`. Give it organization **Projects** read/write and
   repository **Issues** and **Pull requests** read access.
2. In the web repository's Actions settings, set the `BOARD_SYNC_APP_CLIENT_ID`
   variable and the `BOARD_SYNC_APP_PRIVATE_KEY` secret. Set
   `BOARD_SYNC_START_AT` to the UTC timestamp from which merges should count,
   for example `2026-11-22T14:00:00Z`.
3. Run **Sync Antirecurso board status** manually from `main` to check API
   access and see the eligible issue count. Set `BOARD_SYNC_ENABLED` to
   `true` to enable scheduled writes. Run the first smoke check after an
   eligible PR merge and verify its issue card reaches **Done**.

### SEO release verification

Before deploying the reviewed release, set the frontend's runtime `NEXTAUTH_URL`
to `https://antirecurso.nei-isep.org` in Coolify. Use the corresponding public origin
for staging. Keep locale prefixes (`/pt`, `/en`) and backend paths out of this value.
Compose can derive it from `SERVICE_URL_WEB` when no explicit override is set;
an explicit `NEXTAUTH_URL` takes precedence.

After deployment, record the successful deployment's full commit SHA in Coolify
and confirm it contains the reviewed SEO changes. Then check the public responses:

- `/pt` and `/en/exams`: canonical URLs use the deployed frontend origin and the
  matching locale; language alternates include `pt`, `en` and `x-default`.
- `/sitemap.xml`: returns XML with both locales for the public pages and language
  alternates, including the Portuguese `x-default`; every URL uses the deployed frontend origin.
- `/robots.txt`: disallows `/api`, allows crawling public and noindex pages, and
  advertises the deployed frontend's `/sitemap.xml`.
- `/en/login` and a protected subject notes URL such as `/en/notes/1` return
  `X-Robots-Tag: noindex, nofollow`. Public pages such as `/pt`, `/en/exams`,
  and `/en/notes` must not return that header.

CI and local smoke checks do not establish that a release is deployed. A missing
sitemap or locale route on an older deployed revision leaves these checks pending
until the reviewed release reaches that environment.

### Antirecurso project board automation

Link the issue through the pull request's **Development** sidebar. The board moves
linked issue cards to **In Review**. The board sync workflow scans every five
minutes for linked PRs merged into `dev` in the web or Adonis API repository and
moves matching issue cards already on Project 10 to **Done**. GitHub may delay
scheduled runs. The board's existing Auto-close issue workflow handles closure
when a card moves to **Done**.

To activate the sync after it reaches `main`:

1. Install a private organization GitHub App on `antirecurso` and
   `antirecurso-api-adonis`. Give it organization **Projects** read/write and
   repository **Issues** and **Pull requests** read access.
2. In the web repository's Actions settings, set the `BOARD_SYNC_APP_CLIENT_ID`
   variable and the `BOARD_SYNC_APP_PRIVATE_KEY` secret. Set
   `BOARD_SYNC_START_AT` to the UTC timestamp from which merges should count,
   for example `2026-11-22T14:00:00Z`.
3. Run **Sync Antirecurso board status** manually from `main` to check API
   access and see the eligible issue count. Set `BOARD_SYNC_ENABLED` to
   `true` to enable scheduled writes. Run the first smoke check after an
   eligible PR merge and verify its issue card reaches **Done**.

For regressions, prefer TDD: add a focused failing test, implement the smallest correction, then refactor with the suite green. See [`AGENTS.md`](AGENTS.md) for the required workflow.

## Troubleshooting

### Login succeeds but the app acts logged out

Check:

- `NEXTAUTH_URL`
- `AUTH_SECRET`
- `AUTH_ISSUER_URL`
- `AUTH_CLIENT_ID`
- `AUTH_CLIENT_SECRET`
- that none of those values contain accidental whitespace
- whether the issued access token is expired

The auth helper marks expired tokens with `AccessTokenExpired`, and protected routes will reject them.

### Pages fail with missing data

Check:

- `NEXT_PUBLIC_BASE_URL`
- backend availability
- whether the backend accepts the forwarded bearer token

### Admin routes redirect to the homepage

That usually means one of the following:

- there is no valid session token
- the upstream access token expired
- the backend `/admin` check returned a non-200 status

## Contributing

Contributions are welcome. Start with [`CONTRIBUTING.md`](CONTRIBUTING.md) for contribution workflow and expectations.

## Security

If you discover a vulnerability, read [`SECURITY.md`](SECURITY.md) before disclosing it.

## License

This project is licensed under the GNU General Public License v3.0. See [`LICENSE`](LICENSE).

## Contact

- Email: `support.antirecurso@nei-isep.org`
- Public site: [https://antirecurso.nei-isep.org](https://antirecurso.nei-isep.org)

## AuthNEI project authorization

AntiRecurso has its own ZITADEL Project. Normal authenticated use is not gated by a `student` role;
users authenticate through AuthNEI and the application only consumes roles that are meaningful to
AntiRecurso itself. At present, `admin` is the application authorization role used for privileged
operations.

Role data is normalized only from the AntiRecurso Project role claim into `session.user.roles`.
Claims belonging to other ZITADEL Projects are deliberately ignored so a role from another NEI
application cannot grant AntiRecurso privileges. The browser may use role data for presentation,
but the Adonis API remains the final authorization enforcement point.

Normal login permits SSO without forcing an account picker. The user menu exposes separate actions
for app-only logout, account switching (`prompt=select_account`), and central AuthNEI logout.

`AUTH_ROLE_CLAIM` may override the default `urn:zitadel:iam:org:project:roles` claim name. Configure
the AntiRecurso OIDC applications to include their own Project Role Assertions and the API audience
expected by the backend.

## Internationalization

The PT/EN interface and language routing follow the simple JSON dictionary pattern
used by SEI 2026. Language priority is URL, saved choice, browser, then Portuguese.
Translations live in `src/i18n/pt.json` and `en.json`. Language changes automatically
refresh server content while retaining client state.
