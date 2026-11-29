# BACKEND COMPLETION PLAN — PINJAM

Tanggal: 28 November 2026 (Asia/Jakarta). Status: **READY_FOR_APPROVAL**.
Target pengembangan/validasi berikutnya: **PINJAM_TESTING**, project ref `kaflptksvqwcurzacifs`.
Dokumen ini merupakan **proposal kontrak**, bukan persetujuan implementasi, migrasi, perubahan data, atau deployment. Production tidak termasuk ruang lingkup. Pada fase ini hanya dokumen ini dibuat.

## 1. Dasar dan batas pemeriksaan

Pemeriksaan terfokus pada MOD-14 dan PRD §7.8.5. Tidak dilakukan audit ulang seluruh repository atau query live.

| Sumber | Bukti relevan |
|---|---|
| `PRD_PINJAM_FINAL.md` §5.3, §7.15, FR-028, acceptance criteria §17 | Koreksi ADMIN, alasan wajib, before/after, audit lama tetap ada, konsistensi booking/loan/unit. |
| PRD §7.8.5, §7.10–7.12, §22 | Pickup lewat toleransi memerlukan otorisasi ADMIN tercatat; QR sama untuk pickup/return; scan tidak mengonfirmasi; return aktual mengakhiri loan. |
| `API_CONTRACT_PINJAM.md` §13.3 | POST corrections baru kerangka, belum menentukan entitas/allowlist. |
| API §16, §21, §23 butir8 | Idempotency, locking dan transaksi atomik wajib; allowlist belum disepakati. §20 saat ini adalah aturan integrasi frontend, bukan daftar open decision. |
| `src/app/admin/corrections/page.tsx`; `src/services/contracts.ts`; `src/services/api/api-services.ts`; `src/services/mock/mock-services.ts` | Placeholder ADMIN dan service signature tersedia; mock success tanpa mutasi; route/service/RPC koreksi belum tersedia. |
| Migrasi004 | `loans`: ACTIVE/RETURNED, nama perwakilan pickup/return; `return_inspections`: note dan hasil inspeksi; FK/unique constraints. Tidak ada tabel transaksi generik. |
| Migrasi005,008–010 | Audit append-only, idempotency_records, FK immutable, deferred cross-table consistency, QR lifecycle guards dan causal lifecycle_seq. |
| Migrasi014–015; `src/lib/loans/loan-service.ts` | Pickup normal atomik tersedia melalui RPC; tidak ada otorisasi terlambat. Service memiliki fallback beberapa request DML ketika RPC tidak ditemukan. |
| `src/lib/bookings/booking-service.ts` sekitar753–775; `src/lib/qr/qr-service.ts`; migrasi010,016 | QR dibuat dengan expiry akhir pickup window; validasi scan, trigger dan return RPC menolak expired QR. |
| `src/lib/idempotency/idempotency-service.ts` | Key boleh absen; response cache disimpan setelah execute terpisah dari transaksi bisnis. Tidak cukup sebagai satu-satunya jaminan untuk dua endpoint baru. |
| `UAT_DEFECT_LOG_PINJAM.md` GAP01/03/04/05 | Bukti historis backlog; status yang sudah superseded oleh implementasi baru tidak diperlakukan sebagai gap baru. |

Legenda seluruh dokumen:
- **WAJIB PRD/KONTRAK**: aturan sudah ditetapkan; tidak menunggu keputusan bisnis ulang.
- **TERSEDIA**: ada pada source/schema, bukan klaim telah diuji live di fase ini.
- **USULAN Dn**: keputusan baru yang memerlukan persetujuan pengguna.

## 2. Keputusan yang diminta

| ID | Proposal yang dipilih | Alasan dan batas |
|---|---|---|
| D1 | `transaction_id` adalah `public.loans.id` (UUID), bukan booking ID atau ID audit. | Satu akar transaksi untuk koreksi pickup dan inspeksi return; tanpa membuat tabel transaksi generik. |
| D2 | Koreksi hanya tiga field: `representative_name`, `return_representative_name`, `return_inspections.note`, dengan matriks status di §3. | Menutup FR-028 untuk kesalahan administratif tanpa mengedit lifecycle/hasil inspeksi. Pickup note belum punya kolom persisten dan tidak dimasukkan. |
| D3 | Satu field per request, alasan10–1000 karakter setelah trim, nama1–255 karakter, note maksimum2000 atau null; `expected_value` wajib. | Batas numerik dan optimistic comparison ini baru diusulkan, bukan kutipan PRD. |
| D4 | Pickup terlambat melalui satu POST ADMIN yang sekaligus mengotorisasi dan mengonfirmasi serah-terima aktual. | Tidak ada grant untuk STAFF, link/token otorisasi, atau approval yang dapat ditunda. ADMIN memang memiliki hak pickup menurut PRD. |
| D5 | Hanya booking hari ini, lewat akhir toleransi tetapi sebelum estimated_return_at dan tutup layanan; CONFIRMED atau EXPIRED, unit AVAILABLE, komting masih eligible. | Batas pengecualian konservatif; tidak mengubah estimasi atau jadwal asli. CANCELLED selalu ditolak. |
| D6 | Simpan satu bukti `late_pickup_authorizations` per booking, terikat QR dan loan; hanya berlaku dalam transaksi penerbit yang langsung mengonsumsinya. | Bukan grant publik yang menunggu konsumsi. Catatan ini diperlukan agar SQL guard dapat membuktikan pengecualian expired QR secara spesifik. |
| D7 | Expired QR boleh dikonsumsi untuk pickup hanya lewat D6; RETURN boleh memakai QR yang sama setelah expiry jika terikat loan ACTIVE, belum return, tidak revoked. | Dibutuhkan karena QR saat ini expired di akhir pickup window; mencegah alur baru berhasil pickup tetapi gagal return. Ini perubahan semantik yang perlu persetujuan eksplisit. Revoked/mismatched QR tetap ditolak. |
| D8 | Tambah GET context koreksi dan perluas preview QR ADMIN dengan eligibility late pickup; cache idempotency sukses24jam, key yang kedaluwarsa tidak dipakai ulang otomatis. | Menyediakan data integrasi frontend, menjaga retry aman dan membedakan preview dari konfirmasi. |

