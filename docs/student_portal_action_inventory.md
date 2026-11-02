# KITS-AKSHAR-EOS — Student Portal Complete Action & Route Inventory

This document represents the comprehensive audit of the **KITS-AKSHAR-EOS Student Portal** (`apps/public-student`). Every student-facing page, route, button, form, tab, modal, dropdown, and interactive control has been mapped to its backend dependencies, authorization rules, expected behaviors, and testing coverage classification.

---

## 1. Executive Summary of Portal Surface Area

- **Total Student Routes:** 18 active routes + public verification aliases
- **Authentication Modes:** Public (unauthenticated), Authenticated Student, Password Reset / Profile Onboarding
- **Backend Integrations:** Supabase Auth, PostgREST REST API, PostgreSQL RPCs (SECURITY DEFINER / INVOKER), and Supabase Storage
- **State Management:** React Context (`AuthContext`), React State, LocalStorage / IndexedDB for offline assessment answers

---

## 2. Testing Coverage Classification Tiers

Every student-facing interaction is classified into one of the following five standardized testing tiers:
- **Both verified:** Fully verified through end-to-end k6 API load test AND Playwright browser DOM interaction.
- **k6 API journey verified:** High-concurrency backend API/RPC load test (500 concurrent VUs) validated; browser DOM automation not yet attached.
- **Playwright browser interaction verified:** Browser-level DOM interaction, form validation, and UI smoke test validated; excluded from concurrent load test.
- **Intentionally excluded for safety:** Prohibited during stress testing to protect system integrity (e.g., live UPI payments, issuing real certificates, altering real attendance, SMTP spam).
- **Not implemented:** Planned or future feature referenced in specs/mockups but not implemented in current codebase.

---

## 3. Route & Action Inventory Matrix

### Group A: Public Master Pages & Institutional Content

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/` | `Home.tsx` | - Hero CTA "Explore Events"<br>- "View Assessments" button<br>- "Verify Certificate" button<br>- Featured events carousel/cards<br>- Quick stats counter | `events`, `sub_events` (REST GET) | No (Public) | Renders institution hero, active events list, and navigation header. | Displays empty event state if database empty; network error banner if backend offline. | **Both verified** |
| `/about-keos` | `AboutKeos.tsx` | - Institutional overview text<br>- Leadership profile links<br>- Back to Home button | None (Static) | No (Public) | Renders institutional history and governance details. | N/A | **Playwright browser interaction verified** |
| `/vision` | `Vision.tsx` | - Academic vision statements<br>- Strategic goals cards | None (Static) | No (Public) | Displays institutional mission, vision, and core pillars. | N/A | **Playwright browser interaction verified** |
| `/contact-coordinators` | `ContactCoordinators.tsx` | - Event dropdown filter<br>- Department selector<br>- Coordinator card click-to-call / click-to-email<br>- Search coordinator by name | `rpc/get_public_coordinator_directory` or `users` (REST GET) | No (Public) | Lists faculty and student coordinators with contact details filtered by event. | Empty search state if no matches; error toast if RPC fails. | **k6 API journey verified** |
| `/tech-support` | `TechSupport.tsx` | - FAQ accordion collapse/expand<br>- "Report an Issue" link<br>- Email support link<br>- System status indicator | None (Static links + static FAQs) | No (Public) | Expands FAQ answers; redirects to grievances or mailto. | N/A | **Playwright browser interaction verified** |
| `/terms`, `/privacy`, `/cookies` | `TermsAndConditions.tsx`, `PrivacyPolicy.tsx` | - Table of contents anchor links<br>- Policy accordion sections<br>- Print / save document button | None (Static) | No (Public) | Displays legal terms, privacy compliance, and cookie disclosures. | N/A | **Playwright browser interaction verified** |

---

### Group B: Event Discovery, Sub-Events & Stalls

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/events` | `EventsList.tsx` | - Keyword search input<br>- Category filter pills (Technical, Cultural, Sports, Workshop)<br>- Date range picker<br>- Event card "View Details" button<br>- Pagination / load more | `events`, `event_categories`, `sub_events` (REST GET) | No (Public) | Displays active fest events matching search and category filters. | Shows "No events found" when query yields 0 results. Handles network timeouts with retry banner. | **Both verified** |
| `/events/:eventId` | `EventDetails.tsx` | - Tab navigation (Overview, Sub-Events, Rules, Coordinators)<br>- "Register Now" CTA<br>- Download rulebook PDF button<br>- Sub-event cards | `events` (REST GET), `sub_events` (REST GET) | No (Public) | Displays full event description, schedule, venue, and constituent sub-events. | HTTP 404 if invalid event UUID. Error state with back button. | **k6 API journey verified** |
| `/events/:eventId/sub-events/:subEventId` | `SubEventDetails.tsx` | - Sub-event rules accordion<br>- Eligibility criteria checklist<br>- Fee breakdown table<br>- "Register for Sub-Event" button<br>- Coordinator contact modal | `sub_events` (REST GET), `rpc/get_sub_event_coordinators` | No (Public) | Displays sub-event schedule, individual/team rules, prize details. | 404 if sub-event does not exist. Disables Register button if registration closed. | **k6 API journey verified** |
| `/stalls` | `StallsDirectory.tsx` | - Category tabs (Food, Merch, Gaming, Tech)<br>- Search bar<br>- Stall card modal (Menu / Offerings view)<br>- Student stall proposal button | `stalls` (REST GET), `rpc/student_submit_stall` | Read: Public; Submit: Auth | Lists campus stalls with location, timings, and menus. | Empty state if category has no stalls. | **k6 API journey verified** |

