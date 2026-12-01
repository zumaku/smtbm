# Sistem Monitoring Tanah Batu Merah

Sistem ini adalah sistem IoT untuk monitoring kelayakan sebuah tanah untuk dijadikan bahan batu merah.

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
- Visualisasi: Chart.js
- Database: Firebase (Firestore REST API)
- Hosting: GitHub Pages

## Logika Sistem

1. Koneksi ke WiFi. Buildin LED ESP32 menyala, menandakan koneksi berhasil.
2. Membaca nilai pH (senro pH), kelembapan tanah (sensor YL-69), dan kelembapan & suhu udara (DHT22).
3. Mengirim nilai pH, kelembapan tanah (satuan persentase), dan kelembapan (satuan persentase) serta suhu udara ke FireStore. Delay waktu pembacaan 3 detik.
4. Menampilkan data pH, kelembapan udara, kelembapan tanah, dan kelembapan serta suhu pada website. Menampilkan NaN jika nilai tidak valid.
5. Mengkondisikan kelembapan tanah pada rentang 20%-30% dan pH tanah pada rentang 6,0-7,0. Proses ini terjadi di website.
6. Jika pengkondisian berada di dalam rentan, maka menampilkan status Ideal dengan keterangan "Sesuai Rentang Standar".
7. Jika pengkondisian berada di luar rentan, maka menampilkan status Tidak Ideal dengan keterangan "Tidak Sesuai Rentang Standar"
8. Website juga menampilkan keterangan waktu data terakhir serta menampilkan grafik line chart untuk tiap nilai.
9. User bisa melihat riwayat di hari-hari sebelumnya.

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
