# RENCANA IMPLEMENTASI — MANAJEMEN ASSIGNMENT KOMTING (ADMIN)

**Dokumen:** Rencana Implementasi Fitur (*Implementation Plan*)
**Modul:** MOD-13 — Pengelolaan Penugasan Komting (*Admin Komting Assignments*)
**Target Rute UI:** `/admin/assignments` dan `/admin/assignments/[id]`
**Target Endpoint:** `GET /api/v1/admin/komting/assignments` dan `GET /api/v1/admin/komting/assignments/{assignment_id}`
**Base Branch:** `feat/fullstack-integration`
**Feature Branch Target:** `feat/admin-komting-assignments`
**Status:** Draf Siap Tinjau (*Ready for Review*)
**Tanggal:** 27 November 2026

---

## 1. IMPLEMENTASI YANG SUDAH TERSEDIA (*EXISTING IMPLEMENTATION*)

Audit komprehensif terhadap basis kode saat ini (`feat/fullstack-integration`) menunjukkan bahwa pondasi data dan alur mutasi penugasan komting telah terpasang secara kokoh di backend dan database:

### 1.1 Skema & Integritas Basis Data
1. **Tabel `public.komting_assignments` (Migration 002):**
   - Kolom: `id` (UUID PK), `user_id` (FK `public.users`), `class_name` (TEXT), `status` (TEXT: `ACTIVE`, `INACTIVE`, `REPLACED`), `started_at` (TIMESTAMPTZ), `ended_at` (TIMESTAMPTZ NULL), `created_by` (FK `public.users`), `ended_by` (FK `public.users`), `end_reason` (TEXT NULL), `created_at`, `updated_at`.
   - *Check Constraints*:
     - `chk_komting_assignments_class_name_non_empty`: nama kelas tidak boleh kosong/whitespace.
     - `chk_komting_assignments_status`: status hanya `ACTIVE`, `INACTIVE`, `REPLACED`.
     - `chk_komting_assignments_time_order`: `ended_at IS NULL OR ended_at >= started_at`.
     - `chk_komting_assignments_ended_consistency`: `ACTIVE` wajib `ended_at IS NULL`, sedangkan `INACTIVE`/`REPLACED` wajib `ended_at IS NOT NULL`.
   - *Partial Unique Indexes*:
     - `uq_komting_assignments_active_class`: memastikan **maksimal 1 penugasan `ACTIVE` per kelas** (`LOWER(btrim(class_name))`).
     - `uq_komting_assignments_active_user`: memastikan **maksimal 1 penugasan `ACTIVE` per mahasiswa** (`user_id`).
   - *Indexing*:
     - `idx_komting_assignments_user_started_at` (`user_id, started_at DESC`).
     - `idx_komting_assignments_class_started_at` (`LOWER(btrim(class_name)), started_at DESC`).

2. **Fungsi Atomik PostgreSQL & RPC (Migration 012):**
   - `public.fn_admin_approve_komting_application`: menyetujui pendaftaran baru, membuat baris `komting_assignments` berstatus `ACTIVE`, mempromosikan user ke role `KOMTING`.
   - `public.fn_admin_approve_komting_replacement`: menyetujui penggantian komting secara atomik: menonaktifkan assignment lama (`REPLACED`, `ended_at = NOW()`), membuat assignment baru (`ACTIVE`), membatalkan booking lama yang belum diambil, dan mempertahankan loan aktif.
   - `public.fn_admin_deactivate_komting_assignment` (RPC `rpc_admin_deactivate_komting_assignment`): menonaktifkan assignment (`INACTIVE`, mencatat `ended_by` dan `end_reason`), menurunkan user ke `MAHASISWA`, membatalkan booking `CONFIRMED` yang belum di-pickup, mempertahankan loan aktif, dan mencatat `audit_logs` (`KOMTING_DEACTIVATED`).

3. **Row Level Security (RLS - Migration 006):**
   - Policy `komting_assignments_select_own_or_staff_admin`: mengizinkan user melihat assignment miliknya sendiri, serta staf dan admin aktif melihat seluruh data penugasan.

