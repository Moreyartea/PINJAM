# Rate limiting terdistribusi — implementasi lokal TESTING

Branch `fix/rate-limiting`; worktree `/tmp/pinjam-rate-limit-worktree`, baseline backend `183e70e`. Cakupan PRD §11 dan API Contract §23.10. Angka merupakan baseline operasional TESTING yang disetujui pengguna, bukan aturan jumlah transaksi bisnis.

## Kontrak dan cakupan

Semua endpoint aplikasi di bawah relatif `/api/v1`. Kuota bersama per kelompok; mengganti resource ID, body, query, Content-Type, token, atau IP forwarding header tidak membuat bucket baru untuk pengguna yang sama.

| Policy | Kuota / identitas | Endpoint |
|---|---|---|
| login | 10/60 detik/IP tepercaya | POST `/auth/login` |
| onboarding | 5/600 detik/IP tepercaya | `/staff-onboarding/accept`, `/complete`, `/status` (termasuk GET status) |
| registration_upload | 5/600 detik/UUID Auth terverifikasi | POST `/komting/applications`; `/komting/registration/profile` dan `/application` dari025; `/staff/loans/{id}/return` |
| sensitive_mutation | 30/60 detik/UUID Auth terverifikasi | API POST/PUT/PATCH/DELETE termasuk booking, cancel, pickup, return, maintenance, koreksi, mutasi ADMIN; pengecualian kelompok khusus di tabel ini |
| qr | 60/60 detik/UUID Auth terverifikasi | POST `/staff/qr/validate`; GET/HEAD `/komting/bookings/{id}/qr`; POST `/admin/bookings/{id}/late-pickup/preview` |
| staff_email | 3/900 detik/ADMIN | POST `/admin/staff/provisioning` dan `/{id}/retry` |
| worker | 6/60 detik/endpoint | POST `/cron/booking-expiry`, `/booking-midnight`, `/booking-pickup-reminders`, `/loan-overdue-reminders`, `/email-outbox` |

Return adalah keluarga endpoint yang menerima upload: seluruh request return memakai kuota upload **dan** mutasi, termasuk request JSON. Ini mencegah bypass kuota melalui perubahan Content-Type. Pengajuan registrasi juga memakai dua kuota tersebut. Undangan/retry STAFF memakai staff_email dan sensitive_mutation. QR memakai kuota QR, bukan kuota mutasi30. Semua tetap melalui guard asli role/status/assignment dan validasi bisnis; quota gate tidak memberikan otorisasi baru. Endpoint logout dan OPTIONS tidak dibatasi untuk mempertahankan logout/preflight. GET biasa, katalog terautentikasi, dan health GET cron tidak memperoleh kuota mutasi/worker baru.

Fixed window dimulai pada request pertama menggunakan jam database. Semua instance mengakses bucket yang sama. Kuota dipotong sebelum validasi bisnis: request gagal setelah gate serta retry/replay idempotent ikut dihitung. Jika salah satu dari beberapa kuota habis, tidak ada count yang bertambah pada kelompok mana pun. Request ditolak tidak memperpanjang window.

429 menggunakan envelope existing (`RATE_LIMITED`) dan `Retry-After` detik positif yang dihitung dari window database. 429 Supabase Auth diteruskan tanpa menebak Retry-After. RPC gagal/hilang, respons malformed, secret kurang, atau IP tidak tepercaya menghasilkan503 `RATE_LIMIT_UNAVAILABLE`, tanpa retry otomatis/fallback memory. Respons error tidak menyertakan input, identitas, raw error, token, atau secret; no-store dan no-referrer. Cookie refresh tetap diteruskan.

## Arsitektur dan keamanan

`src/proxy.ts` menggantikan `src/middleware.ts` sesuai konvensi Next16 yang terpasang; runtime Node diperlukan crypto dan gateway. Matcher API eksplisit mencegah pengecualian ekstensi asset melewati API. Refresh SSR existing dipertahankan. Proxy adalah gate tambahan; guard route existing tetap otoritatif untuk business authorization.

UUID pengguna berasal dari `auth.getUser()` Supabase, bukan decode JWT atau header aktor. Bearer invalid tidak memakai cookie sebagai fallback. Worker memvalidasi CRON_SECRET terlebih dahulu; hanya email-outbox mempertahankan fallback ADMIN ACTIVE existing. Bucket worker per endpoint, bukan per secret/ADMIN. Kuota ADMIN lain tidak menggantikan requireAdmin yang sudah ada.

