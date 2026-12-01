# Sistem Pengurusan Yuran dan Buku KAFA

Aplikasi web responsif Bahasa Melayu untuk pendaftaran murid, akaun yuran dan buku, transaksi pembayaran, resit, laporan dan pengurusan kadar. Node.js + Express + SQLite.

## Menjalankan aplikasi

Keperluan: Node.js 18 atau lebih baharu.

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

## Log masuk awal

- Nama pengguna: `admin`
- Kata laluan kali pertama: `TukarSega11`

Tetapkan `ADMIN_PASSWORD` sebelum permulaan pertama untuk menggantikan kata laluan lalai. Selepas log masuk pertama, tambah akaun pengguna mengikut peranan. Jangan dedahkan aplikasi kepada rangkaian awam dengan kata laluan lalai.

## Fungsi

- Lima menu utama: Dashboard, Pendaftaran Murid, Senarai Yuran & Buku, Rekod Pembayaran, Laporan & Resit.
- Kelayakan item mengikut kelas dan jenis murid; kadar dibina sebagai rekod asas apabila pangkalan data kali pertama dicipta.
- Akaun murid mempunyai kuantiti dan pilihan Mahu? untuk setiap item; butang Simpan Kuantiti mengira semula jumlah.
- Pentadbir boleh mengurus kadar, tambah/padam item, tetapkan harga buku teks mengikut kelas dan urus pengguna.
- Kadar baru hanya digunakan untuk pendaftaran akan datang; akaun sedia ada menyimpan salinan item dan harga ketika pendaftaran.
- Pembayaran disimpan sebagai transaksi berasingan dan menghasilkan resit yang boleh dicetak atau disimpan ke PDF melalui pelayar.
- Guru hanya boleh mengakses kelas tugasan; pembatalan transaksi tidak memadam rekod asal.
- Sandaran SQLite boleh dimuat turun oleh pentadbir.

Pangkalan data disimpan dalam `kafa.db`. Untuk pelayan sebenar, tetapkan `SESSION_SECRET`/`ADMIN_PASSWORD`, gunakan HTTPS, hadkan akses rangkaian, dan jadualkan salinan sandaran luar pelayan.
