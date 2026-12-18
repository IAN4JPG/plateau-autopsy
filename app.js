import { analyzeExercise, simulateNextSet } from "./engine.js?v=25770ca1ea76";
import { sampleWorkouts } from "./sample-data.js?v=0c550bd79496";

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const exerciseSelect = document.querySelector("#exercise");
const connectionStatus = document.querySelector("#connectionStatus");
const connectLink = document.querySelector("#connectHevy");
const disconnectButton = document.querySelector("#disconnectHevy");
const liveModeButton = document.querySelector("#liveMode");
const modeBadge = document.querySelector("#modeBadge");
let mode = "demo";
let connected = false;
let connectedUsername = null;
let workouts = sampleWorkouts;
let livePayload = null;
let csrfToken = null;
let selectedSessionIndex = null;
let lastResult = null;
let lastStatus = null;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setExerciseOptions(items, selectedId) {
  exerciseSelect.replaceChildren(...items.map((item) => {
    const option = element("option", item.supported === false ? `${item.title} (unsupported)` : item.title);
    option.value = item.id;
    option.selected = item.id === selectedId;
    return option;
  }));
}

function demoExercises() {
  const byId = new Map();
  for (const workout of sampleWorkouts) {
    for (const exercise of workout.exercises) {
      byId.set(exercise.exercise_template_id, {
        id: exercise.exercise_template_id,
        title: exercise.title,
        supported: true,
      });
    }
  }
  return [...byId.values()];
}

const stateLabels = {
  empty: "Empty account",
  insufficient: "Sparse data",
  unsupported: "Unsupported exercise",
  progressing: "Progressing",
  plateau: "Strength plateau",
  "volume-plateau": "Volume plateau",
  "fatigue-plateau": "Fatigue plateau",
};