### 1.2 Endpoint Backend yang Sudah Tersedia
- `POST /api/v1/admin/komting/assignments/{assignment_id}/deactivate` (API Contract §6.8):
  - Telah diimplementasikan pada [src/app/api/v1/admin/komting/assignments/[assignmentId]/deactivate/route.ts](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/app/api/v1/admin/komting/assignments/[assignmentId]/deactivate/route.ts).
  - Menggunakan validasi role `ADMIN`, validasi parameter UUID, sanitasi body `reason`, dan pemanggilan RPC atomik.
  - Telah diuji dengan status 100% lulus di [tests/be2/profile-and-komting.test.ts](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/tests/be2/profile-and-komting.test.ts).

### 1.3 Antarmuka Frontend yang Sudah Tersedia
- Rute `/admin/assignments` pada [src/app/admin/assignments/page.tsx](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/app/admin/assignments/page.tsx) dan [src/features/admin/admin-assignments-view.tsx](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/features/admin/admin-assignments-view.tsx):
  - Dilindungi oleh `RoleGuard allowedRoles={["ADMIN"]}` dan `AdminShell`.
  - Memiliki form penonaktifan assignment mandiri (input ID assignment + textarea alasan + modal konfirmasi bahaya + integrasi API `services.application.deactivateAssignment`).
  - Menampilkan banner peringatan dan `EmptyState` yang menginformasikan bahwa endpoint daftar dan detail penugasan belum didefinisikan dalam API Contract v1.0.0.

---

## 2. ANALISIS KESENJANGAN (*GAP ANALYSIS*)

| Aspek Fitur | Kondisi Saat Ini | Target Kebutuhan (To-Be) | Kesenjangan (*Gap*) |
|---|---|---|---|
| **Daftar Penugasan** | Tidak ada endpoint GET di backend; frontend menampilkan `EmptyState`. | Admin dapat melihat tabel daftar seluruh penugasan dengan kolom: Kelas, Nama Komting, Email, NIM, Status, Tanggal Mulai, Tanggal Berakhir. | Perlu implementasi `GET /api/v1/admin/komting/assignments`. |
| **Filter & Pencarian** | Tidak ada filter. | Filter status (`ACTIVE`, `INACTIVE`, `REPLACED`, `ALL`), filter nama kelas, dan kotak pencarian nama/email/kelas. | Perlu parser query string di route handler dan klausa WHERE dinamis di service. |
| **Paginasi** | Tidak ada paginasi. | Paginasi standar PINJAM (`page`, `page_size`, `total_items`, `total_pages`). | Perlu implementasi hitung total + slice query database. |
| **Detail Penugasan** | Tidak ada endpoint GET detail di backend. | Admin dapat membuka detail lengkap penugasan: data mahasiswa, pembuat penugasan, penutup penugasan, alasan penonaktifan, status booking/loan aktif, dan riwayat penugasan kelas tersebut. | Perlu implementasi `GET /api/v1/admin/komting/assignments/{id}`. |
| **UX Penonaktifan** | Admin harus menyalin-tempel (*copy-paste*) UUID `assignment_id` secara manual ke form teks. | Admin cukup menekan tombol "Nonaktifkan" pada baris tabel penugasan aktif atau di halaman detail; sistem otomatis membuka dialog konfirmasi dengan ID terisi. | Integrasi tabel UI dengan *state* modal konfirmasi. |
| **Tautan Navigasi** | Hanya tautan statis ke `/admin/applications`. | Integrasi dua arah: dari daftar assignment bisa langsung membuka aplikasi komting terkait, dan sebaliknya. | Penambahan tautan kontekstual di tabel dan panel detail. |

---

## 3. ATURAN BISNIS & INVARIANT (*BUSINESS RULES*)

Implementasi wajib mematuhi invariant domain yang telah disepakati pada PRD dan Spesifikasi Teknis:

1. **Satu Kelas Maksimal Satu Komting Aktif:**
   - Tidak boleh ada dua baris dengan `class_name` yang sama (case-insensitive) memiliki `status = 'ACTIVE'`.
   - Validasi ini dijamin oleh database constraint `uq_komting_assignments_active_class`.

