# ALAGA feature verification checklist

Reviewed November 7, 2026; authenticated results reconciled November 8, 2026. Target: local production build at http://localhost:3100, based on working tree over bb056e5, including the uncommitted portal fixes.

## Result

Not yet ready to mark every feature as working. **94 automated tests passed. 50 of 51 local HTTP checks passed; one access-control check failed.** The production build passed earlier in this chat for the same application changes. Real password authentication and authenticated HTTP/API reads were tested with the five user-authorized accounts: 99/100 original assertions passed. The remaining assertion was an exact role-label mismatch, subsequently confirmed to be supported legacy Staff with solo_parent access. Full interactive browser workflows and successful real signup remain pending. No test accounts were created, no OTPs were sent, and no business records were changed; normal sign-in/sign-out activity logs and last-login timestamps were updated.

## Authenticated verification — November 7 run, reviewed November 8

Scope: actual Supabase password authentication for four portal accounts, actual beneficiary password endpoint, normal portal cookie creation, page HTTP responses, read APIs, expected role denials, and logout endpoint responses. These were HTTP-level tests, not browser clicks or screenshots. HTML 200 verifies server delivery only; client hydration and visual layout remain unverified.

- [x] **Admin — 21/21 original assertions passed.** Password login, matching profile, cookie creation, five portal pages, resident/request lists, analytics, reports metadata, activity, logs, notifications, users, account/renewal lists, staff activity and logout endpoint.
- [x] **PWD Coordinator — 21/21 passed.** Password login and staff reads succeeded. Users, account approval, renewal approval and staff-activity endpoints denied access with 403.
- [x] **Senior Citizen Coordinator — 21/21 passed.** Same sign-in/read/access-denial checks succeeded.
- [x] **Solo Parent account — sign-in/read/access-denial checks passed.** Original score 20/21 because the stored role is Staff. Follow-up read confirmed Active status and exactly solo_parent sector access. Existing getRoleSectorAccess/getEffectiveStaffRole helpers intentionally support this legacy configuration. No role change was made; exact role-label assertion remains recorded in raw evidence.
- [x] **Beneficiary — 16/16 passed.** Password login, all five page responses, profile, card, renewal status, activity/logs and own requests succeeded. A different resident ID returned 403; users endpoint returned 401. Logout endpoint succeeded and a request without the cookie returned 401.
- [ ] Verify that rendered page contents and returned record sets match each role/sector, including pagination beyond the first five records. HTTP status alone does not prove content correctness.
- [ ] Verify cookie removal in an actual browser and behavior of a copied pre-logout token. The HTTP checks do not establish server-side session revocation.
- [ ] Run actual signup, SMS/email receipt, uploads, camera/OCR, approval/release mutations, report export/print and complete renewal workflows on designated test data.

Evidence: tmp/feature-audit/authenticated-results.json (100 assertions, credentials/tokens/record bodies omitted). Follow-up account configuration check: Active legacy Staff, sector_access=[solo_parent]. The local server from that run was no longer listening on port 3100 when checked November 8; restart it before repeating requests.

## How to read this checklist

- PASS-HTTP: an actual local HTTP request passed the stated expectation. A page returning 200 is not proof that its interactive workflow works.
- PASS-UNIT: isolated automated test passed with fixtures/mocks; not a real provider/database login.
- FAIL: reproduced locally. FAIL-CODE/FAIL-CONFIG: confirmed source/configuration gap, not an attempted exploit.
- PENDING: not executed end-to-end; do not mark complete until a tester records evidence.
- Checked boxes mean the specific check passed, not the entire feature family.

## Test-account and environment prerequisites

- [x] Checked the three designated seeded beneficiary contacts: none exist in the configured database.
- [x] Searched staff profiles labeled test: none matched. Other accounts were not assumed to be disposable.
- [x] User supplied and authorized five existing accounts for authentication and read-only checks. Credentials are not stored in this checklist. This does not mark the accounts or their records disposable.
- [ ] Confirm whether local Supabase configuration points to an isolated test project; localhost alone does not isolate the remote database.
- [ ] Provide approved test email/mobile and synthetic ID fixtures for actual signup and provider tests.
- [ ] Agree which test records may be created, updated and removed.

## Public pages and navigation