const plateSpec = [
  [25, "#c8102e", 76, 218], [20, "#174ea6", 70, 218], [15, "#f2c200", 62, 198],
  [10, "#007a4d", 54, 176], [5, "#f4f6f7", 42, 138], [2.5, "#657482", 34, 108], [1.25, "#9aa7b1", 28, 84],
];
function plateLoad(weight) {
  let side = Math.max(0, (Number(weight) - 20) / 2);
  const plates = [];
  for (const [denom, color, width, height] of plateSpec) {
    while (side + 0.001 >= denom) { plates.push({ denom, color, width, height }); side -= denom; }
  }
  return plates;
}
function renderSleeve(container, weight, compact = false) {
  container.replaceChildren();
  if (!weight) { container.append(element("p", "Bar unloaded", "sleeve-empty")); return []; }
  const plates = plateLoad(weight);
  container.append(element("span", undefined, "sleeve-bar"));
  plates.forEach((plate, plateIndex) => {
    const node = element("span", String(plate.denom), "sleeve-plate");
    node.style.background = plate.color;
    node.style.color = plate.denom === 15 || plate.denom === 5 ? "#111820" : "#fff";
    node.style.setProperty("--plate-w", `${compact ? Math.max(28, plate.width * .72) : plate.width}px`);
    node.style.setProperty("--plate-h", `${compact ? Math.max(62, plate.height * .48) : plate.height}px`);
    node.style.setProperty("--plate-index", String(plateIndex));
    container.append(node);
  });
  container.append(element("span", undefined, "sleeve-collar"));
  return plates;
}
const numberWords = ["Zero","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve"];
function renderResult(result, message = null) {
  lastResult = result;
  const analysis = result?.analysis ?? result;
  const status = result?.status ?? analysis?.status ?? "insufficient";
  const sessions = analysis?.sessions ?? [];
  if (selectedSessionIndex === null || selectedSessionIndex >= sessions.length) selectedSessionIndex = Math.max(0, sessions.length - 1);
  const selected = sessions[selectedSessionIndex];
  const latest = sessions.at(-1);
  document.querySelector("#analysisState").textContent = stateLabels[status] ?? status;
  const stamp = document.querySelector("#caseStamp");
  stamp.textContent = stateLabels[status] ?? status;
  if (status !== lastStatus) {
    stamp.classList.remove("stamp-press");
    void stamp.offsetWidth;
    stamp.classList.add("stamp-press");
    lastStatus = status;
  }
  if (latest) {
    document.querySelector("#caseLoad").textContent = `${latest.topWeight} kg × ${latest.topReps}.`;
    document.querySelector("#caseReps").textContent = analysis.exerciseName;
    const recent = sessions.slice(-4);
    const weeks = Math.max(1, Math.round((new Date(latest.date) - new Date(recent[0].date)) / 604800000));
    document.querySelector("#caseWeeks").textContent = status === "progressing" ? "Still moving." : `${numberWords[weeks] ?? weeks} weeks. No movement.`;
    document.querySelector("#plateWeight").textContent = String(latest.topWeight);
  } else {
    document.querySelector("#caseLoad").textContent = "No lift.";
    document.querySelector("#caseReps").textContent = "Empty table.";
    document.querySelector("#caseWeeks").textContent = "Evidence first.";
    document.querySelector("#plateWeight").textContent = "0";
  }
  const comparable = sessions.length;
  const workoutText = mode === "live" && Number.isFinite(result?.workoutCount) ? `${result.workoutCount} recent workout${result.workoutCount === 1 ? "" : "s"} read. ` : "";
  const truncatedText = result?.truncated ? " Older workouts beyond the safety cap were not read." : "";
  document.querySelector("#dataBasis").textContent = `${workoutText}${comparable} comparable session${comparable === 1 ? "" : "s"} for ${analysis?.exerciseName ?? "this lift"}.${truncatedText}`;
  document.querySelector("#metricSessions").textContent = String(comparable);
  document.querySelector("#metricTopSet").textContent = selected ? `${selected.topWeight} kg × ${selected.topReps}` : "—";
  document.querySelector("#metricE1rm").textContent = latest ? `${latest.estimatedOneRepMax} kg` : "—";
  document.querySelector("#metricFalloff").textContent = latest ? `${latest.falloff}%` : "—";
  document.querySelector("#confidenceBasis").textContent = comparable >= 6 ? "Six or more comparable sessions support this reading." : comparable >= 3 ? "Three to five comparable sessions support this reading." : "Too little comparable data for a firm diagnosis.";
  document.querySelector("#verdict").textContent = analysis?.verdict ?? "No diagnosis yet";
  document.querySelector("#decision").textContent = analysis?.decision ?? message ?? "Connect Hevy or inspect the fictional case.";
  document.querySelector("#confidence").textContent = analysis?.confidence ?? "Low";
  const evidence = document.querySelector("#evidence");
  const items = analysis?.evidence ?? [message ?? "No comparable evidence is available."];
  evidence.replaceChildren(...items.map((item) => element("li", item)));

  const cards = document.querySelector("#attemptCards");
  if (!sessions.length) {
    cards.replaceChildren(element("p", "No attempt cards yet. Log comparable weighted sessions in Hevy, then reopen the file.", "empty-incision"));
  } else {
    cards.replaceChildren(...sessions.map((session, index) => {
      const card = element("button", undefined, "attempt-card");
      card.type = "button";
      card.setAttribute("aria-pressed", String(index === selectedSessionIndex));
      card.setAttribute("aria-label", `Inspect session ${session.date}, top set ${session.topWeight} kilograms for ${session.topReps} reps`);
      const dot = element("i"); dot.style.background = index === sessions.length - 1 ? "#c8102e" : "#174ea6";
      card.append(element("small", session.date), element("strong", `${session.topWeight} × ${session.topReps}`), element("span", `e1RM ${session.estimatedOneRepMax} kg`), dot);
      card.addEventListener("click", () => { selectedSessionIndex = index; renderResult(lastResult, message); });
      return card;
    }));
  }
  const scrub = document.querySelector("#sessionScrub");
  scrub.max = String(Math.max(0, sessions.length - 1));
  scrub.value = String(selectedSessionIndex);
  scrub.disabled = sessions.length < 2;
  document.querySelector("#scrubLabel").textContent = selected ? `${selected.date} · session ${selectedSessionIndex + 1} of ${sessions.length}` : "No sessions";

  const sleeve = document.querySelector("#sleeve");
  const plates = renderSleeve(sleeve, selected?.topWeight);
  sleeve.setAttribute("aria-label", selected ? `20 kilogram bar plus ${plates.map((p) => p.denom).join(", ")} kilogram plates on each side` : "Unloaded bar, no comparable session selected");
  document.querySelector("#specimenMeta").textContent = selected ? `${selected.date} · ${selected.exerciseName}` : "No comparable session selected.";
  document.querySelector("#plateRecipe").textContent = selected ? `20 kg bar + ${plates.length ? plates.map((p) => p.denom).join(" + ") : "no plates"} kg each side = ${selected.topWeight} kg` : "The bar stays unloaded until evidence arrives.";
  document.querySelector("#specimenVolume").textContent = selected ? `${selected.volume.toLocaleString("en-US")} kg` : "—";
  document.querySelector("#specimenDelta").textContent = selected && latest ? `${selected.estimatedOneRepMax - latest.estimatedOneRepMax >= 0 ? "+" : ""}${Math.round((selected.estimatedOneRepMax - latest.estimatedOneRepMax) * 10) / 10} kg e1RM` : "—";

  const incisions = document.querySelector("#setIncisions");
  if (!selected) {
    incisions.replaceChildren(element("p", "Three comparable sessions are the minimum before Plateau Autopsy separates a plateau from one hard day.", "empty-incision"));
  } else {
    const maxReps = Math.max(...selected.sets.map((set) => set.reps), 1);
    incisions.replaceChildren(...selected.sets.map((set, index) => {
      const row = element("div", undefined, "incision");
      const track = element("div", undefined, "incision-track");
      const fill = element("div", undefined, "incision-fill");
      fill.style.width = `${Math.max(12, (set.reps / maxReps) * 100)}%`;
      row.style.setProperty("--incision-index", String(index));
      track.append(fill);
      const estimate = Math.round(set.weight_kg * (1 + set.reps / 30) * 10) / 10;
      row.append(element("b", `${set.weight_kg}×${set.reps}`), track, element("span", `${estimate} kg`));
      row.title = `Set ${index + 1}: ${set.weight_kg} kg for ${set.reps} reps`;
      return row;
    }));
  }

  const addedWeight = Number(document.querySelector("#weight").value);
  const addedReps = Number(document.querySelector("#reps").value);
  document.querySelector("#weightOut").textContent = `${addedWeight} kg`;
  document.querySelector("#repsOut").textContent = `${addedReps} rep${Math.abs(addedReps) === 1 ? "" : "s"}`;
  if (latest) {
    const next = simulateNextSet(latest, addedWeight, addedReps);
    document.querySelector("#probeAttempt").textContent = `${next.weight} × ${next.reps}`;
    renderSleeve(document.querySelector("#probePlates"), next.weight, true);
    document.querySelector("#simulation").textContent = `${next.weight} kg for ${next.reps} reps estimates ${next.estimatedOneRepMax} kg, ${next.delta >= 0 ? "+" : ""}${next.delta} kg against the latest top set. That is the smallest result worth calling progress.`;
  } else {
    document.querySelector("#probeAttempt").textContent = "— × —";
    renderSleeve(document.querySelector("#probePlates"), 0, true);
    document.querySelector("#simulation").textContent = "A comparable top set is needed before writing the next attempt.";
  }

  document.querySelectorAll(".specimen-facts dd, .case-facts dd, #probeAttempt").forEach((node) => {
    node.classList.remove("value-tick");
    void node.offsetWidth;
    node.classList.add("value-tick");
  });
}