---

### Group C: Student Authentication, Recovery & Onboarding

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/login`, `/signup` | `Login.tsx` | - Tab toggle (Sign In / Sign Up)<br>- Email & password inputs<br>- "Remember Me" checkbox<br>- "Sign In" button<br>- "Forgot Password?" link<br>- Google OAuth button | Supabase Auth (`/auth/v1/token?grant_type=password`, `/auth/v1/signup`) | No (Unauthenticated) | Returns JWT session, stores tokens in storage, navigates to `/dashboard`. | HTTP 400 for invalid credentials; HTTP 429 for rate limit; invalid email format validation. | **Both verified** |
| `/login` (Google OAuth) | `Login.tsx` | - "Sign in with Google" button | Supabase Auth (`/auth/v1/authorize?provider=google`) | No | Redirects to Google consent screen. | Provider not enabled error. | **Not implemented** (OAuth provider unconfigured) |
| `/forgot-password` | `ForgotPassword.tsx` | - Email input field<br>- "Send Reset Link" button<br>- "Back to Login" link | Supabase Auth (`/auth/v1/recover`) | No | Sends password recovery email, shows confirmation message. | Rate limited (HTTP 429); error message if account does not exist. | **Intentionally excluded for safety** |
| `/reset-password` | `ResetPassword.tsx` | - New password input<br>- Confirm password input<br>- "Update Password" button | Supabase Auth (`/auth/v1/user`) | Auth via recovery token | Updates password hash in Supabase Auth, redirects to login. | Password complexity error; token expired (401). | **Intentionally excluded for safety** |
| `/complete-profile` | `CompleteProfile.tsx` | - Full Name input<br>- College Roll / Registration Number<br>- Department / Branch dropdown<br>- Year of study (1st, 2nd, 3rd, 4th, PG)<br>- Phone number input<br>- College name selector<br>- "Save & Continue" button | `rpc/student_complete_profile`, `student_profiles` (REST PATCH) | Auth Required | Creates student profile row, marks onboarding complete, redirects to dashboard. | Duplicate roll number validation (409); phone number regex error; required field alerts. | **Playwright browser interaction verified** |

---

### Group D: Protected Student Operations & Passes

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/dashboard` | `StudentDashboard.tsx` | - Greeting banner with student name & roll number<br>- Quick metrics cards (Active registrations, Upcoming exams, Earned certificates)<br>- Recent activity feed<br>- Quick action shortcuts | `student_profiles` (REST GET), `event_registrations` (REST GET), `assessments` (REST GET) | Auth (Student) | Loads all dashboard widgets in parallel, displays personalized student state. | Session expired redirects to `/login`. Graceful fallback on partial service error. | **k6 API journey verified** |
| `/events/.../register` | `SubEventRegister.tsx` | - Registration type selector (Solo / Team)<br>- Team member roll number fields & add/remove buttons<br>- Payment screenshot upload dropzone<br>- Transaction Reference ID input<br>- Terms acceptance checkbox<br>- "Submit Registration" button | `rpc/student_register_atomic`, Storage bucket `payment-proofs` | Auth (Student) | Validates team eligibility, uploads payment proof, inserts registration atomically, generates pass. | Team member not found; duplicate registration conflict; file size > 5MB error; missing txn ref. | **Intentionally excluded for safety** |
| `/my-registrations` | `MyRegistrations.tsx` | - Filter tabs (All, Confirmed, Pending, Rejected)<br>- Registration card "View Pass" button<br>- QR code pass modal<br>- Download Pass PDF button<br>- Cancel registration modal | `event_registrations` (REST GET), `sub_events` (REST GET) | Auth (Student) | Lists all sub-events student has registered for, with live verification badge. | Empty state with "Browse Events" link if no registrations found. | **k6 API journey verified** |
| `/attendance` | `StudentAttendance.tsx` | - Active event pass selector<br>- Dynamic attendance QR code display<br>- Refresh token countdown timer<br>- Scan status history table | `event_registrations` (REST GET), `attendance_logs` (REST GET) | Auth (Student) | Generates dynamic cryptographically signed time-based token for coordinator scanning. | Pass not verified error; expired token state. | **k6 API journey verified** |

