# KITS-EOS v3 — Initial Performance, Route & Reliability Baseline Report

**Baseline Date:** October 21, 2026  
**Auditor:** Senior Principal Systems Architect & Performance Lead  
**Scope:** Monorepo (`apps/admin-coordinator`, `apps/public-student`, `apps/fallback`, `packages/shared`, `supabase/functions`, `supabase/migrations`, `firebase.json`)  
**Starting Audit Scorecard:** `audit-report/AUDIT_SCORECARD.md` (Initial Weighted Score: **85.7 / 100**)  

---

## 1. Executive Summary & Verification Methodology

Before implementing any code or schema modifications, an exhaustive, reproducible baseline was established across all application tiers. Every metric, build artifact, test execution, and security configuration was measured directly using repository tooling.

### Summary of Baseline Status:
- **Unit & Integration Tests:** **96 / 96 passed (100%)** across 8 test suites in **4.89s**.
- **TypeScript Static Analysis:** **0 compilation errors** across all workspaces (`packages/shared`, `apps/admin-coordinator`, `apps/public-student`, `apps/fallback`).
- **Production Builds:** All 3 web applications (`admin-coordinator`, `public-student`, `fallback`) compiled successfully via Vite and Rolldown.
- **Linter (Oxlint):** 74 files evaluated across 116 rules in 208ms; **0 errors**, 62 minor warnings (mostly effect state synchronization and escape characters).
- **Security Audit (npm audit):** 0 critical, 1 high (`vite` launch-editor Windows escape advisory in devDependencies), 2 moderate (`uuid` bounds check in `exceljs`). Production runtime exposure: none.
- **Routing & Navigation:** 62 route definitions cataloged; identified duplicate verification routes, inconsistent scroll restoration on browser Back/Forward (POP) navigations, and missing automatic scroll-to-top on layout transitions.
- **Database & RPC Hot Paths:** Write amplification identified on `student_autosave_answer` (10 DB operations + unbuffered live events + redundant profile lookups per autosave) and scalar subquery overhead in `get_assessment_live_host_snapshot`.

---

## 2. Test Suite & Static Analysis Baseline

### A. Vitest Execution Log
Command executed: `npx vitest run` at workspace root.

```text
 RUN  v5.0.5 C:/Users/PRASANTH/Desktop/KITS-EOS-V3

 ✓ packages/shared/src/utils/assessmentRevision.test.ts (9 tests) 12ms
 ✓ packages/shared/src/utils/defectRemediation.test.ts (13 tests) 11ms
 ✓ packages/shared/src/utils/speedBonus.test.ts (20 tests) 12ms
 ✓ packages/shared/src/utils/scoringRules.test.ts (8 tests) 39ms
 ✓ packages/shared/src/utils/questionBankImportExport.test.ts (13 tests) 22ms
 ✓ packages/shared/src/utils/assessmentReportExport.test.ts (14 tests) 118ms
 ✓ apps/admin-coordinator/src/components/assessments/KahootPodium.test.ts (5 tests) 8ms
 ✓ packages/shared/src/utils/publishAndCoordinatorRemediation.test.ts (14 tests) 18ms

 Test Files  8 passed (8)
      Tests  96 passed (96)
   Duration  4.89s
```

### B. TypeScript Project References Check
Commands executed:
- `npm --workspace=packages/shared run build` (`tsc --noEmit`): **Exit Code 0 (0 errors)**.
- `npx tsc -b apps/admin-coordinator`: **Exit Code 0 (0 errors)**.
- `npx tsc -b apps/public-student`: **Exit Code 0 (0 errors)**.
- `npx tsc -b apps/fallback`: **Exit Code 0 (0 errors)**.

### C. Linter Baseline (Oxlint)
Command: `npm run lint`
- Files analyzed: 74 files
- Rules active: 116 rules
- Outcome: **0 errors, 62 warnings**
- Primary warnings: `react(set-state-in-effect)` in form hydration and `react-hooks(exhaustive-deps)` in subscription lifecycles.

---

## 3. Production Bundle Size & Chunking Baseline

### A. `apps/admin-coordinator` (Vite 8.2.2 + Rolldown)
- Total build duration: **5.06s**
- Primary Entry Bundle: `dist/assets/index-g0dLfVR_.js` (361.38 kB uncompressed / 104.92 kB gzip)
- Largest Chunks:
  - `exceljs.min-BtWWdmnx.js`: 929.58 kB (256.44 kB gzip)
  - `jspdf.es.min-U0W5AmIi.js`: 399.19 kB (129.63 kB gzip)
  - `Dashboard-Bxe8rD0I.js`: 339.67 kB (84.01 kB gzip)
  - `Assessments-fTF5b0vC.js`: 267.90 kB (54.92 kB gzip)
  - `AttendanceVerificationHub-Bpa6_bWK.js`: 166.00 kB (56.68 kB gzip)
  - `Coordinator-BTgpBtpg.js`: 165.77 kB (28.27 kB gzip)
- Warning flagged by build engine: `lottie-web` direct `eval` in expression parser (`lottie-web/build/player/lottie.js`).

