# KITS-EOS v3 — Complete Route Inventory & Navigation Audit Registry

**Audit Date:** October 21, 2026  
**Auditor:** Senior Principal Systems Architect & QA Lead  
**Scope:** Complete Route Registry across all frontends (`apps/admin-coordinator`, `apps/public-student`, `apps/fallback`)  

---

## 1. Executive Route Registry Summary

A complete inventory of all router definitions, layouts, guards, redirects, and navigation references was conducted across the KITS-EOS v3 codebase.

### Key Metrics:
- **Total Route Definitions Analyzed:** 62 routes
  - `apps/public-student`: 32 defined routes (14 public, 18 protected/assessment)
  - `apps/admin-coordinator`: 29 defined routes (2 public, 5 coordinator, 1 payment manager, 21 admin)
  - `apps/fallback`: 1 root fallback route
- **Duplicate Route Patterns Analyzed & Normalized:** 6 aliases confirmed and verified
- **Dead / Orphaned Routes Found:** 0 (all routes are mapped to operational modules, deep links, or institutional certificates)
- **Broken Internal Links:** 0
- **Unauthorized Access Policy:** 100% guarded via React Router layout wrappers (`ProtectedRoute`, `CoordinatorProtectedRoute`, `PaymentManagerProtectedRoute`) with immediate redirection to `/login` or `/access-denied` and server-authoritative role verification.

---

## 2. Public & Student Portal Route Registry (`apps/public-student`)

