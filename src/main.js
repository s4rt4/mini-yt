const { getCurrentWindow, currentMonitor, PhysicalPosition } = window.__TAURI__.window;
const { readText } = window.__TAURI__.clipboardManager;
const { invoke } = window.__TAURI__.core;

const appWindow = getCurrentWindow();

const topbar = document.getElementById("topbar");
const hotzone = document.getElementById("hotzone");
const home = document.getElementById("home");
const player = document.getElementById("player");
const frame = document.getElementById("yt-frame");
const input = document.getElementById("url-input");
const toast = document.getElementById("toast");
const loader = document.getElementById("loader");

let currentId = null;
let lastClipboardId = null;
let pinned = true;
let toastTimer = null;

// ---- util ----

function extractVideoId(text) {
  if (!text) return null;
  const match = text.match(
    /(?:youtube\.com\/(?:watch\?[^#\s]*v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/)([\w-]{11})/
  );
  if (match) return match[1];
  const bare = text.trim();
  if (/^[\w-]{11}$/.test(bare)) return bare;
  return null;
}

function showToast(message, duration = 2200) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), duration);
}

// ---- loading indicator ----

let loaderTimer = null;

function showLoader() {
  loader.hidden = false;
  clearTimeout(loaderTimer);
  // jaga-jaga kalau event ready dari player tidak pernah datang
  loaderTimer = setTimeout(hideLoader, 10000);
}

function hideLoader() {
  loader.hidden = true;
  clearTimeout(loaderTimer);
}

// ---- kontrol player via YouTube IFrame API (postMessage) ----

const YT_ORIGIN = "https://www.youtube-nocookie.com";
// state terakhir yang dilaporkan player: playerState 1 = playing
const yt = { state: -1, time: 0, volume: 100 };

function ytPost(data) {
  try {
    frame.contentWindow.postMessage(JSON.stringify(data), YT_ORIGIN);
  } catch (_) {
    // frame belum siap
  }
}

function ytCommand(func, args = []) {
  ytPost({ event: "command", func, args, id: "miniyt", channel: "widget" });
}

// setelah embed dimuat, minta player mengirim infoDelivery (state/waktu/volume)
frame.addEventListener("load", () => {
  if (currentId) ytPost({ event: "listening", id: "miniyt", channel: "widget" });
});

window.addEventListener("message", (e) => {
  if (e.origin !== YT_ORIGIN || typeof e.data !== "string") return;
  let d;
  try {
    d = JSON.parse(e.data);
  } catch (_) {
    return;
  }
  if (d.event === "onReady") hideLoader();
  if (d.event === "infoDelivery" && d.info) {
    hideLoader();
    if (typeof d.info.playerState === "number") yt.state = d.info.playerState;
    if (typeof d.info.currentTime === "number") yt.time = d.info.currentTime;
    if (typeof d.info.volume === "number") yt.volume = d.info.volume;
  }
});

// ---- screens ----

