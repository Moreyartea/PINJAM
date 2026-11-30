# Keputusan rate limiting §23.10

Angka/window baseline TESTING telah disetujui pengguna: login 10/menit/IP tepercaya, onboarding 5/10 menit/IP tepercaya, registrasi/upload 5/10 menit/pengguna, mutasi sensitif 30/menit/pengguna, QR 60/menit/pengguna, undangan/retry STAFF 3/15 menit/ADMIN, worker 6/menit/endpoint. Keputusan numerik sebelumnya ditutup.

Implementasi, hasil tes aktual, serta gate konfigurasi ingress dan Supabase Auth ada di [RATE_LIMITING_IMPLEMENTATION.md](RATE_LIMITING_IMPLEMENTATION.md). Dokumen lama ini dipertahankan sebagai tujuan tautan historis; bukan lagi laporan status implementasi. Migrasi 028 masih draft lokal.
