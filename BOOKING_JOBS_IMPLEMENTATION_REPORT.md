# Tahap4A — backend expiry booking dan pembatalan lintas hari

Tanggal: 28 November 2026. Status: **READY_FOR_SQL_REVIEW**. Implementasi dan pengujian lokal selesai; belum siap dianggap aktif pada Supabase/deployment hanya karena test lokal PASS.

## Kondisi awal dan aturan

Pemeriksaan terbatas pada PRD§7.6–7.8/FR-020/FR-021, BACKEND_SPEC§14.1–14.2, API_CONTRACT§18, booking/pickup/QR SQL014–020, serta cron/outbox existing. Sebelumnya tidak tersedia worker/RPC/scheduler booking; route cron existing hanya email-outbox. QR/window validation menolak pickup terlambat, tetapi tidak mengubah status booking secara otomatis. Regresi020 sebelumnya mensimulasikan expiry predicate, bukan menjalankan worker.

FR-020: booking CONFIRMED yang melewati pickup_window_end_at menjadi EXPIRED, idempotent, audit dan notifikasi. FR-021: booking lintas hari dibatalkan jika kondisi fisik pada00.00 tanggal booking bukan AVAILABLE. Tidak ada transisi fisik AVAILABLE otomatis akibat waktu/estimasi berlalu.

Pengguna menjawab keputusan gap job terlambat: **jangan batalkan otomatis tanpa bukti kondisi pukul00.00; laporkan untuk penanganan ADMIN**. Implementasi mengikuti keputusan ini. Tidak ada keputusan bisnis lain yang dipilih diam-diam.

## Implementasi

Draft `supabase/migrations/20261126000021_booking_expiry_worker.sql`:

- `rpc_expire_bookings(integer,text)`: bounded batch1–500, waktu aktual DB, booking FOR UPDATE SKIP LOCKED + CAS CONFIRMED. Tidak menyentuh projector/loan/assignment/cancellation fields, tidak revoke/reissue QR. Expiry masih mengizinkan mekanisme ADMIN late pickup020 menggunakan QR asli yang non-revoked.
- `rpc_check_midnight_bookings(integer,text)`: overnight CONFIRMED yang tanggalnya dimulai, created_at sebelum boundary, belum diperiksa. Booking→projector locks, latest historical observation<=midnight Asia/Jakarta. AVAILABLE dicatat; non-AVAILABLE membatalkan/revoke/email; missing proof NEEDS_ADMIN tanpa mutasi booking/QR. Terminal statuses tidak ditimpa.
- `projector_physical_observations`: baseline saat instalasi, capture INSERT/perubahan physical_status dengan clock_timestamp setelah lock. Identity sequence tie-break, immutable dan RLS; tidak ada runtime API backfill. Trigger SECURITY DEFINER diperlukan agar server role tidak membutuhkan direct INSERT pada ledger.
- `booking_midnight_checks`: satu hasil/checkpoint immutable per booking; idempotent sekalipun status unit saat ini berbeda dari kondisi pada boundary.
- Audit SYSTEM/SYSTEM_JOB, reason/time, before/after; outbox atomic per transaksi. Each successful invocation mempunyai audit summary tersendiri, termasuk0 perubahan. Retry tidak menduplikasi audit/email/transisi bisnis.
- SECURITY DEFINER/search_path kosong, RPC hanya service_role; client tidak punya EXECUTE. Ledger/checkpoint mencabut inherited table grants, service_role hanya SELECT, RLS ON, anti UPDATE/DELETE/TRUNCATE; sequence/private trigger EXECUTE dicabut dari clients/service_role. Seluruh schema dan seed baseline ledger baru berada dalam BEGIN/COMMIT. Tidak ada baseline DML pada users/assignment/booking/loan/projector existing.

Endpoint:

| Method/path | Pemanggil dan hasil |
|---|---|
| POST `/api/v1/cron/booking-expiry` | Scheduler bearer CRON_SECRET; jumlah expired, batch_size, has_more, waktu dan audit summary ID |
| POST `/api/v1/cron/booking-midnight` | Scheduler bearer yang sama; cancelled, checked_available, needs_admin, backlog dan audit summary ID |

