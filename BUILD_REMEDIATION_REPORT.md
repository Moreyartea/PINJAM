# Final build remediation — Next.js16

Status: **READY_FOR_REVIEW** untuk perubahan lokal. Branch `fix/rate-limiting`, worktree `/tmp/pinjam-rate-limit-worktree`; perubahan rate limiting sebelumnya dipertahankan. Branch integrasi frontend tidak disentuh. Tidak ada commit/push atau mutasi Supabase remote.

## Penyebab dan file yang diperbaiki

Seluruh path tabel relatif `src/app/api/v1/`. Masing-masing direktori sekarang memiliki wrapper `route.ts` dan implementasi `handler.ts`.

| Route (12 error TS2344) | Penyebab baseline | Perbaikan |
|---|---|---|
| admin/staff | Export runtime `handleGet` tidak valid sebagai export Route Handler | Pindahkan helper ke handler.ts; GET/POST dipertahankan |
| cron/booking-expiry | Export `handlePost` | Pindahkan helper; runtime nodejs tetap di route.ts |
| cron/booking-midnight | Export `handlePost` | Pindahkan helper dan arahkan shared worker import ke handler |
| cron/booking-pickup-reminders | Export `handlePost` | Pindahkan helper dan arahkan shared worker import ke handler |
| cron/loan-overdue-reminders | Export `handlePost` | Pindahkan helper dan arahkan shared worker import ke handler |
| cron/email-outbox | Export `handleGet`/`handlePost` | Pindahkan helper; GET/POST tetap entrypoint resmi |
| admin/audit-logs | Union context opsional, termasuk dependency injection/undefined, tidak kompatibel dengan context Next16 | GET(request) meneruskan ke helper dengan deps terpisah |
| komting/dashboard | Union context opsional untuk dependency injection | GET(request) meneruskan ke helper |
| staff/dashboard | Union context opsional untuk dependency injection | GET(request) meneruskan ke helper |
| staff/maintenance | Union context opsional untuk dependency injection | GET(request) meneruskan ke helper |
| staff/maintenance/[maintenanceId]/complete | params menerima Promise atau object; Next16 mensyaratkan Promise | POST context params Promise; meneruskan ke helper |
| staff/projectors/[projectorId]/maintenance | params menerima Promise atau object | POST context params Promise; meneruskan ke helper |

Enam export helper, empat konteks GET, dan dua konteks dinamis menghasilkan12 error. Type/interface dependency injection tidak dijadikan parameter route publik; pengujian tetap menggunakannya melalui modul biasa. Handler maintenance internal mempertahankan dukungan konteks fixture lama; wrapper Next16 memakai Promise. Tidak mengubah request/response HTTP, status code, validasi, guard, business logic, auth, quota, atau SQL untuk meloloskan build. Tidak ada ignoreBuildErrors, ts-ignore, skip validasi Next, atau perubahan tsconfig/next.config.

Delapan file tes hanya menyesuaikan import helper: tests/be3/{admin-staff,audit-logs}.test.ts; tests/be4/{booking-expiry,komting-dashboard,reminders,staff-dashboard}.test.ts; tests/be5/maintenance.test.ts; tests/be6/email-and-outbox.test.ts. Tes email mempertahankan import POST route asli untuk kasus penolakan akses. Assertion dan skenario bisnis existing dipertahankan.

Dokumen: laporan ini dan pembaruan status historis pada RATE_LIMITING_IMPLEMENTATION.md.

## Hasil verifikasi

| Pemeriksaan | Hasil |
|---|---|
| npm run build (Turbopack default) | PASS penuh: compile, TypeScript, page data, prerender, optimisasi |
| npm run build -- --webpack | PASS penuh |
| npm run typecheck (dengan generated route types) | PASS |
| npm run test:unit:be | 331/331 PASS |
| npm run test:unit:fe | 278/278 PASS,40 test files |
| npm run lint | 0 error,6 warning existing BE6 |
| git diff --check | PASS |
| Migrasi001–024 terhadap HEAD dan SHA256 draft028 | Tidak berubah |

Build menggunakan environment Supabase dummy khusus child process (`.invalid`); file env dan konfigurasi deployment tidak diubah. Tidak ada login, akses Supabase live, worker, scheduler, atau email yang dijalankan. Build dijalankan di luar sandbox macOS untuk menghindari kegagalan Keychain. Kegagalan Turbopack lama terkait symlink dependency di luar root ditangani dengan salinan clone dependency yang sudah terpasang ke node_modules ignored di dalam worktree. Tidak ada instalasi, perubahan package-lock, atau perubahan dependency di worktree lain.

Log lokal: /tmp/pinjam-build-remediation-{turbopack,webpack,typecheck,backend,frontend,lint}.log.

## Risiko integrasi dan batas klaim

- Perubahan menyentuh12 route backend, menambah12 helper, dan menyesuaikan8 import tes. Konflik dapat muncul jika branch integrasi juga mengedit route yang sama; pindahkan perubahan logika integrasi ke handler.ts dan pertahankan wrapper Next16. Jangan menimpa isi handler dengan versi baseline.
- Internal import `handleGet`/`handlePost` dari route.ts harus dialihkan ke handler.ts. URL API, payload frontend, guard, dan response tidak berubah.
- Perubahan pada cabang registrasi/maintenance/inventaris lain tetap perlu digabung dengan menjaga isi service dan handler; migrasi025–027 tidak disalin atau diubah pada pekerjaan ini.
- Build PASS bukan bukti UAT remote atau kesiapan production. Draft028 masih memerlukan review/persetujuan penerapan; secret shared dan trusted ingress rate limiting belum dikonfigurasi/ diverifikasi. Tanpa RPC/config tersebut, operasi terkait dapat503 sebagaimana desain limiter.
- Tidak ada SQL baru dan tidak perlu mengulang regresi PostgreSQL untuk perubahan wrapper/import ini; hasil regresi028 sebelumnya tidak diklaim sebagai eksekusi baru.
