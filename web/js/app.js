/**
 * Sistem Monitoring Tanah Batu Merah (SMTBM)
 * Main Application Logic
 */

// State
let allReadings = [];
let filteredReadings = [];
let chartInstance = null;
let currentChartMode = "all";
let isReadingCommandActive = false;

// Format Angka atau NaN
function formatNumber(val, decimals = 2) {
  if (val === null || val === undefined || isNaN(val)) {
    return "NaN";
  }
  return Number(val).toFixed(decimals);
}

// Format tanggal YYYY-MM-DD lokal
function toLocalDateInputValue(dateObj) {
  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, "0");
  const dd = String(dateObj.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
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
async function fetchFirestoreReadings(pageSize = 50) {
  const url = `${CONFIG.FIREBASE.BASE_URL}?pageSize=${pageSize}&orderBy=timestamp%20desc&key=${CONFIG.FIREBASE.API_KEY}`;
  const response = await fetch(url);
  if (!response.ok) {
    const err = new Error(`Gagal menghubungi Firestore: HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }
  const data = await response.json();
  if (!data.documents || !Array.isArray(data.documents)) {
    return [];
  }
  return data.documents.map(parseFirestoreDoc);
}

// Toggle skeleton loader pada section matriks saat proses pembacaan sensor berlangsung
function setMetricsLoading(isLoading) {
  const section = document.querySelector(".metrics-section");
  if (!section) return;
  section.classList.toggle("is-loading", isLoading);
  section.setAttribute("aria-busy", String(isLoading));
}

// Set tampilan matriks ke mode Standby (saat halaman baru dibuka / direfresh)
function setStandbyMetricsUI() {
  const banner = document.getElementById("suitability-banner");
  const bannerStatusText = document.getElementById("banner-status-text");
  const bannerDesc = document.getElementById("banner-desc");
  const brickImg = document.getElementById("brick-status-img");

  banner.classList.remove("ideal", "non-ideal");
  brickImg.classList.remove("is-bad");
  bannerStatusText.textContent = "--";
  bannerDesc.textContent = "Tekan tombol Baca Data untuk memulai pengukuran sensor tanah.";
  document.getElementById("last-update-time").textContent = "-";

  document.getElementById("val-ph").textContent = "--";
  const phBadgeEl = document.getElementById("badge-ph");
  phBadgeEl.className = "badge badge-neutral";
  phBadgeEl.textContent = "-";
  const phNoteEl = document.getElementById("note-ph");
  phNoteEl.textContent = "Standar: 6.0 - 7.0";
  phNoteEl.className = "metric-sub";

  document.getElementById("val-soil").textContent = "--";
  const soilBadgeEl = document.getElementById("badge-soil");
  soilBadgeEl.className = "badge badge-neutral";
  soilBadgeEl.textContent = "-";
  const soilNoteEl = document.getElementById("note-soil");
  soilNoteEl.textContent = "Standar: 20% - 30%";
  soilNoteEl.className = "metric-sub";

  document.getElementById("val-temperature").textContent = "--";
  document.getElementById("val-humidity").textContent = "--";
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

  // Status Banner Utama & Gambar Batu Bata (Baik = mentok kiri, Buruk = mentok kanan)
  const banner = document.getElementById("suitability-banner");
  const bannerStatusText = document.getElementById("banner-status-text");
  const bannerDesc = document.getElementById("banner-desc");
  const brickImg = document.getElementById("brick-status-img");

  banner.classList.remove("ideal", "non-ideal");

  if (latest.overallStatus === "Ideal") {
    banner.classList.add("ideal");
    brickImg.classList.remove("is-bad");
    bannerStatusText.textContent = "Ideal";
    bannerDesc.textContent =
      `Sesuai Rentang Standar (pH ${formatNumber(latest.ph)} (standar 6.0-7.0) & kelembapan tanah ${formatNumber(latest.kelembapanTanah)}% (standar 20%-30%)).`;
  } else if (latest.overallStatus === "Tidak Ideal") {
    banner.classList.add("non-ideal");
    brickImg.classList.add("is-bad");
    bannerStatusText.textContent = "Tidak Ideal";

    const alasan = [];
    if (!latest.isPhIdeal) {
      alasan.push(`pH ${formatNumber(latest.ph)} (standar 6.0-7.0)`);
    }
    if (!latest.isSoilIdeal) {
      alasan.push(`kelembapan tanah ${formatNumber(latest.kelembapanTanah)}% (standar 20%-30%)`);
    }
    bannerDesc.textContent = `Tidak Sesuai Rentang Standar (${alasan.join(" & ")}).`;
  } else {
    brickImg.classList.add("is-bad");
    bannerStatusText.textContent = latest.overallStatus;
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
    phNoteEl.className = "metric-sub";
  } else if (latest.isPhIdeal) {
    phBadgeEl.className = "badge badge-ideal";
    phBadgeEl.textContent = "Ideal";
    phNoteEl.textContent = "Sesuai Rentang Standar";
    phNoteEl.className = "metric-sub ideal";
  } else {
    phBadgeEl.className = "badge badge-non-ideal";
    phBadgeEl.textContent = "Tidak Ideal";
    phNoteEl.textContent = "Standar: 6.0 - 7.0";
    phNoteEl.className = "metric-sub non-ideal";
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
    soilNoteEl.className = "metric-sub";
  } else if (latest.isSoilIdeal) {
    soilBadgeEl.className = "badge badge-ideal";
    soilBadgeEl.textContent = "Ideal";
    soilNoteEl.textContent = "Sesuai Rentang Standar";
    soilNoteEl.className = "metric-sub ideal";
  } else {
    soilBadgeEl.className = "badge badge-non-ideal";
    soilBadgeEl.textContent = "Tidak Ideal";
    soilNoteEl.textContent = "Standar: 20% - 30%";
    soilNoteEl.className = "metric-sub non-ideal";
  }

  // Metric: Suhu Udara
  document.getElementById("val-temperature").textContent = formatNumber(latest.suhuUdara, 1);

  // Metric: Kelembapan Udara
  document.getElementById("val-humidity").textContent = formatNumber(latest.kelembapanUdara, 1);
}

// Inisialisasi & Update Grafik Line Chart
function updateCharts(readings) {
  if (!window.Chart) return;

  // Urutkan kronologis (terlama ke terbaru) untuk grafik
  const chronological = [...(readings || [])].reverse().slice(-30);

  const labels = chronological.map((r) =>
    r.date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  );
  const phData = chronological.map((r) => (isNaN(r.ph) ? null : r.ph));
  const soilData = chronological.map((r) => (isNaN(r.kelembapanTanah) ? null : r.kelembapanTanah));
  const tempData = chronological.map((r) => (isNaN(r.suhuUdara) ? null : r.suhuUdara));
  const humData = chronological.map((r) => (isNaN(r.kelembapanUdara) ? null : r.kelembapanUdara));

  const datasets = [];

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
        yAxisID: "y-ph",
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
              font: { size: 11 },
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
            ticks: { font: { size: 10 } },
          },
          "y-ph": {
            type: "linear",
            position: "left",
            title: { display: true, text: "Nilai pH / Suhu (°C)" },
            grid: { color: "#e5e0d8" },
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
    tbody.innerHTML = `<tr><td colspan="6" class="table-empty">Tidak ada data untuk tanggal yang dipilih.</td></tr>`;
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
      <td>${formatNumber(item.suhuUdara, 1)} °C</td>
      <td>${formatNumber(item.kelembapanUdara, 1)} %</td>
      <td>${statusBadge}</td>
    `;
    tbody.appendChild(tr);
  });
}

// Highlight tombol filter cepat yang aktif
function setActiveQuickFilter(activeId) {
  const ids = ["btn-filter-today", "btn-filter-yesterday"];
  ids.forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) {
      btn.classList.toggle("active-filter", id === activeId);
    }
  });
}