Persetujuan D2 berarti cakupan koreksi versi pertama memang terbatas pada metadata administratif. Koreksi kesalahan hasil inspeksi, identitas peminjam/unit, atau pembatalan pickup yang telanjur tercatat memerlukan use case tersendiri; tidak dinyatakan selesai oleh versi ini.

## 3. MOD-14 — kontrak yang diusulkan

### 3.1 Entitas dan allowlist

Endpoint tetap mengikuti kerangka kontrak:
`POST /api/v1/admin/transactions/{transaction_id}/corrections`.

**WAJIB:** requireAdmin, akun ADMIN ACTIVE, server-derived actor; SQL memeriksa role/status kembali. Tidak menerima actor/role dari body.

| Field API persis | Kolom aktual | Status/ketentuan | Nilai baru |
|---|---|---|---|
| `representative_name` | `loans.representative_name` | Loan ACTIVE atau RETURNED; `pickup_received_by=REPRESENTATIVE`. | String nonempty setelah trim, maksimum255. |
| `return_representative_name` | `loans.return_representative_name` | Loan RETURNED; `return_received_by=REPRESENTATIVE`. | String nonempty setelah trim, maksimum255. |
| `return_inspections.note` | `return_inspections.note` pada loan tersebut | Loan RETURNED dan tepat satu inspection ada. | String setelah trim maksimum2000, kosong dinormalisasi null; null eksplisit boleh menghapus catatan dengan alasan/audit. |

Tidak mengubah received_by dari KOMTING ke REPRESENTATIVE. Jika received_by=KOMTING, nama perwakilan tidak eligible. `return_inspections.note` merupakan pemetaan allowlist server, bukan path JSON/dynamic SQL dari caller.

Field di luar tiga field tersebut **ditolak**, termasuk:
- Semua PK/FK: id, booking_id, loan_id, komting_id, projector_id dan actor/processor IDs.
- Status booking/loan/unit, physical_status, is_active, received_by, return_received_by.
- booking_date/start_time/start_at/estimated_return_at, pickup windows dan operating_hours_snapshot.
- picked_up_at/returned_at/inspected_at, created_at/updated_at/lifecycle_seq.
- Hasil inspeksi, unit_disposition, bukti foto/storage key, QR identity/hash/expiry/consumption/revocation, fine/payment dan maintenance.
- Audit lama dan idempotency records; tidak ada delete endpoint.
- `note` tanpa qualifier, `pickup_note`, `return_condition_note`: tidak merupakan allowlist aktual versi ini.

### 3.2 Request, context dan response

**USULAN D8:** `GET /api/v1/admin/transactions/{transaction_id}/corrections` memberi context READ-ONLY ADMIN: loan/booking ID dan status, ketiga field dengan current value, eligible, restriction, tipe, nullable dan batas panjang. Data ini tersedia untuk preview; POST tetap memvalidasi ulang setelah lock.

Contoh POST (UUID contoh harus diganti UUID loan sebenarnya):

```http
POST /api/v1/admin/transactions/{loan_uuid}/corrections
Content-Type: application/json
Idempotency-Key: corr_demo_0001
```

```json
{
  "reason": "Memperbaiki salah tulis nama perwakilan pickup.",
  "correction": {
    "field": "representative_name",
    "expected_value": "Nama Tercatat",
    "new_value": "Nama yang Benar"
  }
}
```

`expected_value` wajib ada (boleh null sesuai current value); harus sama persis dengan nilai kolom saat dikunci. Bukan expected_value hasil trim dari client. Nilai baru dinormalisasi sebelum hash canonical request. Unknown body keys, arrays, bulk/multi-field, objek sebagai nilai, UUID buruk, atau query parameter tak dikenal ditolak. Waktu dan actor hanya dari server.

HTTP200 mengikuti `jsonSuccess` yang ada:

```json
{
  "data": {
    "transaction_id": "loan_uuid",
    "entity_type": "LOAN",
    "field": "representative_name",
    "before": "Nama Tercatat",
    "after": "Nama yang Benar",
    "audit_log_id": "audit_uuid"
  },
  "meta": { "request_id": "req_example" }
}
```

Jika current value berubah dibanding expected_value, 409. Jika nilai baru sama dengan current value setelah normalisasi, 409 NO_CHANGE; tidak membuat audit palsu. Replay sukses memakai key sama mengembalikan hasil tersimpan sebelum pemeriksaan expected_value ulang.

### 3.3 Audit, atomisitas, locking dan dampak