2. **Satu Mahasiswa Maksimal Satu Penugasan Aktif:**
   - Mahasiswa hanya boleh menjadi komting untuk 1 kelas dalam satu waktu (`uq_komting_assignments_active_user`).

3. **Pergantian Komting Wajib Melalui Verifikasi ADMIN:**
   - Pergantian komting (*replacement*) tidak dilakukan di halaman assignment, melainkan diajukan melalui `/komting/register` dengan tipe `REPLACEMENT` dan disetujui di `/admin/applications`.
   - Saat disetujui, pergantian bersifat **atomik**: penugasan lama diberi status `REPLACED` (`ended_at = NOW()`), dan penugasan baru dibuat dengan status `ACTIVE`.
   - Modul assignment hanya bertugas menampilkan status dan riwayat pergantian tersebut.

4. **Penonaktifan Mandiri oleh ADMIN Memerlukan Alasan:**
   - Penonaktifan langsung di modul assignment hanya untuk menghentikan penugasan (status menjadi `INACTIVE`).
   - Wajib menyertakan `reason` (teks tidak boleh kosong).
   - Dampak transaksi:
     - Seluruh booking berstatus `CONFIRMED` yang belum diambil (*uncollected pickup*) **otomatis dibatalkan**.
     - Loan yang sedang berjalan (*ACTIVE* atau *OVERDUE*) **tetap berjalan** sampai unit proyektor dikembalikan secara fisik ke loket staf.
     - Role pengguna diturunkan kembali menjadi `MAHASISWA` jika tidak memiliki penugasan aktif lain.

5. **Ketahanan Riwayat (*Historical Preservation*):**
   - Baris `komting_assignments` **tidak boleh dihapus (*hard delete*)**.
   - Foreign key menggunakan `ON DELETE RESTRICT`.

6. **Audit Trail Wajib:**
   - Setiap mutasi penonaktifan wajib mencatat log ke `public.audit_logs` dengan aksi `KOMTING_DEACTIVATED` dan entitas `KOMTING_ASSIGNMENT`.

---

## 4. PROPOSAL API CONTRACT

Kami mengusulkan penambahan 2 endpoint baca (*read-only*) resmi pada API Contract PINJAM tanpa mengubah kontrak endpoint `POST` penonaktifan yang sudah ada.

### 4.1 Endpoint 1: Daftar Penugasan Komting
- **Metode & Path:** `GET /api/v1/admin/komting/assignments`
- **Otorisasi:** Bearer Token / Cookie Sesi SSR, Role = `ADMIN`, Akun = `ACTIVE`.
- **Query Parameters:**
  - `page` (integer, opsional, default: `1`): Nomor halaman (min 1).
  - `page_size` (integer, opsional, default: `20`, max `100`): Jumlah data per halaman.
  - `status` (string, opsional): Filter status (`ACTIVE`, `INACTIVE`, `REPLACED`). Jika diabaikan, menampilkan seluruh status.
  - `class_name` (string, opsional): Filter exact/case-insensitive untuk nama kelas tertentu (misal `IF-01`).
  - `search` (string, opsional): Pencarian substring pada `class_name`, nama komting (`full_name`), atau email (`email`).
  - `sort_by` (string, opsional, default: `started_at`): Kolom pengurutan (`started_at`, `class_name`, `created_at`).
  - `sort_order` (string, opsional, default: `desc`): Arah pengurutan (`asc`, `desc`).

#### Format Respons Berhasil (200 OK)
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

#### Format Respons Galat
- `401 Unauthorized`: Token hilang, tidak valid, atau kedaluwarsa (`AUTH_REQUIRED`).
- `403 Forbidden`: Pengguna bukan role `ADMIN` atau akun tidak berstatus `ACTIVE` (`FORBIDDEN`).
- `400 Bad Request`: Format parameter angka tidak valid (`INVALID_QUERY`).

---

