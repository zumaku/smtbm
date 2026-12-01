/**
 * Sistem Monitoring Tanah Batu Merah (SMTBM)
 * Main Application Logic
 */

// State
let allReadings = [];
let chartInstance = null;
let currentChartMode = "all";
let pollingTimer = null;
let isPollingPaused = false;

// Format Angka atau NaN
function formatNumber(val, decimals = 2) {
  if (val === null || val === undefined || isNaN(val)) {
    return "NaN";
  }
  return Number(val).toFixed(decimals);
}

// Parse dokumen Firestore REST API
function parseFirestoreDoc(doc) {
  const fields = doc.fields || {};

  const extractVal = (field) => {
    if (!field) return NaN;
    if ("nullValue" in field) return NaN;
    if ("doubleValue" in field) return parseFloat(field.doubleValue);
    if ("integerValue" in field) return parseInt(field.integerValue, 10);
    return NaN;
  };

  const ph = extractVal(fields.ph);
  const kelembapanTanah = extractVal(fields.kelembapan_tanah);
  const suhuUdara = extractVal(fields.suhu_udara);
  const kelembapanUdara = extractVal(fields.kelembapan_udara);

  // Ambil timestamp dari field (ESP32 epoch seconds) atau fallback ke createTime dokumen
  let dateObj = null;
  const rawTs = extractVal(fields.timestamp);
  if (!isNaN(rawTs) && rawTs > 1000000000) {
    dateObj = new Date(rawTs * 1000);
  } else if (doc.createTime) {
    dateObj = new Date(doc.createTime);
  } else {
    dateObj = new Date();
  }

  // Evaluasi Kelayakan
  const isPhValid = !isNaN(ph);
  const isSoilValid = !isNaN(kelembapanTanah);

  const isPhIdeal = isPhValid && ph >= CONFIG.THRESHOLDS.PH.MIN && ph <= CONFIG.THRESHOLDS.PH.MAX;
  const isSoilIdeal =
    isSoilValid &&
    kelembapanTanah >= CONFIG.THRESHOLDS.SOIL_MOISTURE.MIN &&
    kelembapanTanah <= CONFIG.THRESHOLDS.SOIL_MOISTURE.MAX;

  let overallStatus = "Belum Ada Data";
  let overallDesc = "-";
  let isOverallIdeal = false;

  if (isPhValid && isSoilValid) {
    if (isPhIdeal && isSoilIdeal) {
      overallStatus = "Ideal";
      overallDesc = "Sesuai Rentang Standar";
      isOverallIdeal = true;
    } else {
      overallStatus = "Tidak Ideal";
      overallDesc = "Tidak Sesuai Rentang Standar";
      isOverallIdeal = false;
    }
  } else {
    overallStatus = "Data Tidak Lengkap";
    overallDesc = "Sensor belum menghasilkan nilai valid (NaN)";
  }

  return {
    id: doc.name ? doc.name.split("/").pop() : Math.random().toString(36).substring(7),
    date: dateObj,
    timestamp: dateObj.getTime(),
    ph,
    kelembapanTanah,
    suhuUdara,
    kelembapanUdara,
    isPhIdeal,
    isSoilIdeal,
    isOverallIdeal,
    overallStatus,
    overallDesc,
  };
}

// Fetch data terbaru dari Firestore
async function fetchFirestoreReadings(pageSize = 100) {
  const url = `${CONFIG.FIREBASE.BASE_URL}?pageSize=${pageSize}&orderBy=timestamp%20desc&key=${CONFIG.FIREBASE.API_KEY}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Gagal menghubungi Firestore: HTTP ${response.status}`);
  }
  const data = await response.json();
  if (!data.documents || !Array.isArray(data.documents)) {
    return [];
  }
  return data.documents.map(parseFirestoreDoc);
}