**WAJIB:** update field + INSERT audit + response idempotency harus commit bersama. Gagal salah satu berarti semuanya rollback. Audit lama tidak disentuh. Event usulan: `TRANSACTION_CORRECTED`; entity_type LOAN dan entity_id loan UUID; metadata mencantumkan field, target inspection ID jika relevan, booking_id, actor ADMIN, request_id, timestamp UTC, reason, before/after field yang berubah. Tidak merekam token atau data yang tak relevan.

Lock target existing loan lebih dahulu, lalu booking, projector, inspection jika diperlukan: urutan ini mengikuti pola return existing (loan -> booking -> projector -> QR), bukan memperkenalkan inversi loan/booking. Baca ulang relasi immutable sebelum menentukan resource yang dikunci. Bila menyentuh beberapa ID, urutkan deterministik. Review urutan terhadap semua RPC yang benar-benar berbagi resource; test deadlock terhadap pickup/return/maintenance, jangan menonaktifkan constraint untuk menghindari error.

**Ketergantungan teknis wajib:** migrasi010 memanggil `bump_projector_lifecycle_seq()` untuk setiap UPDATE loan/inspection. Mengedit note inspeksi lama dapat membuatnya tampak lebih baru daripada maintenance yang sudah selesai; consistency trigger menggunakan urutan itu. Migrasi baru harus membuat UPDATE yang hanya mengubah nama perwakilan atau inspection note (beserta updated_at) mempertahankan OLD.lifecycle_seq. Semua perubahan lifecycle sesungguhnya tetap bump; perilaku maintenance tidak diperluas. Jangan mencoba menyetel lifecycle_seq dari RPC saja karena BEFORE trigger akan menimpanya. Trigger konsistensi tetap aktif dan audit koreksi tetap append-only.

Dampak bisnis: booking/loan status, jadwal, unit, QR, inspeksi kondisi, fine dan maintenance tidak berubah. Tidak membuat loan baru, event email, atau inspeksi baru. updated_at boleh berubah, causal lifecycle order tidak berubah untuk edit deskriptif.

## 4. Pickup terlambat — kontrak yang diusulkan

### 4.1 Model paling sederhana: ADMIN mengotorisasi sekaligus pickup

```http
POST /api/v1/admin/bookings/{booking_id}/late-pickup
Content-Type: application/json
Idempotency-Key: late_demo_0001
```

```json
{
  "reason": "Mengizinkan keterlambatan pickup setelah memeriksa ketersediaan unit.",
  "confirmed": true,
  "qr_payload": "opaque_payload_dari_QR_yang_sama",
  "received_by": "REPRESENTATIVE",
  "representative_name": "Nama Penerima",
  "note": "Catatan serah terima opsional"
}
```

Body tidak menerima override=true pada endpoint STAFF, status tujuan, actor ID, expires_at, projector ID atau perubahan estimated_return_at. `note` hanya tambahan audit pickup karena tidak ada kolom pickup_note saat ini. qr_payload hanya di memori request, tidak ditulis ke audit/response cache; canonical request fingerprint menggunakan hash QR, bukan payload mentah.

Response HTTP200 memakai envelope standar, berisi booking FULFILLED, loan ACTIVE dengan waktu aktual, projector BORROWED, serta authorization `{id, mode: "IMMEDIATE_SINGLE_USE", authorized_at, consumed_at}` dan audit IDs. Tidak ada token/grant otorisasi yang dikembalikan. Contoh struktur data inti:

```json
{
  "data": {
    "booking": { "id": "booking_uuid", "status": "FULFILLED" },
    "loan": { "id": "loan_uuid", "status": "ACTIVE", "picked_up_at": "server_utc_timestamp" },
    "projector": { "id": "projector_uuid", "physical_status": "BORROWED" },
    "authorization": {
      "id": "authorization_uuid",
      "mode": "IMMEDIATE_SINGLE_USE",
      "authorized_at": "server_utc_timestamp",
      "consumed_at": "server_utc_timestamp"
    }
  },
  "meta": { "request_id": "req_example" }
}
```

### 4.2 Eligibility dan masa berlaku (D5–D7)

Seluruh kondisi diperiksa ulang setelah lock, memakai `clock_timestamp()`:
1. ADMIN ACTIVE; peminjam role KOMTING/account ACTIVE dan assignment masih ACTIVE. Tidak ada bypass penonaktifan Komting.
2. booking_date sama dengan tanggal kini Asia/Jakarta. `now > pickup_window_end_at`, `now >= pickup_window_start_at`, dan `now < estimated_return_at`, batas tutup snapshot booking serta tengah malam berikutnya. Snapshot asli tidak diganti konfigurasi hari ini. Semua batas wajib valid/non-NULL; jika tidak, STOP dengan error.
3. Status CONFIRMED (job expiry belum berjalan) atau EXPIRED (deadline sudah lewat); tidak CANCELLED/FULFILLED. Tidak ada loan yang sudah terhubung atau pembatalan eksplisit. Status EXPIRED tidak diubah ke CONFIRMED sebagai tahap perantara.
4. Unit aktif dan AVAILABLE, tanpa ACTIVE loan atau maintenance IN_PROGRESS. Komting tidak punya ACTIVE loan atau CONFIRMED booking lain. Tidak memindahkan unit/peminjam.
5. Setelah EXPIRED melepas reservasi, periksa ulang tidak ada CONFIRMED booking lain pada unit yang overlap rentang sisa `[now, estimated_return_at)`. Konflik menolak, tidak membatalkan booking orang lain. Lock projector yang sama dengan booking creation mencegah race pemesanan unit.
6. QR sudah ada untuk booking yang sama, hash sesuai, scope sesuai, belum pickup/return, belum terikat loan dan tidak revoked. QR hilang/revoked/mismatch tetap error. Tidak menerbitkan atau mengganti token QR.