- [x] **F001 — PASS-HTTP**: Home, signup, beneficiary login, staff login, and resubmission URLs return HTTP 200.
- [x] **F002 — PASS-HTTP**: All 13 admin routes redirect unauthenticated visitors to staff login.
- [x] **F003 — PASS-HTTP**: All five beneficiary feature routes redirect unauthenticated visitors to beneficiary login.
- [ ] **F004 — PENDING**: Navigate every menu and back button on desktop and mobile; confirm no blank screens or console errors.
- [ ] **F005 — PENDING**: Verify keyboard navigation, focus, validation messages, dark mode, and small-screen layouts.

## Beneficiary signup

- [x] **F006 — PASS-HTTP**: Empty signup payload is rejected with HTTP 400 before creating an application.
- [x] **F007 — PASS-UNIT**: Missing consent, missing mandatory fields, and invalid verification method are rejected.
- [x] **F008 — PASS-HTTP**: Empty SMS send, SMS verify, and email verification payloads return HTTP 400 without sending messages.
- [x] **F009 — PASS-UNIT**: OCR parsing recognizes supported ID types and rejects unsupported IDs in fixture tests.
- [x] **F010 — PASS-UNIT**: Approval accepts manual review/passed face status with complete documents and rejects missing documents.
- [ ] **F011 — PENDING**: Submit valid signup through SMS: receive code, verify, upload test front/back ID and selfie, accept consent, submit once. Expect one Pending application.
- [ ] **F012 — PENDING**: Repeat signup through email: receive full code, verify, and confirm verified channel is stored correctly.
- [ ] **F013 — PENDING**: Check wrong/expired/consumed OTPs and resend lockout against an isolated database; no extra paid SMS.
- [ ] **F014 — PENDING**: Verify duplicate contact/email rejection and simultaneous duplicate submissions.
- [ ] **F015 — PENDING**: Check sector, age, birthday, guardian, consent, password, and representative validation in the actual form.
- [ ] **F016 — PENDING**: Verify camera permission denied, unavailable camera, blurry image, face mismatch, manual review, and OCR outage flows.
- [ ] **F017 — PENDING**: Verify upload type/size failures, offline retries, and prevention of duplicate submission.
- [ ] **F018 — PENDING**: Incomplete application: receive resubmission code, change requested fields, upload replacements, resubmit, reject expired token.

## Sign-in and sign-out

- [x] **F019 — PASS-HTTP**: Unauthenticated staff session creation and Google beneficiary session exchange return HTTP 401.
- [x] **F020 — PASS-HTTP**: Empty beneficiary password-login payload returns HTTP 400.
- [x] **F021 — PASS-UNIT**: Admin, legacy Staff, PWD, Solo Parent, and Senior Citizen Coordinator roles pass the active staff guard.
- [x] **F022 — PASS-UNIT**: Inactive staff, invalid bearer token, and missing token are rejected.
- [x] **F023 — PASS-UNIT**: Staff/coordinator/beneficiary roles fail the admin-only guard.
- [x] **F024 — PASS-UNIT**: Staff session creation sets HttpOnly/Secure/SameSite cookies; logout sets zero max-age.
- [x] **F025 — PASS-UNIT**: Correct beneficiary password returns a session for allowed resident statuses; inactive resident is rejected.
- [x] **F026 — PASS-UNIT**: Pending/incomplete/rejected application guidance is shown only after validating the password.
- [x] **F027 — PASS-UNIT**: Wrong beneficiary passwords do not reveal application status; five failed attempts trigger local lockout in fixtures.
- [ ] **F028 — PENDING**: Actual Admin password sign-in: authenticate with Supabase, create cookie, open dashboard, refresh, sign out, verify old session is denied.
- [ ] **F029 — PENDING**: Repeat actual sign-in and sign-out for each coordinator role and any legacy Staff account.
- [ ] **F030 — PENDING**: Actual approved beneficiary sign-in, refresh, navigation, sign-out, and session-expiry behavior.
- [ ] **F031 — PENDING**: Google sign-in/callback: registered approved email succeeds; unapproved or unknown email is denied.
- [ ] **F032 — PENDING**: Password reset: new password works, old password fails, prior sessions are revoked as required.
- [ ] **F033 — PENDING**: Cross-tab identity changes, cookie/localStorage disagreement, and token expiry during an open form.

