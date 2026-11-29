# Final SQL/security review — migrasi 019 dan 020

Tanggal: 28 November 2026. Status: **READY_FOR_TESTING_MIGRATION**, setelah perbaikan lokal dan regresi di bawah lulus. Tidak ada HIGH/CRITICAL yang masih terbuka pada scope review ini.

Keputusan ini adalah kesiapan draft untuk penerapan testing terkontrol, bukan persetujuan atau bukti penerapan. Tidak ada koneksi ke database remote, perubahan Auth, pengiriman email, perubahan deployment, commit, atau push.

## Scope dan checksum

Review terbatas pada019/020 dan dependency SQL yang dipakai: schema/constraints004/007, audit/idempotency005, RLS/privilege006/007/011, deferred consistency/QR/lifecycle008–010, booking/cancel/pickup014/015, return016, serta schema hasil018. Source fungsi yang diganti020 dibandingkan dengan definisi terakhir sebelum020; alur cancellation014 dibaca untuk analisis lock. Tidak ada audit ulang aplikasi.

| Draft | SHA-256 setelah review |
|---|---|
| `20261126000019_admin_transaction_corrections.sql` | `793500b8c775e4fc84a15fa8a03eb9f2ab7ed1c21f21a76882ad09a3ca8e05df` |
| `20261126000020_admin_late_pickup.sql` | `5e8052ff8ea16904de1a8075320c51dfcdab59f56bd56f65d87c828d55962d5a` |

019 tidak berubah. Checksum020 sebelumnya `50625d54d2ffda54913704280421f0d8cfea1bc03865686eb2d047e5e177c342` telah digantikan oleh checksum di atas; jangan memakai manifest lama untuk eksekusi. Checksum seluruh001–018 identik dengan snapshot sebelum review `/tmp/pinjam-final-sql-review-baseline.json`.

## Temuan dan perbaikan

### HIGH — pickup normal dapat menggunakan status actor lama: RESOLVED

