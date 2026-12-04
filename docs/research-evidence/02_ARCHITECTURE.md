# Arsitektur dan alur bisnis

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Arsitektur yang direkonstruksi dari source

Diagram adalah model source (**SOURCE A**, bukan bukti topologi deployment yang diobservasi).

```mermaid
flowchart TD
  U[Browser: KOMTING / STAFF / ADMIN] --> UI[Next.js App Router + React]
  UI --> AP[AppProviders / AuthProvider / useAuth]
  AP --> AUTH[Supabase Auth]
  UI --> S[Service API atau mock terkonfigurasi]
  S --> R[Next.js route handlers /api/v1]
  R --> G[Session + role/status/assignment guards]
  G --> D[Domain services + repositories]
  D --> RPC[RPC PostgreSQL atomik]
  D --> ST[Supabase Storage privat]
  RPC --> DB[PostgreSQL: data + RLS + audit + idempotency]
  RPC --> OB[Email outbox]
  C[Cron/ADMIN terotorisasi] --> EC[Outbox consumer / provider adapter]
  OB --> EC
```

| Lapisan | Bukti | Kepastian dan batas |
|---|---|---|
| UI React/Next.js/TypeScript | [package.json](../../package.json), [src/app/layout.tsx](../../src/app/layout.tsx) | **SOURCE A**; versi dependency yang dideklarasikan bukan bukti versi deployment |
| Provider/auth state | [src/components/providers/app-providers.tsx](../../src/components/providers/app-providers.tsx), [src/lib/auth/auth-context.tsx](../../src/lib/auth/auth-context.tsx), [src/lib/auth/navigation.ts](../../src/lib/auth/navigation.ts) | **SOURCE A**; loading/error/retry dan redirect role, bukan autentikasi baru |
| Mock vs real | [src/services/index.ts](../../src/services/index.ts), [src/services/api/api-services.ts](../../src/services/api/api-services.ts), [src/services/mock/mock-services.ts](../../src/services/mock/mock-services.ts) | **SOURCE A**; pemilihan adapter dari konfigurasi. Tidak membaca nilai env atau mengesahkan mode runtime sekarang |
| Auth browser | [src/lib/auth/supabase-adapter.ts](../../src/lib/auth/supabase-adapter.ts), [src/lib/supabase/browser.ts](../../src/lib/supabase/browser.ts) | **SOURCE A**; login browser memakai SDK Auth, sehingga tidak selalu melewati route login Next.js |
| API/izin | [src/lib/auth/session.ts](../../src/lib/auth/session.ts), [src/lib/auth/guards.ts](../../src/lib/auth/guards.ts), [src/lib/http/response.ts](../../src/lib/http/response.ts) | **SOURCE A**; role/status dari profil server, bukan klaim metadata klien semata |
| Database/RPC | [src/lib/supabase/admin.ts](../../src/lib/supabase/admin.ts), [src/lib/supabase/database.types.ts](../../src/lib/supabase/database.types.ts), [supabase/migrations](../../supabase/migrations) | **SOURCE A**; service-role server memerlukan guard aplikasi dan validasi RPC; RLS saja bukan seluruh batas keamanan |
| Storage | [src/lib/storage/identity-storage.ts](../../src/lib/storage/identity-storage.ts), [src/lib/storage/evidence-storage.ts](../../src/lib/storage/evidence-storage.ts) | **SOURCE A**; file identitas/inspeksi dan akses bertanda tangan. Policy bucket live tidak diperiksa |
| Email/jobs | [src/lib/email/outbox-service.ts](../../src/lib/email/outbox-service.ts), [src/app/api/v1/cron](../../src/app/api/v1/cron) | **SOURCE A**; adanya endpoint bukan bukti scheduler/provider aktif |
| Tambahan backend B | [src/lib/rate-limit/vercel-ip.ts — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/rate-limit/vercel-ip.ts), [src/lib/komting/registration-service.ts — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/komting/registration-service.ts) | **SOURCE B**, belum otomatis ada di A |

## Alur bisnis dan checkpoint

