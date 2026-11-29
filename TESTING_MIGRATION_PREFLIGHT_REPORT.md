# Tahap5A — Preflight dan status pascamigrasi019–024

Tanggal review: **2026-11-29 (Asia/Jakarta)**. Target yang diizinkan: PINJAM_TESTING, project ref **kaflptksvqwcurzacifs**. Baseline kebutuhan: PRD_PINJAM_FINAL.md v2.0.0.

**Status terkini: APPLIED_RUNNER_VERIFIED untuk019–024 pada PINJAM_TESTING.** Output pengguna didukung6 ACK,6 verified checkpoint dan complete PASS_POST_MIGRATION_019_024 yang dibaca lokal. Checksum source/generated batch cocok; tidak ada checkpoint belum selesai. Pemeriksaan READ-ONLY remote ulang khusus versi024 telah disiapkan, **belum dijalankan pada review ini**. Bukti, kriteria dan rencana pengujian berikutnya ada di §13.

Pada review pascamigrasi ini Codex tidak membuka koneksi/query remote, menjalankan ulang migrasi, mengubah database/Auth/config Supabase, source aplikasi, commit/push atau branch. Penerapan dilakukan pengguna; status terbaru dicatat dari output dan checkpoint lokal yang tidak diubah. Bagian preflight/review sebelumnya tetap menjadi catatan historis.

## 1. Sumber bukti dan identitas

- File hasil: `/tmp/pinjam-preflight019024/result-4TJh6OzL`, permission0600,130408byte.
- SHA-256 file hasil: `85256a81b1fa7e8e0155c6efa23db628de5919abae6547e5d9d282faa638120a`.
- Snapshot: **29 November2026 pukul09:57:11.882 WIB**, selesai09:57:13.430 WIB;28 bagian hasil JSON tersedia, termasuk finished marker. Durasi sekitar1.55detik.
- Status collector pengguna: COLLECTED_REVIEW_REQUIRED. Ini bukti pengumpulan, bukan GO atau eksekusi migrasi.
- Runner lokal dikunci ke username `postgres.kaflptksvqwcurzacifs`, port5432/database postgres, client17.12, CA terverifikasi dan verify-full. Host berasal dari parameter Dashboard yang dicocokkan pengguna, bukan ditebak. Source runner diperiksa; tidak membuka koneksi ulang.
- File menunjukkan backend database/user `postgres`, PostgreSQL17.12, READ ONLY on, default_read_only on, REPEATABLE READ, statement_timeout15000ms, lock_timeout3000ms, settings_scope TRANSACTION_LOCAL, timezoneUTC dan bukan recovery/standby. Guard lama PGOPTIONS sudah diperbaiki; hasil ini memenuhi guard efektif yang baru.
- Ref project tidak dipancarkan oleh current_user/current_database. Identitas target didasarkan pada routing username yang tetap, host Dashboard/verify-full yang dijalankan pengguna, dan bukti endpoint REST testing dari tahap sebelumnya; bukan karena hasil postgres|postgres. Label Dashboard PINJAM_TESTING tidak dibaca ulang oleh Codex.

## 2. Baseline001–018 — hasil aktual

| Pemeriksaan | Bukti | Status |
|---|---|---|
| History | Tepat20261126000001–20261126000018, masing-masing satu row; missing=[], unexpected=[]. | PASS |
| Fungsi baseline |29 fungsi tersedia;27 body identik byte-for-byte;2 body cocok setelah hanya full-line comments source dihapus (§3). | PASS body semantics yang diperiksa |
| Signature input dua RPC | Nama/urutan/tipe argumen cocok dengan014; tidak ada overload tambahan untuk kedua nama pada hasil. | PASS input identity |
| Tabel baseline |15/15 ada, owner postgres, RLS ON. | PASS inventory |
| Kolom |187/187 nama, tipe dan nullability cocok dengan model DDL lokal001–018; normalisasi format numeric(12, 2) vs numeric(12,2). | PASS pemeriksaan kolom |
| Constraint |150 tersedia dan seluruhnya validated:83 CHECK,29 FK,17 UNIQUE,15 PK,5 constraint-trigger,1 exclusion. | PASS metadata terarah |
| Index |68 valid dan ready; seluruh35 index bernama eksplisit dalam source001–018 ada. Sisanya backing index PK/UNIQUE/exclusion. | PASS inventory/status |
| Trigger |30/30 nama trigger source ada, seluruh enabled=O; deferred consistency tetap DEFERRABLE INITIALLY DEFERRED. | PASS metadata |
| Policy |13 policy tersedia, role/command/filter sesuai dependency yang ditinjau (§4). | PASS dengan catatan ACL |
| Riwayat penerapan historis | Ledger reconciled/history dan katalog sekarang tidak membuktikan file001–018 pernah dijalankan persis pada suatu waktu historis. | Batas bukti |
| Full signature replacement | Tidak ada dalam collector awal; schema archive backup kemudian menyediakan header fungsi dan default argumen (§9). | PASS dari snapshot backup; G2 tertutup |

Model kolom offline hanya merekonstruksi CREATE TABLE/ADD COLUMN/perubahan NOT NULL dari source; bukan parser SQL umum atau klaim kesamaan seluruh katalog. Semua constraint/index/trigger yang relevan ditinjau dari metadata hasil, tanpa menjalankan operasi bisnis untuk mengujinya.

## 3. Dua RPC berbeda — false positive untuk drift logika

Metode collector adalah SHA-256 atas **pg_proc.prosrc mentah**. Ini tidak mengabaikan komentar; bukan perbandingan pg_get_functiondef dengan header DDL berbeda. Signature/owner/security flags dikumpulkan terpisah dari hash body.

Pembuktian offline: ambil body014, hapus **hanya baris utuh yang berisi komentar --**, lalu hitung SHA-256 lagi. Hash rekonstruksi sama persis dengan hash body live dalam file hasil. Tidak ada normalisasi executable SQL, perubahan whitespace pada baris kode, atau asumsi dari review lama.

| RPC | Baris komentar yang tidak ada live | SHA-256 source tanpa komentar = SHA-256 body live |
|---|---:|---|
| rpc_komting_create_booking |10 baris judul langkah1–10 | `1540be64de79af3d637061f4e7797d4d272ebc72200bc14e1d43b90a6f059859` |
| rpc_komting_cancel_booking |1 baris “Revoke any active QR tokens for this booking” | `9a5facf593b6ec46aa1354d757a958542d5e889911852823634f6eec7b6dccaa` |

Hash source asli masing-masing `0037bbaba62dbbd4a847aac9f4445a97a2a19263546f162d9024b2e3f492244c` dan `2a1e862abe746c9161f603af42c5cfb9c86e5413f90ce2f71e6b3df348e8f7aa`.

Kedua RPC: LANGUAGE plpgsql, VOLATILE, SECURITY DEFINER true, owner postgres, search_path kosong, EXECUTE hanya postgres/service_role; anon/authenticated/PUBLIC tidak diberi EXECUTE. Identity arguments cocok source014 (create11 argumen, cancel4). Source mengharapkan return jsonb; return type/default argumen tidak direkam collector awal. Schema archive yang direview kemudian membuktikan metadata tersebut (§9), tanpa menyimpulkannya dari prosrc.

**Kesimpulan:** terdapat drift tekstual komentar, tetapi tidak ada perubahan logika body, validasi, transaksi, atau keamanan body yang terbukti. Flag exact_source_body_match=false adalah false positive bila dimaknai sebagai drift substantif. Kedua body aman dipertahankan; tidak perlu patch RPC, menjalankan ulang014, repair history atau query full body live. Mismatch komentar ini **bukan blocker migrasi019–024**.

Bukti rekonstruksi: `/tmp/pinjam-preflight019024/review-result-4TJh6OzL.json`. Perbandingan kolom: `/tmp/pinjam-preflight019024/column-comparison.json`. Keduanya artifact analisis lokal privat, bukan hasil query baru.

## 4. Schema, RLS, ACL, extension dan privilege

### Constraint/index/trigger yang relevan

- Unique ACTIVE assignment per canonical class dan per user tersedia/valid. Unique pending application per user juga tersedia. Nama kelas memakai lower(btrim), sama dengan seed024.
- Booking mempunyai unique CONFIRMED per komting serta exclusion GiST atas projector+tstzrange untuk CONFIRMED. Loan mempunyai unique booking_id, ACTIVE per projector/komting, serta composite FK identity ke booking. QR mempunyai unique booking/token_hash/loan dan FK loan+booking yang benar.
- Audit before UPDATE/DELETE dan before TRUNCATE guard aktif. QR insert/lifecycle, immutable loan/inspection, maintenance history serta bump lifecycle_seq aktif. Lima consistency constraint-trigger tetap deferred;019/020 bergantung pada mekanisme tersebut dan tidak menemukan trigger yang disable.
- CHECK status, waktu, representative, evidence, account, assignment end metadata, audit actor/source, idempotency status/response dan expiry tercatat validated. Tidak ada index invalid/not-ready atau constraint NOT VALID pada hasil.
- Tiga kolom lifecycle_seq BIGINT NOT NULL memiliki default hash yang persis cocok dengan `nextval('projector_lifecycle_seq'::regclass)`. Ini membuktikan default dependency yang direkam. Collector awal tidak memproyeksikan ACL/owner sequence; bukti ini kemudian diperoleh dari schema archive (§9).

### RLS dan ACL efektif

- Seluruh15 tabel baseline RLS ON, owner postgres. authenticated hanya SELECT pada tabel operasional yang diberi grant; anon tidak memiliki grant tabel pada15 tabel ini. email_outbox/idempotency_records/qr_tokens/staff_provisioning_operations/loan_fines tidak diberi akses tabel langsung authenticated.
- Policy users membatasi own profile atau ADMIN ACTIVE/STAFF ACTIVE untuk KOMTING; assignment own/ADMIN ACTIVE atau STAFF ACTIVE untuk assignment ACTIVE. Bookings/loans dan inspeksi memeriksa role/status/ownership sesuai dependency. Audit SELECT ADMIN ACTIVE saja.
- loan_fines mempunyai policy role-based termasuk ALL tanpa pemeriksaan active eksplisit, sesuai016, tetapi authenticated **tidak memiliki privilege tabel**, sehingga policy itu tidak membuka akses DML langsung saat snapshot. Jangan menambahkan grant client tanpa review; ini catatan baseline, bukan perubahan yang dilakukan oleh019–024.
- Seluruh RPC baseline yang dikumpulkan memiliki EXECUTE postgres/service_role saja. Tiga helper RLS sengaja memiliki EXECUTE authenticated. Sebagian fungsi trigger INVOKER mempunyai PUBLIC EXECUTE; return type trigger tidak dapat digunakan sebagai RPC SQL biasa, dan fungsi-fungsi tersebut tidak SECURITY DEFINER. Tidak disamakan dengan RPC privileged yang terbuka ke anon.
- service_role BYPASSRLS true, tanpa LOGIN/CREATEROLE/SUPERUSER. Role postgres bukan SUPERUSER tetapi BYPASSRLS true, mempunyai CREATE schema public dan memiliki15 tabel/fungsi terkait. Tidak perlu membuat role atau memperluas grant untuk draft ini berdasarkan metadata yang ada.
- service_role mempunyai grant tabel baseline yang luas; audit hanya SELECT/INSERT untuk row DML tetapi masih memiliki TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, dengan trigger penolak TRUNCATE aktif. Ini inventory hak existing, bukan klaim hardening total service_role. Key tetap trust boundary backend.
- Default ACL owner postgres memberikan ALL tabel/sequence ke service_role dan EXECUTE fungsi ke service_role. Owner supabase_admin mempunyai default grant client yang lebih luas. Runner penerapan harus tetap role postgres yang sudah diperiksa, bukan mengganti owner/role. Draft baru merevoke privilege sebelum grant minimum pada objek baru; tidak mengubah global defaults.