Hanya JSON `{}`/batch_size1–500, body<=1024bytes, no query/cookie/force/time/actor; error envelope existing dan no-store. Secret compare constant-time; missing config503; auth salah401; query/body salah400; lock conflict409; missing RPC503. One RPC tanpa fallback DML/retry otomatis. Tidak ada API frontend yang mengekspos cron secret.

Ops entrypoint `scripts/run-booking-jobs.mjs` siap dipanggil scheduler secara terpisah: midnight dahulu, expiry kemudian, maksimal5 batch100 per job, redirect ditolak, fetch deadline20s. HTTP hanya loopback3000 atau HTTPS; URL dengan credentials/query/hash ditolak. Log agregat aman; exception detail tidak dicetak. Script tidak dijalankan pada tahap ini; hanya di-import dengan mock dalam test offline.

## File baru

1. `supabase/migrations/20261126000021_booking_expiry_worker.sql`
2. `src/app/api/v1/cron/booking-expiry/route.ts`
3. `src/app/api/v1/cron/booking-midnight/route.ts`
4. `src/lib/bookings/booking-expiry-service.ts`
5. `src/lib/bookings/booking-midnight-service.ts`
6. `scripts/run-booking-jobs.mjs`
7. `tests/be4/booking-expiry.test.ts`
8. `tests/be4/booking-scheduler.test.mjs`
9. `supabase/tests/booking-expiry-regression.sql`
10. `supabase/tests/booking-midnight-regression.sql`
11. `supabase/tests/run-booking-expiry-local.mjs`
12. `BOOKING_JOBS_OPERATIONS.md`
13. Laporan ini.

File existing yang berubah khusus Tahap4A: `package.json` (test commands), `src/lib/supabase/database.types.ts` (dua RPC), `src/lib/email/types.ts` dan `src/lib/email/templates/index.ts` (expiry notification), `supabase/tests/run-late-pickup-local.mjs` (pin001–020 agar draft021 tidak mengubah baseline runner020), `API_CONTRACT_PINJAM.md`§18.1–18.2, `supabase/README.md`.

Seluruh migrasi001–020 identik dengan snapshot hash sebelum pekerjaan `/tmp/pinjam-stage4a-migrations.json`. Perubahan lokal sebelumnya dipertahankan. Tidak ada perubahan Auth, environment, deployment atau UI.

SHA-256 draft021: `70e21d56f2b89860400b1e0156b6e082bcd5bb9ad5fd4dc1130ed8f530c9d5f4`.

## Validasi aktual

| Pemeriksaan | Hasil | Log |
|---|---|---|
| Backend unit keseluruhan |253/253 PASS,0 fail/skip;22 test baru | `/tmp/pinjam-stage4a-backend.log` |
| Frontend regression |272/272 PASS,39 files | `/tmp/pinjam-stage4a-frontend.log` |
| PostgreSQL17.12 Homebrew real schema001–021 | PASS,13 kelompok marker | `/tmp/pinjam-stage4a-sql.log` |
| Typecheck | PASS | `/tmp/pinjam-stage4a-typecheck.log` |
| Lint |0 errors,6 existing warnings tests/be6/email-and-outbox.test.ts | `/tmp/pinjam-stage4a-lint.log` |
| Node syntax scheduler/SQL runner | PASS | `node --check` |
| git diff --check | PASS | Perintah lokal |

PostgreSQL membuat fresh cluster privat/socket Unix, TCP disabled, tidak menerima URL/CLI koneksi remote, environment tanpa secret Supabase. Memakai seluruh001–021 dan constraint/trigger sesungguhnya; auth.uid bootstrap stub lokal. Cluster dihentikan/dihapus di finally.

Bukti SQL nyata:

- DDL021 diterapkan atas booking existing tanpa mengubah fingerprint booking; injected failure sebelum COMMIT membatalkan fungsi/index. Tidak ada migrasi remote.
- Expiry tepat berdasarkan wall clock, batching/backlog, retry0 perubahan, no duplicate business audit/outbox, source SYSTEM, validasi params/privileges.
- Expiry tidak mengubah QR/unit/loan. Worker expiry nyata commit lalu ADMIN late pickup020 memakai QR asli dan menghasilkan FULFILLED.
- Dua workers, cancellation race, normal/late handover race; expiry tidak menimpa FULFILLED/CANCELLED; normal pickup tidak menghidupkan EXPIRED.
- Midnight as-of BORROWED lalu current AVAILABLE tetap dibatalkan; as-of AVAILABLE lalu current INACTIVE tidak dibatalkan retroaktif. Tanpa evidence: NEEDS_ADMIN tanpa revoke/status change. Booking dibuat sesudah boundary tidak dievaluasi retroaktif.
- Midnight cancellation reason/time/source, QR revoke, correct cancel_reason/cancelled_at template payload, immutable decision, one cancellation email saat retry/concurrent workers, ACL/RLS dan secure capture trigger.
- Outbox/audit failure rollback booking, QR, checkpoint dan notification; midnight versus normal dan late pickup diuji kedua urutan lock, tidak menimpa loan yang sudah dimulai.
- Core SQL019/020 dijalankan di bawah trigger021: koreksi/lifecycle, original QR normal/late return, inspection, fine dan maintenance tetap lulus.

Fixture history bertimestamp lampau hanya dibuat oleh owner cluster test, bukan fungsi runtime. Test tidak mengklaim membaca kondisi nyata Supabase pada00.00 atau menguji scheduler remote.

## Konfigurasi yang tersisa dan risiko

Tidak ada blocker lokal yang diketahui. Status ini meminta SQL/security review021, terutama kelengkapan bukti historical state dan konsekuensi FK/retensi ledger.019/020 masih lokal;021 bergantung padanya.

- Scheduler **belum dipasang/diaktifkan**, lokal maupun remote. `BOOKING_JOBS_OPERATIONS.md` memuat prosedur setiap menit, origin/CRON_SECRET server-only, ordering, backlog/error/NEEDS_ADMIN monitoring. Tidak ada asumsi Vercel Cron aktif atau mendukung interval/POST yang dibutuhkan.
- Saat instalasi setelah boundary, kondisi pada00.00 sebelumnya tidak dapat dibuktikan oleh baseline baru. NEEDS_ADMIN adalah hasil yang benar sesuai keputusan pengguna; perlu penanganan operasional, bukan backfill palsu.
- Kelengkapan capture trigger/ledger dan clock database tepercaya adalah prasyarat proof. Jika trigger dinonaktifkan, restore melewatkan ledger, atau ada perubahan owner/DDL di luar alur, hentikan automation midnight dan audit coverage sebelum menggunakannya lagi. Waktu observation adalah waktu perubahan SQL setelah lock, bukan telemetry sensor atau timestamp commit terpisah.
- Job yang terlambat tidak membatalkan transaksi yang sudah FULFILLED; scheduler harus dipantau. Missing-proof tidak mengubah kewenangan ADMIN late pickup existing; ADMIN menangani review berdasarkan audit.
- FK ledger/checkpoint menolak hard delete referensi histori; nonaktifkan unit sesuai alur existing. Summary setiap invocation menambah volume append-only audit. Retensi/purge bukan bagian tahap ini.
- Timeout/kehilangan respons dapat ambigu walaupun DB atomic. Script tidak retry request gagal; diagnosis READ-ONLY sebelum intervensi. Natural state/checkpoint idempotency mencegah penggandaan efek invocation berikutnya.
- Outbox producer telah diuji, delivery email tidak dijalankan. Aktifnya consumer pada deployment kelak perlu dikontrol tersendiri sebelum UAT yang melarang email.
- Belum ada pemeriksaan live target/history/baseline, API gateway/Auth, platform scheduler, atau UAT browser. Jangan menyatakan fitur otomatis aktif sebelum migrasi, konfigurasi dan UAT testing mendapat persetujuan terpisah.

Pekerjaan berhenti setelah implementasi, dokumentasi dan pengujian lokal. Tidak ada akses Supabase remote, penerapan migrasi testing/production, perubahan Auth, email, commit atau push.
