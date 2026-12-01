#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <time.h>
#include "credential.h"

// Konfigurasi Pin
#define PIN_LED_BUILTIN 2   // Built-in LED ESP32
#define PIN_PH_TANAH    34  // Kabel Biru/Hijau DMS -> Pin ADC1 ESP32
#define PIN_DMS         14  // Kabel Ungu/Kuning DMS -> Pin kontrol digital (Active-LOW)
#define PIN_YL69        35  // Pin analog sensor kelembapan tanah YL-69 (ADC1)
#define PIN_YL69_POWER  26  // Pin digital untuk VCC sensor YL-69
#define PIN_YL69_GND    25  // Pin digital untuk GND sensor YL-69 (isolasi penuh ground-loop saat ukur pH)
#define PIN_DHT         4   // Pin data sensor DHT22
#define DHT_TYPE        DHT22

// Kalibrasi ADC YL-69 (12-bit: 0 - 4095)
// Sesuaikan dengan nilai ADC saat sensor kering di udara dan saat tercelup air
#define YL69_ADC_KERING 4095
#define YL69_ADC_BASAH  720

// Ambang kestabilan sensor (Auto-Hold)
#define PH_ADC_MIN_TANCAP 50  // Di bawah ini berarti probe pH masih di udara / belum menancap
#define PH_BATAS_STABIL   1   // Maksimum selisih ADC pH (10-bit) antar siklus (1 ADC ≈ 0.04 pH)
#define YL69_BATAS_STABIL 25  // Maksimum selisih ADC YL-69 (12-bit) antar siklus (25 ADC ≈ 0.7%)

WiFiClientSecure streamClient;

DHT dht(PIN_DHT, DHT_TYPE);

float ph_tanah = -1;
float ph_raw = 0;
int nilai_adc_ph = 0;

float kelembapan_tanah = -1;
int nilai_adc_yl69 = 0;

float suhu_udara = NAN;
float kelembapan_udara = NAN;

// Ambil 10 sampel ADC, urutkan, buang 2 terendah & 2 tertinggi, rata-ratakan 6 nilai tengah
int baca_adc_trimmed(int pin) {
  int sampel[10];
  for (int i = 0; i < 10; i++) {
    sampel[i] = analogRead(pin);
    delay(10);
  }
  for (int i = 0; i < 9; i++) {
    for (int j = i + 1; j < 10; j++) {
      if (sampel[j] < sampel[i]) {
        int tmp = sampel[i];
        sampel[i] = sampel[j];
        sampel[j] = tmp;
      }
    }
  }
  int total = 0;
  for (int i = 2; i < 8; i++) total += sampel[i];
  return total / 6;
}

void koneksi_wifi() {
  digitalWrite(PIN_LED_BUILTIN, LOW);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  Serial.print("Menghubungkan ke WiFi");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\nTerhubung! IP: %s\n", WiFi.localIP().toString().c_str());
  digitalWrite(PIN_LED_BUILTIN, HIGH); // LED menyala menandakan koneksi berhasil
}

// Putus total sirkuit YL-69 (High-Impedance / Floating) agar tidak ada ground-loop ke tanah saat ukur pH
void isolasi_yl69() {
  pinMode(PIN_YL69_POWER, INPUT);
  pinMode(PIN_YL69_GND, INPUT);
}

void hitung_ph() {
  int adc_sebelumnya = -100;
  isolasi_yl69();

  analogReadResolution(10);        // Skala 10-bit (0 - 1023)
  digitalWrite(PIN_DMS, LOW);      // Aktifkan DMS sekali di awal dan biarkan menyala selama mencari titik stabil
  delay(2000);                     // Warm-up awal DMS 2 detik

  while (true) {
    nilai_adc_ph = baca_adc_trimmed(PIN_PH_TANAH);
    // Rumus regresi linier: pH = (m * ADC) + c (wajib disesuaikan dengan kalibrasi tanah Anda)
    ph_raw = (-0.0386 * nilai_adc_ph) + 16.030;

    if (nilai_adc_ph < PH_ADC_MIN_TANCAP || ph_raw < 0 || ph_raw > 14) {
      adc_sebelumnya = -100;
      Serial.printf("[1/3 pH] ADC: %d | pH Raw: %.2f (Probe di udara / di luar batas, menunggu...)\n", nilai_adc_ph, ph_raw);
      delay(1000);
      continue;
    }

    bool stabil = (abs(nilai_adc_ph - adc_sebelumnya) <= PH_BATAS_STABIL);
    adc_sebelumnya = nilai_adc_ph;

    if (stabil) {
      ph_tanah = ph_raw;
      Serial.printf("[1/3 pH] ADC: %d | pH: %.2f (STABIL)\n", nilai_adc_ph, ph_tanah);
      break;
    }
    Serial.printf("[1/3 pH] ADC: %d | pH Raw: %.2f (Stabilisasi...)\n", nilai_adc_ph, ph_raw);
    delay(1000); // Cek kembali 1 detik kemudian tanpa mematikan DMS
  }

  digitalWrite(PIN_DMS, HIGH);     // Nonaktifkan DMS setelah dapat nilai stabil
  analogReadResolution(12);        // Kembalikan ke default ESP32
}