### 4.2 Endpoint 2: Detail Penugasan Komting
- **Metode & Path:** `GET /api/v1/admin/komting/assignments/{assignment_id}`
- **Otorisasi:** Bearer Token / Cookie Sesi SSR, Role = `ADMIN`, Akun = `ACTIVE`.
- **Parameter Path:** `assignment_id` (UUIDv4).

#### Format Respons Berhasil (200 OK)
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

#### Format Respons Galat
- `400 Bad Request`: `assignment_id` bukan format UUID yang valid (`INVALID_PARAMETER`).
- `404 Not Found`: Penugasan dengan ID tersebut tidak ditemukan (`ASSIGNMENT_NOT_FOUND`).
- `401 Unauthorized` / `403 Forbidden`: Penolakan autentikasi atau otorisasi.

---

### 4.3 Endpoint Penonaktifan yang Tetap Dipertahankan (Sudah Terverifikasi)
- **Metode & Path:** `POST /api/v1/admin/komting/assignments/{assignment_id}/deactivate`
- **Body:** `{"reason": "Alasan penonaktifan"}`
- **Respons (200 OK):** `{"data": {"success": true}, "meta": {"request_id": "..."}}`
- **Status:** **SUDAH TERPASANG DAN SESUAI KONTRAK**. Tidak perlu perubahan pada endpoint ini.

---

## 5. DAMPAK BASIS DATA (*DATABASE IMPACT*)

1. **Perubahan Skema (DDL):** **TIDAK ADA PERUBAHAN SKEMA WAJIB**.
   - Tabel `public.komting_assignments` sudah memiliki seluruh kolom yang diperlukan (`id`, `user_id`, `class_name`, `status`, `started_at`, `ended_at`, `created_by`, `ended_by`, `end_reason`, `created_at`, `updated_at`).
2. **Kinerja Kueri (*Query Performance*):**
   - Kueri daftar memerlukan relasi data antara `komting_assignments`, `public.users` (untuk nama & email komting), dan `komting_applications` (untuk NIM/student_id).
   - Indeks `idx_komting_assignments_class_started_at` dan `idx_komting_assignments_user_started_at` sudah ada.
   - Volume kelas pada program studi atau fakultas umumnya di bawah 500 baris, sehingga beban kueri sangat ringan.
3. **Data Integrity & Concurrency:**
   - Karena kedua endpoint baru berstatus *read-only*, tidak ada risiko *deadlock* atau mutasi data liar.
   - Panggilan penonaktifan tetap menggunakan locking `FOR UPDATE` yang sudah teruji di fungsi `fn_admin_deactivate_komting_assignment`.

---

## 6. RENCANA IMPLEMENTASI BACKEND (*BACKEND PLAN*)

### 6.1 Domain Types (`src/types/domain.ts`)
Tambahkan tipe pendukung pada domain model:
```typescript
export interface AdminKomtingAssignmentListItem {
  id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  student_id: string | null;
  class_name: string;
  status: AssignmentStatus;
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
  active_loans_count: number;
  active_bookings_count: number;
  created_at: string;
}

export interface AdminKomtingAssignmentDetail {
  id: string;
  class_name: string;
  status: AssignmentStatus;
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
  user: {
    id: string;
    full_name: string;
    email: string;
    student_id: string | null;
    role: string;
    account_status: string;
  };
  created_by: { id: string; full_name: string } | null;
  ended_by: { id: string; full_name: string } | null;
  active_loans: Array<{
    id: string;
    asset_code: string;
    projector_name: string;
    borrowed_at: string;
    due_at: string;
    status: string;
  }>;
  active_bookings: Array<{
    id: string;
    booking_date: string;
    start_time: string;
    status: string;
  }>;
  class_history: Array<{
    id: string;
    user_name: string;
    status: AssignmentStatus;
    started_at: string;
    ended_at: string | null;
    end_reason: string | null;
  }>;
  created_at: string;
  updated_at: string;
}
```

