# PINJAM Database Foundation (`supabase/`)

Dokumentasi ringkas untuk struktur migrasi database PINJAM berdasarkan `PRD_PINJAM_FINAL.md` (v2.0.0), `BACKEND_SPEC_PINJAM.md` (v1.0.0), dan `API_CONTRACT_PINJAM.md` (v1.0.0).

## Urutan Migration

Semua file migration bersifat **non-destruktif**, tidak mengubah histori migration sebelumnya, dan dibungkus transaksi `BEGIN; ... COMMIT;`.

| Urutan | File | Cakupan |
|---|---|---|
| 001 | `20261126000001_extensions_and_shared_functions.sql` | Ekstensi `pgcrypto`, `btree_gist`, fungsi trigger `set_updated_at()`, dan fungsi append-only `prevent_audit_log_mutation()`. |
| 002 | `20261126000002_identity_and_komting_tables.sql` | Tabel `users`, `komting_applications`, `komting_assignments` beserta partial unique indexes untuk mencegah duplikasi aplikasi aktif dan memastikan maksimal 1 komting aktif per kelas dan per mahasiswa. |
| 003 | `20261126000003_inventory_and_operating_hours_tables.sql` | Tabel `projectors` (memisahkan `physical_status` dari status booking/loan) dan `operating_hours` (konfigurasi harian zona `Asia/Jakarta`). |
| 004 | `20261126000004_booking_loan_inspection_maintenance_qr_tables.sql` | Tabel `bookings` (dengan `EXCLUDE USING gist` anti-overlap dan validasi tanggal lokal `Asia/Jakarta`), `loans`, `return_inspections` (wajib bukti foto bila rusak/tidak lengkap), `maintenance_records`, dan `qr_tokens` (opaque hashed token mendukung pickup lalu return tanpa replay). |
| 005 | `20261126000005_outbox_audit_and_idempotency_tables.sql` | Tabel `email_outbox`, `audit_logs` (append-only via trigger + dukungan aktor `SYSTEM`), dan `idempotency_records`. |
| 006 | `20261126000006_enable_rls_and_policies.sql` | Mengaktifkan RLS pada seluruh 13 tabel `public`, mencabut hak tulis langsung untuk `anon`/`authenticated`, serta menerapkan kebijakan `SELECT` least-privilege berbasis `auth.uid()`. |
| 007 | `20261126000007_remediate_integrity_and_security.sql` | Perbaikan integritas relasi (composite FK `loans`↔`bookings` dan `qr_tokens`↔`loans`), anti-replay trigger QR, kelengkapan return + deferred cross-table constraint triggers, konsistensi `projectors.is_active` / `audit_logs` / `idempotency_records` (`IN_PROGRESS`), pencabutan penuh privilege client/default privileges, dan `search_path = ''`. |
| 008 | `20261126000008_final_database_integrity_remediation.sql` | Penguatan lifecycle QR (`revoked_at` tidak dapat diaktifkan ulang, `token_hash`/`scope`/`created_at` immutable, tolak konsumsi token kedaluwarsa), konsistensi dua arah `bookings` (`FULFILLED` = tepat 1 loan; non-`FULFILLED` = 0 loan), proteksi `DELETE` & perubahan FK pada `loans`/`return_inspections`/`maintenance_records`, konsistensi `unit_disposition`↔`projectors.physical_status`, dan `BORROWED` wajib punya `ACTIVE` loan. |
| 009 | `20261126000009_fix_deferred_triggers_and_qr_security.sql` | Memperbaiki kelima deferred constraint trigger agar membaca **kondisi akhir record dari tabel berdasarkan primary key**, serta menutup celah QR security (`revoked_at` + `loan_id` pada insert, proteksi token selesai, aturan `expires_at`). |
| 010 | `20261126000010_fix_sql_trigger_and_qr_clock.sql` | Memperbaiki deteksi `DELETE` pada `verify_projector_status_consistency()` dengan menyimpan `v_projector_exists := FOUND` sebelum `SELECT EXISTS`, mengganti `pg_catalog.now()` ke `pg_catalog.clock_timestamp()` pada validasi expiry QR, serta menambahkan `projector_lifecycle_seq` / `lifecycle_seq` agar urutan kausal `return_inspections` vs `maintenance_records` akurat meski dieksekusi dalam satu transaksi yang sama. |
| 011 | `20261126000011_grant_service_role_privileges.sql` | Memberikan `GRANT` eksplisit pada tabel (`SELECT, INSERT` pada `audit_logs`; `ALL` pada 12 tabel lain), sequence, fungsi di `public`, serta `ALTER DEFAULT PRIVILEGES` khusus untuk `service_role` agar backend client tidak terkena `42501 permission denied` bila `001`–`010` dijalankan lewat `psql`. |
| 012 | `20261126000012_komting_atomic_workflows.sql` | Menambahkan 4 RPC PostgreSQL atomik (`rpc_admin_approve_komting_application`, `rpc_admin_reject_komting_application`, `rpc_admin_approve_komting_replacement`, `rpc_admin_deactivate_komting_assignment`) dengan `FOR UPDATE` locking, audit log, dan email outbox dalam satu transaksi (`EXECUTE` hanya untuk `service_role`). |
| 013 | `20261126000013_be3_operating_hours_and_projector_workflows.sql` | Menambahkan RPC atomik BE-3 (`rpc_admin_upsert_operating_hours` dengan per-date advisory lock dan deteksi konflik `CONFIRMED` booking, serta `rpc_admin_deactivate_projector` dengan validasi transaksi aktif dan audit log) khusus untuk `service_role`. |
| 014 | `20261126000014_be4_booking_and_pickup_atomic_workflows.sql` | Menambahkan RPC atomik BE-4 (`rpc_komting_create_booking`, `rpc_komting_cancel_booking`, dan `rpc_staff_confirm_pickup`) dengan row-level locking, QR lifecycle, audit log, dan outbox notification event dalam satu transaksi atomik. |

