# Backend final gap closure — Tahap4C

Tanggal: 2026-11-29. Status: **READY_FOR_TESTING_PREFLIGHT** untuk pemeriksaan READ-ONLY berikutnya; bukan izin menerapkan migrasi atau klaim UAT live PASS.

Ruang lingkup terbatas: pengelolaan STAFF, master kelas/periode dan backlog yang sudah tercatat pada BACKEND_COMPLETION_PLAN §10. Tidak dilakukan audit ulang seluruh repository. Semua PASS di bawah adalah bukti source/automated test/PostgreSQL lokal. Supabase remote, Auth live, scheduler, provider email, environment dan deployment tidak diakses/diubah. Tidak ada commit/push/merge/branch switch; perubahan lokal terdahulu dipertahankan.

## 1. Keputusan yang digunakan

- STAFF: ADMIN membuat lewat undangan; password diatur pemilik; edit hanya nama; aktivasi awal hanya sesudah onboarding; reaktivasi membutuhkan login ulang. Tidak ada self-registration STAFF, eskalasi ADMIN, atau edit akun ADMIN/KOMTING lewat endpoint STAFF.
- Persetujuan pengguna Tahap4C: kelas mandiri dengan nama unik dan ACTIVE/INACTIVE; periode minimal beridentitas code, label, rentang tanggal, ACTIVE/INACTIVE. Tidak diwajibkan relasi kelas-periode. Tidak ada rollover otomatis atau perubahan assignment saat periode berganti.
- Pembatasan konservatif kompatibilitas: identitas kanonik kelas yang pernah dipakai tidak boleh diganti; penonaktifan kelas ditolak bila assignment aktif/pengajuan pending masih ada. Tidak ada cascade. Code periode stabil; ACTIVE periode adalah status katalog, bukan pemilihan satu semester global. Tidak ditambahkan kebijakan overlap/active tunggal yang tidak diminta.
- Periode tidak memengaruhi eligibility, batas waktu, atau histori booking/loan. Tidak ada DELETE master/riwayat API.

## 2. Matriks requirement → implementasi → bukti → status

| Requirement / dasar | Implementasi aktual | Bukti tes | Status |
|---|---|---|---|
| PRD §5.3: daftar dan undangan STAFF oleh ADMIN | List/invitation/onboarding existing; requireAdmin dan pemeriksaan ulang ADMIN di RPC | tests/be3/admin-staff.test.ts; staff-invitation.test.ts; regresi frontend STAFF existing | PASS, regresi lokal |
| Edit nama STAFF saja (keputusan versi pertama) | PATCH admin/staff/{id}; allowlist full_name+expected_value, CAS, target STAFF, audit/idempotency atomik | tests/admin/final-management.test.ts; SQL rename/replay/stale/target ADMIN denied | PASS |
| Nonaktif/aktif kembali STAFF, ADMIN ACTIVE | POST activate/deactivate; ACTIVE↔INACTIVE saja; reason+confirmed, row locks; operation provisioning tidak diubah | SQL state/generation, inactive ADMIN, duplicate activation, service_role RPC, actor STAFF denied | PASS |
| Aktivasi awal tidak boleh dibypass | PENDING_VERIFICATION/REJECTED ditolak oleh RPC management; tetap onboarding018 | SQL pending activation STATE_CONFLICT; existing provisioning unit tests | PASS |
| Reaktivasi perlu login ulang; STAFF INACTIVE tidak memiliki hak operasional | API getUser + verified getClaims password AMR + RPC recheck; RLS signed password AMR cutoff | Unit bearer/SSR/login/claims malformed; SQL actual authenticated RLS lama/fresh, refreshed iat denied, concurrent status/session | PASS lokal; claim Auth proyek perlu UAT |
| PRD §4/§5.3/§12.3: master kelas ADMIN | GET/POST/PATCH classes; nama unik kanonik, status, CAS, audit dan atomic idempotency | SQL seed legacy/duplicate/CLASS_IN_USE/rollback/CAS/concurrency; validation unit; adapter frontend | PASS |
| PRD §4/§5.3/§12.3 + keputusan pengguna: master periode minimal | GET/POST/PATCH academic-periods; code stabil unik, label, tanggal valid, status; mandiri | Unit tanggal kalender/query; SQL create/update/inactivate/unique concurrency, tidak mengubah assignment | PASS |
| Kompatibilitas MOD-13 dan histori | Catalog seed menyalin ke tabel baru; trigger class ACTIVE saat pengajuan/assignment baru; submission RPC024; no rewrite class_name/history | Fingerprint upgrade empat tabel; RPC approve existing MOD13 berhasil; deactivation-vs-application kedua urutan | PASS lokal |
| Integrasi form pengajuan dengan katalog | GET classes selector akun ACTIVE; default repository menolak kelas unknown/inactive sebelum upload; trigger SQL sebagai guard race | Unit CLASS_NOT_ACTIVE sebelum upload/write; SQL application/assignment inactive/unknown denied | PASS backend; selector UI menunggu integrasi |
| Notifikasi pengajuan KOMTING: ack sebelum review | Producer pengajuan kini RPC024: pengajuan/audit/outbox atomik; existing event/template consumer, tidak menyatakan approved | Unit template/escaping/no-fallback/unknown outcome; SQL outbox rollback dan duplicate submission concurrent | PASS lokal; delivery belum diuji live |
| Backlog MOD-14/late pickup/QR return | Draft019/020 dan review terdahulu, tidak diubah pada tugas ini | Backend regression; laporan SQL_MIGRATION_019_020_REVIEW; SQL001–024 compile | PASS berdasarkan bukti lokal yang ada |
| Backlog expiry/midnight FR-020/021 | Draft021 dan cron/worker terdahulu, NEEDS_ADMIN tanpa bukti00.00 tetap berlaku | Backend expiry regression; SQL_MIGRATION_021_REVIEW | PASS bukti lokal sebelumnya; scheduler belum diaktifkan |
| Backlog pickup30menit/overdue FR-023 | Draft022 producer + existing outbox consumer/provider; tidak diubah | Backend reminders; runner PostgreSQL022 dijalankan lagi, seluruh kelompok PASS | PASS lokal; scheduler/delivery belum aktif |
| UAT/deployment testing dan login fixture STAFF | Tidak dijalankan dalam Tahap4C; pemulihan password fixture bukan gap CRUD backend | Tidak ada panggilan Auth/remote pada tugas ini | NOT TESTED live / pekerjaan operasional |

