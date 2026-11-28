#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>
#include <time.h>
#include "credential.h"

// Konfigurasi Pin
#define PIN_LED_BUILTIN 2   // Built-in LED ESP32
#define PIN_PH_TANAH    34  // Kabel Biru/Hijau DMS -> Pin ADC1 ESP32
#define PIN_DMS         14  // Kabel Ungu/Kuning DMS -> Pin kontrol digital (Active-LOW)
#define PIN_YL69        35  // Pin analog sensor kelembapan tanah YL-69 (ADC1)
#define PIN_YL69_POWER  26  // Pin digital pengontrol daya VCC sensor YL-69 (mencegah polarisasi & interferensi pH)
#define PIN_DHT         4   // Pin data sensor DHT22
#define DHT_TYPE        DHT22

// Kalibrasi ADC YL-69 (12-bit: 0 - 4095)
// Sesuaikan dengan nilai ADC saat sensor kering di udara dan saat tercelup air
#define YL69_ADC_KERING 4095
#define YL69_ADC_BASAH  1500

DHT dht(PIN_DHT, DHT_TYPE);

float ph_tanah = -1;
float ph_raw = 0;
int nilai_adc_ph = 0;

float kelembapan_tanah = -1;
int nilai_adc_yl69 = 0;

float suhu_udara = NAN;
float kelembapan_udara = NAN;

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

void hitung_ph() {
  // Pastikan sensor YL-69 mati total agar tidak ada arus bocor ke tanah saat ukur pH
  digitalWrite(PIN_YL69_POWER, LOW);

  analogReadResolution(10);        // Skala 10-bit (0 - 1023)
  digitalWrite(PIN_DMS, LOW);      // Aktifkan DMS (capture)
  delay(10000);                    // Tunggu 10 detik

  nilai_adc_ph = analogRead(PIN_PH_TANAH);

  // Rumus regresi linier: pH = (m * ADC) + c
  // Wajib diganti dengan data kalibrasi tanah Anda sendiri.
  ph_raw = (-0.0386 * nilai_adc_ph) + 16.030;

  digitalWrite(PIN_DMS, HIGH);     // Nonaktifkan DMS
  analogReadResolution(12);        // Kembalikan ke default ESP32
  delay(3000);                     // Jeda ready

  // Validasi rentang pH (0 - 14)
  if (ph_raw < 0 || ph_raw > 14) {
    ph_tanah = -1; // -1 menandakan pembacaan tidak valid / di luar batas
  } else {
    ph_tanah = ph_raw;
  }
}

void baca_kelembapan_tanah() {
  analogReadResolution(12); // Skala 12-bit (0 - 4095)

  // Beri daya ke YL-69 hanya sesaat saat akan dibaca (mencegah polarisasi dan korosi probe)
  digitalWrite(PIN_YL69_POWER, HIGH);
  delay(100); // Waktu stabilisasi tegangan 100ms

  nilai_adc_yl69 = analogRead(PIN_YL69);

  // Matikan kembali daya sensor YL-69 agar tidak menginterferensi pembacaan sensor pH
  digitalWrite(PIN_YL69_POWER, LOW);

  if (nilai_adc_yl69 <= 0 || nilai_adc_yl69 >= 4095) {
    // Indikasi sensor tidak terpasang atau terbuka
    kelembapan_tanah = -1;
    return;
  }

  float persen = (float)(YL69_ADC_KERING - nilai_adc_yl69) * 100.0f / (float)(YL69_ADC_KERING - YL69_ADC_BASAH);
  kelembapan_tanah = constrain(persen, 0.0f, 100.0f);
}

void baca_dht() {
  kelembapan_udara = dht.readHumidity();
  suhu_udara = dht.readTemperature();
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

void setup() {
  Serial.begin(115200);

  pinMode(PIN_LED_BUILTIN, OUTPUT);
  digitalWrite(PIN_LED_BUILTIN, LOW);

  pinMode(PIN_DMS, OUTPUT);
  digitalWrite(PIN_DMS, HIGH);
  pinMode(PIN_YL69_POWER, OUTPUT);
  digitalWrite(PIN_YL69_POWER, LOW);
  pinMode(PIN_PH_TANAH, INPUT);
  pinMode(PIN_YL69, INPUT);

  dht.begin();
  koneksi_wifi();
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
}

void loop() {
  hitung_ph();
  baca_kelembapan_tanah();
  baca_dht();

  Serial.printf(
    "ADC pH: %d | pH Raw: %.2f | pH: %.2f | Tanah: %.2f%% (ADC: %d) | Udara: %.2f%% | Suhu: %.2f C\n",
    nilai_adc_ph, ph_raw, ph_tanah, kelembapan_tanah, nilai_adc_yl69, kelembapan_udara, suhu_udara
  );

  kirim_firestore();
  delay(3000); // Delay pembacaan 3 detik sesuai spesifikasi
}
