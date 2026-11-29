# Tahap3 — ADMIN late pickup: implementasi dan validasi lokal

Tanggal: 28 November2026 (Asia/Jakarta).
Status: **READY_FOR_SQL_REVIEW** untuk draft020, bukan izin penerapan atau UAT live.
Baseline desain: D4–D8 BACKEND_COMPLETION_PLAN.md disetujui pengguna. Target berikutnya hanya PINJAM_TESTING `kaflptksvqwcurzacifs`. Tidak ada akses Supabase/Auth live, pengiriman email eksternal, perubahan deployment, commit/push/branch switch.

## Hasil implementasi

| Endpoint | Fungsi |
|---|---|
| POST `/api/v1/admin/bookings/{bookingId}/late-pickup/preview` | READ-ONLY eligibility dengan payload QR di body; tidak menulis audit/grant/cache/loan. |
| POST `/api/v1/admin/bookings/{bookingId}/late-pickup` | ADMIN ACTIVE mengotorisasi sekaligus mengonfirmasi serah-terima aktual; key wajib. |
| POST existing `/api/v1/staff/qr/validate`, action LATE_PICKUP | Preview tambahan hanya ADMIN; tidak menjadi override STAFF. |
| GET existing owner booking QR | Dapat menyajikan QR asli EXPIRED untuk late presentation hanya setelah SQL eligibility; tidak meregenerasi token/status. |
| Return scan/confirmation dan QR initiation existing | QR asli setelah elapsed pickup expiry dapat digunakan pada bound ACTIVE loan, non-revoked/belum return; inspection/evidence normal tetap berlaku. |

Actor berasal dari requireAdmin dan public.users ACTIVE, bukan body/metadata role client. Unknown keys/override/actor/time/status, body >64KiB, Unicode/NUL invalid, reason/penerima/QR/key salah ditolak. Preview sukses bisa eligible=false dengan reason codes; POST selalu revalidasi setelah lock.

Aturan waktu/status/resource sesuai D5: booking hari ini CONFIRMED/EXPIRED tanpa pembatalan, sesudah window dan sebelum minimum estimasi/tutup snapshot/tengah malam, komting/account/assignment aktif, tidak ada booking/loan aktif lain, unit AVAILABLE/aktif tanpa maintenance, slot sisa tidak overlap. Tidak mengubah jadwal, estimasi, QR hash/expiry historis, atau status EXPIRED menjadi CONFIRMED.

## SQL draft020

File: `supabase/migrations/20261126000020_admin_late_pickup.sql`.
SHA256: `50625d54d2ffda54913704280421f0d8cfea1bc03865686eb2d047e5e177c342`.

Objek baru:
- Tabel late_pickup_authorizations: unique booking/QR/loan, FK loan deferred, actor/reason/time/issuing transaction, consumed langsung; immutable UPDATE/DELETE/TRUNCATE.
- RPC `rpc_admin_late_pickup_preview(uuid,uuid,text)`.
- RPC `rpc_admin_late_pickup(uuid,uuid,text,text,boolean,text,text,text,text,text)`.
- RPC `rpc_komting_late_qr_presentation(uuid,uuid)` untuk eligibility penyajian QR milik komting.
- Private helper `late_pickup_state` dan deferred proof `verify_late_pickup_authorization`.

Semua RPC SECURITY DEFINER dengan search_path kosong dan EXECUTE service_role saja. Helper tidak diekspos ke anon/authenticated/service_role. RLS tabel baru ON; service_role SELECT saja, tanpa direct INSERT/UPDATE/DELETE/TRUNCATE. Actual service-role call berhasil pada test, direct INSERT ditolak.

Satu RPC menyimpan authorization, booking FULFILLED, loan ACTIVE, unit BORROWED, bind/consume QR, dua audit, outbox LOAN_STARTED, serta response cache atomik. Key lock/replay di database; payload hash tidak menyimpan raw QR. Identical replay tetap mengembalikan hasil lama sesudah loan RETURNED; key beda payload atau expired tidak diterapkan ulang. Actor diperiksa sebelum replay. Error tidak menyebabkan fallback DML.