028 membuat `rate_limit_policies`, `rate_limit_buckets`, dan `rpc_consume_rate_limits(text[],text)`. RLS aktif, semua direct table privilege dicabut termasuk service_role, RPC hanya EXECUTE service_role. SECURITY DEFINER search_path kosong, lock_timeout2s. RPC READ COMMITTED mengurutkan scope, mengunci policy dan bucket, lalu membaca clock_timestamp setelah lock. UPSERT mengunci bucket existing agar TTL cleanup tidak menghapusnya di sela insert dan row lock. Penambahan beberapa counter atomik; error transaksi rollback. Cleanup maksimal32 counter expired dengan SKIP LOCKED setelah lock sendiri, tanpa scheduler tambahan. Tidak menulis booking, loan, projector, audit, Auth, atau outbox.

Key bucket hanya HMAC-SHA256 dari namespace project, jenis identitas, dan UUID/IP/endpoint. Tidak menyimpan IP mentah, email, JWT, grant, QR, atau password. HMAC secret harus sama di semua instance; rotasi terkoordinasi mengganti namespace identitas secara efektif dan mereset kuota. Jangan membuat key ephemeral per instance.

## Konfigurasi ingress — belum diaktifkan atau diverifikasi remote

Adapter Vercel sudah diimplementasikan; detail konfigurasi dan batas pembuktiannya ada di [RATE_LIMITING_VERCEL_REMEDIATION.md](RATE_LIMITING_VERCEL_REMEDIATION.md). Tidak ada env/flag/deployment yang diubah.

- Semua mode: `PINJAM_RATE_LIMIT_HMAC_SECRET` minimal32 byte, server-only, sama antar-instance; Supabase URL/public key/server key existing dan CRON_SECRET worker tetap.
- Mode Vercel: `PINJAM_RATE_LIMIT_IP_SOURCE=vercel`, `PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED=true` hanya setelah review remote, dan `PINJAM_RATE_LIMIT_VERCEL_PROJECT_ID` sesuai project yang diperiksa. Metadata VERCEL, NODE_ENV production, VERCEL_ENV preview/production, VERCEL_PROJECT_ID dan VERCEL_DEPLOYMENT_ID harus konsisten. Tidak membutuhkan PINJAM_RATE_LIMIT_PROXY_SECRET.
- Kepercayaan IP mode Vercel berasal dari jaminan penimpaan X-Forwarded-For oleh ingress platform yang sudah direview, bukan nama header atau VERCEL=1 semata. Hanya satu alamat valid diterima; header alternatif tidak dipakai. Operator harus memastikan tidak ada raw origin bypass atau proxy/routing yang mengubah trust boundary. Unit test tidak membuktikan topologi remote.
- Mode signed existing tetap tersedia hanya dengan `PINJAM_RATE_LIMIT_IP_SOURCE=signed` dan `PINJAM_RATE_LIMIT_PROXY_SECRET` minimal32 byte. Ingress tepercaya mengisi x-pinjam-client-ip, x-pinjam-ip-time (epoch detik10 digit±30detik), dan x-pinjam-ip-signature (HMAC-SHA256 hex dari JSON.stringify([timestampString, canonicalIP, method, forwardedRawPathname])). Tidak ada signer HTTP untuk browser.
- Mode tidak dipilih, metadata mismatch, belum direview, atau IP invalid menghasilkan503 sebelum quota RPC/bisnis, tanpa fallback allow. Local development tidak otomatis dipercaya; mode Vercel ditolak pada NODE_ENV/VERCEL_ENV development. Tidak ada pengecualian localhost, IP fallback global, atau rekayasa metadata production untuk dev.

Signup/login/verifyOtp yang dipanggil SDK browser langsung ke Supabase tidak melewati Proxy Next. Kontrol rate limiting Supabase Auth dipertahankan, namun nilai Dashboard proyek belum diverifikasi. Kuota aplikasi10/min tidak dapat diklaim berlaku pada URL Auth langsung. Rujukan provider: https://supabase.com/docs/guides/auth/rate-limits . Hosting/WAF remote juga belum diperiksa.

028 harus direview dan diterapkan melalui preflight serta persetujuan terpisah sebelum source ini digunakan terhadap testing. Source lebih dulu tanpa RPC/config akan memblokir operasi terkait503. Frontend mempertahankan payload sukses; tangani429 dan tampilkan tunggu sesuai Retry-After bila tersedia, jangan mengulang mutasi otomatis. Tidak perlu migrasi akun/Auth atau provider baru.

## Validasi lokal