### 6.2 Service Logic (`src/lib/komting/komting-service.ts`)
Tambahkan dua fungsi utama pada modul `komting-service.ts`:
1. `listAdminKomtingAssignments(url: string, deps?: KomtingServiceDeps)`:
   - Mengurai parameter `page`, `page_size`, `status`, `class_name`, `search`, `sort_by`, `sort_order` menggunakan `parseListQuery(url)`.
   - Melakukan query via Supabase Admin Client:
     - Mengambil baris `komting_assignments`.
     - Melakukan join ke `public.users` untuk mengambil nama komting dan email.
     - Melakukan lookup NIM dari baris pendaftaran `komting_applications` terakhir milik user tersebut.
     - Melakukan kalkulasi subquery untuk `active_loans_count` (status = `ACTIVE` atau `OVERDUE`) dan `active_bookings_count` (status = `CONFIRMED`).
   - Mengembalikan daftar item beserta metadata paginasi.
2. `getAdminKomtingAssignmentDetail(assignmentIdParam: string, deps?: KomtingServiceDeps)`:
   - Memvalidasi format UUID menggunakan `parseUuidParam(assignmentIdParam, "assignment_id")`.
   - Mengambil data penugasan berdasarkan ID. Jika tidak ada, melempar `AuthError` 404 (`ASSIGNMENT_NOT_FOUND`).
   - Mengambil relasi profil pengguna, nama admin pembuat (`created_by`), dan admin penonaktif (`ended_by`).
   - Mengambil daftar pinjaman aktif mahasiswa tersebut dari tabel `loans` yang terhubung ke `projectors`.
   - Mengambil histori seluruh penugasan untuk `class_name` yang sama (diurutkan berdasarkan `started_at DESC`) untuk memperlihatkan riwayat suksesi kelas.

### 6.3 Route Handlers (`src/app/api/v1/admin/komting/assignments/`)
1. Buat berkas baru: `src/app/api/v1/admin/komting/assignments/route.ts`:
   - Tangani HTTP `GET`.
   - Jalankan guard `await requireAdmin(request)`.
   - Panggil `listAdminKomtingAssignments(request.url)`.
   - Kembalikan respons via `jsonList(result.items, result.pagination, { status: 200, requestId })`.
2. Buat berkas baru: `src/app/api/v1/admin/komting/assignments/[assignmentId]/route.ts`:
   - Tangani HTTP `GET`.
   - Jalankan guard `await requireAdmin(request)`.
   - Ekstrak parameter `assignmentId` dari `routeContext.params`.
   - Panggil `getAdminKomtingAssignmentDetail(assignmentId)`.
   - Kembalikan respons via `jsonSuccess(detail, { status: 200, requestId })`.

### 6.4 Service Client & Contracts (`src/services/`)
1. Perbarui [src/services/contracts.ts](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/services/contracts.ts):
   Tambahkan kontrak method pada interface `ApplicationService`:
   ```typescript
   listAssignments(params?: ListQueryParams & {
     status?: AssignmentStatus;
     class_name?: string;
     search?: string;
   }): Promise<ApiListResponse<AdminKomtingAssignmentListItem>>;

   getAssignmentDetail(
     assignmentId: string
   ): Promise<ApiSingleResponse<AdminKomtingAssignmentDetail>>;
   ```
2. Perbarui [src/services/api/api-services.ts](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/services/api/api-services.ts):
   Implementasikan pemanggilan HTTP `apiClient.get()` ke endpoint baru.
3. Perbarui [src/services/mock/mock-services.ts](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/services/mock/mock-services.ts):
   Sediakan store simulasi penugasan agar pengujian mock frontend tetap berjalan mulus.

---

## 7. RENCANA IMPLEMENTASI FRONTEND (*FRONTEND PLAN*)

### 7.1 Pembaruan Halaman `/admin/assignments`
Perbarui komponen [src/features/admin/admin-assignments-view.tsx](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/features/admin/admin-assignments-view.tsx):
1. **Hapus Alert "Belum Tersedia di API Contract":**
   Ganti banner pembatas dengan statistik ringkas (*Metric Cards*):
   - Total Penugasan Aktif
   - Total Kelas Terdaftar
   - Penugasan Selesai/Diganti