Otorisasi **tidak berlaku sebagai izin yang dapat disimpan untuk dipakai nanti**. Hanya transaksi ADMIN saat ini yang dapat mengonsumsinya. Row authorization menyimpan issued/consumed timestamp dan transaction_xid; SQL guard mensyaratkan issuing transaction yang sama. Statement timeout dan lock timeout membatasi antrean; deadline dihitung ulang sesudah menunggu lock dan sebelum konsumsi. Jika rollback tidak ada authorization yang commit; jika commit authorization sudah consumed dan tidak dapat dipakai lagi. Tidak ada TTL15menit atau delegasi tersembunyi.

### 4.3 Expiry, QR dan return: ketergantungan yang harus diselesaikan

**Bukti source:** QR expiry sekarang disamakan dengan akhir pickup window, sehingga QR untuk calon late pickup pasti sudah expired. Melonggarkan pemeriksaan TypeScript saja tidak cukup: migrasi010 memblokir konsumsi expired di trigger, dan return RPC016 juga menolaknya.

**USULAN D7, perlu persetujuan:**
- Pickup normal tetap wajib QR belum expired dan status CONFIRMED dalam window.
- Late pickup tetap menerima bukti possession QR asli; hanya pengecekan expiry pickup yang mendapat pengecualian, dengan authorization exact booking/QR/loan, ADMIN, issuing transaction dan konsumsi tunggal terverifikasi di SQL.
- token_hash, booking_id, scope, created_at, expires_at dan aturan revoked tidak diubah untuk memulihkan token. Expiry historis tetap terlihat; tidak ada revival umum atau bypass lewat custom GUC.
- Saat RETURN, QR yang sama boleh expired menurut jam pickup, tetapi harus non-revoked, pickup_used_at terisi, loan_id tepat dan loan masih ACTIVE, return_used_at kosong. Scan tetap READ-ONLY dan konfirmasi return tetap STAFF/ADMIN dengan inspection/evidence lengkap. Ini juga memungkinkan return aktual setelah estimasi lewat sebagaimana PRD; tidak membuat unit AVAILABLE otomatis.
- ACTIVE adalah precondition return sebelum transisi. Pada saat SQL guard mencatat return_used_at, RPC mungkin sudah mengubah loan menjadi RETURNED: guard harus memvalidasi final bound loan RETURNED, returned_at yang sama dengan return_used_at, inspeksi yang sesuai, dan perubahan konsumsi satu kali. Jangan mensyaratkan loan masih ACTIVE setelah RPC mengubahnya, atau memberi pengecualian berdasarkan timestamp saja. Uji urutan statement aktual RPC016.
- Update terkoordinasi diperlukan di preview QR, SQL QR lifecycle guard, dan return RPC. Hanya mengubah endpoint late-pickup akan meninggalkan workflow yang buntu.
- Untuk EXPIRED booking, GET QR pemilik dan preview STAFF tidak boleh mengubah status. GET pemilik boleh mengembalikan QR yang sama hanya sebagai presentation untuk otorisasi ADMIN bila syarat waktu/identitas dasar D5 masih terpenuhi; status tetap EXPIRED. Existing STAFF PICKUP preview tetap menolak, sedangkan ADMIN memakai action baru `LATE_PICKUP` yang mengembalikan eligible/reasons/requires_confirmation tanpa mutasi. POST selalu revalidasi semuanya.
- QR revoked tidak dapat dipulihkan oleh alur ini. Jangan memperluas pengecualian ke revoked token atau membuat jalur manual lain tanpa kontrak tambahan.

### 4.4 Transaksi atomik, pencegahan ganda dan audit

Satu RPC baru mengerjakan: idempotency lock/replay -> validasi actor -> lock booking/projector/QR -> revalidasi eligibility dan batas waktu -> alokasikan loan UUID -> simpan authorization terikat -> transisi booking FULFILLED/unit BORROWED -> insert loan ACTIVE -> bind/consume QR -> append dua audit -> outbox LOAN_STARTED -> simpan respons idempotency -> commit.

FK authorization.loan_id ke loan baru harus DEFERRABLE INITIALLY DEFERRED atau insertion order disusun agar semua referensi valid; semua FK tetap valid saat commit. Tidak ada committed authorization yang belum consumed. Audit usulan `LATE_PICKUP_AUTHORIZED` pada BOOKING dan event existing `LOAN_PICKUP_CONFIRMED` pada LOAN, dengan authorization_id/cross references, alasan dan status sebelum/sesudah. Tidak menimpa audit expiry lama; koreksi eligibility terlambat terlihat sebagai event baru. Outbox memakai deduplication_key loan_started:{loan_id}, tidak mengirim email sinkron dalam transaksi.

