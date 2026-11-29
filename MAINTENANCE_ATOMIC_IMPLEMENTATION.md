# Maintenance proyektor atomik — draft026

Branch `fix/projector-maintenance-atomic`, worktree `/tmp/pinjam-maintenance-worktree`, basis backend `183e70e`. Worktree registrasi dan branch integrasi frontend tidak diubah. Implementasi lokal; belum diterapkan ke Supabase.

## Perbaikan

- POST maintenance start/complete memakai satu RPC atomik masing-masing. Tidak ada fallback REST DML, kompensasi status, atau audit terpisah yang hasilnya diabaikan.
- RPC memeriksa STAFF/ADMIN ACTIVE dari public.users di bawah row lock. Request actor dan generation berasal dari sesi server. Perubahan generation STAFF sejak pemeriksaan sesi ditolak; ADMIN/KOMTING tidak dapat menjadi target perubahan role/status melalui endpoint ini.
- Start mengunci proyektor, menolak unit nonaktif/dipinjam, loan ACTIVE, dan record IN_PROGRESS ganda; perubahan unit, record, pembatalan booking, pencabutan QR, audit dan outbox commit bersama.
- Karena tidak ada estimasi selesai maintenance, booking CONFIRMED terdampak adalah alokasi yang masih mempunyai pickup window atau estimated_return_at di masa depan saat unit terkunci. Ini mencakup booking pendek yang estimasinya sudah lewat tetapi pickup window masih terbuka. Booking terminal/FULFILLED dan booking historis yang kedua batas waktunya sudah lewat tidak diubah; histori kedaluwarsa tetap ditangani worker existing.
- Booking terdampak menjadi CANCELLED dengan actor/alasan/waktu. QR booking dicabut. Event BOOKING_CANCELLED memakai payload cancel_reason dan deduplication_key existing `booking_cancelled:{id}`. Tidak ada email dikirim langsung.
- Return disposition MAINTENANCE memanggil helper pembatalan yang sama dan menambah audit PROJECTOR_MAINTENANCE dengan maintenance_id/loan_id/jumlah pembatalan. Signature, DTO, kondisi/foto, denda manual, QR return dan reservasi idempotency return tidak diubah. Return AVAILABLE mempertahankan booking mendatang.
- Complete mengunci proyektor dan record, memeriksa loan aktif, lalu mengubah record/unit/audit bersama. `set_projector_available=false` tetap didukung dan tidak membuat unit AVAILABLE.

## Locking, kegagalan dan retry

Projector lock menyelaraskan perubahan dengan booking creation (FOR SHARE) dan pickup/return (FOR UPDATE). Saat sudah memegang projector, helper memakai booking dan QR `FOR UPDATE NOWAIT`, urut ID. Jika pickup/cancel/expiry sedang memegang booking/QR dan menunggu projector, helper gagal segera dan seluruh transaksi caller rollback, bukan membentuk siklus lock atau melewati booking yang terkunci. Tidak menggunakan SKIP LOCKED.

Mutasi maintenance mensyaratkan READ COMMITTED dan lock_timeout5s; return MAINTENANCE diperiksa melalui helper yang sama. Waktu operasional diambil setelah lock. SQLSTATE55P03/40P01/40001 dipetakan409 TRANSACTION_CONFLICT; pada return menjadi ReturnRollbackError sehingga cleanup evidence dan reservasi mengikuti mekanisme rollback existing. Hasil transport, statement timeout atau respons kosong tetap konservatif/ambigu: jangan retry otomatis; periksa status terlebih dahulu. Tidak ada reclaim reservasi return secara otomatis.

Maintenance existing tidak mempunyai kontrak Idempotency-Key wajib; kontrak ini tidak ditambahkan diam-diam. Start/complete kedua ditolak409 tanpa record/audit/email tambahan. Untuk hasil ambigu, GET daftar/detail maintenance serta status unit sebelum mencoba lagi. Return tetap menggunakan Idempotency-Key wajib dan fencing persisten existing.

## Kontrak API dan rollout

