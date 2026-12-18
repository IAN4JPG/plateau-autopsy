import { analyzeExercise, simulateNextSet } from "./engine.js";
import { sampleWorkouts } from "./sample-data.js";

let workouts = sampleWorkouts;
const exerciseSelect = document.querySelector("#exercise");
const exercises = [...new Set(sampleWorkouts.flatMap((workout) => workout.exercises.map((exercise) => exercise.title)))];
exerciseSelect.innerHTML = exercises.map((name) => `<option>${name}</option>`).join("");

function render() {
  const result = analyzeExercise(workouts, exerciseSelect.value);
  document.querySelector("#verdict").textContent = result.verdict;
  document.querySelector("#decision").textContent = result.decision;
  document.querySelector("#confidence").textContent = result.confidence;
  document.querySelector("#evidence").innerHTML = result.evidence.map((item) => `<li>${item}</li>`).join("");

  const sessions = result.sessions.slice(-6);
  const max = Math.max(...sessions.map((session) => session.estimatedOneRepMax), 1);
  document.querySelector("#chart").innerHTML = sessions.length
    ? sessions.map((session) => `<div class="bar-wrap"><strong>${session.estimatedOneRepMax}</strong><div class="bar" style="height:${Math.max(12, (session.estimatedOneRepMax / max) * 120)}px"></div><span>${session.date.slice(5)}</span></div>`).join("")
    : "<p>No comparable sessions yet.</p>";
  document.querySelector("#sessions").innerHTML = sessions.map((session) =>
    `<div class="session"><span>${session.date}</span><span>${session.topWeight} kg x ${session.topReps}</span><span>falloff ${session.falloff}%</span></div>`,
  ).join("");

  const latest = result.sessions.at(-1);
  const addedWeight = Number(document.querySelector("#weight").value);
  const addedReps = Number(document.querySelector("#reps").value);
  document.querySelector("#weightOut").textContent = `${addedWeight} kg`;
  document.querySelector("#repsOut").textContent = `${addedReps} rep${Math.abs(addedReps) === 1 ? "" : "s"}`;
  document.querySelector("#simulation").textContent = latest
    ? (() => {
        const next = simulateNextSet(latest, addedWeight, addedReps);
        return `${next.weight} kg x ${next.reps} estimates ${next.estimatedOneRepMax} kg, ${next.delta >= 0 ? "+" : ""}${next.delta} kg versus the latest top set.`;
      })()
    : "Connect Hevy or restore demo data to run a probe.";
}

exerciseSelect.addEventListener("change", render);
document.querySelector("#weight").addEventListener("input", render);
document.querySelector("#reps").addEventListener("input", render);
document.querySelector("#emptyDemo").addEventListener("click", () => { workouts = []; render(); });
document.querySelector("#resetDemo").addEventListener("click", () => { workouts = sampleWorkouts; render(); });
render();
