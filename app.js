import { analyzeExercise, simulateNextSet } from "./engine.js";
import { sampleWorkouts } from "./sample-data.js";

const exerciseSelect = document.querySelector("#exercise");
const connectionStatus = document.querySelector("#connectionStatus");
const connectLink = document.querySelector("#connectHevy");
const disconnectButton = document.querySelector("#disconnectHevy");
let mode = "demo";
let workouts = sampleWorkouts;
let livePayload = null;
let csrfToken = null;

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

function renderResult(result, message = null) {
  const analysis = result?.analysis ?? result;
  document.querySelector("#verdict").textContent = analysis?.verdict ?? "No diagnosis yet";
  document.querySelector("#decision").textContent = analysis?.decision ?? message ?? "Connect Hevy or use demo data.";
  document.querySelector("#confidence").textContent = analysis?.confidence ?? "Low";

  const evidence = document.querySelector("#evidence");
  const items = analysis?.evidence ?? [message ?? "No comparable evidence is available."];
  evidence.replaceChildren(...items.map((item) => element("li", item)));

  const sessions = (analysis?.sessions ?? []).slice(-6);
  const max = Math.max(...sessions.map((session) => session.estimatedOneRepMax), 1);
  const chart = document.querySelector("#chart");
  if (!sessions.length) {
    chart.replaceChildren(element("p", "No comparable sessions yet."));
  } else {
    chart.replaceChildren(...sessions.map((session) => {
      const wrap = element("div", undefined, "bar-wrap");
      const bar = element("div", undefined, "bar");
      bar.style.height = `${Math.max(12, (session.estimatedOneRepMax / max) * 120)}px`;
      wrap.append(
        element("strong", String(session.estimatedOneRepMax)),
        bar,
        element("span", session.date.slice(5)),
      );
      return wrap;
    }));
  }

  document.querySelector("#sessions").replaceChildren(...sessions.map((session) => {
    const row = element("div", undefined, "session");
    row.append(
      element("span", session.date),
      element("span", `${session.topWeight} kg x ${session.topReps}`),
      element("span", `falloff ${session.falloff}%`),
    );
    return row;
  }));

  const latest = analysis?.sessions?.at(-1);
  const addedWeight = Number(document.querySelector("#weight").value);
  const addedReps = Number(document.querySelector("#reps").value);
  document.querySelector("#weightOut").textContent = `${addedWeight} kg`;
  document.querySelector("#repsOut").textContent = `${addedReps} rep${Math.abs(addedReps) === 1 ? "" : "s"}`;
  if (latest) {
    const next = simulateNextSet(latest, addedWeight, addedReps);
    document.querySelector("#simulation").textContent =
      `${next.weight} kg x ${next.reps} estimates ${next.estimatedOneRepMax} kg, ${next.delta >= 0 ? "+" : ""}${next.delta} kg versus the latest top set.`;
  } else {
    document.querySelector("#simulation").textContent = "A comparable top set is needed before running a probe.";
  }
}

function renderDemo() {
  mode = "demo";
  livePayload = null;
  const items = demoExercises();
  if (!items.some((item) => item.id === exerciseSelect.value)) {
    setExerciseOptions(items, items[0]?.id);
  }
  renderResult(analyzeExercise(workouts, exerciseSelect.value));
}

async function loadLiveAnalysis(exerciseId = "") {
  const query = exerciseId ? `?exercise=${encodeURIComponent(exerciseId)}` : "";
  const response = await fetch(`/api/analysis${query}`, { credentials: "same-origin" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.message || "Hevy analysis could not be loaded.");
  livePayload = payload;
  mode = "live";
  setExerciseOptions(payload.exercises, payload.selectedExerciseId);
  renderResult(payload, payload.message);
  if (payload.truncated) {
    connectionStatus.textContent = `Connected as ${payload.username || "Hevy user"}. Showing the most recent ${payload.workoutCount} workouts.`;
  }
}

async function initializeConnection() {
  renderDemo();
  try {
    const response = await fetch("/api/session", { credentials: "same-origin" });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw new Error("demo");
    if (!payload.configured) {
      connectionStatus.textContent = "Demo mode. The live Hevy backend is not configured on this deployment yet.";
      return;
    }
    if (!payload.connected) {
      connectionStatus.textContent = "Demo mode. Connect Hevy to analyze your own read-only workout history.";
      connectLink.hidden = false;
      return;
    }
    csrfToken = payload.csrfToken;
    connectionStatus.textContent = `Connected as ${payload.username || "Hevy user"}. Loading your analysis…`;
    disconnectButton.hidden = false;
    await loadLiveAnalysis();
    if (!livePayload?.truncated) {
      connectionStatus.textContent = `Connected as ${payload.username || "Hevy user"}. Live read-only analysis.`;
    }
  } catch {
    connectionStatus.textContent = "Demo mode with fictional data. Live connection runs on the Worker deployment.";
  }
}

exerciseSelect.addEventListener("change", async () => {
  if (mode === "live") {
    try {
      await loadLiveAnalysis(exerciseSelect.value);
    } catch (error) {
      connectionStatus.textContent = error.message;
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
document.querySelector("#emptyDemo").addEventListener("click", () => {
  workouts = [];
  renderDemo();
  connectionStatus.textContent = "Empty demo state. No diagnosis is invented from missing data.";
});
document.querySelector("#resetDemo").addEventListener("click", () => {
  workouts = sampleWorkouts;
  renderDemo();
  connectionStatus.textContent = "Demo mode with fictional data.";
});
disconnectButton.addEventListener("click", async () => {
  disconnectButton.disabled = true;
  try {
    const response = await fetch("/api/disconnect", {
      method: "POST",
      credentials: "same-origin",
      headers: { "x-csrf-token": csrfToken ?? "" },
    });
    if (!response.ok) throw new Error("Disconnect failed. Try again.");
    csrfToken = null;
    disconnectButton.hidden = true;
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

initializeConnection();
