# Checklist pengumpulan bukti penelitian PINJAM

Tanggal baseline: **30 November 2026 (WIB)**. Semua checkbox berikut sengaja **belum dicentang**: ini pekerjaan pengumpulan bukti berikutnya, bukan hasil UAT atau izin menjalankan transaksi. Sumber awal: [register tes05](05_TEST_EVIDENCE.md), [rencana screenshot06](06_SCREENSHOT_PLAN.md), [gap07](07_RESEARCH_GAPS.md), dan [kesiapan08](08_JOURNAL_READINESS.md).

## A. Persiapan dan izin

- [ ] Tetapkan satu SHA fullstack final, branch, versi dependency/lockfile dan tanggal; jangan mencampur hasil `ce60a6d` dengan `8d1db7b`.
- [ ] Konfirmasikan MOD-14 dan perbaikan backend yang benar-benar tercakup snapshot tersebut.
- [ ] Catat lingkungan TESTING, mode mock/real dan project yang disetujui, tanpa nilai secret.
- [ ] Peroleh persetujuan eksplisit untuk fixture dan setiap kelompok mutasi; pastikan tidak mengganggu baseline atau tim frontend.
- [ ] Verifikasi jendela UAT/consumer/scheduler/outbox, termasuk risiko email; jangan mengaktifkan job atau memproses antrean tanpa izin terpisah.
- [ ] Siapkan akun existing berizin per role tanpa menaruh sesi/token/password dalam dataset jurnal.
- [ ] Tetapkan daftar kasus, requirement terkait, hasil yang diharapkan dan kriteria PASS/FAIL sebelum eksekusi.
- [ ] Tetapkan izin institusi/peserta jika diperlukan, pseudonim, akses, lokasi bukti privat dan retensi.

## B. UAT lintas role dan alur inti

- [ ] Registrasi calon baru, verifikasi email, provisioning profil, kelas aktif dan status menunggu ADMIN pada versi yang memuat perbaikan registrasi.
- [ ] Pengajuan valid/duplikat, approval/reject/replacement dan histori assignment; tidak ada eskalasi role tanpa ADMIN.
- [ ] Anonim, role salah, akun nonaktif dan KOMTING tanpa assignment aktif ditolak sesuai kontrak.
- [ ] Booking hari ini/besok, jam/window, konflik unit dan pembatasan booking/loan aktif.
- [ ] Pembatalan/deaktivasi assignment menjaga histori dan menolak pickup yang tidak memenuhi syarat.
- [ ] Katalog/inventaris/jam operasional, kelas dan periode mandiri sesuai kebutuhan; tidak menganggap rollover otomatis ada.
- [ ] Maintenance dan booking terdampak, QR tercabut serta audit/outbox konsisten pada versi perbaikan yang dipilih.
- [ ] Expiry/reminder diuji dalam lingkungan khusus berizin; FULFILLED tidak tertimpa, tanpa bukti tengah malam menjadi NEEDS_ADMIN, tanpa email nyata tak disetujui.
- [ ] Sidebar KOMTING dan navigasi mobile diperiksa visual; ADMIN/STAFF visual historis tidak menggantikan pemeriksaan pada snapshot final.

## C. Bukti dual-scan dan tatap muka

- [ ] Gunakan satu fixture sintetis dan satu QR terikat booking/loan; mapping ID disimpan privat, bukan identitas pribadi.
- [ ] Catat perangkat/kamera/browser dan kondisi pemindaian yang relevan.
- [ ] Scan pertama untuk PICKUP tervalidasi server; buktikan scan saja tidak mengubah transaksi.
- [ ] Observer mencatat petugas memeriksa langsung dan mengonfirmasi serah-terima; bedakan observasi ini dari sekadar field confirmed.
- [ ] Verifikasi booking FULFILLED, loan ACTIVE dan unit BORROWED serta audit terkait setelah pickup yang diizinkan.
- [ ] Scan kedua memakai QR yang sama untuk RETURN; verifikasi binding dan lifecycle.
- [ ] Catat hasil QR salah binding/revoked/expired dan penolakan replay tanpa memperluas bypass expiry.
- [ ] Jika late pickup termasuk cakupan, uji jalur otorisasi ADMIN dan alasan/audit; bukan penerimaan token expired secara umum.
- [ ] Catat kegagalan kamera atau pembacaan serta percobaan aktual; jangan melaporkan persentase tanpa denominator.

## D. Pengembalian dan inspeksi

- [ ] Return tanpa confirmed=true ditolak sebelum mutasi/upload.
- [ ] Return normal dengan loan/QR sah, inspeksi dan disposition unit sesuai kontrak.
- [ ] Kasus rusak/tidak lengkap mewajibkan foto sintetis yang memenuhi validasi, bila termasuk izin skenario.
- [ ] Verifikasi loan RETURNED, inspection, unit AVAILABLE/MAINTENANCE sesuai keputusan petugas, serta audit/riwayat.
- [ ] Replay payload dan Idempotency-Key sama tidak menambah return, inspection, audit atau objek Storage.
- [ ] Payload berbeda dengan key sama ditolak konsisten.
- [ ] Request bersamaan tidak menghasilkan pengembalian ganda; eksekusi hanya pada fixture berizin.
- [ ] Kegagalan upload dan respons ambigu diuji di lingkungan khusus; lakukan diagnosis READ-ONLY sebelum pemulihan, bukan retry otomatis dengan key baru.
- [ ] Catat batas transaksi PostgreSQL/Storage dan kondisi objek sesudah kegagalan; jangan mengklaim satu transaksi ACID lintas keduanya.
- [ ] Prosedur penutupan fixture menjaga histori/audit; penghapusan evidence atau data bukan cleanup otomatis.

## E. MOD-14

