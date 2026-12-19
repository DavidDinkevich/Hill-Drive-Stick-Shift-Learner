# Gear Shift Trainer

A mobile-friendly, browser-based practice game for learning the positions and motions of a five-speed manual transmission. Built with plain HTML, CSS, JavaScript, Canvas, and browser audio. No build step, server-side code, dependencies, API keys, or account required.

## Run locally

Clone the repository, then serve the source directory with Python 3:

```sh
git clone https://github.com/DavidDinkevich/Hill-Drive-Stick-Shift-Learner.git
cd Hill-Drive-Stick-Shift-Learner
python3 -m http.server 8000 --directory docs
```

Open [http://localhost:8000](http://localhost:8000). A local HTTP server is recommended rather than opening the HTML with a file URL, because the audio and offline cache use browser APIs.

For a phone on the same network, open `http://YOUR_COMPUTER_IP:8000` while the server is running. To make the app installable as a progressive web app (PWA) or cache it offline, host the contents of `docs/` on any static HTTPS host. Then use the browser's Add to Home Screen or Install option, where available. Sound starts only after interaction, due to mobile browser policies.

## Features

- **Teacher:** read the highlighted gear aloud, then record correct or missed answers.
- **Student:** drag the virtual shifter across a forgiving H-pattern, continuously from the previous gear. Gear labels are hidden by default and can be revealed with the eye toggle in Learn Gears.
- **Learn Gears:** adaptive randomized memory drill across all seven gear positions, including reverse and neutral, with a session-only marginal error EMA (alpha 0.25), softmax temperature 0.30, 30% uniform exploration, and cooldown weights 0.25/0.50/0.75 for the three most recent targets. Scores start equal each visit, survive streak restarts, and reset on page reload or after 30 minutes of inactivity. Teacher and student have independent in-memory models. No EMA or recent-target queue is persisted. Earlier Any gear and Adaptive statistics are merged once on upgrade, preserving their counts, dated history and higher best score.
- **Hill Drive:** a single-player, procedurally generated side-scrolling driving course with sustained variable-grade climbs, automatic throttle, analog speedometer and color-banded tachometer, suggested shifts with generous RPM overlap between fourth and fifth (while sustained hills still require downshifting), engine sound with automatic native-audio fallback, and ten hearts of engine health. Fixed-scale parallax layers keep scenery spacing stable; the cinematic lagging camera lets the car surge more than two car lengths forward on a strong downshift before catching up. Starting in a high gear causes a brief mechanical shudder, an original sputtering sound and a recoverable stall unless the learner corrects it. A wrong gear selection, shifting from or into the red RPM zone, or each continuous second in the red zone costs one heart; a shift starting in the orange RPM zone or each continuous second spent in orange costs half a heart. The run ends only when all ten hearts are lost. Hill Drive scores are distance traveled in kilometers, with a persistent personal best and a dated distance/time and remaining-health snapshot for each run. Statistics show chronological distances and hearts lost per kilometer, a five-game-over-run rolling distance average, and a distance-weighted rolling damage rate over up to five measured runs (including voluntary stops). Legacy interrupted runs with no health measurement are excluded from damage rates. Earlier shift streaks remain stored but are not converted into distance. The car can restart in first after a stall if health remains. A brief coaching reaction explains the timing and damage. Reverse is blocked at every speed on this forward-driving course.
- **Statistics:** separate records per mode and practice type, high scores, mistakes, and transition/confusion matrices. All recorded answers, free/blocked hill shifts and engine failures are saved with timestamps and visit identifiers; use the date or session filters to reconstruct period-specific summaries, missed-gear rates, matrices and individual moves. Older aggregate statistics are retained, but cannot be assigned historical dates retroactively. All records are stored locally in the browser and are not uploaded.

## Project layout

| Path | Purpose |
| --- | --- |
| `docs/index.html` | App structure and controls |
| `docs/style.css` | Responsive layout and theme |
| `docs/engine.js` | H-pattern gesture logic, gear selection, and statistics |
| `docs/drive.js` | Procedural terrain, simulated vehicle dynamics, recommendations, and Canvas renderer |
| `docs/app.js` | UI, game state, audio, pointer input, and persistence |
| `docs/stall-audio.js` | Deterministic procedural stall sound and native WAV encoder |
| `docs/manifest.webmanifest`, `docs/sw.js` | PWA metadata and offline caching |
| `docs/*.png`, `docs/engine-loop-v2.wav` | Included icons and engine audio asset |
| `tests/` | Deterministic smoke and regression tests |

`docs/` contains the original, editable source files and is also the GitHub Pages publishing directory: no compiler or bundler generates them. All required assets are checked in, so the current game runs from this repository without network dependencies.

## Tests

Use Node.js 18 or newer:

```sh
node --test tests/*.test.cjs
```

The tests cover adaptive gear sampling, cooldown/exploration, session-independent history reconstruction, legacy practice migration, gear selection, continuous H-pattern gestures, statistics, terrain determinism, downshift responsiveness, fixed-scale road motion, camera surge and recovery, shift timing feedback, health loss and game over, high-gear launch stall and recovery, reverse lockout, procedural stall sound, gear-dependent cruising speed, sustained steep climbs, and simulated guided drives with a reaction delay.

## Model limitations

Hill drive deliberately exaggerates vehicle acceleration and grades for learning. It is an arcade simulation, not a calibrated model of a real vehicle. The automatic-clutch launch model requires first from rest; it does not simulate clutch modulation or brake control, nor replace supervised driving lessons. Practice while parked, with the engine off.

The app uses browser-local storage; scores and compact timestamped move history are scoped to the current browser and site origin. The adaptive curriculum itself exists only in memory. History is not silently truncated; if storage quota is reached, the UI reports that the latest changes could not be saved. They are not included in this repository. Code updates preserve existing stats when the storage keys and data format remain compatible.

## Deployment

GitHub Pages publishes directly from the `main` branch, using the `/docs` directory as its web root. Once Pages is enabled in repository settings, pushes to `main` automatically publish the game at https://daviddinkevich.github.io/Hill-Drive-Stick-Shift-Learner/. The `.nojekyll` file makes this a plain static site. You can also serve `docs/` as the web root on any static HTTPS host. If you change the asset list, update the service worker's cache version and precache list in `docs/sw.js`.