PASS tidak berarti semua fitur UI siap, provider terkirim, atau seluruh PRD diaudit ulang. Matriks menutup backlog yang diminta, bukan menambah ruang lingkup baru.

## 3. Kontrak dan implementasi baru

Kontrak final lokal: API_CONTRACT_PINJAM §5.9–5.10. Respons/error envelope, meta.request_id, pagination mengikuti pola existing; Cache-Control no-store. Semua mutasi JSON ≤8192byte, Idempotency-Key wajib, tanpa query, same-origin untuk cookie browser. Actor dari sesi server dan diverifikasi lagi di SQL; UUID target memakai public.users.id.

| Endpoint | Operasi |
|---|---|
| PATCH /api/v1/admin/staff/{staff_id} | Rename dengan expected_value. |
| POST /api/v1/admin/staff/{staff_id}/activate | Reaktivasi + login_required; bukan initial activation. |
| POST /api/v1/admin/staff/{staff_id}/deactivate | Nonaktif, tanpa perubahan Auth provider. |
| GET/POST /api/v1/admin/classes | List/pencarian/filter/pagination/sort; create. |
| PATCH /api/v1/admin/classes/{class_id} | Nama/status dengan expected_updated_at. |
| GET/POST /api/v1/admin/academic-periods | List/pencarian label/filter/pagination/sort; create. |
| PATCH /api/v1/admin/academic-periods/{period_id} | Label/tanggal/status dengan CAS, code tetap. |
| GET /api/v1/classes | Selector kelas ACTIVE untuk akun ACTIVE KOMTING/STAFF/ADMIN, tanpa syarat assignment aktif. |

Error relevan: INVALID_REQUEST400; AUTH_REQUIRED401; FORBIDDEN/ACCOUNT_NOT_ACTIVE403; NOT_FOUND404 (termasuk target bukan STAFF); STATE_CONFLICT/NO_CHANGE/CLASS_IN_USE/DUPLICATE/IDEMPOTENCY_KEY_REUSED/IDEMPOTENCY_KEY_EXPIRED/TRANSACTION_CONFLICT409; CLASS_NOT_ACTIVE422 untuk pengajuan; RPC/schema tidak tersedia503 tanpa fallback DML; detail internal disembunyikan.

## 4. File yang dibuat/diubah pada Tahap4C

Berkas lama yang sudah memiliki perubahan lokal dari tahapan sebelumnya tetap dipertahankan; daftar ini menjelaskan tambahan Tahap4C, bukan seluruh git diff branch.

**Baru:**

- supabase/migrations/20261126000023_staff_account_management.sql
- supabase/migrations/20261126000024_class_academic_period_catalogs.sql
- supabase/tests/backend-final-gap-regression.sql; supabase/tests/run-backend-final-local.mjs
- src/lib/staff/staff-account-service.ts
- src/lib/admin/management-http.ts; src/lib/admin/catalog-service.ts
- src/types/admin-management.ts
- src/app/api/v1/admin/staff/[staffId]/route.ts, activate/route.ts, deactivate/route.ts
- src/app/api/v1/admin/classes/route.ts dan [classId]/route.ts
- src/app/api/v1/admin/academic-periods/route.ts dan [periodId]/route.ts
- src/app/api/v1/classes/route.ts
- tests/admin/final-management.test.ts
- src/services/api/__tests__/admin-management-api.test.ts
- BACKEND_FINAL_GAP_CLOSURE_REPORT.md

