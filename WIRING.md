# Pemetaan Perkabelan (Wiring Guide) SMTBM

Dokumen ini memetakan seluruh koneksi kabel antara **ESP32** dengan setiap modul sensor berdasarkan konfigurasi pin pada [smtbm.ino](./smtbm.ino).

---

## 1. Ringkasan Pin ESP32

| Pin ESP32 | Konstanta di Kode | Mode / Tipe | Terhubung ke | Fungsi |
| :--- | :--- | :--- | :--- | :--- |
| **GPIO 2** | `PIN_LED_BUILTIN` | `OUTPUT` | LED Built-in ESP32 | Indikator koneksi WiFi (`HIGH` = terhubung) |
| **GPIO 4** | `PIN_DHT` | Digital Data | Pin `DATA` DHT22 | Membaca suhu & kelembapan udara |
| **GPIO 14** | `PIN_DMS` | `OUTPUT` (Active-LOW) | Kabel Kontrol DMS (Ungu/Kuning) | Mengaktifkan modul DMS (`LOW` = aktif, `HIGH` = mati) |
| **GPIO 25** | `PIN_YL69_GND` | `OUTPUT LOW` / `INPUT` (High-Z) | Pin `GND` modul YL-69 | Memutus jalur ground YL-69 saat mengukur pH |
| **GPIO 26** | `PIN_YL69_POWER` | `OUTPUT HIGH` / `INPUT` (High-Z) | Pin `VCC` modul YL-69 | Memberi daya YL-69 hanya sesaat saat pembacaan |
| **GPIO 34** | `PIN_PH_TANAH` | `INPUT` (ADC1_CH6) | Kabel Analog DMS (Biru/Hijau) | Membaca tegangan analog sensor pH (10-bit) |
| **GPIO 35** | `PIN_YL69` | `INPUT` (ADC1_CH7) | Pin `A0` modul YL-69 | Membaca tegangan analog kelembapan tanah (12-bit) |
| **3V3** | — | Power 3.3V | `VCC` DHT22 (+ `VCC` DMS jika 3.3V) | Catu daya sensor |
| **VIN (5V)** | — | Power 5V | `VCC` DMS (jika modul DMS butuh 5V) | Catu daya modul DMS |
| **GND** | — | Ground | `GND` DHT22 & `GND` DMS | Jalur ground utama |

---

## 2. Diagram Koneksi

```mermaid
flowchart LR
    subgraph ESP32["ESP32 DevKit"]
        G34["GPIO 34 (ADC1)"]
        G14["GPIO 14 (Digital)"]
        G35["GPIO 35 (ADC1)"]
        G26["GPIO 26 (VCC Ctrl)"]
        G25["GPIO 25 (GND Ctrl)"]
        G4["GPIO 4 (Data)"]
        V33["3V3"]
        VIN["VIN / 5V"]
        GND["GND"]
    end

    subgraph DMS["Sensor pH + Modul DMS"]
        DMS_AO["Output Analog (Biru/Hijau)"]
        DMS_CTL["Kontrol DMS (Ungu/Kuning)"]
        DMS_VCC["VCC (Merah)"]
        DMS_GND["GND (Hitam)"]
    end

    subgraph YL69["Modul YL-69 (LM393)"]
        YL_AO["Pin A0"]
        YL_VCC["Pin VCC"]
        YL_GND["Pin GND"]
        YL_D0["Pin D0 (Tidak Dipakai)"]
    end

    subgraph DHT["Sensor DHT22"]
        DHT_DAT["Pin DATA"]
        DHT_VCC["Pin VCC (+)"]
        DHT_GND["Pin GND (-)"]
    end

    DMS_AO --> G34
    G14 --> DMS_CTL
    VIN -. "atau 3V3 sesuai modul" .-> DMS_VCC
    GND --> DMS_GND

    YL_AO --> G35
    G26 --> YL_VCC
    G25 --> YL_GND

    DHT_DAT <--> G4
    V33 --> DHT_VCC
    GND --> DHT_GND
```

---

## 3. Detail Perkabelan per Modul

