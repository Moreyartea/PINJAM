# MOD-14 Tahap1 — local implementation report

Tanggal: 28 November2026. **Status penutupan: BLOCKED — real PostgreSQL regression belum dapat dijalankan.**
Draft kode/kontrak tersedia untuk SQL review. Ini bukan UAT PASS atau izin migrasi.
Target berikutnya hanya PINJAM_TESTING `kaflptksvqwcurzacifs`; tidak ada koneksi Auth/database live pada pekerjaan ini.

## Implementasi

- GET `/api/v1/admin/transactions/{loan_uuid}/corrections`: ADMIN ACTIVE, context tiga field dengan nilai/current eligibility/restriction/type/nullability/length; read-only, no-store.
- POST resource yang sama: ADMIN ACTIVE, Idempotency-Key wajib, request shape ketat, reason10–1000 code points, nama1–255, note0–2000/null, expected_value persis, unknown fields ditolak, body64KiB, UTF-8/Unicode valid, same-origin untuk cookie/browser.
- Otorisasi tidak melakukan relink/sync email profil ADMIN secara diam-diam; profile drift memerlukan alur akun resmi, ditolak tanpa update.
- Service/repository hanya dua RPC baru, tanpa REST DML fallback/retry otomatis; error publik tidak membocorkan SQL/provider detail.
- SQL atomik: actor SHARE lock, key advisory lock, replay/cache conflict+expiry, loan->booking->projector->inspection locks, CAS, metadata update, append before/after audit dan response cache dalam satu transaksi.
- Trigger metadata-only menjaga OLD.lifecycle_seq; lifecycle changes/maintenance mempertahankan bump existing. Tidak ada perubahan hasil inspeksi/status/jadwal/QR/fine.
- Contract types dan adapter frontend diperbarui termasuk key/context. Mock tidak lagi memalsukan sukses koreksi; fail503 sampai memakai backend. Form `/admin/corrections` tetap placeholder sesuai batas tahap backend ini.
- D4–D7 late pickup/QR belum diimplementasikan; hanya D1–D3 dan bagian D8 koreksi yang dikerjakan.

## File baru

1. `src/app/api/v1/admin/transactions/[transactionId]/corrections/route.ts`
2. `src/lib/admin/transaction-correction-http.ts`
3. `src/lib/admin/transaction-correction-service.ts`
4. `src/types/transaction-corrections.ts`
5. `tests/admin/transaction-corrections.test.ts`
6. `src/services/api/__tests__/admin-corrections-api.test.ts`
7. `supabase/migrations/20261126000019_admin_transaction_corrections.sql`
8. `supabase/tests/admin-corrections-regression.sql`
9. `supabase/tests/run-admin-corrections-local.mjs`
10. Dokumen laporan ini.

## File existing yang diubah untuk MOD-14

- `API_CONTRACT_PINJAM.md`: §13.3 context/payload/status matrix/limits/audit/idempotency/error; keputusan field pada checklist/§23 diperbarui.
- `src/lib/api/types.ts`, `src/lib/api/errors.ts`: kode dan pesan koreksi.
- `src/lib/supabase/database.types.ts`: signatures dua RPC baru.
- `src/services/contracts.ts`, `src/services/api/api-services.ts`: typed context/result/request serta idempotency key.
- `src/services/mock/mock-services.ts`: context/correction mock fail-closed.
- `package.json`: test:mod14, test:mod14:sql:local dan unit backend aggregate.
- `supabase/README.md`: prosedur regression lokal/draft019.

Perubahan lokal sebelumnya pada branch tetap dipertahankan; daftar ini khusus pekerjaan MOD-14, bukan seluruh git diff branch. Migrasi001–018 tidak diedit. SHA256018 masih sama dengan nilai yang sebelumnya disetujui.

## Hasil aktual validasi

