# Operasional expiry booking dan midnight availability — draft021

Implementasi lokal Tahap4A: FR-020/FR-021, PRD§7.6–7.8, BACKEND_SPEC§14.1–14.2, API_CONTRACT§18.1–18.2. Tidak ada deployment/scheduler remote yang diperiksa atau diaktifkan.

## Kondisi awal dan keputusan

Sebelumnya hanya ada validasi window/QR, RPC pickup dan route cron email-outbox. Tidak ditemukan expiry producer, midnight worker, RPC atau konfigurasi scheduler booking. Regresi020 sebelumnya hanya memakai SQL status-predicate simulasi expiry, bukan worker aplikasi.

Pengguna memilih: **jangan batalkan otomatis tanpa bukti kondisi pukul00.00; laporkan untuk ADMIN**. Karena itu worker midnight tidak menggunakan status fisik sekarang sebagai pengganti kondisi tengah malam. Draft021 menyimpan riwayat sejak instalasi dan membaca state pada boundary; periode sebelumnya tidak direkonstruksi.

## Komponen

- Draft `supabase/migrations/20261126000021_booking_expiry_worker.sql`: RPC expiry/midnight, partial due index, append-only physical observations + trigger, immutable booking midnight checks; semua dalam BEGIN/COMMIT.
- `POST /api/v1/cron/booking-expiry`: bearer CRON_SECRET, JSON `{}` atau `{"batch_size":100}`.
- `POST /api/v1/cron/booking-midnight`: autentikasi dan body yang sama. Menolak secret query/cookie serta input waktu/actor/force.
- `src/lib/bookings/booking-expiry-service.ts`, `booking-midnight-service.ts`: one-RPC repositories, validasi batch, batas waktu dan error aman, tanpa fallback DML/retry.
- `scripts/run-booking-jobs.mjs`: pemicu ops sekali jalan, midnight→expiry→pickup reminder→overdue reminder, bounded drain, output agregat. Import tidak menjalankannya.
- Email event/template `BOOKING_EXPIRED`; pembatalan memakai template `BOOKING_CANCELLED` existing. Hanya enqueue outbox, tidak ada pengiriman email sinkron oleh worker.

## Konfigurasi scheduler yang BELUM dijalankan

1. Dapatkan persetujuan review/aplikasi021 sesudah019→020. Lakukan preflight target/history/baseline testing tersendiri. Jangan replay001–020, jangan memasang sebelum review.
2. Pastikan capture physical observation terpasang terus sejak sebelum boundary yang ingin dibuktikan. Baseline pada siang hari tidak membuktikan tengah malam hari itu. Jangan mengisi timestamp/history palsu. Kunci owner/DDL/restore agar tidak membuat gap bukti; setelah trigger pernah dinonaktifkan atau restore tanpa ledger yang lengkap, hentikan automation midnight dan lakukan review coverage.
3. Tentukan origin server yang benar. Untuk local ops: `http://localhost:3000`. Untuk deployment testing, operator harus memilih origin HTTPS testing aktual; tidak ada hostname remote yang diasumsikan di sini.
4. Berikan `PINJAM_BOOKING_JOBS_ORIGIN` dan `CRON_SECRET` server-only melalui secret manager/environment scheduler. Jangan menaruh secret di URL, CLI args, Git, frontend, crontab plaintext, atau output log. Tidak ada file env yang diubah pada tahap ini.
5. Siapkan pemicu setiap menit untuk menjalankan perintah berikut dari checkout aplikasi yang benar (belum dijalankan):

   ```sh
   node scripts/run-booking-jobs.mjs
   ```

   Contoh jadwal generik setelah environment privat disiapkan: `* * * * *` (setiap menit). Scheduler memanggil proses di working directory repository, bukan mengubah cron sistem sekarang. Worker memakai waktu database Asia/Jakarta; timezone host scheduler tidak menentukan tanggal bisnis. Platform yang hanya GET tidak langsung cocok dengan endpoint POST; jangan membuat GET mutasi untuk mengejar dukungan scheduler.