| Alur | Urutan dan invariant yang dapat ditelusuri | Bukti / kepastian |
|---|---|---|
| Registrasi baru | Signup Auth → verifikasi email → provision profil calon → pengajuan kelas aktif → menunggu ADMIN; tidak langsung memperoleh assignment aktif | PRD §7.1–§7.3; [src/lib/komting/registration-service.ts — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/komting/registration-service.ts), SQL025 B; **REQ/SOURCE B**, A belum memuat perbaikan ini |
| Persetujuan/penggantian | ADMIN menilai pengajuan → RPC approval/replacement → histori lama dipertahankan, penugasan aktif dijaga unik | [src/lib/komting/komting-service.ts](../../src/lib/komting/komting-service.ts), SQL012/024; **SOURCE A** |
| Booking | Sesi/assignment aktif → tanggal/jam/ketersediaan diperiksa → booking + QR + audit/outbox sesuai RPC | [src/lib/bookings/booking-service.ts](../../src/lib/bookings/booking-service.ts), SQL014 ditimpa/perlu dibaca bersama020; **SOURCE A** |
| Pickup/scan pertama | Presentasi QR → validasi READ-ONLY → petugas memeriksa langsung dan konfirmasi → booking FULFILLED, loan ACTIVE, unit BORROWED | [src/lib/qr/qr-service.ts](../../src/lib/qr/qr-service.ts), [src/lib/loans/loan-service.ts](../../src/lib/loans/loan-service.ts), SQL020; **SOURCE A** |
| Late pickup | ADMIN preview → otorisasi terikat booking/QR/loan dan pickup atomik; QR revoked tetap ditolak | [src/lib/loans/late-pickup-service.ts](../../src/lib/loans/late-pickup-service.ts), SQL020; **SOURCE A** |
| Return/scan kedua | QR sama → validasi binding → konfirmasi eksplisit, inspeksi dan bukti bila perlu → loan RETURNED, inspection dan disposition unit | [src/lib/loans/return-http.ts](../../src/lib/loans/return-http.ts), [src/lib/loans/return-service.ts](../../src/lib/loans/return-service.ts), SQL016/020; **SOURCE A** |
| Maintenance | Start/complete oleh STAFF/ADMIN; unit maintenance tidak boleh dipinjam; booking terdampak dibatalkan dan QR dicabut sesuai aturan | [src/lib/maintenance/maintenance-service.ts](../../src/lib/maintenance/maintenance-service.ts) **SOURCE A**; atomicity dan penanganan booking diperkuat SQL026 **SOURCE B** |
| Expiry/tengah malam | Job memeriksa status/lock; FULFILLED tidak ditimpa. Tanpa bukti kondisi pukul00.00, NEEDS_ADMIN, bukan pembatalan berdasarkan kondisi terlambat | [src/lib/bookings/booking-expiry-service.ts](../../src/lib/bookings/booking-expiry-service.ts), [src/lib/bookings/booking-midnight-service.ts](../../src/lib/bookings/booking-midnight-service.ts), SQL021; **SOURCE A** |
| Reminder | Pickup satu kali pada jendela30menit sebelum mulai, tanpa catch-up sesudah mulai; overdue satu kali saat pertama melewati estimasi | [src/lib/bookings/reminder-service.ts](../../src/lib/bookings/reminder-service.ts), SQL022, [REMINDER_JOBS_IMPLEMENTATION_REPORT.md](../../REMINDER_JOBS_IMPLEMENTATION_REPORT.md); **SOURCE A/REPORTED keputusan operasional** |

## Batas transaksi dan keamanan

RPC menggabungkan perubahan data domain, audit, dan penulisan outbox dalam transaksi PostgreSQL pada jalur atomik yang bersangkutan; pengiriman email dipisahkan dari transaksi bisnis. **Jangan generalisasikan semua jalur A sudah atomik**: inventaris dan maintenance mempunyai remediasi khusus di B SQL026/027. Sumber: SQL012/014/016/019–024 dan [supabase/migrations/20261126000027_atomic_inventory_audit.sql — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/supabase/migrations/20261126000027_atomic_inventory_audit.sql) (**SOURCE A/B**).

Storage bukan peserta transaksi ACID PostgreSQL. Return memakai reservasi idempotency persisten, hash payload/file dan key deterministik sebelum upload; RPC, Storage dan penyimpanan response adalah tahap terpisah. Respons ambigu memerlukan rekonsiliasi, bukan asumsi rollback atau retry dengan key baru. Sumber: [src/lib/loans/return-idempotency.ts](../../src/lib/loans/return-idempotency.ts), [src/lib/loans/return-service.ts](../../src/lib/loans/return-service.ts), API bagian return (**SOURCE A**).

Rate limiter PostgreSQL bersama dan adapter ingress Vercel ada di B; konfigurasi trust boundary remote belum diperiksa. Pemeriksaan server-owned config dan IP kanonik tidak dengan sendirinya membuktikan penimpaan header oleh ingress aktual. Sumber: [src/lib/rate-limit/vercel-ip.ts — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/rate-limit/vercel-ip.ts), SQL028 B (**SOURCE B / deployment NOT VERIFIED**).
