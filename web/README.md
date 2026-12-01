# SMTBM Web Dashboard

Website monitoring IoT Sistem Monitoring Tanah Batu Merah (SMTBM) berbasis HTML5, CSS3, dan JavaScript murni (Vanilla).

## Fitur Utama

- **Real-Time Data Display**: Membaca data pH tanah, kelembapan tanah, suhu udara, dan kelembapan udara langsung dari Firebase Firestore REST API secara otomatis setiap 3 detik.
- **Kondisi Kelayakan Otomatis**:
  - Rentang standar kelembapan tanah: `20% - 30%`
  - Rentang standar pH tanah: `6.0 - 7.0`
  - Menampilkan status **Ideal ("Sesuai Rentang Standar")** jika kedua parameter berada dalam rentang standar.
  - Menampilkan status **Tidak Ideal ("Tidak Sesuai Rentang Standar")** jika berada di luar rentang standar.
  - Menampilkan **NaN** jika data sensor null / tidak valid.
- **Grafik Tren Line Chart**: Menggunakan Chart.js untuk menampilkan grafik waktu nyata bagi masing-masing sensor dengan tombol filter tampilan.
- **Riwayat Data & Filter Tanggal**: Pengguna dapat melihat riwayat data hari ini, kemarin, atau memilih tanggal tertentu dengan pemilih tanggal.
- **Ekspor CSV**: Memungkinkan pengunduhan seluruh log pembacaan sensor ke format `.csv` untuk analisis lanjutan.

## Struktur File

```
web/
├── css/
│   └── style.css          # Styling CSS modern, bersih & responsif
├── js/
│   ├── config.js         # Konfigurasi Firestore & ambang batas standar
│   └── app.js            # Logika aplikasi, fetch data, chart & filter riwayat
├── index.html            # Halaman utama dashboard
└── README.md             # Petunjuk penggunaan website
```

## Cara Menjalankan Secara Lokal

Cukup buka file `index.html` langsung di browser, atau gunakan web server lokal:

```bash
# Menggunakan Python 3:
cd web
python3 -m http.server 8000
```
Lalu buka `http://localhost:8000` pada browser Anda.

## Deployment ke GitHub Pages

Website ini siap di-deploy langsung ke GitHub Pages via GitHub Actions (workflow otomatis sudah disediakan di `.github/workflows/deploy-pages.yml`).