CONFIRMED/EXPIRED -> FULFILLED langsung dalam transaksi sesuai final deferred constraint yang ada; satu booking tepat satu loan, satu loan aktif per unit/komting, satu konsumsi pickup QR tetap dijaga unique constraints. Simultaneous normal/late pickup: yang kalah harus replay key identik atau409, tidak menambah loan/event. Job expiry harus update hanya row yang masih CONFIRMED dengan lock/recheck; job yang kalah tidak boleh menimpa FULFILLED. Belum ada bukti worker expiry aktif; jangan mengasumsikannya ada.

New late RPC tidak boleh fallback ke rangkaian REST UPDATE/INSERT. RPC tidak tersedia berarti503 dan tidak ada mutasi parsial.

## 5. Idempotency dan error bersama

### 5.1 Idempotency di dalam database

**WAJIB API §16:** Idempotency-Key wajib untuk kedua POST; ikuti batas8–128 karakter A-Z/a-z/0-9/_/- yang sudah digunakan kontrak. Server melakukan canonical normalization dan hashing terhadap payload tervalidasi; fingerprint mencakup route, target, alasan, field/expected/new value atau data pickup dan hash QR.

**USULAN teknis:** gunakan existing idempotency_records, advisory transaction lock pada scope `(actor_user_id, exact route/operation, key)` sebelum resource locks. Setelah validasi ADMIN, replay sukses ditemukan sebelum validasi status/expected_value ulang. Payload berbeda =>409. Mutasi bisnis, audit, outbox bila ada, dan record respons masuk transaksi yang sama. Jangan hanya membungkus RPC dengan `withIdempotency()` yang menyimpan record sesudah transaksi atau membiarkan key absen.

**USULAN D8:** cache sukses24jam mengikuti praktik store existing. Record yang sudah expired menghasilkan409 IDEMPOTENCY_KEY_EXPIRED, tidak direplay atau digunakan ulang otomatis. Retensi/purge menjadi tugas terpisah; jangan menambahkan cleanup diam-diam. Respons gagal tidak menyimpan keberhasilan/efek parsial. Response replay mempertahankan data bisnis/audit IDs; envelope meta.request_id mengikuti request yang sedang dilayani, tidak menghasilkan audit transaksi duplikat.

### 5.2 Error envelope

Gunakan `{error:{code,message,details?},meta:{request_id}}`. Tidak mengirim pesan SQL internal, hash QR, token, atau secrets.

| HTTP | Code | Kondisi |
|---|---|---|
| 400 | INVALID_REQUEST | UUID/JSON/keys/confirmed/type/body size/query tidak valid; details field aman. |
| 401 | AUTH_REQUIRED | Sesi tidak valid. |
| 403 | FORBIDDEN / ACCOUNT_NOT_ACTIVE | Role bukan ADMIN / akun tidak aktif sesuai guard existing. |
| 404 | TRANSACTION_NOT_FOUND (baru), BOOKING_NOT_FOUND | Loan/booking target tidak ada. |
| 422 | CORRECTION_FIELD_NOT_ALLOWED (baru) | Field di luar allowlist. |
| 422 | INVALID_REQUEST | Reason/nilai/penerima gagal validasi; details reason REQUIRED/TOO_SHORT/TOO_LONG/INVALID_TYPE. |
| 409 | CORRECTION_NOT_ALLOWED (baru) | Status/penerima/inspection tidak eligible. |
| 409 | CORRECTION_CONFLICT (baru) | expected_value berbeda dari current. |
| 409 | CORRECTION_NO_CHANGE (baru) | New value sama dengan current. |
| 409 | LATE_PICKUP_NOT_ELIGIBLE (baru) | Bukan hari ini, belum terlambat, status salah, cancelled, atau snapshot tidak memungkinkan. |
| 409 | LATE_PICKUP_WINDOW_CLOSED (baru) | Sudah mencapai batas estimasi/tutup/hari baru saat lock/konfirmasi. |
| 409 | PROJECTOR_NOT_AVAILABLE, ACTIVE_LOAN_EXISTS, ACTIVE_BOOKING_EXISTS, BOOKING_CONFLICT | Resource/peminjam/jadwal konflik; tidak memperluas override. |
| 403 | KOMTING_ASSIGNMENT_REQUIRED | Assignment aktif tidak ada. |
| 422 | QR_INVALID | Payload/hash/scope/relasi QR salah. |
| 422 | QR_EXPIRED | QR revoked tetap ditolak; expiry waktu saja hanya dapat dikecualikan melalui D7. Ikuti status422 kontrak existing, tidak mengubah semantik endpoint normal diam-diam. |
| 409 | QR_ACTION_MISMATCH | Pickup/return sudah dipakai atau relasi loan tak cocok. |
| 409 | IDEMPOTENCY_KEY_REUSED / IDEMPOTENCY_KEY_EXPIRED (baru untuk expired) | Key berbeda payload atau kedaluwarsa. |
| 409 | TRANSACTION_CONFLICT (baru) | Deadlock/lock timeout/constraint conflict akibat race yang aman dilaporkan; client fetch ulang, tidak ada retry mutasi otomatis. |
| 503 | TRANSACTION_SERVICE_UNAVAILABLE (baru) | RPC tidak terpasang/dependency tidak tersedia. Tidak fallback DML. |

Kode baru dan mapping final ditambahkan ke API contract serta shared types setelah persetujuan. Ambiguous transport timeout tidak disamakan dengan rollback: client GET context/detail, lalu replay dengan key sama setelah diagnosis; jangan membuat key baru secara otomatis.

