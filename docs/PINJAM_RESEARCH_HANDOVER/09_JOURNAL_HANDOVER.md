# Ringkasan serah terima kepada penulis jurnal PINJAM

Tanggal: **30 November 2026 (WIB)**. Ringkasan ini disusun dari seluruh dokumen01–08, bukan audit ulang atau artikel jurnal final. Gunakan kategori bukti pada [00_README_RESEARCH.md](00_README_RESEARCH.md).

## 1. Judul penelitian

**Rancang Bangun PINJAM (Platform Informasi dan Jaringan Administrasi Manajemen Aset): Sistem Peminjaman Proyektor Berbasis Dual-Scan QR dan Verifikasi Tatap Muka di FMIPA UNIMED.**

Ini judul yang diberikan pemilik proyek. Pelaksanaan studi di institusi, izin dan validasi kebutuhan lapangan belum dibuktikan oleh paket (**REPORTED**, dokumen01/07).

## 2. Latar belakang dan tujuan berdasarkan bukti

PRD v2.0.0 merumuskan risiko benturan peminjaman, status ketersediaan yang tidak sesuai keadaan fisik, penugasan KOMTING yang perlu ditelusuri, serah-terima/inspeksi yang tidak konsisten, serta perubahan tanpa audit. Sistem dirancang untuk mengatur akses berdasarkan peran, memvalidasi jadwal/unit di server, mempertahankan histori, dan mencatat pickup/return yang dikonfirmasi petugas (**REQ**). Sumber: [01_SYSTEM_OVERVIEW.md](01_SYSTEM_OVERVIEW.md) §Masalah dan tujuan; pemetaan implementasi pada [03_FEATURE_MATRIX.md](03_FEATURE_MATRIX.md).

Belum ada data frekuensi masalah, durasi layanan manual atau perbandingan sebelum–sesudah. Gunakan kalimat “kebutuhan yang dirumuskan dalam PRD”, bukan “hasil observasi menunjukkan penurunan…” (**NOT VERIFIED**, dokumen07).

## 3. Metode pengembangan yang dapat dipertanggungjawabkan

Artefak pada dokumen01–05 mendukung rekonstruksi kegiatan rekayasa berikut: pendefinisian kebutuhan melalui PRD; penyusunan kontrak API; desain schema/RPC dan keamanan; implementasi UI, service dan repository; perbaikan bertahap; pengujian unit/integrasi serta regresi PostgreSQL lokal yang dilaporkan.

Ini **rekonstruksi dari artefak desain, source dan laporan**, bukan bukti bahwa tim secara formal menerapkan Waterfall, Scrum, prototyping, R&D, Design Science atau metode penelitian tertentu. Penulis perlu konfirmasi tim mengenai metode, tahapan, tanggal, peserta, instrumen dan catatan pelaksanaannya sebelum memberi label metodologis. Keberadaan banyak migrasi atau commit tidak sendirinya membuktikan metode formal maupun keberhasilan setiap tahap. Sumber: dokumen01–05 dan07 (**REQ/SOURCE/REPORTED**).

Metode pengumpulan saat ini adalah inventarisasi bukti dokumenter/source dengan pemisahan provenance. Tidak ada eksperimen performa atau evaluasi pengguna baru yang dilakukan pada tahap inventarisasi maupun serah terima.

## 4. Arsitektur, teknologi dan versi

Source menggunakan Next.js16, React, TypeScript, Supabase Auth, PostgreSQL dan Storage. UI melalui service API/mock; route Next.js melakukan validasi sesi/role/status; domain service memanggil repository/RPC. RLS, constraint dan privilege database mendukung kontrol akses; audit dan outbox mendukung penelusuran serta pengiriman email terpisah dari transaksi bisnis. Sumber: [02_ARCHITECTURE.md](02_ARCHITECTURE.md), [04_DATABASE_DOCUMENTATION.md](04_DATABASE_DOCUMENTATION.md) (**SOURCE A/B**, bukan topologi deployment yang baru diamati).

Snapshot A `ce60a6dd352f8030b9aa46a0727424ca88b063d6` memuat001–024 dan perbaikan navigasi. Snapshot B `8d1db7b1f41ad7abaa4ff0fec03620bab749156d` memuat025–028 dan remediasi backend. **Jangan menggabungkan keduanya dalam satu klaim fullstack tervalidasi.** Keberadaan file migrasi tidak membuktikan penerapan remote; konfigurasi ingress, Auth, Storage dan scheduler bukan hasil pemeriksaan baru paket ini.