### Extension dan konfigurasi

- pgcrypto1.3 di schema extensions, btree_gist1.7 di public, plpgsql tersedia. Lokasi pgcrypto berbeda dari cluster minimal lokal, tetapi019–024 menggunakan SHA-256/gen_random_uuid built-in PostgreSQL17, bukan digest extensions yang memerlukan search_path public.
- PostgreSQL live17.12 cocok dengan engine regresi lokal. Timezone sesi UTC bukan konflik dengan aturan WIB yang memakai Asia/Jakarta eksplisit dalam SQL bisnis. Tidak ada kebutuhan mengubah timezone remote.
- Visibility pg_read_all_stats tersedia; daftar transaksi/lock tidak disimpulkan dari role yang hanya dapat melihat sebagian sesi.
- Snapshot preflight memakai REPEATABLE READ READ ONLY untuk konsistensi pembacaan. Runner migrasi/RPC mutasi tetap memerlukan READ COMMITTED; jangan memakai transaksi snapshot preflight untuk eksekusi DDL/RPC berikutnya.

## 5. Data existing, fingerprint dan lock

### Data snapshot

| Tabel | Row count |
|---|---:|
| users |70 |
| komting_applications |11 |
| komting_assignments |11:9 ACTIVE,2 INACTIVE |
| bookings |51:2 CONFIRMED,46 FULFILLED,3 CANCELLED |
| loans |46:28 ACTIVE,18 RETURNED |
| projectors |45 |
| qr_tokens |6 |
| return_inspections |18 |
| maintenance_records |4 |
| operating_hours |1 |
| audit_logs |223 |
| email_outbox |143 |
| idempotency_records |16 |
| staff_provisioning_operations |1 ACTIVE |
| loan_fines |2 |

Users terdiri dari1 ADMIN,2 STAFF dan67 KOMTING; total65 ACTIVE/5 INACTIVE. Tidak menyimpulkan distribusi status per role dari dua aggregate terpisah.

- Seed kelas024:22 nama sumber menghasilkan13 canonical names,0 nama NULL/kosong,0 nama melewati batas API120;9 kelompok mempunyai beberapa row. Itu pengelompokan histori/pengajuan yang memang direncanakan, bukan bukti duplicate ACTIVE assignments. Tidak ada konflik seed yang terdeteksi dari aggregate ini.
- STAFF2;0 ACTIVE tanpa mapping Auth;0 teks mapping UUID malformed.023 menambah generation0/cutoffNULL, tidak mengubah role/status/email/nama atau membuat Auth identity. Tidak ada konflik data terhadap kolom/check baru yang terlihat.
- Objek baru019–024 yang diinventarisasi: arrays tables/functions/columns/indexes/triggers semuanya kosong. Tidak ada konflik nama yang terdeteksi pada cakupan inventory. Ini bukan audit semua object type/implicit generated names dalam database.
-15/15 fingerprint juga identik dengan dua hasil READ-ONLY sebelumnya, snapshot29November09:49:29 dan09:50:03 WIB (`result-1N6B8Yxz`, `result-FUmLf109`). Tidak terdeteksi perubahan pada15 tabel selama interval pengumpulan tersebut. Ini bukan bukti backup atau integritas sebelum interval itu.
-15 SHA-256 fingerprint data sudah tersedia dalam file hasil dan snapshot11 assignment memiliki ID/status/ended_at. Sembilan assignment ACTIVE tercatat; **integritas historis terhadap snapshot lama tidak dinyatakan terbukti hanya dari count yang sama**. File ini menjadi baseline baru untuk pembandingan sebelum/sesudah penerapan terkontrol. Snapshot full-record UAT lama yang dirujuk UAT_ADMIN_ASSIGNMENTS_REPORT.md (`/tmp/pinjam-ui-deact-before.json`, `/tmp/pinjam-ui-deact-final.json`) sudah tidak tersedia; klaim historis dalam laporan tersebut tidak diuji ulang dari artifact aslinya pada review ini.
- Belum ada snapshot sesudah migrasi karena migrasi tidak dijalankan. Angka users69 dari sesi historis tidak dipakai untuk menganggap users70 sekarang sebagai kerusakan data. Tidak ada histori assignment/booking/loan yang diubah oleh review ini.
- Tidak dilakukan uji mutasi untuk mengeksekusi deferred consistency/guards pada live. Metadata validated dan aggregate bukan audit setiap relasi transaksi existing, tetapi tidak ada konflik DDL data existing yang terdeteksi untuk019–024 dari bukti tersedia.

### Lock/transaksi

- active_transactions=[] untuk database terkait, dengan hak baca stats yang memadai.
- Prepared transactions0.
- relevant_locks hanya satu AccessShareLock granted milik sesi preflight sendiri pada loans; bukan blocker DDL dari sesi lain. Pengumpulan lock terjadi sebelum fingerprint membaca tabel lainnya.
- Tidak ada lock penghalang yang tercatat **pada snapshot09:57 WIB**, bukan janji target selalu idle. Lakukan check singkat ulang tepat sebelum DDL dan sepakati jendela tanpa writer/job untuk membandingkan fingerprint. Tidak perlu mengulang audit penuh.

## 6. Kesesuaian dengan draft019–024 dan checksum

| Draft | Kebutuhan / bukti live | Penilaian |
|---|---|---|
| 019 | Loan/inspection fields, lifecycle trigger/default, audit/idempotency, owner dan constraints tersedia. Helper/RPC baru tidak bentrok. | Katalog teramati kompatibel; metadata replacement lengkap masih gateG2. |
| 020 | QR/booking/loan/projector, FK/unique/deferred guards, role aktif dan baseline body sesuai; create booking hanya beda komentar. | Tidak perlu memperbaiki RPC lama. Metadata return/default replacement masih gateG2. |
| 021 | Pickup end timestamp, projector/observation dependency dan extension tersedia; objek baru tidak bentrok. | Siap dari inventory teramati; observation baseline harus bertimestamp instalasi, bukan kondisi historis00.00. |
| 022 | Outbox dedup unique, audit dan data booking/loan tersedia; producer baru tidak bentrok. | DDL tidak mengaktifkan scheduler atau menghasilkan reminder sendiri. |
| 023 | users8 kolom baseline, STAFF mapping baik, helper RLS body cocok, role postgres owner, dua kolom/RPC baru belum ada. | Siap dari inventory teramati; gunakan checksum final dan guard sesi backend yang sudah direview. |
| 024 | Seed13 kelas valid; assignment/application constraints ada; management helper023 adalah dependency berurutan; tabel master belum ada. | Tidak ada konflik seed terdeteksi. Periode tetap mandiri, tanpa rollover atau perubahan assignment otomatis. |

SHA-256 dihitung ulang dari file lokal dan cocok dengan review final6/6:

| Versi | SHA-256 |
|---|---|
| 019 | `793500b8c775e4fc84a15fa8a03eb9f2ab7ed1c21f21a76882ad09a3ca8e05df` |
| 020 | `5e8052ff8ea16904de1a8075320c51dfcdab59f56bd56f65d87c828d55962d5a` |
| 021 | `98cdc9491686c1a2d88500f4cea940034e172833da7bd2591a658a647651fb53` |
| 022 | `3e5bd77961021e16724fb76074f7d1af12aa8b00e4813733153bfa05f9d0ba3e` |
| 023 | `ed317b1d91acbfd3ff6c9fb4de6e8bab59651e6f6d8990dd8e94a9c6aff82f34` |
| 024 | `dcf577583c9a6a13e8ffa1b0d99eab63bfac5294a3aa82ece5710a4d9fb7e91b` |

001–024 tidak diubah dalam review ini. Source review SQL_MIGRATION_019_020_REVIEW.md, SQL_MIGRATION_021_REVIEW.md, SQL_MIGRATION_022_REVIEW.md dan SQL_MIGRATION_023_024_REVIEW.md tetap menjadi bukti regresi lokal, bukan pengganti hasil live.

## 7. Backup, pemulihan dan blocker tersisa

Update review backup 29 November 2026: artifact aplikasi+history tersedia, checksum/decoding/cakupan PASS (§9). Recovery point dump dimulai 10:20:19 WIB, selesai 10:20:45 WIB; bukan bukti snapshot tepat pada waktu mulai proses. Restore belum dilakukan: **COVERAGE_REVIEWED / NOT RECOVERY VALIDATED**. Free Plan tidak menyediakan scheduled backup menurut pemeriksaan Dashboard pengguna. Fingerprint bukan pengganti backup.

| ID | Severity / jenis | Bukti konkret | Tindakan minimum sebelum persetujuan penerapan |
|---|---|---|---|
| G1 | CLOSED — scope database aplikasi | Restore ACK dan verification-result pass=true;16 fingerprint,258 definition hashes, history, sequence dan sanity/security sesuai. | Bukti final di §11. Tidak membuktikan Auth/Storage/full-project recovery; jangan cleanup cluster pada review ini. |
| G2 | CLOSED — bukti metadata dilengkapi | Header delapan fungsi dari schema archive sesuai source001–018 setelah normalisasi tipe/cast; owner sequence postgres, service_role GRANT ALL termasuk USAGE. | Tidak perlu query remote tambahan untuk gap metadata ini. Bukti terikat snapshot backup, bukan jaminan tidak ada perubahan sesudahnya. |
| G3 | CLOSED untuk kesiapan runner; gate live tetap wajib saat eksekusi | Runner019–024, atomic ledger, per-version verifier, checkpoint dan timeout lulus14 kelompok regresi PostgreSQL lokal (§12). | Memerlukan persetujuan eksplisit, parameter Dashboard, no-writer window dan fresh preflight/lock PASS sebelum DDL remote. Tidak ada eksekusi remote pada review ini. |
| I1 | INFO — tertutup | Dua raw body hash berbeda. | Sudah terbukti komentar saja melalui hash rekonstruksi; tidak memerlukan mutasi/repair atau query tambahan. |

