# Registrasi KOMTING baru — kontrak tambahan

Implementasi lokal pada `fix/komting-self-registration`; belum diterapkan remote.

## Alur dan batas keamanan

1. Browser menggunakan Supabase Auth `signUp` dengan email/password; password tidak dikirim ke API aplikasi. Redirect tetap ke origin browser `/verify-email`. Jangan menerima role/status atau redirect dari form.
2. Setelah verifikasi email dan login Supabase, browser mengirim Bearer ke endpoint calon KOMTING. Server memanggil `getUser`, bukan mempercayai JWT decode atau metadata role.
3. `POST /api/v1/komting/registration/profile` menerima tepat `{full_name}` (trim 2–120, tanpa control character). RPC025 membuat profil KOMTING/PENDING_VERIFICATION dan audit atomik. Email dan UUID berasal dari Auth terverifikasi; SQL memeriksa ulang auth.users. Replay identitas sama mengembalikan profil tanpa mengubah nama/status. Identitas/email profil lain atau reservasi STAFF ditolak, tidak ditautkan otomatis.
4. `GET /api/v1/komting/registration` memberikan profil milik sendiri dan pengajuan terbaru atau null. `GET /api/v1/komting/registration/classes` memberikan katalog kelas ACTIVE (pagination kontrak katalog).
5. `POST /api/v1/komting/registration/application` menggunakan multipart pengajuan existing: full_name, email, student_id, class_name, identity_photo. Pengajuan, audit, outbox atomik pada RPC025. Profil tetap pending; duplicate409. Unknown commit503: periksa GET status sebelum mengulang. Upload privat dibersihkan hanya bila kegagalan SQL pasti.
6. ADMIN approve/replacement existing mengaktifkan profil dan assignment. Pending tidak boleh booking, pickup, return atau mengakses API operasional. Guard existing dan RPC024 tidak dilonggarkan. Endpoint calon hanya menerima KOMTING PENDING_VERIFICATION atau ACTIVE; INACTIVE/REJECTED ditolak.

Semua endpoint calon: Bearer wajib, email terverifikasi, no-store, no-referrer, menolak query tak dikenal; POST harus Origin sama dengan URL request dan menggunakan content type yang benar. Tidak menerima actor, user UUID, role, status atau metadata privilege dari browser. Envelope/error standar: 400 INVALID_REQUEST, 401 AUTH_REQUIRED, 403 EMAIL_NOT_VERIFIED/FORBIDDEN/ACCOUNT_NOT_ACTIVE, 409 APPLICATION_ALREADY_EXISTS, 422 CLASS_NOT_ACTIVE, 503 TRANSACTION_SERVICE_UNAVAILABLE/TRANSACTION_OUTCOME_UNKNOWN.

## Kompatibilitas dan konfigurasi

Endpoint existing tetap utuh. `/register` dan `/komting/register` memakai flow baru dalam mode API nyata; mode mock mempertahankan form lama. Frontend integrasi dapat mengambil komponen/service tambahan tanpa mengganti AuthProvider global. Pending tidak menggunakan `/me` operasional untuk membaca status.

Draft025 hanya menambah dua fungsi service-only; tidak mengubah data existing, RLS global, atau migrasi001–024. Perlu review SQL dan persetujuan penerapan tersendiri. Sebelum live, izinkan signup email/password dan email confirmation di Supabase Testing, allowlist `/verify-email`, serta pastikan email template mengirim callback yang didukung (token_hash/type=email atau redirect default Supabase). Pengiriman email/konfigurasi Dashboard belum diuji tugas lokal ini. Supabase rate limits tetap berlaku; kebijakan limiter aplikasi terpisah belum diselesaikan oleh pekerjaan ini.

## Integrasi UAT

Pengguna baru signup → verifikasi email → kembali `/register`, login → buat profil pending → pilih kelas aktif dan upload identitas → lihat status → ADMIN approve → login normal dan booking setelah assignment aktif. Tanpa persetujuan ADMIN tidak ada aktivasi otomatis. Password/token tidak dicatat dalam log aplikasi.

