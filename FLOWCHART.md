# Flowchart Sistem Monitoring Tanah Batu Merah (SMTBM)

Dokumen ini memisahkan alur kerja perangkat keras (**Alat ESP32**) dan antarmuka pengguna (**Website**).

---

## 1. Flowchart Alat (ESP32)

```mermaid
flowchart TD
    A(["Mulai"]) --> B["Inisialisasi Pin, DHT22, dan Isolasi YL-69 (High-Z)"]
    B --> C["Koneksi ke WiFi"]
    C --> D{"WiFi Terhubung?"}
    D -- Tidak --> C
    D -- Ya --> E["LED Built-in Menyala & Sinkronisasi Waktu NTP"]
    E --> F["Buka Stream SSE ke RTDB (/commands/alat/baca.json)"]
    F --> G{"Menerima Event data: true?"}
    G -- Tidak --> H{"Koneksi Stream Aktif?"}
    H -- Ya --> G
    H -- Tidak --> F
    G -- Ya --> I["Tutup Stream Sementara (Bebaskan RAM TLS)"]
    I --> J["Tahap 1: Baca pH Tanah hingga Stabil (YL-69 High-Z, DMS Aktif)"]
    J --> K["Tahap 2: Baca Kelembapan Tanah YL-69 hingga Stabil (Pulsa VCC/GND Sesaat)"]
    K --> L["Tahap 3: Baca Suhu & Kelembapan Udara DHT22 hingga Stabil"]
    L --> M["Kirim Data Lengkap ke Cloud Firestore (readings)"]
    M --> N["Reset Perintah baca: false di RTDB (PUT false)"]
    N --> F
```

---

## 2. Flowchart Website

```mermaid
flowchart TD
    A(["Mulai (Buka Website)"]) --> B["Fetch Data Riwayat Awal 1x dari Firestore (readings)"]
    B --> C["Evaluasi Kelayakan Tanah (pH 6.0-7.0 & Kelembapan 20%-30%)"]
    C --> D["Tampilkan Banner Status, Metrik (atau NaN), Grafik, dan Tabel"]
    D --> E{"User Klik Tombol 'Baca Data'?"}
    E -- Tidak (Filter Tanggal / Ekspor CSV) --> D
    E -- Ya --> F["Nonaktifkan Tombol & Kirim PUT true ke RTDB (/commands/alat/baca.json)"]
    F --> G["Buka EventSource (SSE) ke RTDB + Timer Timeout 120 Detik"]
    G --> H{"Menerima Event data: false?"}
    H -- Belum & Timeout Habis --> I["Tutup EventSource & Tampilkan Status Timeout"]
    I --> J["Aktifkan Kembali Tombol 'Baca Data'"]
    J --> E
    H -- Ya (data === false) --> K["Tutup EventSource"]
    K --> L["Fetch 1 Data Terbaru dari Firestore (readings)"]
    L --> M["Perbarui Banner, Metrik, Grafik, dan Tabel Riwayat"]
    M --> J
```