### A. Sensor pH Tanah + Modul DMS (*Data Measurement System*)
| Pin / Kabel Modul DMS | Hubungkan ke ESP32 | Keterangan |
| :--- | :--- | :--- |
| Kabel Sinyal Analog (**Biru / Hijau**) | **GPIO 14** | Membaca output analog pH (`PIN_PH_TANAH`, resolusi 10-bit). |
| Kabel Kontrol DMS (**Ungu / Kuning**) | **GPIO 34** | Active-LOW (`LOW` saat proses ukur pH, `HIGH` saat standby). |
| Kabel Daya **VCC (Merah)** | **VIN (5V)** atau **3V3** | Sesuaikan dengan spesifikasi tegangan modul DMS yang digunakan. |
| Kabel **GND (Hitam)** | **GND** | Terhubung ke ground utama ESP32. |

> [!WARNING]
> Jika modul DMS dicatu dengan **5V**, pastikan tegangan maksimum sinyal output analog ke **GPIO 34** tidak melebihi **3.3V** agar pin ADC ESP32 tetap aman.

---

### B. Sensor Kelembapan Tanah YL-69 (Modul LM393 + Probe Garpu)
| Pin Modul YL-69 | Hubungkan ke ESP32 | Keterangan |
| :--- | :--- | :--- |
| **VCC** | **GPIO 26** | **Jangan** disambung ke `3V3`/`5V` permanen. Diatur oleh `PIN_YL69_POWER`. |
| **GND** | **GPIO 25** | **Jangan** disambung ke `GND` permanen. Diatur oleh `PIN_YL69_GND`. |
| **A0** (Analog Out) | **GPIO 35** | Membaca kelembapan tanah (`PIN_YL69`, resolusi 12-bit). |
| **D0** (Digital Out) | *(Tidak terhubung)* | Tidak digunakan pada sistem ini. |
| 2 Pin Terminal Probe | 2 Kaki Probe Garpu YL-69 | Menggunakan kabel jumper 2-pin bawaan (polaritas bebas). |

> [!IMPORTANT]
> **Alasan `VCC` & `GND` YL-69 tidak disambung ke power permanen:**
> Saat mengukur pH, ESP32 memanggil fungsi `isolasi_yl69()` yang mengubah **GPIO 26** dan **GPIO 25** menjadi mode `INPUT` (*High-Impedance* / mengambang). Hal ini mencegah arus bocor maupun *ground-loop* di dalam tanah basah yang dapat mengacaukan pembacaan tegangan sensor pH.

---

### C. Sensor Suhu & Kelembapan Udara DHT22
| Pin Modul DHT22 | Hubungkan ke ESP32 | Keterangan |
| :--- | :--- | :--- |
| **VCC** (`+`) | **3V3** | Tegangan kerja aman untuk logika 3.3V ESP32. |
| **DATA** (`OUT`) | **GPIO 4** | Jalur komunikasi 1-wire (`PIN_DHT`). |
| **GND** (`-`) | **GND** | Terhubung ke ground utama ESP32. |

> [!NOTE]
> Jika menggunakan sensor DHT22 **4-pin polos** (tanpa modul PCB yang sudah memiliki resistor bawaan), tambahkan resistor *pull-up* **4.7 kΩ – 10 kΩ** antara pin **DATA** dan **VCC (3V3)**.

---

## 4. Catatan Teknis Pemilihan Pin ESP32

1. **Mengapa memakai `GPIO 34` dan `GPIO 35` untuk sensor analog?**
   Kedua pin ini termasuk kanal **ADC1** pada ESP32. Kanal **ADC2** tidak dapat digunakan secara normal ketika WiFi aktif, sehingga seluruh pembacaan analog wajib menggunakan **ADC1**. Selain itu, `GPIO 34` dan `GPIO 35` bersifat *input-only* (tidak memiliki *internal pull-up/pull-down*).
2. **Penempatan Fisik Probe di Tanah:**
   Meskipun YL-69 sudah diisolasi secara elektrik saat pengukuran pH, beri jarak fisik minimal **3–5 cm** antara probe pH dan garpu YL-69 saat ditancapkan ke tanah agar difusi ion di sekitar probe pH tidak terganggu secara mekanis.
