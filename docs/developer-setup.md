# Developer Setup & Configuration

> **CCE Insights UI** — Local development guide  
> **Version**: 1.0.0 | **Last Updated**: 2026-06-30

---

## 1. Prerequisites

| Tool | Version | Required | Purpose |
|---|---|---|---|
| **Node.js** | 24 (CI standard; ≥20 works locally) | Yes | JavaScript runtime |
| **npm** | 10+ | Yes | Package manager (bundled with Node) |
| **Git** | 2.x | Yes | Version control |
| **Docker** | 24+ | Recommended | Run backend dependencies |
| **Docker Compose** | 2.x | Recommended | Orchestrate infrastructure |

### Backend Dependencies

The Insights UI requires the **CCE Insights Service** running and connected to a populated PostgreSQL database. The full stack setup:

```
PostgreSQL (cce_collector) ← Collector Service + Compliance Service (write data)
                           ← Insights Service (read-only, port 8084)
                           ← Insights UI (this app, port 3001)
```

---

## 2. Quick Start

### 2.1 Start Backend Infrastructure

```bash
# Option A: Start everything via the Collector Service compose
cd /path/to/cce-collector-service
docker compose up -d

# Start the Insights Service
cd /path/to/cce-insights-service
./gradlew bootRun
# Verify: curl http://localhost:8084/actuator/health

# Option B: If Insights Service is also containerized
cd /path/to/cce-insights-service
docker compose up -d
```

> **Seed data:** The Insights UI needs populated tables to display meaningful analytics. Run the demo event submission workflow (via the Emitter Adaptor or Postman collection) to seed patient data, protocol enrollments, and clinical events.

### 2.2 Clone & Install

```bash
git clone <repository-url>
cd cce-insights-ui

npm install
```

### 2.3 Configure Environment

```bash
cp .env.example .env
```

Default `.env` (mirrors `.env.example`):
```bash
# Leave empty for local dev so the Vite proxy handles /v1/insights/
VITE_API_BASE_URL=

# Authentication (Keycloak / OIDC) — off for local dev
VITE_AUTH_ENABLED=false
VITE_KEYCLOAK_URL=
VITE_KEYCLOAK_REALM=cce
VITE_KEYCLOAK_CLIENT_ID=cce-insights-ui
VITE_MENU_ROLES_CLIENT=cce-insights-ui
VITE_AUTH_TOKEN=

VITE_POLLING_INTERVAL=60000
VITE_DEFAULT_DATE_RANGE_DAYS=90
```

### 2.3b Running with login (Milestone 10)

Role-aware menus need a real user, so run with login. Put this in `.env.local` (git-ignored; it overrides `.env`):

```bash
VITE_AUTH_ENABLED=true
VITE_KEYCLOAK_URL=http://localhost:8081
```

