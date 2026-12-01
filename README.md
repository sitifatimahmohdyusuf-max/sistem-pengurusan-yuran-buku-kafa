# Sistem Pengurusan Yuran dan Buku KAFA

Aplikasi Node.js ringkas menggunakan SQLite, Express dan antaramuka responsif Bahasa Melayu.

## Jalankan

```bash
npm install
npm start
```

Buka `http://localhost:3000`.

## Akaun pertamanya

- Pengguna: `admin`
- Kata laluan lalai: `TukarSega11`

Sila tukar kata laluan lalai sebelum penggunaan sebenar. Nilai boleh ditentukan melalui pemboleh ubah persekitaran `ADMIN_PASSWORD` semasa permulaan kali pertama.

## Sandaran

Pentadbir boleh memuat turun sandaran pangkalan data melalui API `/api/backup` atau butang Sandaran di halaman pengguna.

Semua murid, pembayaran dan perubahan kadar disimpan dalam `kafa.db`.
