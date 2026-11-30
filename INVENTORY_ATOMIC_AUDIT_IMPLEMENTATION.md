# Audit inventaris atomik — draft027

Implementasi pada branch `fix/inventory-audit-atomic`, worktree `/tmp/pinjam-inventory-worktree`, berbasis backend183e70e. Worktree registrasi dan maintenance tidak diubah. Tidak ada akses/mutasi Supabase remote.

## FR-008 dan FR-024

FR-008: ADMIN mengelola inventaris. FR-024: perubahan penting dicatat di audit. Jalur existing melakukan INSERT/UPDATE proyektor lalu insert audit REST terpisah dan mengabaikan hasil audit. Draft027 menggantinya dengan dua RPC:

- `rpc_admin_create_projector(UUID,TEXT,TEXT,TEXT,TEXT,TEXT)`
- `rpc_admin_update_projector(UUID,UUID,JSONB,TEXT)`

Keduanya SECURITY DEFINER, search_path kosong, lock_timeout5s, EXECUTE hanya service_role (selain owner/role administratif PostgreSQL). Tidak ada tabel, policy, grant tabel, perubahan default privilege global, atau DML baseline dalam migrasi. ADMIN ACTIVE diperiksa dari public.users dengan FOR SHARE, bukan parameter role dari browser. HTTP requireAdmin existing dipertahankan dan service menegakkan batas ADMIN ACTIVE yang sama.

Create memasukkan proyektor AVAILABLE/is_active=true dan PROJECTOR_CREATED bersama. Edit mengunci proyektor FOR UPDATE sebelum mengambil nilai before_data, memperbarui hanya field yang dikirim, kemudian memasukkan PROJECTOR_UPDATED. Audit gagal berarti seluruh operasi gagal/rollback; tidak ada fallback REST atau kompensasi yang dapat kehilangan audit. Trigger observasi fisik existing ikut transaksi yang sama. Sequence PostgreSQL dapat memiliki gap setelah rollback; gap bukan row inventaris/observasi yang tertinggal.

## Kontrak tetap

- POST `/api/v1/admin/projectors`: asset_code/name wajib; brand/model opsional nullable.
- PATCH `/api/v1/admin/projectors/{id}`: hanya name/brand/model; minimal satu field.
- asset_code trim maksimal64, name trim maksimal150, brand/model trim dan string kosong menjadi null. SQL memakai helper normalisasi ECMAScript existing019. Validasi HTTP/service dan envelope/DTO tidak berubah.
- Tidak menambahkan expected_value/CAS, Idempotency-Key atau reason. Field sama ditulis bersamaan mengikuti urutan serial row lock; field berbeda tidak saling menimpa. No-op PATCH tetap diterima sebagaimana sebelumnya dan tetap diaudit.
- Physical status, is_active, asset_code pada edit, booking, loan, QR, inspection, maintenance, fine dan outbox tidak diubah oleh PATCH.
- Duplicate asset tetap409 INVALID_REQUEST, missing unit404 PROJECTOR_NOT_FOUND. Kegagalan audit tidak salah diberi label duplicate asset.
- RPC belum tersedia503 TRANSACTION_SERVICE_UNAVAILABLE. Konflik SQL55P03/40P01/40001 menjadi409 TRANSACTION_CONFLICT. Transport, timeout atau respons tidak jelas503 TRANSACTION_OUTCOME_UNKNOWN; jangan retry otomatis. Periksa daftar/detail proyektor dan audit lebih dahulu. Tidak ada klaim exactly-once lintas request karena kontrak inventaris tidak memiliki idempotency key.

## Pengujian lokal

