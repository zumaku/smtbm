/**
 * Konfigurasi Sistem Monitoring Tanah Batu Merah (SMTBM)
 */
const CONFIG = {
  FIREBASE: {
    PROJECT_ID: "smtbm-de9b2",
    API_KEY: "AIzaSyDd9nMVWz22_-AmSR0DZAVsdOAnrUt3b7Q",
    COLLECTION: "readings",
    BASE_URL: "https://firestore.googleapis.com/v1/projects/smtbm-de9b2/databases/(default)/documents/readings"
  },
  THRESHOLDS: {
    PH: {
      MIN: 6.0,
      MAX: 7.0,
      LABEL: "6.0 - 7.0"
    },
    SOIL_MOISTURE: {
      MIN: 20.0,
      MAX: 30.0,
      LABEL: "20% - 30%"
    }
  },
  POLLING_INTERVAL_MS: 3000 // Polling 3 detik sesuai delay kirim ESP32
};