## Admin features

- [x] **F034 — PASS-HTTP**: Users, residents, account requests, analytics, staff activity, renewal lists, reports, activity logs and document APIs reject missing login.
- [x] **F035 — PASS-UNIT**: Local cache regression: account/role/sector changes and late responses do not reuse another account cache.
- [ ] **F036 — PENDING**: Dashboard/analytics totals and date/sector filters match test database records; realtime updates refresh once.
- [ ] **F037 — PENDING**: Residents: search, sort, filters, pagination, view, edit, reset password and documented delete restrictions.
- [ ] **F038 — PENDING**: Walk-in registration: create test resident, upload photo, validate duplicate contact and primary/secondary sector.
- [ ] **F039 — PENDING**: Account review: view ID/selfie/OCR, approve once, mark incomplete with remarks, resubmit, archive as supported.
- [ ] **F040 — PENDING**: User management: create each supported role, edit access, deactivate/reactivate, reset password, protect last active admin.
- [ ] **F041 — PENDING**: Guidelines: edit ceilings and requirements as Admin; persist and reload them; reject staff changes.
- [ ] **F042 — PENDING**: Assistance records and request details match the selected resident and retain the correct documents.
- [x] **F043 — PASS-UNIT**: Direct API status-transition tests reject Pending/Resubmitted to Released and reopening Released. Valid workflow transitions reach the mocked write boundary.
- [ ] **F044 — PENDING**: End-to-end request decisions: Pending -> Approved -> Released; Incomplete -> Resubmitted; records, SMS and activity logs agree.
- [ ] **F045 — PENDING**: QR issuance, card download/print, scan verification, expired/revoked card rejection, and cross-sector scan denial.
- [ ] **F046 — PENDING**: ID renewals: approve/incomplete, remarks, replacement documents, new expiry, and duplicate pending request protection.
- [ ] **F047 — PENDING**: Reports: filter, generate PDF/Excel, verify totals, layout, permissions and downloaded filenames.
- [x] **F048 — PASS-UNIT**: Activity-log query filters and PDF helper generation pass existing tests.
- [ ] **F049 — PENDING**: Activity logs: search/filter/pagination/export reflect actual mutations and correct acting user.
- [ ] **F050 — PENDING**: Notifications: unread count, mark-read, links, audience filtering and refresh behavior.

## Staff/coordinator features

- [x] **F051 — PASS-UNIT**: Primary-sector rules constrain coordinator access; secondary sector alone does not grant access.
- [x] **F052 — PASS-UNIT**: Legacy single-sector staff resolve to the expected coordinator role for logs.
- [ ] **F053 — PENDING**: PWD Coordinator sees only authorized PWD records, requests, analytics and reports.
- [ ] **F054 — PENDING**: Solo Parent Coordinator sees only authorized Solo Parent records, requests, analytics and reports.
- [ ] **F055 — PENDING**: Senior Citizen Coordinator sees only authorized Senior Citizen records, requests, analytics and reports.
- [ ] **F056 — PENDING**: Direct URL/API access to user management, signup approval and renewal approval is denied to coordinators.
- [ ] **F057 — PENDING**: Open another sector resident/document/request by ID; expect denial without any data disclosure.
- [ ] **F058 — PENDING**: Register, edit and process test beneficiaries in the assigned sector; verify actor names and notifications.
- [ ] **F059 — PENDING**: Switch Admin -> staff and staff sector A -> staff sector B in the same tab; verify local cache fix visually.

## Beneficiary features

