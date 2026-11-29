# Review final SQL migrasi023/024

Tanggal: **2026-11-29 (Asia/Jakarta)**. Baseline kebutuhan: PRD_PINJAM_FINAL.md v2.0.0 dan keputusan master kelas/periode Tahap4C yang disetujui pengguna.

**Keputusan: READY_FOR_TESTING_PREFLIGHT.** Tidak ada temuan HIGH/CRITICAL terbuka pada ruang lingkup review. Ini kesiapan untuk preflight READ-ONLY PINJAM_TESTING, bukan persetujuan menerapkan migrasi atau bukti UAT live.

## 1. Ruang lingkup dan batas bukti

Review hanya draft berikut dan dependensi SQL langsungnya:

- `023` = supabase/migrations/20261126000023_staff_account_management.sql.
- `024` = supabase/migrations/20261126000024_class_academic_period_catalogs.sql.
- Dependency terarah: users/assignment/application constraints002/007; RLS/helpers006/007; service/default ACL011; workflow MOD-13012; provisioning018; correction_trim019; actor/row locking pickup-return020; trigger observasi021; existing audit/idempotency/outbox005/007/022. Tidak dilakukan audit ulang modul lain.

Tidak ada akses Supabase remote, perubahan Auth/deployment, email nyata, aktivasi scheduler, commit/push/merge atau pergantian branch. Semua DDL/DML pengujian hanya pada cluster sementara lokal; bukan database testing/production. Migrasi001–022 **22/22 SHA-256 identik** terhadap snapshot awal review.

## 2. Temuan dan perbaikan

Nomor baris mengacu pada berkas final setelah perbaikan.

| ID | Severity | Temuan awal dan dampak | Perbaikan / referensi final | Bukti hasil |
|---|---|---|---|---|
| R1 | MEDIUM | rpc_staff_session dapat mengembalikan true untuk STAFF ACTIVE generation0 yang belum memiliki mapping Auth bila p_auth NULL. Perbandingan IS DISTINCT FROM menganggap NULL tersimpan dan NULL argumen sama. RPC hanya service_role dan HTTP existing memakai Auth UUID terverifikasi, sehingga ini bukan bukti bypass publik; tetap melanggar invariant identitas. | `023:91`: tolak NULL pada p_user, p_auth, p_generation, p_password_at sebelum lookup; account status/mapping/generation tetap diperiksa ulang di bawah FOR SHARE. | SQL actual: unlinked+NULL Auth, NULL user/generation/password time semuanya false; sesi linked valid tetap bekerja. RESOLVED. |
| R2 | MEDIUM | rpc_admin_manage_staff mengunci target FOR UPDATE sebelum menolak role bukan STAFF. Actor sudah dikunci FOR SHARE; dua ADMIN yang saling menjadi target invalid dapat membentuk siklus lock yang tidak perlu. Tidak memungkinkan edit akun ADMIN, tetapi dapat memicu deadlock/availability error. | `023:51`: predicate role='STAFF' diterapkan pada SELECT sebelum pengambilan target row lock. Target ADMIN/KOMTING tetap NOT_FOUND. | Dua koneksi: ADMIN A memegang lock actor A, ADMIN B memegang actor B; request silang invalid sama-sama ditolak tanpa deadlock. Valid STAFF CAS dan status/session races tetap PASS. RESOLVED. |
| R3 | MEDIUM | DDL023 (ACCESS EXCLUSIVE users) dan024 (SHARE ROW EXCLUSIVE applications/assignments) bergantung pada timeout runner. Bila tidak dikonfigurasi, deployment dapat menunggu lock tanpa batas dan menahan transaksi. | `023:5–6`, `024:4–6`: SET LOCAL lock_timeout='5s' dan statement_timeout='60s' setelah BEGIN. Tidak mengubah default global atau timeout aplikasi setelah COMMIT. | Masing-masing draft ditahan transaksi lokal lain selama6.3detik. DDL gagal karena lock timeout5detik; seluruh fingerprint data dan snapshot schema/function/ACL/trigger tetap sama. RESOLVED. |
| R4 | LOW | Validasi reason status STAFF di SQL belum menolak control characters, sedangkan service HTTP sudah menolaknya. Pemanggilan RPC server langsung dapat menyimpan input yang ditolak kontrak HTTP. | `023:45`: pemeriksaan control characters pada nilai reason mentah, selain trim dan panjang10–1000. | RPC menerima JSON reason berisi newline → INVALID_REQUEST; status/generation tidak berubah. RESOLVED. |
| T1 | Coverage | Runner Tahap4C sebelumnya menambahkan fixture sesudah022 dan memeriksa empat tabel utama. Itu belum cukup untuk membuktikan upgrade019→024 pada data existing atau rollback perubahan helper/ACL. | Runner pengujian diperluas: fixture pada schema018; upgrade019→024;14 fingerprint tabel lama; schema/function/ACL/trigger snapshot; conflict/timeout negative cases; ACL inherited hostile; file regression review baru. | Seluruh pengujian PostgreSQL final PASS. Perbaikan coverage, bukan perubahan aturan bisnis. |