- Backend340/340 PASS setelah adapter Vercel, termasuk25tes rate-limit serta2tes propagasi429 provider. Hasil331/331 sebelumnya merupakan tahap sebelum9tes Vercel ditambahkan.
- Frontend278/278 PASS.
- Lint0error;6warning existing pada BE6.
- Regresi PostgreSQL17 lokal terisolasi, dependency reviewed025→026→027→028: policy boundary/reset, isolasi, multi-scope atomic, ACL/RLS, invalid arguments, TTL,20client paralel (tepat10 lolos),12client overlapping policy (tepat3 lolos), expiry selama lock wait, dan fingerprint10tabel bisnis tetap identik. Stub Auth lokal hanya untuk dependency SQL, bukan bukti hostedAuth/UAT.
- Tidak ada koneksi/query/mutasi Supabase remote, akun/token baru, email, atau scheduler yang dijalankan.

Perintah pengujian: `npm run test:rate-limit`, `npm run test:unit:be`, `npm run test:unit:fe`, `npm run typecheck`, `npm run lint`, `npm run test:rate-limit:sql:local`. Runner SQL membuat cluster privat Unix socket tanpa TCP lalu hanya membersihkan cluster buatannya. Untuk regresi025–027, tambahkan `-- --with-reviewed-dependencies /path/to/reviewed-sql-copies` pada npm SQL command; SHA256 dependency diverifikasi terlebih dahulu.

Dua runner SQL historis backend-final/return dibatasi001–024 agar penambahan draft028 tidak mengubah lingkup regresi historis. File migrasi001–027 tidak diubah. File bersama dengan perbaikan branch lain (package.json, API contract, database.types) perlu digabung manual saat integrasi; tidak ada perubahan branch frontend.

## Hasil build dan batas kesiapan

Build default Turbopack terhalang symlink dependency worktree di luar root. Build alternatif `npm run build -- --webpack` berhasil pada tahap kompilasi (8.9 detik), termasuk Proxy dan limiter, lalu gagal pada generated route type checks Next16. `npm run typecheck` setelah generated types tersedia juga gagal dengan12 error existing: export helper handleGet/handlePost pada route staff/cron, konteks opsional dashboard/audit/maintenance, serta union params non-Promise pada dua route maintenance.

Pembuktian baseline: arsip HEAD183e70e diperiksa terpisah di `/tmp/pinjam-rate-baseline-check-3y7mjy2n` dengan generated types yang sama; tsc menghasilkan12 error yang sama dan seluruh12 route terkait identik byte dengan HEAD. Log ada pada `baseline-typecheck.log` di folder itu. Route tersebut tidak diubah dalam pekerjaan rate limiting. Pemeriksaan tipe source tanpa generated route validators lulus; ini bukan pengganti hasil typecheck/build penuh yang gagal. Tidak menonaktifkan type checking build atau menyembunyikan error untuk membuat build lulus.

Status historis saat implementasi limiter: NEEDS_REMEDIATION karena12 error route existing. **Pembaruan final build remediation:** seluruh12 error telah diperbaiki secara terarah pada worktree ini; build default Turbopack, build Webpack, dan typecheck penuh kini PASS. Lihat [BUILD_REMEDIATION_REPORT.md](BUILD_REMEDIATION_REPORT.md) untuk file, penyebab, dan bukti regresi. Status perubahan lokal **READY_FOR_REVIEW**; konfigurasi/verifikasi ingress Vercel/provider dan persetujuan draft028 tetap menjadi prasyarat deployment, bukan klaim UAT/production PASS.

## File perubahan

- API_CONTRACT_PINJAM.md; RATE_LIMITING_IMPLEMENTATION.md; RATE_LIMITING_OPEN_DECISIONS.md.
- package.json; src/proxy.ts (menggantikan src/middleware.ts).
- src/lib/rate-limit/{policy,identity,ip,vercel-ip,store,gateway}.ts.
- src/lib/auth/session.ts; src/lib/supabase/{middleware,database.types}.ts.
- supabase/migrations/20261126000028_distributed_rate_limits.sql.
- supabase/tests/rate-limit-regression.sql; run-rate-limit-local.mjs; run-backend-final-local.mjs; run-return-idempotency-local.mjs.
- tests/rate-limit/{gateway,session-identity,vercel-ip}.test.ts; tests/auth/rate-limit-provider.test.ts.

Checksum028 SHA256: `1acc6ca723931d3046c086397644ab04cb47ad6dc1392e09625b631ba0ed818d`. Pemeriksaan001–024 terhadap HEAD dan SHA256025–027 pada worktree sumber semuanya PASS. Pemeriksaan pola secret dan git diff --check PASS. Tidak staging, commit, push, atau perubahan environment.
