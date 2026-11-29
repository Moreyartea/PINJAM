# Final SQL/security review — migrasi022

Tanggal: 28 November 2026. Status: **READY_FOR_TESTING_MIGRATION** setelah perbaikan dan regresi lokal. Tidak ada CRITICAL/HIGH terbuka atau regresi akhir gagal dalam scope ini.

Status tersebut bukan persetujuan eksekusi. Tidak ada akses Supabase remote, penerapan migrasi testing/production, aktivasi scheduler, email nyata, perubahan Auth, commit atau push. Schema001–022 dijalankan hanya oleh regression harness pada cluster PostgreSQL baru yang segera dibuang.

## Scope dan checksum

Review terbatas pada022, service/endpoint reminder, outbox/audit/RLS dependency langsung, locking019/020/021, serta test STAFF yang diminta. Tidak ada audit repository penuh atau perubahan business policy.

- Draft: `supabase/migrations/20261126000022_booking_loan_reminders.sql`.
- SHA-256 sebelum review: `be4cfdf6783c0d7c14df5e9dba231d9d875b12770a06d8dec0260adc4d6ff081`.
- **SHA-256 setelah review: `3e5bd77961021e16724fb76074f7d1af12aa8b00e4813733153bfa05f9d0ba3e`.** Manifest/preflight berikutnya harus memakai hash ini, bukan hash laporan implementasi awal.
- Seluruh001–021 identik dengan snapshot `/tmp/pinjam-review022-baseline.json`.

## Temuan dan perbaikan

| Severity | Temuan | Hasil |
|---|---|---|
| CRITICAL/HIGH | Tidak ditemukan pada scope review | Tidak ada blocker terbuka |
| MEDIUM | Snapshot REPEATABLE READ lama dapat melewatkan audit marker dan enqueue kedua setelah outbox dibuang | RESOLVED |
| LOW | Assertion refresh STAFF memeriksa jumlah fetch sebelum passive effect reload dipastikan berjalan | RESOLVED pada test saja |

### MEDIUM — isolation snapshot dan deduplikasi sesudah purge

