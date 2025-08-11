import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import mitt from "mitt";

dayjs.extend(relativeTime);

// Simple state and events
const bus = mitt();

const els = {
  voiceSelect: document.getElementById("voiceSelect"),
  rate: document.getElementById("rate"),
  rateVal: document.getElementById("rateVal"),
  pitch: document.getElementById("pitch"),
  pitchVal: document.getElementById("pitchVal"),
  soundList: document.getElementById("soundList"),
  search: document.getElementById("search"),
  clearSearch: document.getElementById("clearSearch"),
  sortSelect: document.getElementById("sortSelect"),
  onlyPractice: document.getElementById("onlyPractice"),
  currentLabel: document.getElementById("currentLabel"),
  currentLevel: document.getElementById("currentLevel"),
  examplesWrap: document.getElementById("examplesWrap"),
  speakSound: document.getElementById("speakSound"),
  speakExample: document.getElementById("speakExample"),
  holdRecord: document.getElementById("holdRecord"),
  recState: document.getElementById("recState"),
  recognizedText: document.getElementById("recognizedText"),
  markCorrect: document.getElementById("markCorrect"),
  markWrong: document.getElementById("markWrong"),
  skip: document.getElementById("skip"),
  addToPractice: document.getElementById("addToPractice"),
  streakVal: document.getElementById("streakVal"),
  correctVal: document.getElementById("correctVal"),
  attemptsVal: document.getElementById("attemptsVal"),
  accuracyVal: document.getElementById("accuracyVal"),
  lastReviewedVal: document.getElementById("lastReviewedVal"),
  queueWrap: document.getElementById("queueWrap"),
  autoSession: document.getElementById("autoSession"),
  statusLine: document.getElementById("statusLine")
};

const STORAGE_KEY = "word-sounds-progress.v1";
const PRACTICE_KEY = "word-sounds-practice.v1";
const SETTINGS_KEY = "word-sounds-settings.v1";

let data = [];
let progress = loadProgress();
let practiceSet = loadPracticeSet();
let settings = loadSettings();

let voices = [];
let current = null;
let currentExampleIdx = 0;
let sessionQueue = [];

function loadProgress() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
}
function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}
function loadPracticeSet() {
  try { return new Set(JSON.parse(localStorage.getItem(PRACTICE_KEY)) || []); }
  catch { return new Set(); }
}
function savePracticeSet() {
  localStorage.setItem(PRACTICE_KEY, JSON.stringify(Array.from(practiceSet)));
}
function loadSettings() {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || { rate: 1, pitch: 1, voiceURI: null };
  } catch {
    return { rate: 1, pitch: 1, voiceURI: null };
  }
}
function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

function levelFor(p) {
  if (!p) return 0;
  const acc = p.attempts ? p.correct / p.attempts : 0;
  if (p.streak >= 5 && acc >= 0.9) return 3;
  if (p.streak >= 3 && acc >= 0.8) return 2;
  if (p.streak >= 1 && acc >= 0.6) return 1;
  return 0;
}
function accuracy(p) {
  if (!p || !p.attempts) return 0;
  return Math.round((p.correct / p.attempts) * 100);
}
function badgeClassFromLevel(l) {
  return l >= 3 ? "ok" : l === 0 ? "bad" : "";
}

// Fetch sounds
async function initData() {
  const res = await fetch("sounds.json");
  data = await res.json();
  data.forEach(s => {
    if (!progress[s.id]) {
      progress[s.id] = { attempts: 0, correct: 0, streak: 0, lastReviewed: null };
    }
  });
  saveProgress();
  renderList();
  els.statusLine.textContent = "Ready";
}

// Render sound list
function renderList() {
  const term = (els.search.value || "").trim().toLowerCase();
  const onlyP = els.onlyPractice.checked;

  const items = data.filter(s => {
    if (onlyP && !practiceSet.has(s.id)) return false;
    if (!term) return true;
    return s.label.toLowerCase().includes(term) ||
      (s.examples || []).some(w => w.toLowerCase().includes(term));
  });

  const mode = els.sortSelect.value;
  items.sort((a,b) => {
    if (mode === "alpha") return a.label.localeCompare(b.label);
    if (mode === "progress") {
      const la = levelFor(progress[a.id]), lb = levelFor(progress[b.id]);
      if (la !== lb) return la - lb;
      return accuracy(progress[a.id]) - accuracy(progress[b.id]);
    }
    if (mode === "recent") {
      const ta = progress[a.id]?.lastReviewed || "";
      const tb = progress[b.id]?.lastReviewed || "";
      return (ta || "").localeCompare(tb || "");
    }
    return 0;
  });

  els.soundList.innerHTML = "";
  items.forEach(s => {
    const p = progress[s.id] || {};
    const li = document.createElement("li");
    li.className = "sound-item";
    li.innerHTML = `
      <div>
        <div class="sound-title">${s.label}</div>
        <div class="muted" style="font-size:12px; color:#94a3b8">${(s.examples||[]).slice(0,3).join(", ")}</div>
      </div>
      <div style="display:flex; gap:6px; align-items:center">
        <span class="badge ${badgeClassFromLevel(levelFor(p))}">Lvl ${levelFor(p)}</span>
        <span class="badge gray">${accuracy(p)}%</span>
      </div>
    `;
    li.addEventListener("click", () => selectSound(s.id));
    els.soundList.appendChild(li);
  });

  renderQueue();
}

