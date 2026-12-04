# Database, keamanan dan transaksi atomik

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Cakupan schema

Snapshot A memuat **24 file migrasi (001–024)**. Pencarian deklarasi DDL menemukan **20 tabel public yang diperkenalkan** dalam rantai ini; ini inventaris source, bukan hasil `pg_catalog` live. SQL lanjutan dapat mengganti fungsi/constraint sebelumnya, sehingga pembacaan satu migrasi awal saja tidak mewakili schema final. Sumber: [supabase/migrations](../../supabase/migrations) (**SOURCE A**).

| Tabel | Fungsi penelitian | Migrasi pengenal |
|---|---|---|
| `users` | Profil domain, role, status dan mapping identitas Auth | [supabase/migrations/20261126000002_identity_and_komting_tables.sql](../../supabase/migrations/20261126000002_identity_and_komting_tables.sql) |
| `komting_applications` | Pengajuan/penilaian calon KOMTING | [supabase/migrations/20261126000002_identity_and_komting_tables.sql](../../supabase/migrations/20261126000002_identity_and_komting_tables.sql) |
| `komting_assignments` | Penugasan aktif dan histori kelas | [supabase/migrations/20261126000002_identity_and_komting_tables.sql](../../supabase/migrations/20261126000002_identity_and_komting_tables.sql) |
| `projectors` | Inventaris dan status fisik unit | [supabase/migrations/20261126000003_inventory_and_operating_hours_tables.sql](../../supabase/migrations/20261126000003_inventory_and_operating_hours_tables.sql) |
| `operating_hours` | Jam operasional dan konfigurasi tanggal | [supabase/migrations/20261126000003_inventory_and_operating_hours_tables.sql](../../supabase/migrations/20261126000003_inventory_and_operating_hours_tables.sql) |
| `bookings` | Reservasi dan snapshot jadwal | [supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql](../../supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql) |
| `loans` | Pickup, peminjam, status dan waktu return | [supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql](../../supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql) |
| `return_inspections` | Kondisi, kelengkapan, catatan dan evidence | [supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql](../../supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql) |
| `maintenance_records` | Riwayat maintenance | [supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql](../../supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql) |
| `qr_tokens` | Hash/binding/lifecycle token QR | [supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql](../../supabase/migrations/20261126000004_booking_loan_inspection_maintenance_qr_tables.sql) |
| `email_outbox` | Antrean dan status pengiriman | [supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql](../../supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql) |
| `audit_logs` | Perubahan dan actor/metadata audit | [supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql](../../supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql) |
| `idempotency_records` | Dedup/reservasi response operasi | [supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql](../../supabase/migrations/20261126000005_outbox_audit_and_idempotency_tables.sql) |
| `loan_fines` | Pencatatan denda manual; bukan pembayaran/denda otomatis | [supabase/migrations/20261126000016_be5_loan_return_inspection_and_fines.sql](../../supabase/migrations/20261126000016_be5_loan_return_inspection_and_fines.sql) |
| `staff_provisioning_operations` | Lease, status, grant onboarding STAFF | [supabase/migrations/20261126000018_staff_invitation_provisioning.sql](../../supabase/migrations/20261126000018_staff_invitation_provisioning.sql) |
| `late_pickup_authorizations` | Otorisasi pengecualian pickup terikat transaksi | [supabase/migrations/20261126000020_admin_late_pickup.sql](../../supabase/migrations/20261126000020_admin_late_pickup.sql) |
| `projector_physical_observations` | Bukti keadaan fisik bertimestamp | [supabase/migrations/20261126000021_booking_expiry_worker.sql](../../supabase/migrations/20261126000021_booking_expiry_worker.sql) |
| `booking_midnight_checks` | Checkpoint pemeriksaan lintas hari/NEEDS_ADMIN | [supabase/migrations/20261126000021_booking_expiry_worker.sql](../../supabase/migrations/20261126000021_booking_expiry_worker.sql) |
| `classes` | Master kelas mandiri, nama unik/status | [supabase/migrations/20261126000024_class_academic_period_catalogs.sql](../../supabase/migrations/20261126000024_class_academic_period_catalogs.sql) |
| `academic_periods` | Kode, label, rentang tanggal dan status periode mandiri | [supabase/migrations/20261126000024_class_academic_period_catalogs.sql](../../supabase/migrations/20261126000024_class_academic_period_catalogs.sql) |