## Protokol Transaksi Server-Side & Concurrency

Exclusion constraint `excl_bookings_no_overlap_per_projector` pada `bookings` **tidak cukup** sendirian untuk menjaga konsistensi lintas tabel (misalnya benturan booking hari ini terhadap `loans` berstatus `ACTIVE`, perubahan `projectors.physical_status`, atau race condition antara pickup dengan cancel/expiry). Backend wajib menjalankan operasi mutasi di dalam transaksi PostgreSQL (`service_role` / server-side DB pool) dengan urutan row locking yang konsisten untuk mencegah deadlock:

1. **Create Booking (`POST /api/v1/bookings`):**
   - Reservasi kunci idempotency (`INSERT INTO idempotency_records ... ON CONFLICT DO NOTHING`).
   - Kunci baris `users` + `komting_assignments` aktif (`FOR SHARE`/`FOR UPDATE`) untuk validasi status akun dan penugasan komting aktif.
   - Kunci baris `projectors` target (`SELECT ... FROM public.projectors WHERE id = $1 FOR UPDATE`) untuk memvalidasi `is_active = TRUE` dan `physical_status` (booking hari ini wajib `AVAILABLE`; booking besok diizinkan saat `BORROWED` selama bukan `MAINTENANCE`/`INACTIVE`).
   - Pastikan tidak ada `ACTIVE` loan untuk komting maupun tabrakan hari ini dengan unit yang sedang `BORROWED`.
   - Insert `bookings` (`CONFIRMED`), buat `qr_tokens`, `email_outbox`, `audit_logs`, lalu selesaikan `idempotency_records` dalam transaksi yang sama.
2. **Konfirmasi Pickup (`POST /api/v1/staff/bookings/{id}/pickup`):**
   - Kunci dalam urutan deterministik: `projectors` (`FOR UPDATE`) → `bookings` (`FOR UPDATE`) → `qr_tokens` (`FOR UPDATE`).
   - Validasi ulang window pickup, status booking `CONFIRMED`, `qr_tokens.pickup_used_at IS NULL`, `revoked_at IS NULL`, dan status fisik unit `AVAILABLE`.
   - Dalam satu transaksi atomik: update `bookings.status = 'FULFILLED'`, update `projectors.physical_status = 'BORROWED'`, insert `loans` (`ACTIVE`), update `qr_tokens` (`loan_id`, `pickup_used_at`, dan perpanjangan `expires_at` bila disepakati untuk fase return), insert `audit_logs` & `email_outbox`.