## 6. Rencana SQL dan keamanan

Semua hanya rencana; tidak ada SQL migration dibuat/dijalankan pada fase ini. Jangan mengubah001–018.

1. Draft migrasi berikutnya (nomor019 jika masih tersedia) untuk RPC correction dan perubahan terbatas bump lifecycle_seq yang dijelaskan §3.3. Reuse tabel/audit/idempotency existing; tidak menambah kolom pickup_note atau tabel transaksi generik.
2. Draft020 (atau nomor berikut yang tersedia) untuk late_pickup_authorizations, RPC late pickup, exception terikat di QR guard, dan return QR validation. Nama/nomor final dicek saat implementasi agar tidak bentrok perubahan branch.
3. Tabel authorization: id UUID PK; booking_id UNIQUE FK; qr_token_id FK; loan_id UNIQUE FK; authorized_by FK users; reason nonempty; authorized_at/consumed_at non-NULL UTC; issuing_transaction_xid; request_id. CHECK validitas waktu/identity statis, validasi lintas tabel di function/constraint trigger. Immutable history, tanpa DELETE API.
4. RLS ON untuk tabel baru. Revoke seluruh ACL bawaan terlebih dahulu dari PUBLIC/anon/authenticated/service_role; berikan hanya SELECT terbatas bagi service_role bila benar-benar perlu. Writes hanya melalui SECURITY DEFINER owner yang dipercaya. Tidak memberi DELETE/TRUNCATE; tidak mengubah global default privileges.
5. RPC SECURITY DEFINER dengan `SET search_path=''`, fully qualified identifiers; EXECUTE hanya service_role, dicabut dari PUBLIC/anon/authenticated. Actor tetap diverifikasi di DB, bukan percaya role yang dikirim caller.
6. QR guard boleh mengenali row authorization hanya jika exact identity, consumed timestamp dan issuing transaction sama serta actor ADMIN valid. Tidak cukup mengecek keberadaan audit action/flag boolean. Tidak ada custom GUC bypass.
7. Migrasi atomik, tidak mengubah data baseline. Tidak mematikan deferred triggers/constraint, tidak mengubah token_hash atau menghidupkan revoked token, tidak rewrite audit historis. Perlu real PostgreSQL regression lokal sebelum meminta penerapan testing.
8. Pengujian fingerprint sebelum/sesudah migrasi testing dan rollback transaksi pada error. Penerapan dan pengujian mutasi testing memerlukan persetujuan tersendiri; production tetap dilarang.

## 7. Urutan implementasi dan file yang diperkirakan berubah

1. Persetujuan D1–D8; tutup allowlist/ID/status/semantik QR secara tertulis pada kontrak utama. Koreksi rujukan Open Decision §20 -> §23 butir8 pada dokumen yang disentuh.
2. Tulis tes kontrak murni (normalization, field/status matrices, errors, authorization) dan draft SQL correction beserta regresi lifecycle_seq.
3. Implementasi correction route/service/repository/RPC dan GET context; jalankan unit + SQL transaction/concurrency tests lokal.
4. Draft dan tes late pickup/authorization serta perubahan QR PICKUP/RETURN secara satu paket. Tidak mengaktifkan endpoint sebelum dependensi SQL lolos.
5. Implementasi route/service/types late pickup dan preview ADMIN; hilangkan direct REST fallback hanya pada jalur pickup yang terkait dan pastikan RPC unavailable fail-closed. Tidak refactor modul lain.
6. Regresi pickup normal/return/maintenance/booking race, idempotency dan audit. Typecheck, lint, build, git diff --check.
7. Review migrasi baru; hanya setelah persetujuan, apply terkontrol PINJAM_TESTING dengan baseline fingerprint dan pre/post checks.
8. UAT fixture terisolasi, kontrak/examples/error mapping dan handoff frontend. Tidak melakukan commit/push pada fase ini.

Perkiraan file baru/berubah (belum diimplementasikan):

| Area | File |
|---|---|
| Kontrak/hand-off | API_CONTRACT_PINJAM.md; BACKEND_HANDOFF_PINJAM.md; laporan UAT relevan setelah bukti aktual |
| Koreksi | `src/app/api/v1/admin/transactions/[transactionId]/corrections/route.ts`; `src/lib/admin/transaction-correction-service.ts`; repository khusus atau module yang sama |
| Late pickup | `src/app/api/v1/admin/bookings/[bookingId]/late-pickup/route.ts`; `src/lib/loans/late-pickup-service.ts` |
| Dependensi nyata | `src/lib/loans/loan-service.ts` (shared validation/pickup fallback terkait); `src/lib/qr/qr-service.ts`; `src/lib/bookings/booking-service.ts` (presentasi QR expired kepada pemilik); `src/lib/loans/return-service.ts` |
| Types/integrasi | `src/lib/api/types.ts`; `src/lib/api/errors.ts`; `src/lib/supabase/database.types.ts`; service contracts/API adapter untuk signature baru |
| SQL | Draft019/020, nama final mengikuti urutan saat implementasi; tidak mengedit001–018 |
| Tests | `tests/admin/transaction-corrections.test.ts`; `tests/be4/late-pickup.test.ts`; SQL regression harness terisolasi; regresi `tests/be4/qr-token-read-only.test.ts`, `tests/be4/booking-and-loan.test.ts`, `tests/be5/return-and-inspection.test.ts` dan maintenance |
| Frontend berikutnya | `/admin/corrections` dan UI ADMIN late pickup, confirmation/preview/error states; scope integrasi terpisah setelah backend kontrak final |

