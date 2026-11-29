# Operasional reminder pickup/overdue — Tahap4B

Implementasi lokal draft022, belum diterapkan remote. Jadwal bisnis pickup disetujui pengguna: satu reminder30menit sebelum waktu mulai, tanpa catch-up setelah start. Overdue default PRD§7.12/FR-023: satu reminder pertama ketika estimasi terlewati; recurring tidak diaktifkan.

## Komponen existing yang dipakai

- `email_outbox` dengan unique deduplication_key, status/lease/retry/backoff.
- `rpc_claim_email_outbox_batch`017 dan consumer `processOutboxBatch`; endpoint `/api/v1/cron/email-outbox` existing.
- Provider factory: Mock, Console, Resend; adapter API/provider abstraction existing. Tidak ada sistem email/SMTP paralel.
- Sebelumnya belum ada producer/cron/template `BOOKING_PICKUP_REMINDER` atau `LOAN_OVERDUE_REMINDER`. Kalkulasi overdue pada return bukan pengingat otomatis.

## Producer022

`POST /api/v1/cron/booking-pickup-reminders` dan `POST /api/v1/cron/loan-overdue-reminders` memakai server-only CRON_SECRET Bearer. Body JSON `{}`/batch_size1–500, default100; no cookie/query/timestamp/actor/lead_minutes/recurring override. Bentuk respons queued/batch_size/has_more/server_time/job_audit_log_id dalam envelope existing, no-store. Missing RPC503, conflict409; tidak fallback REST atau retry request gagal.

Pickup memakai booking start_at UTC yang sudah diturunkan dari Asia/Jakarta. Eligible CONFIRMED dalam `[start_at-30min,start_at)`, tidak ada loan terkait. Waktu mulai/jendela asli dicantumkan agar reminder tidak dipahami sebagai izin pickup sebelum operasional dibuka. Overdue hanya ACTIVE dengan estimated_return_at booking sudah lewat. Recipient adalah public.users untuk komting terkait, bukan komting pengganti kelas. Tidak ada perubahan loan/booking/unit/lifecycle/assignment atau denda.

Row lock dan revalidasi membuat producer yang berjalan setelah return/pickup/cancel tidak enqueue. Producer yang commit dahulu sah berdasarkan keadaan saat itu; provider dispatch asinkron dapat terjadi sesudah status berubah. Lihat keadaan terakhir pada aplikasi. Tidak ada pencabutan/reissue QR dan token/QR tidak dimasukkan dalam email.

Once-per-booking/loan dijaga audit append-only sebagai marker, unique key outbox, fresh marker lookup dan ON CONFLICT sebelum audit bisnis. Tidak requeue walau row SENT/FAILED atau outbox sudah dipurge; pemulihan delivery tetap melalui consumer/operator existing, bukan mengganti key. Jangan menghapus audit marker untuk memaksa resend. Tidak ada recurring/reminder tambahan yang diaktifkan diam-diam.

## Konfigurasi yang belum dijalankan

1. Review SQL022 dan persetujuan penerapan terkontrol019→020→021→022 pada PINJAM_TESTING `kaflptksvqwcurzacifs`; preflight history/target/ACL/baseline terbaru terpisah. Jangan replay001–021.
2. Pilih origin aplikasi testing aktual; lokal `http://localhost:3000`. Siapkan `PINJAM_BOOKING_JOBS_ORIGIN` dan `CRON_SECRET` di secret environment scheduler, bukan CLI args/frontend/Git. Tidak ada env yang diubah tahap ini.
3. Siapkan invocation setiap menit untuk command `node scripts/run-booking-jobs.mjs` dari checkout yang benar (BELUM dijalankan). Urutan: midnight, expiry, pickup reminder, overdue reminder. Masing-masing maksimal5 batch100; cek has_more agar backlog terselesaikan. GET-only scheduler tidak langsung cocok; gunakan POST-capable scheduler/ops entrypoint, bukan mengubah GET menjadi mutasi.
4. Monitor STOP, backlog, NEEDS_ADMIN dan audit batch. Empat summary sukses per menit jika semua producer dijalankan; pertimbangkan kapasitas/retensi audit sebelum deployment. Tidak ada cleanup/purge otomatis baru.
5. Consumer email berjalan terpisah. Untuk UAT yang melarang email nyata, gunakan provider mock yang disiapkan operator dan kontrol consumer sebelum aktivasi; jangan menganggap fallback console sebagai bukti delivery. Tahap ini tidak mengubah EMAIL_PROVIDER, EMAIL_FROM, key provider, atau jadwal consumer.
6. Delivery nyata membutuhkan konfigurasi provider existing yang valid (misalnya EMAIL_PROVIDER=resend, RESEND_API_KEY server-only dan sender EMAIL_FROM yang diizinkan provider), sesudah persetujuan terpisah. Ini bukan undangan Supabase Auth; Custom SMTP Auth tidak diubah. Jangan mencetak key atau mencoba kirim untuk mengecek konfigurasi pada tahap persiapan.
7. Pastikan RPC consumer017 tersedia. Consumer existing memiliki legacy fallback jika RPC claim tidak tersedia; fitur ini tidak menggantinya. Producer reminder baru sendiri selalu fail-closed tanpa fallback. Jangan sengaja mengandalkan fallback consumer pada deployment.

## Retry dan batas jaminan

Audit/outbox per batch atomik; error audit/outbox rollback seluruh batch. SQL lock timeout5s, service RPC deadline15s, ops fetch20s; lost response sekitar commit dapat ambigu. Script STOP tanpa retry request gagal. Invocation berikutnya aman melalui marker/status/dedup; diagnosis READ-ONLY sebelum intervensi manual.

Consumer memakai deduplication_key yang sama pada EmailProvider. Test Mock membuktikan tidak ada delivery ganda jika update SENT gagal lalu event direplay. Jaminan provider nyata, outage, dan masa berlaku idempotency eksternal belum diverifikasi; tidak mengklaim exactly-once SMTP/HTTP delivery. Reminder yang sudah enqueued bisa menjadi usang jika keadaan berubah sebelum delivery; tidak ada consumer cancellation/pre-send status recheck baru dalam scope ini.

## Test lokal

```sh
npm run test:reminders
npm run test:reminders:sql:local
npm run test:unit:be
npm run test:unit:fe
npm run typecheck
npm run lint
git diff --check
```

SQL runner fresh cluster privat, Unix socket/TCP disabled, env tanpa koneksi remote; applies001–022 hanya pada cluster disposable lalu cleanup. Fixtures menggeser waktu due/start hanya di test; runtime tidak menerima override waktu. Tes provider memakai Mock/injected fetch, tidak mengirim email nyata. Scheduler ops hanya di-import dalam unit test, tidak dijalankan live.

## Hardening final review022

Kedua RPC memerlukan transaction isolation READ COMMITTED. REPEATABLE READ/SERIALIZABLE ditolak dengan TRANSACTION_CONFLICT409 sebelum efek bisnis karena snapshot lama dapat melewatkan audit marker setelah outbox dihapus. Verifikasi isolation default role/PostgREST pada preflight deployment; jangan menambah retry atau mengubah isolation remote secara otomatis. Checksum dan bukti terbaru ada di `SQL_MIGRATION_022_REVIEW.md`, menggantikan hash awal laporan implementasi.