2. **Bilah Pencarian & Filter:**
   - Dropdown Filter Status: `Semua Status`, `Aktif (ACTIVE)`, `Nonaktif (INACTIVE)`, `Digantikan (REPLACED)`.
   - Input teks pencarian: `Cari kelas, nama komting, atau email...`.
   - Debounce pencarian 300ms untuk mencegah spam request.
3. **Tabel Data Penugasan (`DataTable`):**
   - Kolom:
     - **Kelas:** Badge kelas (misal `IF-01`).
     - **Komting:** Nama Lengkap, NIM/Email.
     - **Status:** Badge warna (Hijau: `ACTIVE`, Abu-abu: `INACTIVE`, Kuning: `REPLACED`).
     - **Periode:** Tanggal Mulai (`dd MMM yyyy`) s/d Tanggal Berakhir (`-` jika aktif).
     - **Beban Aktif:** Indikator jumlah pinjaman unit yang sedang berjalan (`X Unit`).
     - **Aksi:**
       - Tombol **"Lihat Detail"** (Membuka panel drawer atau dialog detail penugasan).
       - Tombol **"Nonaktifkan"** (Hanya muncul jika status `ACTIVE`).
4. **Paginasi:**
   - Navigasi halaman sebelumnya/selanjutnya, tombol lompat halaman, dan keterangan `Menampilkan X–Y dari Z penugasan`.
5. **Penyempurnaan Alur Penonaktifan:**
   - Ketika tombol "Nonaktifkan" di tabel ditekan, `ConfirmDialog` langsung terbuka dengan konteks nama kelas dan nama komting yang jelas.
   - Form penonaktifan manual yang meminta admin mengetik UUID dihilangkan, digantikan dengan dialog penonaktifan kontekstual yang aman.
   - Setelah penonaktifan berhasil, tabel otomatis memuat ulang data terbaru (*auto refresh*).

### 7.2 Panel Detail Penugasan (Modal / Drawer)
Tampilkan dialog detail lengkap saat tombol "Lihat Detail" ditekan:
- Informasi Profil Komting (Nama, NIM, Email, Status Akun).
- Identitas Penugasan (Kelas, Tanggal Mulai, Tanggal Berakhir, Alasan Berhenti jika ada).
- Informasi Petugas Administrator yang menyetujui penugasan pertama kali.
- Daftar Peminjaman Proyektor Aktif (Kode aset, merek, estimasi kembali).
- Riwayat Suksesi Komting di kelas tersebut (melihat komting sebelum-sebelumnya).
- Tombol aksi cepat: "Nonaktifkan Penugasan" (jika masih aktif) atau "Buka Verifikasi Pengganti" (link ke `/admin/applications`).

---

## 8. KEAMANAN & RBAC (*SECURITY & RBAC*)

1. **Prinsip Hak Akses Terkecil (*Least Privilege*):**
   - Kedua endpoint baru dilindungi oleh guard server-side `requireAdmin(request)`.
   - Role `KOMTING`, `STAFF`, maupun pengguna tanpa login akan ditolak secara mutlak dengan status HTTP `401 AUTH_REQUIRED` atau `403 FORBIDDEN`.
2. **Sanitasi Parameter & Pencegahan Injeksi:**
   - Parameter pencarian disanitasi dari karakter regex/wildcard berbahaya sebelum dimasukkan ke dalam kueri Supabase.
   - Parameter UUID divalidasi dengan regex standar RFC 4122.
3. **Penyembunyian Data Sensitif:**
   - Password hash, refresh token, auth provider ID, dan session token **tidak pernah** disertakan dalam response payload.
4. **Pencegahan Bypass Client-Side:**
   - Client tidak dapat mengubah status assignment secara langsung melalui PATCH/PUT. Status hanya bisa diubah melalui aksi penonaktifan atau persetujuan aplikasi pergantian.

---

## 9. PENCATATAN AUDIT (*AUDIT LOGGING*)