Tidak ada temuan CRITICAL/HIGH yang ditemukan dalam review terfokus ini. Tidak ada perubahan kebijakan kelas/periode atau aturan booking/loan.

## 3. Hasil review keamanan dan perilaku

### 3.1 SECURITY DEFINER, RLS dan privilege

- Empat RPC baru (`rpc_admin_manage_staff`, `rpc_staff_session`, `rpc_admin_catalog`, `rpc_komting_submit_application`) memakai SECURITY DEFINER, search_path kosong dan lock_timeout5s. Fungsi menggunakan referensi tabel public eksplisit dan identifier statis; tidak membangun dynamic SQL dari input pengguna.
- EXECUTE dicabut dari PUBLIC/anon/authenticated/service_role terlebih dahulu, kemudian diberikan hanya kepada service_role. Helper internal tidak dapat dieksekusi langsung oleh ketiga role aplikasi. Existing current_app_user_role/current_app_user_is_active mempertahankan EXECUTE authenticated/service_role dan tidak membuka anon.
- Owner fungsi pada pengujian adalah superuser cluster privat yang dipercaya, bukan role aplikasi. Owner/role flags aktual testing belum dibaca; ini wajib diverifikasi pada preflight.
- classes dan academic_periods: RLS ON, tanpa policy client; anon/authenticated tanpa akses tabel langsung. service_role hanya SELECT, tanpa INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER. Mutasi melalui RPC owner. Test sengaja memberi default privilege tabel/fungsi yang luas **hanya di cluster lokal**, lalu membuktikan REVOKE draft menghapus seluruh privilege yang tidak diperlukan. Draft tidak mengubah default privileges global.
- management_begin memverifikasi ADMIN ACTIVE dari public.users FOR SHARE; actor bukan metadata request/JWT yang dapat diubah client. Target STAFF saja, field allowlist ketat. Katalog juga melalui helper ADMIN yang sama.
- rpc_komting_submit_application merupakan pengecualian sesuai fungsi domain: actor KOMTING ACTIVE, bukan ADMIN; tetap hanya dapat dipanggil service_role melalui backend yang memverifikasi sesi.

### 3.2 STAFF, deaktivasi dan reaktivasi

- Rename hanya nama dengan expected_value; role/email/password/Auth UUID tidak berubah. Status hanya ACTIVE↔INACTIVE, sehingga PENDING_VERIFICATION/REJECTED tidak dapat melewati initial onboarding018.
- Setiap transisi menaikkan generation dan menetapkan cutoff password login pada detik berikutnya menggunakan clock_timestamp sesudah target row lock. Test antrean lock membuktikan cutoff bukan transaction_timestamp lama.
- Sesi lama ditolak sesudah reaktivasi bila AMR password.timestamp belum mencapai cutoff, meskipun iat JWT baru karena refresh. Missing/malformed/future claims fail closed. SDK getClaims/sub matching berada pada backend existing; tidak diubah dalam review ini.
- Actual SET ROLE authenticated membuktikan STAFF nonaktif tidak dapat membaca projectors/bookings/loans operasional, JWT lama tetap ditolak setelah reaktivasi, dan password authentication baru mengembalikan akses. STAFF legacy generation0 tetap kompatibel sebelum transisi status.
- Akses membaca profil sendiri untuk mengetahui status tidak dihapus. Ini pencabutan otorisasi PINJAM, bukan ban/penghapusan identitas Supabase Auth atau pemutusan semua koneksi Auth. Data yang sudah diberikan dan request dengan snapshot sebelum commit tidak dapat ditarik kembali.
- Operasi provisioning yang sudah ACTIVE tetap merupakan histori onboarding;023 tidak mengubahnya. Test memakai operasi ACTIVE existing pada schema018 dan memverifikasi fingerprint tetap sama sepanjang upgrade.

