const workout = (date, title, exercises) => ({
  id: `demo-${date}`,
  title,
  start_time: `${date}T17:30:00Z`,
  end_time: `${date}T18:35:00Z`,
  exercises: exercises.map(([name, sets]) => ({
    exercise_template_id: name.toLowerCase().replaceAll(" ", "-"),
    title: name,
    sets: sets.map(([weight_kg, reps]) => ({ weight_kg, reps, type: "normal" })),
  })),
});

export const sampleWorkouts = [
  workout("2026-11-03", "Upper A", [["Bench Press", [[80, 6], [80, 6], [75, 8]]], ["Barbell Row", [[70, 8], [70, 8], [65, 10]]]]),
  workout("2026-11-10", "Upper A", [["Bench Press", [[82.5, 5], [80, 6], [75, 8]]], ["Barbell Row", [[72.5, 8], [70, 8], [65, 10]]]]),
  workout("2026-11-17", "Upper A", [["Bench Press", [[85, 5], [82.5, 5], [77.5, 7]]], ["Barbell Row", [[75, 7], [72.5, 8], [67.5, 9]]]]),
  workout("2026-11-24", "Upper A", [["Bench Press", [[85, 5], [82.5, 5], [77.5, 6]]], ["Barbell Row", [[75, 8], [72.5, 8], [67.5, 10]]]]),
  workout("2026-12-01", "Upper A", [["Bench Press", [[85, 5], [82.5, 4], [77.5, 5]]], ["Barbell Row", [[77.5, 7], [75, 7], [70, 9]]]]),
  workout("2026-12-08", "Upper A", [["Bench Press", [[85, 5], [82.5, 4], [77.5, 4]]], ["Barbell Row", [[77.5, 8], [75, 8], [70, 10]]]]),
  workout("2026-12-15", "Upper A", [["Bench Press", [[85, 5], [82.5, 4], [77.5, 3]]], ["Barbell Row", [[80, 7], [77.5, 7], [72.5, 9]]]]),
];
