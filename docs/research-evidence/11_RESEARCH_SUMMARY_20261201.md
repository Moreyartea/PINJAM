# Ringkasan penelitian terbaru — addendum 1 Desember 2026

Tanggal pembaruan: **1 Desember 2026 (WIB)**. Snapshot yang dirujuk: `integration/fullstack-mod14-review`, commit `1123ef5c690c9adee09d7e7a377ff4228dc1ffa2`. Tidak ada suite tes atau transaksi tambahan yang dijalankan saat dokumentasi ini.

**Kategori bukti:** SOURCE = implementasi/tes pada commit yang disebutkan; LOG-HIST = artefak eksekusi terdahulu yang kini dibaca; REPORTED-MANUAL = hasil observasi yang dilaporkan pengguna, bukan disaksikan ulang penyusun; SCREENSHOT = gambar yang benar-benar tersedia; NOT VERIFIED = bukti belum lengkap. PASS otomatis dan PASS manual adalah kategori terpisah.

## Ringkasan yang menggantikan status terkini pada arsip lama

Pembaruan ini mempertahankan seluruh dokumen lama. Klaim lama mengenai placeholder MOD-14,353 tes frontend dan pemisahan snapshot A/B adalah catatan historis, bukan status terbaru commit integrasi. Untuk penulisan hasil terkini gunakan addendum ini bersama [09_MOD14_TEST_RESULTS_20261201.md](09_MOD14_TEST_RESULTS_20261201.md) dan [10_UAT_CHECKLIST_20261201.md](10_UAT_CHECKLIST_20261201.md); jangan menghapus atau menulis ulang bukti lama agar tampak konsisten.

Judul penelitian tetap: **Rancang Bangun PINJAM (Platform Informasi dan Jaringan Administrasi Manajemen Aset): Sistem Peminjaman Proyektor Berbasis Dual-Scan QR dan Verifikasi Tatap Muka di FMIPA UNIMED.** Kebutuhan/arsitektur/role bersumber pada dokumen01–04 dan PRD yang dirujuk. Belum ada data baru tentang metode pengembangan formal, kebutuhan lapangan institusi atau kepuasan pengguna.

## Snapshot terbaru dan hasil yang tersedia

| Aspek | Status terbaru | Kepastian / batas |
|---|---|---|
| Snapshot integrasi | `1123ef5c690c9adee09d7e7a377ff4228dc1ffa2`; navigasi dan UI MOD-14 terintegrasi dengan baseline `04865b0` | SOURCE/catatan integrasi; ref lokal diperiksa, tidak fetch/deploy sekarang |
| Frontend | **410 PASS,0 FAIL**,51 file | LOG-HIST; JSON dibaca ulang, bukan suite dijalankan ulang saat dokumentasi |
| Backend | **378 PASS,0 FAIL**,0 skipped | LOG-HIST;12 kelompok perintah, bukan UAT live |
| Typecheck | PASS pada proses integrasi terdahulu | LOG-HIST/catatan exit; tidak diulang |
| ESLint |0 error,6 warning existing | LOG-HIST; bukan0warning |
| Webpack production build | PASS, termasuk70 halaman statis dan validasi tipe | LOG-HIST; bukan bundle Worker Cloudflare atau deployment |
| UI MOD-14 | Implementasi tersedia;37 tes UI dan3 adapter sebagai subset frontend | SOURCE/LOG-HIST; tidak menambahkan subset ke410 |
| Manual MOD-14 | Enam observasi alur utama catatan inspeksi dinyatakan PASS | REPORTED-MANUAL pengguna; tanggal eksekusi/screenshot belum tersedia |
| UAT seluruh sistem | **BELUM SELESAI** | 64 baris kasus tambahan masih BLOCKED pada checklist; jumlah rencana bukan denominator penelitian |
| Screenshot | **Belum ada gambar di workspace** | Hanya rencana lokasi; tidak membuat gambar palsu |
| Deployment UAT Cloudflare | **BLOCKED akses/verifikasi remote** | Catatan pemeriksaan sebelumnya gagal autentikasi; tidak ada pemeriksaan/deploy baru |
| Performa/usability | **DATA BELUM TERSEDIA** | Tidak mengarang response time, persentase efisiensi atau skor kepuasan |

Dua snapshot lama `ce60a6d` dan `8d1db7b` tetap dijelaskan terpisah dalam arsip01–08. Snapshot integrasi kini merupakan objek source tambahan, bukan alasan memindahkan semua hasil lama menjadi hasil snapshot terbaru. Sumber/log dan manual juga tidak mengesahkan kondisi database live saat ini tanpa verifikasi tambahan berizin.

## Bukti manual utama yang boleh ditulis dengan atribusi

Menurut laporan pengguna, pencarian UUID loan dan eligibility berhasil, koreksi catatan inspeksi tersimpan, audit TRANSACTION_CORRECTED terlihat, nilai bertahan setelah reload dan loan tetap RETURNED. Klaim tersebut hanya mencakup alur yang dilaporkan, tidak mencakup semua field, rollback, concurrency, keamanan lintas role, atau seluruh invarian entitas.

Contoh redaksi terbatas: “Pada pengujian manual yang dilaporkan penguji, koreksi catatan inspeksi dapat disimpan dan tampil setelah pemuatan ulang, disertai audit TRANSACTION_CORRECTED; status loan tetap RETURNED.” Sebutkan bahwa screenshot/tanggal eksekusi masih harus dilengkapi. Jangan mengubahnya menjadi “seluruh UAT berhasil” atau “observasi langsung penyusun”.

## Data yang masih diperlukan

Tanggal/jam manual dan case sheet; screenshot anonim; pemetaan privat fixture/SHA; UAT registrasi/approval/login lintas role, booking, dual-scan kamera, tatap muka, pickup/return/inspeksi/maintenance; MOD-14 negatif dan dua field lain; detail audit lengkap; ingress/Worker UAT; protokol performa dan data pengguna jika termasuk tujuan. Kebutuhan fixture/jadwal/izin serta lingkungan khusus harus ditutup dahulu, tanpa menghapus audit atau memakai data baseline tim.

## Keputusan kesiapan

**READY_FOR_REVIEW untuk paket dokumentasi dan rencana UAT.** Bukan klaim seluruh UAT selesai, deployment siap, atau aplikasi siap production. Langkah berikutnya: reviewer mengonfirmasi enam laporan manual dan melengkapi tanggal/screenshot, lalu menyetujui jendela fixture untuk kasus prioritas pada checklist. Tugas ini tidak menjalankan tes, transaksi, login, deployment, migrasi, atau perubahan environment.