function renderQueue() {
  els.queueWrap.innerHTML = "";
  Array.from(practiceSet).forEach(id => {
    const s = data.find(x => x.id === id);
    if (!s) return;
    const el = document.createElement("button");
    el.className = "queue-pill";
    el.textContent = s.label;
    el.title = "Practice now";
    el.addEventListener("click", () => selectSound(id));
    els.queueWrap.appendChild(el);
  });
}

// Select sound
function selectSound(id) {
  const s = data.find(x => x.id === id);
  current = s;
  currentExampleIdx = 0;
  updatePracticeCard();
}

function updatePracticeCard() {
  const s = current;
  const enabled = !!s;
  [
    "speakSound","speakExample","holdRecord","markCorrect","markWrong","skip","addToPractice"
  ].forEach(k => els[k].disabled = !enabled);

  if (!s) {
    els.currentLabel.textContent = "Select a sound to begin";
    els.examplesWrap.innerHTML = "";
    return;
  }

  const p = progress[s.id] || {};
  els.currentLabel.textContent = s.label + (s.note ? ` — ${s.note}` : "");
  els.currentLevel.textContent = `Lvl ${levelFor(p)}`;
  els.examplesWrap.innerHTML = "";
  (s.examples || []).forEach((w, idx) => {
    const b = document.createElement("button");
    b.className = "example-pill";
    b.textContent = w;
    b.addEventListener("click", () => {
      currentExampleIdx = idx;
      speak(w);
    });
    if (idx === currentExampleIdx) {
      b.style.borderColor = "rgba(96,165,250,.6)";
    }
    els.examplesWrap.appendChild(b);
  });

  els.streakVal.textContent = p.streak || 0;
  els.correctVal.textContent = p.correct || 0;
  els.attemptsVal.textContent = p.attempts || 0;
  els.accuracyVal.textContent = `${accuracy(p)}%`;
  els.lastReviewedVal.textContent = p.lastReviewed ? dayjs(p.lastReviewed).fromNow() : "—";

  els.addToPractice.textContent = practiceSet.has(s.id) ? "Remove from practice list" : "Add to practice list";
  els.recState.textContent = recAvailable() ? "Hold the button and speak" : "Speech recognition not available";
  els.recognizedText.textContent = "";
}

// TTS
function loadVoices() {
  voices = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith("en"));
  els.voiceSelect.innerHTML = voices.map(v => {
    const sel = settings.voiceURI && v.voiceURI === settings.voiceURI ? "selected" : "";
    return `<option value="${v.voiceURI}" ${sel}>${v.name} (${v.lang})</option>`;
  }).join("");
  // Default select first if none
  if (!settings.voiceURI && voices[0]) {
    settings.voiceURI = voices[0].voiceURI;
    saveSettings();
  }
}
function getSelectedVoice() {
  return voices.find(v => v.voiceURI === settings.voiceURI) || null;
}
function speak(text) {
  if (!text) return;
  const utter = new SpeechSynthesisUtterance(text);
  const voice = getSelectedVoice();
  if (voice) utter.voice = voice;
  utter.rate = settings.rate || 1;
  utter.pitch = settings.pitch || 1;
  speechSynthesis.cancel();
  speechSynthesis.speak(utter);
}

// Speech recognition
let recognition = null;
let recPressTimer = null;

function recAvailable() {
  return "webkitSpeechRecognition" in window || "SpeechRecognition" in window;
}
function ensureRecognizer() {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) return null;
  if (!recognition) {
    recognition = new Ctor();
    recognition.lang = (getSelectedVoice()?.lang) || "en-US";
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.onstart = () => {
      els.recState.textContent = "Listening...";
      els.recognizedText.textContent = "";
    };
    recognition.onerror = (e) => {
      els.recState.textContent = `Recognition error: ${e.error}`;
    };
    recognition.onresult = (e) => {
      const transcripts = [];
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        for (let j = 0; j < r.length; j++) transcripts.push(r[j].transcript);
      }
      els.recognizedText.textContent = transcripts[0] || "";
    };
    recognition.onend = () => {
      els.recState.textContent = "Stopped";
    };
  }
  return recognition;
}

// Progress update
function recordAttempt(id, wasCorrect) {
  const p = progress[id] || { attempts: 0, correct: 0, streak: 0, lastReviewed: null };
  p.attempts += 1;
  if (wasCorrect) {
    p.correct += 1;
    p.streak += 1;
  } else {
    p.streak = 0;
  }
  p.lastReviewed = new Date().toISOString();
  progress[id] = p;
  saveProgress();
  updatePracticeCard();
  renderList();
}