3. **Konfirmasi Return (`POST /api/v1/staff/loans/{id}/return`):**
   - Kunci `projectors` (`FOR UPDATE`) → `loans` (`FOR UPDATE`) → `qr_tokens` (`FOR UPDATE`).
   - Validasi `loans.status = 'ACTIVE'`, `qr_tokens.return_used_at IS NULL`, dan kelengkapan inspeksi/foto bukti.
   - Dalam satu transaksi atomik: update `loans.status = 'RETURNED'`, insert `return_inspections`, update `projectors.physical_status` (`AVAILABLE` atau `MAINTENANCE` sesuai `unit_disposition`), stamp `qr_tokens.return_used_at`, insert `audit_logs` & `email_outbox`.
4. **Scheduled Jobs (`midnight_availability`, `booking_expiry`) & Maintenance:**
   - Gunakan `SELECT ... FOR UPDATE SKIP LOCKED` pada kandidat booking/outbox dan kunci baris `projectors` (`FOR UPDATE`) saat mengubah `physical_status` atau membatalkan booking terdampak.

## Prosedur Verifikasi Lokal & Runtime Testing

### A. Validasi Statis (tanpa PostgreSQL hidup)

```bash
node supabase/tests/verify-migrations.mjs
```

### B. Validasi Runtime pada Dedicated Supabase Testing Project (Disarankan bila Docker tidak tersedia)

Siapkan **project Supabase testing yang terpisah** (bukan production dan bukan project PINJAM aktif), lalu jalankan `supabase/tests/run-runtime-validation.sh` menggunakan `psql` (tersedia di `/opt/homebrew/opt/libpq/bin/psql` atau `$PATH`):

```bash
TEST_DATABASE_URL="postgresql://postgres:<TEST_DB_PASSWORD>@db.<TEST_PROJECT_REF>.supabase.co:5432/postgres?sslmode=require" \
  bash supabase/tests/run-runtime-validation.sh
```

Script tersebut secara berurutan:
1. Menerapkan `001`–`010` dengan `ON_ERROR_STOP=1`.
2. Menjalankan `supabase/tests/verify-database-foundation.sql` (dalam `BEGIN; ... ROLLBACK;` untuk menguji seluruh trigger, deferred constraints, QR lifecycle/expiry, skenario booking/pickup/loan/return/inspection/maintenance, dan RLS multi-aktor `KOMTING A`, `KOMTING B`, `STAFF`, `ADMIN`).
3. Menjalankan `supabase/tests/verify-concurrency.sh` (dua koneksi `psql` paralel untuk menguji race condition `Idempotency-Key`, overlap booking, dan pickup ganda).

Atau melalui Supabase CLI (`npx supabase`) ke **project testing terpisah** setelah mengonfirmasi `<TEST_PROJECT_REF>`:

```bash
npx supabase link --project-ref <TEST_PROJECT_REF>
npx supabase db push --dry-run
npx supabase db push
```

> **Catatan:** Jangan menerapkan migration ke database Supabase production/aktif tanpa persetujuan tim dan backup terlebih dahulu.


## Draft migration 018 — STAFF invitation provisioning (belum diterapkan)

File: `migrations/20261126000018_staff_invitation_provisioning.sql`.

Menambahkan satu tabel operasi provisioning (RLS aktif, tidak ada akses client anon/authenticated) dan RPC service-role-only `rpc_staff_provisioning`. Reservasi profil STAFF PENDING_VERIFICATION, email/key uniqueness, advisory lock, row lock, lease 3 menit, grant onboarding terhash 15 menit, dan audit ditulis atomik. Tidak mengubah migrasi 001–017 atau akun yang sudah ada. Tidak menyimpan password atau token undangan. PostgreSQL dan Supabase Auth tetap merupakan dua sistem transaksi berbeda.