RPC dapat menjaga atomisitas perubahan database pada jalur tertentu. Storage dan PostgreSQL bukan satu transaksi ACID; return mempunyai tahap reservasi idempotency, upload dan RPC dengan penanganan hasil ambigu. Bukti desain ini tidak sama dengan bukti semua skenario gagal telah diuji live. Sumber: dokumen02/04/05 (**SOURCE** dan hasil historis terpisah).

## 5. Dual-scan QR dan verifikasi tatap muka

Alur yang dirancang dan tersedia dalam source:

1. KOMTING yang memenuhi syarat membuat booking; sistem menyediakan QR opaque terikat transaksi.
2. STAFF/ADMIN memindai QR untuk PICKUP. Server memvalidasi token, binding, status dan waktu; scan sendiri tidak menyerahkan unit.
3. Petugas memeriksa langsung lalu mengonfirmasi pickup. Booking menjadi FULFILLED, loan ACTIVE, unit BORROWED pada jalur database atomik.
4. Pada pengembalian, QR yang sama divalidasi untuk RETURN, dengan binding/lifecycle yang sesuai.
5. Petugas memeriksa kondisi dan kelengkapan, menambahkan bukti bila diperlukan, lalu mengonfirmasi return. Loan menjadi RETURNED; inspection dan disposition unit dicatat.

Sumber: dokumen01/02/03/04 (**REQ/SOURCE A**). QR kedaluwarsa untuk pickup bukan izin bypass umum; revoked tetap ditolak, late pickup memerlukan jalur ADMIN khusus. PRD menyebut COMPLETED untuk konsep loan selesai, sedangkan API/SQL menggunakan RETURNED; glosarium tim perlu dikonfirmasi.

“Dual-scan” berarti dua tahap penggunaan QR yang sama, bukan dua aktor memindai bersamaan. “Tatap muka” adalah SOP manusia; aplikasi tidak melakukan pengenalan wajah dan catatan konfirmasi tidak otomatis membuktikan kehadiran fisik. Observasi perangkat/aktor nyata untuk klaim tersebut masih perlu dikumpulkan (**NOT VERIFIED**, dokumen06/07).

## 6. Fitur utama per role

| Role | Fitur yang dapat ditelusuri | Batas kelengkapan |
|---|---|---|
| KOMTING | Registrasi/verifikasi/pengajuan, status persetujuan, ketersediaan, booking, tiket QR dan histori | Alur pengguna baru diperbaiki di B/SQL025; belum otomatis ada pada A |
| STAFF | Scan dan konfirmasi pickup/return, inspeksi/foto, dashboard dan maintenance | Kamera/Storage dan return live masih memerlukan UAT; remediasi maintenance final di B/SQL026 |
| ADMIN | Approval/replacement/deactivate assignment, STAFF, inventaris, jam operasional, kelas/periode, audit, late pickup dan backend koreksi | UI MOD-14 A masih placeholder; audit inventaris atomik final ada di B/SQL027 |
| Sistem/operasional | Expiry, pemeriksaan tengah malam, reminder dan outbox; limiter terdistribusi B/SQL028 | Endpoint/job tersedia bukan bukti scheduler aktif atau email terkirim; ingress limiter perlu validasi lingkungan |

Sumber: [03_FEATURE_MATRIX.md](03_FEATURE_MATRIX.md) mencakup seluruh FR-001–FR-028 dengan endpoint/source/test (**SOURCE/REQ**). Ini bukan tabel hasil UAT.

## 7. Hasil pengujian yang tersedia

| Hasil | Jenis bukti | Interpretasi yang diperbolehkan |
|---|---|---|
| Frontend353 PASS,0 FAIL,48 file | LOG-HIST; ringkasan log dibaca pada inventarisasi | **Historis, bukan eksekusi ulang pada tahap dokumentasi atau pengemasan**; log tidak otomatis terikat SHA |
| Navigasi52 PASS,4 file | LOG-HIST, subset suite353 | Jangan dijumlahkan dengan353 |
| Typecheck/build dilaporkan PASS; lint0error,6warning | LOG-HIST/REPORTED dengan batas exit code/provenance | Bukan bukti deployment atau UAT lengkap |
| Backend313/313, frontend278/278, return58/58 dan smoke READ-ONLY12/12 | REPORTED dari handoff lama | Cakupan/waktu berbeda; return subset; smoke bukan transaksi UAT |
| Backend integrasi366/366 dan frontend baseline284/284, SQL025→028 serta build | REPORTED untuk B | Raw backend log yang dirujuk tidak tersedia saat inventarisasi; bukan eksekusi pada A |
| Root→login, sidebar ADMIN/STAFF visual PASS; MOD-13 manual dilaporkan PASS | REPORTED observasi pengguna/laporan manual | Bukan observasi langsung penyusun paket; KOMTING visual belum diuji menurut catatan |