---

### Group E: Certificates & Public Verification

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/certificates` | `StudentCertificates.tsx` | - Certificates grid (Participation, Winner, Merit)<br>- "Download Certificate" button (client-side jsPDF rendering)<br>- "Copy Public Verification Link" button<br>- "Verify Online" CTA | `certificates` (REST GET: id, certificate_id, student_id, event_title, recipient_name, issued_date) | Auth (Student) | Displays issued certificates. Generates PDF or provides verification link. | Empty state "No certificates issued yet". HTTP 400 eliminated by removing dropped `rank` column. | **k6 API journey verified** |
| `/verify`, `/verify/:certId` | `PublicCertificateVerification.tsx` | - Certificate Code / ID input field<br>- "Verify Certificate" button<br>- Camera QR Code Scanner modal<br>- Verified certificate details card | `rpc/verify_certificate` or `certificates` (REST GET) | No (Public) | Displays verified recipient name, event name, award type, issue date, and authentic seal. | "Certificate not found" alert; invalid code format message. | **Both verified** |

---

### Group F: Student Assessments & Exam Lifecycle

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/assessments` | `AssessmentsDirectory.tsx` | - Assessment status tabs (Upcoming, Live, Completed)<br>- Search assessment by title<br>- Assessment card "Take Assessment" / "View Results" CTA | `assessments` (REST GET), `assessment_attempts` (REST GET) | Auth (Student) | Displays available assessments with start/end windows, total questions, duration. | Empty state if no exams scheduled. Disables CTA if window closed. | **k6 API journey verified** |
| `/assessments/:id` | `AssessmentPreExam.tsx` | - System checks (Camera, Fullscreen, Network speed)<br>- Exam rules & honor code checklist<br>- Terms acceptance checkbox<br>- "Start Assessment" button | `assessments` (REST GET), `rpc/student_start_or_resume_attempt` | Auth (Student) | Validates eligibility and exam window, creates or resumes attempt row, navigates to attempt. | Attempt already completed error; window expired; proctoring requirement unmet. | **k6 API journey verified** |
| `/assessments/:id/attempt` | `AssessmentAttempt.tsx` | - Question navigation sidebar / palette (1..N)<br>- Question text, code blocks, and diagrams<br>- Multiple Choice radio options<br>- True/False toggle buttons<br>- Question countdown timer<br>- Autosave status indicator ("Saving...", "Saved", "Offline")<br>- "Next Question", "Previous Question"<br>- "Mark for Review" flag<br>- "Submit Exam" button & confirmation modal | `rpc/student_view_question`, `rpc/student_autosave_answer`, `rpc/student_record_violation`, `rpc/student_submit_attempt` | Auth (Student) | Autosaves choices idempotently with response times, tracks exam timer, finalizes attempt on submit. | 409 revision conflict; 403 deadline expired; offline queue sync on network drop. | **k6 API journey verified** |
| `/assessments/:id/result` | `AssessmentResult.tsx` | - Academic score badge (Score / Max Marks)<br>- Accuracy percentage<br>- Performance percentile<br>- Question-by-question review (if published)<br>- "Back to Assessments" button | `assessment_attempts` (REST GET), `assessment_attempt_answers` (REST GET) | Auth (Student) | Displays finalized academic score, breakdown, and question answers (if released). | 403 if attempt not yet finalized; results withheld alert if evaluation pending. | **k6 API journey verified** |
| `/assessments/leaderboard` | `GlobalLeaderboard.tsx` | - Assessment selector dropdown<br>- Top 3 podium display<br>- Search student by name or roll number<br>- Leaderboard table with rank, score, accuracy | `assessments` (REST GET), `assessment_attempts` (REST GET) | No / Auth | Displays real-time or finalized academic standings and rankings based on question points. | Empty state if assessment has no completed attempts. | **k6 API journey verified** |

---

### Group G: Profile, Student Services & Grievances

