# Late Pickup — backend local handoff (D4–D8)

Status: implementation and PostgreSQL17.12 local regression completed; **READY_FOR_SQL_REVIEW**, not deployment/live UAT approval. Target future testing only PINJAM_TESTING `kaflptksvqwcurzacifs`. Draft019 and020 remain local. No Supabase/Auth/deployment changes or external email were performed.

## Frontend contract

API_CONTRACT_PINJAM.md §9.4–9.5 is authoritative for this stage.

1. Only ADMIN ACTIVE sees the late action. Use `services.admin.previewLateQr(originalPayload)` for QR scanner action LATE_PICKUP, or `services.admin.previewLatePickup(bookingId, originalPayload)` when booking ID is known. These are read-only POSTs; never put the QR in query strings/logs.
2. Render eligible/reasons and server_time/deadline_at. Ineligible reasons are successful preview data, not a grant. STAFF cannot request ADMIN preview or confirmation. A normal STAFF scan still rejects expired PICKUP.
3. Display booking/peminjam/unit, reason, recipient and explicit confirmation of actual handover. Reason10–1000; representative name1–255 required only for REPRESENTATIVE; note0–2000/null. Unknown actor/status/time/override fields are rejected.
4. Generate a new Idempotency-Key8–128 only for a new deliberate operation. Call `services.admin.confirmLatePickup(id, payload, key)`. Disable duplicate submit; display server result after success. Do not update booking status optimistically.
5. The returned authorization is a consumed history record, not a reusable grant. Never pass its ID to a STAFF endpoint to bypass rules.
6. If timeout/unknown outcome occurs, fetch detail/preview to diagnose and replay the same key/payload if appropriate. Preview can now be ineligible because the first request committed. Do not create a fresh key automatically.
7. Successful confirmation returns booking FULFILLED, loan ACTIVE, unit BORROWED, authorization and audit IDs. Re-fetch normal detail/history. Outbox is queued transactionally, not sent inline.
8. For return, retain/display the original QR obtained from backend. Do not fabricate a QR from booking_code or use qr_token_hash as qr_payload. Expired pickup time does not block RETURN with correct bound ACTIVE loan. Revoked/used/wrong binding still rejects.
9. Return summary qr_status.valid is return eligibility. is_expired can remain true for elapsed pickup expiry; expiry_applies_to=PICKUP. Do not disable return solely by time/estimated return.
10. No UI was implemented in this backend stage. ADMIN controls and user-visible live UAT evidence remain frontend/integration work.

Endpoints:
- POST `/api/v1/admin/bookings/{bookingId}/late-pickup/preview` body `{qr_payload}`.
- POST `/api/v1/admin/bookings/{bookingId}/late-pickup` body reason/confirmed/qr_payload/received_by/representative_name?/note?, mandatory Idempotency-Key.
- Existing POST `/api/v1/staff/qr/validate` action LATE_PICKUP (ADMIN only); PICKUP/RETURN keep their normal result shapes.
- Existing owner booking QR GET permits late presentation only after read-only SQL eligibility; never changes QR or booking.
- Existing return confirmation now permits elapsed pickup expiry with real bound loan; standard inspection/photo rules remain.

All ADMIN preview/confirmation responses no-store; new routes use standard error/meta.request_id envelope. Contract error table covers status/time/assignment/resource/QR/key/concurrency failures. Forbidden or inactive actor requires session/account diagnosis, not another override.

## SQL and backend dependencies

Draft `20261126000020_admin_late_pickup.sql` adds:
- Immutable/RLS-protected late_pickup_authorizations with unique booking/QR/loan, deferred loan FK and final binding constraint; service_role SELECT only, no direct writes/DELETE/TRUNCATE.
- RPC `rpc_admin_late_pickup_preview`, `rpc_admin_late_pickup`, `rpc_komting_late_qr_presentation` (EXECUTE service_role only), private eligibility helper.
- Expired pickup exception only for exact authorization issued/consumed in the same transaction, matching ADMIN/loan/QR/timestamp. Existing identity/revocation/replay/expiry-edit guards retained.
- Return guard checks final bound RETURNED loan and inspection; return RPC inserts inspection before consuming QR and uses wall clock after locks.
- Booking creation and normal pickup share borrower-first locking with late pickup; normal pickup rechecks time after waits and requires QR hash/scope. These are consistency dependencies, not additional override paths.

Existing001–019 files are unchanged. Never replay them on Supabase. Apply019 then020 only after separate review and target preflight/approval. Client source deployed before RPCs must fail503; there is no REST mutation fallback in related create/pickup/return paths.

Local SQL runner bootstraps a fresh private PostgreSQL cluster with TCP disabled, trusted local-only roles and stub auth.uid, applies001–020, runs original019 regression and new late cases, then stops/removes only its own cluster. It accepts no database URL or Supabase environment and never calls Auth/email APIs.

Commands:

```bash
npm run test:unit:be
npm run test:unit:fe
npm run typecheck
npm run lint
PINJAM_LOCAL_PG_BIN=/opt/homebrew/opt/postgresql@17/bin npm run test:late-pickup:sql:local
```

Original `test:mod14:sql:local` remains pinned to001–019 even when newer drafts exist.

## Verification limits / remaining work

- PostgreSQL real tests validate SQL, rollback, constraints, ACL, row-lock races and original-token return. They do not prove deployed Supabase owner/default privileges, API gateway behavior or actual auth provider integration; local auth.uid is a stub.
- The test suite simulates an expiry worker UPDATE with status predicate; it does not claim an actual scheduled expiry/midnight job exists or is deployed.
- Source change preserves fine/inspection/business logic from016; automatic fine policy was not introduced or expanded.
- Transport abort does not prove SQL rollback. Idempotency and explicit diagnosis remain necessary. Actual server statement-timeout settings should be checked during migration/deployment review; this stage changes no deployment config.
- Migration review, testing project apply, fingerprint baseline, live fixture UAT and frontend UI remain separately authorized steps. No production changes, commit, push or branch switch.
