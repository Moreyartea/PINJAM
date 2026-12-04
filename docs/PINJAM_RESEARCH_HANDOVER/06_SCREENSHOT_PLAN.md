# Rencana dokumentasi visual penelitian

Tanggal inventarisasi: **30 November 2026 (WIB)**. Tidak ada pengujian live atau transaksi Supabase yang dijalankan dalam inventarisasi ini.

**Provenance dan kepastian**

- **A / SOURCE**: source diperiksa pada branch aktif `fix/frontend-navigation-review`, commit `ce60a6dd352f8030b9aa46a0727424ca88b063d6`. Bukti implementasi, bukan bukti semua jalur berhasil dijalankan.
- **B / SOURCE**: source dibaca melalui ref lokal `integration/backend-final`, commit `8d1db7b1f41ad7abaa4ff0fec03620bab749156d`, tanpa checkout. Ref lokal `origin/integration/backend-final` menunjuk commit sama; tidak dilakukan pemeriksaan GitHub baru.
- **REQ**: kebutuhan/desain pada PRD atau kontrak; belum otomatis menjadi hasil pengujian.
- **LOG-HIST**: log eksekusi terdahulu masih tersedia dan ringkasannya diperiksa; bukan eksekusi ulang sekarang. Pengikatan log ke commit memerlukan provenance tambahan.
- **REPORTED**: laporan repository atau pernyataan pengguna; tidak setara hasil eksperimen yang diverifikasi ulang.
- **NOT VERIFIED / GAP**: bukti belum tersedia atau implementasi belum lengkap pada snapshot yang diperiksa.

Klaim berlaku pada snapshot yang disebutkan. Data pribadi, isi token/QR, URL bertanda tangan, dan kredensial tidak dimasukkan.

## Status dan etika dokumentasi

**Rencana pengambilan, belum ada screenshot baru yang dihasilkan oleh tugas ini.** Keberadaan halaman dapat dibuktikan dari matriks source, tetapi hasil tampilan/runtime harus dicatat saat capture. Halaman dan label menu perlu dicocokkan kembali pada commit integrasi yang dipilih; label deskriptif bukan jaminan URL persis.

Gunakan akun/fixture sintetis yang disetujui dan izin tim. Jangan menangkap password, JWT, URL recovery, email pribadi, dokumen mahasiswa, atau QR operasional. Untuk QR jurnal gunakan ilustrasi yang jelas diberi label “contoh nonoperasional”; bukan token aktif maupun reproduksi token tersamarkan sebagian. Bukti pengujian privat dan gambar publik dapat berbeda setelah redaksi.

## Shot list

