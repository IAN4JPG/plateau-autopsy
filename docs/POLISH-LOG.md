# Polish log

## Round 1
Screenshots: redesign-v2/round1-desktop.png, round1-mobile.png, round1-full.png
Three most damaging flaws:
1. Hero type was so tall the verdict, decision, and action fell below the first viewport.
2. The plate face was cropped through its markings and the unit collided with the brand text.
3. Mobile headline overflowed on MOVEMENT and the masthead brand wrapped.
Fixes: compressed the case statement to load, lift, duration; reduced display scale; capped hero height; repositioned and shrank the plate; tightened mobile type and brand.

## Round 2
Screenshots: redesign-v2/round2-desktop.png, round2-mobile.png, round2-full.png
Three most damaging flaws:
1. Plate unit collided with plate brand text and case facts sat at the viewport edge.
2. Mobile masthead overflowed and the primary evidence action remained below the fold.
3. Hidden connection buttons were overridden by button display styling, and the loaded sleeve looked lost in empty space.
Fixes: moved plate marking, compressed hero rhythm, hid secondary mobile nav link, enforced hidden state, centered sleeve on a platform ground with a longer bar.

## Round 3: Chrome mobile user screenshots, 18 December 2026

User screenshots at 09.35 WIB exposed real mobile collisions: the plate face cropped through its markings, case facts sat on top of the plate, specimen metrics wrapped units awkwardly, set-incision labels were covered by bars, examiner codes split across lines, the loaded sleeve clipped, and section headings made the scroll rhythm heavy.

Fixes: fluid type with clamp, explicit 680px, 430px, and 360px mobile layouts, a compact plate summary grid with facts beside rather than over the plate, two-column specimen facts with the comparison on its own row, minmax(0, 1fr) tracks for incisions, nowrap examiner codes, container-scaled sleeve plates, smaller section headings, and a shorter case statement badge. Verified at 320, 360, 390, 412, 430, 768, and 1440px plus a 390px full page in screenshots/mobile-responsive-v3.

Motion added with the same evidence language: case lines enter in sequence, the plate rolls in, the verdict stamp presses once when status changes, sections reveal in and out through IntersectionObserver, attempt cards lift when selected, sleeve plates slide into place during scrubbing, set incisions cut in sequence, metrics tick when values change, and next-attempt plates reload as sliders move. Motion uses transform and opacity, and reduced-motion users receive the static layout.