// Update Realtime Dashboard Cards & Banner
function updateDashboardUI(latest) {
  if (!latest) {
    document.getElementById("banner-status-text").textContent = "Menunggu Data...";
    document.getElementById("banner-desc").textContent = "Belum ada data sensor dari ESP32.";
    return;
  }

  // Waktu Update Terakhir
  const timeFormatted = latest.date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const dateFormatted = latest.date.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  document.getElementById("last-update-time").textContent =
    `${dateFormatted}, ${timeFormatted} WIB`;

  // Status Banner Utama
  const banner = document.getElementById("suitability-banner");
  const bannerStatusText = document.getElementById("banner-status-text");
  const bannerDesc = document.getElementById("banner-desc");
  const bannerIcon = document.getElementById("banner-icon");

  banner.classList.remove("ideal", "non-ideal");

  if (latest.overallStatus === "Ideal") {
    banner.classList.add("ideal");
    bannerIcon.textContent = "✓";
    bannerStatusText.textContent = "STATUS: IDEAL";
    bannerDesc.textContent =
      "Sesuai Rentang Standar — Tanah memenuhi kriteria kelembapan (20%-30%) dan pH (6.0-7.0) untuk bahan batu merah.";
  } else if (latest.overallStatus === "Tidak Ideal") {
    banner.classList.add("non-ideal");
    bannerIcon.textContent = "✕";
    bannerStatusText.textContent = "STATUS: TIDAK IDEAL";

    // Keterangan rincian parameter yang di luar standar
    let alasan = [];
    if (!latest.isPhIdeal) {
      alasan.push(`pH ${formatNumber(latest.ph)} (standar 6.0-7.0)`);
    }
    if (!latest.isSoilIdeal) {
      alasan.push(`kelembapan tanah ${formatNumber(latest.kelembapanTanah)}% (standar 20%-30%)`);
    }
    bannerDesc.textContent = `Tidak Sesuai Rentang Standar (${alasan.join(" & ")}).`;
  } else {
    bannerIcon.textContent = "!";
    bannerStatusText.textContent = `STATUS: ${latest.overallStatus.toUpperCase()}`;
    bannerDesc.textContent = latest.overallDesc;
  }

  // Metric: pH Tanah
  const phValEl = document.getElementById("val-ph");
  const phBadgeEl = document.getElementById("badge-ph");
  const phNoteEl = document.getElementById("note-ph");
  phValEl.textContent = formatNumber(latest.ph);

  if (isNaN(latest.ph)) {
    phBadgeEl.className = "badge badge-neutral";
    phBadgeEl.textContent = "NaN";
    phNoteEl.textContent = "Nilai sensor tidak valid";
    phNoteEl.className = "card-status-note";
  } else if (latest.isPhIdeal) {
    phBadgeEl.className = "badge badge-ideal";
    phBadgeEl.textContent = "Ideal";
    phNoteEl.textContent = "Sesuai Rentang Standar";
    phNoteEl.className = "card-status-note ideal";
  } else {
    phBadgeEl.className = "badge badge-non-ideal";
    phBadgeEl.textContent = "Tidak Ideal";
    phNoteEl.textContent = "Tidak Sesuai Rentang Standar";
    phNoteEl.className = "card-status-note non-ideal";
  }

  // Metric: Kelembapan Tanah
  const soilValEl = document.getElementById("val-soil");
  const soilBadgeEl = document.getElementById("badge-soil");
  const soilNoteEl = document.getElementById("note-soil");
  soilValEl.textContent = formatNumber(latest.kelembapanTanah);

  if (isNaN(latest.kelembapanTanah)) {
    soilBadgeEl.className = "badge badge-neutral";
    soilBadgeEl.textContent = "NaN";
    soilNoteEl.textContent = "Nilai sensor tidak valid";
    soilNoteEl.className = "card-status-note";
  } else if (latest.isSoilIdeal) {
    soilBadgeEl.className = "badge badge-ideal";
    soilBadgeEl.textContent = "Ideal";
    soilNoteEl.textContent = "Sesuai Rentang Standar";
    soilNoteEl.className = "card-status-note ideal";
  } else {
    soilBadgeEl.className = "badge badge-non-ideal";
    soilBadgeEl.textContent = "Tidak Ideal";
    soilNoteEl.textContent = "Tidak Sesuai Rentang Standar";
    soilNoteEl.className = "card-status-note non-ideal";
  }

  // Metric: Suhu Udara
  document.getElementById("val-temperature").textContent = formatNumber(latest.suhuUdara);

  // Metric: Kelembapan Udara
  document.getElementById("val-humidity").textContent = formatNumber(latest.kelembapanUdara);
}