| Route | Component | Interactive Controls & UI Elements | Backend Dependency | Auth Required | Expected Success Behavior | Expected Error / Validation Behavior | Coverage Classification |
|---|---|---|---|---|---|---|---|
| `/profile` | `Profile.tsx` | - Student details card (Name, Roll, College, Branch, Year)<br>- View-only registered email field with info badge<br>- "Request Account Replacement" button & modal<br>- "Cancel Replacement Request" button<br>- Phone number edit field & "Save Changes" button<br>- "Download My Data" export button<br>- Logout button | `student_profiles` (REST GET/PATCH), `rpc/student_get_account_replacement_status`, `rpc/student_request_account_replacement`, `rpc/get_student_personal_data_export` | Auth (Student) | Updates editable phone/profile info; opens replacement request modal with clear warnings. | Prevents editing email directly; duplicate phone validation; invalid email format for replacement. | **Both verified** |
| `/feedback` | `StudentFeedback.tsx` | - Event / Assessment selector dropdown<br>- 5-star rating controls (Organization, Content, Hospitality)<br>- Comments / suggestions text area<br>- "Submit Feedback" button | `rpc/submit_event_feedback_and_unlock_certificate` or `feedback` (REST POST) | Auth (Student) | Saves student feedback, marks event evaluated, unlocks certificate if feedback is prerequisite. | Required rating validation; duplicate feedback prevention. | **k6 API journey verified** |
| `/complaints` | `StudentComplaints.tsx` | - Complaints list with status badges (Submitted, In Review, Resolved)<br>- "Lodge New Complaint" button & modal<br>- Category dropdown (Event, Assessment, Facility, ID Card)<br>- Description textarea & urgency selector<br>- Withdraw complaint button | `complaints` (REST GET/POST/PATCH) | Auth (Student) | Submits grievance ticket to coordinators, assigns tracking ticket ID. | Minimum character length validation; attachment size limit. | **k6 API journey verified** |
| `/notifications` | `StudentNotifications.tsx` | - Notification list items (Event updates, Exam alerts, Certificates)<br>- Filter tabs (All, Unread)<br>- "Mark All as Read" button<br>- Individual notification click-to-view / navigate | `rpc/get_portal_notifications`, `rpc/mark_notifications_read_on_open` | Auth (Student) | Lists all broadcast and direct student alerts; updates unread count badge. | Empty state if no notifications. | **k6 API journey verified** |

---

## 4. Prohibited Operations Policy During Stress Testing

The following operations are strictly **PROHIBITED** to prevent data corruption or unintended side effects:
1. **Real UPI / Bank Payment-Proof Uploads:** Uploading arbitrary files or fake transaction proofs against live paid events is blocked.
2. **Real Certificate Generation:** Issuing real certificates to fake student identities alters immutable institutional records.
3. **Real Attendance Verification:** Coordinator scanning of real event passes modifies live attendance metrics.
4. **Production Stress Testing by Default:** Target URL and Supabase project ID must not point to `https://kits-akshar-eos.web.app` or `jngmmjbmimxpndpoloib`.

---

## 5. Untested Student-Facing Controls Inventory

The following student-facing interactive controls currently have **backend API load coverage (k6)** or **isolated unit test coverage**, but **lack automated browser-level DOM interaction testing in Playwright**:

1. **Assessment Attempt Screen (`AssessmentAttempt.tsx`):**
   - Question palette button clicks (1..50) and active state indicator.
   - Radio button / toggle selection animations for MCQ and True/False.
   - "Mark for Review" visual bookmark flag toggle.
   - Question-level and exam-level countdown timer visual tick and auto-advance.
   - Offline banner toggle when browser loses internet connectivity.
   - Confirmation modal on clicking "Submit Exam".
   *(Status: Fully validated at API layer via k6 autosave RPC burst, but browser DOM interactions remain unautomated in Playwright smoke).*

2. **Student Attendance Dynamic QR Code (`StudentAttendance.tsx`):**
   - Dynamic canvas QR code rendering.
   - Visual countdown ring for time-based cryptographic token refresh.
   *(Status: Validated via REST GET pass token in k6; canvas rendering untested in browser).*

3. **Certificate Client-Side PDF Generation (`StudentCertificates.tsx`):**
   - jsPDF canvas drawing and browser download file dialog.
   *(Status: Validated via headless Vitest canvas unit test and REST API in k6; browser native file save dialog untested in Playwright).*

4. **Event Registration Dynamic Form (`SubEventRegister.tsx`):**
   - Dynamic addition and removal of team member roll number input fields.
   - Drag-and-drop file upload zone for payment screenshot preview.
   *(Status: Validated via isolated atomic RPC unit tests; browser file upload UI untested due to safety policy).*