**Tambahan pada berkas existing/local yang sudah ada:**

- src/lib/auth/session.ts, sync-user.ts, types.ts: gate sesi STAFF setelah status berubah; verified AMR, RPC recheck, tidak mengubah password/provider.
- src/lib/admin/transaction-correction-http.ts: dependency wrapper read-only meneruskan pemeriksaan sesi STAFF; ADMIN auth tidak relink/update profil.
- src/lib/supabase/database.types.ts: metadata users dan tipe tabel/RPC baru.
- src/lib/komting/komting-service.ts: lookup class ACTIVE sebelum upload, mapping CLASS_NOT_ACTIVE; submit melalui RPC atomik tanpa REST fallback; unknown outcome mempertahankan private upload untuk diagnosis, bukan menghapus foto yang mungkin sudah direferensikan transaksi committed. Trigger SQL tetap authoritative.
- src/lib/email/templates/index.ts, types.ts: dukungan existing event pengajuan diterima.
- src/services/contracts.ts, api/api-services.ts, mock/mock-services.ts: adapter CRUD management; mock baru fail503, tidak pura-pura menyimpan.
- package.json: unit suite dan runner SQL lokal Tahap4C.
- supabase/tests/run-reminders-local.mjs: pin baseline runner sampai022 agar draft023/024 tidak ikut mengubah fixture regresi022; runner dijalankan ulang PASS.
- API_CONTRACT_PINJAM.md; BACKEND_COMPLETION_PLAN.md §12; BACKEND_HANDOFF_PINJAM.md; supabase/README.md.

Tidak ada form UI management baru pada tahap backend ini; adapter HTTP dan kontrak siap untuk handoff.

## 5. Draft SQL dan keamanan

| Draft | Isi | SHA-256 |
|---|---|---|
| 023 | users staff_access_generation/cutoff; RPC nama/status STAFF; helper idempotency ADMIN; read-only session RPC; pembatasan RLS sesi lama STAFF | 7faeb60a6c9c13185cc9c8c1f74c98369133dc554637495b371ecbb6d78d655b |
| 024 | classes/academic_periods; seed katalog dari histori; ADMIN catalog RPC; trigger active class; RPC pengajuan+audit+outbox atomik | 9fbc07a742bc3d0e223cba7abe9e610d3858afa2639cbea9c0ba76596be45647 |

Dua draft BEGIN/COMMIT, SECURITY DEFINER path kosong untuk RPC, private helpers direvoke, hanya service_role execute RPC baru. Catalog RLS ON; cabut ACL inherited terlebih dahulu; service_role hanya SELECT katalog, tanpa INSERT/UPDATE/DELETE/TRUNCATE. Writes oleh RPC owner; existing audit append-only. Idempotency24jam dalam transaksi yang sama dengan update/audit, advisory lock per actor/scope/key dan row locks. READ COMMITTED diwajibkan oleh helper management; timeout lock5detik, HTTP RPC15detik, tidak ada retry mutasi otomatis.

Fingerprint001–022 dibandingkan snapshot SHA-256 yang diambil awal tugas: **22/22 identik**. Pengujian upgrade023/024 membandingkan kolom lama users, assignments, bookings, loans sebelum/sesudah; semua sama. Metadata users baru tentu menambah kolom dan default generation0, bukan status/nama/email lama. Catalog024 baru di-seed; academic_periods tetap kosong saat upgrade.

**Sesi dan status Auth:** hanya status aplikasi berubah. Auth tetap dapat mengenali JWT, tetapi API dan RLS operasional memblokir akun nonaktif/sesi yang belum login ulang. Tidak memanggil ban/unban, reset/revoke, updateUserById, generateLink, atau mengubah metadata Auth. Provisioning operation ACTIVE tetap berarti onboarding selesai, bukan sumber status administratif pengguna.