Also needed locally: the Keycloak client `cce-insights-ui` must allow the redirect `http://localhost:3001/*`, and the insights service must run on the port the `/v1/insights` proxy targets (`8093`). The admin service is **not** needed for the sidebar: the pages come from the login token (the user's `menu-*` client roles on `cce-insights-ui`, at `resource_access["cce-insights-ui"].roles`). The user you sign in as needs a console role whose composite holds Insights menu roles (give the role on the admin console's **Users** screen, tick its pages on the Role → Menus tab); with none you get "No access". A menu change shows after the next token renewal (about 5 minutes once the realm's access token lifespan is 300 s), at once if you sign in again or switch back to the tab. Keycloak's single sign-on is shared with the admin console: to try another user, sign out of Keycloak or use a private window. With `VITE_AUTH_ENABLED` unset or `false` nothing changes: no login, all 7 links.

To sign in through a test copy of the client while the menu roles stay on `cce-insights-ui`, set only the login client: `VITE_KEYCLOAK_CLIENT_ID=cce-insights-ui-menus` (the copy needs *Full scope allowed*, so its tokens carry `cce-insights-ui`'s roles). `VITE_MENU_ROLES_CLIENT` names the client whose roles are read; change it only if the menu roles are on another client. To see which menu roles a user's token carries, use Keycloak's client scope **Evaluate** → *Generated access token* for that user.

### 2.4 Start Development Server

```bash
npm run dev
```

Open http://localhost:3001 in your browser.

### 2.5 Verify Connection

The dashboard should load metrics from the Insights Service. If you see "Cannot reach Insights Service" errors:

1. Check that the Insights Service is running: `curl http://localhost:8084/actuator/health`
2. Check that the database has data: `curl http://localhost:8084/v1/insights/events/summary`
3. Check CORS: if using direct connection (not Vite proxy), ensure the Insights Service allows `http://localhost:3001`

---

## 3. Environment Variables

All config is **build-time** — Vite inlines `VITE_*` into the bundle. For the Docker image these
are passed as `--build-arg` values (see §8), so the deployed bundle is baked per environment.

| Variable | Default | Description |
|---|---|---|
| `VITE_API_BASE_URL` | _(empty)_ | Insights Service URL. Leave empty for local dev so the Vite proxy handles `/v1/insights/`; same-origin (ingress) in deployed envs. |
| `VITE_AUTH_ENABLED` | `false` | Enable Keycloak OIDC login (Authorization Code + PKCE). When `false`, the auth path is inert and the app runs unauthenticated. |
| `VITE_KEYCLOAK_URL` | _(empty)_ | Keycloak base URL. When empty, derived from `window.location.origin + '/auth'`. Set only to point at a remote/fixed Keycloak. |
| `VITE_KEYCLOAK_REALM` | `cce` | Keycloak realm. |
| `VITE_KEYCLOAK_CLIENT_ID` | `cce-insights-ui` | Public Keycloak client id (the client the login goes through). |
| `VITE_MENU_ROLES_CLIENT` | `cce-insights-ui` | Keycloak client whose `menu-<key>` client roles hold the Insights pages, read from the access token at `resource_access["<this client>"].roles`. Separate from the login client so a test copy can be used for login. |
| `VITE_AUTH_TOKEN` | _(empty)_ | Static Bearer token fallback for local testing without an interactive login. |
| `VITE_ROUTER_BASE` | `/` (dev) | SPA router base path (`src/main.tsx`). The Docker image bakes `/insights`. |
| `VITE_POLLING_INTERVAL` | `60000` | Auto-refresh interval in milliseconds. `0` to disable. |
| `VITE_DEFAULT_DATE_RANGE_DAYS` | `90` | Default date range for dashboard (days back from today). |

---

## 4. Project Initialization (from scratch)

If scaffolding a new project:

```bash
npm create vite@latest cce-insights-ui -- --template react-ts
cd cce-insights-ui

# Core dependencies
npm install react-router-dom @tanstack/react-query recharts date-fns @heroicons/react

# Dev dependencies
npm install -D tailwindcss @tailwindcss/vite vitest jsdom @testing-library/react @testing-library/jest-dom msw
```

### Vite Configuration

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3001,
    proxy: {
      '/v1/insights': {
        target: 'http://localhost:8088',
        changeOrigin: true,
      },
    },
  },
});
```

### Tailwind Setup

```css
/* src/index.css */
@import "tailwindcss";
```

---

## 5. Project Structure

```
cce-insights-ui/
├── public/
├── src/
│   ├── api/                    # Typed API client (12 endpoint modules + client.ts + types.ts)
│   │   ├── client.ts           # buildUrl, authHeaders (Keycloak token), handleResponse, apiGet, apiGetPaginated
│   │   ├── types.ts            # All TypeScript types (incl. ProtocolLookup)
│   │   ├── compliance.ts       # Protocol/facility/all-protocols compliance + patients
│   │   ├── dashboard.ts        # Dashboard overview + compliance summary
│   │   ├── deviations.ts       # Deviations, KPIs, trends, by-action, intelligence-summary
│   │   ├── events.ts           # Event volume, trends, by-facility, KPIs, processing quality
│   │   ├── exports.ts          # Export URL builder
│   │   ├── facilities.ts       # Facility ranking, activity-summary, reference, adoption KPIs
│   │   ├── ingestion.ts        # Ingestion funnel, rejections, quality, loss
│   │   ├── intelligence.ts     # Intelligence delivery-pipeline summary
│   │   ├── lookups.ts          # Protocol, facility, practitioner, patient lookups
│   │   ├── patients.ts         # Patient timeline, tracking, events, deviations, risk, intelligence-deliveries
│   │   ├── practitioners.ts    # Practitioner ranking
│   │   └── protocols.ts        # Step analytics, funnel, outcomes, enrollment
│   ├── auth/
│   │   └── keycloak.ts         # Keycloak OIDC init (PKCE), auto-refresh token
│   ├── assets/                 # Static images (RI-67: rwanda-moh-logo-full.png), imported via ESM
│   ├── components/
│   │   ├── layout/             # Sidebar
│   │   ├── shared/             # Card, MetricCard, StatusBadge, PageHeader, ErrorAlert,
│   │   │                       # DateRangeFilter, FacilityFilter, ProtocolFilter,
│   │   │                       # PagePagination, TableRangePagination, CursorPagination,
│   │   │                       # EmptyState, LoadingSpinner
│   │   ├── facilities/         # EbuzimaAdoptionCard, FacilityHighlightsCard, FacilityRankingCard
│   │   └── charts/             # Recharts wrapper components
│   ├── pages/                  # 12 page components (lazy-loaded)
│   ├── hooks/                  # 13 TanStack Query hooks
│   ├── context/                # FilterContext (global date range + facility)
│   ├── utils/                  # dates, colors, formatters, compliance, pagination, errors, facilityDisplay
│   ├── config.ts               # UI constants and defaults (page sizes, filter options)
│   ├── App.tsx                 # Router + layout shell
│   ├── main.tsx                # Entry point (React 18 + providers)
│   ├── index.css               # Tailwind imports
│   └── vite-env.d.ts
├── .env.example
├── .dockerignore
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
├── vite.config.ts
├── vitest.config.ts
├── Dockerfile
├── Caddyfile
└── docker-compose.yml
```

---

## 6. npm Scripts

| Script | Command | Purpose |
|--------|---------|---------|
| `dev` | `vite` | Start dev server on port 3001 |
| `build` | `tsc -b && vite build` | Type-check + production build |
| `preview` | `vite preview` | Preview production build locally |
| `test` | `vitest` | Run tests in watch mode |
| `test:run` | `vitest run` | Run tests once (CI) |
| `lint` | `eslint .` | Lint all files |

---

## 7. Testing Setup

### Vitest Configuration

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
```

