# Sistem Pengurusan Yuran dan Buku KAFA

Aplikasi web responsif Bahasa Melayu untuk pendaftaran murid, akaun yuran dan buku, transaksi pembayaran, resit, laporan dan pengurusan kadar. Node.js + Express + SQLite.

## Menjalankan aplikasi

Keperluan: Node.js 18 atau lebih baharu.

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

## Akaun pentadbir

- Nama pengguna lalai: `SRARTADRIJIAH`
- Kata laluan lalai: `FATIMAH25#`

Akaun ini digunakan apabila pangkalan data dibuka atau migrasi dijalankan. Anda boleh menetapkan nilai rahsia melalui pemboleh ubah persekitaran:

```bash
ADMIN_USERNAME=SRARTADRIJIAH ADMIN_PASSWORD='FATIMAH25#' npm start
```

Untuk penggunaan awam atau pelayan sebenar, pertimbangkan repo peribadi dan tetapkan kata laluan melalui pemboleh ubah persekitaran hos, bukan dalam kod sumber.

## Fungsi

- Lima menu utama: Dashboard, Pendaftaran Murid, Senarai Yuran & Buku, Rekod Pembayaran, Laporan & Resit.
- Kelayakan item mengikut kelas dan jenis murid; kadar dibina sebagai rekod asas apabila pangkalan data kali pertama dicipta.
- Akaun murid mempunyai kuantiti dan pilihan Mahu? untuk setiap item; butang Simpan Kuantiti mengira semula jumlah.
- Pentadbir boleh mengurus kadar, tambah/padam item, tetapkan harga buku teks mengikut kelas dan urus pengguna.
- Kadar baru hanya digunakan untuk pendaftaran akan datang; akaun sedia ada menyimpan salinan item dan harga ketika pendaftaran.
- Pembayaran disimpan sebagai transaksi berasingan dan menghasilkan resit yang boleh dicetak atau disimpan ke PDF melalui pelayar.
- Guru hanya boleh mengakses kelas tugasan; pembatalan transaksi tidak memadam rekod asal.
- Sandaran SQLite boleh dimuat turun oleh pentadbir.

Pangkalan data disimpan dalam `kafa.db`. Untuk pelayan sebenar, gunakan HTTPS, hadkan akses rangkaian, dan jadualkan salinan sandaran luar pelayan.