6. Jalankan pemicu midnight sebelum expiry seperti entrypoint yang disiapkan. Scheduling berulang berarti missed invocation dapat catch up dengan bukti historis, bukan dengan kondisi unit sekarang. Drain maksimal5x100 per job; monitor `has_more` agar backlog tidak dibiarkan.
7. Konfigurasikan alert untuk STOP, backlog menetap, atau `needs_admin>0`. Audit `BOOKING_MIDNIGHT_REVIEW_REQUIRED` menyimpan entity_id booking, boundary dan alasan; ADMIN memeriksa melalui audit API/SQL READ-ONLY sesuai otorisasi. Belum ada halaman/task queue ADMIN baru. Jangan memaksa pembatalan otomatis atau mengubah checkpoint untuk menghindari alert.
8. Outbox consumer/scheduler email tetap pengaturan terpisah. UAT tanpa email memerlukan kontrol consumer tersendiri: producer baru akan menghasilkan row PENDING, bukan mengirim email. Tahap ini tidak mengubah flag/provider/consumer.

## Idempotency, locking dan kegagalan

Expiry: hanya CONFIRMED dengan pickup_window_end_at<clock_timestamp, row FOR UPDATE SKIP LOCKED + CAS. Tidak menyentuh projector/loan/lifecycle/assignment/cancellation fields, tidak revoke QR. Original QR tetap dapat dipakai ADMIN untuk late pickup yang diotorisasi. Normal pickup tetap tidak dapat mengambil booking expired.

Midnight: CONFIRMED lintas hari tanpa checkpoint; booking→projector lock sama dengan handover, kemudian snapshot as-of00.00. AVAILABLE dicatat sekali, non-AVAILABLE membatalkan/revoke, no evidence mencatat NEEDS_ADMIN. Satu immutable checkpoint per booking; FULFILLED tidak ditimpa. FK baru menjaga riwayat: hard delete unit/booking yang sudah direferensikan akan ditolak, selaras retensi histori; nonaktifkan melalui alur existing, jangan cleanup dengan DELETE/TRUNCATE.

Efek bisnis/audit/checkpoint/outbox atomik per batch. Jika satu row gagal, seluruh batch rollback. Retry berdasarkan status/checkpoint tidak menggandakan audit/email bisnis; audit summary job dicatat pada setiap eksekusi sukses, termasuk0 perubahan. Summary bukan exactly-once per HTTP retry. Pada interval1menit normal setelah022 ada empat summary per menit; rencanakan kapasitas/retensi audit secara terpisah, jangan menambahkan purge diam-diam.

Lock timeout RPC5detik, backend request deadline15detik, ops fetch20detik. Timeout/network loss sekitar commit bisa ambigu; script STOP tanpa retry request yang sama. Verifikasi audit/booking/checkpoint READ-ONLY sebelum intervensi. Invocation jadwal selanjutnya aman berdasarkan state. Tidak ada rollback destruktif otomatis atau fallback REST.

NEEDS_ADMIN checkpoint menandai kurangnya bukti saat pemeriksaan; tidak mengubah hak ADMIN late pickup yang sudah disetujui D4–D8. Booking dapat expired oleh FR-020 kemudian; audit review tetap tersedia. Job tidak menghidupkan kembali terminal status atau membatalkan loan yang sudah mulai.

## Pengujian lokal

```sh
npm run test:booking-expiry
npm run test:booking-expiry:sql:local
npm run test:unit:be
npm run test:unit:fe
npm run typecheck
npm run lint
git diff --check
```

Runner SQL membuat cluster PostgreSQL privat baru, socket Unix, TCP disabled, environment tanpa URL database remote. Memakai001–021 nyata, bukan stub constraint; auth.uid adalah bootstrap stub lokal. Fixtures history bertimestamp lampau dibuat hanya oleh owner cluster test untuk menguji as-of boundary; tidak ada runtime API untuk backfill.

Tests mencakup expiry/replay/batching, midnight AVAILABLE/non-AVAILABLE/missing-proof, audit/outbox rollback, role/ACL/RLS, concurrency worker/pickup/cancel, serta regresi019/020 termasuk original QR return/maintenance dengan trigger021 terpasang. Pengujian tidak membuktikan API gateway/Auth atau scheduler remote, delivery email, seluruh kombinasi timestamp produksi, atau UAT browser. Clock database dan trigger/history yang lengkap adalah prasyarat bukti waktu.


## Tambahan Tahap4B — reminder

Entrypoint ops sekarang mencakup kedua producer022. Jangan menjalankannya sebelum migrasi022 ditinjau/disetujui/diterapkan ke target yang benar. Pipeline midnight→expiry→pickup reminder→overdue reminder; maksimal5 batch100 per producer, tidak mengirim email langsung. Lihat `REMINDER_JOBS_OPERATIONS.md` untuk kebijakan30menit, deduplikasi sekali per loan/booking, provider dan consumer yang terpisah. Tidak ada scheduler atau environment yang diubah.