Tidak ditemukan HIGH/CRITICAL defect SQL atau kebocoran RPC privileged baru dalam hasil yang ditinjau. G1 adalah kekurangan bukti recovery untuk penerapan, bukan temuan bahwa schema testing rusak.

### Gap metadata collector awal — kini ditutup dari archive lokal

Delapan fungsi yang tadinya membutuhkan metadata tambahan telah dibandingkan melalui CREATE FUNCTION dalam archive, tanpa koneksi remote:

1. bump_projector_lifecycle_seq — expected trigger.
2. guard_qr_token_lifecycle — expected trigger.
3. rpc_staff_confirm_return — expected jsonb.
4. rpc_staff_confirm_pickup — expected jsonb.
5. rpc_komting_create_booking — expected jsonb.
6. rpc_komting_cancel_booking — expected jsonb, untuk melengkapi pemeriksaan signature kedua RPC.
7. current_app_user_role — expected text.
8. current_app_user_is_active — expected boolean.

Perbandingan header mencakup nama/urutan/tipe argumen, nilai dan jumlah default serta return type; normalisasi hanya whitespace/case keyword, alias timestamptz dan cast default text/numeric. Seluruhnya cocok source terakhir001–018. CREATE FUNCTION membuktikan jenis fungsi biasa, bukan procedure. Sequence mempunyai owner postgres dan GRANT ALL service_role. Input args/body dan komentar kedua RPC sudah selesai dianalisis; tidak perlu mengulang inventaris remote.

Backup readiness diperiksa melalui bukti Dashboard/backup lokal yang disetujui, bukan membuat backup/Auth export atau restore tanpa izin. Tidak ada query/unduhan/restore tambahan dilakukan pada review ini.

### Rencana pemulihan realistis yang tetap berlaku

- Tetapkan recovery point sebelum migrasi dalam jendela konsisten. Pakai backup platform yang memang tersedia dengan prosedur restore terbukti, atau logical backup aplikasi public+ledger yang disimpan privat/terenkripsi di luar Git dan divalidasi dapat dipulihkan.
- Backup aplikasi tidak otomatis mencakup Auth/byte file Storage. Jangan mengekspor password/hash/token Auth; bila perlu full-project recovery, scope dan kemampuan platform harus disepakati terpisah. Production bukan target restore.
- Sebelum COMMIT: PostgreSQL rollback transaksi gagal. Sesudah COMMIT: forward-fix atau restore yang sudah divalidasi, hanya setelah diagnosis/izin. Jangan DROP/DOWN/reset/replay otomatis untuk membuang masalah.
- Putus respons dekat COMMIT: UNKNOWN sampai history+objek+fingerprint diperiksa READ-ONLY. Exit code bukan bukti rollback.019–N yang sudah committed tidak diulang bila N+1 gagal.
- Terapkan019→024 hanya setelah persetujuan eksplisit. File sudah BEGIN/COMMIT; schema+history per versi harus atomik melalui wrapper yang ditinjau, bukan nested single-transaction otomatis. Total enam migrasi tidak dijanjikan atomik sebagai satu paket.
-023/024 membatasi lock5s/statement60s per statement; runner harus mempunyai anggaran proses yang konsisten dan lebih panjang, tanpa menaikkan batas atau retry otomatis.019–022 juga membutuhkan batas runner yang ditinjau.
- Verifikasi sesudah setiap versi: history tepat, definisi/owner/RLS/ACL yang diharapkan,15 fingerprint tabel lama dan expected additions.023 menambah kolom users, jadi perbandingan data memakai proyeksi kolom baseline sebelum023;021 menambah observation baseline;024 menambah13 catalog entries sesuai snapshot atau hasil fresh preflight, bukan menyunting class_name historis. Periode/authorization/checkpoint baru tetap kosong bila tidak ada operasi bisnis.

## 8. Keputusan kesiapan sebelum penerapan (historis)

**GO_FOR_APPROVAL untuk penerapan terkontrol019–024**, berdasarkan restore rehearsal aplikasi dan runner yang kini lulus pengujian nyata lokal (§12). Tidak ada izin eksekusi yang tersirat. Persetujuan eksplisit pengguna, identitas/TLS testing dan fresh preflight/lock/no-writer gate tetap diwajibkan tepat sebelum setiap penerapan.

Tidak perlu menjalankan ulang014, repair ledger, membuat fixture, mengubah data atau mengulang audit repository. G1 ditutup oleh restore rehearsal, G2 oleh archive dan G3 oleh runner beserta tes lokal. Status GO_FOR_APPROVAL bukan izin menjalankan migrasi. Review berhenti setelah pembaruan laporan ini.

## 9. Review backup lokal sebelum restore — 29 November 2026

**Keputusan: READY_FOR_ISOLATED_RESTORE_REHEARSAL, bukan RECOVERY_VALIDATED dan bukan GO migrasi.** Tidak ada restore, koneksi database lokal/remote, pembuatan database, atau eksekusi migrasi dalam review ini. Satu-satunya file repository yang diubah adalah laporan ini.

### Artifact dan pemeriksaan integritas

- Direktori sumber: `/Users/user/PINJAM-private-backups/kaflptksvqwcurzacifs/pre019-024-20261129T032019Z-wVYyx4bL` (0700). Empat file manifest/archive/checksum/TOC masing-masing 0600. Artifact asli tidak diubah.
- Manifest mengidentifikasi ref testing `kaflptksvqwcurzacifs`, Session Pooler5432, database postgres, username routing testing, TLS verify-full, dan CA SHA-256 yang telah disetujui. Manifest adalah bukti pencatatan proses pengguna; archive sendiri hanya mengidentifikasi database postgres, bukan identitas project secara kriptografis. Tidak membuka koneksi ulang untuk mengklaim bukti tambahan.
- Backup dimulai **29 November 2026 10:20:19 WIB**, selesai **10:20:45 WIB**. pg_dump menggunakan snapshot konsisten internal; detik snapshot database tidak tersimpan sebagai bukti terpisah dalam manifest.
- `app-and-history.dump`: 270950 byte, custom/gzip, dump format1.16-0, source/server dan client PostgreSQL17.12.
- SHA-256 yang dihitung ulang cocok file checksum: `118260f897068c7239bd3feecd35dc4601147f4e7d6770dff6fa0156c0d216e5`.
- `pg_restore --list`: exit0 dan identik dengan `toc.list` tersimpan. Header menyebut 282 TOC entries; 275 merupakan selected entries yang dicetak, bukan 282 objek aplikasi.
- `pg_restore --file=/dev/null` tanpa `--dbname`: exit0, membaca/dekompresi seluruh archive secara offline. Ekstraksi schema-only ke file privat juga exit0. Ini tidak mengeksekusi SQL dan belum membuktikan keberhasilan restore.
- Archive **tidak terenkripsi**. Permission membatasi akses lokal tetapi bukan pengganti enkripsi. Backup memuat PII dan data aplikasi yang sensitif, termasuk material aplikasi yang mungkin masih berlaku; jangan unggah, masukkan Git, atau cetak isinya. Status FileVault/enkripsi volume belum diperiksa.
- Artifact analisis baru berada di `/tmp/pinjam-backup-review/` (0700): `toc.list`, `schema-only.sql`, `archive-summary.json`, `function-metadata-comparison.json` (0600). Tidak membuat salinan data mentah dalam laporan.

### Cakupan aktual archive

| Komponen | Bukti archive | Status |
|---|---|---|
| Schema | public dan supabase_migrations | PASS inventory |
| Tabel dan data | 15 tabel public + schema_migrations; 16 TABLE dan 16 TABLE DATA | PASS inventory + decoding |
| History | 18 row, tepat20261126000001–20261126000018; tidak ada019–024 | PASS isi versi |
| Fungsi | 29 FUNCTION termasuk RPC, helper RLS dan trigger function | PASS inventory |
| Lifecycle sequence | projector_lifecycle_seq, owner postgres; SEQUENCE SET last_value195, is_called=true; GRANT ALL service_role | PASS metadata/state tersimpan |
| Constraint | 34 CONSTRAINT (PK/UNIQUE/exclusion),29 FK;83 CHECK inline pada definisi tabel | PASS inventory; belum diuji penerapan |
| Index dan trigger |35 INDEX terpisah,30 TRIGGER termasuk5 constraint-trigger; backing index dibuat oleh constraint | PASS inventory |
| RLS/policy |15 ROW SECURITY,13 POLICY | PASS inventory |
| ACL |46 ACL,6 DEFAULT ACL, metadata owner | PASS tercakup; eksekusi target belum diuji |
| Extension | Tidak ada EXTENSION entry | Dependency eksternal, harus disediakan |

Jumlah row dihitung melalui pembacaan streaming output data-only offline; yang dicatat hanya agregat, versi history dan state sequence. Tidak ada isi row aplikasi/token yang ditampilkan atau disimpan sebagai output analisis.

| Tabel public | Row archive |
|---|---:|
| users |70 |
| komting_applications |11 |
| komting_assignments |11 |
| bookings |51 |
| loans |46 |
| projectors |45 |
| qr_tokens |6 |
| return_inspections |18 |
| maintenance_records |4 |
| operating_hours |1 |
| audit_logs |223 |
| email_outbox |143 |
| idempotency_records |16 |
| staff_provisioning_operations |1 |
| loan_fines |2 |

Seluruh count cocok dengan preflight09:57 WIB, tetapi kesamaan count **tidak membuktikan fingerprint/isi row tidak berubah** antara dua snapshot. Fingerprint setara setelah restore masih harus diperiksa terhadap snapshot backup; selisih dari snapshot preflight harus dijelaskan, bukan langsung dianggap korupsi archive.

### Metadata pengganti — G2 ditutup tanpa query remote

Delapan header fungsi sesuai source001–018, termasuk nilai default. Return type dua trigger function adalah trigger; pickup/return/create/cancel adalah jsonb; helper role adalah text; helper active adalah boolean. Jumlah default berturut-turut untuk return/pickup/create/cancel:9/3/1/1; empat fungsi tanpa argumen tidak mempunyai default. Owner sequence postgres dan GRANT ALL kepada service_role mencakup USAGE. Bukti ini menutup gap collector awal pada G2, dengan batas snapshot backup.

### Dependency dan risiko restore