Waktu AMR password dipakai alih-alih iat. Dokumentasi resmi membedakan password dan token_refresh, beserta timestamp AMR: [Supabase JWT fields](https://supabase.com/docs/guides/auth/jwt-fields). Implementasi sumber Auth membangun AMR dari timestamp metode autentikasi yang disimpan pada session: [Supabase Auth sessions.go](https://raw.githubusercontent.com/supabase/auth/master/internal/models/sessions.go). Ini dasar desain, bukan pembuktian versi Auth remote proyek. Cutoff detik berikutnya menutup race precision satu detik; login tepat saat reaktivasi dapat perlu diulang sesudah satu detik. Missing/malformed/wrong-sub claims, old generation, old/future timestamps fail closed.

## 6. Hasil validasi aktual

| Pemeriksaan | Hasil |
|---|---|
| npm run test:unit:be | **290/290 PASS** (baseline269 +21 tes baru Tahap4C). |
| npm run test:unit:fe | **278/278 PASS**, 40 file (baseline272 +6 tes adapter). |
| npm run typecheck | PASS, tsc --noEmit. |
| npm run lint | PASS, 0 error; 6 warning existing tests/be6/email-and-outbox.test.ts (unused variables). |
| npm run test:backend-final:sql:local | PASS, PostgreSQL17.12 aktual, cluster sementara Unix socket/TCP nonaktif. |
| npm run test:reminders:sql:local | PASS, seluruh kelompok regresi022 (termasuk final review/concurrency) setelah runner dipin. |
| git diff --check | PASS. |
| SHA001–022 | 22/22 tidak berubah dari snapshot awal Tahap4C. |
| Supabase remote/UAT/email/scheduler | NOT TESTED / tidak dijalankan. |

Kelompok bukti PostgreSQL Tahap4C: compile001–024 dan fingerprint upgrade + failure injection DDL rollback; lifecycle STAFF/session/onboarding/approval MOD13; authenticated RLS/ACL/actor guards/master validation/audit+cache rollback; same-key concurrent exactly-once; different-key CAS conflict; status-vs-session lock; class-deactivate-vs-pending kedua urutan; duplicate period concurrent; atomic submission+audit+outbox dan duplicate applicant concurrent. SQL juga menguji periode nonaktif tidak mengubah assignment, no initial activation bypass, class unknown/inactive ditolak, stale generation/wrong Auth UUID/future authentication time ditolak. Pengujian nyata ini tidak diganti dengan mock service.

Tidak ditemukan blocker backend lokal pada lingkup matriks. Tidak ditemukan test STAFF intermiten pada run final ini; suite STAFF existing ikut PASS. Warning jsdom HTMLMediaElement.play pada frontend tidak menyebabkan kegagalan.

## 7. Batasan dan langkah operasional berikutnya

1. **Final SQL review023/024** sebelum persetujuan penerapan; status laporan ini hanya siap preflight READ-ONLY. Draft019–022 mempunyai review sendiri; tidak perlu mengulang audit modul lain tanpa temuan.
2. Preflight testing terpisah: identitas project kaflptksvqwcurzacifs/TLS verify-full, history/dependency dan objek konflik, checksums, baseline fingerprint. Tidak ada pemeriksaan remote dilakukan oleh tugas ini. Penerapan019–024 hanya setelah izin tersendiri, atomik per prosedur terkontrol.
3. Draft024 mengambil lock aplikasi/assignment selama seed+instalasi trigger. Gunakan jendela penerapan singkat dan lock/statement timeout runner. Tidak ada reset/cleanup/replay otomatis migrasi lama jika gagal.
4. UAT sesi STAFF: buktikan di lingkungan testing bahwa JWT password AMR bertimestamp tersedia, login baru diterima, sesi lama dan refresh-nya ditolak setelah reaktivasi; clock Auth/DB sinkron. Tidak membuat fixture, login, atau reset password pada tugas ini.
5. Frontend handoff: integrasikan form edit/status STAFF, CRUD master dan selector GET/classes; preserve expected_updated_at microseconds; tangani401/403/409 dan replay key sama setelah diagnosis. UI belum diuji live untuk endpoint baru.
6. Scheduler021/022 dan email consumer/provider existing memerlukan konfigurasi/secret dan aktivasi yang disetujui. Cadence, provider credentials, SMTP undangan dan delivery email nyata belum dibuktikan oleh unit/SQL lokal. Tidak ada sistem email paralel dibuat.
7. Gap PRD §12.8 pada pengajuan ditemukan dan ditutup: RPC024 menyimpan pengajuan, audit dan event outbox dalam transaksi yang sama; tujuan email berasal dari public.users, bukan input client. Tidak ada fallback REST, error RPC hilang503. API pengajuan tetap multipart existing, tanpa kontrak Idempotency-Key baru; duplicate pending per user ditolak409, satu event per application UUID. Timeout respons ambigu503 TRANSACTION_OUTCOME_UNKNOWN: jangan retry otomatis; baca status pengajuan, pertahankan private upload untuk diagnosis. Cleanup file orphan memerlukan pemeriksaan terpisah setelah hasil transaksi dipastikan. Email consumer bersifat delivery dengan retry; bukan jaminan email terkirim exactly-once.

**Keputusan akhir: READY_FOR_TESTING_PREFLIGHT.** Implementasi dan pengujian lokal pada lingkup yang diminta selesai; deployment, konfigurasi aktif dan UAT live tetap belum dilakukan. Tidak ada perubahan bisnis tambahan yang perlu diputuskan untuk menutup implementasi lokal ini.