| ID | Halaman/proses | Aktor | Hal yang harus ditampilkan | Kepastian awal |
|---|---|---|---|---|
| S01 | /login dan / | Anonim | Login dan redirect; loading/error/retry bila dapat direproduksi aman | REQ/SOURCE; root visual dilaporkan PASS |
| S02 | /komting/register atau /register | Calon KOMTING | Form registrasi, verifikasi email dan pengajuan; gunakan snapshot yang memuat B | GAP integrasi A/B |
| S03 | /application/status | Calon KOMTING | Menunggu persetujuan/ditolak; tidak memperoleh akses booking | SOURCE A; perlu capture |
| S04 | /admin/komting-applications | ADMIN | Daftar/detail penilaian pengajuan, approve/reject | SOURCE A; mutasi hanya setelah izin |
| S05 | /admin/assignments | ADMIN | Assignment aktif/inaktif dan histori tanpa identitas nyata | REPORTED manual MOD-13; capture aman belum dilampirkan |
| S06 | /komting | KOMTING aktif | Dashboard, indikator booking/loan, navigasi tunggal aktif | SOURCE A; sidebar visual belum diuji |
| S07 | Halaman ketersediaan/booking KOMTING | KOMTING | Jadwal/unit tersedia dan pesan konflik | SOURCE A; fixture terisolasi |
| S08 | Detail booking / tiket QR | KOMTING | Jadwal/status dan tempat QR; tutupi seluruh token/QR aktual | SOURCE A; jangan publikasikan tiket operasional |
| S09 | Halaman scan pada /staff | STAFF | Scan PICKUP pertama dan hasil validasi server | SOURCE A; butuh kamera nyata |
| S10 | Panel konfirmasi pickup | STAFF | Konfirmasi tatap muka, identitas petugas disamarkan, perwakilan bila relevan | SOURCE A; observasi SOP perlu bukti terpisah |
| S11 | Detail booking/loan setelah pickup | STAFF/KOMTING | FULFILLED/ACTIVE/BORROWED sesuai relasi fixture | SOURCE A; mutasi belum diizinkan oleh tugas ini |
| S12 | Halaman scan RETURN | STAFF | QR yang sama dipakai kedua kali; binding loan | SOURCE A; uji dual-scan fisik belum tersedia |
| S13 | Form inspeksi return | STAFF | Kondisi/kelengkapan/konfirmasi dan foto sintetis bila diwajibkan | SOURCE A; tidak boleh memakai foto identitas asli |
| S14 | Detail loan setelah return | STAFF/KOMTING | RETURNED, inspection dan disposition unit | GAP UAT return remote |
| S15 | Maintenance start/detail/complete | STAFF/ADMIN | Unit maintenance dan booking terdampak; versi B bila mengklaim atomicity final | SOURCE A/B; belum capture |
| S16 | Otorisasi late pickup ADMIN | ADMIN | Preview eligibility, alasan, hasil/audit | SOURCE A; jadwal terkontrol/izin diperlukan |
| S17 | /admin/projectors | ADMIN | Inventaris, status unit, edit dan audit yang sesuai | SOURCE A/B; hindari serial aset nyata jika sensitif |
| S18 | Jam operasional ADMIN | ADMIN | Jam dan pengecualian tanggal | SOURCE A; capture nonmutatif lebih dulu |
| S19 | /admin/staff | ADMIN | Daftar/status, undangan/onboarding demonstrasi tanpa kredensial | SOURCE A; jangan tampilkan link undangan |
| S20 | Katalog kelas/periode ADMIN | ADMIN | Master kelas dan periode independen, tanggal/status | SOURCE A; tanpa rollover buatan |
| S21 | /admin/corrections | ADMIN | Saat ini placeholder; setelah tim selesai, context/form/before-after | GAP; screenshot placeholder bukan hasil implementasi selesai |
| S22 | /admin/audit-logs | ADMIN | Audit actor role, aksi, waktu, before/after tersanitasi | SOURCE A; hilangkan user ID/nama/email nyata |
| S23 | Penolakan akses / invalid state | Role tidak berhak | 401/403/409 atau UI ekuivalen, tanpa merusak fixture | SOURCE A; tidak harus semua ada dalam gambar utama |
| S24 | Mobile sidebar/dashboard dan scanner | Ketiga role | Navigasi, tombol/indikator dan kamera pada perangkat uji | GAP bukti perangkat/resolusi |

Sumber kebutuhan: [PRD_PINJAM_FINAL.md](../../PRD_PINJAM_FINAL.md) §7; keterlacakan halaman/endpoint: [matriks fitur](03_FEATURE_MATRIX.md). **REQ/SOURCE**, bukan status capture PASS.

## Prosedur pengumpulan

1. Pilih commit integrasi yang benar-benar memuat fitur yang diuji; catat mode mock/real dan lingkungan tanpa secret.
2. Peroleh persetujuan eksplisit untuk fixture/mutasi dan jendela tanpa pemrosesan outbox; jangan gunakan baseline atau pekerjaan frontend lain.
3. Untuk setiap gambar simpan metadata: screenshot ID, tanggal/jam WIB, commit, role, perangkat/browser/viewport, langkah, hasil yang diharapkan/aktual, case UAT, status redaksi, pengambil/reviewer berkode anonim.
4. Ambil screenshot sebelum/sesudah dengan relasi fixture yang sama; audit yang tersanitasi menguatkan proses, tetapi screenshot saja tidak membuktikan atomicity/rollback.
5. Pisahkan bukti asli privat berizin dari versi publik yang direduksi; catat checksum gambar dan transformasi redaksi. Tetapkan retensi/akses data penelitian sebelum penyimpanan.

## Seleksi gambar untuk naskah

Prioritaskan diagram arsitektur, login/role, booking/tiket nonoperasional, dua tahap scan dan konfirmasi, inspeksi/return, serta audit. Gambar kelas/periode/maintenance dan hasil negatif dapat menjadi lampiran. Jangan memenuhi halaman jurnal dengan semua menu atau menyatakan kelengkapan hanya dari screenshot (**rencana metodologis**, bukan hasil).