- [ ] Konfirmasi source UI final; placeholder A tidak dihitung sebagai fitur selesai.
- [ ] UI context dan submit terhubung ke GET/POST koreksi pada loan yang benar.
- [ ] Hanya ADMIN ACTIVE; role lain ditolak.
- [ ] Field hanya representative_name, return_representative_name atau return_inspections.note sesuai eligibility; bukan status/jadwal/unit/denda.
- [ ] Reason, expected_value dan Idempotency-Key wajib; perubahan stale/payload berbeda ditolak.
- [ ] Sebelum/sesudah, actor, waktu dan alasan tercatat tanpa mengubah audit lama.
- [ ] Uji replay, concurrency dan rollback pada lingkungan yang diizinkan; screenshot UI bukan bukti atomicity sendirian.
- [ ] Rekam hasil aktual dan konfirmasi reviewer tim sebelum menulis MOD-14 selesai/UAT PASS.

## F. Screenshot dan diagram

- [ ] Gunakan shot list S01–S24 pada dokumen06; pilih gambar utama dan lampiran.
- [ ] Simpan metadata ID gambar, case ID, waktu WIB, SHA, role, perangkat/viewport dan hasil aktual.
- [ ] Tangkap booking/tiket contoh, scan PICKUP, konfirmasi, scan RETURN, inspection dan hasil akhir pada fixture yang sama.
- [ ] Lengkapi role dashboard, approval/assignment, maintenance, audit dan MOD-14 setelah UI selesai.
- [ ] Redaksi nama/email/identitas/dokumen pribadi, token, signed URL, recovery link dan QR operasional.
- [ ] Gunakan QR contoh nonoperasional berlabel untuk publikasi; jangan menampilkan potongan token aktif.
- [ ] Catat sumber diagram, simplifikasi dan label “rancangan/source” atau “hasil observasi” secara tepat.
- [ ] Reviewer memeriksa izin publikasi/redaksi; simpan checksum gambar dan catatan perubahan.

## G. Pengujian performa (belum ada hasil)

- [ ] Tentukan apakah performa merupakan tujuan penelitian; jika tidak diukur, tulis batasan tanpa angka.
- [ ] Pilih endpoint/aksi, mode deployment, dataset, perangkat/jaringan dan metrik sebelum pengukuran.
- [ ] Tentukan protokol pengulangan, concurrency, cold/warm run, kriteria keberhasilan dan threshold jika relevan; nilai belum ditetapkan oleh paket ini.
- [ ] Pisahkan waktu UI, jaringan, API dan operasi database bila diukur; jangan menyamakan build PASS dengan performa runtime.
- [ ] Peroleh izin uji beban; jangan membebani Supabase bersama atau menembus quota/rate limit dengan percobaan spontan.
- [ ] Simpan data mentah durasi, unit, jumlah request berhasil/gagal, status code, waktu, SHA dan kondisi pengujian tanpa kredensial.
- [ ] Hitung statistik sesuai rancangan/jumlah observasi yang memadai; laporkan distribusi dan kegagalan, bukan hanya sampel tercepat.
- [ ] Jika membandingkan manual vs PINJAM, kumpulkan baseline dengan tugas/kondisi sebanding; tidak ada klaim peningkatan tanpa baseline.

## H. Provenance dan penutupan penelitian

- [ ] Catat 353 frontend PASS sebagai LOG-HIST; jika suite dijalankan ulang kelak, buat record baru dengan SHA/exit code, jangan menimpa provenance lama.
- [ ] Peroleh raw report backend/SQL yang belum tersedia atau eksekusi lokal ulang berizin; pisahkan mock, PostgreSQL lokal dan live UAT.
- [ ] Jangan menjumlahkan subset52 dengan353 atau mencampur313/366/278/284 lintas snapshot menjadi total kelulusan.
- [ ] Pisahkan hasil observasi langsung, laporan pengguna, bukti source dan data belum tersedia pada setiap tabel hasil.
- [ ] Lengkapi validasi kebutuhan lapangan; jika mengukur usability/kepuasan, tetapkan instrumen/peserta/analisis dan consent sebelum pengumpulan.
- [ ] Tinjau ulang klaim100% pada laporan lama; gunakan register aktual per kasus dengan denominator jelas.
- [ ] Cocokkan seluruh klaim hasil dengan artefak dan reviewer; catat FAIL/BLOCKED/NOT TESTED secara eksplisit.
- [ ] Jangan menyatakan siap production atau bebas celah dari hasil lokal/UAT terbatas.

## Template record pengumpulan (belum diisi)

| Field | Isi setelah kegiatan yang sah |
|---|---|
| Case/evidence ID dan requirement | Belum diisi |
| Versi/SHA, tanggal dan lingkungan | Belum diisi |
| Role/observer/reviewer | Kode anonim; belum diisi |
| Persetujuan dan fixture | Referensi privat berizin; belum diisi |
| Langkah dan hasil yang diharapkan | Ditentukan sebelum eksekusi; belum diisi |
| Hasil aktual | Belum diisi; jangan salin expected sebagai actual |
| Jenis bukti | REQ / SOURCE / LOG-HIST / REPORTED / OBSERVASI LANGSUNG |
| Status | NOT TESTED sampai dieksekusi; setelahnya PASS / FAIL / BLOCKED sesuai bukti |
| Artefak, checksum dan redaksi | Belum diisi |
| Penyimpangan, keterbatasan dan tindak lanjut | Belum diisi |

Checklist tidak mengotorisasi mutasi database/Auth/Storage, pengiriman email, scheduler atau deployment. Semua kegiatan lanjutan tetap memerlukan izin sesuai ruang lingkupnya. Paket ini belum mempunyai hasil performa, screenshot baru atau observasi UAT baru.
