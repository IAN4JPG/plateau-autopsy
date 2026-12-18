import test from "node:test";
import assert from "node:assert/strict";
import { analyzeExercise, simulateNextSet } from "../engine.js";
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

test("simulates next set", () => {
  const latest = analyzeExercise(sampleWorkouts, "Bench Press").sessions.at(-1);
  const next = simulateNextSet(latest, 0, 1);
  assert.equal(next.weight, 85);
  assert.equal(next.reps, 6);
  assert.ok(next.delta > 0);
});
