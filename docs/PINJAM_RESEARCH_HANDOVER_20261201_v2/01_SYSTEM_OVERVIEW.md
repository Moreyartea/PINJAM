# Gambaran sistem dan batas klaim penelitian

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Identitas dan sumber kebutuhan

Judul usulan pengguna: **Rancang Bangun PINJAM (Platform Informasi dan Jaringan Administrasi Manajemen Aset): Sistem Peminjaman Proyektor Berbasis Dual-Scan QR dan Verifikasi Tatap Muka di FMIPA UNIMED.** Nama institusi dan konteks pelaksanaan penelitian berasal dari pengguna (**REPORTED**); repository belum membuktikan penelitian lapangan di institusi tersebut.

Baseline kebutuhan adalah [PRD_PINJAM_FINAL.md](../../PRD_PINJAM_FINAL.md) **v2.0.0**, khususnya §1–§5, §7 dan FR-001–FR-028; kontrak operasional [API_CONTRACT_PINJAM.md](../../API_CONTRACT_PINJAM.md). [BACKEND_SPEC_PINJAM.md](../../BACKEND_SPEC_PINJAM.md) merupakan rancangan teknis berstatus Draft, sehingga tidak dipakai sebagai bukti deployment aktual (**REQ/SOURCE A**).

## Masalah dan tujuan

| Masalah yang dirumuskan | Tujuan sistem | Bukti dan kepastian |
|---|---|---|
| Benturan jadwal dan unit yang dianggap tersedia hanya karena waktu berakhir | Validasi konflik dan status fisik unit di server | PRD §2–§3, §7.3–§7.6; **REQ**, bukan hasil observasi kuantitatif |
| Penggantian KOMTING dan histori penugasan tidak konsisten | Persetujuan ADMIN, satu penugasan aktif per kelas/pengguna, histori tetap tersimpan | PRD §7.1, §7.14; **REQ**; DDL/RPC dibahas dalam dokumen04 |
| Serah-terima tanpa konfirmasi dan inspeksi yang sulit ditelusuri | QR tervalidasi server, konfirmasi STAFF, inspeksi dan bukti foto | PRD §7.10–§7.11; **REQ**; source dalam dokumen03 |
| Perubahan operasional tidak tercatat | Audit actor, waktu, alasan dan before/after sesuai aksi | PRD FR-024/FR-028; **REQ**, bukan sertifikasi keamanan |

Belum tersedia baseline lapangan tentang frekuensi benturan, durasi layanan manual, kehilangan aset, maupun perbandingan sebelum–sesudah. Masalah pada PRD adalah dasar perancangan, bukan hasil survei (**NOT VERIFIED**).

## Aktor dan batas akses

| Aktor | Tanggung jawab | Pembatasan |
|---|---|---|
| KOMTING | Pengajuan, melihat ketersediaan, booking, menyajikan QR, histori | Booking memerlukan akun dan assignment aktif; tidak mengonfirmasi pickup/return sendiri |
| STAFF | Validasi QR, serah-terima tatap muka, return, inspeksi, maintenance | Tidak menyetujui KOMTING atau menaikkan role; akun dikelola ADMIN |
| ADMIN | Persetujuan/penggantian assignment, inventaris, jam operasi, STAFF, kelas/periode, audit, koreksi terbatas | Bukan izin menghapus audit atau mengubah transaksi sewenang-wenang |

Sumber: PRD §5, [src/lib/auth/guards.ts](../../src/lib/auth/guards.ts) (`requireActiveKomting`, `requireStaffOrAdmin`, `requireAdmin`) dan [src/lib/auth/session.ts](../../src/lib/auth/session.ts). **REQ + SOURCE A**. Guard frontend membantu navigasi; keputusan izin tetap server.

## Ruang lingkup

Termasuk registrasi dan verifikasi email, assignment KOMTING, inventaris/jam operasi, booking hari ini/besok, QR pickup/return, inspeksi/bukti foto, maintenance, pembatalan/expiry, reminder, STAFF, master kelas/periode, dashboard, histori, audit, dan koreksi terbatas (**REQ**, PRD §4, §7, FR-001–FR-028).

Di luar klaim penelitian: pengenalan wajah, pembayaran/denda otomatis, sanksi akademik otomatis, auto-return, aplikasi mobile native dan integrasi akademik eksternal. Source mempunyai `loan_fines` dan parameter denda manual; keberadaan struktur tersebut tidak membuktikan fitur pembayaran atau denda otomatis. Sumber: PRD §4/§7.11–§7.12, [src/lib/loans/return-service.ts](../../src/lib/loans/return-service.ts), migrasi016/020 (**REQ/SOURCE A**).

## Definisi operasional inti

**Dual-scan** pada baseline berarti QR yang sama divalidasi pada pickup dan pada return; bukan dua orang memindai bersamaan. Scan tidak dengan sendirinya mengubah status. STAFF/ADMIN mengonfirmasi serah-terima setelah pemeriksaan langsung. Konfirmasi perangkat lunak mencatat tindakan petugas; tidak membuktikan secara otomatis pertemuan fisik atau identitas biometrik. Sumber: PRD §7.10–§7.11, [API_CONTRACT_PINJAM.md](../../API_CONTRACT_PINJAM.md) bagian QR/return, [src/features/staff/staff-qr-scan-view.tsx](../../src/features/staff/staff-qr-scan-view.tsx), [src/features/staff/pickup-confirmation-panel.tsx](../../src/features/staff/pickup-confirmation-panel.tsx) (**REQ/SOURCE A**).

## Posisi progres

A memuat migrasi001–024 dan UI MOD-14 masih placeholder. B memuat perbaikan registrasi, maintenance, audit inventaris dan rate limiting melalui025–028. Penggabungan B ke frontend aktif dan penerapan025–028 remote tidak dibuktikan oleh inventarisasi ini. Pengguna melaporkan UAT menyeluruh belum selesai. Lihat [matriks fitur](03_FEATURE_MATRIX.md), [bukti tes](05_TEST_EVIDENCE.md), dan [kesiapan jurnal](08_JOURNAL_READINESS.md).
