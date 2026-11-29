# Tahap4B — reminder pickup dan overdue

Tanggal: 28 November 2026. Status: **READY_FOR_SQL_REVIEW**. Tidak ada blocker lokal yang diketahui setelah pengujian di bawah. Draft022 belum diterapkan ke Supabase; scheduler/provider belum diaktifkan dan tidak ada email nyata yang dikirim.

## Aturan dan kondisi awal

Review terfokus pada PRD§7.12/FR-023/§13, BACKEND_SPEC§14.3–14.5, API_CONTRACT§14/§18, serta outbox/provider/cron existing. Tidak ada audit repository penuh.

Sudah tersedia: tabel email_outbox, unique deduplication_key, atomic batch claiming RPC017, lease/retry/backoff consumer processOutboxBatch, provider abstraction Mock/Console/Resend, endpoint cron email-outbox dan template transaksi lain. Kalkulasi overdue pada return sudah ada, tetapi tidak ada producer atau template reminder pickup/overdue. Producer expiry/midnight021 tidak mengimplementasikan reminder.

Keputusan bisnis yang diminta dan dijawab pengguna: **pickup30menit sebelum waktu mulai, satu kali**. Pertanyaan mencakup no catch-up setelah waktu mulai; implementasi memakai window `[start_at-30min,start_at)`. Job terlambat masih dapat enqueue sebelum start; sesudah start tidak membuat reminder baru. Tidak ada keputusan waktu yang dikarang.

Overdue sudah ditentukan PRD§7.12: satu email saat pertama job mendeteksi estimasi terlewati dan loan masih ACTIVE; pengingat lanjutan tidak diaktifkan. Tidak ada grace period/interval baru, penutupan otomatis loan, perubahan unit, atau denda otomatis.

## Implementasi final

Draft `supabase/migrations/20261126000022_booking_loan_reminders.sql` menambah:

- `rpc_enqueue_pickup_reminders(integer,text)` — CONFIRMED dalam window30menit, tanpa loan terkait, row lock booking SKIP LOCKED; clock/status dan audit marker diperiksa setelah lock. Message memakai waktu mulai dan pickup window asli; tidak menyertakan token/QR atau mengizinkan pickup lebih awal dari window.
- `rpc_enqueue_overdue_reminders(integer,text)` — loan ACTIVE dan booking estimated_return_at lewat; loan SKIP LOCKED→booking FOR UPDATE sesuai urutan return/MOD14, waktu diperiksa sesudah locks. Penerima komting loan terkait; tidak memakai assignment pengganti kelas.
- Keduanya SECURITY DEFINER, search_path kosong, lock_timeout5s, service_role EXECUTE saja; PUBLIC/anon/authenticated tidak dapat mengeksekusi. Parameter batch1–500 dan raw request_id1–200/nonblank. Tidak ada perubahan default privileges, table/constraint lama, atau data baseline saat penerapan.
- Outbox keys `booking_pickup_reminder:{booking_id}` dan `loan_overdue_reminder:{loan_id}`. Unique conflict ditangani sebelum audit bisnis; marker audit append-only memastikan once-per-entity bahkan setelah row outbox dihapus. Marker direcheck dengan statement baru sesudah lock agar cursor lama tidak menggandakan efek.
- Audit QUEUED dan summary BATCH_COMPLETED SYSTEM/SYSTEM_JOB; enqueue/audit atomik. Audit failure rollback enqueue. Summary0 perubahan dicatat setiap invocation sukses, tanpa menggandakan business reminder.

Endpoint baru:

| Method/path | Efek |
|---|---|
| POST `/api/v1/cron/booking-pickup-reminders` | Enqueue satu batch pickup reminder |
| POST `/api/v1/cron/loan-overdue-reminders` | Enqueue satu batch first-overdue reminder |

