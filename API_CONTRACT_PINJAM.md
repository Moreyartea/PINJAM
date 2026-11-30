# API CONTRACT — PINJAM

**Versi:** 1.0.0  
**Status:** Draft untuk disepakati Frontend dan Backend  
**Tanggal:** 26 November 2026  
**Acuan utama:** `PRD_PINJAM_FINAL.md`  
**Tujuan:** Menjadi kesepakatan teknis tunggal antara pengembangan frontend dan backend PINJAM.

---

## 1. Tujuan dan aturan penggunaan dokumen

Dokumen ini menetapkan bentuk komunikasi antara frontend dan backend: endpoint, metode HTTP, autentikasi, role, request, response, status, format error, upload, QR, dan aturan integrasi.

Kedua pengembang wajib menggunakan kontrak ini sebagai acuan bersama. Jika implementasi membutuhkan perubahan kontrak:

1. Diskusikan perubahan sebelum mengubah endpoint atau bentuk data.
2. Perbarui dokumen ini terlebih dahulu.
3. Pastikan perubahan tidak bertentangan dengan PRD.
4. Beri tahu pihak frontend/backend dan catat perubahan pada bagian riwayat versi.

**Prinsip penting:** frontend mengatur tampilan dan interaksi; backend menjadi sumber kebenaran untuk autentikasi, otorisasi, validasi, status transaksi, ketersediaan unit, dan seluruh business rule.

> Catatan: endpoint dan nama field di dokumen ini merupakan rancangan kontrak teknis yang diturunkan dari PRD. Detail implementasi internal boleh berbeda selama request dan response eksternal tetap sesuai kontrak.

---

## 2. Konvensi API

### 2.1 Base URL dan versi

Semua endpoint menggunakan prefix versi:

```text
/api/v1
```

Base URL per environment ditentukan saat setup deployment, bukan ditanam langsung di source code frontend.

Contoh:

```text
Development: <API_BASE_URL>/api/v1
Production:  <API_BASE_URL>/api/v1
```

Frontend wajib membaca base URL dari environment variable.

### 2.2 Format umum

- Request dan response menggunakan JSON, kecuali endpoint upload file.
- Encoding: UTF-8.
- Nama field menggunakan `snake_case`.
- Identifier menggunakan string UUID atau identifier opaque yang ditetapkan backend. Frontend tidak boleh mengasumsikan format internal ID.
- Tanggal kalender menggunakan `YYYY-MM-DD`.
- Waktu lokal untuk pilihan jam menggunakan `HH:mm:ss`.
- Timestamp kejadian menggunakan ISO 8601 UTC, misalnya `2026-11-27T02:00:00Z`.
- Zona waktu operasional aplikasi: `Asia/Jakarta`.
- Nilai uang tidak digunakan dalam kontrak versi ini karena PRD tidak menetapkan denda atau pembayaran.
- Field yang tidak tersedia dikirim sebagai `null`, bukan string kosong, kecuali dinyatakan lain.

### 2.3 Format response sukses

Response tunggal:

```json
{
  "data": {
    "id": "opaque-id",
    "name": "Example"
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Response daftar:

```json
{
  "data": [
    {
      "id": "opaque-id",
      "name": "Example"
    }
  ],
  "meta": {
    "request_id": "req_opaque",
    "pagination": {
      "page": 1,
      "page_size": 20,
      "total_items": 42,
      "total_pages": 3
    }
  }
}
```

Response aksi tanpa payload khusus:

```json
{
  "data": {
    "success": true
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

### 2.4 Format response error

Semua error API menggunakan bentuk konsisten:

```json
{
  "error": {
    "code": "BOOKING_TIME_INVALID",
    "message": "Waktu booking tidak valid.",
    "details": [
      {
        "field": "estimated_return_at",
        "reason": "MUST_BE_AFTER_START"
      }
    ]
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Frontend sebaiknya menggunakan `error.code` untuk menentukan perilaku UI. Jangan bergantung pada teks `message` karena pesan dapat diperbarui atau diterjemahkan.

### 2.5 HTTP status yang digunakan

| HTTP | Penggunaan |
|---|---|
| `200` | Request berhasil |
| `201` | Resource berhasil dibuat |
| `202` | Permintaan diterima untuk diproses secara asynchronous |
| `204` | Berhasil tanpa response body |
| `400` | Request tidak valid secara struktur |
| `401` | Belum login atau token tidak valid |
| `403` | Login valid tetapi role tidak memiliki izin |
| `404` | Resource tidak ditemukan atau tidak dapat diakses |
| `409` | Konflik status, jadwal, atau aturan bisnis |
| `422` | Field valid secara struktur tetapi gagal validasi bisnis |
| `429` | Terlalu banyak request |
| `500` | Kesalahan internal server |

### 2.6 Pagination, filter, dan sorting

Endpoint daftar menggunakan query berikut jika relevan:

```text
?page=1&page_size=20&sort_by=created_at&sort_order=desc
```

Ketentuan:
- Default `page=1`.
- Default `page_size=20`.
- Backend menetapkan batas maksimum `page_size`.
- Filter spesifik endpoint dijelaskan pada endpoint terkait.
- Backend harus memvalidasi `sort_by` agar tidak menerima kolom arbitrer.

---

## 3. Autentikasi dan otorisasi

### 3.1 Mekanisme autentikasi

Kontrak ini tidak mengunci implementasi provider autentikasi. Jika menggunakan Supabase Auth, token access dari provider dikirim melalui header:

```http
Authorization: Bearer <access_token>
```

Frontend tidak boleh menentukan role hanya berdasarkan data lokal atau nilai yang dapat diubah pengguna. Role dan status akun harus diverifikasi backend pada setiap request terlindungi.

### 3.2 Role

| Role | Hak akses ringkas |
|---|---|
| `KOMTING` | Mengelola profil terbatas, mengajukan/menjalankan booking miliknya, melihat riwayat miliknya |
| `STAFF` | Operasional pickup, return, inspeksi, dan maintenance |
| `ADMIN` | Seluruh hak STAFF ditambah verifikasi komting, pengelolaan akun STAFF, konfigurasi, koreksi transaksi, dan administrasi |

### 3.3 Status akun

Nilai status akun yang disarankan:

- `PENDING_VERIFICATION`
- `ACTIVE`
- `REJECTED`
- `INACTIVE`

Backend wajib menolak akses fitur komting bagi akun yang belum `ACTIVE` atau sudah `INACTIVE`.

### 3.4 Matriks akses

| Area | KOMTING | STAFF | ADMIN |
|---|:---:|:---:|:---:|
| Melihat profil sendiri | ✓ | ✓ | ✓ |
| Mengajukan pendaftaran komting | ✓ | — | — |
| Melihat booking sendiri | ✓ | — | — |
| Membuat booking | ✓ | — | — |
| Membatalkan booking sendiri | Sesuai aturan/status | — | — |
| Melihat daftar booking operasional | — | ✓ | ✓ |
| Memproses pickup | — | ✓ | ✓ |
| Memproses return dan inspeksi | — | ✓ | ✓ |
| Mengelola status maintenance | — | ✓ | ✓ |
| Memverifikasi pendaftaran komting | — | — | ✓ |
| Mengelola akun STAFF | — | — | ✓ |
| Mengelola unit proyektor | — | Operasional terbatas | ✓ |
| Mengubah konfigurasi operasional | — | — | ✓ |
| Koreksi transaksi dengan alasan dan audit | — | — | ✓ |
| Melihat audit log | — | Sesuai kebutuhan operasional | ✓ |

Backend boleh mempersempit akses data sesuai kebutuhan operasional, tetapi tidak boleh memperluas izin di luar PRD tanpa persetujuan.

---

## 4. Model data publik yang digunakan API

Bentuk berikut adalah representasi API, bukan keharusan struktur tabel database.

### 4.1 User

```json
{
  "id": "user_opaque",
  "email": "user@example.com",
  "full_name": "Nama Pengguna",
  "role": "KOMTING",
  "account_status": "ACTIVE",
  "created_at": "2026-11-26T10:00:00Z"
}
```

Data sensitif seperti password hash, token internal, dan lokasi penyimpanan privat tidak boleh dikirim dalam response umum.

### 4.2 Komting assignment

```json
{
  "id": "assignment_opaque",
  "user_id": "user_opaque",
  "class_name": "IF-01",
  "status": "ACTIVE",
  "started_at": "2026-11-26T10:00:00Z",
  "ended_at": null
}
```

Riwayat assignment lama dipertahankan. Hanya satu assignment aktif untuk satu kelas dan satu assignment aktif untuk satu mahasiswa.

### 4.3 Projector

```json
{
  "id": "projector_opaque",
  "asset_code": "PRJ-001",
  "name": "Epson EB-X500",
  "brand": "Epson",
  "model": "EB-X500",
  "physical_status": "AVAILABLE",
  "is_active": true
}
```

`physical_status` adalah kondisi fisik unit, bukan status booking.

Nilai `physical_status`:
- `AVAILABLE`
- `BORROWED`
- `MAINTENANCE`
- `INACTIVE`

### 4.4 Booking

```json
{
  "id": "booking_opaque",
  "booking_code": "BKG-20261127-001",
  "komting_id": "user_opaque",
  "projector_id": "projector_opaque",
  "booking_date": "2026-11-27",
  "start_time": "09:00:00",
  "estimated_return_at": "2026-11-27T04:00:00Z",
  "status": "CONFIRMED",
  "pickup_window": {
    "opens_at": "2026-11-27T01:30:00Z",
    "closes_at": "2026-11-27T02:15:00Z"
  },
  "created_at": "2026-11-26T10:00:00Z"
}
```

Status booking:
- `CONFIRMED`
- `FULFILLED`
- `CANCELLED`
- `EXPIRED`

`FULFILLED` berarti booking telah diambil dan transaksi loan dibuat. Status peminjaman aktif selanjutnya direpresentasikan oleh resource loan.

### 4.5 Loan

```json
{
  "id": "loan_opaque",
  "booking_id": "booking_opaque",
  "projector_id": "projector_opaque",
  "komting_id": "user_opaque",
  "status": "ACTIVE",
  "picked_up_at": "2026-11-27T02:00:00Z",
  "returned_at": null,
  "return_condition": null
}
```

Status loan:
- `ACTIVE`
- `RETURNED`

### 4.6 Return inspection

```json
{
  "projector_condition": "NORMAL",
  "accessories_condition": "COMPLETE",
  "note": null,
  "photo_url": null,
  "unit_disposition": "AVAILABLE"
}
```

Nilai:
- `projector_condition`: `NORMAL` atau `DAMAGED`
- `accessories_condition`: `COMPLETE` atau `INCOMPLETE`
- `unit_disposition`: `AVAILABLE` atau `MAINTENANCE`

Foto wajib jika proyektor rusak atau aksesori tidak lengkap. URL foto harus berupa URL akses terbatas/bertanda tangan jika file disimpan privat.

### 4.7 Operating hours snapshot

```json
{
  "service_date": "2026-11-27",
  "timezone": "Asia/Jakarta",
  "opens_at": "08:00:00",
  "closes_at": "17:00:00",
  "configured_open_at": "08:00:00",
  "early_pickup_allowed_at": "07:45:00"
}
```

Snapshot jam operasional melekat pada tanggal booking agar perubahan konfigurasi berikutnya tidak mengubah interpretasi booking lama.

---

## 5. Endpoint — Authentication dan current user

### 5.1 Mendapatkan pengguna saat ini

```http
GET /api/v1/me
Authorization: Bearer <access_token>
```

Response `200`:

```json
{
  "data": {
    "id": "user_opaque",
    "email": "user@example.com",
    "full_name": "Nama Pengguna",
    "role": "KOMTING",
    "account_status": "ACTIVE",
    "komting_assignment": {
      "id": "assignment_opaque",
      "class_name": "IF-01",
      "status": "ACTIVE"
    }
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

### 5.2 Memperbarui profil terbatas

```http
PATCH /api/v1/me
```

Request:

```json
{
  "full_name": "Nama Baru"
}
```

Hanya field profil yang memang boleh diubah pengguna yang diterima. Role, account status, dan assignment tidak boleh diubah melalui endpoint ini.

### 5.3 Logout

Jika provider autentikasi menangani logout secara langsung di client, endpoint ini tidak diperlukan. Jika backend mengelola sesi, implementasi logout mengikuti mekanisme provider. Kedua pihak harus menyepakati mekanismenya saat setup autentikasi.

---

### 5.4 Daftar akun STAFF untuk ADMIN — Fase A

```http
GET /api/v1/admin/staff
```

Otorisasi: Bearer token atau cookie sesi; `requireAdmin` memverifikasi pengguna dengan role `ADMIN` dan `account_status = ACTIVE`. Role dan status berasal dari `public.users`. Repository selalu membatasi `role = STAFF`, termasuk ketika tidak ada filter status. Endpoint ini hanya membaca `public.users`; tidak mengambil data Supabase Auth dan tidak melakukan provisioning atau perubahan akun.

| Parameter | Default | Validasi |
|---|---|---|
| `search` | Tidak memfilter | Substring literal, case-insensitive, pada nama/email; trim, maksimal 120 karakter setelah trim. Huruf Unicode, combining marks, angka, spasi, `@`, `.`, `_`, `+`, apostrof lurus/lengkung, dan `-` diperbolehkan. Underscore diperlakukan literal, bukan wildcard. Kosong setelah trim berarti tanpa pencarian. |
| `status` | Semua status | Salah satu `ACTIVE`, `INACTIVE`, `PENDING_VERIFICATION`, `REJECTED`; nilai kosong/ALL ditolak. Ini status akun yang sudah ada pada schema, bukan status provisioning baru. |
| `page` | `1` | Digit desimal positif tanpa leading zero; offset akhir pagination harus safe integer. |
| `page_size` | `20` | Digit desimal positif, 1–100. |
| `sort_by` | `created_at` | `created_at`, `full_name`, `email`, `account_status`. |
| `sort_order` | `desc` | Tepat `asc` atau `desc`; tie-breaker `id ASC`. |

Semua parameter tidak dikenal, parameter berulang, nilai pagination kosong/non-integer, dan nilai sort di luar allowlist ditolak. Filter status, pencarian, dan pagination diterapkan pada database; pencarian nama/email memakai OR, digabung AND dengan role dan status. Page di luar hasil mengembalikan `data: []` dengan total yang tetap benar.

Contoh request:

```http
GET /api/v1/admin/staff?search=petugas&status=ACTIVE&page=1&page_size=20&sort_by=full_name&sort_order=asc
```

Respons `200 OK`:

```json
{
  "data": [
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "full_name": "Petugas Laboratorium",
      "email": "staff@example.test",
      "role": "STAFF",
      "account_status": "ACTIVE",
      "created_at": "2026-11-28T00:00:00Z",
      "updated_at": "2026-11-28T00:00:00Z"
    }
  ],
  "meta": {
    "request_id": "req_example",
    "pagination": { "page": 1, "page_size": 20, "total_items": 1, "total_pages": 1 }
  }
}
```

Daftar kosong: `data: []`, `total_items: 0`, `total_pages: 0`. Tidak ada `auth_provider_user_id`, password, token, metadata Auth, atau service-role key dalam respons.

| HTTP | Error code | Kondisi |
|---|---|---|
| 400 | `INVALID_REQUEST` | Query tidak valid; `error.details` berisi field yang ditolak. |
| 401 | `AUTH_REQUIRED` | Sesi hilang/tidak valid. |
| 403 | `FORBIDDEN` | Bukan ADMIN atau profil aplikasi tidak tersedia. |
| 403 | `ACCOUNT_NOT_ACTIVE` | Akun pemanggil tidak ACTIVE. |
| 500 | `DATABASE_ERROR` | Query database gagal; pesan generik tanpa detail internal. |
| 500 | `INTERNAL_ERROR` | Error tak terduga, memakai envelope aman yang tersedia. |

Semua error memakai `{ error: { code, message, details? }, meta: { request_id } }`. Fase A menyediakan GET. POST undangan tersedia pada Fase B (§5.5); edit nama dan aktivasi/nonaktivasi administratif lokal tersedia pada §5.9 (draft023).

Keputusan bisnis untuk Fase B: akun dibuat ADMIN melalui undangan email; STAFF menetapkan password sendiri; edit hanya nama lengkap; aktivasi awal setelah undangan diterima dan provisioning selesai; aktivasi kembali wajib login ulang; tidak ada self-registration STAFF atau eskalasi menjadi ADMIN. Keputusan ini belum mengaktifkan endpoint mutasi pada Fase A.

---

### 5.5 Undang STAFF — Fase B

```http
POST /api/v1/admin/staff
Idempotency-Key: <8–128 karakter A-Z/a-z/0-9/_/->
Content-Type: application/json
```

Otorisasi: `requireAdmin`, akun ADMIN ACTIVE; profil dan role dibaca dari database. Cookie request wajib Origin tepercaya; Bearer request tanpa Origin diizinkan untuk integrasi server. Origin yang ada harus cocok dengan `STAFF_INVITATION_ORIGIN`. Query string tidak diperbolehkan.

Payload hanya `{ "full_name": "Petugas Laboratorium", "email": "staff@example.test" }`. Nama di-trim, 2–120 karakter, tanpa karakter kontrol. Email di-trim/lowercase, maksimal 254 karakter dan lolos validasi email server. Field tambahan (termasuk role, password, status, Auth ID) ditolak. Nama/email tidak dapat diubah oleh request ulang pada key sama.

`202 Accepted` mengembalikan operasi provisioning yang masih pending; **tidak menjamin email sudah terkirim atau akun sudah aktif**. Periksa `status` dan `last_error`. Replay operasi yang sudah ACTIVE mengembalikan `200`.

```json
{
  "data": {
    "id": "11111111-1111-4111-8111-111111111111",
    "user_id": "22222222-2222-4222-8222-222222222222",
    "full_name": "Petugas Laboratorium",
    "email": "staff@example.test",
    "status": "INVITED",
    "last_error": null,
    "created_at": "2026-11-28T00:00:00Z",
    "updated_at": "2026-11-28T00:00:01Z"
  },
  "meta": { "request_id": "req_example" }
}
```

Status: `RESERVED` → `AUTH_READY` → `INVITED` → `ACCEPTED` → `ACTIVE`. `public.users.account_status` tetap `PENDING_VERIFICATION` sampai password berhasil disimpan dan transaksi aktivasi/audit berhasil. `last_error` hanya `AUTH_UNAVAILABLE`, `EMAIL_ALREADY_EXISTS`, `DATABASE_UNAVAILABLE`, atau null; tidak mengandung pesan mentah provider.

- Email yang ada di profil akun mana pun tidak dipromosikan atau diambil alih. Auth-only identity yang berbeda juga ditolak.
- Key yang sama + payload sama melanjutkan/mengembalikan operasi sama; key sama + payload berbeda: `409 IDEMPOTENCY_KEY_REUSED`.
- Reservasi email memakai unique constraint dan advisory lock. Worker memakai lease 3 menit dan fencing UUID. Request bersamaan dapat menerima `409 IN_PROGRESS`; muat ulang status dan lanjutkan operasi yang sama.
- Email bisa terkirim lebih dari sekali pada resend eksplisit; exactly-once lintas Auth dan PostgreSQL tidak dijanjikan. Akun tidak dibuat ulang karena Auth UUID telah ditetapkan sejak reservasi.
- Respons/audit tidak mengandung password, invitation token, onboarding cookie, Auth ID, lease, request hash, atau service key. Audit berisi operation ID, status sebelum/sesudah, status akun dan kode kegagalan aman.

### 5.6 Status dan retry provisioning — ADMIN ACTIVE

| Endpoint | Request | Respons |
|---|---|---|
| `GET /api/v1/admin/staff/provisioning` | Tanpa query | `200`, `data` array maksimum 50 operasi terbaru, urut created_at DESC/id ASC. Bukan envelope list berpagination. |
| `GET /api/v1/admin/staff/provisioning/{operation_id}` | UUID valid, tanpa query | `200`, summary operasi yang sama dengan §5.5. |
| `POST /api/v1/admin/staff/provisioning/{operation_id}/retry` | JSON `{}` atau `{ "resend": false }` | Melanjutkan tahap belum selesai; tidak otomatis mengirim ulang email yang sudah tercatat terkirim. |
| Endpoint retry yang sama | JSON `{ "resend": true }` | ADMIN secara eksplisit meminta email baru. Grant onboarding lama dicabut saat worker diklaim. Jika undangan telah diterima namun onboarding belum selesai, email recovery khusus melanjutkan operasi STAFF yang sama. |

Semua memakai requireAdmin; ID role ADMIN/KOMTING tidak dapat digunakan sebagai target STAFF. Retry pada operasi ACTIVE mengembalikan summary tanpa perubahan/password/email baru. Retry bukan endpoint aktivasi administratif. Lease yang belum berakhir menghasilkan `409 IN_PROGRESS`; tunggu sampai batas 3 menit bila worker sebelumnya timeout.

### 5.7 Penerimaan undangan dan pengaturan password

Halaman publik tetap: `/staff/invitation`. Template **Invite user** dan **Reset password** Supabase harus dikonfigurasi sebelum fitur diaktifkan, memakai URL fragment:

```text
<TRUSTED_ORIGIN>/staff/invitation#token_hash={{ .TokenHash }}&type=invite
<TRUSTED_ORIGIN>/staff/invitation#token_hash={{ .TokenHash }}&type=recovery
```

TRUSTED_ORIGIN adalah origin tetap yang disetujui, sama dengan `STAFF_INVITATION_ORIGIN`. Tidak memakai query token atau parameter `next` bebas. Hanya callback tersebut dimasukkan ke allowlist redirect Supabase. Halaman segera membuang fragment dengan history.replaceState, lalu mengirim token dalam body POST; token tidak disimpan di local/session storage atau log aplikasi.

| Endpoint | Otorisasi / payload | Respons |
|---|---|---|
| `POST /api/v1/staff-onboarding/accept` | Origin tepat; JSON `{ "token_hash": "...", "type": "invite" }` atau type recovery | `200 { data: { ready: true }, meta }`; cookie onboarding HttpOnly, SameSite=Strict, Secure di production, path `/api/v1/staff-onboarding`, 15 menit. |
| `GET /api/v1/staff-onboarding/status` | Cookie onboarding yang valid; tanpa query | `200 { data: { ready, completed, email }, meta }`. |
| `POST /api/v1/staff-onboarding/complete` | Origin tepat + cookie valid; JSON `{ "password": "..." }`, 12–128 karakter | `200 { data: { success: true, login_required: true }, meta }`; cookie dihapus. |

Mekanisme resmi `verifyOtp` memverifikasi invitation/recovery. Auth UUID dan metadata server-owned operation harus cocok dengan reservasi persisten; akun harus pernah diundang dan email terverifikasi. Sesi Auth yang diperoleh server tidak dikirim ke browser. Recovery hanya diterima untuk operasi undangan STAFF yang belum selesai; bukan jalur aktivasi akun biasa.

Cookie adalah grant acak 256-bit; database hanya menyimpan SHA-256 dan waktu kedaluwarsa. Backend memverifikasi grant, memperoleh lease, menyimpan password melalui Auth Admin API, lalu mengaktifkan profil STAFF dan audit dalam satu transaksi SQL. Jika Auth gagal, profil tetap pending. Jika SQL gagal setelah password tersimpan, profil tetap pending dan retry grant/lease dapat melanjutkan. Jika grant hilang/expired setelah token dikonsumsi, ADMIN dapat menggunakan retry dengan resend true. Setelah berhasil, STAFF login menggunakan password barunya.

Semua endpoint onboarding menolak field tambahan/query string. Tidak menerima role, user ID, atau status dari browser. Semua respons provisioning/onboarding menggunakan Cache-Control no-store dan Referrer-Policy no-referrer.

### 5.8 Error Fase B dan audit

Semua error memakai envelope standar `error` + `meta.request_id`:

| HTTP | Code | Kondisi |
|---|---|---|
| 400 | `INVALID_REQUEST` / `IDEMPOTENCY_KEY_REQUIRED` | Body/field/UUID/key/query tidak valid. |
| 401 | `AUTH_REQUIRED` / `INVITATION_INVALID` | Sesi ADMIN atau undangan/grant tidak valid. |
| 403 | `FORBIDDEN` / `ACCOUNT_NOT_ACTIVE` | Role/status/Origin tidak memenuhi syarat. |
| 404 | `NOT_FOUND` | Operasi provisioning tidak ditemukan. |
| 409 | `EMAIL_ALREADY_EXISTS`, `IDEMPOTENCY_KEY_REUSED`, `IN_PROGRESS`, `PROFILE_CONFLICT`, `INVITATION_INVALID` | Konflik identitas, replay, lease atau state. |
| 422 | `INVALID_REQUEST` / `INVALID_PASSWORD` | Nama/email/password tidak valid. |
| 503 | `STAFF_PROVISIONING_UNAVAILABLE` / `AUTH_UNAVAILABLE` | Feature flag/config/migrasi/provider belum tersedia; tidak membocorkan error internal. |

Kegagalan provider yang berhasil dicatat persisten dapat dikembalikan sebagai summary `202` dengan `last_error`, bukan 503. Jika pencatatan DB juga gagal, response 503 dan operasi dapat dipulihkan setelah lease kedaluwarsa.

Event audit: `STAFF_PROVISIONING_STARTED`, `STAFF_PROVISIONING_RETRIED`, `STAFF_AUTH_LINKED`, `STAFF_INVITATION_SENT`, `STAFF_PROVISIONING_FAILED`, `STAFF_INVITATION_ACCEPTED`, `STAFF_ONBOARDING_FAILED`, `STAFF_ACTIVATED`. Event aktivasi pertama bersumber onboarding STAFF terverifikasi; bukan perubahan administratif Fase C.

Fitur default nonaktif sampai `PINJAM_STAFF_INVITATIONS_ENABLED=true` dan origin dikonfigurasi. GET daftar STAFF Fase A tetap bekerja tanpa migrasi 018; endpoint provisioning mengembalikan 503 bila draft belum diterapkan.

---

### 5.9 Pengelolaan STAFF — Tahap4C (draft023, belum diterapkan remote)

ADMIN ACTIVE saja, target UUID **public.users.id** ber-role STAFF. Role, email, password, identitas Auth, akun ADMIN/KOMTING, dan status provisioning tidak dapat diedit melalui endpoint ini.

| Method / endpoint | JSON tepat (field lain ditolak) | Sukses |
|---|---|---|
| `PATCH /api/v1/admin/staff/{staff_id}` | `{ "full_name": "Nama Baru", "expected_value": "Nama Lama" }` | `200`, nama saja berubah; CAS nama lama wajib. |
| `POST /api/v1/admin/staff/{staff_id}/deactivate` | `{ "reason": "Alasan penonaktifan STAFF.", "confirmed": true }` | `200`, ACTIVE → INACTIVE. |
| `POST /api/v1/admin/staff/{staff_id}/activate` | `{ "reason": "Alasan aktivasi kembali STAFF.", "confirmed": true }` | `200`, INACTIVE → ACTIVE; `login_required: true`. |

Nama baru trim2–120 karakter Unicode tanpa control characters. Reason trim10–1000 tanpa control characters. Nama hanya dapat diubah pada akun ACTIVE/INACTIVE; PENDING_VERIFICATION/REJECTED ditolak, sehingga aktivasi awal tetap melewati onboarding018. `expected_value` dibandingkan persis. No-op409.

Semua mutasi wajib `Idempotency-Key` ASCII `[A-Za-z0-9_-]{8,128}`, JSON maksimal8192byte, tanpa query. Cookie browser wajib Origin sama dengan origin request; Bearer CLI tanpa Origin diperbolehkan. Respons `Cache-Control: no-store`. ADMIN diverifikasi ulang dan dikunci di SQL, target dikunci FOR UPDATE. Update, audit before/after, dan cache idempotency24jam atomik. Replay payload sama menghasilkan respons yang sama; payload berbeda/expired409. Timeout ambigu: GET daftar/detail yang tersedia dan diagnosis, lalu replay key sama; tidak otomatis key baru atau retry mutasi.

Contoh bentuk `data` (envelope sukses tetap `data` + `meta.request_id`):

```json
{"staff":{"id":"11111111-1111-4111-8111-111111111112","full_name":"Nama STAFF","email":"staff@example.test","role":"STAFF","account_status":"ACTIVE","created_at":"2026-11-29T00:00:00Z","updated_at":"2026-11-29T01:00:00Z"},"login_required":true,"audit_log_id":"55555555-5555-4555-8555-555555555555"}
```

Event baru `STAFF_NAME_UPDATED`, `STAFF_DEACTIVATED`, `STAFF_REACTIVATED`. Audit lama append-only. Tidak ada secret, AMR, cutoff, generation, atau Auth UUID dalam DTO mutasi ini.

**Kontrol akses STAFF:** status aplikasi public.users menjadi sumber otorisasi; tidak memanggil Auth ban/reset/revoke. Setiap transisi status menaikkan generation dan cutoff login. Setelah reaktivasi, API membaca AMR `password.timestamp` dari `getClaims()` SDK yang diverifikasi dan sub harus sama dengan hasil `getUser()`. Waktu login harus ≥ cutoff dan tidak di masa depan; RPC memeriksa ulang status, identity mapping, dan generation. RLS menerapkan pemeriksaan setara pada signed JWT. Refresh token baru dengan `iat` baru **tidak** memenuhi kewajiban login ulang bila AMR password masih lama. Claim hilang/malformed ditolak. ADMIN/KOMTING dan STAFF lama generation0 kompatibel. Cutoff dinaikkan ke detik berikutnya agar login pra-transisi di detik sama ditolak; pengguna yang mencoba tepat saat perubahan dapat perlu mengulang setelah satu detik. UAT testing berikutnya perlu membuktikan claim password bertimestamp pada versi Auth proyek dan jam Auth/DB sinkron.

Ini pemblokiran akses PINJAM, bukan invalidasi sesi global Supabase Auth: SDK Auth dapat tetap mengenali JWT akun INACTIVE, sedangkan API/RLS operasional menolaknya. Jangan gunakan `auth.getUser()` saja untuk memberi hak operasional.

| HTTP | Error baru/terkait |
|---|---|
| 400 | INVALID_REQUEST, IDEMPOTENCY_KEY_REQUIRED |
| 401 / 403 | AUTH_REQUIRED; FORBIDDEN; ACCOUNT_NOT_ACTIVE |
| 404 | NOT_FOUND (termasuk target ADMIN/KOMTING) |
| 409 | STATE_CONFLICT, NO_CHANGE, IDEMPOTENCY_KEY_REUSED, IDEMPOTENCY_KEY_EXPIRED, TRANSACTION_CONFLICT |
| 503 | TRANSACTION_SERVICE_UNAVAILABLE (RPC/schema belum terpasang, tanpa fallback REST DML) |
| 500 | DATABASE_ERROR (detail internal disembunyikan) |

### 5.10 Master kelas dan periode akademik — keputusan pengguna Tahap4C (draft024)

Keduanya master mandiri. Tidak ada relasi wajib kelas↔periode, rollover otomatis, satu periode aktif global, larangan overlap antarperiode, atau perubahan assignment saat periode berubah. Status ACTIVE berarti entri katalog aktif, bukan otomatis periode kalender yang sedang berlangsung. Tidak tersedia DELETE; riwayat tetap dipertahankan.

| Endpoint ADMIN ACTIVE | Method | Request / data |
|---|---|---|
| `/api/v1/admin/classes` | GET | List/pagination standar; DTO `id,name,status,created_at,updated_at`. |
| `/api/v1/admin/classes` | POST | `{ "name":"IF-01", "status":"ACTIVE" }`. |
| `/api/v1/admin/classes/{class_id}` | PATCH | Seluruh field POST + `expected_updated_at` persis dari GET. |
| `/api/v1/admin/academic-periods` | GET | List/pagination; DTO `id,code,label,starts_on,ends_on,status,created_at,updated_at`. |
| `/api/v1/admin/academic-periods` | POST | `{ "code":"2026_GANJIL", "label":"Semester Ganjil", "starts_on":"2026-08-01", "ends_on":"2027-01-31", "status":"ACTIVE" }`. |
| `/api/v1/admin/academic-periods/{period_id}` | PATCH | Seluruh field POST + `expected_updated_at` persis dari GET; code tetap. |

POST/PATCH200 memakai `data: { record: DTO, audit_log_id: UUID }`. GET memakai `data: DTO[]` dan `meta.pagination {page,page_size,total_items,total_pages}`. Empty data[]/total_pages0. Mutasi memakai batas body/Origin/idempotency/timeout/atomicity §5.9. Timestamp CAS jangan dibulatkan melalui JavaScript Date (preservasi microsecond dari server). Nama/label trim, tanpa control characters. Nama kelas1–120, unik case-insensitive berdasarkan lower(btrim(name)); code periode uppercase2–40 ASCII `[A-Z0-9][A-Z0-9_-]{1,39}`, unik dan immutable; label2–120; rentang tanggal ISO YYYY-MM-DD benar secara kalender, ends_on≥starts_on. Timestamp UTC, batas periode berupa tanggal, tidak menggerakkan booking/loan.

Kelas yang sudah dipakai pada riwayat assignment/pengajuan tidak boleh diganti identitas kanoniknya (`409 CLASS_IN_USE`); koreksi kapitalisasi masih identitas sama. Penonaktifan kelas dengan assignment ACTIVE atau pengajuan pending ditolak CLASS_IN_USE. Tidak ada cascade/nonaktivasi assignment. Trigger SQL membatasi assignment aktif/pengajuan baru ke kelas ACTIVE, dengan lock katalog untuk melindungi race terhadap penonaktifan. Histori class_name tidak di-rewrite. Pengajuan ke kelas tidak dikenal/nonaktif `422 CLASS_NOT_ACTIVE`. Saat migrasi hanya katalog baru diisi dari nama historis existing sebagai ACTIVE; riwayat/users/booking/loan tidak diubah. Data lama tidak dipaksa memenuhi panjang input baru. Periode awal kosong.

Query GET kedua master: `search` literal substring case-insensitive (nama kelas/label periode, max120, menolak control/asterisk), `status=ACTIVE|INACTIVE` opsional; `page=1`, `page_size=20` (1–100), digit positif tanpa leading zero dan safe offset. `sort_order=asc|desc` defaultdesc; kelas `sort_by=name|created_at|status` defaultname; periode `code|label|starts_on|created_at|status` defaultstarts_on; tie-break idASC. Unknown/duplicate query ditolak400. `%`, `_`, backslash dicari sebagai literal.

`GET /api/v1/classes` memberikan selector kelas ACTIVE untuk akun ACTIVE KOMTING/STAFF/ADMIN; tidak memerlukan assignment aktif dan tidak menerima parameter status. Query/pagination kelas di atas berlaku. Tidak ada akses tabel langsung anon/authenticated, termasuk periode; SELECT service_role dan mutasi hanya RPC server. Tidak ada pemanggilan provider Auth.

Event audit master: `CLASS_MANAGED`, `ACADEMIC_PERIOD_MANAGED`, before/after/actor/request_id atomik. Tambahan error409 `DUPLICATE` (nama/code), `CLASS_IN_USE`, `STATE_CONFLICT` (CAS stale atau code periode berubah), `NO_CHANGE`; error umum §5.9 berlaku. Integrasi frontend memakai AdminService/apiServices; form master/edit/status adalah pekerjaan handoff frontend, tidak diimplementasikan oleh Tahap4C backend.

---

## 6. Endpoint — Pendaftaran dan verifikasi komting

Catatan Tahap4C/draft024: pengajuan existing kini memakai `rpc_komting_submit_application`, bukan REST insert terpisah. Identitas pengguna berasal dari sesi dan diverifikasi role KOMTING ACTIVE di SQL; status pending/kelas ACTIVE dan keunikan pending per pengguna dicek ulang di bawah lock. Klasifikasi NEW/REPLACEMENT dihitung di SQL. Pengajuan, audit dan event `KOMTING_APPLICATION_SUBMITTED` outbox commit atomik (PRD§12.8); recipient dari public.users, payload tanpa dokumen identitas. Template acknowledgement tersedia pada consumer existing.

Tidak ada Idempotency-Key baru pada kontrak multipart pengajuan. Duplicate pending409 `APPLICATION_ALREADY_EXISTS`; untuk hasil respons ambigu, baca status pengajuan sebelum mencoba kembali. RPC/schema belum ada503 `TRANSACTION_SERVICE_UNAVAILABLE`, tanpa fallback DML. Network/timeout tanpa hasil yang dapat dipastikan503 `TRANSACTION_OUTCOME_UNKNOWN`; tidak menghapus private upload secara otomatis karena mungkin direferensikan pengajuan committed. Untuk error SQL yang pasti rollback, cleanup upload existing tetap digunakan. Verifikasi dan cleanup file orphan dilakukan terpisah sesudah hasil dipastikan, tanpa mengekspos storage key di respons baru.


### 6.1 Mengajukan pendaftaran

```http
POST /api/v1/komting/applications
Content-Type: multipart/form-data
```

Field:
- `full_name`
- `email`
- `student_id`
- `class_name`
- `identity_photo` — file gambar

Response `201`:

```json
{
  "data": {
    "application_id": "application_opaque",
    "status": "PENDING_VERIFICATION",
    "submitted_at": "2026-11-26T10:00:00Z"
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Aturan:
- Pendaftaran diproses sebagai pengajuan, bukan langsung mengaktifkan role komting.
- Hanya ADMIN yang dapat menyetujui atau menolak.
- Jika kelas sudah memiliki komting aktif, pengajuan diklasifikasikan sebagai permintaan penggantian.
- Satu mahasiswa tidak boleh memiliki lebih dari satu penugasan komting aktif.
- Mahasiswa yang pernah nonaktif boleh mengajukan kembali.
- Foto identitas disimpan privat dan tetap tersedia setelah verifikasi; akses dibatasi untuk petugas ADMIN yang berwenang.
- Tidak ada face recognition.

### 6.2 Melihat status pengajuan sendiri

```http
GET /api/v1/komting/applications/me
```

### 6.3 Daftar pengajuan untuk ADMIN

```http
GET /api/v1/admin/komting/applications?status=PENDING_VERIFICATION&page=1&page_size=20
```

Response item dapat mencakup informasi pengajuan dan metadata foto, tetapi file foto hanya boleh diakses melalui mekanisme privat yang diotorisasi.

### 6.4 Detail pengajuan

```http
GET /api/v1/admin/komting/applications/{application_id}
```

### 6.5 Menyetujui pengajuan

```http
POST /api/v1/admin/komting/applications/{application_id}/approve
```

Request:

```json
{
  "admin_note": "Dokumen telah diverifikasi."
}
```

Response `200`:

```json
{
  "data": {
    "application_id": "application_opaque",
    "status": "APPROVED",
    "assignment": {
      "id": "assignment_opaque",
      "status": "ACTIVE",
      "class_name": "IF-01"
    }
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

### 6.6 Menolak pengajuan

```http
POST /api/v1/admin/komting/applications/{application_id}/reject
```

Request:

```json
{
  "reason": "Dokumen tidak sesuai."
}
```

Penolakan harus menyimpan alasan dan mengirim pemberitahuan kepada pemohon.

### 6.7 Mengelola pergantian komting

```http
POST /api/v1/admin/komting/applications/{application_id}/approve-replacement
```

Request:

```json
{
  "admin_note": "Pergantian disetujui."
}
```

Aturan:
- Pengajuan pengganti tidak langsung menonaktifkan komting lama sebelum pergantian dapat diselesaikan.
- Jika pengajuan ditolak, komting lama tetap aktif.
- Jika disetujui, pergantian assignment dilakukan secara atomik: assignment lama nonaktif dan assignment baru aktif.
- Sistem mengirim email singkat kepada komting lama.
- ADMIN dapat melanjutkan pergantian jika komting lama tidak merespons, dengan peringatan dan audit.
- Backend harus mencegah dua assignment aktif untuk kelas yang sama.

**Catatan kontrak:** mekanisme respons komting lama (misalnya konfirmasi atau batas waktu) belum ditetapkan secara rinci di PRD. Backend dan frontend tidak boleh mengarang alur persetujuan mandiri; keputusan final berada pada ADMIN. Detail UI dan tenggat perlu dipastikan sebelum fitur ini diimplementasikan.

### 6.8 Menonaktifkan komting

```http
POST /api/v1/admin/komting/assignments/{assignment_id}/deactivate
```

Request:

```json
{
  "reason": "Pergantian pengurus kelas."
}
```

Aturan:
- Booking yang belum diambil dibatalkan.
- Loan aktif tetap berjalan sampai pengembalian normal.
- Komting yang nonaktif tidak dapat membuat booking.
- Semua pembatalan dan perubahan dicatat di audit log.

### 6.9 Daftar penugasan komting

```http
GET /api/v1/admin/komting/assignments
```

Otorisasi: `ADMIN` (Wajib)

Query parameters:
- `page` (integer, default: `1`): Nomor halaman.
- `page_size` (integer, default: `20`, max: `100`): Ukuran halaman.
- `status` (string, opsional): Filter status (`ACTIVE`, `INACTIVE`, `REPLACED`).
- `class_name` (string, opsional): Filter nama kelas (substring / case-insensitive).
- `search` (string, opsional): Pencarian substring pada `class_name`, `user_name`, atau `user_email`.
- `sort_by` (string, default: `started_at`): Kolom pengurutan (`started_at`, `created_at`, `class_name`, `status`).
- `sort_order` (string, default: `desc`): Arah pengurutan (`asc`, `desc`).

Response `200 OK`:

```json
{
  "data": [
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "user_id": "22222222-2222-4222-8222-222222222222",
      "user_name": "Keegan Mahasiswa",
      "user_email": "keegan@student.unhas.ac.id",
      "student_id": "D121211001",
      "class_name": "IF-01",
      "status": "ACTIVE",
      "started_at": "2026-11-26T10:00:00.000Z",
      "ended_at": null,
      "end_reason": null,
      "active_loans_count": 1,
      "active_bookings_count": 0,
      "created_at": "2026-11-26T10:00:00.000Z"
    }
  ],
  "meta": {
    "request_id": "req_01jf8b9z8v7e8g9h0j1k2l3m4n",
    "pagination": {
      "page": 1,
      "page_size": 20,
      "total_items": 1,
      "total_pages": 1
    }
  }
}
```

Error:
- `401 AUTH_REQUIRED`: Pengguna belum login.
- `403 FORBIDDEN`: Bukan role ADMIN.
- `400 INVALID_REQUEST`: Format parameter angka tidak valid atau filter status tidak dikenali.

### 6.10 Detail penugasan komting

```http
GET /api/v1/admin/komting/assignments/{assignment_id}
```

Otorisasi: `ADMIN` (Wajib)

Path parameter:
- `assignment_id` (string, UUIDv4): Pengidentifikasi unik penugasan komting.

Response `200 OK`:

```json
{
  "data": {
    "id": "11111111-1111-4111-8111-111111111111",
    "class_name": "IF-01",
    "status": "ACTIVE",
    "started_at": "2026-11-26T10:00:00.000Z",
    "ended_at": null,
    "end_reason": null,
    "user": {
      "id": "22222222-2222-4222-8222-222222222222",
      "full_name": "Keegan Mahasiswa",
      "email": "keegan@student.unhas.ac.id",
      "student_id": "D121211001",
      "role": "KOMTING",
      "account_status": "ACTIVE"
    },
    "created_by": {
      "id": "33333333-3333-4333-8333-333333333333",
      "full_name": "Administrator Akademik"
    },
    "ended_by": null,
    "active_loans": [
      {
        "id": "44444444-4444-4444-8444-444444444444",
        "asset_code": "PRJ-CONC-001",
        "projector_name": "Epson EB-E500 (Unit 1)",
        "borrowed_at": "2026-11-27T08:30:00.000Z",
        "due_at": "2026-11-27T16:00:00.000Z",
        "status": "ACTIVE"
      }
    ],
    "active_bookings": [],
    "class_history": [
      {
        "id": "00000000-0000-4000-8000-000000000000",
        "user_id": "55555555-5555-4555-8555-555555555555",
        "user_name": "Komting Pendahulu",
        "status": "REPLACED",
        "started_at": "2026-08-01T08:00:00.000Z",
        "ended_at": "2026-11-26T10:00:00.000Z",
        "end_reason": "Pergantian semester genap"
      }
    ],
    "created_at": "2026-11-26T10:00:00.000Z",
    "updated_at": "2026-11-26T10:00:00.000Z"
  },
  "meta": {
    "request_id": "req_01jf8b9z8v7e8g9h0j1k2l3m4n"
  }
}
```

Error:
- `400 INVALID_PARAMETER`: Format `assignment_id` bukan UUID valid.
- `401 AUTH_REQUIRED`: Pengguna belum login.
- `403 FORBIDDEN`: Bukan role ADMIN.
- `404 ASSIGNMENT_NOT_FOUND`: Penugasan komting tidak ditemukan.

---

## 7. Endpoint — Dashboard dan data referensi

### 7.1 Dashboard komting

```http
GET /api/v1/komting/dashboard
```

Dapat mengembalikan ringkasan:
- assignment aktif dan kelas,
- booking aktif,
- loan aktif,
- riwayat terbaru,
- status atau pengingat yang relevan.

### 7.2 Daftar proyektor

```http
GET /api/v1/projectors?physical_status=AVAILABLE&page=1&page_size=20
```

KOMTING hanya menerima data yang aman untuk ditampilkan. STAFF dan ADMIN dapat menerima detail operasional sesuai hak akses.

### 7.3 Detail proyektor

```http
GET /api/v1/projectors/{projector_id}
```

### 7.4 Dashboard operasional STAFF/ADMIN

```http
GET /api/v1/staff/dashboard
```

Ringkasan dapat mencakup booking hari ini, pickup yang menunggu, loan aktif, keterlambatan, dan unit maintenance.

---

## 8. Endpoint — Booking

### 8.1 Memeriksa ketersediaan

```http
GET /api/v1/availability?projector_id=projector_opaque&date=2026-11-27
```

Response `200`:

```json
{
  "data": {
    "projector_id": "projector_opaque",
    "date": "2026-11-27",
    "is_bookable": true,
    "physical_status": "AVAILABLE",
    "operating_hours": {
      "opens_at": "08:00:00",
      "closes_at": "17:00:00",
      "early_pickup_allowed_at": "07:45:00"
    },
    "message": null
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Pemeriksaan ketersediaan hanya informasi awal. Backend wajib memvalidasi ulang seluruh kondisi saat booking dibuat karena kondisi dapat berubah setelah pengecekan.

### 8.2 Membuat booking

```http
POST /api/v1/bookings
Idempotency-Key: <unique-client-generated-key>
```

Request:

```json
{
  "projector_id": "projector_opaque",
  "booking_date": "2026-11-27",
  "start_time": "09:00:00",
  "estimated_return_at": "2026-11-27T04:00:00Z"
}
```

Response `201`:

```json
{
  "data": {
    "id": "booking_opaque",
    "booking_code": "BKG-20261127-001",
    "status": "CONFIRMED",
    "projector_id": "projector_opaque",
    "booking_date": "2026-11-27",
    "start_time": "09:00:00",
    "estimated_return_at": "2026-11-27T04:00:00Z",
    "pickup_window": {
      "opens_at": "2026-11-27T01:30:00Z",
      "closes_at": "2026-11-27T02:15:00Z"
    }
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Aturan wajib backend:
1. Hanya komting berstatus aktif yang dapat booking.
2. Booking hanya untuk hari ini atau besok berdasarkan `Asia/Jakarta`.
3. Waktu lampau ditolak.
4. Waktu mulai dan estimasi kembali dapat dipilih per menit, tidak dibatasi interval tetap.
5. Estimasi kembali harus setelah waktu mulai, pada tanggal kalender yang sama, dan dalam jam operasional.
6. Satu komting hanya boleh memiliki satu booking aktif dan satu loan aktif pada satu waktu.
7. Booking otomatis berstatus `CONFIRMED` jika seluruh validasi berhasil.
8. Ketersediaan unit diperiksa dan dikunci secara transaksional saat pembuatan booking.
9. Booking besok boleh dibuat meskipun unit masih dipinjam hari ini, karena merupakan tanggal kalender berbeda.
10. Pada pukul 00:00 `Asia/Jakarta` saat tanggal booking dimulai, jika unit secara fisik belum `AVAILABLE`, booking terkait dibatalkan otomatis dan komting diberi email.
11. Status fisik unit `BORROWED` tidak berubah menjadi `AVAILABLE` hanya karena estimasi kembali terlewati.

### 8.3 Daftar booking milik komting

```http
GET /api/v1/komting/bookings?status=CONFIRMED&page=1&page_size=20
```

### 8.4 Detail booking milik komting

```http
GET /api/v1/komting/bookings/{booking_id}
```

### 8.5 Membatalkan booking

```http
POST /api/v1/komting/bookings/{booking_id}/cancel
```

Request:

```json
{
  "reason": "Rencana peminjaman dibatalkan."
}
```

Backend memvalidasi apakah status booking masih dapat dibatalkan. Aturan pembatalan oleh komting harus mengikuti PRD dan tidak boleh mengubah booking yang sudah `FULFILLED` menjadi pembatalan; transaksi yang sudah diambil harus diselesaikan melalui return.

### 8.6 Daftar booking operasional

```http
GET /api/v1/staff/bookings?date=2026-11-27&status=CONFIRMED&page=1&page_size=20
```

### 8.7 Detail booking operasional

```http
GET /api/v1/staff/bookings/{booking_id}
```

---

## 9. Endpoint — Pickup dan QR

### 9.1 Membuat atau mengambil QR token booking

```http
GET /api/v1/komting/bookings/{booking_id}/qr
```

Response `200`:

```json
{
  "data": {
    "qr_payload": "opaque-random-token",
    "expires_at": "2026-11-27T02:15:00Z"
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Ketentuan:
- QR berisi token opaque, bukan PII atau data sensitif.
- Token harus sulit ditebak, divalidasi server, dan memiliki masa berlaku sesuai kebutuhan booking.
- QR yang ditampilkan frontend tidak boleh menjadi bukti final bahwa pickup/return berhasil.

### 9.2 Memvalidasi hasil scan QR

```http
POST /api/v1/staff/qr/validate
```

Request:

```json
{
  "qr_payload": "opaque-random-token",
  "action": "PICKUP"
}
```

`action`: `PICKUP` atau `RETURN` untuk STAFF/ADMIN. `LATE_PICKUP` hanya ADMIN dan menghasilkan bentuk eligibility pada §9.4, bukan konfirmasi pickup.

Response `200`:

```json
{
  "data": {
    "valid": true,
    "action": "PICKUP",
    "transaction": {
      "booking_id": "booking_opaque",
      "booking_code": "BKG-20261127-001",
      "komting_name": "Nama Komting",
      "class_name": "IF-01",
      "projector_name": "Epson EB-X500",
      "status": "CONFIRMED"
    },
    "requires_confirmation": true
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Validasi QR tidak mengubah status transaksi.

### 9.3 Konfirmasi pickup

```http
POST /api/v1/staff/bookings/{booking_id}/pickup
Idempotency-Key: <unique-client-generated-key>
```

Request:

```json
{
  "qr_payload": "opaque-random-token",
  "confirmed": true,
  "received_by": "KOMTING",
  "representative_name": null,
  "note": null
}
```

Jika diambil oleh perwakilan:

```json
{
  "qr_payload": "opaque-random-token",
  "confirmed": true,
  "received_by": "REPRESENTATIVE",
  "representative_name": "Nama Perwakilan",
  "note": null
}
```

Response `200`:

```json
{
  "data": {
    "booking": {
      "id": "booking_opaque",
      "status": "FULFILLED"
    },
    "loan": {
      "id": "loan_opaque",
      "status": "ACTIVE",
      "picked_up_at": "2026-11-27T02:00:00Z"
    },
    "projector": {
      "id": "projector_opaque",
      "physical_status": "BORROWED"
    }
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Aturan:
- Pickup normal hanya dapat dilakukan pada rentang waktu yang diizinkan: 30 menit sebelum waktu mulai sampai 15 menit setelah waktu mulai.
- Batas paling awal adalah waktu yang lebih akhir antara jam layanan yang berlaku dan waktu mulai booking dikurangi 30 menit.
- Jam operasional standar dimulai pukul 08:00; sistem mengizinkan pickup mulai 07:45 tanpa konfirmasi ADMIN.
- Jika ADMIN membuka lebih awal, misalnya 07:00, pickup paling awal adalah 07:30.
- Jika belum diambil sampai 15 menit setelah waktu mulai, booking menjadi `EXPIRED`.
- Scan QR saja tidak mengonfirmasi pickup.
- Konfirmasi pickup harus atomik: booking menjadi `FULFILLED`, loan dibuat `ACTIVE`, dan unit menjadi `BORROWED`.
- Backend wajib mencegah pickup ganda.

---

### 9.4 ADMIN late pickup — D4–D8, draft020 lokal

Seluruh endpoint pada bagian ini memerlukan ADMIN ACTIVE; actor berasal dari sesi dan diperiksa kembali di SQL. Draft019 dan020 harus ditinjau/dipasang sebelum fitur tersedia. Tidak ada delegasi grant ke STAFF atau perubahan status melalui endpoint corrections.

#### Preview eligibility (READ-ONLY)

```http
POST /api/v1/admin/bookings/{booking_id}/late-pickup/preview
Content-Type: application/json
```

```json
{ "qr_payload": "opaque-original-qr-payload" }
```

Alternatif scanner: `POST /api/v1/staff/qr/validate` dengan `{ "action": "LATE_PICKUP", "qr_payload": "opaque-original-qr-payload" }`, hanya ADMIN. STAFF yang mencoba action ini mendapat403. POST dipakai agar credential QR tidak muncul di URL; preview tidak membuat authorization/audit/idempotency/loan atau mengubah status.

HTTP200 envelope standar berisi `{ eligible, reasons: string[], booking_id, server_time, deadline_at?, requires_confirmation: true }`. Jika eligible, reasons kosong dan deadline_at tersedia. Jika tidak, reasons memuat kode penolakan; missing booking404 dan gagal otorisasi401/403 tetap error envelope. Preview tidak menjamin POST berikutnya berhasil: server selalu revalidasi setelah lock. Semua response endpoint ADMIN ini no-store/no-referrer.

#### Konfirmasi sekaligus otorisasi

```http
POST /api/v1/admin/bookings/{booking_id}/late-pickup
Content-Type: application/json
Idempotency-Key: late_demo_0001
```

```json
{
  "reason": "Unit sudah diperiksa dan keterlambatan pickup diizinkan.",
  "confirmed": true,
  "qr_payload": "opaque-original-qr-payload",
  "received_by": "REPRESENTATIVE",
  "representative_name": "Nama Penerima",
  "note": "Catatan serah terima opsional"
}
```

Reason setelah trim10–1000 Unicode code points; QR nonempty maksimum4096; nama perwakilan wajib1–255 bila received_by=REPRESENTATIVE. Untuk KOMTING, nama perwakilan harus kosong/null/absen. Note opsional/null, trim maksimum2000. Unknown keys, role/actor/override/status/projector/time fields, confirmed selain true, query parameters, tipe salah, NUL/Unicode malformed dan body di atas64KiB ditolak400. Key wajib8–128 `[A-Za-z0-9_-]`. Browser/cookie POST wajib same-origin; CLI Bearer tanpa Origin diperbolehkan.

Eligibility yang diputuskan ulang di database:
- Booking hari ini Asia/Jakarta, status CONFIRMED atau EXPIRED, tanpa pembatalan eksplisit/loan sebelumnya; CANCELLED/FULFILLED tidak eligible.
- Waktu aktual sesudah akhir toleransi, tidak sebelum pickup_window_start_at, dan sebelum minimum estimated_return_at, tutup layanan snapshot, serta tengah malam berikutnya. Snapshot tutup harus valid/non-NULL. Tidak mengubah window/estimasi historis.
- Peminjam KOMTING ACTIVE, assignment ACTIVE, tanpa loan ACTIVE atau booking CONFIRMED lain.
- Unit aktif AVAILABLE, tanpa loan ACTIVE/maintenance IN_PROGRESS; tidak ada booking CONFIRMED lain yang overlap `[server_now, estimated_return_at)`.
- QR asli untuk booking tersebut, hash cocok, scope PICKUP_AND_RETURN, tidak revoked, belum dipakai atau terikat loan. Expiry pickup saja boleh dikecualikan; revoked tidak pernah dipulihkan.

Satu transaksi menghasilkan booking FULFILLED, loan ACTIVE, unit BORROWED, satu row late_pickup_authorizations yang sudah consumed, QR terikat/consumed, dua audit (`LATE_PICKUP_AUTHORIZED`, `LOAN_PICKUP_CONFIRMED`), satu outbox LOAN_STARTED dan cache respons idempotency. Tidak mengirim email sinkron. Response HTTP200:

```json
{
  "data": {
    "booking": { "id": "booking_uuid", "status": "FULFILLED" },
    "loan": { "id": "loan_uuid", "status": "ACTIVE", "picked_up_at": "server_utc_timestamp" },
    "projector": { "id": "projector_uuid", "physical_status": "BORROWED" },
    "authorization": { "id": "authorization_uuid", "mode": "IMMEDIATE_SINGLE_USE", "authorized_at": "server_utc_timestamp", "consumed_at": "server_utc_timestamp" },
    "audit_log_ids": ["authorization_audit_uuid", "pickup_audit_uuid"]
  },
  "meta": { "request_id": "req_example" }
}
```

Authorization bukan bearer token atau izin yang dapat dipakai nanti. Binding booking/QR/loan/actor dan issuing transaction diperiksa SQL guard serta deferred constraint. Replay tidak mengonsumsi authorization ulang. Status EXPIRED langsung ke FULFILLED secara atomik, tanpa revival CONFIRMED. Audit expiry lama tidak ditimpa.

Idempotency atomik: scope actor+route+booking+key; canonical payload memasukkan hash QR, bukan payload mentah. Replay identik mengembalikan data/audit IDs yang sama meskipun loan kemudian sudah RETURNED. Key beda payload409; record lewat24jam409 expired, tanpa cleanup/reuse otomatis. SQL lock_timeout5detik dan timeout request RPC15detik; timeout transport tidak membuktikan rollback. Diagnosis READ-ONLY kemudian replay key sama; tidak retry otomatis dengan key baru. RPC tidak tersedia503, tanpa fallback REST DML; booking creation/pickup/return yang terkait juga tidak lagi fallback jika RPC hilang.

| HTTP | Code | Kondisi |
|---|---|---|
|400|INVALID_REQUEST|Body/key/UUID/confirmed/field/tipe/ukuran tidak valid|
|401/403|AUTH_REQUIRED / FORBIDDEN / ACCOUNT_NOT_ACTIVE|Sesi, role ADMIN, atau status actor/peminjam tidak sesuai|
|403|KOMTING_ASSIGNMENT_REQUIRED|Assignment tidak aktif|
|404|BOOKING_NOT_FOUND|Booking tidak ada|
|409|LATE_PICKUP_NOT_ELIGIBLE|Status/tanggal/batas awal/pembatalan/snapshot tidak memenuhi syarat|
|409|LATE_PICKUP_WINDOW_CLOSED|Sudah mencapai estimasi/tutup/hari berikutnya|
|409|ACTIVE_LOAN_EXISTS / ACTIVE_BOOKING_EXISTS / PROJECTOR_NOT_AVAILABLE / BOOKING_CONFLICT|Konflik peminjam/unit/jadwal|
|422|QR_INVALID / QR_EXPIRED|QR salah atau revoked; expiry waktu hanya dikecualikan melalui transaksi ini|
|409|QR_ACTION_MISMATCH|QR/loan sudah diproses atau relasi tidak sesuai|
|409|IDEMPOTENCY_KEY_REUSED / IDEMPOTENCY_KEY_EXPIRED|Payload berbeda / cache expired|
|409|TRANSACTION_CONFLICT|Race/lock timeout/constraint conflict; fetch ulang dan diagnosis|
|503|TRANSACTION_SERVICE_UNAVAILABLE|RPC tidak tersedia atau hasil kosong/ambigu|
|500|DATABASE_ERROR|Error tak dikenal, pesan SQL/provider tidak dibocorkan|

### 9.5 QR untuk presentasi terlambat dan return

GET QR booking milik komting tetap READ-ONLY: tidak membuat/mengganti/revive token atau status. QR EXPIRED/CONFIRMED yang sudah melewati pickup expiry dapat ditampilkan hanya bila RPC eligibility untuk pemilik masih memenuhi syarat late pickup; tetap memerlukan konfirmasi ADMIN §9.4. Token revoked tidak ditampilkan. Hash/payload asli diverifikasi, tidak diganti untuk memperpanjang expiry.

Setelah pickup, gunakan QR asli yang sama. `expires_at` menandai masa berlaku pickup; RETURN dapat diterima sesudahnya bila token non-revoked, scope RETURN/PICKUP_AND_RETURN, sudah pickup, belum return, loan_id/booking_id tepat dan loan ACTIVE. Scan tetap READ-ONLY; konfirmasi return memerlukan pemeriksaan/evidence/otorisasi STAFF/ADMIN normal. SQL guard memeriksa final loan RETURNED dan inspection dengan timestamp return yang sama. Tidak ada auto-return atau pelepasan BORROWED berdasarkan waktu.

GET/inisiasi QR loan mengembalikan payload asli yang cocok dengan hash (deterministic HMAC atau cache historis terverifikasi); tidak merakit `pinjam://...` atau memakai hash sebagai credential. Jika payload asli tidak dapat diverifikasi, QR_NOT_FOUND dan tidak melakukan regenerasi. Pada return summary, qr_status.valid mengacu eligibility RETURN, is_expired tetap informasi expiry pickup; expiry_applies_to="PICKUP" menjelaskannya. Jangan menonaktifkan return hanya karena is_expired=true.

---

## 10. Endpoint — Loan dan pengembalian

### 10.1 Daftar loan aktif untuk operasional

```http
GET /api/v1/staff/loans?status=ACTIVE&page=1&page_size=20
```

### 10.2 Detail loan

```http
GET /api/v1/staff/loans/{loan_id}
```

### 10.3 Konfirmasi pengembalian

```http
POST /api/v1/staff/loans/{loan_id}/return
Idempotency-Key: <unique-client-generated-key>
Content-Type: multipart/form-data
```

Field:
- `qr_payload`
- `confirmed=true`
- `returned_by` — `KOMTING` atau `REPRESENTATIVE`
- `representative_name` — wajib jika `returned_by=REPRESENTATIVE`
- `projector_condition` — `NORMAL` atau `DAMAGED`
- `accessories_condition` — `COMPLETE` atau `INCOMPLETE`
- `note` — opsional
- `evidence_photo` — wajib jika kondisi rusak atau aksesori tidak lengkap

Validasi transport dan idempotency return (remediasi lokal Langkah 30):

- Multipart wajib memuat tepat satu field `confirmed` dengan nilai teks literal `true`. JSON wajib memuat boolean `true`; string, angka, `false`, dan field yang hilang ditolak `400 INVALID_REQUEST` sebelum reservasi/upload/RPC.
- `Idempotency-Key` wajib 8–128 karakter `[A-Za-z0-9_-]`, tanpa trim. Semua validasi input dan isi gambar (JPEG/PNG/WebP, maksimum 5 MiB) dilakukan sebelum mutasi.
- Identitas request menggunakan nilai field yang dinormalisasi, hash QR, dan SHA-256 **isi biner** foto. Nama file, batas multipart, request ID, dan generated Storage key tidak masuk hash. Bila mengirim foto, jangan sekaligus mengirim `evidence_photo_storage_key`.
- Reservasi persisten `IN_PROGRESS` pada `idempotency_records` memakai unique scope actor + route/loan + key, sebelum upload. Reservasi kedua dengan actor `NULL`/SYSTEM, route `RETURN_LOAN:{loan_id}`, key `execution` mencegah dua key/aktor mengunggah foto atau menjalankan RPC untuk loan yang sama.
- Path upload dibuat server secara deterministik dari loan, actor, key, dan hash request, dengan `upsert=false`. Replay sukses mengembalikan response tersimpan tanpa upload, RPC, inspection, atau audit baru. Perubahan isi foto/field dengan key yang sama ditolak `409 IDEMPOTENCY_KEY_REUSED`.
- Request identik yang masih berjalan atau hasilnya tidak pasti menghasilkan `503 RETURN_OUTCOME_UNCERTAIN`; gunakan key yang sama setelah diagnosis READ-ONLY. Key/aktor lain untuk loan yang sudah memiliki proses menghasilkan `409 RETURN_ALREADY_CLAIMED` dan tidak mengeksekusi upload/RPC.
- Penolakan upload yang definitif atau exception bisnis PostgreSQL `P0001` yang dipetakan membuktikan operasi tidak commit. Jika pembersihan foto juga berhasil, error disimpan dan pengunci loan dilepas. Replay key yang gagal tetap mengembalikan error tersimpan; koreksi/percobaan baru hanya dengan key baru setelah status loan diperiksa. Error bisnis mempertahankan HTTP status dan code-nya.
- Timeout/5xx upload, cleanup yang gagal, hasil RPC ambigu, proses mati, atau kegagalan menyimpan response setelah RPC **tidak** melepaskan reservasi atau mengulang operasi. Jangan menghapus foto secara otomatis setelah RPC ambigu. Pembersihan setelah timeout upload juga tidak membuktikan upload tidak akan commit kemudian.
- Batas atomisitas: mutasi loan/inspection/fine/audit tetap dalam RPC PostgreSQL yang sudah tersedia; reservasi, Storage, RPC, dan penyimpanan response merupakan tahap terpisah. Tidak ada klaim transaksi lintas Storage/database. Kasus ambigu memerlukan rekonsiliasi manual READ-ONLY sebelum tindakan pemulihan berizin; tidak ada takeover lease atau retry otomatis.
- Record return/pengunci menggunakan `expires_at=9999-12-31T00:00:00Z` sebagai penanda tidak direklamasi otomatis. Jangan hapus record `IN_PROGRESS` atau pengunci return lewat generic cache cleanup. Tidak ada migrasi baru. Cache historis tidak ditulis ulang agar cocok dengan hash baru.
- URL foto bertanda tangan pada response cache dapat kedaluwarsa; GET return summary/inspection menghasilkan URL baca terbaru tanpa mengulang return.

Response `200`:

```json
{
  "data": {
    "loan": {
      "id": "loan_opaque",
      "status": "RETURNED",
      "returned_at": "2026-11-27T04:00:00Z"
    },
    "inspection": {
      "projector_condition": "NORMAL",
      "accessories_condition": "COMPLETE",
      "unit_disposition": "AVAILABLE"
    },
    "projector": {
      "id": "projector_opaque",
      "physical_status": "AVAILABLE"
    }
  },
  "meta": {
    "request_id": "req_opaque"
  }
}
```

Aturan:
- Pengembalian dapat dilakukan komting atau perwakilan.
- STAFF/ADMIN memeriksa kondisi proyektor dan kelengkapan aksesori.
- Foto wajib jika proyektor rusak atau aksesori tidak lengkap.
- STAFF/ADMIN menentukan apakah unit masih layak digunakan.
- Loan ditutup setelah return dikonfirmasi.
- Unit menjadi `AVAILABLE` jika layak; selain itu `MAINTENANCE`.
- Pengembalian lebih awal diperbolehkan. Jika unit baik, unit tersedia kembali segera tanpa buffer.
- Kerusakan atau aksesori hilang tidak otomatis memblokir komting.
- Tidak ada denda atau sanksi akademik otomatis.

### 10.4 Riwayat loan milik komting

```http
GET /api/v1/komting/loans?status=RETURNED&page=1&page_size=20
```

---

## 11. Endpoint — Maintenance dan pengelolaan unit

### 11.1 Daftar maintenance

```http
GET /api/v1/staff/maintenance?status=IN_PROGRESS&page=1&page_size=20
```

### 11.2 Membuat catatan maintenance

```http
POST /api/v1/staff/projectors/{projector_id}/maintenance
```

Request:

```json
{
  "reason": "Lampu proyektor bermasalah.",
  "note": "Perlu pemeriksaan teknisi."
}
```

Aksi ini mengubah status fisik unit menjadi `MAINTENANCE`. Booking yang terdampak dibatalkan dan komting diberi email sesuai aturan PRD.

### 11.3 Menyelesaikan maintenance dan menyatakan unit layak

```http
POST /api/v1/staff/maintenance/{maintenance_id}/complete
```

Request:

```json
{
  "resolution_note": "Unit telah diperiksa dan dapat digunakan kembali.",
  "set_projector_available": true
}
```

Hanya STAFF/ADMIN yang berwenang dapat menyatakan unit layak digunakan. Backend harus memastikan unit tidak sedang memiliki loan aktif sebelum mengubahnya menjadi `AVAILABLE`.

**Implementasi atomik draft026 (belum diterapkan remote):** start/complete masing-masing menggunakan satu RPC, termasuk audit. Saat start atau return menghasilkan MAINTENANCE, booking CONFIRMED dengan pickup window atau estimasi pengembalian yang belum berakhir dibatalkan, QR dicabut, dan BOOKING_CANCELLED masuk outbox dalam transaksi yang sama. FULFILLED/terminal tidak diubah. Return AVAILABLE mempertahankan booking mendatang. Bentuk request/response existing tetap sama.

Konflik lock409 `TRANSACTION_CONFLICT` membatalkan seluruh operasi. RPC belum tersedia503 `TRANSACTION_SERVICE_UNAVAILABLE` tanpa fallback REST DML; hasil transport/timeout maintenance ambigu503 `TRANSACTION_OUTCOME_UNKNOWN` wajib diperiksa melalui endpoint baca sebelum mencoba kembali. Tidak ada retry otomatis. Maintenance tidak menambah kewajiban Idempotency-Key; return tetap memakai kontrak idempotency existing. Detail: [MAINTENANCE_ATOMIC_IMPLEMENTATION.md](MAINTENANCE_ATOMIC_IMPLEMENTATION.md).

### 11.4 Pengelolaan unit oleh ADMIN

```http
POST /api/v1/admin/projectors
PATCH /api/v1/admin/projectors/{projector_id}
POST /api/v1/admin/projectors/{projector_id}/deactivate
```

Field dan aturan perubahan harus dibatasi pada data inventaris yang diizinkan. Perubahan status fisik tidak boleh melewati validasi transaksi aktif.

**Draft027 — FR-008/FR-024 (belum diterapkan remote):** create dan edit proyektor masing-masing memakai satu RPC service-only. Pemeriksaan ADMIN ACTIVE diulang dan dikunci di SQL; perubahan inventaris dan audit PROJECTOR_CREATED/PROJECTOR_UPDATED commit bersama. Jika audit gagal, perubahan row dan observasi fisik yang terkait rollback. PATCH mengunci row sebelum membaca before_data; field yang tidak dikirim dipertahankan.

Path, body, DTO, allowlist, normalisasi dan validasi existing tetap sama; tidak ada CAS, reason atau Idempotency-Key baru. Duplicate asset tetap409 INVALID_REQUEST, unit tidak ditemukan404 PROJECTOR_NOT_FOUND. Konflik PostgreSQL409 TRANSACTION_CONFLICT; RPC belum tersedia503 TRANSACTION_SERVICE_UNAVAILABLE tanpa fallback REST. Respons kosong/transport/timeout ambigu503 TRANSACTION_OUTCOME_UNKNOWN: periksa daftar/detail dan audit sebelum mencoba kembali; jangan retry otomatis. Detail: [INVENTORY_ATOMIC_AUDIT_IMPLEMENTATION.md](INVENTORY_ATOMIC_AUDIT_IMPLEMENTATION.md).

---

## 12. Endpoint — Jam operasional

### 12.1 Melihat konfigurasi jam operasional

```http
GET /api/v1/operating-hours?date=2026-11-27
```

### 12.2 Mengubah jam operasional

```http
PUT /api/v1/admin/operating-hours/{date}
```

Request:

```json
{
  "opens_at": "08:00:00",
  "closes_at": "17:00:00",
  "admin_early_open_at": null,
  "note": "Jam operasional reguler."
}
```

Aturan:
- ADMIN menentukan jam tutup.
- Sistem menggunakan timezone `Asia/Jakarta`.
- Perubahan jam operasional harus memvalidasi booking aktif yang terdampak.
- Backend harus menyimpan snapshot jam operasional pada booking/tanggal layanan.
- Mengubah konfigurasi hari lain atau konfigurasi mendatang tidak boleh mengubah interpretasi booking historis.
- Jika perubahan menyebabkan booking tidak valid, backend harus mengembalikan konflik dan detail booking terdampak; jangan membatalkan diam-diam.

---

## 13. Endpoint — Audit log dan koreksi transaksi

### 13.1 Daftar audit log

```http
GET /api/v1/admin/audit-logs?entity_type=BOOKING&entity_id=booking_opaque&page=1&page_size=20
```

### 13.2 Detail audit log

```http
GET /api/v1/admin/audit-logs/{audit_log_id}
```

Audit log minimal mencatat:
- aktor dan role,
- aksi,
- jenis dan ID entitas,
- nilai sebelum dan sesudah jika relevan,
- alasan untuk koreksi manual,
- timestamp UTC,
- request ID.

Audit log tidak boleh dapat dihapus melalui API operasional.

### 13.3 Koreksi transaksi oleh ADMIN — kontrak MOD-14 Tahap 1

**Keputusan D1–D3/D8 disetujui untuk pengembangan lokal.** Implementasi memerlukan draft migrasi019; belum tersedia di Supabase sebelum review dan penerapan terpisah. Koreksi tidak mengotorisasi late pickup; alur tersebut tetap pekerjaan berikutnya.

`transaction_id` adalah UUID `public.loans.id`. Hanya ADMIN dengan akun ACTIVE. Actor berasal dari sesi server, diperiksa kembali oleh RPC.

#### GET context (READ-ONLY)

```http
GET /api/v1/admin/transactions/{transaction_id}/corrections
```

HTTP200 `{ data: { transaction_id, entity_type: "LOAN", booking_id, loan_status, fields }, meta: { request_id } }`.
`fields` berisi tepat tiga objek `{ field, value, eligible, restriction, value_type: "string", nullable, max_length }`.
`restriction` null bila eligible; selain itu `PICKUP_REPRESENTATIVE_REQUIRED`, `RETURNED_REPRESENTATIVE_REQUIRED`, atau `RETURNED_INSPECTION_REQUIRED`. Context bukan izin permanen; POST memeriksa ulang sesudah row lock. GET tidak menulis data/idempotency/audit. Otorisasi tidak menautkan ulang atau memperbarui profil ADMIN secara diam-diam; profil yang memerlukan sinkronisasi ditolak403 melalui alur koreksi.

| field persis | Kolom | Eligibility | Nilai baru |
|---|---|---|---|
| representative_name | loans.representative_name | ACTIVE/RETURNED, pickup_received_by=REPRESENTATIVE | String trim1–255 karakter |
| return_representative_name | loans.return_representative_name | RETURNED, return_received_by=REPRESENTATIVE | String trim1–255 karakter |
| return_inspections.note | return_inspections.note milik loan | RETURNED, inspection tersedia | String trim maksimal2000 atau null; kosong menjadi null |

#### POST koreksi satu field

```http
POST /api/v1/admin/transactions/{transaction_id}/corrections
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

Alasan wajib string setelah trim10–1000 karakter. Panjang dihitung sebagai Unicode scalar/code points, bukan byte/UTF16 units. `expected_value` wajib hadir dan berupa string/null; nilainya dibandingkan persis dengan kolom terkunci, tidak di-trim. Null hanya sesuai current value. Nilai baru dinormalisasi dengan trim; null tidak diizinkan untuk nama perwakilan. NUL ditolak. Body maksimal64KiB UTF-8; unknown keys, bulk, tipe non-scalar, dan query parameters ditolak. POST browser/cookie memerlukan Origin yang sama; CLI Bearer tanpa Origin diperbolehkan. Response tidak di-cache (`Cache-Control: no-store`).

HTTP200:

```json
{
  "data": {
    "transaction_id": "uuid-loan",
    "entity_type": "LOAN",
    "field": "representative_name",
    "before": "Nama Tercatat",
    "after": "Nama yang Benar",
    "audit_log_id": "uuid-audit"
  },
  "meta": { "request_id": "req_example" }
}
```

Semua field selain allowlist ditolak: PK/FK, peminjam/unit/actor, status, received_by, tanggal/waktu/window, kondisi/disposisi/foto inspeksi, lifecycle_seq, QR, fine/maintenance serta audit lama. `note` tanpa qualifier, `pickup_note`, dan `return_condition_note` tidak valid. Status/booking/loan/unit dan hasil inspeksi tidak berubah; tidak membuat email event.

RPC menggunakan urutan lock loan -> booking -> projector -> inspection (bila relevan), revalidasi eligibility dan compare-and-set expected_value. Update + append audit `TRANSACTION_CORRECTED` + response idempotency commit atomik. Audit entity LOAN, ID loan; before_data/after_data berisi field/value, booking_id dan inspection_id bila relevan, disertai reason/actor/request ID/timestamp UTC. Audit asli tetap immutable. Koreksi metadata mempertahankan lifecycle_seq agar urutan inspeksi/maintenance historis tetap benar.

Idempotency-Key wajib8–128 karakter `[A-Za-z0-9_-]`; key tidak dinormalisasi dengan trim. Scope actor + exact route/loan + key. Hash canonical payload ternormalisasi dihitung di database. Replay sukses identik mengembalikan data/audit ID tersimpan sebelum CAS ulang; meta.request_id adalah request kini. Payload berbeda409 IDEMPOTENCY_KEY_REUSED. Cache sukses24jam; record expired409 IDEMPOTENCY_KEY_EXPIRED tanpa reuse/cleanup otomatis. Mutasi gagal tidak meninggalkan audit/cache/field parsial. RPC unavailable503, tanpa fallback REST DML. Setelah timeout ambigu, fetch context dan gunakan key sama; jangan membuat key baru otomatis.

| HTTP | Code | Makna |
|---|---|---|
| 400 | INVALID_REQUEST | UUID, reason, key, body, query atau tipe/ukuran nilai tidak valid |
| 401 | AUTH_REQUIRED | Sesi tidak valid |
| 403 | FORBIDDEN / ACCOUNT_NOT_ACTIVE | Bukan ADMIN / akun tidak aktif |
| 404 | TRANSACTION_NOT_FOUND | UUID loan tidak ditemukan |
| 422 | CORRECTION_FIELD_NOT_ALLOWED | Field bukan allowlist |
| 409 | CORRECTION_NOT_ALLOWED | Status/penerima/inspection tidak memenuhi syarat |
| 409 | CORRECTION_CONFLICT | expected_value berbeda dari current |
| 409 | CORRECTION_NO_CHANGE | Nilai baru sama dengan current |
| 409 | IDEMPOTENCY_KEY_REUSED / IDEMPOTENCY_KEY_EXPIRED | Konflik payload / cache key expired |
| 409 | TRANSACTION_CONFLICT | Lock timeout/deadlock/constraint race; fetch ulang dan diagnosis |
| 503 | TRANSACTION_SERVICE_UNAVAILABLE | RPC tidak terpasang atau hasil kosong/ambigu |
| 500 | DATABASE_ERROR | Error DB tak dikenal, tanpa membocorkan SQL/provider detail |

Error menggunakan envelope §2 `{ error: { code, message, details? }, meta: { request_id } }`.

---

## 14. Endpoint — Notifikasi

### 14.1 Daftar notifikasi pengguna

Jika UI membutuhkan inbox notifikasi, gunakan:

```http
GET /api/v1/me/notifications?page=1&page_size=20
```

### 14.2 Menandai notifikasi dibaca

```http
POST /api/v1/me/notifications/{notification_id}/read
```

PRD menetapkan email sebagai kanal notifikasi. Inbox notifikasi dalam aplikasi ini merupakan opsi implementasi dan perlu dikonfirmasi sebelum dibangun; jangan menganggapnya wajib hanya dari kontrak ini.

### 14.3 Email

Pengiriman email dilakukan backend melalui mekanisme asynchronous/outbox. Frontend tidak memanggil provider email secara langsung.

Peristiwa email yang harus didukung:
- verifikasi email,
- pengajuan diterima,
- pengajuan disetujui/ditolak,
- pemberitahuan pergantian komting,
- pergantian selesai,
- booking berhasil/dibatalkan/kedaluwarsa,
- pengingat pickup,
- estimasi kembali terlewati/overdue,
- pengembalian selesai,
- pembatalan karena unit tidak tersedia pada tengah malam,
- pembatalan akibat maintenance.

Penerima email bisnis adalah komting terkait. Email lama komting pada proses pergantian bersifat singkat.

Kegagalan email tidak boleh membatalkan transaksi bisnis. Backend harus melakukan retry dengan deduplikasi.

---

## 15. Error code bisnis

Daftar awal yang disarankan:

| Error code | HTTP | Arti |
|---|---:|---|
| `AUTH_REQUIRED` | 401 | Token tidak tersedia/tidak valid |
| `FORBIDDEN` | 403 | Role tidak diizinkan |
| `ACCOUNT_NOT_ACTIVE` | 403 | Akun komting tidak aktif |
| `KOMTING_ASSIGNMENT_REQUIRED` | 403 | Tidak memiliki assignment komting aktif |
| `APPLICATION_ALREADY_EXISTS` | 409 | Pengajuan aktif sudah ada |
| `CLASS_ALREADY_HAS_ACTIVE_KOMTING` | 409 | Kelas sudah memiliki komting aktif |
| `STUDENT_ALREADY_HAS_ACTIVE_ASSIGNMENT` | 409 | Mahasiswa sudah memiliki assignment aktif |
| `PROJECTOR_NOT_FOUND` | 404 | Unit tidak ditemukan |
| `PROJECTOR_NOT_BOOKABLE` | 409 | Unit tidak dapat dibooking |
| `BOOKING_DATE_INVALID` | 422 | Tanggal bukan hari ini/besok |
| `BOOKING_TIME_IN_PAST` | 422 | Waktu booking sudah lewat |
| `BOOKING_TIME_INVALID` | 422 | Rentang waktu tidak valid |
| `BOOKING_OUTSIDE_OPERATING_HOURS` | 422 | Di luar jam operasional |
| `ACTIVE_BOOKING_EXISTS` | 409 | Komting sudah punya booking aktif |
| `ACTIVE_LOAN_EXISTS` | 409 | Komting masih memiliki loan aktif |
| `BOOKING_CONFLICT` | 409 | Unit tidak tersedia untuk tanggal tersebut |
| `BOOKING_NOT_PICKUP_ELIGIBLE` | 409 | Di luar jendela pickup |
| `BOOKING_EXPIRED` | 409 | Booking sudah kedaluwarsa |
| `QR_INVALID` | 422 | Token QR tidak valid |
| `QR_EXPIRED` | 422 | Token QR kedaluwarsa |
| `QR_ACTION_MISMATCH` | 409 | QR tidak sesuai aksi |
| `LOAN_NOT_ACTIVE` | 409 | Loan tidak aktif |
| `RETURN_INSPECTION_REQUIRED` | 422 | Data inspeksi belum lengkap |
| `RETURN_EVIDENCE_REQUIRED` | 422 | Foto bukti wajib |
| `PROJECTOR_HAS_ACTIVE_LOAN` | 409 | Unit masih dipinjam |
| `OPERATING_HOURS_CONFLICT` | 409 | Perubahan jam bertabrakan dengan booking |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Idempotency key dipakai dengan payload berbeda |

Backend dapat menambahkan error code baru. Jangan mengubah makna code yang sudah dipakai tanpa menaikkan versi kontrak atau mengomunikasikan perubahan.

---

## 16. Idempotency dan konsistensi transaksi

Endpoint mutasi berisiko tinggi wajib mendukung `Idempotency-Key`, minimal:
- membuat booking,
- konfirmasi pickup,
- konfirmasi return,
- pergantian komting,
- pembatalan otomatis yang dijalankan job,
- koreksi transaksi.

Ketentuan:
1. Retry request dengan key dan payload sama tidak boleh membuat transaksi ganda.
2. Key sama dengan payload berbeda menghasilkan `409 IDEMPOTENCY_KEY_REUSED`.
3. Operasi yang mengubah beberapa entitas harus dilakukan dalam satu transaksi database.
4. Backend harus mengunci resource yang relevan untuk mencegah race condition.
5. Frontend tetap harus menangani respons konflik karena pengecekan awal tidak menjamin kondisi belum berubah.

---

## 17. Upload file dan akses storage

Jenis file:
- foto identitas pendaftar,
- foto bukti kondisi pengembalian.

Aturan:
- Upload dilakukan melalui endpoint terotorisasi atau mekanisme signed upload yang dibuat backend.
- Bucket identitas wajib privat.
- Foto identitas hanya dapat diakses petugas ADMIN yang berwenang.
- Foto bukti return hanya dapat diakses role operasional yang berwenang.
- Backend memvalidasi MIME type, ukuran, dan ekstensi; jangan mempercayai nama file dari client.
- Jangan mengembalikan path internal bucket sebagai akses publik.
- URL signed memiliki masa berlaku dan tidak boleh disimpan sebagai URL permanen pada data frontend.

Jika memakai multipart endpoint, frontend mengirim `FormData` dan tidak mengatur header `Content-Type` secara manual agar boundary dibuat browser.

---

## 18. Scheduled jobs dan aturan waktu

Semua job menggunakan `Asia/Jakarta` untuk menentukan batas tanggal operasional dan menyimpan timestamp kejadian dalam UTC.

| Job | Waktu/pemicu | Dampak |
|---|---|---|
| Validasi booking saat pergantian tanggal | 00:00 waktu Jakarta pada tanggal booking | Batalkan booking jika unit belum fisik `AVAILABLE`; kirim email |
| Expire booking tidak diambil | Setelah batas pickup +15 menit | Status booking `EXPIRED` |
| Reminder pickup | Satu kali dalam30menit sebelum start_at; tidak membuat reminder setelah waktu mulai | Email ke komting |
| Overdue reminder | Satu kali saat pertama terdeteksi estimated_return_at terlewati dan loan masih ACTIVE | Email ke komting; loan/unit/fine tidak diubah |
| Retry email | Sesuai kebijakan retry | Kirim ulang email yang gagal tanpa duplikasi |

Job harus idempotent, dapat dijalankan ulang dengan aman, dan mencatat hasil eksekusi. Estimasi kembali terlewati tidak otomatis menutup loan atau mengubah status fisik unit.

### 18.1 Worker booking — kontrak backend draft021

`POST /api/v1/cron/booking-expiry` dan `POST /api/v1/cron/booking-midnight` adalah endpoint **server-to-server**, bukan API frontend. Keduanya membutuhkan `Authorization: Bearer <CRON_SECRET>` server-only. Tidak menerima cookie/session ADMIN, secret lewat query, atau waktu/status/actor/keputusan dari caller. GET tidak menjalankan job. Secret yang belum dikonfigurasi503, kredensial salah401, body/query tidak valid400. Respons standar `data`/`meta.request_id`, `Cache-Control: no-store`.

Request JSON wajib; `{}` memakai batch_size100. Satu-satunya field opsional `batch_size`, integer1–500; null/string/fraction/field lain ditolak. Maksimum body1024bytes. Satu request memanggil satu RPC atomik, tanpa fallback REST DML, tanpa retry otomatis. RPC yang belum tersedia503; konflik/timeout lock409; error internal disanitasi. Respons/network timeout dapat ambigu: periksa audit/hasil sebelum pemanggilan berikutnya. Retry alami berdasarkan state tidak menggandakan transisi bisnis.

Expiry response `data`:

```json
{"expired":12,"batch_size":100,"has_more":false,"server_time":"2026-11-28T02:16:00Z","job_audit_log_id":"11111111-1111-4111-8111-111111111111"}
```

- RPC `rpc_expire_bookings(integer,text)` hanya service_role; waktu database aktual, `CONFIRMED` dan `pickup_window_end_at < clock_timestamp()` (batas tersimpan sudah termasuk toleransi15menit; tidak menambahkan15menit lagi).
- Row lock `FOR UPDATE SKIP LOCKED` + status predicate menjaga FULFILLED/CANCELLED tidak ditimpa. Expiry menjaga unit/loan/assignment/lifecycle dan cancellation fields tetap; tidak mencabut atau memperpanjang QR asli agar late pickup §9.4 tetap mungkin.
- Audit per booking `BOOKING_EXPIRED`, SYSTEM/SYSTEM_JOB, before/after/reason/time; outbox `BOOKING_EXPIRED` dengan key `booking_expired:{booking_id}`. Producer tidak mengirim email.
- Setiap eksekusi sukses mencatat audit summary `BOOKING_EXPIRY_BATCH_COMPLETED`. Replay boleh menambah summary eksekusi, tetapi tidak menambah audit expiry/email bisnis untuk booking yang sama. Batch gagal rollback seluruh transisi/audit/outbox.

Midnight response `data`:

```json
{"cancelled":1,"checked_available":2,"needs_admin":1,"batch_size":100,"has_more":false,"server_time":"2026-11-28T00:01:00Z","job_audit_log_id":"11111111-1111-4111-8111-111111111111"}
```

- RPC `rpc_check_midnight_bookings(integer,text)`, hanya service_role. Target adalah booking lintas hari yang masih CONFIRMED, tanggal booking sudah dimulai di Asia/Jakarta, dibuat sebelum boundary00.00 tanggal booking, dan belum memiliki hasil pemeriksaan persisten. Booking yang dibuat setelah boundary tidak diperiksa secara retroaktif; booking masa depan/FULFILLED/CANCELLED/EXPIRED tidak diubah.
- Kondisi pada boundary dibuktikan dari ledger append-only `projector_physical_observations`: baseline saat pemasangan migrasi, setiap INSERT unit, dan setiap perubahan physical_status dicatat dengan clock_timestamp setelah row lock. Riwayat tidak diberi waktu lampau oleh worker. Worker mengunci booking→projector sebelum membaca latest observation<=boundary; sequence menjadi tie-break jika waktu sama.
- **Keputusan pengguna Tahap4A:** tanpa bukti kondisi pukul00.00, tidak boleh membatalkan berdasarkan kondisi saat job akhirnya berjalan. Hasil `NEEDS_ADMIN`/audit `BOOKING_MIDNIGHT_REVIEW_REQUIRED`; booking dan QR tetap. Operator menggunakan audit tersebut untuk penanganan ADMIN, bukan melakukan backfill atau retry dengan waktu palsu.
- Bukti AVAILABLE menghasilkan checkpoint `AVAILABLE`/audit `BOOKING_MIDNIGHT_AVAILABLE`. Bukti selain AVAILABLE menghasilkan CANCELLED, reason/time, cancelled_by=NULL (sumber SYSTEM_JOB dalam audit), revokasi QR, audit `BOOKING_CANCELLED`, outbox existing `BOOKING_CANCELLED` dengan key `booking_cancelled:{booking_id}` dan payload cancel_reason/cancelled_at. Status fisik unit/loan tidak diubah.
- `booking_midnight_checks` memiliki satu checkpoint immutable per booking; retry/paging tidak mengevaluasi ulang kondisi berdasarkan status unit yang berubah kemudian. Missing-proof tetap memerlukan ADMIN; jangan mengarang snapshot historis untuk mengubah keputusan.
- Baseline yang mulai dicatat setelah boundary tidak membuktikan kondisi boundary tersebut. Hari pemasangan dapat menghasilkan NEEDS_ADMIN; bukti untuk boundary mendatang tersedia jika capture trigger terus aktif. Riwayat/keputusan RLS, client tanpa akses, service_role SELECT saja, mutasi hanya melalui fungsi owner tepercaya.
- Job yang terlambat menggunakan bukti boundary yang tersimpan; tidak membatalkan transaksi yang sudah FULFILLED. Scheduler harus menjalankan midnight sebelum expiry, memonitor backlog/error, dan menangani missed checks secara operasional. Tidak ada klaim scheduler remote sudah terpasang.

### 18.2 Pemicu scheduler dan integrasi

Entrypoint ops opsional `scripts/run-booking-jobs.mjs` mengirim POST midnight, expiry, pickup reminder, lalu overdue reminder, maksimal5 batch per endpoint per invocation. Membaca `PINJAM_BOOKING_JOBS_ORIGIN` dan `CRON_SECRET` dari environment operator; tidak membaca environment Supabase atau file env aplikasi. Menolak redirect dan origin berkredensial/query, HTTP hanya loopback3000; output agregat aman, error tanpa secret/detail provider. Tidak retry request gagal. `has_more=true` dilanjutkan invocation terjadwal berikutnya, termasuk bila booking masih dikunci pickup.

Konfigurasi yang disarankan setelah persetujuan deployment/testing adalah pemicu setiap menit, sehingga invocation pertama tanggal baru mengecek boundary00.00 dengan bukti historis; tidak perlu mengandalkan timezone host scheduler. Tidak ada scheduler yang dipasang atau diaktifkan pada Tahap4A. Vercel Cron GET langsung tidak menjalankan endpoint POST ini; gunakan scheduler/worker yang mendukung POST atau entrypoint ops, dan verifikasi kemampuan/interval platform sebelum pemasangan. Outbox consumer tetap terpisah; penambahan row outbox tidak berarti email telah terkirim.

### 18.3 Producer reminder — draft022

Kebijakan pickup disetujui pengguna pada Tahap4B: **30menit sebelum waktu mulai, satu kali**, dengan eligibility `[start_at-30menit,start_at)`. Job terlambat dapat enqueue sebelum start_at, tetapi tidak melakukan catch-up setelah waktu mulai. Hanya booking CONFIRMED tanpa loan terkait; CANCELLED/EXPIRED/FULFILLED atau di luar window tidak eligible. Pesan mencantumkan waktu mulai dan pickup_window asli; reminder bukan izin mengambil sebelum window dibuka.

Overdue mengikuti PRD§7.12/FR-023: satu reminder saat pertama job mendeteksi loan ACTIVE dan waktu aktual sudah melewati estimated_return_at milik booking. Tidak ada grace period baru, interval berulang, auto-return, perubahan status fisik/lifecycle, atau denda otomatis. Penerima adalah komting pada booking/loan terkait, bukan pengganti berdasarkan assignment kelas terbaru.

| Endpoint POST server-to-server | RPC service_role |
|---|---|
| `/api/v1/cron/booking-pickup-reminders` | `rpc_enqueue_pickup_reminders(integer,text)` |
| `/api/v1/cron/loan-overdue-reminders` | `rpc_enqueue_overdue_reminders(integer,text)` |

Kedua endpoint memakai auth/validasi/error/no-store §18.1: CRON_SECRET Bearer, JSON `{}` atau batch_size1–500, body<=1024bytes, tanpa cookie/query/waktu/actor/lead_minutes/recurring dari caller. Jadwal tidak dapat diubah lewat request. Respons:

```json
{"data":{"queued":3,"batch_size":100,"has_more":false,"server_time":"2026-11-28T02:00:00Z","job_audit_log_id":"11111111-1111-4111-8111-111111111111"},"meta":{"request_id":"req_example"}}
```

- Clock database setelah locks; pickup memakai booking FOR UPDATE SKIP LOCKED; overdue loan FOR UPDATE SKIP LOCKED lalu booking FOR UPDATE, sesuai urutan return/koreksi. Status/waktu divalidasi sebelum enqueue. Tidak ada fallback REST atau retry request gagal.
- Event outbox `BOOKING_PICKUP_REMINDER` dengan key `booking_pickup_reminder:{booking_id}`; `LOAN_OVERDUE_REMINDER` dengan key `loan_overdue_reminder:{loan_id}`. Provider idempotency key existing memakai key outbox yang sama. Producer tidak memanggil provider.
- Audit SYSTEM/SYSTEM_JOB `BOOKING_PICKUP_REMINDER_QUEUED`/`LOAN_OVERDUE_REMINDER_QUEUED` menjadi marker once-per-entity yang append-only, bersama unique key outbox dan fresh marker recheck sesudah row lock. Penghapusan outbox historis tidak mengaktifkan reminder baru. Producer tidak membuat event baru untuk status FAILED/SENT; retry delivery milik consumer existing.
- Audit/outbox atomik; audit failure rollback enqueue. Setiap batch sukses mencatat `BOOKING_PICKUP_REMINDER_BATCH_COMPLETED`/`LOAN_OVERDUE_REMINDER_BATCH_COMPLETED`, termasuk0 event. Ringkasan tiap invocation bukan idempotent HTTP response replay; efek bisnis yang dideduplikasi.
- Status yang berubah sebelum producer mendapat row lock mencegah enqueue. Jika enqueue commit lebih dahulu daripada pickup/return/cancellation, event tersebut sah pada saat dibuat dan tetap asynchronous; delivery email belum tentu mendahului perubahan status berikutnya. Konfirmasi keadaan terakhir tetap melalui aplikasi. Tidak ada janji exactly-once delivery di luar jaminan provider.
- Ops entrypoint §18.2 kini memuat empat producer: midnight→expiry→pickup-reminder→overdue-reminder. Scheduler dan consumer/provider belum diaktifkan pada tahap ini; draft022 memerlukan review SQL dan persetujuan deployment/migration tersendiri.



---

## 19. Kontrak state transition

### 19.1 Booking

```text
CONFIRMED ──pickup berhasil──> FULFILLED
CONFIRMED ──dibatalkan────────> CANCELLED
CONFIRMED ──melewati batas────> EXPIRED
```

Pengecualian §9.4: `EXPIRED -> FULFILLED` hanya lewat satu transaksi otorisasi/pickup ADMIN yang memenuhi eligibility. Tidak ada `EXPIRED -> CONFIRMED` atau pemulihan CANCELLED.

Booking `FULFILLED` tidak dibatalkan; proses selanjutnya berada pada lifecycle loan.

### 19.2 Loan

```text
ACTIVE ──return dikonfirmasi──> RETURNED
```

### 19.3 Status fisik proyektor

```text
AVAILABLE ──pickup──> BORROWED
BORROWED ──return layak──> AVAILABLE
BORROWED ──return tidak layak──> MAINTENANCE
AVAILABLE ──maintenance──> MAINTENANCE
MAINTENANCE ──dinyatakan layak──> AVAILABLE
```

Backend harus mencegah transisi yang tidak sah, misalnya mengubah unit menjadi `AVAILABLE` ketika masih ada loan aktif.

### 19.4 Komting assignment

```text
PENDING_VERIFICATION ──ADMIN approve──> ACTIVE
PENDING_VERIFICATION ──ADMIN reject───> REJECTED
ACTIVE ──ADMIN deactivate/replacement─> INACTIVE
```

Pada replacement, perubahan assignment lama dan baru dilakukan atomik.

---

## 20. Aturan frontend saat integrasi

Frontend wajib:
1. Menggunakan satu API client terpusat.
2. Mengambil token autentikasi dari mekanisme session resmi.
3. Tidak menyimpan service-role key, secret, atau kredensial backend di browser.
4. Tidak menganggap tombol yang disembunyikan sebagai pengamanan; backend tetap memvalidasi role.
5. Menampilkan error berdasarkan `error.code`.
6. Menampilkan loading, empty, success, dan error state.
7. Mencegah double-submit pada aksi transaksi.
8. Mengirim `Idempotency-Key` untuk operasi yang diwajibkan.
9. Menggunakan timestamp dari backend sebagai sumber waktu transaksi.
10. Tidak menghitung sendiri ketersediaan final unit atau memutuskan status transaksi.
11. Menggunakan mock service hanya selama backend belum tersedia; bentuk mock response harus sama dengan kontrak ini.
12. Tidak mengakses bucket privat secara langsung tanpa signed URL atau izin backend.

### Rekomendasi struktur API client frontend

```text
src/
  lib/
    api/
      client.ts
      errors.ts
      types.ts
  services/
    auth.service.ts
    projector.service.ts
    booking.service.ts
    loan.service.ts
    komting.service.ts
    staff.service.ts
    admin.service.ts
```

Nama dan struktur file dapat disesuaikan, tetapi pemisahan service per domain dianjurkan agar mock service mudah diganti dengan API sungguhan.

---

## 21. Checklist kesepakatan sebelum coding

Kedua pengembang perlu menyepakati poin berikut sebelum implementasi endpoint dimulai:

- [ ] Provider autentikasi final dan cara memperoleh/memperbarui access token.
- [ ] Base URL untuk development, staging, dan production.
- [ ] Format ID final (UUID atau opaque string).
- [ ] Detail field profil dan identitas mahasiswa yang benar-benar diperlukan.
- [ ] Batas ukuran dan format file foto.
- [ ] Mekanisme signed upload dan signed URL.
- [ ] Batas maksimum pagination.
- [ ] Daftar field yang boleh diubah pada profil.
- [ ] Detail mekanisme respons komting lama saat replacement, jika ada.
- [ ] Kebijakan pembatalan booking oleh komting.
- [ ] Definisi jam tutup dan cara ADMIN membuka layanan lebih awal.
- [x] Kebijakan waktu reminder: pickup30menit sebelum mulai satu kali; overdue pertama terdeteksi setelah estimasi, tanpa pengulangan default (persetujuan Tahap4B).
- [ ] Apakah inbox notifikasi dalam aplikasi dibutuhkan atau email saja cukup.
- [x] Daftar field koreksi ADMIN Tahap1: §13.3 (D1–D3/D8 disetujui; penerapan SQL terpisah).
- [ ] Kebijakan retensi file identitas dan bukti return.

**Aturan keputusan:** jika suatu detail belum disepakati, tandai sebagai `OPEN DECISION`; jangan membuat asumsi berbeda di frontend dan backend.

---

## 22. Pembagian implementasi berdasarkan kontrak

### Frontend

Urutan implementasi:
1. API client, tipe response, dan error handler.
2. Session dan `/me`.
3. Halaman pendaftaran dan status pengajuan.
4. Dashboard dan daftar proyektor.
5. Form booking, availability, dan riwayat.
6. Tampilan QR booking.
7. Antarmuka operasional scan QR dan konfirmasi pickup.
8. Form return dan inspeksi.
9. Maintenance.
10. Dashboard dan fitur ADMIN.
11. Loading/error/empty state dan integrasi end-to-end.

### Backend

Urutan implementasi:
1. Setup API versioning, response wrapper, error handler, dan request ID.
2. Authentication, role middleware, dan `/me`.
3. Model database dan constraints.
4. Pendaftaran/verifikasi/pergantian komting.
5. Proyektor dan availability.
6. Booking dan idempotency.
7. QR validation dan pickup atomik.
8. Return dan inspection atomik.
9. Maintenance dan operating hours.
10. Email outbox dan scheduled jobs.
11. Audit log dan koreksi transaksi.
12. API tests dan dokumentasi OpenAPI.

### Integrasi bertahap

Integrasikan per domain, bukan menunggu seluruh backend selesai:
1. Auth dan profil.
2. Proyektor dan dashboard.
3. Pendaftaran komting.
4. Booking.
5. Pickup/QR.
6. Return.
7. Maintenance dan ADMIN.
8. Email/jobs dan pengujian menyeluruh.

---

## 23. Open decisions yang perlu ditutup

Poin-poin berikut belum dijabarkan cukup rinci oleh PRD untuk menjadi aturan teknis final:

1. **Provider autentikasi:** Supabase Auth atau provider lain.
2. **Identitas mahasiswa:** field wajib yang disimpan dan apakah email harus diverifikasi sebelum pengajuan.
3. **Replacement:** apakah komting lama diberi tenggat untuk merespons atau ADMIN langsung memutuskan setelah pemberitahuan.
4. **Pembatalan mandiri:** sampai status/waktu apa komting boleh membatalkan booking.
5. **Jam layanan:** detail cara ADMIN membuka lebih awal dan bagaimana perubahan jam tutup menangani booking yang sudah ada.
6. **Reminder — TERPUTUS Tahap4B:** pickup satu kali pada30menit sebelum waktu mulai; overdue satu kali saat pertama terdeteksi melewati estimasi. Pengingat lanjutan tidak diaktifkan.
7. **File policy:** batas ukuran, MIME type, retensi, dan siapa yang dapat melihat bukti return.
8. **Koreksi ADMIN — keputusan ditutup untuk Tahap1:** UUID loan dan tiga field metadata pada §13.3. Koreksi lifecycle/hasil inspeksi di luar allowlist tetap memerlukan use case baru; late pickup tidak termasuk endpoint corrections.
9. **Notifikasi aplikasi:** apakah perlu inbox internal selain email.
10. **Kebijakan rate limit — baseline TESTING disetujui:** login 10/menit/IP tepercaya; onboarding tanpa sesi 5/10 menit/IP tepercaya; registrasi/upload 5/10 menit/pengguna; mutasi sensitif 30/menit/pengguna; QR 60/menit/pengguna; undangan/retry STAFF 3/15 menit/ADMIN; worker terotorisasi 6/menit/endpoint. Implementasi fixed window terdistribusi PostgreSQL, cakupan endpoint, penggabungan kuota, dan prasyarat deployment dijelaskan pada [RATE_LIMITING_IMPLEMENTATION.md](RATE_LIMITING_IMPLEMENTATION.md). Penolakan kuota aplikasi menghasilkan HTTP 429 `RATE_LIMITED` dengan envelope standar dan `Retry-After` dari waktu database. Request yang lolos gate mengonsumsi kuota sebelum validasi bisnis, termasuk retry/idempotent replay; jika salah satu kuota gabungan habis, tidak ada kuota yang ditambah. Kegagalan/config limiter tidak tersedia menghasilkan 503 `RATE_LIMIT_UNAVAILABLE`, tanpa fallback allow. Sumber IP dipilih eksplisit di server: ingress Vercel yang telah direview dan dicocokkan dengan project/deployment, atau ingress signed existing; IP tanpa trust boundary tersebut ditolak. Mode Vercel tidak membutuhkan signature atau proxy secret khusus; kontrol dan konfigurasi kuota Supabase Auth tetap diperlukan untuk panggilan SDK langsung yang melewati origin aplikasi. 429 provider diteruskan tanpa menebak `Retry-After`. Tidak ada perubahan request/response sukses bisnis.

Sebelum poin-poin tersebut diputuskan, implementasi harus mengikuti aturan eksplisit PRD dan tidak mengarang perilaku baru.

---

## 24. Definition of Done untuk API Contract

Kontrak dianggap siap dipakai untuk implementasi ketika:
- [ ] Frontend dan backend menyetujui format request/response.
- [ ] Seluruh endpoint prioritas memiliki method, path, role, request, response, dan error.
- [ ] Status booking, loan, assignment, dan unit konsisten.
- [ ] Zona waktu dan format timestamp dipahami kedua pihak.
- [ ] Aturan transaksi atomik dan idempotency dipahami.
- [ ] Upload privat dan QR token memiliki batas keamanan yang jelas.
- [ ] Open decisions diberi pemilik dan target keputusan.
- [ ] Mock service frontend menggunakan tipe data yang sama dengan kontrak.
- [ ] Backend menyiapkan spesifikasi OpenAPI yang mencerminkan kontrak ini.

---

## 25. Riwayat versi

| Versi | Tanggal | Perubahan |
|---|---|---|
| 1.0.0 | 26 November 2026 | Draft awal API contract berdasarkan PRD PINJAM Final |


### Addendum — Registrasi calon KOMTING (draft025, additive)

Kontrak dan alur keamanan: [KOMTING_REGISTRATION_IMPLEMENTATION.md](KOMTING_REGISTRATION_IMPLEMENTATION.md). Endpoint `/komting/registration`, `/profile`, `/classes`, dan `/application` khusus calon dengan email terverifikasi; endpoint operasional existing tetap mensyaratkan ACTIVE. Profil calon PENDING_VERIFICATION hingga persetujuan ADMIN. Draft belum diterapkan remote.