### 3.3 Kelas dan periode

- Nama kelas unik menurut lower(btrim(name)), sesuai canonical assignment existing. Seed mengelompokkan variasi casing/spasi dan hanya mengisi **tabel katalog baru**. class_name historis tidak diubah; creator nullable hanya untuk hasil seed.
- Nama/status dikelola ADMIN dengan CAS expected_updated_at. Rename identitas kanonik yang sudah dipakai histori ditolak; kapitalisasi identitas sama tidak memutus relasi. Penonaktifan dengan assignment aktif/pengajuan pending ditolak CLASS_IN_USE.
- Trigger class ACTIVE mengambil FOR SHARE; update katalog mengambil FOR UPDATE. Dua urutan penonaktifan vs pengajuan diuji. Jika penonaktifan menang, pengajuan ditolak; jika pengajuan menang, penonaktifan ditolak. Tidak ada cascade atau penghapusan assignment.
- Periode memakai code unik/stabil, label, tanggal ISO yang valid dan ends_on>=starts_on, serta status. Invalid calendar date ditolak PostgreSQL. Multiple ACTIVE dan rentang overlap tidak dilarang karena tidak ada keputusan periode aktif tunggal. Tidak ada FK wajib kelas↔periode, rollover, atau perubahan appointment/booking/loan saat periode berubah.

### 3.4 Pengajuan, audit, outbox dan idempotency

- rpc_komting_submit_application mengunci user, memeriksa role/status/pending/assignment, lalu kelas ACTIVE; klasifikasi NEW/REPLACEMENT dihitung server SQL. Recipient dari users.email, bukan input client. Path foto harus berada pada prefix milik user.
- Pengajuan, audit KOMTING_APPLICATION_SUBMITTED, dan outbox satu transaksi. Fault pada outbox membatalkan pengajuan beserta audit. Template/consumer existing digunakan; tidak ada provider/sistem email paralel.
- Dua pengajuan bersamaan dari user sama menghasilkan satu application/audit/event. Duplicate pending409 sesuai kontrak existing; tidak ditambahkan Idempotency-Key baru untuk endpoint multipart. Dedup key outbox terikat UUID pengajuan.
- Mutasi management menggunakan advisory key lock + cache lock + actor/target lock. Payload mismatch/expired ditolak; replay identik mengembalikan respons historis yang sama. Cache expiry diperiksa dengan clock_timestamp **sesudah** antrean advisory lock, dibuktikan dua koneksi.
- Audit before/after dan idempotency record commit/rollback bersama mutasi. Trigger append-only lama tidak diubah. Fault pada audit atau final cache membatalkan seluruh perubahan. READ COMMITTED diwajibkan pada RPC mutasi; REPEATABLE READ/SERIALIZABLE ditolak tanpa efek bisnis.
- Jalur lock yang diuji tidak menghasilkan deadlock setelah R2 diperbaiki. Ini bukan jaminan terhadap semua transaksi manual multi-RPC atau maintenance yang memakai urutan lock lain; lock timeout/error aman dan diagnosis tetap diperlukan, tanpa retry mutasi otomatis.

## 4. Bukti PostgreSQL lokal dan data existing

Perintah: `npm run test:backend-final:sql:local`.

