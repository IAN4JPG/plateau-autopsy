# Plateau Autopsy design brief

Design read: a contest product for lifters and Hevy judges, with the language of a competition platform crossed with a forensic case file, leaning toward original plate and attempt-card data visualization rather than a fitness dashboard.

## Concept: The Dead Lift File

The lift is the body. The bar is the evidence. Each session is an attempt card. The interface opens the file, shows the loaded bar, lets the judge scrub session by session, exposes set-by-set falloff, then writes the next attempt.

This is not a metaphor pasted over cards. Plate denominations and colors encode the actual load. The scrubber moves through real comparable sessions. Set incisions encode reps and estimated strength. The probe is written as the next attempt.

## Audience and five-second job

A judge or lifter must see, without scrolling on desktop:

1. Which lift stopped moving, at what load and reps.
2. The verdict and confidence.
3. The next-session decision.
4. How to connect Hevy or inspect the fictional demo.

## Visual theme

Competition platform, chalk dust, calibrated plates, attempt cards, examiner stamps. Cool chalk ground, ink, plate blue, plate red, plate yellow, plate green used only where denomination or status gives it meaning. No lime neon, no gradient, no glass, no generic dark dashboard, no cream serif broadsheet, no bento grid.

## Tokens

- Chalk: #eef1f3
- Paper white: #fbfcfc
- Ink: #111820
- Steel: #657482
- Plate blue: #174ea6
- Plate red: #c8102e
- Plate yellow: #f2c200
- Plate green: #007a4d
- Hairline: #c9d2d9

Plate colors are data, not decoration: 25 kg red, 20 kg blue, 15 kg yellow, 10 kg green, 5 kg white, smaller plates steel.

## Typography

Barlow Condensed for case headlines, attempt numbers, and plate numerals. Barlow for interface and evidence. Tabular numerals for every measurement. Sentence case for controls. Uppercase only on physical artifacts such as stamps and plate markings, never as an eyebrow above every section.

## Layout

Asymmetric editorial platform. First viewport pairs the case statement with a cropped giant plate face and a verdict stamp. A black connection strip carries status and the single Hevy action. The dissection bench follows: session scrubber, loaded sleeve, set incisions. Findings read as an examiner report. The probe is an attempt card.

## Interaction

Scrubbing sessions changes the loaded sleeve, set incisions, specimen facts, and comparison against the latest session. Session attempt cards are buttons with the same state. Keyboard users get a native range control. Motion only confirms scrub and state changes, respects reduced motion, and animates transform or opacity.

## States

Demo is labeled fictional. Live empty shows an unloaded bar and the exact evidence needed, not a blank panel. Sparse, unsupported, declined, reconnect, truncated, and disconnect states keep the same case-file language and give the next action.

## Conflicts resolved

- Huashu asks for three directions and excludes production web apps. This project already has a rejected direction, a live backend, and a user order to fix it, so its screenshot polish loop and anti-template rules are used without stopping for three new directions.
- The design-brief skill has a closed token vocabulary that would force generic palettes and Inter. Its eight-dimension structure is used; subject-specific plate tokens override its defaults.
- Frontend UI suggests Tailwind, Radix, bento, and glass. The existing vanilla Worker app stays dependency-light; its token, fluid type, focus, semantic HTML, and reduced-motion rules are used instead.
- Taste skill prefers self-hosted fonts. Barlow is free and loaded with swap for this contest build; replacing it with self-hosted files is a later performance task, recorded honestly.