**Status: DRAFT. Jangan menjalankan file ini tanpa persetujuan eksplisit untuk PINJAM_TESTING.** Unit tests hanya memakai stub dan pemeriksaan statis SQL; belum ada validasi runtime PostgreSQL terhadap migrasi 018.

Setelah persetujuan tersedia, prosedur penerapan testing:

1. Pastikan target project ref tepat `kaflptksvqwcurzacifs`; jangan mengikuti contoh project lain dari laporan historis. Ambil snapshot baseline dan backup sesuai prosedur lingkungan.
2. Biarkan `PINJAM_STAFF_INVITATIONS_ENABLED=false`. Tinjau SQL 018, urutan migrasi 001–017 yang telah diterapkan, serta RLS/GRANT/revoke dan RPC dengan reviewer.
3. Terapkan **hanya 018** menggunakan prosedur migrasi yang disetujui, bukan runner runtime lama yang menjalankan ulang migrasi dan seed. Jangan menjalankan test harness live BE-2 atau provisioning akun baseline.
4. Periksa tabel/fungsi, uniqueness, penolakan akses anon/authenticated, dan audit. Pastikan sembilan assignment baseline dan fixture UAT tetap identik.
5. Konfigurasikan `STAFF_INVITATION_ORIGIN` sebagai origin tepat (tanpa trailing slash), HTTPS pada production. Konfigurasikan Site URL/redirect allowlist ke callback `/staff/invitation`, template Invite dan Reset Password berfragment sesuai API Contract §5.7, serta pengiriman email Auth/SMTP ke mailbox UAT yang disetujui. Email Auth ini terpisah dari transactional outbox aplikasi.
6. Setelah konfigurasi dan penerima UAT disetujui, aktifkan feature flag di lingkungan testing dan restart/rebuild sesuai mode server. Pengaktifan flag bukan bagian dari implementasi lokal ini.
7. Laksanakan UAT bertarget dengan satu mailbox STAFF baru yang disetujui. Jangan menyamakan `.test` fixture lama dengan alamat inbox yang dapat menerima email.

Risiko yang perlu divalidasi di testing: dukungan Auth provider untuk UUID yang ditentukan server dan pengundangan user unconfirmed yang dibuat Admin API; delivery SMTP; masa berlaku token; callback pada browser; concurrency/fencing PostgreSQL aktual. Email bisa dikirim lebih dari sekali pada resend eksplisit atau kegagalan lintas sistem; akun tetap menggunakan UUID tetap dan tidak diadopsi berdasarkan email.

UAT setelah persetujuan live:

- ADMIN undang mailbox baru; verifikasi satu profil pending, satu operasi, satu identitas Auth, audit, dan status UI.
- Sebelum menerima undangan, login/operasional STAFF harus ditolak.
- Klik undangan, verifikasi fragment dibuang dan token tidak masuk URL HTTP/log aplikasi; tetapkan password; cek ACTIVE + audit dan login STAFF berhasil.
- Replay key sama tidak membuat akun baru; perubahan payload pada key sama ditolak; email ADMIN/KOMTING/STAFF existing ditolak tanpa perubahan target.
- Link kedaluwarsa menampilkan error; resend eksplisit dan recovery onboarding terputus hanya menargetkan operasi yang sama.
- Simulasikan kegagalan parsial hanya melalui prosedur terkontrol yang disetujui; verifikasi profil tetap pending, retry setelah lease tidak membuat identitas baru.
- Pastikan baseline/fixture sebelumnya tidak berubah. Fase C edit dan aktivasi/nonaktivasi administratif tetap di luar cakupan.

### Manifest file Fase B (perubahan lokal)

File baru:

```text
supabase/migrations/20261126000018_staff_invitation_provisioning.sql
src/lib/staff/staff-invitation-service.ts
src/lib/staff/staff-invitation-http.ts
src/app/api/v1/admin/staff/provisioning/route.ts
src/app/api/v1/admin/staff/provisioning/[operationId]/route.ts
src/app/api/v1/admin/staff/provisioning/[operationId]/retry/route.ts
src/app/api/v1/staff-onboarding/accept/route.ts
src/app/api/v1/staff-onboarding/status/route.ts
src/app/api/v1/staff-onboarding/complete/route.ts
src/app/staff/invitation/page.tsx
src/features/admin/staff-invitation-panel.tsx
src/features/auth/staff-invitation-view.tsx
tests/be3/staff-invitation.test.ts
src/features/admin/__tests__/staff-invitation-panel.test.tsx
src/features/auth/__tests__/staff-invitation-view.test.tsx
```