// Inisialisasi & Update Grafik Line Chart
function updateCharts(readings) {
  if (!window.Chart) return;

  // Urutkan kronologis (terlama ke terbaru) untuk grafik
  const chronological = [...readings].reverse().slice(-30); // Ambil 30 data poin terakhir

  const labels = chronological.map((r) =>
    r.date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  );
  const phData = chronological.map((r) => (isNaN(r.ph) ? null : r.ph));
  const soilData = chronological.map((r) => (isNaN(r.kelembapanTanah) ? null : r.kelembapanTanah));
  const tempData = chronological.map((r) => (isNaN(r.suhuUdara) ? null : r.suhuUdara));
  const humData = chronological.map((r) => (isNaN(r.kelembapanUdara) ? null : r.kelembapanUdara));

  let datasets = [];

  if (currentChartMode === "all" || currentChartMode === "ph") {
    datasets.push({
      label: "pH Tanah",
      data: phData,
      borderColor: "#2563eb",
      backgroundColor: "rgba(37, 99, 235, 0.1)",
      borderWidth: 2,
      tension: 0.3,
      yAxisID: "y-ph",
      pointRadius: 3,
    });
  }

  if (currentChartMode === "all" || currentChartMode === "soil") {
    datasets.push({
      label: "Kelembapan Tanah (%)",
      data: soilData,
      borderColor: "#b4341c",
      backgroundColor: "rgba(180, 52, 28, 0.1)",
      borderWidth: 2,
      tension: 0.3,
      yAxisID: "y-percent",
      pointRadius: 3,
    });
  }

  if (currentChartMode === "all" || currentChartMode === "dht") {
    datasets.push(
      {
        label: "Suhu Udara (°C)",
        data: tempData,
        borderColor: "#f59e0b",
        borderWidth: 2,
        tension: 0.3,
        yAxisID: "y-ph", // Skala angka 0 - 50
        pointRadius: 3,
      },
      {
        label: "Kelembapan Udara (%)",
        data: humData,
        borderColor: "#06b6d4",
        borderWidth: 2,
        tension: 0.3,
        yAxisID: "y-percent",
        pointRadius: 3,
      },
    );
  }

  const ctx = document.getElementById("sensorChart").getContext("2d");

  if (chartInstance) {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets = datasets;
    chartInstance.update();
  } else {
    chartInstance = new Chart(ctx, {
      type: "line",
      data: {
        labels: labels,
        datasets: datasets,
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false,
        },
        plugins: {
          legend: {
            position: "top",
            labels: {
              boxWidth: 12,
              font: { size: 12 },
            },
          },
          tooltip: {
            backgroundColor: "#0f172a",
            titleFont: { size: 12 },
            bodyFont: { size: 12 },
            padding: 10,
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { size: 11 } },
          },
          "y-ph": {
            type: "linear",
            position: "left",
            title: { display: true, text: "Nilai pH / Suhu (°C)" },
            grid: { color: "#e2e8f0" },
            suggestedMin: 0,
            suggestedMax: 14,
          },
          "y-percent": {
            type: "linear",
            position: "right",
            title: { display: true, text: "Persentase (%)" },
            grid: { drawOnChartArea: false },
            suggestedMin: 0,
            suggestedMax: 100,
          },
        },
      },
    });
  }
}