Perubahan fungsi existing hanya melalui020:
- guard_qr_token_lifecycle: expired PICKUP memerlukan authorization exact booking/QR/loan/ADMIN/timestamp dan issuing transaction yang sama; anti-replay/revocation/identity/expiry-edit guard tetap. RETURN memeriksa final RETURNED loan dan inspection timestamp yang sama, tidak memakai pickup expiry sebagai larangan return.
- rpc_staff_confirm_return: binding loan wajib, clock sesudah lock, inspection sebelum QR consumption; rules fine/disposition/evidence/outbox dari016 dipertahankan.
- rpc_komting_create_booking: borrower row lock untuk serialisasi dengan late pickup termasuk booking pada unit berbeda; aturan bisnis lainnya dipertahankan.
- rpc_staff_confirm_pickup: borrower-first lock yang sama untuk mencegah inversi FK lock dengan late pickup; QR hash/scope wajib, wall clock diperiksa lagi setelah wait. Tidak ada override baru di endpoint normal.

Fingerprint semua file migrasi001–019 dibanding snapshot awal tahap ini: **identik**. Tidak membuat migration-history record remote atau menerapkan migrasi pada Supabase.019 dan020 tetap draft lokal.

## Pengujian aktual

| Pemeriksaan | Hasil |
|---|---|
| npm run test:unit:be | **231/231 PASS**,0 skip; termasuk18 late tests dan tambahan1 read-only expired presentation. |
| npm run test:unit:fe | **272/272 PASS**,39 files, termasuk3 adapter tests baru. |
| npm run typecheck | PASS. |
| npm run lint |0 errors;6 warning existing di tests/be6/email-and-outbox.test.ts. Tidak ada warning baru. |
| git diff --check | PASS. |
| node --check local SQL runner | PASS. |
| PostgreSQL17.12 runner001–020 | **PASS**; bukan stub SQL. |
| Runner MOD-14 pinned001–019 | **PASS** terpisah setelah draft020 ditambahkan. |
| Migrasi001–019 hashes | Tetap identik. |
| Supabase apply/live UAT | **NOT APPLIED / NOT TESTED**. |

PostgreSQL menggunakan fresh private cluster/data directory, socket privat, TCP disabled, child environment tanpa PGHOST/database URL/secrets, no psql startup, auth.uid stub lokal. Semua tabel, constraints, triggers dan RPC dari001–020 dieksekusi nyata. Initdb awal ditolak shared-memory sandbox, kemudian pengujian diulang dengan izin menjalankan cluster lokal yang sama; tidak ada fallback ke remote. Cluster dihentikan/dihapus oleh runner sesudah selesai.

Kelompok regresi SQL aktual yang lulus:
- Suite019 audit/CAS/idempotency/rollback/lifecycle/ACL plus race dua koneksi.
- Eligible CONFIRMED terlambat dan EXPIRED hari ini; preview READ ONLY tanpa mutasi; audit expiry lama tetap tercatat.
- Original expired QR pickup melalui authorization dan return aktual dengan QR yang sama; revoked sebelum pickup maupun sesudah pickup tetap ditolak.
- Wrong day, window closed, inactive assignment/account, unit unavailable, malformed snapshot, forged QR consumption dan STAFF actor ditolak.
- Replay ternormalisasi/sesudah return, beda payload/key expired, dua request key sama, dua key berbeda: satu loan/authorization/outbox, tidak ada double pickup.
- Antrean lock melewati deadline; penonaktifan assignment dan expiry update sebelum/selepas late commit; booking baru merebut slot EXPIRED menyebabkan conflict.
- Normal dan late request bersamaan pada batas window; normal tidak dapat memakai expired override, hanya satu loan dibuat.
- Failure injection INSERT audit, outbox, cache: seluruh authorization/loan/booking/unit/QR/audit/cache rollback.
- ACL/RLS dan real role checks: anon EXECUTE ditolak, service_role RPC berhasil, direct authorization INSERT service_role ditolak.

Catatan pembuktian: expiry-worker pada test adalah SQL status-predicate yang disimulasikan, bukan deployment scheduler. Auth.uid lokal adalah stub bootstrap, bukan pembuktian Auth provider/API gateway Supabase. Data seluruhnya fixture cluster lokal; tidak ada perubahan baseline testing.