Lokasi: [migrasi020:1041](supabase/migrations/20261126000020_admin_late_pickup.sql#L1041), `rpc_staff_confirm_pickup`.

Sebelumnya SELECT actor tidak mengambil lock. Ketika transaksi lain menonaktifkan STAFF/ADMIN tetapi belum commit, SELECT tersebut membaca status ACTIVE lama. Pemeriksaan FK tidak mengunci perubahan status non-key sehingga pickup tetap bisa commit sesudah penonaktifan. Ini merupakan celah waktu otorisasi pada jalur normal yang ikut diredefinisi020.

Perbaikan: SELECT actor memakai `FOR SHARE`, seperti return dan RPC ADMIN. Pemeriksaan role/status dilakukan setelah lock berhasil dan actor ditahan hingga transaksi selesai. Tidak ada perubahan role yang diizinkan atau aturan bisnis baru.

Bukti: regresi dua koneksi sebelum perbaikan gagal dengan `Normal pickup authorized stale actor status`; sesudah perbaikan request yang antre menolak dengan `FORBIDDEN`, tanpa pickup. Regresi penonaktifan actor ADMIN untuk late pickup juga lulus. Lihat [runner:330](supabase/tests/run-late-pickup-local.mjs#L330) dan marker pengujian actor dalam runner.

### MEDIUM — borrower lock bertabrakan dengan FK cancellation: RESOLVED

Lokasi: [migrasi020:125](supabase/migrations/20261126000020_admin_late_pickup.sql#L125), [020:800](supabase/migrations/20261126000020_admin_late_pickup.sql#L800), [020:1050](supabase/migrations/20261126000020_admin_late_pickup.sql#L1050).

Sebelumnya020 mengambil `FOR UPDATE` pada borrower sebelum booking. Cancellation014 mengambil booking dahulu, kemudian memerlukan `FOR KEY SHARE` pada borrower saat mengisi `cancelled_by`/audit. Jika cancellation memegang booking dan late pickup memegang borrower, keduanya saling menunggu. PostgreSQL membatalkan salah satu transaksi; tidak ada data parsial, tetapi request bisnis yang sah dapat gagal.

Perbaikan: tiga borrower serialization locks menjadi `FOR NO KEY UPDATE`. Lock ini tetap menserialkan booking creation, pickup normal, late pickup, dan perubahan status borrower, tetapi kompatibel dengan FK `KEY SHARE`. Urutan lock booking/projector/QR dan seluruh validasi dipertahankan; cancellation014 tidak diubah.

Bukti: regresi PostgreSQL sebelum perbaikan menghasilkan `deadlock detected`, termasuk konteks FK `users ... FOR KEY SHARE`. Sesudah perbaikan cancellation commit, late pickup menolak `LATE_PICKUP_NOT_ELIGIBLE`, booking tetap CANCELLED, tidak ada loan, tidak ada deadlock/lock timeout. Lihat bagian `Cancellation holds booking first` pada [runner](supabase/tests/run-late-pickup-local.mjs).

Tidak ditemukan defect tambahan pada019 yang memerlukan perubahan SQL. Tidak ada temuan CRITICAL atau HIGH/MEDIUM terbuka pada dua draft setelah perbaikan.

## Hasil pemeriksaan SQL dan keamanan

| Area | Hasil dan batas pembuktian |
|---|---|
| SECURITY DEFINER/search_path | Seluruh8 entry points yang baru/diredefinisi memiliki SECURITY DEFINER dan `search_path=''`; referensi tabel/schema eksplisit. Builtin tidak dikualifikasi tetap diselesaikan melalui implicit pg_catalog. Helper/trigger internal tidak diberikan EXECUTE ke client/service_role. Matriks katalog diuji pada PostgreSQL nyata. |
| GRANT/REVOKE/RLS | Tabel authorization mengaktifkan RLS, mencabut inherited grants dari PUBLIC/anon/authenticated/service_role, lalu memberi SELECT saja kepada service_role. Tidak ada policy akses client. RPC hanya service_role, bukan anon/authenticated. Trigger UPDATE/DELETE/TRUNCATE menolak mutasi sejarah, termasuk saat dicoba owner lokal. Tidak ada perubahan default privileges global. |
| ADMIN ACTIVE |019 context dan020 preview memeriksa role/status tanpa mutasi.019 correction dan020 confirmation menahan actor SHARE lock. Normal pickup kini juga menahan actor SHARE lock; return sudah melakukannya. UUID actor berasal dari backend tepercaya; service_role adalah trust boundary dan bukan credential frontend. |
|019 validation dan atomicity | Exact allowlist metadata, reason, expected_value/CAS, status/representative restrictions, normalisasi dan idempotency hash diperiksa SQL. Loan→booking→projector→inspection sesuai return; audit baru dan response cache satu transaksi. Metadata edit mempertahankan lifecycle_seq; transisi operasional tetap menaikkan sequence. |
|020 validation | Booking CONFIRMED/EXPIRED hari yang sama, window terlambat, deadline min estimasi/closes_at/midnight, borrower/assignment ACTIVE, unit AVAILABLE/active, tidak ada loan/maintenance/conflicting booking, dan exact original QR hash/scope diperiksa lagi setelah lock. Waktu aktual memakai clock_timestamp setelah antrean. |
| Locking/concurrency | Borrower NO KEY UPDATE→assignment SHARE→booking→projector→QR; actor SHARE lebih dahulu. Normal pickup/booking creation memakai borrower serialization yang sama. Return dan019 memakai loan→booking→projector. Dua koneksi nyata menguji key replay, CAS, cancellation, actor/assignment deactivation, deadline, booking competition, normal/late boundary, return/correction, dan expiry predicate. Tidak ada klaim bahwa semua kemungkinan transaksi eksternal bebas deadlock. |
| Idempotency | Key wajib, advisory lock per actor/route/key, canonical request hash, cache sukses24jam; beda payload/expired key ditolak. Replay sebelum state eligibility mengembalikan loan/audit IDs sama, tidak mengulang handover/outbox. Failure injection pada audit/outbox/cache membatalkan seluruh perubahan. |
| Authorization binding | Satu row immutable per booking/QR/loan; FK loan deferred untuk insert authorization sebelum loan. Deferred constraint membuktikan booking FULFILLED, loan/QR/ADMIN/timestamp cocok. Same-transaction xid mencegah authorization lama menjadi override berikutnya. |
| QR dan return | Revoked selalu ditolak. Normal pickup masih menolak elapsed window/QR dan hash NULL. Expired pickup memerlukan exact authorization pada transaksi yang sama; tidak ada global flag bypass atau perpanjangan expiry. Return mengabaikan expiry pickup hanya dengan scope/binding/pickup yang benar, loan aktual RETURNED dan inspection timestamp cocok saat QR dikonsumsi. |
| Alur normal | Diff create booking terbatas borrower serialization. Diff pickup terbatas actor/borrower lock dan strict QR/wall-clock guards. Return mempertahankan inspection/evidence/disposition/fine/outbox; urutan inspection dipindahkan sebelum QR consumption agar trigger dapat memverifikasi binding. Regresi normal pickup→expired original QR→damaged return menghasilkan MAINTENANCE, satu maintenance record, fine DAMAGE manual PENDING, lifecycle bertambah. |
| Data existing/kompatibilitas | Cluster001–018 diisi loan ACTIVE/RETURNED, booking, projector, inspection/maintenance dan QR pickup/return bound; QR dibiarkan expired secara alami.019 lalu020 diterapkan dan fingerprint11 tabel tetap identik.020 menambah tabel kosong; tidak membuat constraint/index baru pada seluruh data lama, tidak menjalankan backfill atau UPDATE baseline. Tidak ada DROP/TRUNCATE eksekutabel terhadap data existing; kata DELETE/TRUNCATE hanya terkait REVOKE/trigger proteksi. |
| Kegagalan migrasi | Kedua file memiliki BEGIN/COMMIT dan seluruh DDL mendukung transaksi PostgreSQL. Injected failure tepat sebelum COMMIT pada masing-masing file membatalkan schema, definisi/ACL fungsi dan data. Baru sesudah itu versi asli diterapkan lokal. Kedua file merupakan dua transaksi terpisah; jika020 gagal sesudah019 commit,019 tetap applied. |

## File yang berubah pada review ini

- `supabase/migrations/20261126000020_admin_late_pickup.sql`: tiga borrower locks dan satu actor lock; komentar alasan lock.
- `supabase/tests/run-late-pickup-local.mjs`: populated upgrade/fingerprint, failure injection sebelum COMMIT, race cancellation/actor/return-correction.
- `supabase/tests/late-pickup-regression.sql`: normal damaged return, QR hash NULL, matriks ACL/search_path seluruh entry points, immutability UPDATE/DELETE/TRUNCATE, fixture race.
- `SQL_MIGRATION_019_020_REVIEW.md`: laporan ini.

Tidak ada perubahan aplikasi, kontrak bisnis,001–019, environment, atau runner remote. Perubahan lokal terdahulu dipertahankan.

## Bukti pengujian setelah perbaikan

| Pemeriksaan | Hasil | Log lokal |
|---|---|---|
| PostgreSQL17.12 Homebrew —001–020, populated upgrade + regresi | PASS,16 kelompok marker PASS; concurrency dua koneksi dan rollback nyata | `/tmp/pinjam-review019020-after.log` |
| PostgreSQL17.12 —019 mandiri | PASS, core dan race/CAS/rollback | `/tmp/pinjam-review019020-mod14.log` |
| Backend unit |231/231 PASS;0 fail/skip | `/tmp/pinjam-review019020-backend.log` |
| Frontend unit |272/272 PASS,39 files | `/tmp/pinjam-review019020-frontend.log` |
| Typecheck | PASS | `/tmp/pinjam-review019020-typecheck.log` |
| Lint |0 error;6 warning existing pada tests/be6/email-and-outbox.test.ts | `/tmp/pinjam-review019020-lint.log` |
| JS runner syntax + git diff --check | PASS | Perintah lokal |

Reproduksi defect sebelum perbaikan disimpan di `/tmp/pinjam-review019020-before.log` (deadlock) dan `/tmp/pinjam-review019020-actor-before.log` (stale authorization). Kegagalan sementara setup test TRUNCATE diperbaiki dengan memindahkan pemeriksaan setelah deferred trigger INSERT selesai. Fixture QR existing dibuat sebelum expiry dan baru diuji upgrade setelah expiry alami; trigger lama tidak dimatikan. Ini perbaikan test, bukan pelonggaran SQL bisnis.

Runner memakai fresh private mkdtemp cluster, socket Unix privat, TCP disabled, environment PostgreSQL bersih tanpa DATABASE_URL/live credentials, dan stop/cleanup di finally. Bootstrap auth.uid lokal adalah stub. Tidak ada SQL test mutasi di Supabase.

## Risiko residual dan prasyarat penerapan testing

1. **Target remote belum diperiksa pada review ini.** READY lokal tidak membuktikan data/schema/ACL remote tanpa drift. Preflight READ-ONLY terpisah wajib memastikan project `kaflptksvqwcurzacifs`, history001–018 tepat,019/020 belum ada, owner/roles/dependencies sesuai, dan fingerprint baseline terbaru. Jika konflik, STOP tanpa repair otomatis.
2. **DDL lock/timeout dan COMMIT ambiguity.** CREATE OR REPLACE FUNCTION/CREATE TABLE/FK tetap membutuhkan lock; tidak ada jaminan bebas antrean pada database sibuk. Runner penerapan harus memakai ON_ERROR_STOP, timeout SQL/proses yang konsisten, dan membedakan committed/rolled back/unknown. Jangan retry otomatis ketika respons hilang sekitar COMMIT. Jangan menambahkan single-transaction secara membabi buta pada file yang sudah BEGIN/COMMIT.
3. **History harus dicatat bersama schema per file.** Draft tidak menulis ledger Supabase sendiri. Wrapper/CLI yang disetujui nanti harus menjamin pencatatan019 dan020 sesuai keberhasilan masing-masing transaksi; jangan replay001–018. Jika020 gagal, verifikasi019/020 READ-ONLY lalu tentukan tindakan; jangan rollback destruktif otomatis.
4. **Service-role trust.** Fungsi menerima p_actor dari server dan tidak menyamakan p_actor dengan auth.uid end-user karena hanya service_role yang diizinkan mengeksekusi. Kebocoran key/database owner di luar model keamanan ini tidak ditangani dengan SQL ini. Preflight harus memeriksa tidak ada custom EXECUTE grants yang tidak dikenal.
5. **Kopling backend/schema.** UI/backend baru dan schema020 harus dirilis terkoordinasi; old return RPC sebelum020 masih menolak expiry pickup. Tidak ada fallback REST untuk menutupi RPC yang belum terpasang. UAT browser/API gateway/Auth nyata belum dibuktikan oleh cluster lokal.
6. **Batas regresi.** Populated upgrade memakai fixture lokal, bukan salinan data remote. Sequence PostgreSQL dapat memiliki gap setelah rollback; urutan monoton tetap dipertahankan, bukan kontinuitas tanpa gap. Expiry worker diuji sebagai status-predicate SQL, bukan scheduler deployment. Tidak ada email dikirim; yang diuji hanya atomic outbox rows.

Tidak ada perubahan bisnis baru yang memerlukan keputusan. Langkah selanjutnya adalah persetujuan penerapan testing terkontrol dan preflight terbaru, kemudian019→020, verifikasi READ-ONLY, dan UAT API/browser terpisah. Review dan pekerjaan lokal berhenti di sini.
