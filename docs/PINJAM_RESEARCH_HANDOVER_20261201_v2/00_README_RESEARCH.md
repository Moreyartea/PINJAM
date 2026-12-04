# Paket serah terima penelitian PINJAM

Tanggal penyusunan: **30 November 2026 (WIB)**. Penerima: anggota tim penulis jurnal. Paket ini adalah bahan kerja dan register bukti, **bukan artikel final atau sertifikat kelulusan UAT**.

## Tujuan dan judul

Judul penelitian yang diberikan pemilik proyek untuk serah terima ini:

**Rancang Bangun PINJAM (Platform Informasi dan Jaringan Administrasi Manajemen Aset): Sistem Peminjaman Proyektor Berbasis Dual-Scan QR dan Verifikasi Tatap Muka di FMIPA UNIMED.**

Tujuan paket: membantu penulis menelusuri kebutuhan, desain, implementasi dan hasil pengujian yang benar-benar tersedia, sekaligus membatasi klaim yang belum mempunyai data. Konteks institusi dan judul berasal dari pengguna; ini bukan bukti persetujuan institusi, observasi lapangan atau pengumpulan data responden. Sumber: [01_SYSTEM_OVERVIEW.md](01_SYSTEM_OVERVIEW.md) dan [07_RESEARCH_GAPS.md](07_RESEARCH_GAPS.md).

## Isi dan urutan membaca

| Urutan | Berkas | Kegunaan |
|---|---|---|
| 1 | [00_README_RESEARCH.md](00_README_RESEARCH.md) | Ruang lingkup, versi, provenance dan penggunaan arsip |
| 2 | [09_JOURNAL_HANDOVER.md](09_JOURNAL_HANDOVER.md) | Ringkasan untuk penulis; panduan klaim dan metode |
| 3 | [01_SYSTEM_OVERVIEW.md](01_SYSTEM_OVERVIEW.md) | Masalah, tujuan, aktor dan batas sistem |
| 4 | [02_ARCHITECTURE.md](02_ARCHITECTURE.md) | Arsitektur dan alur bisnis |
| 5 | [03_FEATURE_MATRIX.md](03_FEATURE_MATRIX.md) | FR-001–FR-028, endpoint, source dan test |
| 6 | [04_DATABASE_DOCUMENTATION.md](04_DATABASE_DOCUMENTATION.md) | Database, relasi, migrasi, audit dan RPC |
| 7 | [05_TEST_EVIDENCE.md](05_TEST_EVIDENCE.md) | Hasil historis dan batas pengujian |
| 8 | [06_SCREENSHOT_PLAN.md](06_SCREENSHOT_PLAN.md) | Rencana24 screenshot; bukan gambar yang telah diambil |
| 9 | [07_RESEARCH_GAPS.md](07_RESEARCH_GAPS.md) | Gap bukti dan rencana pengumpulan |
| 10 | [08_JOURNAL_READINESS.md](08_JOURNAL_READINESS.md) | Gate kesiapan artikel |
| 11 | [10_EVIDENCE_COLLECTION_CHECKLIST.md](10_EVIDENCE_COLLECTION_CHECKLIST.md) | Checklist pengumpulan bukti selanjutnya |

Total **11 dokumen Markdown**: delapan salinan identik dan tiga panduan baru. ZIP tidak menyertakan source aplikasi, PRD lengkap, API contract lengkap, raw log, screenshot, dump database, Auth, Storage atau konfigurasi lingkungan. Ini paket dokumentasi, bukan paket aplikasi/backup.

## Snapshot yang dianalisis oleh inventarisasi asal

| Snapshot | Branch/ref pada inventarisasi | Commit | Batas penting |
|---|---|---|---|
| A | `fix/frontend-navigation-review` | `ce60a6dd352f8030b9aa46a0727424ca88b063d6` | Source frontend/navigasi dan migrasi001–024; UI MOD-14 masih placeholder pada snapshot ini |
| B | `integration/backend-final` | `8d1db7b1f41ad7abaa4ff0fec03620bab749156d` | Perbaikan backend dan migrasi025–028 dibaca melalui ref lokal, tanpa checkout |

**A dan B tidak otomatis merupakan satu snapshot fullstack tervalidasi.** Angka pengujian, daftar fitur dan status penerapan database tidak boleh dipindahkan antarcommit tanpa verifikasi. Status branch tim yang lebih baru harus dikumpulkan sebagai bukti bertanggal baru. Tidak ada fetch, query remote atau audit repository ulang pada tahap pengemasan. Sumber: kepala/provenance dokumen01–08.

## Kategori bukti wajib dipertahankan

| Label | Arti | Penggunaan yang tepat |
|---|---|---|
| REQ | Kebutuhan PRD/kontrak | “PRD mensyaratkan…”; bukan “pengujian membuktikan…” |
| SOURCE A/B | Implementasi yang diperiksa pada inventarisasi asal | “Source menyediakan…” disertai snapshot; bukan klaim runtime atau UAT |
| LOG-HIST | Ringkasan log eksekusi terdahulu yang diperiksa | **353 tes frontend PASS merupakan bukti historis, bukan eksekusi ulang saat dokumentasi/pengemasan** |
| REPORTED | Laporan repository atau pernyataan pengguna | Sebut asal, waktu/cakupan bila ada dan keterbatasan bukti mentah |
| OBSERVASI LANGSUNG | Peristiwa yang benar-benar disaksikan dan dicatat | Pada pengemasan ini hanya pemeriksaan file/hash/arsip; tidak ada observasi UI, tatap muka atau transaksi baru |
| NOT VERIFIED / GAP | Data belum tersedia atau pekerjaan belum lengkap | Jangan diberi status PASS atau diisi angka perkiraan sebagai hasil |