void baca_kelembapan_tanah() {
  int adc_sebelumnya = -1000;
  analogReadResolution(12); // Skala 12-bit (0 - 4095)

  while (true) {
    // Hubungkan GND & VCC YL-69 hanya sesaat saat akan dibaca, lalu putus kembali (High-Z)
    pinMode(PIN_YL69_GND, OUTPUT);
    digitalWrite(PIN_YL69_GND, LOW);
    pinMode(PIN_YL69_POWER, OUTPUT);
    digitalWrite(PIN_YL69_POWER, HIGH);
    delay(50); // Waktu stabilisasi tegangan 50ms
    nilai_adc_yl69 = baca_adc_trimmed(PIN_YL69);
    isolasi_yl69();

    if (nilai_adc_yl69 <= 0 || nilai_adc_yl69 >= 4095) {
      adc_sebelumnya = -1000;
      Serial.printf("[2/3 Tanah] ADC: %d (Sensor belum menancap, menunggu...)\n", nilai_adc_yl69);
      delay(1000);
      continue;
    }

    float persen = (float)(YL69_ADC_KERING - nilai_adc_yl69) * 100.0f / (float)(YL69_ADC_KERING - YL69_ADC_BASAH);
    persen = constrain(persen, 0.0f, 100.0f);

    bool stabil = (abs(nilai_adc_yl69 - adc_sebelumnya) <= YL69_BATAS_STABIL);
    adc_sebelumnya = nilai_adc_yl69;

    if (stabil) {
      kelembapan_tanah = persen;
      Serial.printf("[2/3 Tanah] ADC: %d | Kelembapan: %.2f%% (STABIL)\n", nilai_adc_yl69, kelembapan_tanah);
      break;
    }
    Serial.printf("[2/3 Tanah] ADC: %d | Kelembapan: %.2f%% (Stabilisasi...)\n", nilai_adc_yl69, persen);
    delay(300);
  }
}

void baca_dht() {
  float suhu_sebelumnya = NAN;
  float hum_sebelumnya = NAN;

  while (true) {
    float h = dht.readHumidity();
    float t = dht.readTemperature();

    if (isnan(h) || isnan(t)) {
      Serial.println("[3/3 Udara] Gagal membaca DHT22, mengulang...");
      delay(2000);
      continue;
    }

    bool stabil = (!isnan(suhu_sebelumnya) && fabs(t - suhu_sebelumnya) <= 0.3f && fabs(h - hum_sebelumnya) <= 1.0f);
    suhu_sebelumnya = t;
    hum_sebelumnya = h;

    if (stabil) {
      kelembapan_udara = h;
      suhu_udara = t;
      Serial.printf("[3/3 Udara] Kelembapan: %.2f%% | Suhu: %.2f C (STABIL)\n", kelembapan_udara, suhu_udara);
      break;
    }
    Serial.printf("[3/3 Udara] Kelembapan: %.2f%% | Suhu: %.2f C (Stabilisasi...)\n", h, t);
    delay(2000);
  }
}

String buat_field_double(float nilai, bool valid) {
  if (!valid || isnan(nilai)) {
    return "{\"nullValue\":null}";
  }
  return "{\"doubleValue\":" + String(nilai, 2) + "}";
}