Estimasi backend + SQL + automated tests + dokumen integrasi: **7–12 orang-hari** setelah persetujuan, tidak termasuk menunggu review migrasi/akses testing atau implementasi frontend lengkap. Dibanding koreksi metadata saja, tambahan terbesar adalah QR expiry/return dan concurrency regression. Ini estimasi, bukan bukti kesiapan.

## 8. Rencana pengujian dan acceptance criteria

### A. Koreksi
- ADMIN ACTIVE saja; tanpa sesi401, STAFF/KOMTING403, ADMIN nonaktif ditolak; actor palsu/field tambahan ditolak.
- Masing-masing dari tiga field lulus sesuai status; nama saat received_by=KOMTING, return field pada ACTIVE, inspection hilang ditolak.
- Reason kosong/whitespace/batas panjang, null/type salah, field terlarang, UUID tidak valid, no-op, expected_value stale.
- SQL injection melalui field tidak pernah menjadi dynamic SQL identifier; field mapping statis.
- Sukses menghasilkan satu update, satu audit before/after+reason; audit lama dan status booking/loan/unit tetap sama.
- Edit note inspeksi lama setelah maintenance selesai/loan baru: lifecycle_seq lama tetap sama, invariant tidak berubah. Edit nama loan tidak menciptakan lifecycle event baru.
- Failure injection audit/idempotency/constraint: seluruh mutasi rollback, bukan partial success.

### B. Late pickup dan QR
- CONFIRMED lewat deadline tanpa job dan EXPIRED hari yang sama dapat diproses jika seluruh syarat cocok; CANCELLED/FULFILLED/beda hari/pre-window ditolak.
- Unit borrowed/maintenance/nonaktif, komting nonaktif/assignment nonaktif, active loan/booking lain, overlap setelah slot EXPIRED dilepas => ditolak.
- Waktu bergeser melampaui estimasi/tutup saat antre lock => ditolak; clock diambil sesudah lock. Timestamp NULL/invalid ditolak.
- QR expired dan hash benar hanya diterima lewat exact ADMIN transaction authorization; revoked/scope salah/hash salah/booking lain tetap ditolak.
- STAFF tidak bisa menyelundupkan override ke route normal atau call RPC browser langsung; authorization lama/dari transaksi lain tidak diterima SQL guard.
- Authorization, booking FULFILLED, satu loan ACTIVE, unit BORROWED, QR terikat/consumed, dua audit, satu LOAN_STARTED outbox commit bersama.
- Normal-vs-late pickup, dua ADMIN/dua key, expiry-job-vs-late, return/maintenance-vs-correction, booking creation-vs-late: hanya hasil yang memenuhi invariant; tidak deadlock tanpa penanganan/error aman.
- QR yang sama dapat dipreview/return setelah late pickup meski expiry pickup lewat; validasi loan/inspection/evidence normal tetap wajib; expired QR untuk loan tak aktif tidak memberi akses.
- Scan LATE_PICKUP/RETURN tidak mengubah data; GET QR milik orang lain403 dan tidak mengaktifkan booking.

### C. Idempotency, keamanan dan handoff
- Key wajib; replay identik200 dengan loan/audit IDs sama; payload berubah409; key expired409; timeout sesudah commit dipulihkan dengan replay key sama tanpa event duplikat.
- Lock/key claims, bisnis, audit, outbox dan cache diuji pada PostgreSQL nyata terisolasi, bukan dibuktikan oleh stub saja.
- SQL RLS/ACL/search_path/security-definer/default privileges diverifikasi; anon/authenticated tidak memiliki akses tulis baru; service_role tanpa DELETE/TRUNCATE tak perlu.
- Typecheck/lint/build/checks lulus; existing pickup/return/maintenance regressions lulus; tidak ada secret/QR payload pada logs/audit/cache baru.
- Kontrak final mencantumkan examples, eligibility matrix, error mapping, read context/preview, exact field names dan retry semantics; frontend dapat integrasi tanpa menebak.
- UAT testing hanya fixture khusus yang disetujui; baseline lama difingerprint dan tidak dikoreksi untuk pengujian.

DoD backend untuk scope ini: D1–D8 disetujui; kontrak utama diperbarui; RPC/routes berfungsi dan aman; SQL concurrency/rollback regression PASS; penerapan testing dan UAT memperoleh izin terpisah; bukti aktual dicatat. Placeholder atau mock success tidak dihitung sebagai implementasi selesai.

## 9. Risiko dan mitigasi

| Risiko | Mitigasi |
|---|---|
| Koreksi deskriptif mengubah causal order inspection/maintenance | Perubahan terbatas trigger bump pada metadata-only updates + regresi historis real PostgreSQL. |
| Override waktu menjadi bypass QR umum | Row authorization exact identity+issuing transaction, ADMIN-only RPC, expiry exception hanya pickup yang disahkan; revoked tetap ditolak. |
| Late pickup sukses tetapi QR return tetap buntu | Ubah/tes preview, guard dan return RPC dalam paket yang sama; D7 perlu persetujuan. |
| EXPIRED slot sudah dipesan pihak lain | Lock projector + recheck conflict/komting limits setelah lock; tidak revive CONFIRMED atau membatalkan pihak lain. |
| Double pickup / replay / lost response | Unique existing constraints + atomic idempotency record + no automatic new key; authorization unique booking. |
| REST fallback memecah atomisitas | RPC unavailable fail503; jalur terkait tidak melakukan REST DML fallback. |
| Stale data/lock wait/deadlock | CAS expected_value, urutan lock yang cocok alur existing, bounded timeout dan wall clock setelah lock. |
| Scope corrections diperluas diam-diam | Tiga field saja; nama/notes/status lain menunggu kontrak use case baru. |
| Dokumen UAT lama mengklaim gap yang sudah selesai | Gunakan bukti source/sesi terkini; tidak membuka ulang MOD-13 atau provisioning STAFF sebagai fitur belum ada. |