1. **Auth tidak dicadangkan.** Schema/fungsi `auth.uid()` dipakai helper dan policy; archive tidak membuatnya. Tidak ada FK `REFERENCES auth.*` dalam schema aplikasi yang diekstrak, tetapi UUID profil tetap bergantung secara semantik pada identitas Auth yang tidak disertakan. Password, identitas, sesi, konfigurasi Auth dan login tidak dapat dipulihkan dari archive ini. Jangan mengisi Auth dengan UUID baru untuk menyamarkan kehilangan identitas.
2. **Role cluster tidak dicadangkan.** ACL/default ACL merujuk postgres, anon, authenticated, service_role, supabase_admin dan owner schema public pg_database_owner. PostgreSQL17 menyediakan pg_database_owner, tetapi role Supabase lainnya perlu bootstrap lokal. Default privileges FOR ROLE supabase_admin dapat gagal bila executor tidak berwenang atas role tersebut; jangan menganggap keberadaan nama role cukup. Jangan menonaktifkan ACL secara global untuk membuat tes tampak lulus.
3. **Extension tidak otomatis terbawa oleh dump selektif schema.** Constraint exclusion booking membutuhkan operator class GiST UUID dari **btree_gist**, yang pada source berada di public. Tanpanya restore constraint/index gagal. pgcrypto di extensions ada pada source tetapi tidak disertakan; schema yang diekstrak tidak memanggil extensions.* dan gen_random_uuid tersedia built-in PG17. plpgsql diperlukan. Extension/platform lain bukan otomatis diperlukan untuk objek aplikasi ini, dan tidak boleh dianggap ikut terpulihkan.
4. **Schema public biasanya sudah ada.** Archive memuat CREATE SCHEMA public; restore naif ke database baru biasa dapat gagal karena duplicate schema. Gunakan TOC kerja yang direview untuk menghilangkan hanya entry CREATE SCHEMA public ketika schema target memang sudah ada; owner/ACL/schema comment tetap ditinjau. Jangan DROP public atau mengabaikan semua error.
5. **Owner/ACL dan managed object berbeda antara lokal dan Supabase.** Rehearsal lokal sebagai superuser dapat menguji kelengkapan ACL, tetapi tidak membuktikan role postgres managed Supabase berwenang menjalankan semuanya. Jangan menggunakan --no-owner/--no-acl tanpa mencatat perubahan mapping dan menguji SECURITY DEFINER owner serta akses efektif sesudahnya.
6. **Storage dan platform tidak tercakup.** Tidak ada schema storage, bucket metadata atau byte file bukti; object key dalam aplikasi tidak memulihkan file. Vault/secret, role global, extension definitions, large objects, publications/subscriptions, SMTP, Auth URL/template/hooks, API keys, Edge Functions, scheduler dan konfigurasi deployment tidak termasuk. Restore DB saja tidak memulihkan layanan tersebut.
7. **Efek samping sesudah restore.** Outbox/idempotency/provisioning/QR ikut dipulihkan. Jangan menghubungkan aplikasi, worker, cron, email consumer atau provider ke target rehearsal; row lama tidak boleh memicu email/operasi live. Retensi backup privat diperlukan karena data dapat mengandung grant/hash yang sensitif.

### Prosedur rehearsal yang disiapkan — belum dijalankan

1. Setelah persetujuan, buat **cluster PostgreSQL17.12 baru yang disposable**, data directory dan Unix socket privat0700, `listen_addresses=''`, tanpa koneksi jaringan dan tanpa menggunakan PGHOST/PGSERVICE/URL remote dari environment. Jangan memakai cluster/database aplikasi yang telah berisi data. Tidak perlu Supabase remote untuk tahap ini.
2. Pilih nama database baru khusus rehearsal dan verifikasi lokasi socket, port, server version, database/user serta data_directory lokal sebelum menulis apa pun. Cegah app/worker mengakses cluster. Jangan menjalankan migrasi001–018 terlebih dahulu; archive sudah berisi schema+data dan pre-apply menyebabkan konflik.
3. Bootstrap dependency lokal yang eksplisit: role Supabase yang dirujuk, schema auth dan fungsi shim auth.uid() berperilaku sesuai claim request, extension btree_gist pada public, serta plpgsql. Shim harus diberi label emulasi lokal, tidak digunakan sebagai bukti integrasi Auth. pgcrypto/extensions dapat disediakan untuk parity bila diperlukan; tidak menyalin credential/token/akun Auth source. Bootstrap bukan tindakan yang dilakukan pada review ini.
4. Simpan salinan TOC privat, review pilihan CREATE SCHEMA public dan keputusan owner/default ACL. Untuk rehearsal fidelitas penuh di cluster disposable, gunakan administrator lokal untuk bootstrap dan restore dengan role/owner yang telah dibuat, termasuk hak default ACL supabase_admin. Tambahkan verifikasi akses menggunakan role aplikasi yang setara. Ini tetap tidak menyamai batas privilege platform Supabase.
5. Jalankan restore tunggal dengan binary17.12, **--exit-on-error --single-transaction --use-list=<TOC-reviewed>**, koneksi Unix socket lokal/database rehearsal yang eksplisit, archive asli sebagai input. Jangan menggunakan --clean, --create, --disable-triggers, parallel jobs atau mengubah session_replication_role. Tidak ada migrasi019–024 pada tahap ini. Contoh ini adalah rancangan opsi, bukan perintah yang telah dijalankan atau izin eksekusi.
6. Perlakukan nonzero exit sebagai kegagalan; error COPY dapat memuat data sensitif, sehingga stderr hanya disimpan privat0600, bukan dipantulkan ke chat/terminal umum. Jika respons COMMIT ambigu, periksa target lokal READ-ONLY sebelum mengambil keputusan; jangan retry otomatis. Bila gagal, pertahankan artifact diagnostik dan siapkan target disposable baru setelah diagnosis; jangan memperbaiki source testing.
7. Sesudah restore, lakukan transaksi READ ONLY: count dan fingerprint seluruh15 tabel pada proyeksi stabil, exact history001–018, row assignment/histori, index valid/constraint validated,30 trigger/deferred settings,13 policy/RLS15 tabel,29 fungsi/signature/security/path/owner/ACL, default ACL dan sequence last_value195/is_called=true. Pastikan tidak ada data baru/audit/outbox akibat pemulihan. Hitung fingerprint langsung dari stream archive atau snapshot pembanding yang dapat direkonstruksi secara offline; count saja tidak cukup. Jangan memanggil nextval hanya untuk verifikasi sequence.
8. Uji otorisasi lokal dengan role anon/authenticated/service_role dan claim sintetis yang terisolasi setelah cakupan tes disetujui; jangan menjalankan DML bisnis atau email untuk memvalidasi backup. Rehearsal lulus hanya bila exit0, tidak ada error tersembunyi, dependency/mapping terdokumentasi, data dan security cocok.
9. Hasil lokal dapat diberi label **APPLICATION_DATABASE_RESTORE_VALIDATED**, bukan full-project recovery. Untuk membuktikan recovery Supabase, perlukan project testing terpisah yang disetujui, peninjauan managed roles/default ACL/extension ownership, integrasi auth.uid/JWT/RLS/PostgREST, pemetaan Auth UUID, serta ketersediaan Storage/config yang tidak ada di archive. Jangan restore ke source testing sebagai percobaan.

PostgreSQL17.12 lokal memadai untuk validasi struktur/data aplikasi, constraints, sequence, fungsi, trigger dan ACL dengan dependency yang dijelaskan. Ia tidak memadai untuk membuktikan login/Auth, Storage file, managed permission atau pemulihan platform Supabase. Pemulihan aplikasi di project source dengan Auth utuh berbeda dari pemulihan penuh ke project baru; prosedur mutasi recovery tetap memerlukan persetujuan tersendiri.

Rujukan: [PostgreSQL17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) menjelaskan mode offline, TOC selection, dan opsi transaksi restore. [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups) membedakan backup database dari byte objek Storage. Bukti scope aktual di atas berasal dari archive lokal, bukan asumsi cakupan backup platform.

## 10. Catatan historis persiapan restore rehearsal lokal — sebelum eksekusi pengguna

**Status saat tahap persiapan: PREPARED_FOR_EXECUTION_APPROVAL; hasil eksekusi pengguna kemudian direview pada §11.** Pada tahap persiapan hanya skrip, baseline offline dan prosedur yang dibuat. Cluster belum diinisialisasi, server belum dijalankan, belum ada koneksi PostgreSQL maupun restore. Migrasi019–024 tetap **NO_GO** sampai restorability dan gate eksekusi ditutup.

### Lokasi dan paket

- Paket privat: `/tmp/pinjam-restore-rehearsal/` (0700), file0600.
- Lokasi cluster yang direncanakan: `/private/tmp/pinjam-restore-rehearsal/cluster/`; data `cluster/data`, Unix socket `cluster/socket` (0700).
- Database baru: `pinjam_restore_rehearsal`. Socket memakai nomor55439; **tidak ada TCP listener**. Tidak menggunakan service Homebrew atau cluster PostgreSQL yang sudah ada.
- `rehearsal.py`: aksi setup/restore/verify/stop/cleanup terpisah. `bootstrap.sql`: dependency lokal. `restore.list`: TOC ditinjau. `baseline.json`: fingerprint dan checksum paket. `prepare_offline.py`: pembuat baseline tanpa koneksi. `test_offline.py`: pengujian mock/static. `README.txt`: prosedur dan batas bukti.
- TOC hanya menghilangkan entry42 CREATE SCHEMA public karena target PostgreSQL baru sudah mempunyai public. ACL/comment dipertahankan; owner public tetap pg_database_owner melalui database owner postgres. Tidak ada tabel/data/fungsi/audit/policy yang dihilangkan.
- Baseline dihitung langsung dari archive checksum yang disetujui, bukan dari count lama saja:16 tabel termasuk history, sequence dan258 hash section objek schema. Tidak menyimpan isi row dalam baseline/laporan.

### Bootstrap dan keselamatan

Setup menolak path cluster yang sudah ada, menginisialisasi PostgreSQL17.12 baru dengan UTF8/localeC, listen_addresses kosong, Unix socket privat, tanpa shared_preload_libraries. TCP pg_hba ditolak. Seluruh environment PG*/URL/password/provider/app dibuang; command memakai binary17.12, socket/database/user lokal eksplisit dan no-password prompt. Tidak membaca .env aplikasi atau kredensial Supabase. TLS remote tidak disentuh; TLS tidak digunakan pada Unix socket.

Role lokal: administrator rehearsal superuser khusus, postgres LOGIN NOSUPERUSER BYPASSRLS CREATEDB CREATEROLE, anon/authenticated NOLOGIN, service_role NOLOGIN BYPASSRLS, supabase_admin NOLOGIN. Role platform dibentuk hanya di cluster baru. Database owner postgres; restore dilakukan administrator lokal agar metadata owner/default ACL dapat dipertahankan persis, termasuk default ACL supabase_admin. Privilege superuser ini tidak membuktikan kemampuan role managed Supabase.