// Match helper — does recognized text include example word roughly?
function matches(recognized, example) {
  if (!recognized || !example) return false;
  const a = recognized.toLowerCase().replace(/[^a-z']/g, " ").split(/\s+/).filter(Boolean);
  const target = example.toLowerCase();
  // Exact token match or contains close variant
  return a.includes(target) || a.join(" ").includes(target);
}

// Session builder
function buildSession(n = 10) {
  // pick from practiceSet primarily; if insufficient, fill with weakest
  const chosen = [];
  const ids = Array.from(practiceSet);
  while (chosen.length < n && ids.length) {
    const idx = Math.floor(Math.random() * ids.length);
    chosen.push(ids.splice(idx,1)[0]);
  }
  if (chosen.length < n) {
    const remaining = data.slice()
      .sort((a,b) => levelFor(progress[a.id]) - levelFor(progress[b.id]))
      .map(s => s.id)
      .filter(id => !chosen.includes(id));
    while (chosen.length < n && remaining.length) {
      chosen.push(remaining.shift());
    }
  }
  sessionQueue = chosen;
  if (sessionQueue.length) selectSound(sessionQueue[0]);
}

// Events wiring
function wire() {
  // TTS settings
  els.rate.addEventListener("input", () => {
    settings.rate = parseFloat(els.rate.value);
    els.rateVal.textContent = settings.rate.toFixed(2);
    saveSettings();
  });
  els.pitch.addEventListener("input", () => {
    settings.pitch = parseFloat(els.pitch.value);
    els.pitchVal.textContent = settings.pitch.toFixed(2);
    saveSettings();
  });
  els.voiceSelect.addEventListener("change", () => {
    settings.voiceURI = els.voiceSelect.value;
    saveSettings();
    if (recognition) {
      recognition.lang = (getSelectedVoice()?.lang) || "en-US";
    }
  });

  // List and filters
  els.search.addEventListener("input", renderList);
  els.clearSearch.addEventListener("click", () => { els.search.value = ""; renderList(); });
  els.sortSelect.addEventListener("change", renderList);
  els.onlyPractice.addEventListener("change", renderList);

  // Speaking
  els.speakSound.addEventListener("click", () => {
    if (!current) return;
    speak(current.label);
  });
  els.speakExample.addEventListener("click", () => {
    if (!current) return;
    const word = (current.examples || [current.label])[currentExampleIdx] || current.label;
    speak(word);
  });

  // Recording via press-and-hold
  if (recAvailable()) {
    els.holdRecord.addEventListener("mousedown", startHold);
    els.holdRecord.addEventListener("touchstart", startHold, {passive:true});
    window.addEventListener("mouseup", endHold);
    window.addEventListener("touchend", endHold);
  } else {
    els.holdRecord.disabled = true;
  }

  // Manual marking
  els.markCorrect.addEventListener("click", () => { if (current) recordAttempt(current.id, true); nextInSession(); });
  els.markWrong.addEventListener("click", () => { if (current) recordAttempt(current.id, false); });
  els.skip.addEventListener("click", nextInSession);

  // Practice list
  els.addToPractice.addEventListener("click", () => {
    if (!current) return;
    if (practiceSet.has(current.id)) practiceSet.delete(current.id);
    else practiceSet.add(current.id);
    savePracticeSet();
    updatePracticeCard();
    renderList();
  });

  els.autoSession.addEventListener("click", () => {
    buildSession(10);
  });

  // Voice loading lifecycle
  if ("speechSynthesis" in window) {
    window.speechSynthesis.onvoiceschanged = () => {
      loadVoices();
      // Reset dropdown to current setting
      const idx = voices.findIndex(v => v.voiceURI === settings.voiceURI);
      if (idx >= 0) els.voiceSelect.selectedIndex = idx;
    };
    loadVoices();
  }
}

function startHold(e) {
  e.preventDefault();
  const rec = ensureRecognizer();
  if (!rec) return;
  try { rec.stop(); } catch {}
  rec.start();
  els.recState.textContent = "Listening...";
}
function endHold() {
  if (!recognition) return;
  try { recognition.stop(); } catch {}
  els.recState.textContent = "Processing...";
  // after short delay, auto-evaluate
  setTimeout(() => {
    const said = els.recognizedText.textContent;
    const target = (current?.examples || [current?.label])[currentExampleIdx] || current?.label;
    if (said && target && matches(said, target)) {
      recordAttempt(current.id, true);
      els.recState.textContent = "Matched ✔";
      nextInSession();
    } else {
      recordAttempt(current.id, false);
      els.recState.textContent = "Didn't match. Try again.";
    }
  }, 300);
}

function nextInSession() {
  if (!sessionQueue.length) return;
  // move current to end and advance
  const idx = sessionQueue.indexOf(current?.id);
  if (idx === 0) sessionQueue.shift();
  if (sessionQueue.length) selectSound(sessionQueue[0]);
}

// Initialize UI with settings
function applySettingsToUI() {
  els.rate.value = settings.rate;
  els.rateVal.textContent = settings.rate.toFixed(2);
  els.pitch.value = settings.pitch;
  els.pitchVal.textContent = settings.pitch.toFixed(2);
}

(async function main(){
  applySettingsToUI();
  wire();
  await initData();
})();