Review visual root, ADMIN dan STAFF sebelumnya adalah **observasi yang dilaporkan pengguna**; bukan observasi langsung penyusun paket. KOMTING visual, UAT return menyeluruh, MOD-14 UI, performa dan kepuasan belum mempunyai bukti lengkap dalam paket. Rujukan utama: [05_TEST_EVIDENCE.md](05_TEST_EVIDENCE.md) dan [08_JOURNAL_READINESS.md](08_JOURNAL_READINESS.md).

## Cara menelusuri sumber setelah ekstraksi ZIP

1. Ekstrak ke direktori baru; hindari menimpa pekerjaan tim. Semua dokumen paket saling terhubung melalui tautan relatif.
2. Tautan `../../src/...`, `../../supabase/...` dan `../../PRD...` sengaja dipertahankan dari dokumen asli. Tautan tersebut memerlukan paket pada `docs/PINJAM_RESEARCH_HANDOVER/` di dalam salinan repository yang sesuai. Jika ZIP dibuka mandiri, source yang dirujuk memang tidak ikut dibundel.
3. Untuk meninjau source A/B, gunakan repository `Moreyartea/PINJAM` pada commit yang tercantum. Template permalink: `https://github.com/Moreyartea/PINJAM/blob/<commit>/<path>`. Akses repository mungkin diperlukan. Source A tidak boleh diganti secara diam-diam dengan file terbaru branch lain.
4. Tautan B yang sudah memakai SHA tetap dipertahankan. Path `/tmp/...` pada dokumen05 adalah lokasi artefak historis di mesin pembuat inventarisasi; bukan file yang tersedia bagi penerima ZIP. Hash log bukan pengganti raw log atau attestation commit.
5. Jika ada informasi bertentangan, catat sebagai gap dan minta bukti baru; jangan mengedit salinan01–08 untuk membuat status terlihat selesai. Pernyataan “hanya delapan dokumen dibuat” dalam dokumen08 adalah catatan lingkup inventarisasi asal, bukan jumlah isi paket baru ini.

### Catatan presisi rujukan

Dalam dokumen03, beberapa kolom endpoint adalah ringkasan kelompok fitur. Inventaris route rinci di bagian akhirnya lebih presisi. Contohnya ringkasan STAFF menulis `/staff/onboarding/*`, sedangkan daftar route menuliskan `/api/v1/staff-onboarding/accept`, `/complete`, dan `/status`. Gunakan daftar rinci saat membahas URL API. Path halaman UI dan path API tidak saling menggantikan. Catatan ini tidak mengubah delapan dokumen asal atau source.

## Integritas salinan01–08

Delapan file berikut disalin byte demi byte dari `docs/research-evidence/`. SHA-256 digunakan untuk memeriksa identitas file, bukan membuktikan validitas ilmiah semua klaim di dalamnya.

| Berkas | SHA-256 salinan/asli |
|---|---|
| `01_SYSTEM_OVERVIEW.md` | `f55a20111a33fd480a3604ac9f4aa2dd4b6a5d54f5928ea59c3364a024f1ba2c` |
| `02_ARCHITECTURE.md` | `e5a9dbfa5da5934d03bece943a9500a36522578bb975240253888c79cd0736eb` |
| `03_FEATURE_MATRIX.md` | `04f22bfe0fc07176ad27031b10e4841222aad1a26e4e02fd70475ed539857b9d` |
| `04_DATABASE_DOCUMENTATION.md` | `3a20e1bf8ef811a468d7ae16767a37116100a05ebbf851c76266ccdbf24d83b4` |
| `05_TEST_EVIDENCE.md` | `9a7d6e5033dea5703b91e62d0ec88627040ac5f9f2add95b4ff8bc42364905fb` |
| `06_SCREENSHOT_PLAN.md` | `3efa417b121b6a119b4adc91be12e5391db6aeccc9b6b4b8be83e7fb5f347b0d` |
| `07_RESEARCH_GAPS.md` | `9e7fe243bb2f2319ca176e1899661384fd1a856d6c6d2d2e34359e8e1dcf7e4d` |
| `08_JOURNAL_READINESS.md` | `2ed306ba6ca9820816ae60e447c5e2d5f31382e7357e2110ded3513833a2eba9` |

## Batas keamanan dan pemakaian

Tidak ada kredensial, identitas pribadi, token, QR operasional, URL recovery atau dump database yang sengaja disertakan. Jangan menambahkan lampiran privat ke folder ini sebelum dibagikan. Gunakan fixture sintetis, redaksi dan persetujuan untuk pengumpulan data lanjutan. Tidak ada database diakses, source/environment diubah, pengujian dijalankan ulang, commit/push/merge/rebase atau pergantian branch dalam pengemasan ini.

Paket siap diserahkan sebagai bahan penelitian; kelengkapan paket tidak berarti penelitian empiris atau UAT telah selesai.
