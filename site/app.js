"use strict";
const $ = id => document.getElementById(id);
const time = s => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, "0")}`;
let img = null, song = null, shape = "square", job = null, result = null, videoUrl = "", posterUrl = "", prompt = null;

// Problem log: stays on this phone, no file names in it.
const readLog = () => { try { return JSON.parse(localStorage.zipdatLog || "[]"); } catch (e) { return []; } };
const showLog = () => $("log").textContent = readLog().join("\n") || "Nothing logged.";
function note(text) { try { localStorage.zipdatLog = JSON.stringify([`${new Date().toLocaleString()}  ${text}`, ...readLog()].slice(0, 50)); } catch (e) { /* storage blocked */ } showLog(); }
addEventListener("error", e => note(`Error: ${e.message} (${(e.filename || "").split("/").pop()}:${e.lineno})`));
addEventListener("unhandledrejection", e => note(`Error: ${e.reason?.message || e.reason}`));
$("clearlog").onclick = () => { localStorage.removeItem("zipdatLog"); showLog(); };
showLog();

const say = text => { $("msg").textContent = text; $("msg").hidden = !text; if (text) $("msg").scrollIntoView({ block: "nearest" }); };
function refresh() {
  document.querySelectorAll("[data-shape]").forEach(b => b.setAttribute("aria-checked", b.dataset.shape === shape));
  $("frame").hidden = $("swap").hidden = !img; $("empty").hidden = !!img;
  if (img) compose($("frame"), img, shape);
  $("go").disabled = !job && !(img && song);
}

$("photo").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const url = URL.createObjectURL(f), full = new Image(); say("");
  try {
    full.src = url; await full.decode();
    const k = Math.min(1, 1920 / Math.max(full.naturalWidth, full.naturalHeight)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(full.naturalWidth * k)); c.height = Math.max(1, Math.round(full.naturalHeight * k));
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(full, 0, 0, c.width, c.height);
    img = c; const r = c.width / c.height; shape = r > 1.2 ? "wide" : r < .8 ? "tall" : "square"; refresh(); strike();
  } catch (err) { note(`Photo not opened (${f.type || "unknown type"})`); say("That photo couldn't be opened. Try a JPG or PNG."); }
  finally { URL.revokeObjectURL(url); }
};

$("audio").onchange = e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const a = new Audio(), url = URL.createObjectURL(f), finish = () => URL.revokeObjectURL(url); say("");
  a.preload = "metadata";
  a.onloadedmetadata = () => {
    finish();
    if (a.duration > MAX_SECONDS && a.duration !== Infinity) return say("That track is over 20 minutes, which is the limit.");
    song = f; $("song").textContent = f.name; $("length").textContent = a.duration === Infinity ? "" : time(a.duration); refresh(); strike();
  };
  a.onerror = () => { finish(); note(`Audio not opened (${f.type || "unknown type"})`); say("That audio file couldn't be opened. Try another MP3."); };
  a.src = url;
};

document.querySelectorAll("[data-shape]").forEach(b => b.onclick = () => { shape = b.dataset.shape; refresh(); });

const busy = on => { document.body.classList.toggle("busy", on); $("cancel").hidden = !on; if (!on) { $("bar").style.transform = ""; $("golabel").textContent = "Make video"; } };
$("go").onclick = async () => {
  if (job || !img || !song) return;
  job = new AbortController(); say(""); busy(true);
  const bolts = setInterval(strike, 1200), began = performance.now(); let lock = null; phone?.awake(true);
  try { lock = await navigator.wakeLock?.request("screen"); } catch (e) { /* not needed to finish */ }
  try {
    const made = await makeVideo({ canvas: $("frame"), file: song, signal: job.signal, progress: (p, text) => { $("bar").style.transform = `scaleX(${p})`; $("golabel").textContent = `${text} ${Math.round(p * 100)}%`; } });
    result = new File([made.blob], `${song.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "-") || "zipdat"}.mp4`, { type: "video/mp4" });
    posterUrl = URL.createObjectURL(await new Promise(r => $("frame").toBlob(r, "image/jpeg", .9)));  // without a poster, Android shows a gray play symbol
    videoUrl = URL.createObjectURL(result); $("video").poster = posterUrl; $("video").src = videoUrl;
    $("info").textContent = `${result.name} · ${time(made.seconds)} · ${(result.size / 1048576).toFixed(1)} MB`;
    $("share").hidden = !phone && !navigator.canShare?.({ files: [result] });
    saved = false; $("save").disabled = false; $("save").firstChild.textContent = "Save to phone";
    $("make").hidden = true; $("done").hidden = false; scrollTo(0, 0); strike(); strike();
    note(`Made ${time(made.seconds)} video in ${((performance.now() - began) / 1000).toFixed(1)}s (${made.video}, ${made.audio})`);
  } catch (e) { if (e.name !== "AbortError") { note(`Video failed: ${e.message}`); say(e.message || "The video couldn't be made."); } }
  finally { clearInterval(bolts); lock?.release(); phone?.awake(false); job = null; busy(false); refresh(); }
};
$("cancel").onclick = () => job?.abort();
// Inside the Android app, saving and sharing go through the app itself (ZipdatAndroid); on the web the browser does it.
const phone = window.ZipdatAndroid || null; let saved = false;
$("apk").hidden = !!phone;
if (phone) { const c = phone.crash(); if (c) note(`App stopped last time: ${c}`); }
async function store() {
  if (saved) return;
  const check = text => { if (text) throw new Error(text); }, data = new Uint8Array(await result.arrayBuffer()), piece = 393216;
  check(phone.begin(result.name));
  for (let i = 0; i < data.length; i += piece) {
    let s = ""; const p = data.subarray(i, i + piece);
    for (let k = 0; k < p.length; k += 8192) s += String.fromCharCode(...p.subarray(k, k + 8192));
    check(phone.chunk(btoa(s))); if (i % (piece * 8) === 0) await new Promise(r => setTimeout(r));
  }
  check(phone.end()); saved = true; $("save").firstChild.textContent = "Saved to Movies/Zipdat";
}
$("save").onclick = async () => {
  if (!phone) { const a = document.createElement("a"); a.href = videoUrl; a.download = result.name; a.click(); return; }
  $("save").disabled = $("share").disabled = true;
  try { await store(); } catch (e) { note(`Save failed: ${e.message}`); say("The video couldn't be saved. Check that the phone has free space."); }
  $("save").disabled = saved; $("share").disabled = false;
};
$("share").onclick = async () => {
  if (phone) { await $("save").onclick(); if (saved) phone.share(); return; }
  try { await navigator.share({ files: [result] }); } catch (e) { if (e.name !== "AbortError") { note(`Share failed: ${e.message}`); say("Sharing didn't work. Save the video, then share it from your files."); } }
};
$("again").onclick = () => { $("video").removeAttribute("src"); $("video").load(); URL.revokeObjectURL(videoUrl); $("video").removeAttribute("poster"); URL.revokeObjectURL(posterUrl); result = null; $("done").hidden = true; $("make").hidden = false; say(""); };

addEventListener("beforeinstallprompt", e => { e.preventDefault(); prompt = e; $("install").hidden = false; });
$("install").onclick = async () => { $("install").hidden = true; await prompt?.prompt(); prompt = null; };
if (!phone && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(e => note(`Offline mode off: ${e.message}`));
refresh();