## Response DTO

- Profile POST/status GET: `{data:{profile,application},meta:{request_id}}`; profile tidak mengandung Auth UUID atau token. Profile POST mengembalikan application:null; status GET mengembalikan pengajuan terakhir atau null.
- Classes GET: `{data:{items:[{id,name,status,created_at,updated_at}],total},meta:{request_id}}`; query pagination/search/sort mengikuti parser katalog, filter dipaksa ACTIVE.
- Application POST: response201 `{data:{application_id,status,submitted_at},meta:{request_id}}`.
- Browser calon harus memakai endpoint status khusus, bukan `/me` yang tetap menolak pending. Callback email existing diberi tautan kembali `/register`. Akun existing dan mode mock tetap kompatibel.

## Bukti validasi lokal

- Backend seluruh suite:322/322 PASS (termasuk9 tes registrasi baru); BE2 dan registrasi dijalankan kembali setelah penambahan pemetaan error verifikasi.
- Frontend seluruh suite:284/284 PASS, termasuk6 tes baru (flow dan selector katalog).
- Typecheck PASS; lint0error,6warning lama pada tes BE6.
- PostgreSQL17.12 lokal terisolasi:001–025 diterapkan hanya ke cluster sementara, regresi profil pending/verified identity/ACL/duplikat/approval/rollback/concurrency PASS. Stub auth.users hanya menyediakan dependency pengujian; bukan validasi layanan Auth hosted.
- Regresi SQL024 dan return existing:PASS pada cluster sementara masing-masing.
- Migrasi001–024 identik byte-for-byte terhadap HEAD:24/24 PASS. Tidak ada akses/mutasi Supabase remote, email nyata, commit, atau push.

Checksum SHA-256 draft025: `ec724837fd30f2c74b64b9952c6018622d1d1a212b603f6aa1ac4e5b64efc9ec`.

## File yang dibuat/diubah

- `KOMTING_REGISTRATION_IMPLEMENTATION.md`
- `src/app/api/v1/komting/registration/application/route.ts`
- `src/app/api/v1/komting/registration/classes/route.ts`
- `src/app/api/v1/komting/registration/profile/route.ts`
- `src/app/api/v1/komting/registration/route.ts`
- `src/features/komting/__tests__/komting-registration-flow.test.tsx`
- `src/features/komting/komting-registration-flow.tsx`
- `src/lib/komting/registration-service.ts`
- `src/services/api/komting-registration.ts`
- `supabase/migrations/20261126000025_komting_self_registration.sql`
- `supabase/tests/komting-registration-regression.sql`
- `supabase/tests/run-komting-registration-local.mjs`
- `tests/be2/komting-registration.test.ts`
- `API_CONTRACT_PINJAM.md`
- `package.json`
- `src/app/komting/register/page.tsx`
- `src/app/register/page.tsx`
- `src/features/auth/verify-email-view.tsx`
- `src/features/komting/__tests__/register-application-form.test.tsx`
- `src/features/komting/register-application-form.tsx`
- `src/lib/komting/komting-service.ts`
- `src/lib/supabase/database.types.ts`
- `supabase/tests/run-backend-final-local.mjs`
- `supabase/tests/run-return-idempotency-local.mjs`

## Batas kesiapan

Implementasi lokal siap review; UAT live belum dijalankan. Persetujuan terpisah dibutuhkan untuk penerapan025, perubahan konfigurasi Auth/redirect/template bila diperlukan, pengiriman email verifikasi dan pembuatan akun fixture live. Konfirmasi email wajib diaktifkan di provider; aplikasi mempercayai email_confirmed_at yang diverifikasi oleh Auth. Branch frontend integrasi tidak diubah. Koordinasikan perubahan pada dua page registrasi, form existing, dan callback verifikasi saat integrasi; jangan mengambil SQL025 sebagai izin menjalankannya.