1. **Aksi Mutasi yang Tercatat:**
   - Operasi penonaktifan menghasilkan rekaman `public.audit_logs`:
     - `actor_role`: `ADMIN`
     - `actor_user_id`: UUID admin yang login
     - `action`: `KOMTING_DEACTIVATED`
     - `entity_type`: `KOMTING_ASSIGNMENT`
     - `entity_id`: UUID assignment yang dinonaktifkan
     - `reason`: Alasan penonaktifan dari form
     - `before_data`: Status lama (`ACTIVE`), tanggal mulai
     - `after_data`: Status baru (`INACTIVE`), tanggal berakhir, pembatalan booking terkait
2. **Kesesuaian dengan Filter Audit Log:**
   - Nilai enum `KOMTING_ASSIGNMENT` telah diverifikasi tersedia di database dan telah masuk dalam filter dropdown audit log ADMIN (`admin-audit-logs-list-view.tsx`).

---

## 10. STRATEGI PENGUJIAN (*TESTING STRATEGY*)

Pengujian akan dijalankan secara berlapis untuk memastikan tidak ada regresi:

### 10.1 Backend Unit Tests (Node Test Runner)
Tambahkan test suite baru pada `tests/be2/` atau perbarui `tests/be2/profile-and-komting.test.ts`:
1. `GET /api/v1/admin/komting/assignments`:
   - Menguji penolakan 401 bagi request tanpa token.
   - Menguji penolakan 403 bagi role `KOMTING` dan `STAFF`.
   - Menguji filter status (`ACTIVE`, `INACTIVE`, `REPLACED`).
   - Menguji filter nama kelas dan pencarian kata kunci.
   - Menguji kebenaran struktur paginasi (`page`, `page_size`, `total_items`).
2. `GET /api/v1/admin/komting/assignments/[assignmentId]`:
   - Menguji penolakan 400 untuk format UUID cacat.
   - Menguji penolakan 404 untuk assignment ID yang tidak ada.
   - Menguji keberhasilan 200 dengan payload detail lengkap (user info, active loans, class history).