| Pemeriksaan | Hasil |
|---|---|
| `npm run test:mod14` | PASS36/36 (guards/HTTP/normalization/key/RPC boundary/error; mock dependencies, bukan PostgreSQL). |
| `npm run test:unit:be` | PASS212/212,0 skipped. Hanya scripts unit, tidak menjalankan suites live. |
| `npm run test:unit:fe` | PASS269/269 pada38 files; termasuk3 tes adapter MOD-14 berbasis fetch stub. |
| `npm run typecheck` | PASS. |
| `npm run lint` |0 errors;6 warning existing di tests/be6/email-and-outbox.test.ts, di luar scope. |
| `git diff --check` | PASS. |
| `node --check supabase/tests/run-admin-corrections-local.mjs` | PASS (JavaScript runner saja). |
| Pemeriksaan leksikal draft SQL | BEGIN/COMMIT, no destructive statement, expected functions, pinned search_path, static field mapping/no dynamicSQL, ACL dan atomic insert paths diperiksa. **Bukan parser/eksekusi SQL.** |
| `npm run test:mod14:sql:local` / runner ekuivalen | **NOT TESTED**, exit77: postgres/initdb/pg_ctl tidak tersedia; libpq saja tersedia. Tidak mencoba koneksi database. |
| SQL compile001–019, actual rollback/concurrency/lifecycle/ACL | **NOT TESTED**. Harness disiapkan, belum terbukti berjalan. |
| Supabase migration/UAT | **NOT TESTED / NOT APPLIED**. Tidak membuat fixture, tidak mengirim email, tidak mengubah Auth. |

Output pengujian frontend memuat warning jsdom HTMLMediaElement.play yang tidak menyebabkan kegagalan. Test mock awal sempat gagal pada setup/matcher dan sudah diganti dengan stub fetch HTTP; hasil akhir di tabel adalah run setelah perbaikan.

## Pengujian SQL yang disiapkan, belum dijalankan

Runner menggunakan fresh private cluster, roles lokal, auth.uid stub, seluruh migrasi001–019, constraint/trigger asli. Script/core menyertakan:
- ACL anon/authenticated/service_role dan SECURITY DEFINER/search_path.
- Field/type/key/actor/status matrix, active vs returned, receiver restrictions.
- Satu audit before/after/reason/actor; replay ternormalisasi tidak menambah audit.
- Conflict/expired key, stale expected_value/no-op.
- Edit note inspeksi lama setelah completed maintenance dengan timestamp sama; lifecycle_seq dan status unit tetap benar.
- Failure injection INSERT audit dan idempotency: update/audit/cache rollback.
- Dua koneksi dengan explicit lock barrier: identical key replay, distinct-key CAS conflict, ADMIN dinonaktifkan saat RPC menunggu row lock.
- Outer transaction rollback dan append-only audit guard.

Auth.uid pada harness merupakan stub untuk bootstrap policy, bukan pembuktian integrasi Supabase Auth. Tidak ada klaim harness/SQL ini PASS sebelum full PostgreSQL tersedia dan run selesai.

## Risiko / blocker tersisa

1. **Blocker pembuktian:** belum ada PostgreSQL lokal lengkap. SQL syntax, compatible full schema, deadlock/rollback/ACL runtime dan causal-order regression belum tervalidasi nyata. Stub/unit tests tidak menggantikannya.
2. Draft019 harus direview dan dijalankan terisolasi terlebih dahulu. Jika menemukan masalah, perbaiki draft019 saja, jangan rewrite001–018 atau mencoba apply ke Supabase untuk debugging.
3. SQL lock order mengikuti return existing, tetapi race terhadap return/maintenance sesungguhnya masih perlu diperluas di PostgreSQL lokal; harness awal belum mencakup semua pasangan workflow tersebut.
4. Kebutuhan penerapan testing, fingerprint baseline dan UAT admin correction masih menunggu izin terpisah. Endpoint akan fail503 apabila RPC belum terpasang.
5. Tidak ada frontend form/UAT koreksi, late pickup, atau perubahan semantik QR di tahap ini.
6. Kegagalan transport sesudah commit tetap ambigu bagi client: GET context lalu replay key sama; jangan menganggap error berarti rollback.

## Langkah berikutnya

Sediakan PostgreSQL lokal lengkap yang aman dan jalankan `npm run test:mod14:sql:local`; lanjutkan review SQL/ACL/concurrency dan perbaikan draft jika perlu. Setelah regresi nyata PASS, minta review/persetujuan penerapan019 khusus testing. Jangan menerapkan019 sekarang. Tidak ada commit/push/merge/branch switch.

Referensi teknis built-in hash (tidak bergantung lokasi extension pgcrypto): [PostgreSQL14 binary string functions](https://www.postgresql.org/docs/14/functions-binarystring.html). Membaca dokumentasi tidak membuktikan SQL draft berhasil dikompilasi.