### B. `apps/public-student` (Vite 8.2.2 + Rolldown)
- Total build duration: **2.41s**
- Primary Entry Bundle: `dist/assets/index-C45qFh5L.js` (350.72 kB uncompressed / 101.23 kB gzip)
- CSS Bundle: `dist/assets/index-CyANVOrD.css` (159.34 kB / 22.68 kB gzip)
- Largest Route Chunks:
  - `exceljs.min-BtWWdmnx.js`: 929.58 kB (256.44 kB gzip)
  - `jspdf.es.min-Cnv7Uftu.js`: 399.19 kB (129.64 kB gzip)
  - `client-D8GYcbZU.js`: 215.34 kB (56.00 kB gzip)
  - `esm-BhFiTTtj.js`: 203.52 kB (63.03 kB gzip)
  - `html2canvas-P1I5WqCs.js`: 199.50 kB (46.77 kB gzip)
  - `Assessments-BiCI1c_M.js`: 104.92 kB (24.99 kB gzip)
  - `SubEventRegister-HC_zZw86.js`: 91.45 kB (19.83 kB gzip)

### C. `apps/fallback` (Disaster Recovery Portal)
- Total build duration: **1.17s**
- Bundle size: `dist/assets/index-BQMyx9gL.js` (449.92 kB / 126.45 kB gzip)

---

## 4. Routing, Scroll & Navigation Defect Inventory

| ID | Location | Defect Description | Baseline Behavior | Desired Target Policy |
|---|---|---|---|---|
| **NAV-01** | `scrollRestoration.ts` | Indiscriminate `history.scrollRestoration = 'manual'` without POP history tracking | Browser Back and Forward clicks force page to top (0, 0), destroying user scroll context | Retain saved scroll position per history key during Back/Forward (POP) navigations |
| **NAV-02** | `AdminLayout.tsx` | Nested scroll container (`scrollContainerRef`) bypassed by global window scroll | Window scrolls, but admin content container can remain stuck midway on fast navigations | Synchronize both window and inner layout container on route commit |
| **NAV-03** | `App.tsx` | Query param / search string changes reset scroll position unexpectedly | Changing a filter tab or pagination resets scroll to the top of the page | Only reset scroll to top when `pathname` changes or navigation is an explicit `PUSH` |
| **NAV-04** | `SubEventRegister.tsx` | Double-hop network latency via `student-register` Edge Function | Student registration adds ~150ms extra round trip before executing `student_register_atomic` | Invoke `student_register_atomic` directly via Supabase PostgREST client |
| **NAV-05** | `StudentCertificates.tsx` | 14 individual `@fontsource` font weights imported statically in certificate module | Increases bundle weight with unneeded Latin-ext font weights | Retain required display weights (600, 700) and eliminate unused weights |
| **NAV-06** | `AssessmentAttempt.tsx` | Blur event proctoring sensitivity triggers false strikes on OS dialogs | Any loss of window focus triggers immediate strike even if `document.hidden` is false | Enforce 3-second recovery window for blur before logging an authoritative violation strike |
| **NAV-07** | `AssessmentAttempt.tsx` | Simultaneous submission burst at deadline ($t = \text{deadline}$) | All students submit at the exact same millisecond, risking connection pool exhaustion | Stagger automatic timeout submissions with a safe client-side jitter window (500–2500ms) |

---

## 5. Security & Governance Baseline

- **Content Security Policy (CSP):** `firebase.json` allows `'unsafe-inline'` and `'unsafe-eval'`. Removing `'unsafe-eval'` is blocked only by `lottie-web`'s default build. Switching to `lottie-web/build/player/lottie_light` removes `eval` completely.
- **Admin Allowlist Defense-in-Depth:** In `supabase/functions/_shared/auth.ts`, `resolveCoordinatorOrAdmin` checked `role === 'ADMIN'` but omitted verification against `ADMIN_ALLOWLIST`.
- **Coordinator Session Lifetime:** `public.coordinator_sessions` had a fixed 1-hour expiration but lacked an idle inactivity timeout (15 minutes of silence).
- **Assessment Certificates:** Strict adherence to rule: Assessment feature must NEVER issue certificates. Migration 130 deleted legacy assessment certificates; existing event certificates remain untouched.

---

## 6. Baseline Scorecard Starting Position

| Category | Weight | Initial Score | Weighted Pts | Key Baseline Deficiencies |
|---|:---:|:---:|:---:|---|
| Frontend Performance & Rendering | 15% | **86** | 12.90 | Broken Back/Forward scroll restoration; blur proctoring false-positive sensitivity; font weight over-importing. |
| Backend & Server-Side Efficiency | 20% | **88** | 17.60 | Edge Function double-hop on student registrations; inconsistent allowlist fallback in `auth.ts`. |
| Database & Data Integrity | 20% | **85** | 17.00 | Write amplification on `student_autosave_answer`; scalar subqueries in `get_assessment_live_host_snapshot`. |
| Authentication & Security | 15% | **91** | 13.65 | CSP `'unsafe-eval'` directive; lack of coordinator 15-minute idle inactivity timeout. |
| Performance & Scalability Evidence | 15% | **76** | 11.40 | Synchronous submission spike contention at assessment deadline; unindexed telemetry aggregates. |
| Assessment Scoring & Workflows | 10% | **89** | 8.90 | Question start timestamp drift during out-of-order navigation (`student_view_question` missing). |
| Infrastructure & Reliability | 5% | **84** | 4.20 | Lack of automated PR CI/CD verification workflow (`.github/workflows/ci.yml`). |
| **Total Baseline** | **100%** | — | **85.7 / 100** | Initial baseline rating: **STRONG** (Target: **$\ge$ 98 / 100**). |