### Test Setup

```typescript
// src/test/setup.ts
import '@testing-library/jest-dom';
```

### Mock Service Worker (MSW)

```typescript
// src/test/mocks/handlers.ts
import { http, HttpResponse } from 'msw';

export const handlers = [
  http.get('*/v1/insights/events/summary', () => {
    return HttpResponse.json({
      data: {
        totalEvents: 12480,
        processingStatusBreakdown: { matched: 9820, zeroMatch: 2540, duplicate: 120 },
        byResourceType: [{ resourceType: 'Encounter', count: 4200 }],
        byFacility: [{ facilityId: '0002', count: 3200 }],
        bySource: [{ source: 'rhie-mediator', count: 8400 }],
      },
    });
  }),
  // ... add handlers for all endpoints
];
```

### Test File Location Convention

```
src/
├── api/
│   └── __tests__/
│       └── client.test.ts
├── components/
│   └── common/
│       └── __tests__/
│           └── StateBadge.test.tsx
├── hooks/
│   └── __tests__/
│       └── useEventVolume.test.ts
├── pages/
│   └── __tests__/
│       └── DashboardPage.test.tsx
└── utils/
    └── __tests__/
        ├── colors.test.ts
        ├── dates.test.ts
        └── compliance.test.ts
```

---

## 8. Docker Build

### Dockerfile

```dockerfile
# Build stage
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .

# Build-time config (Vite inlines VITE_* into the bundle). Pass per-environment via --build-arg.
ARG VITE_API_BASE_URL=""
ARG VITE_AUTH_ENABLED="false"
ARG VITE_KEYCLOAK_URL=""
ARG VITE_KEYCLOAK_REALM="cce"
ARG VITE_KEYCLOAK_CLIENT_ID="cce-insights-ui"
ARG VITE_MENU_ROLES_CLIENT="cce-insights-ui"
ARG VITE_ROUTER_BASE="/insights"
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_AUTH_ENABLED=$VITE_AUTH_ENABLED \
    VITE_KEYCLOAK_URL=$VITE_KEYCLOAK_URL \
    VITE_KEYCLOAK_REALM=$VITE_KEYCLOAK_REALM \
    VITE_KEYCLOAK_CLIENT_ID=$VITE_KEYCLOAK_CLIENT_ID \
    VITE_MENU_ROLES_CLIENT=$VITE_MENU_ROLES_CLIENT \
    VITE_ROUTER_BASE=$VITE_ROUTER_BASE
RUN npm run build

# Production stage
FROM caddy:2-alpine
COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
EXPOSE 3001
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile"]
```