Reuse cron handler021: CRON_SECRET Bearer constant-time compare, JSON ketat/default batch100, body<=1024bytes, no cookie/query/caller time/actor/lead_minutes/recurring. Response standard envelope/no-store, queued/batch_size/has_more/server_time/job_audit_log_id. Missing RPC503, lock conflict409, error aman; tidak ada REST fallback atau retry otomatis di producer.

Ops entrypoint existing kini berurutan midnight→expiry→pickup reminder→overdue reminder, maksimal5 batch100 per producer. Tidak menjalankannya selama implementasi; unit test meng-import dengan injected fetch. Consumer/provider existing tidak diganti dan tidak ada sistem email paralel. Dua template/event baru memakai consumer yang sama.

## File baru

1. `supabase/migrations/20261126000022_booking_loan_reminders.sql`
2. `src/lib/bookings/reminder-service.ts`
3. `src/app/api/v1/cron/booking-pickup-reminders/route.ts`
4. `src/app/api/v1/cron/loan-overdue-reminders/route.ts`
5. `tests/be4/reminders.test.ts`
6. `supabase/tests/reminder-regression.sql`
7. `supabase/tests/pickup-reminder-regression.sql`
8. `supabase/tests/run-reminders-local.mjs`
9. `REMINDER_JOBS_OPERATIONS.md`
10. Laporan ini.

File existing yang berubah khusus Tahap4B: `package.json`, `src/lib/supabase/database.types.ts`, `src/lib/email/types.ts`, `src/lib/email/templates/index.ts`, `scripts/run-booking-jobs.mjs`, `tests/be4/booking-scheduler.test.mjs`, `supabase/tests/run-booking-expiry-local.mjs` (pin001–021), `API_CONTRACT_PINJAM.md`, `BACKEND_SPEC_PINJAM.md`, `BOOKING_JOBS_OPERATIONS.md`, `supabase/README.md`.

Migrasi001–021 tetap identik dengan snapshot `/tmp/pinjam-stage4b-migrations.json`. Perubahan lokal terdahulu dipertahankan; tidak ada perubahan Auth, UI, environment atau deployment.

SHA-256 draft022: `be4cfdf6783c0d7c14df5e9dba231d9d875b12770a06d8dec0260adc4d6ff081`.

## Pengujian aktual

| Pemeriksaan | Hasil | Bukti |
|---|---|---|
| Backend penuh |268/268 PASS,0 fail/skip;15 test reminder baru | `/tmp/pinjam-stage4b-backend.log` |
| Frontend regression final |272/272 PASS,39 files | `/tmp/pinjam-stage4b-frontend-final.log` |
| PostgreSQL17.12 real001–022 | PASS,7 kelompok marker | `/tmp/pinjam-stage4b-sql.log` |
| Typecheck | PASS | `/tmp/pinjam-stage4b-typecheck.log` |
| Lint |0 errors;6 existing warnings tests/be6/email-and-outbox.test.ts | `/tmp/pinjam-stage4b-lint.log` |
| JS syntax dan diff check | PASS | node --check kedua runner dan git diff --check |

SQL nyata membuktikan:

- Penerapan022 pada schema001–021 dengan data existing tidak mengubah fingerprint users/bookings/loans/projectors. Injected failure sebelum COMMIT membatalkan kedua RPC.
- Overdue hanya ACTIVE/due; tidak mengubah loan/booking/unit/lifecycle/fine. Future due dan returned tidak menghasilkan reminder. Replay SENT/FAILED tidak menambah event; immutable audit tetap mencegah reissue setelah outbox deletion dalam fixture lokal.
- Pickup hanya CONFIRMED di30menit sebelum start; terlalu awal, sudah mulai, CANCELLED/EXPIRED/FULFILLED ditolak. Batch/backlog, clock aktual setelah transaction elapsed, dedup dan rollback audit/outbox lulus.
- Dua producers menghasilkan satu reminder; return versus overdue diuji kedua urutan locks, status tetap benar tanpa auto-return/deadlock. Pickup reminder versus pickup/cancel menguji validasi row terkunci; producer yang commit dahulu enqueue secara sah, terminal status yang commit dahulu tidak diingatkan.
- Enam puluh overdue loans dengan cursor lama/penahan booking lock/two competing workers menghasilkan tepat60 outbox events dan60 audit bisnis, tanpa duplicate unique errors.
- Client anon/authenticated tidak mempunyai EXECUTE; service_role RPC berhasil; definer search_path dipin. Tidak ada rollback/cleanup di remote.

