import { analyzeExercise, simulateNextSet } from "./engine.js";
import { sampleWorkouts } from "./sample-data.js";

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

function renderResult(result, message = null) {
  const analysis = result?.analysis ?? result;
  const status = result?.status ?? analysis?.status ?? "insufficient";
  document.querySelector("#analysisState").textContent =
    `${mode === "live" ? "Live" : "Demo"} · ${stateLabels[status] ?? status}`;
  const comparable = analysis?.sessions?.length ?? 0;
  const workoutText = mode === "live" && Number.isFinite(result?.workoutCount)
    ? `${result.workoutCount} recent workout${result.workoutCount === 1 ? "" : "s"} read. `
    : "";
  const truncatedText = result?.truncated ? " Older workouts beyond the safety cap were not read." : "";
  document.querySelector("#dataBasis").textContent =
    `${workoutText}${comparable} comparable session${comparable === 1 ? "" : "s"} for this exercise.${truncatedText}`;
  const latestForMetrics = analysis?.sessions?.at(-1);
  document.querySelector("#metricSessions").textContent = String(comparable);
  document.querySelector("#metricTopSet").textContent = latestForMetrics ? `${latestForMetrics.topWeight} kg × ${latestForMetrics.topReps}` : "—";
  document.querySelector("#metricE1rm").textContent = latestForMetrics ? `${latestForMetrics.estimatedOneRepMax} kg` : "—";
  document.querySelector("#metricFalloff").textContent = latestForMetrics ? `${latestForMetrics.falloff}%` : "—";
  document.querySelector("#confidenceBasis").textContent = comparable >= 6
    ? "Based on at least six comparable sessions."
    : comparable >= 3
      ? "Based on three to five comparable sessions."
      : "Too little comparable data for a firm diagnosis.";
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
      wrap.title = `${session.date}: estimated 1RM ${session.estimatedOneRepMax} kg`;
      return wrap;
    }));
  }

  document.querySelector("#sessions").replaceChildren(...sessions.map((session) => {
    const row = element("div", undefined, "session");
    row.append(
      element("span", session.date),
      element("span", `${session.topWeight} kg x ${session.topReps}`),
      element("span", `${session.falloff}%`),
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
  modeBadge.textContent = connected ? "Viewing fictional demo" : "Demo data";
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
  const response = await fetch(`/api/analysis${query}`, { credentials: "same-origin" });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(payload?.message || "Hevy analysis could not be loaded.");
    error.code = payload?.error;
    throw error;
  }
  livePayload = payload;
  mode = "live";
  modeBadge.textContent = "Live Hevy data";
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
    const response = await fetch("/api/session", { credentials: "same-origin" });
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

exerciseSelect.addEventListener("change", async () => {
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
document.querySelector("#emptyDemo").addEventListener("click", () => {
  workouts = [];
  renderDemo();
  connectionStatus.textContent = connected
    ? `Viewing the fictional empty state. ${connectedUsername} remains connected.`
    : "Empty demo state. No diagnosis is invented from missing data.";
});
document.querySelector("#resetDemo").addEventListener("click", () => {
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
    const response = await fetch("/api/disconnect", {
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

initializeConnection();
