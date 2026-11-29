# Final SQL/security review — migrasi021

Tanggal: 28 November 2026. Keputusan: **READY_FOR_TESTING_MIGRATION**, sesudah perbaikan lokal dan regresi di bawah. Tidak ada temuan CRITICAL/HIGH atau regresi gagal yang masih terbuka dalam scope ini.

Ini kesiapan draft untuk penerapan testing terkontrol, bukan izin eksekusi atau bukti fitur aktif. Review tidak mengakses Supabase remote, tidak menerapkan migrasi ke database testing/production, tidak mengaktifkan scheduler, dan tidak melakukan commit/push. DDL dijalankan hanya oleh regression harness pada cluster PostgreSQL baru yang langsung dibuang.

## Scope dan versi

Review terbatas pada021, endpoint/service cron booking serta ops entrypoint terkait, dan dependency langsung019/020: actor/borrower/booking/projector/QR lock order, status guards, deferred booking-loan/projector/inspection consistency, QR revoked/expiry dan lifecycle. RLS/grants/audit/outbox dari schema hasil001–020 dibaca/digunakan sebagai dependency, bukan audit aplikasi ulang.

- File: `supabase/migrations/20261126000021_booking_expiry_worker.sql`.
- SHA-256 awal: `70e21d56f2b89860400b1e0156b6e082bcd5bb9ad5fd4dc1130ed8f530c9d5f4`.
- **SHA-256 sesudah review: `98cdc9491686c1a2d88500f4cea940034e172833da7bd2591a658a647651fb53`.** Gunakan checksum ini untuk manifest/preflight berikutnya; checksum laporan implementasi awal telah superseded.
- Seluruh001–020 identik dengan snapshot sebelum review `/tmp/pinjam-review021-baseline.json`. Tidak ada perubahan019/020, kode aplikasi, konfigurasi Auth atau environment.

## Temuan berdasarkan severity

| Severity | Temuan | Status |
|---|---|---|
| CRITICAL/HIGH | Tidak ditemukan dalam scope review | Tidak ada blocker terbuka |
| MEDIUM | Cursor midnight dapat memakai predicate checkpoint dari snapshot lama, lalu gagal duplicate key setelah worker lain commit | RESOLVED |
| LOW | Batas panjang request_id SQL dihitung sesudah btrim; input raw lebih dari200 karakter dapat lolos | RESOLVED |

### MEDIUM — stale cursor checkpoint race