### 10.2 Frontend Component Tests (Vitest + Testing Library)
Perbarui [src/features/admin/__tests__/admin-assignments.test.tsx](file:///Users/user/Desktop/TUGAS_KEEGAN%20/SEM%203/BLOK%202/Metode%20Numerik/PINJAM/src/features/admin/__tests__/admin-assignments.test.tsx):
1. Memastikan tabel memuat daftar penugasan saat halaman dibuka.
2. Memastikan filter status memperbarui data tabel sesuai pilihan.
3. Memastikan pencarian nama/kelas berfungsi.
4. Memastikan dialog detail penugasan menampilkan data mahasiswa dan riwayat kelas secara tepat.
5. Memastikan penonaktifan penugasan dari tabel berhasil memicu konfirmasi dialog dan memuat ulang tabel.

### 10.3 Regresi Suite Lengkap
Sebelum branch disatukan kembali, jalankan rangkaian pengujian menyeluruh:
```bash
npm run test:unit:be && npm run test:unit:fe && npm run typecheck && npm run lint && npm run build
```

---

## 11. KEBUTUHAN MIGRASI BASIS DATA (*MIGRATION REQUIREMENTS*)

### Evaluasi Kebutuhan Migrasi:
- **Status Migrasi Skema:** **TIDAK DIPERLUKAN (0 MIGRATION BARU)**.
- **Justifikasi Teknis:**
  1. Seluruh 17 migrasi yang ada (`001` s/d `017`) telah mencakup tabel `public.komting_assignments`, fungsi atomik penonaktifan, fungsi pergantian komting, RLS policies, dan index kunci.
  2. Semua informasi yang dibutuhkan oleh endpoint daftar dan detail dapat dipenuhi melalui kueri relasional (*JOIN*) standar terhadap tabel yang sudah ada (`users`, `komting_applications`, `loans`, `bookings`).
  3. Menjaga stabilitas basis data `PINJAM_TESTING` tanpa risiko perubahan DDL.

---

## 12. KRITERIA PENERIMAAN (*ACCEPTANCE CRITERIA*)

Fitur Manajemen Assignment Komting (MOD-13) dinyatakan selesai dan lulus UAT jika memenuhi kriteria berikut:

- [ ] **AC-01:** Admin dapat membuka halaman `/admin/assignments` dan melihat tabel daftar seluruh penugasan komting tanpa pesan galat atau peringatan gap kontrak.
- [ ] **AC-02:** Tabel daftar menampilkan identitas kelas, nama komting, email, NIM (student_id), status penugasan, tanggal mulai, dan status loan/booking aktif.
- [ ] **AC-03:** Filter status (`Semua`, `ACTIVE`, `INACTIVE`, `REPLACED`) berfungsi menyaring data tabel secara akurat.
- [ ] **AC-04:** Kotak pencarian dapat menyaring penugasan berdasarkan nama komting, email, maupun nama kelas.
- [ ] **AC-05:** Paginasi data berjalan normal dan menampilkan jumlah halaman serta total baris yang valid.
- [ ] **AC-06:** Admin dapat mengklik tombol "Lihat Detail" untuk memeriksa rincian penugasan, mahasiswa bersangkutan, pembuat penugasan, pinjaman aktif, dan histori komting kelas tersebut.
- [ ] **AC-07:** Admin dapat menonaktifkan penugasan aktif langsung dari tombol aksi tabel/detail dengan memasukkan alasan yang valid pada dialog konfirmasi.
- [ ] **AC-08:** Penonaktifan membatalkan booking yang belum diambil, mempertahankan loan berjalan, dan tercatat di audit log.
- [ ] **AC-09:** Non-admin (KOMTING, STAFF, unauthenticated) dilarang mengakses endpoint `GET /api/v1/admin/komting/assignments` dan detailnya (HTTP 401/403).
- [ ] **AC-10:** Seluruh automated unit tests (backend & frontend), typecheck, lint, dan production build lulus 100%.

---

## 13. KEPUTUSAN YANG MEMBUTUHKAN PERSETUJUAN (*DECISIONS REQUIRING APPROVAL*)

Sebelum memulai penulisan kode pada feature branch `feat/admin-komting-assignments`, berikut adalah poin keputusan desain untuk disetujui:

1. **[KEPUTUSAN #1] Format Data Detail Relasional:**
   - *Opsi A (Direkomendasikan):* Endpoint detail `GET /api/v1/admin/komting/assignments/{id}` langsung menyertakan objek relasi `active_loans`, `active_bookings`, dan `class_history` secara inline dalam satu payload JSON. Hal ini menghemat round-trip HTTP dan membuat UI dialog detail responsif seketika.
   - *Opsi B:* Endpoint detail hanya mengembalikan kolom tabel `komting_assignments` murni, dan frontend melakukan fetch terpisah ke endpoint loan/booking.
   - *Rekomendasi:* **Opsi A** (lebih efisien dan mematuhi prinsip UI atomic PINJAM).

2. **[KEPUTUSAN #2] Tampilan Antarmuka Detail:**
   - *Opsi A (Direkomendasikan):* Detail ditampilkan dalam bentuk **Dialog Modal / Drawer Panel** di halaman yang sama (`/admin/assignments`), sehingga Admin tetap mempertahankan konteks filter dan paginasi tabel saat menutup detail.
   - *Opsi B:* Detail dibuatkan halaman terpisah di `/admin/assignments/[id]`.
   - *Rekomendasi:* **Opsi A** untuk kecepatan kerja operasional admin, dengan dukungan *fallback deep-link* `/admin/assignments/[id]` jika diperlukan rute langsung.

3. **[KEPUTUSAN #3] Penanganan Data Seeder Historis tanpa NIM (Student ID):**
   - *Kondisi:* Pada data seeder awal tertentu, `student_id` berada di tabel `komting_applications`, namun akun pengujian lama mungkin tidak memiliki baris aplikasi yang cocok.
   - *Penetapan:* Nilai `student_id` dikembalikan sebagai `string` jika ada di aplikasi pendaftaran yang disetujui, atau `null` jika tidak ditemukan (ditampilkan sebagai `"-"` di UI).
