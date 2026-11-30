# Adapter IP Vercel — final remediation lokal

Status kode: **READY_FOR_REVIEW** setelah validasi lokal. Status deployment: **NOT VERIFIED / belum READY_FOR_DEPLOYMENT**. Worktree `/tmp/pinjam-rate-limit-worktree`, branch `fix/rate-limiting`. Tidak ada environment remote/lokal, SQL, Auth, akun, scheduler, atau data remote yang diubah.

## Trust boundary

Mode `vercel` hanya dipilih melalui `PINJAM_RATE_LIMIT_IP_SOURCE=vercel` server-side. Sumber IP tunggal adalah `x-forwarded-for` yang dijamin ditimpa ingress Vercel pada deployment yang telah diperiksa. Dokumentasi resmi: https://vercel.com/docs/headers/request-headers#x-forwarded-for . Bukan fallback generik yang mempercayai XFF di semua hosting.

Adapter membutuhkan SEMUA kondisi berikut sebelum membaca IP:

- Operator telah menyelesaikan review jalur ingress aktual dan menyetel flag `PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED=true` (case-sensitive).
- `PINJAM_RATE_LIMIT_VERCEL_PROJECT_ID` berisi project ID yang diperiksa dan cocok dengan `VERCEL_PROJECT_ID` dari platform.
- Metadata server konsisten: `VERCEL=1`, `NODE_ENV=production`, `VERCEL_ENV` preview atau production, dan `VERCEL_DEPLOYMENT_ID` tersedia.

Flag review adalah attestation operator, **bukan bukti kriptografis atau pemeriksaan jaringan otomatis**. VERCEL=1, sekumpulan env metadata, Host/Origin, atau header x-vercel-* bukan bukti tunggal bahwa request melewati ingress. Keamanan bergantung pada jaminan platform dan review jalur sebenarnya. Jangan mengisi flag review hanya untuk meloloskan guard. Review ulang ketika project/domain/proxy/origin berubah.

IP harus tepat satu alamat valid. Tidak memilih elemen pertama/terakhir dari daftar proxy. IP kosong, comma-list/duplicate header yang digabung, port/bracket, IPv4 tidak valid, IPv6 invalid, dan zone ID ditolak. IPv6 dan mappedIPv4 dikanonisasi dengan helper yang sama sebelum HMAC. Header x-real-ip, x-vercel-forwarded-for, x-pinjam-*, Forwarded, Host, dan Origin tidak menjadi fallback atau autentikasi.

Mode Vercel tidak memerlukan PINJAM_RATE_LIMIT_PROXY_SECRET dan tidak membuat signature x-pinjam. Mode signed existing tetap tersedia hanya jika IP_SOURCE=signed, dengan secret/signature existing; tidak dipilih otomatis saat mode Vercel gagal.

## Environment yang diperlukan (tidak disetel pada tugas ini)

| Nama | Keperluan |
|---|---|
| PINJAM_RATE_LIMIT_IP_SOURCE | `vercel` pada deployment Vercel yang telah direview; `signed` hanya untuk ingress signer existing |
| PINJAM_RATE_LIMIT_VERCEL_INGRESS_VERIFIED | Literal `true` hanya setelah review remote selesai |
| PINJAM_RATE_LIMIT_VERCEL_PROJECT_ID | Project ID Vercel yang diizinkan, sama dengan metadata platform |
| PINJAM_RATE_LIMIT_HMAC_SECRET | Secret server-only minimal32 byte, stabil dan sama antar-instance proyek |
| VERCEL / VERCEL_ENV / VERCEL_PROJECT_ID / VERCEL_DEPLOYMENT_ID | Metadata disediakan platform; aktifkan akses system env. Jangan direkayasa di lokal |
| NODE_ENV | Runtime deployment Next.js production; preview Vercel juga menjalankan build production |
| Supabase URL/public key/server key | Target TESTING kaflptksvqwcurzacifs konsisten; key privileged tetap server-only |
| CRON_SECRET | Tetap dipakai worker; tidak diubah |
| PINJAM_RATE_LIMIT_PROXY_SECRET | Hanya untuk mode signed; tidak diperlukan mode Vercel |

Tak satu pun secret limiter boleh memiliki prefix NEXT_PUBLIC. Metadata Vercel didokumentasikan di https://vercel.com/docs/environment-variables/system-environment-variables .

## Perilaku yang dipertahankan

- HMAC UUID Auth terverifikasi untuk authenticated endpoints, HMAC IP terkanonisasi untuk login/onboarding, serta identitas per-endpoint untuk worker terotorisasi tetap. User tidak diidentifikasi dari header aktor atau JWT yang hanya didecode.
- Semua angka policy, grouping endpoint, RPC PostgreSQL, rollback/locking, dan HTTP envelope tetap. 429 + Retry-After hanya berasal dari keputusan database valid. RPC error/malformed menghasilkan503 tanpa retry otomatis atau memory fallback.
- Sumber tidak dipilih, metadata mismatch, review belum tersedia, dan IP invalid menghasilkan503 sebelum quota RPC atau business processing. Tidak ada fallback allow.
- Login SDK browser langsung ke Supabase tetap menggunakan kontrol Auth provider. Kuota aplikasi10/menit tidak diklaim berlaku pada URL Auth langsung. Tidak mengubah alur auth untuk memaksa request melewati Next.js.