function playVideo(id) {
  currentId = id;
  yt.state = -1;
  yt.time = 0;
  showLoader();
  frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&enablejsapi=1`;
  home.hidden = true;
  player.hidden = false;
  document.body.classList.add("playing");
  topbar.classList.remove("visible");
  addToHistory(id);
}

function goHome() {
  frame.src = "about:blank";
  currentId = null;
  hideLoader();
  player.hidden = true;
  home.hidden = false;
  document.body.classList.remove("playing");
  input.value = "";
  input.focus();
}

function tryPlay(text) {
  const id = extractVideoId(text);
  if (id) {
    playVideo(id);
    return true;
  }
  return false;
}

// ---- input link ----

input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    if (!tryPlay(input.value)) {
      input.classList.add("error");
      showToast("Link YouTube tidak dikenali");
    }
  }
});

input.addEventListener("input", () => input.classList.remove("error"));

// paste di mana saja dalam window
document.addEventListener("paste", (e) => {
  const text = e.clipboardData.getData("text");
  if (extractVideoId(text)) {
    e.preventDefault();
    tryPlay(text);
  }
});

// ---- deteksi clipboard saat app dibuka / difokuskan ----

async function checkClipboard() {
  if (!home.hidden) {
    try {
      const text = await readText();
      const id = extractVideoId(text);
      if (id && id !== lastClipboardId && id !== currentId) {
        lastClipboardId = id;
        showToast("Link terdeteksi dari clipboard");
        playVideo(id);
      }
    } catch (_) {
      // clipboard kosong atau bukan teks
    }
  }
}

window.addEventListener("focus", checkClipboard);

// ---- topbar: hover saat video main ----

hotzone.addEventListener("mouseenter", () => topbar.classList.add("visible"));
topbar.addEventListener("mouseleave", () => topbar.classList.remove("visible"));

// ---- tombol ----

document.getElementById("btn-home").addEventListener("click", goHome);
document.getElementById("btn-min").addEventListener("click", () => appWindow.minimize());
document.getElementById("btn-close").addEventListener("click", () => appWindow.close());

// switch langsung ke video yang link-nya ada di clipboard, walau sedang memutar video lain
document.getElementById("btn-switch").addEventListener("click", async () => {
  let id = null;
  try {
    id = extractVideoId(await readText());
  } catch (_) {
    // clipboard kosong atau bukan teks
  }
  if (!id) {
    showToast("Tidak ada link YouTube di clipboard");
    return;
  }
  if (id === currentId) {
    showToast("Video ini sedang diputar");
    return;
  }
  lastClipboardId = id;
  playVideo(id);
  showToast("Beralih ke video dari clipboard");
});

const btnPin = document.getElementById("btn-pin");

function setPinUI(state) {
  btnPin.classList.toggle("active", state);
  btnPin.title = state ? "Selalu di atas: aktif" : "Selalu di atas: mati";
}

btnPin.addEventListener("click", async () => {
  pinned = !pinned;
  setPinUI(pinned);
  showToast(pinned ? "Selalu di atas: aktif" : "Selalu di atas: mati");
  try {
    await appWindow.setAlwaysOnTop(pinned);
  } catch (_) {
    // gagal mengubah state window: kembalikan UI ke kondisi sebenarnya
    pinned = !pinned;
    setPinUI(pinned);
    showToast("Gagal mengubah mode selalu di atas");
  }
});

// samakan UI dengan kondisi window yang sebenarnya (mis. setelah reload)
async function syncPinState() {
  try {
    pinned = await appWindow.isAlwaysOnTop();
  } catch (_) {
    // biarkan nilai default
  }
  setPinUI(pinned);
}

// ---- snap ke pojok layar (Ctrl+1..4) ----

// 1 = kiri-atas, 2 = kanan-atas, 3 = kiri-bawah, 4 = kanan-bawah
async function snapTo(corner) {
  try {
    const mon = await currentMonitor();
    if (!mon) return;
    const area = mon.workArea || { position: mon.position, size: mon.size };
    const size = await appWindow.outerSize();
    const margin = Math.round(12 * mon.scaleFactor);
    const left = corner === 1 || corner === 3;
    const top = corner === 1 || corner === 2;
    const x = left
      ? area.position.x + margin
      : area.position.x + area.size.width - size.width - margin;
    const y = top
      ? area.position.y + margin
      : area.position.y + area.size.height - size.height - margin;
    await appWindow.setPosition(new PhysicalPosition(x, y));
  } catch (_) {
    showToast("Gagal memindahkan window");
  }
}

// ---- keyboard ----

function nudgeVolume(delta) {
  yt.volume = Math.min(100, Math.max(0, Math.round(yt.volume + delta)));
  ytCommand("unMute");
  ytCommand("setVolume", [yt.volume]);
  showToast(`Volume ${yt.volume}%`);
}

document.addEventListener("keydown", (e) => {
  // !altKey: AltGr terbaca sebagai Ctrl+Alt di Windows, jangan tabrak input teks
  if (e.ctrlKey && !e.altKey && ["1", "2", "3", "4"].includes(e.key)) {
    e.preventDefault();
    snapTo(Number(e.key));
    return;
  }
  if (e.target === input || player.hidden) return;
  switch (e.key) {
    case "Escape":
      goHome();
      break;
    case " ":
      e.preventDefault();
      ytCommand(yt.state === 1 ? "pauseVideo" : "playVideo");
      break;
    case "ArrowLeft":
      e.preventDefault();
      ytCommand("seekTo", [Math.max(0, yt.time - 5), true]);
      break;
    case "ArrowRight":
      e.preventDefault();
      ytCommand("seekTo", [yt.time + 5, true]);
      break;
    case "ArrowUp":
      e.preventDefault();
      nudgeVolume(10);
      break;
    case "ArrowDown":
      e.preventDefault();
      nudgeVolume(-10);
      break;
  }
});

// ---- ghost mode ----

const btnGhost = document.getElementById("btn-ghost");
let ghost = localStorage.getItem("miniyt.ghost") === "1";

function setGhostUI(state) {
  btnGhost.classList.toggle("active", state);
  btnGhost.title = state ? "Ghost mode: aktif" : "Ghost mode: mati";
}

async function applyGhost(state) {
  ghost = state;
  setGhostUI(state);
  localStorage.setItem("miniyt.ghost", state ? "1" : "0");
  try {
    await invoke("set_ghost", { enabled: state });
  } catch (_) {
    showToast("Gagal mengubah ghost mode");
  }
}

btnGhost.addEventListener("click", async () => {
  await applyGhost(!ghost);
  showToast(ghost ? "Ghost mode aktif: transparan saat kursor di luar" : "Ghost mode mati");
});

// ---- riwayat video ----

const HISTORY_KEY = "miniyt.history";
const historyWrap = document.getElementById("history-wrap");
const historyEl = document.getElementById("history");

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch (_) {
    return [];
  }
}

function saveHistory(list) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
}

function addToHistory(id) {
  let list = loadHistory().filter((v) => v.id !== id);
  list.unshift({ id, title: null });
  list = list.slice(0, 5);
  saveHistory(list);
  renderHistory();
  fetchTitle(id);
}

// judul diambil best-effort dari oEmbed; kalau diblokir CORS, tooltip memakai ID
async function fetchTitle(id) {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=https://youtu.be/${id}&format=json`
    );
    if (!res.ok) return;
    const data = await res.json();
    const list = loadHistory();
    const item = list.find((v) => v.id === id);
    if (item && typeof data.title === "string" && data.title && item.title !== data.title) {
      item.title = data.title;
      saveHistory(list);
      renderHistory();
    }
  } catch (_) {
    // biarkan tanpa judul
  }
}

function removeFromHistory(id) {
  saveHistory(loadHistory().filter((v) => v.id !== id));
  renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  historyWrap.hidden = list.length === 0;
  historyEl.innerHTML = "";
  for (const v of list) {
    const item = document.createElement("div");
    item.className = "hist-item";
    item.title = v.title || v.id;

    const img = document.createElement("img");
    img.src = `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`;
    img.alt = "";
    img.draggable = false;

    const del = document.createElement("button");
    del.className = "hist-del";
    del.textContent = "✕";
    del.title = "Hapus dari riwayat";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      removeFromHistory(v.id);
    });

    item.appendChild(img);
    item.appendChild(del);
    item.addEventListener("click", () => playVideo(v.id));
    historyEl.appendChild(item);
  }
}

// ---- init ----

input.focus();
syncPinState();
applyGhost(ghost);
renderHistory();
checkClipboard();