File diperbarui pada Fase B (termasuk file Fase A yang masih untracked):

```text
.env.example
API_CONTRACT_PINJAM.md
package.json
src/types/domain.ts
src/lib/supabase/database.types.ts
src/services/contracts.ts
src/services/api/api-services.ts
src/services/mock/mock-services.ts
src/app/api/v1/admin/staff/route.ts
src/features/admin/admin-staff-management-view.tsx
src/features/admin/__tests__/admin-staff-management.test.tsx
src/services/api/__tests__/admin-staff-api.test.ts
supabase/README.md
```

Tidak ada perubahan Fase B pada logika Assignment Komting atau migrasi 001–017. Perubahan lokal dari tahap sebelumnya tetap dipertahankan.

### Validasi lokal Fase B — 28 November 2026

- `npm test`: backend **174/174 PASS** (Auth 19, BE-2 8, BE-3 49, BE-4 47, BE-5 35, BE-6 16); frontend **266/266 PASS**, 37 file.
- BE-3 mencakup **24 test provisioning baru**, termasuk pending STAFF ditolak pada guard operasional. Frontend mencakup form undangan, retry/idempotency, resend, token kedaluwarsa, penetapan password, dan adapter HTTP.
- `npm run typecheck`: PASS.
- `npm run lint`: PASS, 0 error; 6 warning lama di `tests/be6/email-and-outbox.test.ts`.
- `npm run build`: PASS, 58 halaman statis dihasilkan. Warning konvensi middleware deprecated sudah ada; tidak dimigrasikan dalam Fase B.
- `git diff --check`: PASS.
- Pengujian baru menggunakan stub/mocks dan pemeriksaan statis draft SQL. Migrasi tidak dieksekusi; RLS, locking/concurrency PostgreSQL aktual, delivery email dan UAT browser live tetap **NOT TESTED**.
- Tidak ada koneksi ke database live, akun STAFF live baru, undangan nyata, migrasi, commit/push/merge, atau pergantian branch selama implementasi ini. Feature flag tidak diaktifkan pada `.env.local`.

### Remediasi final draft 018 — 28 November 2026

Keempat temuan pre-migration review ditangani secara terfokus:

1. Guard worker pada COMPLETE/release_complete dan auth_ready/invited/failed menolak parameter lease NULL, stored lease ID/expiry NULL, mismatch, dan expiry aktual. Direct COMPLETE tidak memakai jalan pintas ACTIVE tanpa guard; replay HTTP tetap idempotent melalui claim_complete yang mengembalikan state final.
2. REVOKE ALL pada tabel baru mencakup service_role sebelum GRANT SELECT/INSERT/UPDATE. Default privilege global 011 tidak diubah; grant EXECUTE RPC tetap service_role-only.
3. Waktu kontrol status diambil setelah row lock operation dan profile diperoleh. Pemeriksaan expiry dan pembuatan TTL lease memakai clock_timestamp() aktual, termasuk grant expiry onboarding.
4. Service memeriksa ulang ACTIVE tepat setelah claim, sebelum ensure/send Auth atau transisi lanjutan.

File remediasi: draft 018, `src/lib/staff/staff-invitation-service.ts`, `tests/be3/staff-invitation.test.ts`, serta dokumentasi bagian ini. File regression lokal baru:

- `supabase/tests/staff-provisioning-lease-regression.sql`: 35 kasus RPC (7 kondisi lease × 5 transisi), penolakan direct COMPLETE ACTIVE/NULL, pemeriksaan RLS dan ACL tabel/RPC.
- `supabase/tests/run-staff-provisioning-local.mjs`: membuat cluster PostgreSQL sementara dengan Unix socket privat dan TCP nonaktif, mengompilasi definisi RPC/table/ACL dari draft ke fixture minimal, lalu menguji juga expiry selama antrean lock operation/profile dan TTL lease sesudah antrean. Runner tidak menerima connection string/live environment, tidak menjalankan migration runner, dan membersihkan cluster miliknya. SQL regression menolak session selain role/marker runner lokal.