Engine final: **PostgreSQL17.12 (Homebrew)**. Cluster fresh dari mkdtemp; Unix socket privat, TCP nonaktif; environment koneksi tidak diwariskan; runner tidak menerima DATABASE_URL/argumen DB. auth.uid/auth.jwt lokal adalah shim synthetic claims, bukan pemanggilan Auth remote. Cluster dihentikan/dihapus pada akhir tes.

Prosedur upgrade yang diuji:

1. Terapkan001–018 hanya di cluster sementara.
2. Isi fixture valid: ADMIN/STAFF/KOMTING; assignment aktif/nonaktif dan variasi nama kelas; aplikasi ditolak beserta metadata review; dua booking FULFILLED, loan ACTIVE/RETURNED, inspeksi/maintenance selesai, QR bekas return, audit/outbox/cache lama, operasi provisioning ACTIVE.
3. Ambil14 fingerprint JSON deterministik tabel existing: users, komting_applications, komting_assignments, bookings, loans, projectors, qr_tokens, return_inspections, maintenance_records, audit_logs, email_outbox, idempotency_records, staff_provisioning_operations, loan_fines. Fingerprint data menggunakan MD5 untuk regresi lokal; checksum file di §6 menggunakan SHA-256.
4. Terapkan019→020→021→022→023→024 berurutan. Untuk setiap versi, fault injection sebelum COMMIT pada **salinan SQL di memori** membuktikan rollback schema/function/ACL/trigger/data; file001–022 tidak diedit. Sesudah penerapan aktual lokal tiap versi,14 fingerprint lama tetap sama.
5. Pada023/024, uji lock DDL timeout dan objek bentrok. Konflik kolom users atau tabel classes menghasilkan error tanpa partial schema/data change. Cleanup sentinel hanya di cluster disposable; tidak ada prosedur repair otomatis remote.
6. Jalankan regression core dan review: ACL/RLS/status/initial onboarding/MOD13 approval/kelas/periode; rollback audit/cache/outbox; real concurrency/idempotency/CAS/invalid ADMIN targets; waktu setelah lock dan isolasi transaksi.

Kolom generation/cutoff baru dikecualikan dari fingerprint users lama, karena penambahan schema itu memang tujuan023. Semua nama/email/role/status/updated_at lama tetap sama saat upgrade. Seed024 hanya menambah kelas baru; academic_periods belum berisi periode setelah DDL. Observasi baru021 sesuai migrasi tersebut bukan perubahan record lama. Ini bukan bukti integritas baseline remote atau sembilan assignment live.

Fixture tambahan pada run awal sempat ditolak constraint metadata penutupan/review historis existing; fixture kemudian dilengkapi ended_by/end_reason dan waktu review valid. Itu kesalahan setup tes lokal, bukan pelonggaran constraint atau perubahan migrasi lama. Run final berikutnya selesai PASS.

## 5. Hasil validasi akhir

| Pemeriksaan | Hasil aktual |
|---|---|
| PostgreSQL lokal upgrade019–024 dan seluruh core/review/concurrency | PASS, termasuk kedua DDL timeout, conflict rollback,14 fingerprint, invalid ADMIN target race, cutoff dan expiry setelah lock. |
| Backend unit regression | **290/290 PASS**. |
| Frontend regression | **278/278 PASS**,40 file. |
| TypeScript | PASS, tsc --noEmit. |
| Lint repository |0 error;6 warning lama pada tests/be6/email-and-outbox.test.ts. |
| Lint runner yang diperbarui | PASS,0 error/warning. |
| Syntax runner | node --check PASS. |
| git diff --check | PASS. |
| Snapshot migrasi001–022 |22/22 SHA-256 tidak berubah sejak awal review. |
| Supabase testing/production/Auth/provider/scheduler | NOT TESTED; tidak diakses/dijalankan. |

File berubah pada review ini: draft023, draft024, supabase/tests/run-backend-final-local.mjs, file baru supabase/tests/staff-catalog-review-regression.sql, dan laporan ini. Tidak ada source aplikasi/API contract atau migrasi001–022 yang diubah pada review ini.

## 6. Checksum final yang harus digunakan

Algoritme SHA-256 atas byte file setelah seluruh perbaikan:

| File | SHA-256 final |
|---|---|
| 20261126000023_staff_account_management.sql | `ed317b1d91acbfd3ff6c9fb4de6e8bab59651e6f6d8990dd8e94a9c6aff82f34` |
| 20261126000024_class_academic_period_catalogs.sql | `dcf577583c9a6a13e8ffa1b0d99eab63bfac5294a3aa82ece5710a4d9fb7e91b` |

Checksum pada BACKEND_FINAL_GAP_CLOSURE_REPORT.md sebelumnya merupakan snapshot implementasi sebelum review dan **digantikan checksum final di atas** untuk preflight/persiapan eksekusi. Laporan lama tidak ditulis ulang pada review ini.

## 7. Risiko tersisa dan prasyarat testing

1. Preflight remote belum dijalankan. Verifikasi target kaflptksvqwcurzacifs, TLS verify-full, history/dependensi, checksum final, objek/kolom konflik, owner fungsi, role service_role/BYPASSRLS, default/schema ACL dan fingerprint baseline sebelum meminta penerapan. Jangan menyimpulkan schema live identik hanya dari cluster lokal.
2.023 membutuhkan ACCESS EXCLUSIVE users;024 menahan SHARE ROW EXCLUSIVE applications/assignments saat seed dan pemasangan guard, serta lock dependency FK/trigger. Gunakan jendela beban rendah. lock_timeout5s/statement_timeout60s membatasi setiap statement, bukan total durasi seluruh file. Besar data/latensi/konkurensi remote belum diuji; jika batas terlewati, STOP dan kaji ulang, jangan menaikkan timeout atau retry otomatis.
3. Runner penerapan terpisah harus memakai READ COMMITTED, ON_ERROR_STOP, timeout proses konsisten lebih panjang dari anggaran SQL+COMMIT, dan pencatatan history atomik per migrasi. File sudah BEGIN/COMMIT; jangan menambah single-transaction/nested wrapper secara otomatis. Rangkaian019–024 tidak dijanjikan atomik sebagai satu paket; kegagalan versi berikut tidak membatalkan versi sebelumnya yang sudah committed.
4. Hilang respons dekat COMMIT berarti status UNKNOWN sampai diverifikasi READ-ONLY. Jangan menerapkan ulang, repair history, rollback destruktif, reset atau seed otomatis. Konflik objek diuji fail-closed; tidak ada IF NOT EXISTS yang diam-diam menerima schema asing.
5. AMR password.timestamp riil pada versi Auth PINJAM_TESTING, fresh login, old-session refresh denial, dan sinkronisasi waktu Auth/DB tetap perlu UAT yang disetujui. Synthetic JWT SQL/unit test tidak membuktikan penerbitan/verifikasi kriptografis token Auth live. Cutoff detik berikutnya dapat memerlukan retry login setelah satu detik; ini menutup ambiguity precision timestamp.
6. STAFF INACTIVE masih dapat dikenali Supabase Auth; yang ditolak adalah otorisasi API/RLS operasional. Tidak ada ban/reset/revoke Auth. Backend deployment harus memuat gate sesi023 yang sudah ada, bukan menerapkan SQL lalu memakai frontend/server lama tanpa pemeriksaan klaim.
7. Katalog memakai collation/lower/btrim database. Nama historis direpresentasikan tanpa rewrite; preflight harus memeriksa schema/collation aktual dan data yang tidak bisa direpresentasikan bila ditemukan. Periode bukan policy semester aktif; tidak ada rollover otomatis.
8. Deduplikasi menjamin satu event per pengajuan pada jalur yang diuji, bukan exactly-once email provider. SMTP/email, scheduler, UI management baru, cleanup file orphan sesudah hasil transaksi ambigu dan UAT fixture tetap pekerjaan terpisah. Tidak ada konfigurasi diaktifkan oleh review ini.

**READY_FOR_TESTING_PREFLIGHT**: review dan pengujian lokal selesai. Langkah selanjutnya hanya preflight READ-ONLY dengan checksum final; penerapan/mutasi testing memerlukan persetujuan terpisah.