Lokasi: [022:15](supabase/migrations/20261126000022_booking_loan_reminders.sql#L15), [022:70](supabase/migrations/20261126000022_booking_loan_reminders.sql#L70), [reminder service](src/lib/bookings/reminder-service.ts).

Deduplikasi menggunakan outbox key dan audit marker dengan lookup baru setelah entity row lock. Ini benar pada READ COMMITTED, tetapi lookup pada REPEATABLE READ tetap memakai snapshot transaksi lama. Producer tidak UPDATE loan/booking (sesuai kontrak), sehingga locking row yang tidak berubah tidak memicu serialization failure secara otomatis. Jika worker lain sudah enqueue lalu outbox dihapus, snapshot lama tidak melihat marker baru dan unique outbox key sudah tidak ada: reminder kedua dapat dibuat.

Bukti sebelum perbaikan `/tmp/pinjam-review022-before.log`: transaksi snapshot lama, producer pesaing commit, outbox target dihapus pada cluster test; pemanggilan dari snapshot lama berhasil dan **marker count=2**. Ini reproduksi PostgreSQL nyata, bukan stub. Kondisi memerlukan isolation nondefault dan queue removal; tidak ditemukan pada default READ COMMITTED tetapi tetap celah invariant once-per-loan.

Perbaikan minimal: kedua RPC secara eksplisit mensyaratkan `current_setting('transaction_isolation')='read committed'`. Isolation lain berhenti sebelum efek bisnis dengan `PINJAM_REMINDER:TRANSACTION_CONFLICT`; service memetakan kode tetap tersebut ke409 yang aman tanpa retry. Tidak memaksa perubahan isolation/database role remote dan tidak menambahkan ledger/table baru.

Regresi setelah perbaikan membuktikan old-snapshot request ditolak dan marker tetap1, serta kedua RPC menolak REPEATABLE READ/SERIALIZABLE. READ COMMITTED tetap lulus concurrency/cursor60 rows, outbox purge, SENT/FAILED replay, audit dan rollback.

### LOW — test STAFF asynchronous refresh

Lokasi: [STAFF test:56](src/features/admin/__tests__/staff-invitation-panel.test.tsx#L56). Bukti awal: `/tmp/pinjam-stage4b-frontend.log`, expected2 list calls tetapi observed1; file terisolasi dan full rerun berikutnya sebelumnya lulus.

Pemeriksaan terbatas menunjukkan `refresh()` memanggil `operations.reload()` dan `onChanged()`; hook `reload()` menjadwalkan reloadTick, sedangkan fetch berikutnya dijalankan useEffect. Munculnya notice pada DOM tidak menjamin effect fetch kedua sudah berjalan. Test lama langsung membaca call count setelah findByText, sehingga assertion bergantung pada penjadwalan effect.

Perbaikan hanya membungkus kedua assertion count di `await waitFor(...)`. Jumlah yang diwajibkan tetap changed1/list2; tidak memakai arbitrary sleep, retry otomatis, atau melonggarkan expected count. Jika refresh tidak berjalan, assertion tetap gagal setelah batas tunggu. Tidak ada bukti defect fungsional STAFF yang memerlukan perubahan aplikasi.

Bukti: lima proses Vitest terpisah masing-masing4/4 PASS (20/20), tanpa opsi retry, `/tmp/pinjam-review022-staff-repeat.log`; frontend penuh272/272 PASS. File aplikasi `staff-invitation-panel.tsx` dan hook `use-async-query.ts` identik dengan snapshot sebelum review `/tmp/pinjam-review022-staff-baseline.json`. Scope tidak diperluas ke implementasi STAFF/Auth.

## Hasil review SQL dan keamanan

| Area | Kesimpulan |
|---|---|
| SECURITY DEFINER/search_path | Dua RPC definer, search_path kosong dan lock_timeout5s; referensi tabel public eksplisit. Builtin diselesaikan implicit pg_catalog. Tidak ada dynamic SQL dari input atau caller-provided actor/time/policy. Owner harus tetap role migrasi tepercaya. |
| RLS/ACL/service_role |022 tidak membuat tabel, policy atau direct table grants baru; tidak menurunkan RLS existing. EXECUTE dicabut dari PUBLIC/anon/authenticated/service_role lalu diberi hanya service_role. Definer memakai outbox/audit existing sebagai backend system operation, bukan akses end-user. RPC actual service_role lulus; privilege client ditolak. |
| Cron | Reuse cron-only handler021: Bearer CRON_SECRET constant-time compare, tanpa session ADMIN/cookie fallback, strict JSON/batch/size/query/origin validation. New producer tidak mengirim provider email dan tidak mempunyai REST fallback. Service-role key tidak dikirim frontend. Scheduler ops redirect ditolak dan error/log aman. Tidak ada kode autentikasi cron yang perlu diubah. |
| Deduplikasi/idempotency | Per booking/loan: fresh audit marker setelah entity lock, unique outbox key, INSERT ON CONFLICT sebelum audit. Immutable audit marker tetap mencegah reissue setelah row queue dipurge; SENT/FAILED tidak membuat business event baru. Summary invocation boleh baru; bukan replay HTTP response identik. Guard isolation menutup snapshot yang tidak didukung. |
| Overdue/return/MOD14 | Loan→booking sesuai urutan return/koreksi; loan FOR UPDATE SKIP LOCKED. ACTIVE dan estimated_return_at divalidasi setelah locks. Tidak mengunci projector atau inspection sehingga tidak menambah reverse edge tersebut. Return yang menang menghilangkan eligibility; producer yang menang enqueue sah sebelum return. Tidak ada auto-return, unit change, fine atau lifecycle update. |
| Pickup/expiry/normal/late | Booking lock SKIP LOCKED menserialkan producer dengan handover/cancellation/expiry. Predicate CONFIRMED dan window diperiksa setelah lock; tidak ada UPDATE booking/loan/unit dalam022. Window reminder sebelum start, sedangkan expiry/late pickup sesudah pickup_window_end: eligibility waktu tidak tumpang tindih pada data valid. Actual expiry/ADMIN late RPC dijalankan bersama reminder: EXPIRED/FULFILLED tidak ditimpa dan tidak menghasilkan pickup reminder terlambat. |
| Batas waktu pickup | `[start_at-30min,start_at)`; jam mulai berasal dari booking UTC yang sudah disinkronkan Asia/Jakarta, tidak menambah toleransi lagi. Booking baru yang dikonfirmasi10menit sebelum start tetap eligible dan langsung dapat di-enqueue sekali; tidak disyaratkan sudah ada saat threshold30menit. Bukti memakai rpc_komting_create_booking resmi, bukan hanya UPDATE fixture. Setelah start tidak melakukan catch-up; clock aktual, bukan transaction now, diuji. |
| Overdue satu kali | Hanya ACTIVE dengan estimated_return_at<clock_timestamp, tanpa grace/recurring policy baru. Marker+key per loan, bukan per hari/interval. Tidak ada INSERT loan_fines atau UPDATE status booking/loan/projector; snapshot/lifecycle tetap. Penerima komting yang terkait entitas, bukan replacement assignment. |
| Audit/outbox/rollback | SYSTEM/SYSTEM_JOB, reason/time, outbox_id dan due/start snapshot. Business audit+outbox+job summary satu transaksi. Failure pada audit bisnis maupun summary terakhir membatalkan seluruh event/audit dalam batch; callback email provider tidak berada dalam SQL. Existing audit append-only tetap dipakai, tidak diubah. |
| Existing data dan DDL |022 hanya menambah dua fungsi/grants dalam BEGIN/COMMIT; tanpa baseline backfill, index/constraint/table baru, DROP atau destructive DML. Schema001–021 diisi data existing; fingerprint14 tabel dan body/ACL seluruh fungsi lama tetap identik setelah apply lokal. Injected failure sebelum COMMIT membatalkan kedua RPC serta mempertahankan baseline dan fungsi lama. |

## File yang berubah pada review ini

- `supabase/migrations/20261126000022_booking_loan_reminders.sql`: guard transaction isolation kedua RPC.
- `src/lib/bookings/reminder-service.ts`: pemetaan error isolation ke409.
- `tests/be4/reminders.test.ts`: regression mapping untuk kedua producer.
- `supabase/tests/run-reminders-local.mjs`: reproduksi RR snapshot/purge, guard isolation, fingerprint14 tabel/old function ACL, expiry/late concurrency dan final-summary rollback.
- `supabase/tests/pickup-reminder-regression.sql`: pembuatan booking resmi dengan lead10menit.
- `supabase/tests/reminder-review-regression.sql`: regression baru parameter/role/timeout dan summary failure kedua RPC.
- `src/features/admin/__tests__/staff-invitation-panel.test.tsx`: await refresh assertions; kode aplikasi/hook STAFF tidak berubah.
- `REMINDER_JOBS_OPERATIONS.md`: prasyarat READ COMMITTED dan rujukan checksum review terbaru.
- Laporan ini.

Perubahan lokal sebelumnya dipertahankan. Tidak ada perubahan001–021, business schedule30menit/default overdue sekali, Auth, provider config, environment, atau deployment.

## Bukti pengujian akhir

| Pemeriksaan | Hasil | Log |
|---|---|---|
| PostgreSQL17.12 local schema001–022 | PASS,11 kelompok marker | `/tmp/pinjam-review022-after.log` |
| Backend penuh |269/269 PASS;0 fail/skip | `/tmp/pinjam-review022-backend.log` |
| Frontend penuh |272/272 PASS;39 files | `/tmp/pinjam-review022-frontend.log` |
| STAFF targeted |5 independent runs ×4 cases PASS; tanpa retry | `/tmp/pinjam-review022-staff-repeat.log` |
| Typecheck | PASS | `/tmp/pinjam-review022-typecheck.log` |
| Lint |0 errors,6 warning existing tests/be6/email-and-outbox.test.ts | `/tmp/pinjam-review022-lint.log` |
| JS syntax/git diff --check | PASS | Perintah lokal |

SQL mencakup eligibility/status, short-lead booking resmi, batch/boundary clock, once-only marker/queue/purge, role/ACL, actual producer/return/pickup/cancel/expiry/late races,60-row stale cursor, unsupported isolation, rollback business audit/outbox dan final summary. Empat belas fingerprint adalah users, komting_assignments, bookings, loans, projectors, qr_tokens, return_inspections, maintenance_records, audit_logs, email_outbox, idempotency_records, loan_fines, projector_physical_observations dan booking_midnight_checks.

Harness memakai fresh private cluster/socket Unix, TCP nonaktif, environment tanpa URL/key Supabase, cleanup di finally. Auth.uid bootstrap lokal adalah stub; temporal fixtures/helper SQL hanya di cluster test. Provider delivery diuji Mock oleh backend tests; tidak ada email nyata atau scheduler CLI dijalankan live.

## Risiko residual dan prasyarat penerapan testing

1. Preflight testing terpisah wajib setelah izin: project `kaflptksvqwcurzacifs`, history/dependency001–021 sesuai,022 belum ada, owner/ACL/roles tidak drift, baseline terbaru. Review ini tidak memverifikasi keadaan remote.
2. PostgREST/role harus memakai READ COMMITTED. Jika konfigurasi lain, worker sengaja menolak409; operator memeriksa konfigurasi, bukan menambah retry atau mengubah isolation remote otomatis.
3. Tidak ada janji email tepat pada detik threshold: scheduler/queue/provider asynchronous. Producer memvalidasi eligibility pada saat enqueue; delivery dapat terjadi setelah pickup/return/cancel. Consumer pre-send status recheck/cancellation bukan bagian022. Provider nyata dan idempotency window eksternal belum diverifikasi, sehingga tidak mengklaim exactly-once SMTP delivery.
4. Consumer017 dan grant-nya harus tersedia. Existing consumer mempunyai legacy fallback bila RPC claim hilang; deployment tidak boleh sengaja bergantung pada fallback tersebut. Producer022 sendiri fail-closed tanpa fallback DML.
5. Audit marker dan summary menambah storage; queue purge tidak mengaktifkan reminder baru. Retensi audit/recurring reminder tidak diubah. Missing delivery FAILED ditangani consumer/operator, bukan dengan menghapus marker/mengganti key.
6. Runner penerapan nanti perlu mencatat migration history bersama schema, timeout SQL/proses konsisten dan status COMMIT UNKNOWN bila respons hilang. Jangan replay001–021, retry migration otomatis atau rollback destruktif. File mempunyai BEGIN/COMMIT sendiri.
7. Scheduler/provider/CRON_SECRET/origin belum diaktifkan/diverifikasi remote; UAT API gateway/Auth/browser dan email delivery nyata tetap langkah terpisah. Perbaikan test STAFF menyinkronkan assertion yang terbukti bermasalah, bukan jaminan tidak ada flake lain di seluruh aplikasi.

Keputusan akhir **READY_FOR_TESTING_MIGRATION**. Langkah berikutnya adalah persetujuan penerapan testing terkontrol019→020→021→022, memakai checksum022 terbaru dan preflight READ-ONLY sebelum perubahan apa pun. Review berhenti setelah pekerjaan lokal.
