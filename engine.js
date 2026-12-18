export const epley = (weight, reps) => weight * (1 + reps / 30);

const round = (value, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export function isComparableSet(set) {
  return set?.type !== "warmup" && Number(set?.weight_kg) > 0 && Number(set?.reps) > 0;
}

export function exerciseSessions(workouts, exerciseSelector) {
  return workouts
    .map((workout) => {
      const exercise = (workout.exercises ?? []).find(
        (item) => item.exercise_template_id === exerciseSelector || item.title === exerciseSelector,
      );
      if (!exercise) return null;
      const sets = (exercise.sets ?? [])
        .filter(isComparableSet)
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      if (!sets.length) return null;
      const top = sets.reduce((best, set) =>
        epley(set.weight_kg, set.reps) > epley(best.weight_kg, best.reps) ? set : best,
      );
      const first = sets[0];
      const last = sets[sets.length - 1];
      const volume = sets.reduce((sum, set) => sum + set.weight_kg * set.reps, 0);
      const firstEstimate = epley(first.weight_kg, first.reps);
  const lastEstimate = epley(last.weight_kg, last.reps);
  const falloff = firstEstimate === 0 ? 0 : ((firstEstimate - lastEstimate) / firstEstimate) * 100;
      return {
        date: String(workout.start_time ?? "").slice(0, 10),
        title: workout.title,
        exerciseTemplateId: exercise.exercise_template_id ?? null,
        exerciseName: exercise.title ?? "Exercise",
        sets,
        topWeight: top.weight_kg,
        topReps: top.reps,
        estimatedOneRepMax: round(epley(top.weight_kg, top.reps)),
        volume: Math.round(volume),
        falloff: round(falloff),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function analyzeExercise(workouts, exerciseSelector) {
  const sessions = exerciseSessions(workouts, exerciseSelector);
  const exerciseName = sessions.at(-1)?.exerciseName ?? exerciseSelector;
  if (sessions.length < 3) {
    return {
      exerciseName,
      exerciseTemplateId: sessions.at(-1)?.exerciseTemplateId ?? exerciseSelector,
      sessions,
      status: "insufficient",
      verdict: "Not enough evidence yet",
      decision: "Log three comparable sessions before changing the plan.",
      confidence: "Low",
      evidence: [
        `${sessions.length} comparable session${sessions.length === 1 ? "" : "s"} found.`,
        "Plateau Autopsy needs at least three sessions to separate a trend from one hard day.",
      ],
    };
  }

  const recent = sessions.slice(-4);
  const first = recent[0];
  const latest = recent[recent.length - 1];
  const e1rmChange = latest.estimatedOneRepMax - first.estimatedOneRepMax;
  const volumeChange = ((latest.volume - first.volume) / first.volume) * 100;
  const falloffChange = latest.falloff - first.falloff;
  const sameTopWeight = recent.every((session) => session.topWeight === latest.topWeight);
  const plateau = Math.abs(e1rmChange) <= 1.5 && sameTopWeight;

  let status = "progressing";
  let verdict = "Progress is still moving";
  let decision = `Keep ${latest.topWeight} kg and chase one more clean rep before adding load.`;
  if (plateau && falloffChange >= 7) {
    status = "fatigue-plateau";
    verdict = "The load is not stuck. Recovery inside the session is.";
    decision = `Keep ${latest.topWeight} kg for the top set, cut the final back-off set, and retest in seven days.`;
  } else if (plateau && volumeChange >= 8) {
    status = "volume-plateau";
    verdict = "More work, same top-end strength";
    decision = `Hold total volume and turn the first set into ${latest.topWeight + 2.5} kg for a low-rep probe.`;
  } else if (plateau) {
    status = "plateau";
    verdict = "A real plateau, not a bad day";
    decision = `Repeat ${latest.topWeight} kg once. If the top set does not improve, change the rep target before adding weight.`;
  }

  return {
    exerciseName,
    exerciseTemplateId: latest.exerciseTemplateId,
    sessions,
    recent,
    status,
    verdict,
    decision,
    confidence: sessions.length >= 6 ? "High" : "Medium",
    metrics: {
      e1rmChange: round(e1rmChange),
      volumeChange: round(volumeChange),
      falloffChange: round(falloffChange),
      latest,
    },
    evidence: [
      `Estimated 1RM moved ${round(e1rmChange)} kg across the last ${recent.length} comparable sessions.`,
      `Session volume changed ${round(volumeChange)} percent over the same window.`,
      `Estimated strength falloff from first to last set changed ${round(falloffChange)} percentage points.`,
      sameTopWeight
        ? `Top weight stayed at ${latest.topWeight} kg in every recent session.`
        : "Top weight changed, so this is not treated as a strict plateau.",
    ],
  };
}

export function simulateNextSet(session, addedWeight, addedReps) {
  const weight = session.topWeight + addedWeight;
  const reps = Math.max(1, session.topReps + addedReps);
  return {
    weight,
    reps,
    estimatedOneRepMax: round(epley(weight, reps)),
    delta: round(epley(weight, reps) - session.estimatedOneRepMax),
  };
}