Dependency: btree_gist pada public; plpgsql bawaan cluster; schema auth dan **stub auth.uid()** berdasarkan setting claim sintetis dengan grant terbatas. Tidak membuat auth.users, akun, password, token, sesi atau provider. Stub hanya mendukung evaluasi fungsi/policy aplikasi lokal dan **bukan pemulihan Auth Supabase**. Tidak ada worker, scheduler, email consumer, extension jaringan, atau konfigurasi aplikasi yang dijalankan.

Guard sebelum restore/verifikasi mengecek version170012, data_directory/socket/port/database/user tepat, listen_addresses kosong, inet_client_addr NULL, tidak ada preload dan tidak ada client lain. Package/marker/path/UID/permission diperiksa; archive dan executable file checksum dipin. Trust lokal dibatasi permission socket0700, tetapi proses lain sebagai OS user yang sama tetap trust boundary; aplikasi tidak boleh dikonfigurasi ke socket ini.

### Perintah yang disiapkan — jangan dijalankan sebelum persetujuan

Jalankan satu per satu, berhenti bila ada error:

```sh
python3 /tmp/pinjam-restore-rehearsal/rehearsal.py setup
python3 /tmp/pinjam-restore-rehearsal/rehearsal.py restore
python3 /tmp/pinjam-restore-rehearsal/rehearsal.py verify
```

Restore memakai **--single-transaction --exit-on-error**, archive asli dan reviewed TOC, tanpa --clean/--create/--no-owner/--no-acl/--disable-triggers/parallel restore. Owner, ACL dan default ACL dipertahankan. Flag attempt ditulis secara eksklusif sebelum restore; kegagalan atau status COMMIT ambigu tidak mengizinkan retry. Timeout restore300detik; respons hilang/nonzero bukan bukti rollback. Verifikasi READ-ONLY dapat dipakai untuk diagnosis status ambigu, tanpa menjalankan ulang restore.

Menghentikan hanya postmaster rehearsal, tanpa menghapus data:

```sh
python3 /tmp/pinjam-restore-rehearsal/rehearsal.py stop
```

Cleanup setelah persetujuan dan retensi hasil diagnosis:

```sh
python3 /tmp/pinjam-restore-rehearsal/rehearsal.py cleanup --confirm pinjam-local-only-restore-20261129-118260f89706
```

Cleanup wajib mencocokkan marker identity, UID, path kanonik dan permission; untuk server yang berjalan, cocokkan PID/binary postgres dan argumen -D persis sebelum pg_ctl stop. Hanya subdirektori cluster milik rehearsal yang dihapus dengan rmtree tahan symlink. Source backup, paket skrip, laporan, cluster lain dan Supabase tidak disentuh. Tidak ada perintah rm -rf bebas. Jika identitas proses tidak dapat dibuktikan, cleanup berhenti.

### Kriteria hasil

| Pemeriksaan | PASS yang diwajibkan |
|---|---|
| Isolasi | Seluruh guard lokal lulus; tanpa TCP/client lain/worker |
| Restore | Exit0/acknowledged, diikuti verifier lulus; tidak mengabaikan SQL error |
| Data | Count dan fingerprint seluruh kolom15 tabel aplikasi + history sama dengan archive; termasuk audit/outbox |
| Fingerprint | SHA256 atas gabungan SHA256 setiap baris COPY-text yang diurutkan sebagai binary digest; duplikasi dipertahankan, urutan fisik row tidak memengaruhi hasil |
| History | Tepat001–018; tidak ada019–024 |
| Sequence | last_value195, is_called=true; tidak memakai nextval untuk memeriksa |
| Schema/security |258 hash definition section schema cocok, termasuk fungsi/signature/owner/path/grants/default ACL, constraint, index, trigger, RLS, policy |
| Catalog sanity | Constraint unvalidated0, index invalid/not-ready0, RLS15 tabel, policy13, trigger30, constraint-trigger deferred5 |
| RLS minimum | authenticated tanpa claim mempunyai auth.uid NULL dan tidak melihat row users; tanpa DML/RPC bisnis |

Fingerprint pembanding memakai COPY-text dengan UTC, ISO DateStyle, postgres IntervalStyle, extra_float_digits3 dan bytea hex. Schema comparison mengabaikan hanya blank/comment lines, trailing whitespace dan meta-command restrict; executable statement/body lainnya tetap menjadi input hash. Mismatch harus didiagnosis, bukan dilemahkan agar PASS. Verifier menyimpan hanya boolean/count/digest/nama objek pada verification-result.json0600, dengan setiap query dibungkus BEGIN READ ONLY/ROLLBACK; pg_dump schema-only memakai snapshot read-only native.

Error PostgreSQL/COPY dapat membawa isi row: stderr dan server log ditahan privat0600 dan tidak boleh ditempelkan ke chat atau dicetak otomatis. Archive/cluster tidak terenkripsi oleh skrip. LocaleC lokal tidak membuktikan parity collation platform atau seluruh perilaku Unicode masa depan. /tmp dapat dibersihkan sistem; artifact verifikasi yang disetujui perlu dipertahankan untuk bukti jangka panjang.

### Validasi persiapan dan batas bukti

- Python syntax/compile statis dan13 pengujian offline/mock: PASS. Meliputi environment isolation, socket+READ ONLY, TCP/client guard, multiplicity fingerprint, deteksi perubahan ACL, timeout sanitization, marker/confirmation cleanup, attempt sebelum restore, kegagalan tanpa ACK dan penolakan eksekusi ganda.
- Baseline/TOC dibangun dari archive lokal; tidak mengakses database atau menjalankan SQL. Cluster path tetap belum ada.
- SQL bootstrap, restore, fingerprint lintas archive/database dan verifier **belum diuji di PostgreSQL runtime**. Hasil yang dilaporkan saat ini adalah kesiapan persiapan, bukan PASS restore.
- Jika rehearsal berhasil, status maksimum **APPLICATION_DATABASE_RESTORE_VALIDATED**. Login/identitas Auth, byte Storage, Vault/config, managed permission dan platform Supabase tetap di luar pembuktian. Tidak mengizinkan restore ke source/testing remote, migrasi019–024 atau aktivasi scheduler.

## 11. Review sebelum runner tersedia — 29 November 2026 (historis; diperbarui §12)

**Keputusan saat review sebelum implementasi runner: NO_GO. Gate runner tersebut kemudian ditutup pada §12.** Pengguna melaporkan restore berhasil, dan artifact lokal yang dibaca mendukung hasil tersebut. Tidak menjalankan ulang setup/restore/verifier, koneksi/query remote, cleanup, migrasi atau job. Cluster rehearsal dipertahankan.

### 11.1 Bukti restore aktual

- `/tmp/pinjam-restore-rehearsal/verification-result.json`, permission0600; SHA-256 `139559198451e80405228d92b566f38973686e5d1aa827cb3c396c21794a2ba4`.
- Mtime file **29 November2026 13:44:33.719522 WIB**. Ini metadata file, bukan timestamp database yang ditandatangani atau klaim waktu snapshot remote.
- SETUP_COMPLETE.json tersedia, RESTORE_ACK.json berstatus RESTORE_COMMAND_ACKNOWLEDGED. RESTORE_ATTEMPT.json sengaja tetap ATTEMPTED_STATUS_UNKNOWN sebagai marker eksklusif pencegah retry; status akhir dibuktikan ACK dan hasil verifier, bukan teks marker attempt yang diubah.
- Semua checksum package_files pada baseline dan seluruh entri SHA256SUMS paket asli cocok. Checksum archive asli tetap `118260f897068c7239bd3feecd35dc4601147f4e7d6770dff6fa0156c0d216e5`. Baseline memuat258 section objek schema. Ini review file lokal, bukan eksekusi verifier ulang.

| Kriteria verifier | Hasil artifact | Status |
|---|---|---|
| Data |16/16 tabel termasuk history true, count+fingerprint seluruh kolom sama archive | PASS |
| History |history_exact_001_018=true | PASS |
| Sequence |sequence_state=true (baseline195/is_called=true) | PASS |
| Definisi/security |schema_object_hashes_equal=true; missing/extra/changed kosong | PASS |
| Cakupan definisi |29 function,16 table,34 constraint,29 FK,35 index,30 trigger,15 RLS,13 policy,46 ACL,6 default ACL,2 schema,2 comment,1 sequence | PASS berdasarkan baseline+hash equality |
| Sanity |invalid_constraints=0, invalid_indexes=0 | PASS |
| RLS/policy/trigger |15/13/30; deferred constraint triggers5 | PASS |
| Akses minimum |authenticated_without_claim_denied=true | PASS |
| Hasil keseluruhan |scope APPLICATION_DATABASE_ONLY_STUB_AUTH; pass=true | PASS dalam scope aplikasi |

Hasil **APPLICATION_DATABASE_RESTORE_VALIDATED_NOT_SUPABASE_AUTH_RECOVERY** konsisten dengan implementasi verifier dan artifact. Fingerprint audit/outbox sama membuktikan tidak ada perubahan row pada cakupan restore yang diverifikasi. G1 ditutup untuk pemulihan database aplikasi. Ini tidak membuktikan seluruh kombinasi akses RLS, sesi Auth, atau full Supabase recovery.

### 11.2 Kesiapan SQL dan runner

Enam SHA-256 draft019–024 dihitung ulang secara lokal dan semuanya identik dengan tabel §6/review final, termasuk023/024 yang disetujui. Tidak mengubah SQL. Keenam file mempunyai outer BEGIN/COMMIT dan tidak membutuhkan CREATE INDEX CONCURRENTLY. Review SQL/regresi PostgreSQL sebelumnya tetap bukti kesiapan SQL; tidak mengulang audit.

**Runner penerapan remote019–024 tidak tersedia pada artifact yang ditemukan di repository dan direktori /tmp/pinjam* yang relevan.** Yang tersedia:

- `/tmp/pinjam-preflight019024/run-readonly.zsh`: collector metadata READ-ONLY.
- `/tmp/pinjam-restore-rehearsal/rehearsal.py`: restore cluster lokal, bukan apply remote.
- `supabase/tests/verify-migrations.mjs` dan runner regression lokal: pengujian, bukan deployment.

Tidak mengklaim file di lokasi lain yang belum diberikan pengguna pasti tidak ada. Jika runner lain sudah tersedia, cukup berikan path untuk review terfokus; tidak perlu mengulang SQL audit atau restore.