function setupMotion() {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  if (reduceMotion.matches || !("IntersectionObserver" in window)) return;
  document.body.classList.add("motion-ready");
  const sections = document.querySelectorAll(".connection, .bench, .findings, .probe");
  sections.forEach((section, index) => {
    section.classList.add("reveal-section");
    section.style.setProperty("--reveal-delay", `${Math.min(index, 2) * 45}ms`);
  });
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.classList.toggle("is-visible", entry.isIntersecting);
    }
  }, { threshold: .08, rootMargin: "-4% 0px -8% 0px" });
  sections.forEach((section) => observer.observe(section));
}

function renderDemo() {
  mode = "demo";
  modeBadge.textContent = connected ? "Viewing fictional case" : "Fictional demo";
  liveModeButton.hidden = !connected;
  livePayload = null;
  const items = demoExercises();
  if (!items.some((item) => item.id === exerciseSelect.value)) {
    setExerciseOptions(items, items[0]?.id);
  }
  renderResult(analyzeExercise(workouts, exerciseSelect.value));
}

async function loadLiveAnalysis(exerciseId = "") {
  const query = exerciseId ? `?exercise=${encodeURIComponent(exerciseId)}` : "";
  const response = await fetchWithTimeout(`/api/analysis${query}`, { credentials: "same-origin" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || "Hevy analysis could not be loaded.");
    error.code = payload?.error;
    throw error;
  }
  livePayload = payload;
  mode = "live";
  modeBadge.textContent = "Live Hevy case";
  liveModeButton.hidden = true;
  setExerciseOptions(payload.exercises, payload.selectedExerciseId);
  renderResult(payload, payload.message);
  if (payload.truncated) {
    connectionStatus.textContent = `Connected as ${payload.username || "Hevy user"}. Showing the most recent ${payload.workoutCount} workouts.`;
  }
}