Lokasi perbaikan: [021:123](supabase/migrations/20261126000021_booking_expiry_worker.sql#L123), `rpc_check_midnight_bookings`.

Predicate `NOT EXISTS(checkpoint)` dievaluasi pada snapshot cursor. AVAILABLE/NEEDS_ADMIN menambahkan checkpoint tetapi tidak UPDATE booking. Worker lain dapat commit checkpoint untuk row yang belum di-fetch cursor pertama; karena tuple booking tidak berubah, row-lock acquisition tidak memaksa predicate tersebut memakai snapshot checkpoint baru. Hasilnya INSERT checkpoint duplicate key dan rollback satu batch, meskipun tidak ada pembatalan/email ganda.

Bukti sebelum perbaikan: `/tmp/pinjam-review021-before.log` menunjukkan `duplicate key value violates unique constraint booking_midnight_checks_pkey`. Regresi memakai60 booking, penahan projector lock, dua worker dan barrier `pg_blocking_pids` agar cursor pertama sudah berjalan ketika worker pesaing commit. Ini PostgreSQL nyata, bukan stub SQL atau perkiraan timing saja.

Perbaikan: sesudah cursor memperoleh booking lock, lakukan `IF EXISTS` pada checkpoint dalam SQL statement baru sebelum lock projector/efek bisnis. Pada READ COMMITTED, statement tersebut melihat commit worker lain dan skip row. Booking tetap dikunci hingga transaksi selesai sehingga keputusan tidak dapat diduplikasi setelah recheck.

Sesudah perbaikan, regresi diperluas ke30 AVAILABLE dan30 NEEDS_ADMIN: kedua worker berhasil, tepat60 checkpoint dan60 audit bisnis dengan klasifikasi30/30. Tidak ada unique conflict, pembatalan tanpa bukti atau email tambahan. Booking lock/unique constraint tetap dipertahankan; tidak menggunakan ON CONFLICT yang menyembunyikan efek bisnis duplikat.

### LOW — request_id raw length

Lokasi: [021:13](supabase/migrations/20261126000021_booking_expiry_worker.sql#L13), [021:96](supabase/migrations/20261126000021_booking_expiry_worker.sql#L96), [021:115](supabase/migrations/20261126000021_booking_expiry_worker.sql#L115).

Sebelumnya `length(btrim(request_id))` mengizinkan prefix/suffix spasi yang membuat string raw melebihi200 karakter. Endpoint HTTP tidak mengekspos input ini (request ID server-generated), sehingga dampaknya terbatas pada direct trusted RPC caller; tetap tidak konsisten dengan batas service dan memungkinkan penyimpanan oversized metadata.

Perbaikan: validasi panjang string asli1–200 dan blank trim secara terpisah, pada kedua RPC dan constraint checkpoint. Regression menolak NULL, kosong/spasi,201 karakter, serta prefix201spasi+`req`. Tidak ada perubahan normalisasi/idempotency bisnis atau format request ID HTTP.

## Hasil review keamanan dan integritas

| Area | Hasil |
|---|---|
| SECURITY DEFINER/search_path | Kedua RPC dan internal observation trigger SECURITY DEFINER, search_path kosong; tabel/schema dikualifikasi public. Builtin diselesaikan lewat implicit pg_catalog. Tidak ada dynamic SQL dari input caller. Role owner harus tetap role migrasi tepercaya, diverifikasi lagi saat preflight remote. |
| RLS/ACL | Dua tabel baru RLS ON; inherited grants dari PUBLIC/anon/authenticated/service_role dicabut. Service_role SELECT saja, tanpa INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER. Private sequence tidak dapat dimodifikasi client/service_role. Hanya dua RPC yang diberi EXECUTE service_role; internal trigger tidak dapat dipanggil langsung. Capture trigger berjalan sebagai owner agar caller tidak memerlukan direct ledger write. |
| Cron auth | POST server-to-server dengan CRON_SECRET, byte-length guard dan timingSafeEqual. Tidak memakai fallback sesi ADMIN/Auth; cookie/query/cross-origin tidak sesuai/body invalid ditolak. Body streaming dibatasi1024bytes, batch1–500, tidak menerima actor/status/time/force. GET tidak menjalankan worker. Secret tidak masuk JSON/log/database. Ops fetch menolak redirect dan URL bercredential, HTTP hanya loopback3000; CLI failure hanya kode aman. Tidak ada perubahan kode cron yang diperlukan pada review ini. |
| Expiry/pickup/cancel concurrency | FOR UPDATE SKIP LOCKED plus status predicate/CAS. Clock aktual setelah lock. Normal/late pickup yang lebih dahulu mengunci booking membuat worker skip atau melihat terminal status; worker yang menang membuat normal pickup menolak, sedangkan ADMIN late pickup tetap mengikuti020. Expiry tidak mengunci borrower/projector/QR sehingga tidak membalik urutan lock020. Cancellation yang menang tidak ditimpa. |
| Midnight/pickup concurrency | Booking→projector→QR sesuai urutan handover, SKIP LOCKED booking, recheck checkpoint baru. Normal/late pickup diuji pada dua urutan lock: FULFILLED tidak ditimpa; cancellation yang commit dahulu tidak dapat direvive pickup.019 mengikuti loan→booking→projector;021 tidak mengambil lock loan/inspection sehingga tidak menambahkan reverse edge tersebut. Tidak ada klaim bahwa semua transaksi SQL eksternal bebas deadlock. |
| NEEDS_ADMIN | Hanya observation<=boundary dapat membuktikan kondisi00.00. Tanpa observation, checkpoint NEEDS_ADMIN/audit review; tidak UPDATE booking, tidak revoke QR, tidak enqueue cancellation email. Tidak membaca current physical status sebagai pengganti bukti tengah malam. FR-020 masih dapat meng-expire booking kemudian; itu berbeda dari cancellation. |
| History dan waktu | Baseline setelah capture trigger/table lock; tidak mengubah data lama atau melakukan historical backfill. INSERT/perubahan physical_status mencatat wall clock setelah row lock; identity sequence sebagai tie-break. Riwayat immutable; owner TRUNCATE/checkpoint dan TRUNCATE CASCADE ledger juga ditolak dalam regresi. Kelengkapan ledger/clock adalah prasyarat operasional. |
| Idempotency/checkpoint | Satu checkpoint immutable per booking; expiry hanya CONFIRMED, cancellation hanya CONFIRMED. Business audit/outbox satu kali per transisi, unique notification key. Audit summary per invocation memang baru, termasuk0 perubahan; bukan replay respons HTTP identik. Request ID bukan Idempotency-Key baru. |
| Audit/outbox/rollback | SYSTEM/SYSTEM_JOB, reason/time/before-after, source cancellation konsisten dengan schema nullable cancelled_by. Expiry tidak revoke QR; cancellation revoke tanpa memperpanjang expiry atau mengubah loan/unit. Error audit/outbox/checkpoint membatalkan seluruh batch. Provider delivery tidak dijalankan; hanya row outbox atomic. |
| Kompatibilitas existing |021 tidak mengganti fungsi019/020 atau menambah constraint pada isi tabel lama. New FK mereferensikan rows valid, tabel checkpoint baru kosong, baseline physical ledger diisi dari rows existing. Index biasa mendukung transaksi tetapi memerlukan table lock. Fingerprint11 tabel lama dan source/ACL seluruh fungsi lama identik sebelum/sesudah apply lokal. |
| Atomic DDL | BEGIN/COMMIT eksplisit, tidak ada DDL nontransactional. Injected failure sebelum COMMIT membatalkan RPC, index dan kedua tabel baru. Tidak ada DROP/TRUNCATE existing data atau destructive rollback otomatis. History Supabase tidak ditulis sendiri oleh draft; runner penerapan nanti harus mencatat history bersama schema sesuai mekanisme yang disetujui. |

## Perubahan file pada review ini

1. `supabase/migrations/20261126000021_booking_expiry_worker.sql`: checkpoint recheck; raw request_id bounds pada dua RPC dan checkpoint constraint.
2. `supabase/tests/run-booking-expiry-local.mjs`: reproducible multi-fetch cursor race;60 checkpoint/audit30/30;11 tabel fingerprints; preservation existing function bodies/ACL; rollback object checks lebih lengkap.
3. `supabase/tests/booking-midnight-regression.sql`: parameter regression kedua RPC dan owner TRUNCATE/CASCADE protection.
4. Laporan ini.

Dokumen implementasi sebelumnya menjadi bukti historis sebelum review; jumlah kelompok SQL dan checksum terbaru mengikuti laporan ini. Tidak ada perubahan kontrak bisnis atau API publik, migrasi001–020, endpoint/service cron, scheduler config atau secret.

## Bukti pengujian ulang

| Pemeriksaan | Hasil | Log |
|---|---|---|
| PostgreSQL17.12 Homebrew real001–021 | PASS,14 kelompok marker; includes regression019/020 di bawah trigger021 | `/tmp/pinjam-review021-after.log` |
| Backend |253/253 PASS,0 fail/skip | `/tmp/pinjam-review021-backend.log` |
| Frontend |272/272 PASS,39 files | `/tmp/pinjam-review021-frontend.log` |
| Typecheck | PASS | `/tmp/pinjam-review021-typecheck.log` |
| Lint |0 errors,6 warning existing tests/be6/email-and-outbox.test.ts | `/tmp/pinjam-review021-lint.log` |
| Runner syntax + diff check | PASS | `node --check`, `git diff --check` |

Regresi SQL mencakup populated upgrade, fingerprint users/komting_assignments/bookings/loans/projectors/qr_tokens/return_inspections/maintenance_records/audit_logs/email_outbox/idempotency_records, DDL rollback, guards, replay, window/batching, actual expiry→late pickup, normal/late/cancel races, midnight missing-proof, audit/outbox rollback, multi-worker/multi-fetch checkpoint, privileges/immutable history, original QR return dan maintenance019/020.

Runner memakai cluster fresh/private mkdtemp, Unix socket privat, TCP nonaktif, environment tanpa URL database/secret remote, cleanup di finally. Auth.uid bootstrap stub lokal; fixture timestamps masa lampau hanya ditulis owner test, tidak tersedia sebagai runtime backfill API. Tidak ada scheduler nyata atau request ke Supabase.

## Risiko tersisa dan prasyarat testing

1. Preflight remote berikutnya perlu persetujuan terpisah: project `kaflptksvqwcurzacifs`, history/dependency001–020,021 belum ada, owner/roles/defaults/ACL tidak drift, baseline fingerprints terbaru. Review ini tidak membuktikan kondisi remote tersebut.
2. Recheck cursor bergantung pada isolation default READ COMMITTED yang diuji. Verifikasi transaction isolation PostgREST/role saat preflight; higher isolation dapat menolak transaksi dengan serialization/unique conflict, bukan mengizinkan efek parsial. Jangan mengubah isolation atau menambah retry diam-diam.
3. Snapshot awal tidak membuktikan kondisi boundary yang sudah berlalu. NEEDS_ADMIN adalah hasil benar untuk periode tanpa proof. Bila trigger pernah dinonaktifkan, clock bergerak mundur, restore kehilangan ledger, atau ada perubahan privileged di luar capture, hentikan automation midnight dan review coverage. Timestamp ledger adalah waktu perubahan SQL, bukan sensor fisik atau timestamp commit terpisah.
4. New FK mencegah hard-delete unit/booking yang sudah mempunyai histori; gunakan nonaktifkan sesuai alur existing. Append-only ledger dan audit summary setiap invocation menambah volume; kebijakan retensi/purge tidak dibuat di sini.
5. Index/trigger/FK membutuhkan DDL locks. Runner deployment harus punya SQL/process timeout yang konsisten dan menandai COMMIT outcome UNKNOWN bila respons hilang. Jangan retry migration atau rollback destruktif otomatis. Jangan menambahkan --single-transaction tanpa memperhitungkan BEGIN/COMMIT existing.
6. Scheduler belum diaktifkan, CRON_SECRET/origin deployment belum diverifikasi, monitoring backlog/NEEDS_ADMIN dan consumer email perlu konfigurasi terpisah. Konfigurasi POST tiap menit harus dipastikan platform operator; tidak mengasumsikan scheduler remote. Pengiriman email serta API gateway/Auth/browser UAT belum diuji live.

Tidak ada blocker lokal yang masih terbuka. Langkah berikutnya adalah persetujuan penerapan testing terkontrol019→020→021 dengan preflight terbaru dan manifest checksum021 yang baru. Review berhenti tanpa tindakan remote atau aktivasi scheduler.