Perintah opsional jika instalasi server PostgreSQL lengkap tersedia:

```sh
node supabase/tests/run-staff-provisioning-local.mjs
```

Bila perlu, `PINJAM_LOCAL_PG_BIN` dapat menunjuk direktori instalasi server lokal yang berisi postgres, initdb, pg_ctl dan psql. Jangan menggunakan connection URL Supabase. Fixture ini bukan pembuktian integrasi seluruh schema 001–017.

Hasil validasi remediasi:

- Backend terkait provisioning/daftar STAFF/session: **46/46 PASS** (26 invitation, 7 list, 13 session/guard).
- Frontend relevan: **20/20 PASS**, 5 file.
- Typecheck: PASS.
- Lint: 0 error, hanya 6 warning lama pada test outbox.
- Production build: PASS; warning middleware deprecated tetap di luar lingkup remediasi.
- git diff --check: PASS.
- PostgreSQL regression aktual: **NOT TESTED**. Binary server postgres tidak ditemukan; libpq client tersedia. Runner berhenti dengan exit 77 sebelum membuat cluster/koneksi. Unit/static assertions tidak dianggap membuktikan seluruh perilaku PostgreSQL.

Status hasil review source: **GO untuk persetujuan penerapan terkontrol ke PINJAM_TESTING dengan feature flag tetap nonaktif**. Tidak ada migrasi diterapkan atau operasi Auth/email live dilakukan. Verifikasi ACL/RLS dan schema aktual setelah penerapan serta UAT email masih diperlukan sesuai prosedur di atas. Migrasi 001–017 dan seluruh perubahan lokal sebelumnya dipertahankan.

## Draft019 — MOD-14 administrative transaction corrections

`20261126000019_admin_transaction_corrections.sql` is a **draft, not applied**.
It adds service-role-only context/correction RPCs over existing loan metadata and
preserves causal lifecycle sequence on descriptive-only loan/inspection edits.
It does not implement late pickup and does not change migrations001–018.

Local validation only:

```bash
npm run test:mod14
npm run test:mod14:sql:local
```

The SQL runner requires a full local PostgreSQL server installation. Optional
`PINJAM_LOCAL_PG_BIN` selects its binary directory, never a database URL. It starts
a fresh private cluster with TCP disabled, a private Unix socket, sanitized child
environment and no psql startup file. It bootstraps local roles and a stub
`auth.uid()` solely to compile001–019 with real tables, constraints and triggers;
then tests ACL, audit, idempotency, rollback, causal order and two-session races.
It does not connect to Supabase, use TEST_DATABASE_URL, or load application env.
Exit77 means **SQL NOT TESTED**, not PASS. Node syntax checks do not compile SQL.
A PostgreSQL installation must include pgcrypto and btree_gist for the baseline.
No migration may be applied to testing until actual SQL regression and security
review have passed and separate application approval is given.

## Draft020 — ADMIN late pickup and original QR return

Draft020 depends on001–019 and remains unapplied to Supabase. See
`LATE_PICKUP_BACKEND_HANDOFF.md` and API contract §9.4–9.5.

```bash
PINJAM_LOCAL_PG_BIN=/opt/homebrew/opt/postgresql@17/bin npm run test:late-pickup:sql:local
```

This uses a fresh private local cluster, Unix socket only, TCP disabled, no
application env/database URL, local auth.uid stub and real001–020 constraints.
It reruns019 regression and adds late eligibility, original expired-QR return,
revocation, ACL, actual two-session lock races, and injected audit/outbox/cache
rollback. It sends no email. The019 runner stays pinned to001–019. No migration
application to testing/production is part of these commands.

### Draft021 — expiry booking dan midnight availability