## 10. Kebutuhan backend lain yang sudah memiliki bukti gap

Daftar ini adalah backlog terverifikasi terbatas, bukan klaim audit lengkap atau persetujuan implementasi tambahan.

| Kebutuhan | Bukti yang sudah tersedia | Tindak lanjut, di luar implementasi Phase1 ini |
|---|---|---|
| Expiry booking dan pembatalan lintas hari00.00 (FR-020/021) | BACKEND_SPEC sprint BE4/5, UAT GAP03; inventory route cron yang tersedia hanya email-outbox. | Jangan sekadar memasang scheduler sebelum worker/RPC cancellation benar-benar ditemukan/diimplementasikan. Tetapkan producer job atomik dan scheduler testing terkontrol; status deployment remote belum diperiksa. |
| Reminder pickup/overdue (FR-023 dan PRD notifikasi) | BACKEND_SPEC BE7 mencantumkan reminder; route yang ditemukan hanya outbox consumer. | Consumer bukan producer reminder. Perlu pemeriksaan terfokus implementasi producer/scheduler dan bukti UAT sebelum menyebut selesai; tidak diaudit ulang sekarang. |
| Pengelolaan kelas/periode akademik | PRD §4, UAT GAP04: class_name atribut assignment; belum ada master CRUD mandiri. | Putuskan apakah model sederhana memenuhi kebutuhan atau butuh model/master API; tidak otomatis membuat tabel baru. |
| Email delivery nyata | UAT GAP05 dan konteks tanpa SMTP; outbox/provider adapter sudah tersedia. | Pisahkan kelengkapan backend outbox dari konfigurasi provider dan UAT delivery; tidak mengaktifkan provider/email sekarang. |
| Manajemen STAFF selain invite/list | Fase A/B di sesi ini mencakup list + invitation/onboarding; keputusan bisnis name-only edit dan activate/deactivate pernah disetujui. | Jangan menyatakan seluruh manajemen STAFF selesai hanya dari onboarding. Status edit/activate/deactivate perlu pemeriksaan terfokus sebelum dijadikan gap implementasi pasti. Login UAT fixture masih sedang dipulihkan, sehingga UAT login STAFF belum ditutup. |
| Jalur QR return sesudah expiry dan pickup fallback | Source QR guard/return RPC menolak expired; loan-service punya REST fallback. | Ketergantungan nyata yang sudah masuk §4/§7, bukan audit baru atau pekerjaan tersembunyi. |

MOD-13 assignment sudah UAT PASS berdasarkan konteks dan implementasi; tidak dimasukkan ulang ke backlog. Pengujian reset password STAFF adalah pekerjaan operasional terpisah, bukan bagian MOD-14 atau migrasi ini.

## 11. Keputusan akhir fase perencanaan

**READY_FOR_APPROVAL**: rancangan dapat ditinjau sebagai satu paket D1–D8. Tidak ada perubahan bisnis yang dianggap sudah disetujui hanya karena ditulis di sini. Setelah persetujuan, mulai dari kontrak dan tests/SQL lokal; jangan menerapkan migrasi ke testing atau membuat fixture live tanpa izin eksekusi yang relevan.


## 12. Pembaruan pelaksanaan Tahap4C — 2026-11-29

Backlog §10 merupakan snapshot perencanaan; status terkini ada di BACKEND_FINAL_GAP_CLOSURE_REPORT.md. Expiry/midnight diselesaikan draft021; pickup30menit/overdue draft022; QR return/late pickup draft020. Draft tersebut telah melalui review lokal sebelumnya; tidak diterapkan pada remote dalam tugas ini.

Keputusan pengguna Tahap4C: master kelas mandiri (nama unik, ACTIVE/INACTIVE); master periode minimal (code, label, starts_on/ends_on, ACTIVE/INACTIVE); tanpa relasi wajib, tanpa rollover, tanpa perubahan assignment otomatis. Draft023 menutup edit nama/status STAFF dan login ulang setelah reaktivasi; draft024 katalog dan penjagaan class ACTIVE pada pengajuan/assignment. API_CONTRACT §5.9–5.10 mencatat batasannya. Kelas yang masih digunakan tidak diganti identitas/histori dan tidak dinonaktifkan bila assignment aktif/pengajuan pending masih ada. Kode periode stabil; periode tidak menjadi policy booking/loan. Tidak ada keputusan periode aktif tunggal/overlap yang disisipkan.

Konfigurasi provider email, scheduler, UAT login/reset STAFF, dan penerapan testing tetap kegiatan operasional yang memerlukan persetujuan terpisah. Tahap4C bukan audit umum seluruh PRD atau bukti UAT live.