Unit integration consumer menggunakan MockEmailProvider untuk KEDUA event, menyimulasikan provider sukses lalu update SENT gagal, kemudian replay: tepat satu mock delivery per key. Tidak ada provider nyata/fetch eksternal. Consumer existing/lease017 tidak dibuat ulang atau diganti.

Frontend run awal mencatat satu kegagalan assertion STAFF invitation refresh (expected2 calls, observed1) pada file yang tidak berubah tahap ini. Recheck file terisolasi4/4 dan full rerun final272/272 lulus tanpa mengubah STAFF. Catatan ini tidak dianggap defect reminder yang terbukti atau klaim masalah test STAFF sudah diperbaiki.

SQL runner memakai cluster privat baru, socket Unix/TCP disabled, environment tanpa Supabase URL/key, cleanup di finally. Auth.uid bootstrap lokal adalah stub. Fixture due/start digeser hanya oleh owner test untuk simulasi waktu; runtime tidak menerima override waktu atau policy.

## Konfigurasi dan risiko tersisa

- Memerlukan review SQL022, lalu persetujuan/preflight penerapan testing terpisah dengan history001–021, target `kaflptksvqwcurzacifs`, ACL/owner/baseline terbaru. Tidak ada tindakan remote pada tahap ini.
- Scheduler belum dipasang/diaktifkan. Ops guide menyiapkan invocation setiap menit dengan origin testing dan CRON_SECRET server-only, ordering empat producers, backlog/error/NEEDS_ADMIN monitoring. Origin/secret deployment aktual belum diverifikasi.
- Consumer/provider terpisah. Untuk UAT tanpa email, operator harus memilih mock dan mengontrol consumer sebelum aktivasi; tidak ada env yang diubah di sini. Delivery nyata memerlukan provider/sender/key valid dan persetujuan terpisah. Supabase Auth Custom SMTP tidak disentuh.
- Queue eligibility benar pada saat producer memegang lock dan enqueue. Delivery asynchronous dapat terjadi sesudah return/pickup/cancellation; tidak ada consumer pre-send status recheck/cancellation baru. Timestamps/window pesan adalah snapshot; aplikasi tetap sumber status terakhir.
- Dedup producer tidak menjanjikan exactly-once delivery di luar jaminan idempotency provider. Provider outage/retention/idempotency window nyata belum diuji. Existing consumer mempunyai legacy fallback saat RPC claim tidak tersedia; deployment harus memastikan017 tersedia, bukan mengandalkan fallback tersebut. Producer baru selalu fail-closed.
- Audit marker menjaga sekali per entity; FAILED recovery tidak boleh melalui penggantian key/penghapusan audit. Retensi audit dan volume empat summary per menit perlu direncanakan; tidak ada purge/recurring policy otomatis baru.
- Timeout/network loss sekitar COMMIT dapat ambigu. Tidak auto-retry request gagal; verifikasi READ-ONLY sebelum intervensi. SQL/core local bukan bukti API gateway/Auth/provider/scheduler live atau UAT browser.

Status akhir **READY_FOR_SQL_REVIEW**, tidak ada keputusan bisnis tersisa untuk default reminder yang diimplementasikan. Pekerjaan dihentikan setelah validasi lokal; tidak ada akses Supabase remote, penerapan migrasi testing/production, aktivasi scheduler, pengiriman email nyata, perubahan Auth, commit atau push.
