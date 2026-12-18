import { analyzeExercise, isComparableSet } from "../engine.js";

function unsupportedReason(exercise) {
  const sets = exercise.sets ?? [];
  if (!sets.length) return "No sets were logged.";
  if (sets.some((set) => Number(set.duration_seconds) > 0)) return "Duration-based sets are not diagnosed yet.";
  if (sets.some((set) => Number(set.distance_meters) > 0)) return "Distance-based sets are not diagnosed yet.";
  if (sets.every((set) => !(Number(set.weight_kg) > 0))) return "No external load was logged.";
  if (sets.every((set) => !(Number(set.reps) > 0))) return "No repetitions were logged.";
  return "No comparable weighted repetition sets were found.";
}

export function exerciseCatalog(workouts) {
  const byTemplate = new Map();
  for (const workout of workouts) {
    const comparableInWorkout = new Set();
    for (const exercise of workout.exercises ?? []) {
      const id = exercise.exercise_template_id || exercise.title;
      if (!id) continue;
      const current = byTemplate.get(id) ?? {
        id,
        title: exercise.title || "Exercise",
        appearances: 0,
        comparableSessions: 0,
        latestDate: "",
        unsupportedReason: null,
      };
      current.appearances += 1;
      if ((exercise.sets ?? []).some(isComparableSet)) comparableInWorkout.add(id);
      current.title = exercise.title || current.title;
      const date = String(workout.start_time ?? "").slice(0, 10);
      if (date >= current.latestDate) {
        current.latestDate = date;
        current.unsupportedReason = (exercise.sets ?? []).some(isComparableSet)
          ? null
          : unsupportedReason(exercise);
      }
      byTemplate.set(id, current);
    }
    for (const id of comparableInWorkout) byTemplate.get(id).comparableSessions += 1;
  }
  for (const item of byTemplate.values()) {
    item.supported = item.comparableSessions > 0;
    if (item.supported) item.unsupportedReason = null;
  }
  return [...byTemplate.values()].sort((a, b) =>
    Number(b.supported) - Number(a.supported)
    || b.comparableSessions - a.comparableSessions
    || b.latestDate.localeCompare(a.latestDate)
    || a.title.localeCompare(b.title),
  );
}

function publicSession(session) {
  return {
    date: session.date,
    exerciseTemplateId: session.exerciseTemplateId,
    exerciseName: session.exerciseName,
    topWeight: session.topWeight,
    topReps: session.topReps,
    estimatedOneRepMax: session.estimatedOneRepMax,
    volume: session.volume,
    falloff: session.falloff,
    setCount: session.sets.length,
  };
}

export function buildAnalysis(workouts, requestedExerciseId, pagination = {}) {
  const exercises = exerciseCatalog(workouts);
  const selected = exercises.find((item) => item.id === requestedExerciseId)
    ?? exercises.find((item) => item.supported)
    ?? exercises[0]
    ?? null;
  if (!selected) {
    return {
      status: "empty",
      exercises,
      selectedExerciseId: null,
      analysis: null,
      workoutCount: workouts.length,
      truncated: Boolean(pagination.truncated),
      message: "No workouts were returned by Hevy yet.",
    };
  }
  if (!selected.supported) {
    return {
      status: "unsupported",
      exercises,
      selectedExerciseId: selected.id,
      analysis: null,
      workoutCount: workouts.length,
      truncated: Boolean(pagination.truncated),
      message: selected.unsupportedReason,
    };
  }
  const analysis = analyzeExercise(workouts, selected.id);
  return {
    status: analysis.status,
    exercises,
    selectedExerciseId: selected.id,
    analysis: {
      ...analysis,
      sessions: analysis.sessions.map(publicSession),
      recent: analysis.recent?.map(publicSession),
      metrics: analysis.metrics
        ? { ...analysis.metrics, latest: publicSession(analysis.metrics.latest) }
        : undefined,
    },
    workoutCount: workouts.length,
    truncated: Boolean(pagination.truncated),
    message: analysis.status === "insufficient"
      ? "More comparable sessions are needed before a diagnosis is defensible."
      : null,
  };
}