Path/body/DTO frontend existing tetap sama (API contract §11.2–11.3). Error tambahan:409 TRANSACTION_CONFLICT;503 TRANSACTION_SERVICE_UNAVAILABLE bila026 belum tersedia;503 TRANSACTION_OUTCOME_UNKNOWN untuk hasil maintenance ambigu. Frontend perlu menampilkan error dan memuat ulang status, tanpa retry mutasi otomatis.

026 hanya menambah helper/RPC service-only dan mengganti definisi return dengan hook pembatalan/audit. Tidak ada tabel baru, rewrite data, perubahan RLS/global privileges, atau perubahan001–025. Helper internal tidak memiliki EXECUTE untuk service_role/anon/authenticated; RPC publik aplikasi hanya dapat dieksekusi service_role. Tidak ada Auth, Storage, scheduler atau provider email yang dikonfigurasi/dijalankan.

026 independen dari fungsi registrasi025. Runner lokal menguji baseline001–024→026 dan menyertakan025 bila file tersebut tersedia setelah integrasi. Penerapan remote harus melalui review dan preflight/history/checksum terkontrol; jangan deploy source maintenance sendirian sebelum RPC026 tersedia, karena fail-closed503 memang disengaja.

## Pengujian

Perintah lokal aman:

- `npm run test:unit:be`
- `npm run test:unit:fe`
- `npm run typecheck`
- `npm run lint`
- `npm run test:maintenance:sql:local`

Runner SQL membuat cluster baru dengan Unix socket privat tanpa TCP, environment koneksi tersanitasi, tidak menerima URL database, dan menghapus hanya cluster sementara miliknya. Tidak menggunakan backup/cluster rehearsal atau Supabase.

Regresi SQL meliputi maintenance normal/duplikat/complete, actor/generation/ACL, pembatalan dan QR, pickup booking CANCELLED ditolak, fault audit dan fault outbox yang diisolasi, rollback completion dan return, return normal versus MAINTENANCE, booking pendek, serta concurrency start/pickup/return dengan barrier pg_stat_activity. Penerapan026 pada baseline lokal berisi loan/inspection/maintenance history mempertahankan fingerprint10tabel.

Pengujian lokal ini tidak membuktikan UAT hosted atau delivery email nyata. Review SQL026, persetujuan penerapan dan UAT fixture terisolasi tetap terpisah. Ada risiko konflik integrasi pada API_CONTRACT_PINJAM.md, package.json, database.types.ts dan dua runner baseline yang juga disentuh branch registrasi; gabungkan perubahan secara manual, jangan timpa file penuh.

## Hasil validasi final

- Backend322/322 PASS pada worktree maintenance (baseline313 +9tes baru; terpisah dari tes registrasi).
- Return/inspection/maintenance67/67 PASS sebagai bagian suite backend.
- Frontend278/278 PASS (UI tidak diubah pada branch ini).
- Typecheck PASS. Lint0error,6warning existing pada tes BE6.
- PostgreSQL17.12 terisolasi: seluruh kelompok fingerprint/ACL/normal/cancellation/rollback/return/concurrency PASS.
- Migrasi001–024 identik dengan HEAD; checksum025 di worktree registrasi tetap sesuai hasil review. Source maintenance/return pada worktree registrasi tidak berubah.
- Tidak ada koneksi atau mutasi remote, migrasi hosted, email, commit, atau push.

SHA-256026: `5d100ca23c98af862cf20458e92a9b4c5e1f2c64da0ae8fa116040d46bd6912c`.

File yang berubah/dibuat:

- `MAINTENANCE_ATOMIC_IMPLEMENTATION.md`
- `supabase/migrations/20261126000026_atomic_projector_maintenance.sql`
- `supabase/tests/maintenance-atomic-regression.sql`
- `supabase/tests/run-maintenance-atomic-local.mjs`
- `tests/be5/maintenance-atomic.test.ts`
- `API_CONTRACT_PINJAM.md`
- `package.json`
- `src/lib/loans/return-service.ts`
- `src/lib/maintenance/maintenance-service.ts`
- `src/lib/supabase/database.types.ts`
- `supabase/tests/run-backend-final-local.mjs`
- `supabase/tests/run-return-idempotency-local.mjs`

Status: READY_FOR_REVIEW. Penerapan migrasi dan UAT remote belum diizinkan/dijalankan.