// Filter Riwayat (Grafik & Tabel) berdasarkan Tanggal
function filterHistoryByDate(selectedDateStr) {
  if (!selectedDateStr) {
    filteredReadings = allReadings;
  } else {
    filteredReadings = allReadings.filter((item) => {
      return toLocalDateInputValue(item.date) === selectedDateStr;
    });
  }

  updateCharts(filteredReadings);
  renderHistoryTable(filteredReadings);
}

// Ekspor Riwayat ke format CSV
function exportToCSV() {
  const dataToExport = filteredReadings.length > 0 ? filteredReadings : allReadings;
  if (!dataToExport || dataToExport.length === 0) {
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

  const rows = dataToExport.map((r) => [
    r.date.toISOString(),
    `"${r.date.toLocaleString("id-ID")}"`,
    formatNumber(r.ph),
    r.isPhIdeal ? "Ideal" : "Tidak Ideal",
    formatNumber(r.kelembapanTanah),
    r.isSoilIdeal ? "Ideal" : "Tidak Ideal",
    formatNumber(r.suhuUdara, 1),
    formatNumber(r.kelembapanUdara, 1),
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

// Muat data dari Firestore (1x saat awal buka, dan 1x setelah perintah Baca Data selesai)
let hasLoadedInitial = false;
let connectionStateInfo = {
  state: "connecting",
  title: "Menghubungkan...",
  message: "Sedang menghubungkan ke Firebase Firestore...",
  updatedAt: null,
};

function setConnectionState(state, title, message) {
  connectionStateInfo = {
    state,
    title,
    message,
    updatedAt: new Date(),
  };

  const indicatorBtn = document.getElementById("status-indicator-btn");
  if (indicatorBtn) {
    indicatorBtn.classList.remove("is-connecting", "is-connected", "is-error");
    if (state === "connected") {
      indicatorBtn.classList.add("is-connected");
    } else if (state === "error") {
      indicatorBtn.classList.add("is-error");
    } else {
      indicatorBtn.classList.add("is-connecting");
    }
    indicatorBtn.setAttribute("aria-label", `Status koneksi: ${title}`);
    indicatorBtn.setAttribute("title", title);
  }

  const readBtn = document.getElementById("btn-read-data");
  if (readBtn) {
    readBtn.disabled = state !== "connected" || isReadingCommandActive;
  }
}

function openStatusPopup() {
  const dialog = document.getElementById("status-popup");
  const dotEl = document.getElementById("status-popup-dot");
  const titleEl = document.getElementById("status-popup-title");
  const msgEl = document.getElementById("status-popup-message");
  const timeEl = document.getElementById("status-popup-time");

  if (!dialog) return;

  dotEl.className = "status-dot";
  if (connectionStateInfo.state === "connected") {
    dotEl.classList.add("is-connected");
  } else if (connectionStateInfo.state === "error") {
    dotEl.classList.add("is-error");
  } else {
    dotEl.classList.add("is-connecting");
  }

  titleEl.textContent = connectionStateInfo.title;
  msgEl.textContent = connectionStateInfo.message;
  timeEl.textContent = connectionStateInfo.updatedAt
    ? `Diperbarui: ${connectionStateInfo.updatedAt.toLocaleTimeString("id-ID")} WIB`
    : "";

  if (!dialog.open) {
    dialog.showModal();
  }
}

async function syncData(forceLatestOnly = false, updateMetrics = false) {
  setConnectionState(
    "connecting",
    "Menghubungkan...",
    "Sedang mengambil data sensor dari Firebase Firestore...",
  );

  try {
    const limit = (hasLoadedInitial && forceLatestOnly) ? 1 : (CONFIG.INITIAL_HISTORY_LIMIT || 50);
    const readings = await fetchFirestoreReadings(limit);

    if (readings.length > 0) {
      if (!hasLoadedInitial) {
        allReadings = readings;
        hasLoadedInitial = true;
      } else {
        const newest = readings[0];
        const exists = allReadings.some((r) => r.id === newest.id);
        if (!exists) {
          allReadings.unshift(newest);
          if (allReadings.length > 200) {
            allReadings.pop();
          }
        }
      }

      if (updateMetrics) {
        updateDashboardUI(allReadings[0]);
      }

      const dateInput = document.getElementById("history-date");
      filterHistoryByDate(dateInput.value);
    } else if (!hasLoadedInitial) {
      hasLoadedInitial = true;
      if (updateMetrics) {
        updateDashboardUI(null);
      }
      renderHistoryTable([]);
    }

    setConnectionState(
      "connected",
      "Terhubung",
      "Koneksi ke Firebase Firestore berhasil. Alat dalam kondisi siap (Standby).",
    );
  } catch (err) {
    console.error("Gagal memuat data:", err);
    if (err.status === 429) {
      setConnectionState(
        "error",
        "Kuota Penuh (HTTP 429)",
        "Batas pembacaan harian Firebase Firestore telah tercapai. Silakan tunggu hingga kuota direset atau coba muat ulang nanti.",
      );
    } else {
      setConnectionState(
        "error",
        "Tidak Terhubung",
        err.message || "Gagal menghubungi Firebase Firestore. Periksa koneksi internet Anda.",
      );
    }
  }
}

// Kirim perintah baca ke Realtime Database (commands/alat/baca) dan dengarkan selesai via SSE (instan)
async function triggerReadData() {
  if (isReadingCommandActive) return;

  const btn = document.getElementById("btn-read-data");

  isReadingCommandActive = true;
  btn.disabled = true;
  btn.textContent = "Membaca Sensor...";
  setMetricsLoading(true);
  setConnectionState(
    "connecting",
    "Menghubungkan ke Alat...",
    "Perintah baca data telah dikirim. Menunggu alat ESP32 selesai membaca sensor...",
  );

  const commandUrl = CONFIG.FIREBASE.COMMAND_URL;
  let eventSource = null;
  let timeoutId = null;

  const cleanup = () => {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
    if (timeoutId) {
      clearTimeout(timeoutId);
      timeoutId = null;
    }
    isReadingCommandActive = false;
    setMetricsLoading(false);
    btn.textContent = "Baca Data";
    btn.disabled = connectionStateInfo.state !== "connected";
  };

  try {
    const putRes = await fetch(commandUrl, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(true),
    });
    if (!putRes.ok) {
      throw new Error(`Gagal mengirim perintah: HTTP ${putRes.status}`);
    }

    await new Promise((resolve) => {
      eventSource = new EventSource(commandUrl);

      timeoutId = setTimeout(() => {
        setConnectionState(
          "error",
          "Timeout (Alat Tidak Merespons)",
          "Alat ESP32 tidak merespons dalam batas waktu yang ditentukan. Periksa koneksi WiFi atau daya alat.",
        );
        cleanup();
        resolve();
      }, CONFIG.COMMAND_TIMEOUT_MS);

      eventSource.addEventListener("put", async (e) => {
        try {
          const payload = JSON.parse(e.data);
          if (payload && payload.data === false) {
            await syncData(true, true);
            cleanup();
            resolve();
          }
        } catch (parseErr) {
          console.error("Gagal memproses event RTDB:", parseErr);
        }
      });

      eventSource.onerror = () => {
        setConnectionState(
          "connecting",
          "Menghubungkan Ulang...",
          "Koneksi real-time ke alat terputus sementara. Sedang mencoba menyambung ulang...",
        );
      };
    });
  } catch (err) {
    console.error("Gagal memicu pembacaan alat:", err);
    setConnectionState(
      "error",
      "Gagal Memicu Alat",
      err.message || "Terjadi kesalahan saat mengirim perintah ke alat ESP32.",
    );
    cleanup();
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
      updateCharts(filteredReadings.length > 0 || document.getElementById("history-date").value ? filteredReadings : allReadings);
    });
  });

  // Setup Date Filter
  const dateInput = document.getElementById("history-date");
  dateInput.addEventListener("change", (e) => {
    const val = e.target.value;
    const todayStr = toLocalDateInputValue(new Date());
    const yest = new Date();
    yest.setDate(yest.getDate() - 1);
    const yestStr = toLocalDateInputValue(yest);

    if (!val) {
      setActiveQuickFilter(null);
    } else if (val === todayStr) {
      setActiveQuickFilter("btn-filter-today");
    } else if (val === yestStr) {
      setActiveQuickFilter("btn-filter-yesterday");
    } else {
      setActiveQuickFilter(null);
    }
    filterHistoryByDate(val);
  });

  document.getElementById("btn-filter-today").addEventListener("click", () => {
    dateInput.value = toLocalDateInputValue(new Date());
    setActiveQuickFilter("btn-filter-today");
    filterHistoryByDate(dateInput.value);
  });

  document.getElementById("btn-filter-yesterday").addEventListener("click", () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    dateInput.value = toLocalDateInputValue(d);
    setActiveQuickFilter("btn-filter-yesterday");
    filterHistoryByDate(dateInput.value);
  });

  // Setup Export & Read Data Buttons
  document.getElementById("btn-export-csv").addEventListener("click", exportToCSV);
  document.getElementById("btn-read-data").addEventListener("click", triggerReadData);

  // Setup Status Indicator & Popup Modal
  const statusPopup = document.getElementById("status-popup");
  document.getElementById("status-indicator-btn").addEventListener("click", openStatusPopup);
  document.getElementById("btn-close-popup").addEventListener("click", () => statusPopup.close());
  document.getElementById("btn-ok-popup").addEventListener("click", () => statusPopup.close());
  document.getElementById("btn-retry-sync").addEventListener("click", () => {
    statusPopup.close();
    syncData();
  });
  statusPopup.addEventListener("click", (e) => {
    if (e.target === statusPopup) statusPopup.close();
  });

  // Setup Resizable Desktop Columns
  initColumnResizer();

  // Pastikan matriks mulai dalam mode Standby setiap kali halaman dibuka/direfresh
  setStandbyMetricsUI();

  // Muat riwayat data awal untuk grafik & tabel saja (matriks tetap Standby hingga tombol Baca Data ditekan)
  syncData(false, false);
});