- Unit/adapter: create/edit satu RPC tanpa REST before-read/write; actor server-owned; validasi dan batas role; duplicate/missing; audit failure; missing RPC; konflik; hasil ambigu tanpa retry.
- PostgreSQL nyata: start dari024 berisi histori loan/inspection/maintenance; checksum-terverifikasi025 dan026 diterapkan secara lokal sebelum027. Fingerprint baseline diperiksa sesudah DDL, tanpa rewrite data.
- SQL: create/edit dan audit before/after; kegagalan audit pada create/edit mengembalikan row/observasi; ACL efektif dan pemanggilan sebagai authenticated/service_role; STAFF/KOMTING/ADMIN nonaktif ditolak; edit metadata unit borrowed tidak mengubah transaksi.
- Concurrency: satu asset code menghasilkan satu unit/audit; PATCH field berbeda mempertahankan kedua perubahan dan membentuk rantai audit serial; status ADMIN diperiksa ulang setelah menunggu row lock.
- Fingerprint booking/loan/QR/inspection/maintenance/outbox/idempotency tetap sama setelah seluruh pengujian inventaris.

Runner `npm run test:inventory:sql:local` membuat cluster baru dengan Unix socket privat, tanpa TCP, environment koneksi tersanitasi dan tanpa URL database. Mode `--with-reviewed-dependencies <folder>` hanya memuat salinan025/026 dengan checksum yang sudah ditetapkan; bukan mekanisme migrasi remote. Folder fixture SQL sementara hanya berisi salinan migrasi, bukan kredensial.

## Integrasi dan batas kesiapan

Source create/edit harus dikoordinasikan dengan penerapan027 setelah review/preflight/persetujuan terpisah. Jika source diterapkan sebelum RPC tersedia, respons503 fail-closed disengaja. Tidak mengubah source frontend. Gabungkan perubahan additive pada API_CONTRACT_PINJAM.md, package.json, database.types.ts, dan dua runner baseline secara manual dengan branch025/026; jangan menimpa file penuh. Dua runner baseline dibatasi hingga024 agar tambahan draft tidak mengubah cakupan tes historisnya.

UAT hosted dan perilaku operasional di Supabase belum diuji. Tidak ada email, akun Auth, worker atau scheduler yang dibuat/dijalankan. Tidak ada commit atau push.

## Hasil validasi final

- Backend321/321 PASS pada branch inventaris (baseline313 +8tes baru; tidak memasukkan tes registrasi/maintenance dari worktree lain).
- Suite BE3 inventaris/jam/availability/audit/STAFF59/59 PASS.
- Frontend baseline278/278 PASS; source frontend tidak diubah.
- Typecheck PASS. Lint0error dengan6warning existing pada tes BE6.
- PostgreSQL17.12: baseline populated024→025→026→027 PASS menggunakan checksum025/026 yang sudah direview; fingerprint baseline unchanged.
- SQL create/edit/audit rollback, role/ACL, concurrent duplicate/create/edit, audit chain dan recheck status ADMIN setelah lock wait PASS. Tujuh tabel domain transaksi/outbox/idempotency tetap identik setelah operasi inventaris.
- Migrasi001–024 identik terhadap HEAD; checksum source025/026 dan source proyektor pada kedua worktree lain tidak berubah.
- Pemeriksaan pola kredensial dan whitespace file baru PASS.

SHA-256027: `55510c320c886c730c48a1b6e385c4e2026bfe94e3b874c5e0f045bea591631f`.

File yang dibuat/diubah:

- `INVENTORY_ATOMIC_AUDIT_IMPLEMENTATION.md`
- `supabase/migrations/20261126000027_atomic_inventory_audit.sql`
- `supabase/tests/inventory-atomic-regression.sql`
- `supabase/tests/run-inventory-atomic-local.mjs`
- `tests/be3/inventory-atomic.test.ts`
- `API_CONTRACT_PINJAM.md`
- `package.json`
- `src/lib/projectors/projector-service.ts`
- `src/lib/supabase/database.types.ts`
- `supabase/tests/run-backend-final-local.mjs`
- `supabase/tests/run-return-idempotency-local.mjs`

Status: READY_FOR_REVIEW. Belum ada commit/push, penerapan remote, atau UAT hosted.
