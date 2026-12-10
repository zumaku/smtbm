# Sistem Monitoring Tanah Batu Merah

Sistem ini adalah sistem IoT untuk monitoring kelayakan sebuah tanah untuk dijadikan bahan batu merah.

![Tampilan Dashboard SMTBM](./snapshot.png)

## Output

- Alat Monitoring Tanah
- Website Monitoring Data

## Spesifikasi

### Alat

- ESP32
- Sensor pH tanah + Data Measurement System (DMS) (Pin Analog: GPIO 34, Pin Kontrol: GPIO 14)
- Sensor Kelembapan Tanah YL-69 (Pin Analog: GPIO 35, Pin VCC: GPIO 26, Pin GND: GPIO 25 untuk isolasi High-Z)
- Sensor Suhu DHT22 (Pin Data: GPIO 4)

### Website

- Stack: HTML5, CSS3, JavaScript (Vanilla ES6+)
- Tata Letak: 2 kolom responsif di desktop yang dapat di-*resize* (panel kiri untuk matriks, grafik & tabel; panel kanan untuk visualisasi 3D)
- Visualisasi: Chart.js (grafik tren riwayat) & Three.js (visualisasi 3D sistem sensor)
- Fitur:
  - Tombol **Baca Data** (*on-demand*, otomatis *disabled* saat koneksi Firebase gagal) dengan *skeleton loader* selama proses pembacaan
  - Mode **Standby** (`--`) pada kartu matriks setiap kali halaman dibuka/di-refresh
  - Indikator status koneksi berbasis warna (kuning/hijau/merah) dengan popup detail error
  - Pengaturan rentang standar **pH tanah** dan **kelembapan tanah** dinamis yang tersimpan di Firestore (`settings/thresholds`) dan langsung mengevaluasi ulang matriks serta tabel riwayat
  - Filter riwayat per tanggal (*date picker*, Hari Ini, Kemarin) dan ekspor data ke CSV
- Database: Firebase Realtime Database (perintah instan via SSE) + Cloud Firestore (koleksi `readings` untuk riwayat data & dokumen `settings/thresholds` untuk rentang standar)
- Hosting: GitHub Pages

## Logika Sistem

Diagram alur terpisah untuk alat dan website tersedia di [FLOWCHART.md](./FLOWCHART.md), sedangkan panduan pengkabelan perangkat keras tersedia di [WIRING.md](./WIRING.md).

1. Koneksi ke WiFi. Built-in LED ESP32 menyala, menandakan koneksi berhasil.
2. Alat berada dalam mode standby dan membuka koneksi streaming (SSE) ke node `commands/alat/baca` di Firebase Realtime Database agar responsif secara instan.
3. Saat website dibuka/di-refresh, kartu matriks mulai dalam mode **Standby** (`--`). Website memuat rentang standar dari `settings/thresholds` (fallback ke default `pH 6.0–7.0` & `kelembapan 20%–30%`) serta data riwayat dari `readings` satu kali saja (tanpa polling konstan).
4. User menancapkan probe sensor ke tanah, lalu mengklik tombol **Baca Data** pada website.
5. Website menampilkan *skeleton loader* pada matriks, mengirim perintah `true` ke `commands/alat/baca` di Realtime Database, dan mendengarkan penyelesaiannya secara real-time via EventSource (SSE).
6. Alat menerima event perubahan secara instan, menutup stream sementara, lalu membaca nilai pH tanah, kelembapan tanah (YL-69), serta kelembapan & suhu udara (DHT22) secara bertahap hingga seluruh data stabil.
7. Setelah semua data stabil, alat mengirim hasilnya ke koleksi `readings` di Cloud Firestore, mereset `commands/alat/baca` menjadi `false` di Realtime Database, lalu kembali membuka stream standby.
8. Website menerima sinyal `false` secara instan, mengambil 1 data terbaru dari Firestore, mematikan *skeleton loader*, dan menampilkannya pada kartu matriks (menampilkan `NaN` jika nilai tidak valid), beserta waktu pengambilan, grafik line chart, dan tabel riwayat.
9. Website mengkondisikan kelembapan tanah dan pH tanah berdasarkan rentang standar aktif (default `20%–30%` dan `6,0–7,0`, dapat diubah kapan saja melalui tombol pengaturan **⚙** dan tersimpan di Firestore):
   - Jika berada di dalam rentang, menampilkan status **Ideal** dengan keterangan `"Sesuai Rentang Standar"` serta visualisasi batu merah utuh.
   - Jika berada di luar rentang, menampilkan status **Tidak Ideal** dengan keterangan `"Tidak Sesuai Rentang Standar"` serta visualisasi batu merah rusak.
10. User bisa melihat riwayat pembacaan di hari-hari sebelumnya melalui pemilih tanggal maupun mengekspornya ke file CSV.

## Konfigurasi Firestore Security Rules

Pastikan aturan di Firebase Console (**Firestore Database > Rules**) mengizinkan akses pada koleksi `readings` dan dokumen `settings/thresholds`:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /readings/{document=**} {
      allow read, write: if true;
    }
    match /settings/thresholds {
      allow read, write: if true;
    }
  }
}
```

## Menjalankan & Deployment Website

### Menjalankan Website Secara Lokal
Buka file `web/index.html` langsung di browser, atau jalankan local server:
```bash
cd web
python3 -m http.server 8000
```
Buka `http://localhost:8000` pada browser.

### Deployment ke GitHub Pages
1. Masuk ke repositori di GitHub.
2. Buka menu **Settings** > **Pages**.
3. Pada opsi **Build and deployment > Source**, pilih **GitHub Actions**.
4. Workflow `.github/workflows/deploy-pages.yml` akan secara otomatis memublikasikan folder `web/` ke GitHub Pages setiap kali push ke branch `main`.