Lihat `BOOKING_JOBS_OPERATIONS.md` dan API_CONTRACT§18.1–18.2. Draft021 belum diterapkan remote. FR-020 menggunakan RPC expiry bounded; FR-021 membutuhkan bukti historis state unit pada boundary00.00. Tanpa bukti: NEEDS_ADMIN, tidak membatalkan berdasarkan kondisi saat job terlambat berjalan. Baseline observasi dimulai saat pemasangan, tidak dibackdate.

Regresi lokal penuh001–021: `npm run test:booking-expiry:sql:local`. Runner privat menolak URL/argumen koneksi, menonaktifkan TCP dan tidak memakai environment Supabase. Runner020 dipin001–020 agar draft021 tidak mengubah baseline uji sebelumnya. Scheduler/secret/worker ops belum dipasang; jangan menjalankan entrypoint ops terhadap lingkungan live tanpa persetujuan.

### Draft022 — reminder pickup dan overdue

`20261126000022_booking_loan_reminders.sql` menambah dua RPC producer, tanpa mengubah001–021 atau data baseline. Pickup disetujui30menit sebelum start satu kali, no catch-up sesudah start. Overdue mengikuti PRD7.12: satu pertama ketika ACTIVE melewati estimasi; recurring nonaktif. Reuse outbox/consumer existing, atomic audit marker/dedup. Lihat `REMINDER_JOBS_OPERATIONS.md` dan API_CONTRACT§18.3.

Regresi lokal: `npm run test:reminders:sql:local`; unit: `npm run test:reminders`. Runner021 dipin sampai021 agar draft022 tidak mengubah baseline regression terdahulu. Ops entrypoint kini memuat empat producer, tetapi belum dijalankan/diaktifkan; consumer email tetap terpisah. Tidak ada migration/provider/scheduler remote yang diubah.

### Tahap4C — STAFF dan katalog kelas/periode (draft023/024, lokal)

`npm run test:backend-final:sql:local` membuat cluster PostgreSQL sementara privat dengan Unix socket, TCP nonaktif dan environment koneksi tidak diwariskan. Runner tidak menerima URL/argumen DB. Menerapkan001–024 hanya pada cluster sementara untuk compile/upgrade regression; cluster dihentikan dan dihapus sesudah tes. Jangan menjalankan berkas regression SQL langsung pada database lain.

Draft023 menambah generation/cutoff login STAFF, RPC pengelolaan nama/status, dan gate sesi terverifikasi pada API/RLS. Draft024 menambah katalog mandiri, seed nama historis ke tabel baru, RPC ADMIN serta trigger class ACTIVE. RPC pengajuan KOMTING024 juga menyimpan pengajuan/audit/outbox secara atomik dengan consumer existing; tidak ada fallback REST. Tabel katalog hanya SELECT service_role; writes melalui RPC; anon/authenticated tidak memiliki akses tabel/RPC baru. Tidak ada Auth provider mutation atau pengiriman email.

Pengujian mencakup fingerprint users (kolom lama), assignments/bookings/loans, rollback draft DDL, role/ACL/RLS aktual authenticated, boundary onboarding, MOD13 approval, audit/cache rollback, idempotency/CAS concurrent, status/session locking, class deactivation-vs-submission dua urutan dan duplicate period concurrent. Semua ini bukti lokal, bukan bukti remote. Migrasi001–022 tetap tidak diubah.

Sebelum penerapan testing perlu final SQL review023/024, preflight READ-ONLY target kaflptksvqwcurzacifs, verifikasi riwayat/dependensi001–024 dan fingerprint, lalu persetujuan penerapan terpisah. Draft024 mengambil lock tabel applications/assignments saat seed dan instalasi trigger; pilih jendela maintenance singkat, runner dengan lock/statement timeout serta transaksi atomik. Jika gagal, STOP; jangan otomatis menjalankan ulang SQL lama, reset, seed remote, atau menghapus histori.

Kesiapan dan batasan detail: `BACKEND_FINAL_GAP_CLOSURE_REPORT.md`; kontrak `API_CONTRACT_PINJAM.md` §5.9–5.10. Tidak ada scheduler, provider email atau feature flag yang diaktifkan oleh Tahap4C.