// Pengaturan Resize Lebar Kolom Kiri/Kanan pada Mode Desktop
function initColumnResizer() {
  const layout = document.querySelector(".dashboard-layout");
  const resizer = document.getElementById("column-resizer");
  if (!layout || !resizer) return;

  const STORAGE_KEY = "smtbm_left_col_pct";
  const DEFAULT_PCT = 47;
  const MIN_PCT = 30;
  const MAX_PCT = 80;

  let currentPct = DEFAULT_PCT;
  const saved = parseFloat(localStorage.getItem(STORAGE_KEY));
  if (!isNaN(saved) && saved >= MIN_PCT && saved <= MAX_PCT) {
    currentPct = saved;
    layout.style.setProperty("--left-col-width", `${currentPct}%`);
  }

  const applyPct = (pct) => {
    currentPct = Math.min(MAX_PCT, Math.max(MIN_PCT, pct));
    layout.style.setProperty("--left-col-width", `${currentPct.toFixed(2)}%`);
    localStorage.setItem(STORAGE_KEY, currentPct.toFixed(2));
  };

  let isDragging = false;

  resizer.addEventListener("pointerdown", (e) => {
    if (window.innerWidth < 1024) return;
    isDragging = true;
    document.body.classList.add("is-resizing");
    resizer.classList.add("is-resizing");
    resizer.setPointerCapture(e.pointerId);
  });

  window.addEventListener("pointermove", (e) => {
    if (!isDragging) return;
    const pct = (e.clientX / window.innerWidth) * 100;
    applyPct(pct);
  });

  const stopDragging = () => {
    if (!isDragging) return;
    isDragging = false;
    document.body.classList.remove("is-resizing");
    resizer.classList.remove("is-resizing");
  };

  window.addEventListener("pointerup", stopDragging);
  window.addEventListener("pointercancel", stopDragging);

  // Klik ganda pada pemisah untuk mengembalikan ke lebar default (47%)
  resizer.addEventListener("dblclick", () => {
    applyPct(DEFAULT_PCT);
  });

  // Dukungan keyboard (Panah Kiri/Kanan)
  resizer.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      applyPct(currentPct - 2);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      applyPct(currentPct + 2);
    }
  });
}
