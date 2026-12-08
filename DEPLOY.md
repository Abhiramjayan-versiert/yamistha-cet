# Deploying YAMISHTA 2027 on a self-hosted server

Notes for whoever builds and publishes this copy. The site is a static
build: no Node server is needed at runtime.

## Build

```bash
npm ci
npm run build
```

Needs Node.js 20 or later. The output is `dist/`. Serve that folder.

## Environment variables (build time)

Set these before `npm run build`. Vite writes them into the built files.
They are Firebase's public web settings, not secrets: what anyone can do
with them is decided by `firestore.rules`, already published in Firebase.

```
VITE_FIREBASE_API_KEY=AIzaSyCLlwYuCWziDpTTGxKuRJL0Uzl-yCYvwyY
VITE_FIREBASE_PROJECT_ID=yamishta-2027
VITE_FIREBASE_APP_ID=1:926101177740:web:4b32236e061a9ebeb9c2a9
```

Without them the site still builds and runs, but the registration form and
`/admin` show "not connected".

## Routing the web server must do

| Request | Serve |
| --- | --- |
| `/events/<slug>` | `dist/events/<slug>/index.html` (pre-rendered, has its own preview tags) |
| `/admin` | `dist/index.html` |
| anything else that is not a file | `dist/index.html` |

Example for Caddy:

```
yamishta.versiert.in {
	root * /path/to/dist
	try_files {path} {path}/index.html /index.html
	file_server
	encode zstd gzip
	@assets path /assets/*
	header @assets Cache-Control "public, max-age=31536000, immutable"
}
```

Example for nginx: `try_files $uri $uri/index.html /index.html;`

## After it is live at yamishta.versiert.in

1. In the Firebase console, **Authentication, Settings, Authorised domains**,
   add `yamishta.versiert.in`. Without this, admin sign-in at `/admin` is refused.
2. Check: the home page loads, `/events/event-01` opens an event, `/admin`
   shows the sign-in card, and a test registration appears in the dashboard.

## Database

Registrations, wish lanterns and admin accounts are stored in Firebase
(project `yamishta-2027`, Firestore and Authentication). This copy keeps
using it. Moving that data onto this server would need the data layer in
`src/lib/backend.ts` and `src/admin/client.ts` replaced with a server API.