| Kebutuhan eksekusi | Bukti/kesenjangan | Keputusan |
|---|---|---|
| Urutan019→024 | Urutan dependency jelas; belum ada wrapper yang menegakkannya | OPEN |
| Atomisitas DDL | Outer BEGIN/COMMIT tersedia per file, rollback diuji lokal sebelumnya | SQL PASS |
| History atomik | SQL draft tidak menyisipkan ledger; psql -f langsung hanya menjalankan DDL | BLOCKER operasional |
| Ledger baseline | Archive menunjukkan version TEXT, statements TEXT[], name TEXT; tidak ada kolom checksum | Bentuk tersedia untuk desain wrapper |
| Timeout |023/024 SET LOCAL lock5s/statement60s;019–022 tidak membatasi seluruh DDL lewat SET LOCAL. lock_timeout pada definisi RPC bukan batas penerapan DDL | Wrapper timeout belum direview |
| Stop/COMMIT UNKNOWN | Belum ada state attempt/ACK/checkpoint runner apply, pengujian timeout atau stop sebelum versi berikut | OPEN |
| Verifikasi per versi | Belum ada verifier deployment yang memisahkan proyeksi baseline dan penambahan yang sah | OPEN |

Persyaratan minimum wrapper dirinci di `/tmp/pinjam-migration019024-readiness/EXECUTION_REVIEW.txt`. Rancangan: original checksum tetap dipin; bentuk salinan batch yang ditinjau dengan guard history dan INSERT version/name/statements **sebelum outer COMMIT yang sama**, bukan INSERT terpisah sesudah psql sukses. Simpan approved checksum original dan hash batch di manifest eksekusi privat; jangan menambah kolom checksum ledger. Jangan membungkus file BEGIN/COMMIT dengan --single-transaction otomatis. Rangkaian enam file tidak dijanjikan atomik bersama; versi sebelumnya yang sudah committed dipertahankan jika versi berikut gagal.

Timeout proses harus lebih panjang dari budget transaksi SQL+COMMIT/network yang dipilih dan diuji. Rancangan transaction_timeout PostgreSQL17 dapat dipertimbangkan untuk membatasi total transaksi, tetapi belum menjadi implementasi yang lulus review. Usulan lock5s/statement60s untuk019–022 memerlukan review wrapper; tidak mengubah draft pada tahap ini. Timeout/putus respons dekat COMMIT adalah UNKNOWN sampai diperiksa READ-ONLY; tidak ada auto-retry/resume/down/reset/repair/restore.

### 11.3 Lock check READ-ONLY yang disiapkan, belum dijalankan

Paket `/tmp/pinjam-migration019024-readiness/`0700, file0600:

- `lock-check.sql`: BEGIN READ ONLY, SET LOCAL default_read_only on/statement15s/lock3s, satu SELECT metadata agregat, ROLLBACK.
- `check-locks-readonly.zsh`: manual terminal dengan password prompt psql, target username testing tetap, host Session Pooler dari parameter Dashboard lokal, port5432/database postgres, client17.12, TLS verify-full/CA SHA terverifikasi, environment bersih. Output/error disimpan privat tanpa mencetak query/sesi/kredensial/hostname.
- `review-lock-result.py`: validasi metadata/freshness, tidak terhubung ke database.
- `test_lock_review.py`:8 pengujian offline lulus. zsh -n dan syntax Python lulus; SQL belum dijalankan live.
- `EXECUTION_REVIEW.txt`: persyaratan wrapper dan alur eksekusi/pemulihan.

Perintah manual **hanya sesudah izin query remote**, tepat sebelum jendela migrasi:

```sh
zsh /tmp/pinjam-migration019024-readiness/check-locks-readonly.zsh
```

Gate menuntut history tepat001–018, effective READ ONLY, stats visibility memadai, prepared transactions0, other active/open client transactions0, write/waiting relation locks0 pada public/ledger. Parser menolak snapshot lebih tua60detik atau timestamp masa depan. Connection timeout10s dan query statement_timeout15s; waktu operator memasukkan password bukan budget query.

PASS bernama **LOCK_CHECK_PASS_NOT_MIGRATION_APPROVAL**, bukan GO atau reservasi lock. Transaksi berakhir ROLLBACK; writer dapat mulai setelah pemeriksaan. Operator tetap harus mengonfirmasi no-writer window aplikasi/job. Perlukan gate serupa sesuai expected history setelah tiap versi; checker yang disiapkan ini khusus baseline001–018, jangan menggunakannya tanpa penyesuaian untuk versi berikut.

### 11.4 Risiko residual dan prosedur untuk mencapai GO

1. **Auth/Storage:** archive tidak memulihkan identitas, password/sesi, Storage bytes, Vault atau konfigurasi. Migrasi batch ini tidak boleh menyentuh Auth/Storage/config; pemulihan aplikasi di source dengan Auth utuh berbeda dari pemulihan penuh ke project baru. Local stub tidak membuktikan integrasi login.
2. **Role/platform:** restore superuser lokal membuktikan kecukupan metadata/ACL, bukan kemampuan managed role Supabase. Gunakan role postgres testing yang sudah diperiksa; jangan menjalankan sebagai supabase_admin/service_role atau memperluas privilege untuk mengatasi error. Preflight metadata yang berubah perlu diperiksa lagi dengan izin.
3. **Freshness/backup:** source snapshot terakhir bukan bukti kondisi saat eksekusi. Jika ada perubahan setelah backup10:20 WIB, tetapkan recovery point dan fingerprint terbaru dalam window yang disetujui; jangan diam-diam menganggap backup lama tanpa kehilangan perubahan. Tidak ada query fresh pada review ini.
4. **Perubahan yang diharapkan:**023 menambah kolom users sehingga fingerprint memakai proyeksi kolom lama;021 menambah observation baseline (tanpa memundurkan timestamp);024 men-seed canonical class catalog tanpa menyunting histori. Hitung expected additions dari fresh baseline, bukan menganggap13 kelas/45 projector sebagai konstanta selamanya.
5. **Kegagalan:** sebelum COMMIT yang terbukti gagal, rollback transaksi melindungi versi tersebut. Sesudah COMMIT/UNKNOWN, diagnosis history+schema+fingerprint READ-ONLY sebelum tindakan apa pun. Tidak menjalankan ulang versi committed atau recovery destruktif otomatis.

Urutan minimum selanjutnya: siapkan/review runner apply dan verifier per versi; uji wrapper secara offline dan PostgreSQL lokal untuk ledger atomik/fault/timeout/stop; tetapkan window/fresh baseline/recovery point; kemudian naikkan ke **GO_FOR_APPROVAL** jika seluruh gate lulus. Setelah itu minta persetujuan eksplisit untuk019–024 sebelum koneksi mutasi; jalankan lock check yang diizinkan, apply019, verifikasi, lanjut020 dan seterusnya, STOP pada error pertama. Tidak mengaktifkan scheduler/provider/email.

**Tidak ada perintah migrasi remote yang dinyatakan siap**, karena wrapper penerapan tersebut belum tersedia untuk direview. Tidak memberikan psql -f atau db push sebagai pengganti yang melewati ledger atomik dan checkpoint. Perintah yang siap saat ini hanya lock check READ-ONLY di atas, dan itu pun belum dijalankan atau diizinkan pada review ini. Cluster rehearsal tidak dibersihkan; G3 adalah satu gate operasional tersisa yang perlu penyelesaian terfokus.

## 12. Implementasi runner019–024 dan pengujian PostgreSQL lokal (historis sebelum penerapan)

**Status: GO_FOR_APPROVAL. Belum ada operasi remote yang dijalankan atau diizinkan.** Ini menggantikan NO_GO historis pada §11. Persetujuan pengguna saat tahap ini hanya untuk implementasi dan tes lokal, bukan koneksi/mutasi Supabase. Original SQL019–024 tidak diubah; source aplikasi, Auth/Storage/platform, production, Git dan scheduler tidak diubah.

### Paket dan bukti final

- Runner: `/tmp/pinjam-migrate019024/runner.py`.
- Dokumentasi: `/tmp/pinjam-migrate019024/README.md`.
- Catalog verifier: `catalog.sql`, golden `catalog-18.json` sampai `catalog-24.json`; `archive-baseline.json` dan `data-guards.json` untuk data.
- Tests: `test_local.py` dan `test_offline.py`; bootstrap/TOC restore lokal tersendiri. Paket0700, seluruh file0600. Tidak menyimpan password atau connection URI.
- Manifest `approved-package.json` SHA-256: `505b264c090273ca0c9fd393b0e03bd3f69065ef40e1caad7a264eaaa67ac5d8`. SHA runner: `88811845776138f91601fd8ce7c425350a3626b74c10b8afa76b6fa5aee380c6`.
- Hasil final `local-test-result.json` SHA-256: `0477d34275db5801a09243857e83f9edc595ee72c5841d4964abd1c3ed7078e3`; mtime **29 November2026 14:12:43.348702 WIB**. Mtime merupakan metadata artifact, bukan timestamp transaksi remote.
- Cluster final pengujian: `/private/tmp/pjm019024-6jfsvjn5`, PostgreSQL17.12, socket privat, tanpa TCP. **Sudah dihentikan dan dipertahankan**, tidak dibersihkan. Cluster rehearsal `/private/tmp/pinjam-restore-rehearsal/cluster` dan backup asli tidak dikoneksikan atau diubah.
- Hasil menyatakan protected_original_artifacts_unchanged=true, remote_connections=0 dan tested_file_sha256 sesuai file final runner/catalog/test/bootstrap/TOC/baseline. Checksum backup dan tiga artifact utama rehearsal asli cocok sebelum/sesudah suite.

### Target, preflight dan mekanisme eksekusi

CLI hanya menerima action apply/inspect/lock-check dan token approval yang sesuai. Tidak menerima URL/DB/role/versi arbitrary atau opsi force/skip/resume. Target tetap `postgres.kaflptksvqwcurzacifs`, database postgres, port5432, hostname Session Pooler dari **PINJAM_TEST_SQL_HOST yang dicocokkan operator dengan Dashboard testing**. TLS verify-full, CA terverifikasi/hash tetap, environment bersih, psql17.12 -X/ON_ERROR_STOP. Project dibuktikan oleh routing username testing+hostname Dashboard+TLS, bukan output postgres|postgres. Password dibaca satu kali oleh native psql -W melalui prompt terminal tersembunyi; Python tidak membacanya, tidak mengirimnya melalui stdin SQL, dan tidak menyimpan password/environment URI.

Sebelum DDL, runner memeriksa backend17.12/primary, role postgres NOSUPERUSER+BYPASSRLS, service_role NOLOGIN+BYPASSRLS, pg_read_all_stats, dependency auth.uid/auth.jwt, exact history001–018, catalog018, fingerprint seluruh data archive dan lifecycle sequence. Preflight dihitung ulang dalam invocation, tidak mengandalkan file lama. Jika row berubah sejak recovery point backup, runner berhenti; jangan mengedit baseline agar lulus. Operator perlu menyetujui recovery point/no-writer window dan backup baru jika memang ada perubahan.