## File baru

1. `supabase/migrations/20261126000020_admin_late_pickup.sql`
2. `src/types/late-pickup.ts`
3. `src/lib/loans/late-pickup-service.ts`
4. `src/lib/loans/late-pickup-http.ts`
5. `src/app/api/v1/admin/bookings/[bookingId]/late-pickup/route.ts`
6. `src/app/api/v1/admin/bookings/[bookingId]/late-pickup/preview/route.ts`
7. `tests/be4/late-pickup.test.ts`
8. `src/services/api/__tests__/admin-late-pickup-api.test.ts`
9. `supabase/tests/late-pickup-regression.sql`
10. `supabase/tests/run-late-pickup-local.mjs`
11. `LATE_PICKUP_BACKEND_HANDOFF.md`
12. Dokumen ini.

## File existing yang berubah pada tahap ini

- `src/app/api/v1/staff/qr/validate/route.ts`: action preview ADMIN.
- `src/lib/qr/qr-service.ts`: bound ACTIVE loan return checks, expiry hanya pickup, owner presentation RPC.
- `src/lib/bookings/booking-service.ts`: no create REST fallback; owner expired QR eligibility.
- `src/lib/loans/loan-service.ts`: no pickup REST fallback.
- `src/lib/loans/return-service.ts`: no return REST fallback, original verified QR retrieval, summary expiry semantics.
- `src/lib/supabase/database.types.ts`: private immutable authorization table type + RPC signatures.
- `src/lib/api/types.ts`, `src/lib/api/errors.ts`: late eligibility codes.
- `src/services/contracts.ts`, `src/services/api/api-services.ts`, `src/services/mock/mock-services.ts`: ADMIN adapters/types, mock fail-closed.
- `tests/be4/qr-token-read-only.test.ts`: original expired presentation remains read-only.
- `tests/be5/return-and-inspection.test.ts`: actual original payload/hash fixture, not a fabricated booking-code URL.
- `supabase/tests/run-admin-corrections-local.mjs`: explicitly pinned001–019 so newer drafts do not break isolated baseline regression.
- `API_CONTRACT_PINJAM.md`, `supabase/README.md`, `package.json`: contract, local scripts, testing/handoff instructions.

Perubahan lokal sebelumnya dipertahankan. Daftar ini khusus Tahap3, bukan seluruh diff branch. Tidak ada frontend form/UI atau perubahan environment/deployment.

## Risiko dan langkah berikutnya

Tidak ada blocker lokal yang diketahui setelah pengujian di atas. Tetap memerlukan SQL/security review atas020, terutama pengecualian QR expired, owner privileges, constraints deferred, dan copied legacy functions sebelum aplikasi pada database testing.

- Source/API dan schema020 harus diintegrasikan bersama; old return RPC sebelum020 masih menolak expired QR. Jangan menyimpulkan fitur tersedia di testing hanya karena unit/local SQL PASS.
- SQL lock timeout5s dan HTTP RPC timeout15s tidak mengubah deployment statement-timeout settings. Lost response tetap ambigu; diagnosis/replay key sama, tanpa automatic new key.
- Supabase target identity/history/ACL/RLS dan baseline fingerprints perlu preflight tersendiri setelah izin apply. Jangan replay001–018;019 lalu020 sesuai dependency dan izin.
- UAT browser ADMIN/STAFF/komting, API gateway/Auth real, notifikasi delivery dan integrasi UI belum diuji live. Outbox SQL diuji, tidak mengirim email.
- Fixture wall-clock lokal dipakai untuk menguji batas waktu setelah lock; hasil tidak mengklaim seluruh kombinasi waktu operasional/deployment scheduler sudah diuji.
- Dokumen handoff menjelaskan API adapters, eligibility/reasons, confirmation/key reuse, original QR return dan perubahan qr_status; seluruh backend PINJAM tidak dinyatakan selesai hanya oleh tahap ini.

Pekerjaan dihentikan setelah implementasi dan pengujian lokal. Tidak ada apply remote, fixture live, email, push/commit atau perubahan production/Vercel.