Sumber dan digest artefak historis: [05_TEST_EVIDENCE.md](05_TEST_EVIDENCE.md). Log, screenshot dan data mentah tidak ikut ZIP. Suite bernama E2E memakai Vitest/jsdom dan mock integration menurut laporan; jangan menamainya browser live E2E Supabase. Laporan lama yang menyebut100% PASS tidak cukup untuk menyatakan seluruh sistem lolos UAT ketika laporan lain menyatakan return remote BLOCKED.

## 8. Temuan dan batas penelitian

- Implementasi dan kebutuhan cukup terdokumentasi untuk pembahasan desain; snapshot fullstack eksperimen tunggal belum ditetapkan (**SOURCE/GAP**).
- Backend MOD-14 mempunyai kontrak/RPC terbatas; UI pada A placeholder. Tidak ada dasar menyatakan MOD-14 selesai (**SOURCE A/GAP**).
- UAT menyeluruh dan return remote belum selesai menurut bukti yang dihimpun; kondisi dapat berubah, tetapi memerlukan bukti baru (**REPORTED/GAP**).
- Tidak ada data respons waktu, throughput, kepuasan, tingkat keberhasilan kamera, jumlah responden atau peningkatan efisiensi (**NOT VERIFIED**).
- RLS/RPC/guard dan rate limiter yang tersedia tidak membuktikan sistem bebas celah keamanan atau siap production (**SOURCE ≠ kesimpulan keamanan menyeluruh**).

Rincian: [07_RESEARCH_GAPS.md](07_RESEARCH_GAPS.md) dan [08_JOURNAL_READINESS.md](08_JOURNAL_READINESS.md).

## 9. Rekomendasi gambar, tabel dan diagram

| Artefak jurnal | Sumber/rencana | Status |
|---|---|---|
| Diagram arsitektur frontend–API–Auth–RPC–Storage–outbox | Diagram Mermaid pada dokumen02 | Rekonstruksi source, bukan topologi live terukur |
| ER diagram inti dan tabel invariant | Dokumen04 | Rancangan/source; diagram disederhanakan |
| Sequence/activity dual-scan dan konfirmasi | Alur dokumen02/09, PRD yang dirujuk | Dapat digambar sebagai desain, labelkan belum hasil observasi |
| Tabel kebutuhan–fitur–source–test | Dokumen03 | Traceability, bukan PASS semua FR |
| Tabel hasil tes beserta snapshot/provenance | Dokumen05 | Hasil historis/reported tetap diberi label |
| Screenshot booking, dua scan, pickup/return/inspection dan audit | Dokumen06:24 target capture | Direncanakan, belum gambar baru dalam ZIP |
| Tabel UAT aktual dan performa | Checklist10 | Belum tersedia; jangan mengisi angka contoh sebagai hasil |

Gambar publik wajib anonim; QR harus contoh nonoperasional. Foto yang diwajibkan sistem untuk inspeksi tidak sama dengan izin memakai foto orang dalam jurnal.

## 10. Data tambahan sebelum artikel final

Tetapkan commit fullstack final; konfirmasi UI MOD-14; ikat raw log/exit code pada commit; peroleh izin fixture/jendela UAT; jalankan kasus lintas role, dual-scan kamera, return, idempotency dan penolakan akses; lengkapi screenshot tersanitasi; kumpulkan validasi kebutuhan lapangan serta performa/usability jika menjadi tujuan penelitian. Tetapkan protokol, peserta dan privasi sebelum pengumpulan. Semua masih **rencana**, bukan hasil.

Gunakan [10_EVIDENCE_COLLECTION_CHECKLIST.md](10_EVIDENCE_COLLECTION_CHECKLIST.md) untuk pencatatan. Naskah boleh menyiapkan uraian kebutuhan dan rancangan dengan rujukan, tetapi hasil/pembahasan empiris menunggu bukti aktual. Tidak ada dasar menyatakan seluruh UAT PASS, peningkatan persentase tertentu atau siap production.
