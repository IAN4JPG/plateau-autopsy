import test from "node:test";
import assert from "node:assert/strict";
import { analyzeExercise, exerciseSessions, simulateNextSet } from "../engine.js";
import { sampleWorkouts } from "../sample-data.js";

test("detects fatigue plateau in demo bench press", () => {
  const result = analyzeExercise(sampleWorkouts, "Bench Press");
  assert.equal(result.status, "fatigue-plateau");
  assert.equal(result.confidence, "High");
  assert.match(result.decision, /cut the final back-off set/);
});

test("empty data fails honestly", () => {
  const result = analyzeExercise([], "Bench Press");
  assert.equal(result.status, "insufficient");
  assert.equal(result.confidence, "Low");
});

test("groups by template id and excludes warmup sets", () => {
  const workouts = [{
    start_time: "2026-12-01T10:00:00Z",
    exercises: [{
      exercise_template_id: "bench-template",
      title: "Bench Press (Barbell)",
      sets: [
        { index: 0, type: "warmup", weight_kg: 40, reps: 12 },
        { index: 1, type: "normal", weight_kg: 80, reps: 5 },
        { index: 2, type: "normal", weight_kg: 80, reps: 4 },
      ],
    }],
  }];
  const [session] = exerciseSessions(workouts, "bench-template");
  assert.equal(session.topWeight, 80);
  assert.equal(session.falloff, 2.9);
  assert.equal(session.sets.length, 2);
});

test("simulates next set", () => {
  const latest = analyzeExercise(sampleWorkouts, "Bench Press").sessions.at(-1);
  const next = simulateNextSet(latest, 0, 1);
  assert.equal(next.weight, 85);
  assert.equal(next.reps, 6);
  assert.ok(next.delta > 0);
});