Satu koneksi psql persisten dipakai untuk batch. Session advisory lock mencegah dua runner bersamaan. Package checksum dan source checksum diperiksa sebelum tiap versi. Preflight maksimum15menit; setelah schema/data check, lock/history gate READ-ONLY dijalankan tepat sebelum transaksi masing-masing versi. Tidak ada file preflight stale yang dianggap masih valid selamanya.

### Atomisitas dan history

SQL lexical splitter mempertahankan strings, E-strings, quoted identifiers, dollar bodies dan nested comments. Tepat satu outer BEGIN/COMMIT diverifikasi; top-level psql commands, VACUUM/ALTER SYSTEM/database/tablespace serta concurrent index operations ditolak.019–024 mempunyai12/33/27/8/20/24 top-level statement termasuk BEGIN/COMMIT, tanpa perintah non-atomic terdeteksi; seluruh urutan benar-benar dijalankan pada PostgreSQL lokal.

File original tetap dipin byte-for-byte. Runner menyusun envelope dalam memori, mengganti hanya outer BEGIN/COMMIT yang sudah diparse. Isi SQL migrasi tetap utuh. Envelope:

1. BEGIN READ COMMITTED READ WRITE, SET LOCAL lock_timeout5s, statement_timeout60s, transaction_timeout120s.
2. Lock ledger SHARE ROW EXCLUSIVE dan15 tabel aplikasi baseline SHARE dengan urutan tetap; cek exact predecessor history serta fingerprint data di dalam lock sebelum DDL.
3. Jalankan isi file original dan INSERT version/name/statements original ke schema_migrations **sebelum COMMIT yang sama**. Ledger tetap version TEXT/statements TEXT[]/name TEXT; tidak menambah kolom checksum atau mengubah001–018.
4. Cek ulang fingerprint baseline dan lifecycle sequence sebelum COMMIT. Original/generated batch checksum dicatat privat di checkpoint, bukan kolom ledger yang tidak ada.
5. COMMIT; tulis ACK; verifikasi fase terkait; hanya jika seluruhnya PASS lanjut versi berikut.

**Atomik per versi, bukan seluruh enam versi sekaligus.** Tidak menggunakan --single-transaction bertumpuk pada file BEGIN/COMMIT. Jika020 gagal,019 yang sudah committed tetap ada dan021 tidak dijalankan. Statement60s/lock5s berada di dalam total transaction120s; client budget180s menyediakan headroom transport/COMMIT. Password entry pada koneksi awal dibatasi180s sebelum DDL. READ-ONLY query memakai statement15s/lock3s.

Lock SHARE baseline sengaja memblokir DML aplikasi selama tiap transaksi; deadlock/lock timeout mengakibatkan STOP, bukan retry atau kenaikan timeout. No-writer window tetap perlu karena writer/manual DDL dapat mulai di luar transaksi runner. Snapshot lock yang lulus tidak dianggap reservasi lock.

### Verifier per fase dan checkpoint

Verifier READ-ONLY membandingkan golden catalog fase18..24: tabel/kolom/default/owner/ACL/RLS; fungsi termasuk definisi/security/search_path/ACL; constraint/validation/deferral; index/validity; trigger/enabled state; policy; default ACL dan extension btree_gist/plpgsql yang diperlukan. Fungsi/trigger ledger schema ikut diperiksa agar side effect ledger asing tidak diterima diam-diam.

Semua kolom lama15 tabel aplikasi tetap dibandingkan dengan archive, termasuk users setelah023, audit dan outbox.001–018 ledger rows harus tidak berubah; versi baru harus menyimpan nama/SQL yang benar. Lifecycle195/is_called=true tetap. Tambahan yang diperbolehkan:

- 020: late authorization kosong.
- 021: satu physical observation BASELINE per projector, status cocok dan timestamp tidak dipalsukan ke masa lalu; identity sequence sesuai jumlah row. Midnight checks kosong.
- 023: generation seluruh akun0, relogin timestampNULL; kolom lama users tetap identik.
- 024: kelas sesuai canonical legacy names, ACTIVE tanpa invented actor; academic_periods kosong.

Tidak memanggil business RPC, worker, Auth, email atau scheduler. Fingerprint COPY-text peka seluruh nilai/duplikasi dan tidak bergantung urutan fisik; SQL JSON-row guards menambahkan validasi sebelum/sesudah DDL di bawah lock. Golden berasal dari backup018 yang benar-benar direstore, kemudian di-upgrade menggunakan role postgres **non-superuser** pada cluster baru, bukan dari parsing source saja.

State remote-execution dibuat eksklusif sebelum koneksi. attempt-N (OUTCOME_UNKNOWN), ack-N dan verified-N dibuat eksklusif/fsync, lalu complete hanya setelah024 PASS. Attempt yang gagal tidak dihapus; remote-execution yang sudah ada menolak apply kedua, termasuk jika koneksi awal gagal. Hilang respons/timeout/sinyal berarti UNKNOWN, bukan bukti rollback. Tidak ada automatic resume/replay/down/repair/cleanup; inspeksi READ-ONLY dan rencana forward yang disetujui diperlukan.

### Hasil pengujian nyata —14 kelompok PASS

| Kelompok | Bukti |
|---|---|
| Upgrade golden018→024 | Original archive, real PostgreSQL17.12, actual owner postgres non-superuser; schema/history/data setelah tiap versi |
| Engine end-to-end |019–024 committed+verified, checkpoint lengkap, post-verifier seluruh fase PASS |
| Fault setelah INSERT history | Schema/ledger/data019 rollback bersama |
| Versi duplikat |019 committed ditolak saat dicoba ulang; schema tetap019 |
| Statement timeout | Transaksi batal, history tetap018 |
| Transaction timeout | Backend dibatasi; history tetap018 |
| Respons COMMIT hilang sebelum ACK | Server benar-benar sudah commit019, attempt tanpa ACK;020 tidak dicoba, diagnosis READ-ONLY membuktikan019 |
| Schema drift | Ditolak sebelum attempt019 |
| INSERT ledger gagal | Trigger fault pada ledger membatalkan DDL019; catalog/data sebelum dan sesudah sama |
| DDL lock timeout | Writer menahan tabel, timeout tanpa partial apply |
| Fresh lock check | Menolak writer/open transaction; lulus sesudah writer berhenti |
| Drift data di bawah lock | Guard dalam transaksi menolak data yang berubah sebelum DDL |
| Kegagalan020 |019 verified tetap committed;020 rollback; tidak ada attempt021 |
| Client/process timeout | Outcome UNKNOWN, kemudian diagnosis READ-ONLY; tidak retry |

**12/12 tes offline/security PASS tanpa skip**: enam approved SHA, lexical SQL parsing/comment/string/dollar-body, penolakan psql meta-command, environment tanpa kredensial, envelope+ledger placement, lock/data guards, fingerprint multiplicity, checkpoint exclusive, deteksi manifest tamper dan watchdog saat stdin psql terhambat. Python syntax PASS; versi client17.12 juga diperiksa runtime sebelum koneksi. Semua tested hashes sesuai sumber final; original019–024 tetap6/6 SHA yang disetujui. Tes awal sempat terhalang sandbox shared memory; eskalasi proses lokal dipakai hanya untuk cluster disposable. Error helper lokal yang ditemukan selama pengembangan diperbaiki dan suite final di atas lulus; tidak ada kegagalan tersisa yang disembunyikan sebagai PASS.

### Perintah disiapkan — BELUM dijalankan

Setelah izin query READ-ONLY, pemeriksaan lock terpisah:

```sh
python3 /tmp/pinjam-migrate019024/runner.py lock-check --approve READ_ONLY_PINJAM_TESTING
```

Setelah **persetujuan eksplisit menerapkan019–024 ke PINJAM_TESTING**, gunakan hostname Dashboard yang tersedia lokal, lalu:

```sh
python3 /tmp/pinjam-migrate019024/runner.py apply --approve PINJAM_TESTING_019_024
```

CLI tetap meminta konfirmasi target/window/backup dan prompt password PostgreSQL tersembunyi. Runner menjalankan fresh preflight sendiri; approval tidak memaksa lolos guard. Tidak menampilkan host lengkap/password/URI dalam ringkasan.

Untuk diagnosis setelah error/COMMIT UNKNOWN atau verifikasi akhir, hanya setelah izin query:

```sh
python3 /tmp/pinjam-migrate019024/runner.py inspect --approve READ_ONLY_PINJAM_TESTING
```

Inspect menemukan versi contiguous18..24, memverifikasi schema/history/data dan tidak resume/apply. Jika source mulai dipakai UAT kembali, perubahan data legitimate dapat menggagalkan baseline check; endpoint ini untuk window deployment, bukan healthcheck umum sesudah aktivitas pengguna.

### Risiko dan gate live yang tersisa

- Belum ada query remote atau pembuktian fresh state saat ini. Guard runtime harus lulus dan operator harus menghentikan writer/job dalam window yang disetujui. Jika source berubah dari backup, STOP dan siapkan recovery point baru, bukan bypass hash.
- PostgreSQL lokal membuktikan engine/role non-superuser dan SQL wrapper. Platform pooler/latensi/privilege managed Supabase tetap perlu dinilai lewat preflight yang kelak diizinkan; deadline atau permission error harus STOP, tidak diperbaiki otomatis.
- Backup/restore hanya aplikasi; tidak memulihkan identitas/sesi/password Auth, Storage byte, Vault, SMTP/URL/hooks/keys atau konfigurasi platform. Local auth.uid/jwt hanya shim. Source Auth/Storage/config tidak disentuh oleh runner.
- Enam transaksi dapat menghasilkan partial deployment yang sah. Versi committed tidak diulang; setelah diagnosis, partial forward/resume memerlukan rencana dan approval terpisah karena runner sengaja menolak re-entry.
- Data/log lokal tidak terenkripsi oleh skrip. stderr/COPY error mungkin mengandung data; disimpan privat, jangan dicetak/dikirim. /tmp bisa dibersihkan OS; pertahankan artifact yang disetujui sebelum eksekusi. Tidak membersihkan backup atau cluster rehearsal.

Dengan batasan tersebut **GO_FOR_APPROVAL** tepat untuk kesiapan tooling; ini bukan GO eksekusi tanpa izin. Pekerjaan berhenti setelah implementasi/pengujian lokal dan menunggu persetujuan operasi remote.

## 13. Penerapan019–024 dan persiapan verifikasi ulang READ-ONLY

**Status migrasi: APPLIED_RUNNER_VERIFIED. Verifikasi independen remote ulang: NOT RUN / PREPARED.** Pengguna melaporkan VERSION_19 sampai VERSION_24_COMMITTED_AND_VERIFIED. Review lokal menemukan artifact yang konsisten dengan seluruh output tersebut; tidak menggunakan status GO_FOR_APPROVAL historis sebagai status penerapan saat ini.