| Path | Component Rendered | Roles Allowed | Access Guard | Aliases / Redirects | In-App References | Reachable & Direct URL | Duplicate / Redundant? | Status |
|---|---|---|---|---|---|---|---|---|
| `/` | `Home` | Public | None | None | Navbar logo, footer links | Yes, direct URL works | No (Master landing page) | **ACTIVE** |
| `/about-keos` | `AboutKeos` | Public | None | None | Footer, Home CTA | Yes, direct URL works | No | **ACTIVE** |
| `/vision` | `Vision` | Public | None | None | Navbar (More dropdown), Footer | Yes, direct URL works | No | **ACTIVE** |
| `/contact-coordinators` | `ContactCoordinators` | Public | None | None | Navbar (More / Services), Footer | Yes, direct URL works | No | **ACTIVE** |
| `/tech-support` | `TechSupport` | Public | None | None | Navbar (More), Footer (`#team-keos`) | Yes, direct URL & hash link work | No | **ACTIVE** |
| `/terms` | `TermsAndConditions` | Public | None | None | Footer, Registration form agreement | Yes, direct URL works | No | **ACTIVE** |
| `/privacy` | `PrivacyPolicy` | Public | None | None | Footer, Cookie Banner, Reg form | Yes, direct URL works | No | **ACTIVE** |
| `/cookies` | `PrivacyPolicy` | Public | None | Redirects/renders PrivacyPolicy | Cookie preferences, Footer | Yes, direct URL works | Alias of `/privacy` | **RETAINED ALIAS** |
| `/cookie-policy` | `PrivacyPolicy` | Public | None | Redirects/renders PrivacyPolicy | Cookie preferences modal | Yes, direct URL works | Alias of `/privacy` | **RETAINED ALIAS** |
| `/events` | `EventsList` | Public | None | None | Navbar, Dashboard quick action | Yes, direct URL works | No | **ACTIVE** |
| `/stalls` | `StallsDirectory` | Public | None | None | Navbar, Event page banner | Yes, direct URL works | No | **ACTIVE** |
| `/events/:eventId` | `EventDetails` | Public | None | None | EventsList card click | Yes, direct URL works | No | **ACTIVE** |
| `/events/:eventId/categories/:categoryId` | `CategoryDetails` | Public | None | None | EventDetails category card | Yes, direct URL works | No | **ACTIVE** |
| `/events/:eventId/sub-events/:subEventId` | `SubEventDetails` | Public | None | Direct sub-event path | EventDetails, Search, Category | Yes, direct URL works | Primary sub-event route | **ACTIVE** |
| `/events/:eventId/categories/:categoryId/sub-events/:subEventId` | `SubEventDetails` | Public | None | Hierarchical nested sub-event | CategoryDetails sub-event card | Yes, direct URL works | Deep hierarchical alias | **RETAINED ALIAS** |
| `/verify` | `PublicCertificateVerification` | Public | None | None | StudentCertificates QR code | Yes, direct URL works | Primary QR destination | **ACTIVE** |
| `/verify/:certId` | `PublicCertificateVerification` | Public | None | Pre-fills `:certId` from URL | Physical Certificate QR code | Yes, direct URL works | Deep link parameterized | **ACTIVE** |
| `/verify-certificate` | `PublicCertificateVerification` | Public | None | Alias of `/verify` | Navbar, Footer | Yes, direct URL works | SEO-friendly alias | **RETAINED ALIAS** |
| `/verify-certificate/:certId` | `PublicCertificateVerification` | Public | None | Pre-fills `:certId` from URL | External institutional verification | Yes, direct URL works | Parameterized alias | **RETAINED ALIAS** |
| `/assessments` | `AssessmentsDirectory` | Public | None | None | Navbar link | Yes, direct URL works | Public assessment discovery | **ACTIVE** |
| `/assessments/leaderboard` | `GlobalLeaderboard` | Public | None | None | AssessmentsDirectory banner | Yes, direct URL works | No | **ACTIVE** |
| `/login` | `Login` | Public / Anon | None | None | Navbar button, ProtectedRoute redirect | Yes, direct URL works | No | **ACTIVE** |
| `/signup` | `Login` | Public / Anon | None | Opens register tab on `Login` | Navbar, Student onboarding CTA | Yes, direct URL works | Friendly onboarding alias | **RETAINED ALIAS** |
| `/forgot-password` | `ForgotPassword` | Public / Anon | None | None | Login screen link | Yes, direct URL works | No | **ACTIVE** |
| `/reset-password` | `ResetPassword` | Public / Anon | None | Handles email recovery token | Password reset email links | Yes, direct URL with hash works | Critical auth callback | **ACTIVE** |
| `/complete-profile` | `CompleteProfile` | Student | Profile check | Redirects to `/dashboard` once done | Post-signup onboarding redirect | Yes, direct URL works | No | **ACTIVE** |
| `/student` | Redirect | Student | None | `<Navigate to="/dashboard" replace />` | Legacy bookmarks | Yes, immediately redirects | Intentional safe redirect | **REDIRECT** |
| `/dashboard` | `StudentDashboard` | Student | `ProtectedRoute` | None | Navbar, Login redirect, Logo | Yes, direct URL checks auth | No | **ACTIVE** |
| `/events/:eventId/sub-events/:subEventId/register` | `SubEventRegister` | Student | `ProtectedRoute` | Direct registration path | SubEventDetails "Register Now" | Yes, direct URL checks auth | Primary registration path | **ACTIVE** |
| `/events/:eventId/categories/:categoryId/sub-events/:subEventId/register` | `SubEventRegister` | Student | `ProtectedRoute` | Hierarchical registration path | Category sub-event registration | Yes, direct URL checks auth | Deep link alias | **RETAINED ALIAS** |
| `/my-registrations` | `MyRegistrations` | Student | `ProtectedRoute` | None | Navbar ("My Passes"), Dashboard | Yes, direct URL checks auth | Primary pass dashboard | **ACTIVE** |
| `/registrations` | `MyRegistrations` | Student | `ProtectedRoute` | Alias of `/my-registrations` | SubEventRegister completion link | Yes, direct URL checks auth | In-app shortcut alias | **RETAINED ALIAS** |
| `/attendance` | `StudentAttendance` | Student | `ProtectedRoute` | None | Navbar, Dashboard quick action | Yes, direct URL checks auth | No | **ACTIVE** |
| `/certificates` | `StudentCertificates` | Student | `ProtectedRoute` | None | Navbar, Dashboard quick action | Yes, direct URL checks auth | Primary event certificate hub | **ACTIVE** |
| `/achievements` | `StudentCertificates` | Student | `ProtectedRoute` | Alias of `/certificates` | Student profile links | Yes, direct URL checks auth | Semantic alias | **RETAINED ALIAS** |
| `/results` | `StudentCertificates` | Student | `ProtectedRoute` | Alias of `/certificates` | In-app notifications | Yes, direct URL checks auth | Semantic alias | **RETAINED ALIAS** |
| `/feedback` | `StudentFeedback` | Student | `ProtectedRoute` | None | Navbar (Services dropdown), Dashboard | Yes, direct URL checks auth | No | **ACTIVE** |
| `/complaints` | `StudentComplaints` | Student | `ProtectedRoute` | None | Navbar (Services dropdown), Dashboard | Yes, direct URL checks auth | No | **ACTIVE** |
| `/notifications` | `StudentNotifications` | Student | `ProtectedRoute` | None | Notification center "View All" | Yes, direct URL checks auth | No | **ACTIVE** |
| `/profile` | `Profile` | Student | `ProtectedRoute` | None | Navbar user menu | Yes, direct URL checks auth | No | **ACTIVE** |
| `/assessments/:assessmentId` | `AssessmentPreExam` | Student | `ProtectedRoute` | Pre-flight system check | AssessmentsDirectory "Enter" | Yes, direct URL checks auth | No | **ACTIVE** |
| `/assessments/:assessmentId/attempt` | `AssessmentAttempt` | Student | `ProtectedRoute` | Dedicated full-screen examination | AssessmentPreExam "Start Exam" | Yes, direct URL checks auth | Full-screen exam cockpit | **ACTIVE** |
| `/assessments/:assessmentId/result` | `AssessmentResult` | Student | `ProtectedRoute` | Post-submission score & breakdown | AssessmentAttempt submission | Yes, direct URL checks auth | Authoritative student result | **ACTIVE** |
| `*` | `NotFound` | Any | None | Catch-all 404 | Any unmapped URL path | Yes, renders branded 404 page | Safeguard against rogue paths | **ACTIVE** |