> **Auth is baked at build time.** Because Vite inlines `VITE_*` into the bundle, an
> already-built image cannot be reconfigured via runtime `environment:` vars — you must rebuild
> with the right `--build-arg` values to produce an auth-enabled image.

### Caddyfile

```caddyfile
:3001 {
    encode zstd gzip

    handle /v1/insights/* {
        reverse_proxy cce-insights-service:8084
    }

    handle {
        root * /srv
        @assets path /assets/*
        header @assets Cache-Control "public, max-age=31536000, immutable"
        try_files {path} /index.html
        file_server
    }

    header {
        X-Frame-Options "SAMEORIGIN"
        X-Content-Type-Options "nosniff"
        Referrer-Policy "strict-origin-when-cross-origin"
    }
}
```

### Docker Compose

```yaml
# docker-compose.yml
services:
  cce-insights-ui:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: cce-insights-ui
    ports:
      - "3001:3001"
    networks:
      - cce-net
    environment:
      - VITE_AUTH_ENABLED=true
      - VITE_KEYCLOAK_URL=http://keycloak.local:8189/auth
      - VITE_KEYCLOAK_REALM=cce
      - VITE_KEYCLOAK_CLIENT_ID=cce-insights-ui
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "--spider", "-q", "http://localhost:3001/"]
      interval: 30s
      timeout: 5s
      retries: 3

networks:
  cce-net:
    external: true
    name: deploy-scripts_cce-net
```

> **Note:** The UI container joins the existing `deploy-scripts_cce-net` Docker network where
> `cce-insights-service` is already running. No gateway required for local development.
>
> The `environment:` block above is shown for parity with the committed `docker-compose.yml`, but
> note that `VITE_*` are **build-time** values — they take effect only when the image is built with
> matching `--build-arg`s (see the Dockerfile), not from runtime container env.

### Build & Run

```bash
# Gateway-less (no auth) — fine for local/demo
docker build -t cce-insights-ui:latest .

# Auth-enabled image (Keycloak + gateway) — pass build args:
docker build -t cce-insights-ui:latest \
  --build-arg VITE_AUTH_ENABLED=true \
  --build-arg VITE_KEYCLOAK_REALM=cce \
  --build-arg VITE_KEYCLOAK_CLIENT_ID=cce-insights-ui \
  .

docker run -p 3001:3001 cce-insights-ui:latest
```

---

## 9. Demo Workflow

Step-by-step sequence for a live demo:

1. **Start infrastructure**: `docker compose up -d` (PostgreSQL + Kafka)
2. **Start Collector Service**: `./gradlew bootRun` (port 8081)
3. **Start Compliance Service**: `./gradlew bootRun` (port 8080)
4. **Load protocol definitions**: Run the protocol loading Postman collection
5. **Submit clinical events**: Use the Emitter Adaptor or Postman to submit patient events
6. **Wait for compliance processing**: Events flow through Kafka → Compliance Service → PostgreSQL
7. **Start Insights Service**: `./gradlew bootRun` (port 8084)
8. **Start Insights UI**: `npm run dev` (port 3001)
9. **Open dashboard**: http://localhost:3001
10. **Navigate**: Dashboard → Compliance → Protocol Analytics → Deviations → Events → Facilities → Ingestion

### Key Demo Scenarios

| Scenario | Navigation |
|----------|------------|
| Protocol compliance overview | `/compliance` → select protocol |
| Step-level performance bottleneck | `/compliance/protocols/{id}` → step analytics + funnel |
| Patient at-risk identification | `/compliance/patients` → filter by `non_compliant` |
| Individual patient journey | `/compliance/patients/{id}` → timeline + events |
| Deviation trend analysis | `/deviations` → trends chart + by-action table |
| Event volume by resource type | `/events` → By Resource Type tab |
| Facility performance comparison | `/facilities` → ranking chart |
| Ingestion health check | `/ingestion` → funnel + rejection reasons |
| Data export | `/exports` → configure + download |