### 13.1 Bukti penerapan yang diperiksa lokal

- Target pada preflight.json: kaflptksvqwcurzacifs; status PASS; server_time **29 November2026 14:48:45.379525 WIB**.
- Enam attempt19–24 mempunyai original_sha256 yang cocok dengan6 SHA disetujui dan batch_sha256 yang cocok dengan hasil build envelope dari source/data guard saat ini.
- Enam ack19–24 berstatus COMMIT_ACKNOWLEDGED; enam verified19–24 berstatus SCHEMA_HISTORY_DATA_PASS.
- complete.json berstatus **PASS_POST_MIGRATION_019_024**, SHA-256 `cd23cd92929d83e12ac0e72f44c65e18555a359b0fcc543d52e2aa63f97eed74`; mtime akhir **29 November2026 14:49:57.406537 WIB**. Mtime adalah metadata artifact, bukan bukti waktu COMMIT tersendiri.
- Semua JSON checkpoint0600, direktori execution0700; private-errors.log0byte. Tidak ada file yang dihapus/diedit dalam review ini.
- File attempt sengaja tetap OUTCOME_UNKNOWN sebagai record pra-pengiriman; ACK+verified+complete menyelesaikan status tersebut. Bukan enam kegagalan/pending yang perlu diperbaiki atau dijalankan ulang.
- Ringkasan lokal: `/tmp/pinjam-post019024/local-checkpoint-review.json`, SHA-256 `c22b3fd491952c69bba54dd4a3deb6e8cae1250b1cb84a7ad911d90dc1b09538`, menyimpan status dan hash artifact, tanpa credential.
- Runner saat deployment/review memiliki SHA-256 `1ae496afdb23d3eb0274ef102c573ac514300e81a453742d85a028faf7f579f5`. Manifest yang berlaku sudah mencakup perbaikan frontend TLS dan comparator ACL fungsi; SHA pada §12 adalah revisi awal historis, bukan hash runner final saat penerapan ini. Original migrasi/golden tidak diubah oleh kedua perbaikan.

| Pemeriksaan | Bukti saat ini | Status |
|---|---|---|
| Penerapan019–024 |6 output pengguna +6 ACK + complete | APPLIED |
| Verifikasi per versi |6 verified checkpoint + urutan Engine.apply membaca/verifikasi sebelum lanjut | PASS berdasar runner |
| Source/batch checksum |6/6 original dan6/6 generated batch cocok lokal | PASS |
| Checkpoint selesai |6 attempt,6 ACK,6 verified, complete, tidak ada versi asing/unpaired | PASS, unresolved0 |
| History/schema/security/data pada deployment | Direpresentasikan hasil verifier runner tiap versi | PASS berdasar runner, bukan query ulang pada review ini |
| Kondisi remote terkini sesudah deployment | Tidak ada query remote tambahan | NOT TESTED ulang |
| UAT bisnis/API019–024 | Tidak dijalankan dalam review ini | NOT TESTED |

### 13.2 Perintah verifikasi yang disiapkan — tidak dijalankan remote

Paket tambahan `/tmp/pinjam-post019024/`0700/files0600, tidak mengubah runner/manifest/checkpoint asli:

- checkpoints.py: validasi lokal target/status/checkpoint/hash asli dan batch, tanpa koneksi.
- test_offline.py:8 tes PASS (complete, missing ACK/verified/completion, hash berubah, unexpected version, salah target, tidak mengubah input).
- README.md: prosedur dan batas bukti pascamigrasi.

Pemeriksaan checkpoint lokal sudah dijalankan dan hasilnya:

```text
LOCAL_CHECKPOINTS_COMPLETE_019_024
versions_completed=6
unresolved_checkpoints=0
```

Dapat diperiksa ulang secara lokal:

```sh
python3 /tmp/pinjam-post019024/checkpoints.py
```

Setelah persetujuan query READ-ONLY, gunakan hostname Session Pooler yang sudah dicocokkan Dashboard pada PINJAM_TEST_SQL_HOST; password tetap melalui hidden prompt psql:

```sh
python3 /tmp/pinjam-migrate019024/runner.py inspect --approve READ_ONLY_PINJAM_TESTING
```

Hanya output berikut yang diterima sebagai verifikasi ulang post024:

```text
READ_ONLY_SCHEMA_HISTORY_DATA_PASS_THROUGH_24_NO_RESUME
```

Output melalui18–23 tidak cukup walaupun inspect generik mendukung fase tersebut. Tidak menjalankan apply/repair/resume, tidak membuat advisory lock, tidak mengubah history, akun, Storage, scheduler atau email. Identitas testing, TLS verify-full, approved CA/frontend TLS, file checksums tetap diwajibkan. Query memakai BEGIN READ ONLY/ROLLBACK; SET hanya untuk sesi/transaksi psql, bukan perubahan konfigurasi platform.

### 13.3 Kriteria PASS/FAIL pascamigrasi

1. History persis array24 versi001–024: tidak ada missing/extra/duplikat; nama dan original SQL untuk019–024 sesuai file approved. Ledger001–018 tetap identik fingerprint backup.
2. Catalog024 cocok: schema, function signature/definition/owner/SECURITY DEFINER/search_path/ACL, kolom/default, constraint+validation/deferral, index+validity, trigger+enabled, RLS/policy/default ACL dan metadata sequence. Canonicalization hanya urutan tuple ACL fungsi; isi grant dan field lain tetap ketat.
3. Seluruh kolom baseline15 tabel aplikasi, termasuk audit/outbox dan users, tetap sesuai fingerprint backup. Kolom baru023 harus generation0/reloginNULL. Ini pemeriksaan immediate deployment, bukan klaim bahwa aplikasi tidak boleh berubah selamanya.
4. Lifecycle sequence tetap195/is_called=true. Observation identity sequence sesuai row count; seed BASELINE satu per projector, status sama, timestamp tidak lebih lama dari preflight dan tidak masa depan. Class catalog sesuai canonical legacy names dan ACTIVE; tidak ada invented actor. Late authorization, midnight checks dan academic periods tetap kosong tanpa business operations.
5. Checkpoint lokal6 versi lengkap, source/batch hash sesuai, complete tersedia; tidak ada attempt yang belum didukung ACK+verified. Query inspect sendiri tidak memeriksa seluruh file checkpoint, sehingga hasilnya digabung dengan pemeriksaan lokal ini.

PASS berarti **tidak ada anomali dalam cakupan checks tersebut**, bukan seluruh skenario bisnis sudah UAT PASS. Setiap STOP/nonzero/version selain24 menjadi FAIL/PENDING_DIAGNOSIS. Jika aplikasi sudah dipakai sesudah deployment, perubahan fingerprint bisa legitimate; pertahankan bukti dan jelaskan perubahan, jangan mengedit baseline/reset data atau menerapkan ulang migrasi untuk mendapatkan PASS.

### 13.4 Pengujian backend remote berikutnya — rencana, belum dijalankan

Urutan yang direkomendasikan setelah verifikasi ulang024 PASS dan izin pengujian terpisah:

| Tahap | Cakupan | Batas keselamatan |
|---|---|---|
|1. Smoke akses dan baca | Daftar STAFF/kelas/periode ADMIN; GET context koreksi; preview late pickup yang kontraknya READ-ONLY. ADMIN ACTIVE sukses; tanpa sesi/STAFF/KOMTING/akun tidak aktif ditolak sesuai guard | Review session/guard agar request pengujian tidak memicu sinkronisasi akun; setujui sesi dan ID target dahulu. Tidak membuat/mengubah akun |
|2. MOD-14 fixture | Koreksi field allowlist, expected_value conflict, reason, idempotency replay/key conflict, audit before/after, lifecycle invariant, unauthorized role | Memerlukan approval mutasi fixture khusus; jangan memakai loan/booking baseline |
|3. Pickup dan QR fixture | Normal pickup vs ADMIN late pickup, assignment/status/unit/conflict, QR expired hanya pada flow berizin, revoked tetap ditolak, concurrency/double pickup/idempotency, return dengan QR terkait | Alur booking→loan→return dan audit memutasi data; izin fixture lengkap dahulu, baseline tetap utuh |
|4. STAFF dan master catalog | Edit nama, deactivation/reactivation/session invalidation, larangan target ADMIN/role escalation; kelas unik/status/history; periode validasi tanggal/kode tanpa rollover | Hanya akun STAFF/kelas/periode testing terisolasi yang disetujui; tidak membuat akun Auth/invitation atau mengirim email. Jika fixture baru memerlukan Auth provisioning, minta izin terpisah |
|5. Cron negative paths | Secret salah/tidak tersedia, metode/body/query invalid ditolak sebelum worker. Tidak membocorkan secret di log | Persetujuan request HTTP diperlukan; tidak mengaktifkan scheduler atau memanggil job sukses |
|6. Cron positive/batch/dedup | Expiry, midnight NEEDS_ADMIN, pickup30menit, overdue sekali, rollback/idempotency/audit/outbox | Tetap di PostgreSQL lokal atau lingkungan terpisah yang disetujui sampai ada isolasi baseline. Jangan mengeksekusi batch sukses di shared PINJAM_TESTING hanya karena fixture khusus tersedia |

**Alasan batas cron positif:** RPC021/022 memilih seluruh booking/loan eligible berdasarkan status/waktu dan batch limit, bukan fixture ID.022 overdue memeriksa semua ACTIVE loan melewati estimasi; fixture khusus tidak membatasi eligible baseline. Menjalankan worker sukses dapat mengubah baseline atau membuat outbox untuk pengguna lama. Tidak memanggil email consumer atau membuat provider/email nyata pada rencana saat ini; transactional outbox tetap efek mutasi yang memerlukan izin.

**Test harness live existing bukan READ-ONLY:** package.json mempunyai test:be4:live/test:be5:live/test:be6:live. File tersebut menggunakan .insert/.update dan RPC mutasi; tidak dijalankan pada review ini. BE4 misalnya membuat assignment dengan class_name acak TI-tag langsung (tests/be4/live-supabase.test.ts222–225), sedangkan024 mewajibkan master kelas ACTIVE. Suite legacy belum menyediakan fixture master kelas/periode atau cutoff STAFF023 di tiga file yang diperiksa. Review/adaptasi fixture diperlukan sebelum suite live dijalankan; jangan menafsirkan unit/local PASS sebagai bukti suite live pasti kompatibel.

Tidak membuat harness baru untuk pengujian mutasi remote, tidak mengubah source, dan tidak menjalankan command live tests pada tahap persiapan ini. Migrasi sudah diterapkan; **jangan menjalankan apply lagi**. Langkah berikutnya hanya inspect024 setelah izin query, kemudian persetujuan scope/fixture pengujian backend yang konkret.
