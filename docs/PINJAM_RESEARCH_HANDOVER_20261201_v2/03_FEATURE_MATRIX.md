# Matriks fitur dan keterlacakan endpoint

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Cara membaca matriks

Seluruh baris di bawah adalah **SOURCE**, bukan hasil UAT baru. Kolom tes menunjuk kode test yang memeriksa domain terkait; tidak berarti setiap FR sudah memiliki tes lengkap atau lulus pada snapshot aktif. Prefix endpoint adalah `/api/v1`. Seluruh FR-001–FR-028 dicakup dalam kelompok yang disebutkan. Acuan: [PRD_PINJAM_FINAL.md](../../PRD_PINJAM_FINAL.md) §10 dan [API_CONTRACT_PINJAM.md](../../API_CONTRACT_PINJAM.md).

| FR / kebutuhan | Role dan fitur | Status source | Endpoint terkait | Bukti implementasi | Bukti kode tes | Kepastian / gap |
|---|---|---|---|---|---|---|
| FR-001–002 | KOMTING: signup dan email | Perbaikan pengguna baru di B; belum di A | `Supabase Auth signup/verify; route registrasi tambahan B` | [src/lib/auth/supabase-adapter.ts](../../src/lib/auth/supabase-adapter.ts) | [tests/auth/session-sync-and-guards.test.ts](../../tests/auth/session-sync-and-guards.test.ts) | B/SQL025 diperlukan untuk klaim alur baru lengkap; [service B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/src/lib/komting/registration-service.ts), [tes registrasi B](https://github.com/Moreyartea/PINJAM/blob/8d1db7b1f41ad7abaa4ff0fec03620bab749156d/tests/be2/komting-registration.test.ts) |
| FR-003 | KOMTING: pengajuan/dokumen | Service/UI pengajuan ada di A | `POST /komting/applications; GET /komting/applications/me` | [src/lib/komting/komting-service.ts](../../src/lib/komting/komting-service.ts) | [tests/be2/profile-and-komting.test.ts](../../tests/be2/profile-and-komting.test.ts) | A; pengguna baru memerlukan jalur B |
| FR-004–005 | ADMIN: approval/replacement | RPC dan UI tersedia | `POST /admin/komting/applications/{id}/approve, reject, approve-replacement` | [src/lib/komting/komting-service.ts](../../src/lib/komting/komting-service.ts) | [tests/be2/profile-and-komting.test.ts](../../tests/be2/profile-and-komting.test.ts) | A; UAT lengkap belum terbukti |
| FR-006/027 | ADMIN: assignment/histori/deactivate | Implementasi tersedia | `GET /admin/komting/assignments; POST /admin/komting/assignments/{id}/deactivate` | [src/lib/komting/komting-service.ts](../../src/lib/komting/komting-service.ts) | [tests/be3/admin-staff.test.ts](../../tests/be3/admin-staff.test.ts) | A; laporan manual MOD-13 terpisah, bukan semua modul |
| FR-007 | ADMIN: akun STAFF | List/invite/onboarding/edit/status ada | `/admin/staff; /admin/staff/provisioning; /staff/onboarding/*` | [src/lib/staff/staff-management-service.ts](../../src/lib/staff/staff-management-service.ts) | [tests/admin/final-management.test.ts](../../tests/admin/final-management.test.ts) | A/018/023; email dan deployment tetap perlu konfigurasi |
| FR-008 | ADMIN: inventaris | Create/edit/deactivate tersedia A; audit atomik diperkuat B | `GET /projectors; GET /projectors/{id}; POST /admin/projectors; PATCH /admin/projectors/{id}` | [src/lib/projectors/projector-service.ts](../../src/lib/projectors/projector-service.ts) | [tests/be3/inventory-hours-availability.test.ts](../../tests/be3/inventory-hours-availability.test.ts) | A + remediasi SQL027 B |
| FR-009 | ADMIN: jam operasional | Implementasi tersedia | `/admin/operating-hours/{date}; GET /operating-hours` | [src/lib/operating-hours/operating-hours-service.ts](../../src/lib/operating-hours/operating-hours-service.ts) | [tests/be3/inventory-hours-availability.test.ts](../../tests/be3/inventory-hours-availability.test.ts) | A; cek method dalam inventaris route di bawah |
| FR-010–012 | KOMTING: booking dan konflik | Service/RPC tersedia | `POST /bookings; GET /availability; /komting/bookings/*` | [src/lib/bookings/booking-service.ts](../../src/lib/bookings/booking-service.ts) | [tests/be4/booking-and-loan.test.ts](../../tests/be4/booking-and-loan.test.ts) | A/014/020; bukan bukti tidak mungkin race di semua deployment |
| FR-013–014 | KOMTING/STAFF: QR | QR opaque dan server validation tersedia | `GET /komting/bookings/{id}/qr; POST /staff/qr/validate` | [src/lib/qr/qr-service.ts](../../src/lib/qr/qr-service.ts) | [tests/be4/qr-token-read-only.test.ts](../../tests/be4/qr-token-read-only.test.ts) | A; scan UI perlu kamera/perangkat nyata |
| FR-015 | STAFF/ADMIN: pickup | Konfirmasi dan RPC tersedia | `POST /staff/bookings/{id}/pickup` | [src/lib/loans/loan-service.ts](../../src/lib/loans/loan-service.ts) | [tests/be4/booking-and-loan.test.ts](../../tests/be4/booking-and-loan.test.ts) | A; tatap muka memerlukan observasi manual |
| FR-016 | STAFF/ADMIN: return | Konfirmasi eksplisit dan retry diperbaiki | `POST /staff/loans/{id}/return` | [src/lib/loans/return-service.ts](../../src/lib/loans/return-service.ts) | [tests/be5/return-safety.test.ts](../../tests/be5/return-safety.test.ts) | A; UAT remote return belum selesai |
| FR-017–018 | STAFF: inspeksi/foto | Validasi dan adapter Storage tersedia | `POST /staff/loans/{id}/return; /staff/loans/{id}/inspection` | [src/lib/storage/evidence-storage.ts](../../src/lib/storage/evidence-storage.ts) | [tests/be5/return-and-inspection.test.ts](../../tests/be5/return-and-inspection.test.ts) | A; mock upload tidak membuktikan Storage live |
| FR-019 | STAFF/ADMIN: maintenance | Tersedia A, konsistensi remediasi B | `POST /staff/projectors/{id}/maintenance; /staff/maintenance/{id}/complete` | [src/lib/maintenance/maintenance-service.ts](../../src/lib/maintenance/maintenance-service.ts) | [tests/be5/maintenance.test.ts](../../tests/be5/maintenance.test.ts) | A + SQL026 B; jangan klaim remediasi sudah terintegrasi A |
| FR-020–021 | Sistem: expiry/lintas hari | Producer/RPC/checkpoint tersedia | `/cron/booking-expiry; /cron/booking-midnight` | [src/lib/bookings/booking-midnight-service.ts](../../src/lib/bookings/booking-midnight-service.ts) | [tests/be4/booking-expiry.test.ts](../../tests/be4/booking-expiry.test.ts) | A/021; scheduler aktif NOT VERIFIED |
| FR-022 | Sistem: email otomatis | Outbox/provider/consumer tersedia | `/cron/email-outbox dan route ADMIN email` | [src/lib/email/outbox-service.ts](../../src/lib/email/outbox-service.ts) | [tests/be6/email-and-outbox.test.ts](../../tests/be6/email-and-outbox.test.ts) | A/017; delivery bukan sekadar enqueue |
| FR-023 | Sistem: overdue/pickup reminder | Producer dan dedup tersedia | `/cron/loan-overdue-reminders; /cron/booking-pickup-reminders` | [src/lib/bookings/reminder-service.ts](../../src/lib/bookings/reminder-service.ts) | [tests/be4/reminders.test.ts](../../tests/be4/reminders.test.ts) | A/022; jadwal/provider live NOT VERIFIED |
| FR-024 | ADMIN: audit | Append-only, list/detail tersedia | `GET /admin/audit-logs; GET /admin/audit-logs/{id}` | [src/lib/audit/audit-service.ts](../../src/lib/audit/audit-service.ts) | [tests/be3/audit-logs.test.ts](../../tests/be3/audit-logs.test.ts) | A; jalur inventaris atomik final di B |
| FR-025 | Semua role: dashboard | View/service tersedia | `GET /komting/dashboard; /staff/dashboard; UI /admin` | [src/lib/staff/staff-dashboard-service.ts](../../src/lib/staff/staff-dashboard-service.ts) | [tests/be4/staff-dashboard.test.ts](../../tests/be4/staff-dashboard.test.ts) | A; agregasi/UI bukan bukti akurasi seluruh data live |
| FR-026 | KOMTING/STAFF: histori | List/detail tersedia | `GET /komting/loans; /staff/loans; detail masing-masing` | [src/lib/loans/loan-service.ts](../../src/lib/loans/loan-service.ts) | [tests/be5/return-and-inspection.test.ts](../../tests/be5/return-and-inspection.test.ts) | A; uji data terisolasi tetap diperlukan |
| FR-028 / MOD-14 | ADMIN: koreksi transaksi | Backend tersedia; UI placeholder | `GET/POST /admin/transactions/{id}/corrections` | [src/lib/admin/transaction-correction-service.ts](../../src/lib/admin/transaction-correction-service.ts) | [tests/admin/transaction-corrections.test.ts](../../tests/admin/transaction-corrections.test.ts) | A/019; TIDAK boleh disebut MOD-14 selesai |
| PRD §7.8.5 | ADMIN: late pickup | Preview dan mutasi atomik tersedia | `POST /admin/bookings/{id}/late-pickup/preview dan /late-pickup` | [src/lib/loans/late-pickup-service.ts](../../src/lib/loans/late-pickup-service.ts) | [tests/be4/late-pickup.test.ts](../../tests/be4/late-pickup.test.ts) | A/020; preview read-only secara logis meski HTTP POST |
| PRD §4/§5.3 | ADMIN: kelas/periode | Master mandiri tersedia; tanpa rollover | `/admin/classes; /admin/academic-periods` | [src/lib/admin/catalog-service.ts](../../src/lib/admin/catalog-service.ts) | [tests/admin/final-management.test.ts](../../tests/admin/final-management.test.ts) | A/024; kelas tidak wajib terikat periode |
| PRD §11 | Keamanan: izin dan rate limiting | Guard ada A; limiter terdistribusi di B | `Guard semua route terkait; adapter limiter B` | [src/lib/auth/guards.ts](../../src/lib/auth/guards.ts) | [tests/auth/session-sync-and-guards.test.ts](../../tests/auth/session-sync-and-guards.test.ts) | A + SQL028 B; trust ingress/config remote belum dibuktikan |

## Koreksi transaksi: batas implementasi yang terbukti

Kontrak §13.3 dan service/RPC019 hanya mengizinkan `representative_name`, `return_representative_name`, dan `return_inspections.note` pada loan/status yang memenuhi syarat. `transaction_id` adalah `loans.id`, bukan booking generik. Reason wajib, expected value dibandingkan dengan nilai terkunci, Idempotency-Key wajib, audit before/after. Ini bukan mekanisme mengubah waktu, status, unit, denda, atau histori audit (**SOURCE A/REQ**, [API_CONTRACT_PINJAM.md](../../API_CONTRACT_PINJAM.md), [supabase/migrations/20261126000019_admin_transaction_corrections.sql](../../supabase/migrations/20261126000019_admin_transaction_corrections.sql)).

[src/app/admin/corrections/page.tsx](../../src/app/admin/corrections/page.tsx) masih menyatakan “Modul Koreksi Transaksi Belum Aktif” dan kontrak tertunda, sementara kontrak/source backend sudah lebih maju. Ini **GAP UI/informasi integrasi**, bukan bukti backend hilang; penyelesaian oleh tim perlu diperiksa pada commit integrasi berikutnya.

## Inventaris route aktual snapshot A

Ditemukan **68 berkas `route.ts`** di `src/app/api`. Angka ini menghitung berkas route, bukan jumlah fitur, jumlah tes, atau endpoint per metode. Daftar berikut diekstrak dari export HTTP pada source; handler berbeda atau guard tertentu perlu ditelusuri pada file masing-masing. Route legacy tidak otomatis direkomendasikan sebagai alur operasional. Daftar tidak mencakup route tambahan hanya di B.

| Path | Metode yang diekspor | Source A |
|---|---|---|
| `/api/v1/admin/academic-periods/[periodId]` | PATCH | [src/app/api/v1/admin/academic-periods/[periodId]/route.ts](../../src/app/api/v1/admin/academic-periods/[periodId]/route.ts) |
| `/api/v1/admin/academic-periods` | GET, POST | [src/app/api/v1/admin/academic-periods/route.ts](../../src/app/api/v1/admin/academic-periods/route.ts) |
| `/api/v1/admin/audit-logs/[id]` | GET | [src/app/api/v1/admin/audit-logs/[id]/route.ts](../../src/app/api/v1/admin/audit-logs/[id]/route.ts) |
| `/api/v1/admin/audit-logs` | GET | [src/app/api/v1/admin/audit-logs/route.ts](../../src/app/api/v1/admin/audit-logs/route.ts) |
| `/api/v1/admin/bookings/[bookingId]/late-pickup/preview` | POST | [src/app/api/v1/admin/bookings/[bookingId]/late-pickup/preview/route.ts](../../src/app/api/v1/admin/bookings/[bookingId]/late-pickup/preview/route.ts) |
| `/api/v1/admin/bookings/[bookingId]/late-pickup` | POST | [src/app/api/v1/admin/bookings/[bookingId]/late-pickup/route.ts](../../src/app/api/v1/admin/bookings/[bookingId]/late-pickup/route.ts) |
| `/api/v1/admin/classes/[classId]` | PATCH | [src/app/api/v1/admin/classes/[classId]/route.ts](../../src/app/api/v1/admin/classes/[classId]/route.ts) |
| `/api/v1/admin/classes` | GET, POST | [src/app/api/v1/admin/classes/route.ts](../../src/app/api/v1/admin/classes/route.ts) |
| `/api/v1/admin/komting/applications/[applicationId]/approve` | POST | [src/app/api/v1/admin/komting/applications/[applicationId]/approve/route.ts](../../src/app/api/v1/admin/komting/applications/[applicationId]/approve/route.ts) |
| `/api/v1/admin/komting/applications/[applicationId]/approve-replacement` | POST | [src/app/api/v1/admin/komting/applications/[applicationId]/approve-replacement/route.ts](../../src/app/api/v1/admin/komting/applications/[applicationId]/approve-replacement/route.ts) |
| `/api/v1/admin/komting/applications/[applicationId]/reject` | POST | [src/app/api/v1/admin/komting/applications/[applicationId]/reject/route.ts](../../src/app/api/v1/admin/komting/applications/[applicationId]/reject/route.ts) |
| `/api/v1/admin/komting/applications/[applicationId]` | GET | [src/app/api/v1/admin/komting/applications/[applicationId]/route.ts](../../src/app/api/v1/admin/komting/applications/[applicationId]/route.ts) |
| `/api/v1/admin/komting/applications` | GET | [src/app/api/v1/admin/komting/applications/route.ts](../../src/app/api/v1/admin/komting/applications/route.ts) |
| `/api/v1/admin/komting/assignments/[assignmentId]/deactivate` | POST | [src/app/api/v1/admin/komting/assignments/[assignmentId]/deactivate/route.ts](../../src/app/api/v1/admin/komting/assignments/[assignmentId]/deactivate/route.ts) |
| `/api/v1/admin/komting/assignments/[assignmentId]` | GET | [src/app/api/v1/admin/komting/assignments/[assignmentId]/route.ts](../../src/app/api/v1/admin/komting/assignments/[assignmentId]/route.ts) |
| `/api/v1/admin/komting/assignments` | GET | [src/app/api/v1/admin/komting/assignments/route.ts](../../src/app/api/v1/admin/komting/assignments/route.ts) |
| `/api/v1/admin/operating-hours/[date]` | PUT | [src/app/api/v1/admin/operating-hours/[date]/route.ts](../../src/app/api/v1/admin/operating-hours/[date]/route.ts) |
| `/api/v1/admin/projectors/[projectorId]/deactivate` | POST | [src/app/api/v1/admin/projectors/[projectorId]/deactivate/route.ts](../../src/app/api/v1/admin/projectors/[projectorId]/deactivate/route.ts) |
| `/api/v1/admin/projectors/[projectorId]` | PATCH | [src/app/api/v1/admin/projectors/[projectorId]/route.ts](../../src/app/api/v1/admin/projectors/[projectorId]/route.ts) |
| `/api/v1/admin/projectors` | POST | [src/app/api/v1/admin/projectors/route.ts](../../src/app/api/v1/admin/projectors/route.ts) |
| `/api/v1/admin/staff/[staffId]/activate` | POST | [src/app/api/v1/admin/staff/[staffId]/activate/route.ts](../../src/app/api/v1/admin/staff/[staffId]/activate/route.ts) |
| `/api/v1/admin/staff/[staffId]/deactivate` | POST | [src/app/api/v1/admin/staff/[staffId]/deactivate/route.ts](../../src/app/api/v1/admin/staff/[staffId]/deactivate/route.ts) |
| `/api/v1/admin/staff/[staffId]` | PATCH | [src/app/api/v1/admin/staff/[staffId]/route.ts](../../src/app/api/v1/admin/staff/[staffId]/route.ts) |
| `/api/v1/admin/staff/provisioning/[operationId]/retry` | POST | [src/app/api/v1/admin/staff/provisioning/[operationId]/retry/route.ts](../../src/app/api/v1/admin/staff/provisioning/[operationId]/retry/route.ts) |
| `/api/v1/admin/staff/provisioning/[operationId]` | GET | [src/app/api/v1/admin/staff/provisioning/[operationId]/route.ts](../../src/app/api/v1/admin/staff/provisioning/[operationId]/route.ts) |
| `/api/v1/admin/staff/provisioning` | GET | [src/app/api/v1/admin/staff/provisioning/route.ts](../../src/app/api/v1/admin/staff/provisioning/route.ts) |
| `/api/v1/admin/staff` | GET, POST | [src/app/api/v1/admin/staff/route.ts](../../src/app/api/v1/admin/staff/route.ts) |
| `/api/v1/admin/transactions/[transactionId]/corrections` | GET, POST | [src/app/api/v1/admin/transactions/[transactionId]/corrections/route.ts](../../src/app/api/v1/admin/transactions/[transactionId]/corrections/route.ts) |
| `/api/v1/auth/login` | POST | [src/app/api/v1/auth/login/route.ts](../../src/app/api/v1/auth/login/route.ts) |
| `/api/v1/auth/logout` | POST | [src/app/api/v1/auth/logout/route.ts](../../src/app/api/v1/auth/logout/route.ts) |
| `/api/v1/auth/session` | GET | [src/app/api/v1/auth/session/route.ts](../../src/app/api/v1/auth/session/route.ts) |
| `/api/v1/availability` | GET | [src/app/api/v1/availability/route.ts](../../src/app/api/v1/availability/route.ts) |
| `/api/v1/bookings` | POST | [src/app/api/v1/bookings/route.ts](../../src/app/api/v1/bookings/route.ts) |
| `/api/v1/classes` | GET | [src/app/api/v1/classes/route.ts](../../src/app/api/v1/classes/route.ts) |
| `/api/v1/cron/booking-expiry` | POST | [src/app/api/v1/cron/booking-expiry/route.ts](../../src/app/api/v1/cron/booking-expiry/route.ts) |
| `/api/v1/cron/booking-midnight` | POST | [src/app/api/v1/cron/booking-midnight/route.ts](../../src/app/api/v1/cron/booking-midnight/route.ts) |
| `/api/v1/cron/booking-pickup-reminders` | POST | [src/app/api/v1/cron/booking-pickup-reminders/route.ts](../../src/app/api/v1/cron/booking-pickup-reminders/route.ts) |
| `/api/v1/cron/email-outbox` | GET, POST | [src/app/api/v1/cron/email-outbox/route.ts](../../src/app/api/v1/cron/email-outbox/route.ts) |
| `/api/v1/cron/loan-overdue-reminders` | POST | [src/app/api/v1/cron/loan-overdue-reminders/route.ts](../../src/app/api/v1/cron/loan-overdue-reminders/route.ts) |
| `/api/v1/komting/applications/me` | GET | [src/app/api/v1/komting/applications/me/route.ts](../../src/app/api/v1/komting/applications/me/route.ts) |
| `/api/v1/komting/applications` | POST | [src/app/api/v1/komting/applications/route.ts](../../src/app/api/v1/komting/applications/route.ts) |
| `/api/v1/komting/bookings/[bookingId]/cancel` | POST | [src/app/api/v1/komting/bookings/[bookingId]/cancel/route.ts](../../src/app/api/v1/komting/bookings/[bookingId]/cancel/route.ts) |
| `/api/v1/komting/bookings/[bookingId]/qr` | GET | [src/app/api/v1/komting/bookings/[bookingId]/qr/route.ts](../../src/app/api/v1/komting/bookings/[bookingId]/qr/route.ts) |
| `/api/v1/komting/bookings/[bookingId]` | GET | [src/app/api/v1/komting/bookings/[bookingId]/route.ts](../../src/app/api/v1/komting/bookings/[bookingId]/route.ts) |
| `/api/v1/komting/bookings` | GET | [src/app/api/v1/komting/bookings/route.ts](../../src/app/api/v1/komting/bookings/route.ts) |
| `/api/v1/komting/dashboard` | GET | [src/app/api/v1/komting/dashboard/route.ts](../../src/app/api/v1/komting/dashboard/route.ts) |
| `/api/v1/komting/loans/[loanId]/return` | POST | [src/app/api/v1/komting/loans/[loanId]/return/route.ts](../../src/app/api/v1/komting/loans/[loanId]/return/route.ts) |
| `/api/v1/komting/loans/[loanId]` | GET | [src/app/api/v1/komting/loans/[loanId]/route.ts](../../src/app/api/v1/komting/loans/[loanId]/route.ts) |
| `/api/v1/komting/loans` | GET | [src/app/api/v1/komting/loans/route.ts](../../src/app/api/v1/komting/loans/route.ts) |
| `/api/v1/me` | GET, PATCH | [src/app/api/v1/me/route.ts](../../src/app/api/v1/me/route.ts) |
| `/api/v1/operating-hours` | GET | [src/app/api/v1/operating-hours/route.ts](../../src/app/api/v1/operating-hours/route.ts) |
| `/api/v1/projectors/[projectorId]` | GET | [src/app/api/v1/projectors/[projectorId]/route.ts](../../src/app/api/v1/projectors/[projectorId]/route.ts) |
| `/api/v1/projectors` | GET | [src/app/api/v1/projectors/route.ts](../../src/app/api/v1/projectors/route.ts) |
| `/api/v1/staff/bookings/[bookingId]/pickup` | POST | [src/app/api/v1/staff/bookings/[bookingId]/pickup/route.ts](../../src/app/api/v1/staff/bookings/[bookingId]/pickup/route.ts) |
| `/api/v1/staff/bookings/[bookingId]` | GET | [src/app/api/v1/staff/bookings/[bookingId]/route.ts](../../src/app/api/v1/staff/bookings/[bookingId]/route.ts) |
| `/api/v1/staff/bookings` | GET | [src/app/api/v1/staff/bookings/route.ts](../../src/app/api/v1/staff/bookings/route.ts) |
| `/api/v1/staff/dashboard` | GET | [src/app/api/v1/staff/dashboard/route.ts](../../src/app/api/v1/staff/dashboard/route.ts) |
| `/api/v1/staff/loans/[loanId]/inspection` | GET | [src/app/api/v1/staff/loans/[loanId]/inspection/route.ts](../../src/app/api/v1/staff/loans/[loanId]/inspection/route.ts) |
| `/api/v1/staff/loans/[loanId]/return` | GET, POST | [src/app/api/v1/staff/loans/[loanId]/return/route.ts](../../src/app/api/v1/staff/loans/[loanId]/return/route.ts) |
| `/api/v1/staff/loans/[loanId]` | GET | [src/app/api/v1/staff/loans/[loanId]/route.ts](../../src/app/api/v1/staff/loans/[loanId]/route.ts) |
| `/api/v1/staff/loans` | GET | [src/app/api/v1/staff/loans/route.ts](../../src/app/api/v1/staff/loans/route.ts) |
| `/api/v1/staff/maintenance/[maintenanceId]/complete` | POST | [src/app/api/v1/staff/maintenance/[maintenanceId]/complete/route.ts](../../src/app/api/v1/staff/maintenance/[maintenanceId]/complete/route.ts) |
| `/api/v1/staff/maintenance` | GET | [src/app/api/v1/staff/maintenance/route.ts](../../src/app/api/v1/staff/maintenance/route.ts) |
| `/api/v1/staff/projectors/[projectorId]/maintenance` | POST | [src/app/api/v1/staff/projectors/[projectorId]/maintenance/route.ts](../../src/app/api/v1/staff/projectors/[projectorId]/maintenance/route.ts) |
| `/api/v1/staff/qr/validate` | POST | [src/app/api/v1/staff/qr/validate/route.ts](../../src/app/api/v1/staff/qr/validate/route.ts) |
| `/api/v1/staff-onboarding/accept` | POST | [src/app/api/v1/staff-onboarding/accept/route.ts](../../src/app/api/v1/staff-onboarding/accept/route.ts) |
| `/api/v1/staff-onboarding/complete` | POST | [src/app/api/v1/staff-onboarding/complete/route.ts](../../src/app/api/v1/staff-onboarding/complete/route.ts) |
| `/api/v1/staff-onboarding/status` | GET | [src/app/api/v1/staff-onboarding/status/route.ts](../../src/app/api/v1/staff-onboarding/status/route.ts) |