- [x] **F060 — PASS-HTTP**: Profile, profile photo, ID card and renewal read APIs reject missing session.
- [x] **F061 — PASS-UNIT**: Dashboard identity reads server-provided context without localStorage; changing identity changes the rendered ID.
- [x] **F062 — PASS-UNIT**: One active request and three-month cooldown rules pass tests; release date is the cooldown reference.
- [ ] **F063 — PENDING**: Dashboard counts and current status match the authenticated beneficiary records.
- [ ] **F064 — PENDING**: Delete only the test account localStorage hints while keeping its cookie; dashboard/history still load correctly.
- [ ] **F065 — PENDING**: Submit each assistance type, attach test requirements, validate amounts and capture exactly one reference.
- [ ] **F066 — PENDING**: Active request/cooldown blocks repeat submission server-side; changing request type cannot bypass it.
- [ ] **F067 — PENDING**: My Requests details, documents and status timeline are accurate; edit/resubmit only incomplete requests.
- [ ] **F068 — PENDING**: My Profile, profile image, QR card, download/print and renewal requirements load correctly.
- [ ] **F069 — PENDING**: Expired/Renewal Pending IDs restrict service actions while keeping the intended renewal path available.
- [ ] **F070 — PENDING**: Activity/notifications show only the current beneficiary; another resident ID cannot expose records.
- [ ] **F071 — PENDING**: Refresh/back/retry after failed submission does not duplicate requests or uploads.

## Notifications, operations and security

- [x] **F072 — PASS-UNIT**: SMS text templates, verified-channel routing, retry windows and failure reporting pass mocked tests.
- [x] **F073 — PASS-UNIT**: Reminder jobs exclude active requests, retry failed sends and suppress previously successful sends in fixtures.
- [x] **F074 — PASS-HTTP**: Both reminder endpoints reject missing authorization with HTTP 401.
- [x] **F075 — PASS-HTTP**: Local health endpoint reports HTTP 200 with the configured database.
- [ ] **F076 — FAIL**: Eligibility API permits unauthenticated reads: GET /api/assistance-requests/eligibility returned 200. Source queries records without role or sector checks.
- [ ] **F077 — FAIL-CODE**: Document URL validation still uses a substring match; face image fetch accepts those URLs. Strict URL/asset validation remains outstanding.
- [ ] **F078 — FAIL-CODE**: Document-view endpoint has no document ownership/sector lookup; upload code does not request authenticated Cloudinary delivery.
- [ ] **F079 — FAIL-CODE**: Face/OCR initial signup endpoints have no application-level rate limit; OTP counter updates are not atomic.
- [ ] **F080 — FAIL-CONFIG**: CI push trigger lists main/master/registration-v2, not the current registrationv3-Activitylogsv2 branch; PR-triggered checks still exist.
- [ ] **F081 — PENDING**: Live SMS/email receipt, provider failures, retries, credits/quota and delivery status.
- [ ] **F082 — PENDING**: Confirm deployed SQL migrations, RLS and storage rules using anon, beneficiary and coordinator identities.
- [ ] **F083 — PENDING**: Confirm password-reset session revocation, backups/restore, monitoring and production rollback.
- [ ] **F084 — PENDING**: Mobile full-page load/render metrics and authenticated slow-network behavior; HTTP checks alone do not measure browser speed.
- [ ] **F085 — PENDING**: Verify all local fixes after deployment; this review does not certify the older live deployment.

## Repeatable checks and evidence

```powershell
node --test lib/*.test.mjs
node node_modules/next/dist/bin/next start -p 3100
# In a separate terminal:
node scripts/check-feature-access.mjs http://localhost:3100
```

The smoke script intentionally exits nonzero while the eligibility endpoint remains unprotected. It makes only read requests and empty-body requests to prevalidated rejection paths.

- Raw HTTP evidence: `tmp/feature-audit/access-results.json`
- Full automated test output: `tmp/feature-audit/unit-results.txt`
- New auth tests: `lib/authenticationFlows.test.mjs`
- Earlier portal regression tests: `lib/portalRegression.test.mjs`
- Eligibility exposure: `app/api/assistance-requests/eligibility/route.js:13`

## Manual execution record

For each pending case, record: case ID, account role (no password), environment, date, steps, expected result, actual result, screenshot/log reference, and PASS/FAIL. Test the normal path, missing/invalid input, denied access, provider/network failure, and retry behavior. Record cleanup for test data.

## Priority order

1. Protect eligibility reads with authentication and sector filtering; add negative regression coverage.
2. Complete document privacy/URL validation and expensive endpoint spam protection.
3. Designate isolated test accounts and execute actual signup -> approval -> login -> request -> release -> cooldown and renewal flows.
4. Run the checklist for each coordinator sector and beneficiary identity, including account switching.
5. Deploy verified fixes, then repeat production-safe smoke checks and authorized provider checks.