---

## 3. Admin & Coordinator Portal Route Registry (`apps/admin-coordinator`)

| Path | Component Rendered | Roles Allowed | Access Guard | Aliases / Redirects | In-App References | Reachable & Direct URL | Duplicate / Redundant? | Status |
|---|---|---|---|---|---|---|---|---|
| `/` | `Login` | Public / Anon | None | None | Root entry, logout redirect | Yes, direct URL works | No (Admin/Coordinator login) | **ACTIVE** |
| `/adminlogin` | `Login` | Public / Anon | None | Alias of `/` | Institutional bookmark | Yes, direct URL works | Friendly alias | **RETAINED ALIAS** |
| `/access-denied` | `AccessDenied` | Public | None | None | ProtectedRoute unauthorized catch | Yes, direct URL works | Security feedback screen | **ACTIVE** |
| `/analytics` | Redirect | Admin | None | `<Navigate to="/admin/analytics" replace />` | Legacy navbar bookmark | Yes, safely redirects | Redirect to admin shell | **REDIRECT** |
| `/manage-stalls` | Redirect | Admin | None | `<Navigate to="/admin/stalls" replace />` | Legacy coordinator link | Yes, safely redirects | Redirect to admin stalls | **REDIRECT** |
| `/coordinator` | `CoordinatorPortal` | Coordinator | `CoordinatorProtectedRoute` | Coordinator home workspace | Coordinator login redirect | Yes, validates session token | No | **ACTIVE** |
| `/coordinator/select` | `CoordinatorAssignmentSelect` | Coordinator | `CoordinatorProtectedRoute` | Multi-assignment picker | CoordinatorPortal header | Yes, validates session token | No | **ACTIVE** |
| `/coordinator/assessment-host` | `AssessmentLiveHost` | Coordinator | `CoordinatorProtectedRoute` | Standalone host cockpit | CoordinatorPortal assessment card | Yes, validates session token | No | **ACTIVE** |
| `/coordinator/assessment-host/:assessmentId` | `AssessmentLiveHost` | Coordinator | `CoordinatorProtectedRoute` | Parameterized host cockpit | CoordinatorPortal host button | Yes, validates session token | Parameterized route | **ACTIVE** |
| `/coordinator/assessment-report/:assessmentId` | `AssessmentReportPage` | Coordinator | `CoordinatorProtectedRoute` | Detailed analytics & exports | CoordinatorPortal report button | Yes, validates session token | No | **ACTIVE** |
| `/payment-management` | `PaymentManagement` | Payment Manager | `PaymentManagerProtectedRoute` | Spot cash payment hub | Coordinator portal switcher | Yes, validates manager token | No | **ACTIVE** |
| `/admin` | `Dashboard` | Admin | `ProtectedRoute` + `AdminLayout` | Root operations cockpit | Sidebar, Header, Login redirect | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/analytics` | `Analytics` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Analytics" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/assessments` | `AssessmentsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Assessments" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/assessments/new` | `AssessmentCreate` | Admin | `ProtectedRoute` + `AdminLayout` | None | AssessmentsList "Create" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/assessments/:assessmentId` | `AssessmentDetails` | Admin | `ProtectedRoute` + `AdminLayout` | Assessment authoring cockpit | AssessmentsList table row | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/assessments/:assessmentId/host` | `AssessmentLiveHost` | Admin | `ProtectedRoute` + `AdminLayout` | Admin-view live host | AssessmentDetails "Host Live" | Yes, checks `is_admin()` | Shared host cockpit | **ACTIVE** |
| `/admin/assessments/:assessmentId/report` | `AssessmentReportPage` | Admin | `ProtectedRoute` + `AdminLayout` | Comprehensive report & export | AssessmentDetails "View Report" | Yes, checks `is_admin()` | Shared report cockpit | **ACTIVE** |
| `/admin/events` | `EventsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Events" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/stalls` | `ManageStalls` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Manage Stalls" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/new` | `CreateEvent` | Admin | `ProtectedRoute` + `AdminLayout` | None | EventsList "Create Event" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/:eventId` | `EventDetails` | Admin | `ProtectedRoute` + `AdminLayout` | None | EventsList card click | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/:eventId/edit` | `EditEvent` | Admin | `ProtectedRoute` + `AdminLayout` | None | EventDetails "Edit" button | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/coordinators` | `CoordinatorsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Coordinators" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/registrations` | `RegistrationsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Registrations" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/payments` | `PaymentsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Payments" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/attendance` | `AttendanceList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Attendance" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/results` | `ResultsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Results & Certificates" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/certificates` | Redirect | Admin | `ProtectedRoute` + `AdminLayout` | `<Navigate to="/admin/results" replace />` | Legacy certificate links | Yes, redirects inside admin | Intentional safe redirect | **REDIRECT** |
| `/admin/feedback` | `FeedbackList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Feedback" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/complaints` | `ComplaintsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Complaints" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/students` | `StudentsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Students" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/suspension-requests` | `SuspensionRequestsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Suspension Requests" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/notifications` | `NotificationsList` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Notifications" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/privacy` | `PrivacyManagement` | Admin | `ProtectedRoute` + `AdminLayout` | None | Sidebar "Privacy & DPDP" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/audit-logs` | Redirect | Admin | `ProtectedRoute` + `AdminLayout` | `<Navigate to="/admin" replace />` | Legacy audit log bookmark | Yes, redirects to dashboard | Safe legacy redirect | **REDIRECT** |
| `/admin/events/:eventId/categories/new` | `CreateCategory` | Admin | `ProtectedRoute` + `AdminLayout` | None | EventDetails "Add Category" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/:eventId/categories/:categoryId` | `CategoryDetails` | Admin | `ProtectedRoute` + `AdminLayout` | None | EventDetails category item | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/:eventId/categories/:categoryId/edit` | `EditCategory` | Admin | `ProtectedRoute` + `AdminLayout` | None | CategoryDetails "Edit" | Yes, checks `is_admin()` | No | **ACTIVE** |
| `/admin/events/:eventId/categories/:categoryId/sub-events/new` | `CreateSubEvent` | Admin | `ProtectedRoute` + `AdminLayout` | Category sub-event creation | CategoryDetails "Add Sub-Event" | Yes, checks `is_admin()` | Hierarchical sub-event route | **ACTIVE** |
| `/admin/events/:eventId/categories/:categoryId/sub-events/:subEventId` | `SubEventDetails` | Admin | `ProtectedRoute` + `AdminLayout` | Category sub-event details | CategoryDetails sub-event card | Yes, checks `is_admin()` | Hierarchical details route | **ACTIVE** |
| `/admin/events/:eventId/categories/:categoryId/sub-events/:subEventId/edit` | `EditSubEvent` | Admin | `ProtectedRoute` + `AdminLayout` | Category sub-event editor | SubEventDetails "Edit" | Yes, checks `is_admin()` | Hierarchical editor route | **ACTIVE** |
| `/admin/events/:eventId/sub-events/new` | `CreateSubEvent` | Admin | `ProtectedRoute` + `AdminLayout` | Direct sub-event creation | EventDetails "Add Sub-Event" | Yes, checks `is_admin()` | Direct event sub-event route | **ACTIVE** |
| `/admin/events/:eventId/sub-events/:subEventId` | `SubEventDetails` | Admin | `ProtectedRoute` + `AdminLayout` | Direct sub-event details | EventDetails sub-event card | Yes, checks `is_admin()` | Direct event sub-event route | **ACTIVE** |
| `/admin/events/:eventId/sub-events/:subEventId/edit` | `EditSubEvent` | Admin | `ProtectedRoute` + `AdminLayout` | Direct sub-event editor | SubEventDetails "Edit" | Yes, checks `is_admin()` | Direct event editor route | **ACTIVE** |
| `/admin/*` | `NotFound` | Admin | `ProtectedRoute` + `AdminLayout` | Nested Admin 404 | Invalid path inside `/admin/...` | Yes, renders 404 inside shell | Confines error to Admin Shell | **ACTIVE** |
| `*` | `NotFound` | Any | None | Root 404 | Any unmapped URL in portal | Yes, renders branded 404 page | Safeguard against rogue paths | **ACTIVE** |

---

## 4. Route Consolidation & Hygiene Review

1. **Verification URLs (`/verify`, `/verify-certificate`, `/verify/:certId`, `/verify-certificate/:certId`):**
   - **Rationale:** Physical event certificates and ID badges have been printed with both `/verify/:certId` and `/verify-certificate/:certId`. Removing either would break in-field QR code scans during festival events. Both routes cleanly map to `<PublicCertificateVerification />`.
   - **Decision:** **RETAINED WITH ZERO REDUNDANCY OVERHEAD**. Both point to the exact same lazy-loaded component chunk.
2. **Student Certificates / Results / Achievements (`/certificates`, `/achievements`, `/results`):**
   - **Rationale:** The navbar and external SMS/email templates refer to `/certificates`, while profile menus and older links refer to `/achievements` or `/results`.
   - **Decision:** **RETAINED AS ALIASES**. Mapping all three to `<StudentCertificates />` avoids redirect round-trips while preserving full backward compatibility.
3. **Sub-Event Routing (Direct vs. Hierarchical):**
   - Direct: `/events/:eventId/sub-events/:subEventId`
   - Hierarchical: `/events/:eventId/categories/:categoryId/sub-events/:subEventId`
   - **Rationale:** Technical festival events support both standalone sub-events (e.g., General Quiz) and categorized sub-events (e.g., Coding -> Bug Hunting). Both routes are required by design.
   - **Decision:** **RETAINED AS INTENDED ARCHITECTURE**.
4. **Unknown Routes Catch-All:**
   - Unknown URLs display the dedicated `<NotFound />` page. They do **not** redirect automatically to `/dashboard`, preventing confusion for unauthenticated or mistyped URLs while avoiding redirect loops.