async function initializeConnection() {
  renderDemo();
  const connectionParam = new URLSearchParams(location.search).get("connection");
  if (connectionParam === "declined") {
    connectionStatus.textContent = "Hevy connection declined. Demo mode remains available and no account was connected.";
  }
  try {
    const response = await fetchWithTimeout("/api/session", { credentials: "same-origin" });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new Error("demo");
    if (!payload.configured) {
      connectionStatus.textContent = "Demo mode. The live Hevy backend is not configured on this deployment yet.";
      return;
    }
    if (!payload.connected) {
      if (connectionParam !== "declined") {
        connectionStatus.textContent = "Demo mode. Connect Hevy to analyze your own read-only workout history.";
      }
      connectLink.hidden = false;
      return;
    }
    connected = true;
    connectedUsername = payload.username || "Hevy user";
    csrfToken = payload.csrfToken;
    connectionStatus.textContent = `Connected as ${payload.username || "Hevy user"}. Loading your analysis…`;
    disconnectButton.hidden = false;
    await loadLiveAnalysis();
    if (!livePayload?.truncated) {
      connectionStatus.textContent = `Connected as ${connectedUsername}. Live read-only analysis.`;
    }
  } catch (error) {
    if (error?.code === "hevy_reconnect_required") {
      connected = false;
      connectedUsername = null;
      csrfToken = null;
      disconnectButton.hidden = true;
      connectLink.textContent = "Reconnect Hevy";
      connectLink.hidden = false;
      renderDemo();
      connectionStatus.textContent = "Hevy access was revoked or expired. Stored connection data was deleted. Reconnect to analyze again.";
    } else if (!connected) {
      connectionStatus.textContent = "Demo mode with fictional data. Live connection runs on the Worker deployment.";
    } else {
      connectionStatus.textContent = error.message || "Live analysis could not be loaded. Demo data is still available.";
      renderDemo();
    }
  }
}

exerciseSelect.addEventListener("change", async () => { selectedSessionIndex = null;
  if (mode === "live") {
    try {
      await loadLiveAnalysis(exerciseSelect.value);
    } catch (error) {
      if (error?.code === "hevy_reconnect_required") {
        connected = false;
        connectedUsername = null;
        csrfToken = null;
        disconnectButton.hidden = true;
        connectLink.textContent = "Reconnect Hevy";
        connectLink.hidden = false;
        renderDemo();
        connectionStatus.textContent = "Hevy access was revoked or expired. Stored connection data was deleted. Reconnect to analyze again.";
      } else {
        connectionStatus.textContent = error.message;
      }
    }
  } else {
    renderDemo();
  }
});
document.querySelector("#weight").addEventListener("input", () => {
  if (mode === "live" && livePayload) renderResult(livePayload, livePayload.message);
  else renderDemo();
});
document.querySelector("#reps").addEventListener("input", () => {
  if (mode === "live" && livePayload) renderResult(livePayload, livePayload.message);
  else renderDemo();
});
document.querySelector("#emptyDemo").addEventListener("click", () => { selectedSessionIndex = null; document.querySelector("#emptyDemo").setAttribute("aria-pressed","true"); document.querySelector("#resetDemo").setAttribute("aria-pressed","false");
  workouts = [];
  renderDemo();
  connectionStatus.textContent = connected
    ? `Viewing the fictional empty state. ${connectedUsername} remains connected.`
    : "Empty demo state. No diagnosis is invented from missing data.";
});
document.querySelector("#resetDemo").addEventListener("click", () => { selectedSessionIndex = null; document.querySelector("#resetDemo").setAttribute("aria-pressed","true"); document.querySelector("#emptyDemo").setAttribute("aria-pressed","false");
  workouts = sampleWorkouts;
  renderDemo();
  connectionStatus.textContent = connected
    ? `Viewing fictional demo data. ${connectedUsername} remains connected.`
    : "Demo mode with fictional data.";
});
liveModeButton.addEventListener("click", async () => {
  liveModeButton.disabled = true;
  try {
    await loadLiveAnalysis();
    connectionStatus.textContent = livePayload?.truncated
      ? `Connected as ${connectedUsername}. Showing the most recent ${livePayload.workoutCount} workouts.`
      : `Connected as ${connectedUsername}. Live read-only analysis.`;
  } catch (error) {
    connectionStatus.textContent = error.message || "Live analysis could not be loaded.";
  } finally {
    liveModeButton.disabled = false;
  }
});
disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  try {
    const response = await fetchWithTimeout("/api/disconnect", {
      method: "POST",
      credentials: "same-origin",
      headers: { "x-csrf-token": csrfToken ?? "" },
    });
    if (!response.ok) throw new Error("Disconnect failed. Try again.");
    csrfToken = null;
    connected = false;
    connectedUsername = null;
    disconnectButton.hidden = true;
    connectLink.textContent = "Connect Hevy";
    connectLink.hidden = false;
    workouts = sampleWorkouts;
    renderDemo();
    connectionStatus.textContent = "Disconnected. Stored tokens and connection data were deleted.";
  } catch (error) {
    connectionStatus.textContent = error.message;
  } finally {
    disconnectButton.disabled = false;
  }
});

setupMotion();
initializeConnection();

document.querySelector("#sessionScrub").addEventListener("input", (event) => { selectedSessionIndex = Number(event.target.value); if (lastResult) renderResult(lastResult); });