## Relasi utama

Relasi berikut direkonstruksi dari foreign key pada migrasi002–005/016/018–024 (**SOURCE A**). Diagram ringkas hanya menampilkan relasi inti, bukan seluruh FK actor, QR atau outbox.

```mermaid
erDiagram
  users ||--o{ komting_applications : mengajukan
  users ||--o{ komting_assignments : ditugaskan
  users ||--o{ bookings : memesan
  projectors ||--o{ bookings : dipesan
  bookings ||--o| loans : dipenuhi
  projectors ||--o{ loans : dipinjam
  loans ||--o| return_inspections : diperiksa
  projectors ||--o{ maintenance_records : dirawat
```

`public.users.id` adalah ID domain; `auth_provider_user_id` adalah mapping unik ke identitas Auth, bukan alasan menganggap kedua ID selalu sama. Pada DDL002 kolom mapping bertipe TEXT; jangan menggambar FK ke `auth.users` yang tidak dideklarasikan. Guard/session mencocokkan identitas server. Sumber: [supabase/migrations/20261126000002_identity_and_komting_tables.sql](../../supabase/migrations/20261126000002_identity_and_komting_tables.sql), [src/lib/auth/session.ts](../../src/lib/auth/session.ts) (**SOURCE A**).

Kelas/periode adalah master independen. Histori assignment dan pengajuan mempertahankan `class_name`; SQL024 mengisi master dari histori tanpa menulis ulang histori. Tidak ada kewajiban FK kelas→periode atau rollover assignment. Constraint unik kelas memakai `lower(btrim(name))`, kode periode unik ternormalisasi; tanggal akhir tidak mendahului awal. Perubahan kelas yang masih digunakan dibatasi RPC. Sumber: [supabase/migrations/20261126000024_class_academic_period_catalogs.sql](../../supabase/migrations/20261126000024_class_academic_period_catalogs.sql) (**SOURCE A**).

## Invariant, RLS dan privilege

| Kontrol | Bukti source | Batas klaim |
|---|---|---|
| Assignment aktif unik per pengguna/kelas dan histori dibatasi penghapusan | SQL002,007–009 | **SOURCE A**; bukti katalog live belum dikumpulkan di tugas ini |
| Konflik jadwal/unit, lifecycle dan binding QR | SQL004,007–009,014,020 | **SOURCE A**; jangan menganggap expired otomatis AVAILABLE |
| RLS/akses berdasarkan identitas/role | SQL006–011 dan023, `current_app_user_role`, `current_app_user_is_active` | **SOURCE A**; policy akhir dan service role harus dibaca bersama, bukan “RLS melindungi semua jalur” |
| RPC privileged | SQL012–024, `SECURITY DEFINER`, search_path dan REVOKE/GRANT per fungsi | **SOURCE A**; pemilik dan ACL runtime bukan hasil audit ulang sekarang |
| Audit append-only | SQL005 + remediasi007/008; [src/lib/audit/audit-service.ts](../../src/lib/audit/audit-service.ts) | **SOURCE A**; bukan bukti tidak dapat diubah oleh administrator database tingkat platform |
| File privat dan URL singkat | [src/lib/storage/identity-storage.ts](../../src/lib/storage/identity-storage.ts), [src/lib/storage/evidence-storage.ts](../../src/lib/storage/evidence-storage.ts) | **SOURCE A**; bucket/policy Storage remote NOT VERIFIED pada inventarisasi ini |

## Fungsi atomik yang penting