void kirim_firestore() {
  if (WiFi.status() != WL_CONNECTED) {
    koneksi_wifi();
  }

  // shortcut: memakai Firestore REST API langsung via HTTPClient tanpa library Firebase-ESP-Client agar hemat flash dan bebas ketergantungan berat
  String url = "https://firestore.googleapis.com/v1/projects/" + String(FIREBASE_PROJECT_ID) +
               "/databases/(default)/documents/readings?key=" + String(FIREBASE_API_KEY);

  time_t now;
  time(&now);

  String payload = "{\"fields\":{";
  payload += "\"ph\":" + buat_field_double(ph_tanah, ph_tanah >= 0) + ",";
  payload += "\"kelembapan_tanah\":" + buat_field_double(kelembapan_tanah, kelembapan_tanah >= 0) + ",";
  payload += "\"kelembapan_udara\":" + buat_field_double(kelembapan_udara, !isnan(kelembapan_udara)) + ",";
  payload += "\"suhu_udara\":" + buat_field_double(suhu_udara, !isnan(suhu_udara)) + ",";
  payload += "\"timestamp\":{\"integerValue\":\"" + String((unsigned long)now) + "\"}";
  payload += "}}";

  HTTPClient http;
  http.begin(url);
  http.addHeader("Content-Type", "application/json");

  int http_code = http.POST(payload);
  if (http_code > 0) {
    Serial.printf("Firestore HTTP %d\n", http_code);
  } else {
    Serial.printf("Firestore gagal: %s\n", http.errorToString(http_code).c_str());
  }
  http.end();
}

bool buka_stream_rtdb() {
  if (WiFi.status() != WL_CONNECTED) {
    koneksi_wifi();
  }

  streamClient.stop();
  // shortcut: memakai setInsecure() agar tidak perlu memelihara root CA certificate di flash ESP32
  streamClient.setInsecure();
  if (!streamClient.connect(RTDB_HOST, 443)) {
    Serial.println("[RTDB] Gagal terhubung ke stream, mencoba lagi...");
    return false;
  }

  streamClient.print(
    String("GET /commands/alat/baca.json HTTP/1.1\r\n") +
    "Host: " + RTDB_HOST + "\r\n" +
    "Accept: text/event-stream\r\n" +
    "Connection: keep-alive\r\n\r\n"
  );

  // Lewati header HTTP response hingga baris kosong
  unsigned long t = millis();
  while (streamClient.connected() && millis() - t < 5000) {
    String line = streamClient.readStringUntil('\n');
    if (line == "\r" || line.length() == 0) {
      Serial.println("[STANDBY] Stream RTDB aktif. Menunggu perintah 'Baca Data'...");
      return true;
    }
  }
  return false;
}

bool cek_stream_perintah_baca() {
  if (!streamClient.connected()) {
    buka_stream_rtdb();
    return false;
  }

  while (streamClient.available()) {
    String line = streamClient.readStringUntil('\n');
    line.trim();
    if (line.startsWith("data:") &&
        (line.indexOf("\"data\":true") >= 0 || line.indexOf("\"data\": true") >= 0)) {
      return true;
    }
  }
  return false;
}

void set_status_perintah_rtdb(bool baca) {
  if (WiFi.status() != WL_CONNECTED) {
    koneksi_wifi();
  }

  HTTPClient http;
  String url = String("https://") + RTDB_HOST + "/commands/alat/baca.json";
  http.begin(url);
  http.addHeader("Content-Type", "application/json");
  int http_code = http.PUT(baca ? "true" : "false");
  if (http_code <= 0) {
    Serial.printf("Reset perintah RTDB gagal: %s\n", http.errorToString(http_code).c_str());
  }
  http.end();
}

void setup() {
  Serial.begin(115200);

  pinMode(PIN_LED_BUILTIN, OUTPUT);
  digitalWrite(PIN_LED_BUILTIN, LOW);

  pinMode(PIN_DMS, OUTPUT);
  digitalWrite(PIN_DMS, HIGH);
  isolasi_yl69();
  pinMode(PIN_PH_TANAH, INPUT);
  pinMode(PIN_YL69, INPUT);

  dht.begin();
  koneksi_wifi();
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  buka_stream_rtdb();
}

void loop() {
  if (!cek_stream_perintah_baca()) {
    delay(20); // Responsif instan (<50ms) tanpa membebani CPU maupun kuota
    return;
  }

  // Tutup stream sementara untuk membebaskan RAM TLS saat kirim ke Firestore & RTDB
  streamClient.stop();

  Serial.println("[PERINTAH DITERIMA] Memulai pembacaan sensor bertahap...");
  hitung_ph();
  baca_kelembapan_tanah();
  baca_dht();

  Serial.printf(
    "[SIAP KIRIM] ADC pH: %d | pH: %.2f | Tanah: %.2f%% (ADC: %d) | Udara: %.2f%% | Suhu: %.2f C\n",
    nilai_adc_ph, ph_tanah, kelembapan_tanah, nilai_adc_yl69, kelembapan_udara, suhu_udara
  );

  kirim_firestore();
  set_status_perintah_rtdb(false);
  buka_stream_rtdb();
}