// Render Tabel Riwayat
function renderHistoryTable(readings) {
  const tbody = document.getElementById("history-table-body");
  tbody.innerHTML = "";

  if (!readings || readings.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Tidak ada data untuk rentang waktu yang dipilih.</td></tr>`;
    return;
  }

  readings.forEach((item) => {
    const tr = document.createElement("tr");

    const timeStr = item.date.toLocaleString("id-ID", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

    const phBadge = isNaN(item.ph)
      ? `<span class="badge badge-neutral">NaN</span>`
      : item.isPhIdeal
        ? `<span class="badge badge-ideal">Ideal (${formatNumber(item.ph)})</span>`
        : `<span class="badge badge-non-ideal">Tidak Ideal (${formatNumber(item.ph)})</span>`;

    const soilBadge = isNaN(item.kelembapanTanah)
      ? `<span class="badge badge-neutral">NaN</span>`
      : item.isSoilIdeal
        ? `<span class="badge badge-ideal">Ideal (${formatNumber(item.kelembapanTanah)}%)</span>`
        : `<span class="badge badge-non-ideal">Tidak Ideal (${formatNumber(item.kelembapanTanah)}%)</span>`;

    const statusBadge = item.isOverallIdeal
      ? `<span class="badge badge-ideal">Ideal</span>`
      : item.overallStatus === "Tidak Ideal"
        ? `<span class="badge badge-non-ideal">Tidak Ideal</span>`
        : `<span class="badge badge-neutral">${item.overallStatus}</span>`;

    tr.innerHTML = `
      <td><strong>${timeStr}</strong></td>
      <td>${phBadge}</td>
      <td>${soilBadge}</td>
      <td>${formatNumber(item.suhuUdara)} °C</td>
      <td>${formatNumber(item.kelembapanUdara)} %</td>
      <td>${statusBadge}</td>
    `;
    tbody.appendChild(tr);
  });
}

// Filter Riwayat berdasarkan Tanggal
function filterHistoryByDate(selectedDateStr) {
  if (!selectedDateStr) {
    renderHistoryTable(allReadings);
    return;
  }

  // Format yyyy-mm-dd
  const filtered = allReadings.filter((item) => {
    const itemYear = item.date.getFullYear();
    const itemMonth = String(item.date.getMonth() + 1).padStart(2, "0");
    const itemDay = String(item.date.getDate()).padStart(2, "0");
    const itemDateStr = `${itemYear}-${itemMonth}-${itemDay}`;
    return itemDateStr === selectedDateStr;
  });

  renderHistoryTable(filtered);
}

// Ekspor Riwayat ke format CSV
function exportToCSV() {
  if (!allReadings || allReadings.length === 0) {
    alert("Belum ada data untuk diekspor!");
    return;
  }

  const headers = [
    "Waktu (ISO)",
    "Tanggal & Jam (Lokal)",
    "pH Tanah",
    "Status pH",
    "Kelembapan Tanah (%)",
    "Status Kelembapan",
    "Suhu Udara (°C)",
    "Kelembapan Udara (%)",
    "Status Kelayakan Tanah",
    "Keterangan",
  ];

  const rows = allReadings.map((r) => [
    r.date.toISOString(),
    `"${r.date.toLocaleString("id-ID")}"`,
    formatNumber(r.ph),
    r.isPhIdeal ? "Ideal" : "Tidak Ideal",
    formatNumber(r.kelembapanTanah),
    r.isSoilIdeal ? "Ideal" : "Tidak Ideal",
    formatNumber(r.suhuUdara),
    formatNumber(r.kelembapanUdara),
    r.overallStatus,
    `"${r.overallDesc}"`,
  ]);

  const csvContent =
    "data:text/csv;charset=utf-8," +
    [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `smtbm_data_sensor_${new Date().toISOString().slice(0, 10)}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Polling Loop Utama
async function syncData() {
  try {
    const readings = await fetchFirestoreReadings(100);
    if (readings.length > 0) {
      allReadings = readings;
      const latest = readings[0];
      updateDashboardUI(latest);
      updateCharts(readings);

      const dateInput = document.getElementById("history-date");
      if (!dateInput.value) {
        renderHistoryTable(allReadings);
      } else {
        filterHistoryByDate(dateInput.value);
      }

      document.getElementById("connection-status").textContent = "Terhubung";
      document.getElementById("status-dot").classList.add("active");
    }
  } catch (err) {
    console.error("Gagal sinkronisasi data:", err);
    document.getElementById("connection-status").textContent = "Koneksi Terganggu";
    document.getElementById("status-dot").classList.remove("active");
  }
}

// Event Listeners & Inisialisasi
document.addEventListener("DOMContentLoaded", () => {
  // Setup Chart Toggle Buttons
  const toggleBtns = document.querySelectorAll(".btn-toggle");
  toggleBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      currentChartMode = btn.getAttribute("data-mode");
      if (allReadings.length > 0) {
        updateCharts(allReadings);
      }
    });
  });

  // Setup Date Filter
  const dateInput = document.getElementById("history-date");
  dateInput.addEventListener("change", (e) => {
    filterHistoryByDate(e.target.value);
  });

  document.getElementById("btn-filter-today").addEventListener("click", () => {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");
    dateInput.value = `${yyyy}-${mm}-${dd}`;
    filterHistoryByDate(dateInput.value);
  });

  document.getElementById("btn-filter-yesterday").addEventListener("click", () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    dateInput.value = `${yyyy}-${mm}-${dd}`;
    filterHistoryByDate(dateInput.value);
  });

  document.getElementById("btn-filter-all").addEventListener("click", () => {
    dateInput.value = "";
    renderHistoryTable(allReadings);
  });

  // Setup Export Button
  document.getElementById("btn-export-csv").addEventListener("click", exportToCSV);

  // Initial Fetch & Start Polling
  syncData();
  pollingTimer = setInterval(() => {
    if (!isPollingPaused) {
      syncData();
    }
  }, CONFIG.POLLING_INTERVAL_MS);
});