- KOMTING: SQL012 `rpc_admin_approve_komting_application`, `rpc_admin_approve_komting_replacement`, `rpc_admin_deactivate_komting_assignment`; SQL024 `rpc_komting_submit_application` (**SOURCE A**).
- Booking/pickup: `rpc_komting_create_booking`, `rpc_komting_cancel_booking`, `rpc_staff_confirm_pickup` diperkenalkan014, sebagian diganti020. Return `rpc_staff_confirm_return` dari016 diganti020 (**SOURCE A**).
- MOD-14: SQL019 `rpc_admin_transaction_correction_context`, `rpc_admin_correct_transaction`; alasan/expected value/locking/idempotency/audit (**SOURCE A**, bukan UI lengkap).
- Late pickup: SQL020 `rpc_admin_late_pickup_preview`, `rpc_admin_late_pickup`; expired pickup mempunyai jalur otorisasi khusus, revoked tetap ditolak (**SOURCE A**).
- STAFF: SQL018 `rpc_staff_provisioning`, SQL023 `rpc_admin_manage_staff`, `rpc_staff_session` (**SOURCE A**).
- Jobs: SQL021 `rpc_expire_bookings`, `rpc_check_midnight_bookings`; SQL022 `rpc_enqueue_pickup_reminders`, `rpc_enqueue_overdue_reminders` (**SOURCE A**, bukan bukti cron berjalan).

Rincian dan laporan SQL tersedia di [SQL_MIGRATION_019_020_REVIEW.md](../../SQL_MIGRATION_019_020_REVIEW.md), [SQL_MIGRATION_021_REVIEW.md](../../SQL_MIGRATION_021_REVIEW.md), [SQL_MIGRATION_022_REVIEW.md](../../SQL_MIGRATION_022_REVIEW.md), [SQL_MIGRATION_023_024_REVIEW.md](../../SQL_MIGRATION_023_024_REVIEW.md). Status PASS di laporan adalah **REPORTED** kecuali raw log terkait juga tersedia.

## Migrasi tambahan yang hanya terverifikasi di B

Checksum di bawah dihitung ulang dari blob Git B saat inventarisasi (**SOURCE B**). Ini tidak membuktikan penerapan remote maupun kesesuaian terhadap setiap laporan review lama.

| Migrasi | Perubahan source | SHA-256 blob B |
|---|---|---|
| [supabase/migrations/20261126000025_komting_self_registration.sql — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/supabase/migrations/20261126000025_komting_self_registration.sql) | Profil/registrasi KOMTING baru tanpa eskalasi role | `ec724837fd30f2c74b64b9952c6018622d1d1a212b603f6aa1ac4e5b64efc9ec` |
| [supabase/migrations/20261126000026_atomic_projector_maintenance.sql — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/supabase/migrations/20261126000026_atomic_projector_maintenance.sql) | Maintenance atomik, pembatalan booking terdampak dan integrasi return | `5d100ca23c98af862cf20458e92a9b4c5e1f2c64da0ae8fa116040d46bd6912c` |
| [supabase/migrations/20261126000027_atomic_inventory_audit.sql — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/supabase/migrations/20261126000027_atomic_inventory_audit.sql) | Inventaris dan audit dalam RPC atomik | `55510c320c886c730c48a1b6e385c4e2026bfe94e3b874c5e0f045bea591631f` |
| [supabase/migrations/20261126000028_distributed_rate_limits.sql — snapshot B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/supabase/migrations/20261126000028_distributed_rate_limits.sql) | Policy dan bucket counter rate limit bersama | `1acc6ca723931d3046c086397644ab04cb47ad6dc1392e09625b631ba0ed818d` |

## Bukti live dan pemulihan

[TESTING_MIGRATION_PREFLIGHT_REPORT.md](../../TESTING_MIGRATION_PREFLIGHT_REPORT.md) dan [BACKEND_HANDOFF_PINJAM.md](../../BACKEND_HANDOFF_PINJAM.md) memuat laporan preflight, backup/restore rehearsal aplikasi serta history001–024 (**REPORTED/historis**). Inventarisasi ini tidak membuka backup, menghubungi database, memeriksa lock, atau mengesahkan pemulihan Auth/Storage Supabase. Restore aplikasi PostgreSQL tidak sama dengan pemulihan identitas Auth, berkas Storage, role platform dan konfigurasi deployment.

Ada perbedaan istilah: PRD §7.11 menggunakan COMPLETED untuk loan selesai, sedangkan API/SQL memakai RETURNED. Catat padanan konseptual ini dalam naskah dan konfirmasikan glosarium tim; jangan melaporkannya sebagai dua status runtime terpisah. Sumber: PRD §7.11, API enum loan/return dan SQL020 (**REQ/SOURCE A**).