## Local development

Mode Vercel ditolak pada NODE_ENV development/test atau VERCEL_ENV development, bahkan jika VERCEL=1 dan x-vercel-* dikirim. Tidak menggunakan hostname localhost sebagai bukti peer IP, tidak memakai alamat fallback, dan tidak membuat bypass development. Tanpa sumber IP tepercaya, endpoint IP-bound lokal tetap503 sesuai fail-closed. Tes offline menggunakan config mock untuk memverifikasi cabang Vercel; ini bukan login atau verifikasi ingress sesungguhnya.

Pengujian login/onboarding integrasi berikutnya dapat memakai deployment Vercel TESTING setelah gate remote selesai. Jika UAT localhost tanpa signer tetap diperlukan, mode loopback yang benar-benar memastikan binding server perlu persetujuan/implementasi terpisah; jangan memalsukan metadata Vercel. Endpoint authenticated/worker mempertahankan identitasnya dan tidak membutuhkan adapter IP ini.

## Validasi lokal

- Tes limiter25/25 PASS (16 existing +9 Vercel).
- Backend340/340 PASS; frontend278/278 PASS.
- Typecheck penuh, build default Turbopack, build Webpack: PASS.
- Lint0error,6warning existing BE6; diff check PASS.
- Tes baru: pilihan mode/review eksplisit; spoofed platform-looking headers; project/platform mismatch; penolakan mode lokal; IPv4/IPv6/mapped canonicalization; missing/ambiguous/invalid IP; alternatif header diabaikan; isolasi key;429/503; identitas pengguna/worker tidak berubah; env server dan flag case-sensitive.
- Unit test memodelkan XFF setelah overwrite platform. **Tidak membuktikan bahwa Vercel remote benar-benar menimpa spoofed XFF pada project aktual.**
- SQL025–028 tidak berubah. Tidak menjalankan regresi SQL ulang karena perubahan ini hanya pada pemilihan identitas; regresi PostgreSQL sebelumnya tetap menjadi bukti terpisah.

Log lokal: `/tmp/pinjam-rate-vercel-{backend,frontend,lint,typecheck,build,webpack}.log`.

## Gate remote sebelum deployment/UAT

Semua masih NOT VERIFIED dalam pekerjaan ini:

1. Review project Vercel yang benar, system env, target Supabase, project ID dan domain deployment TESTING. Repository tidak memiliki .vercel/project.json/vercel.json; konfigurasi remote tidak dapat disimpulkan dari file lokal.
2. Pastikan function hanya dicapai melalui ingress Vercel yang mendokumentasikan overwrite XFF; tidak ada raw origin atau routing/rewrite yang menyalin kembali header client. Jika ada Cloudflare/proxy tambahan, periksa dampak terhadap sumber IP dan kemungkinan seluruh pengguna berbagi IP proxy; jangan gunakan header client alternatif untuk mengatasinya.
3. Siapkan dan verifikasi HMAC shared, mode eksplisit, pin project, flag review setelah bukti tersedia, serta RPC028 melalui proses persetujuan migrasi yang terpisah. Salah konfigurasi tetap memblokir request503, bukan allow.
4. Dengan persetujuan UAT terpisah, verifikasi request dari IP sama dengan header forwarding palsu tetap berbagi kuota; IPv6 setara tidak membuat bucket baru; IP berbeda terisolasi. Pengujian counter adalah mutasi database meskipun status route bisnis read-only, sehingga belum dijalankan.
5. Verifikasi pengaturan Supabase Auth yang aktual untuk jalur login/signup/verify langsung. Jangan menyamakan kuota native provider dengan baseline fixed-window aplikasi.

Tidak membuat klaim READY_FOR_DEPLOYMENT hingga bukti remote tersedia. Tidak mengubah konfigurasi Vercel, branch frontend, atau SQL025–028; tidak commit/push.

## File tahap ini

- src/lib/rate-limit/identity.ts — pilih sumber eksplisit dan ambil snapshot konfigurasi server.
- src/lib/rate-limit/ip.ts — helper canonicalIp existing dipindahkan tanpa perubahan perilaku.
- src/lib/rate-limit/vercel-ip.ts — adapter dengan batas kepercayaan dan checks deployment.
- tests/rate-limit/gateway.test.ts — fixture signed kini eksplisit memilih mode signed.
- tests/rate-limit/vercel-ip.test.ts —9tes baru.
- API_CONTRACT_PINJAM.md — jelaskan pilihan trust boundary tanpa mengubah kuota/envelope/payload.
- RATE_LIMITING_IMPLEMENTATION.md dan laporan ini — konfigurasi, bukti lokal, dan gate remote.
