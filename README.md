# Gear Shift Trainer

A mobile-friendly, browser-based practice game for learning the positions and motions of a five-speed manual transmission. Built with plain HTML, CSS, JavaScript, Canvas, and browser audio. No build step, server-side code, dependencies, API keys, or account required.

## Run locally

Clone the repository, then serve the source directory with Python 3:

```sh
git clone https://github.com/DavidDinkevich/Hill-Drive-Stick-Shift-Learner.git
cd Hill-Drive-Stick-Shift-Learner
python3 -m http.server 8000 --directory dist
```

Open [http://localhost:8000](http://localhost:8000). A local HTTP server is recommended rather than opening the HTML with a file URL, because the audio and offline cache use browser APIs.

For a phone on the same network, open `http://YOUR_COMPUTER_IP:8000` while the server is running. To make the app installable as a progressive web app (PWA) or cache it offline, host the contents of `dist/` on any static HTTPS host. Then use the browser's Add to Home Screen or Install option, where available. Sound starts only after interaction, due to mobile browser policies.

## Features

- **Teacher:** read the highlighted gear aloud, then record correct or missed answers.
- **Student:** drag the virtual shifter across a forgiving H-pattern, continuously from the previous gear. The requested gear is shown in text, but the gear positions aren't labeled.
- **Any gear:** randomized memory drill across all seven gear positions, including reverse and neutral.
- **Hill drive:** a procedurally generated side-scrolling driving course with automatic throttle, RPM, suggested shifts, engine sound, and forgiving stall/over-rev recovery periods. Reverse is not used on this forward-driving course.
- **Statistics:** separate records per mode and practice type, high scores, mistakes, and transition/confusion matrices. All records are stored locally in the browser and are not uploaded.

## Project layout

| Path | Purpose |
| --- | --- |
| `dist/index.html` | App structure and controls |
| `dist/style.css` | Responsive layout and theme |
| `dist/engine.js` | H-pattern gesture logic, gear selection, and statistics |
| `dist/drive.js` | Procedural terrain, simulated vehicle dynamics, recommendations, and Canvas renderer |
| `dist/app.js` | UI, game state, audio, pointer input, and persistence |
| `dist/manifest.webmanifest`, `dist/sw.js` | PWA metadata and offline caching |
| `dist/*.png`, `dist/engine-loop-v2.wav` | Included icons and engine audio asset |
| `tests/` | Deterministic smoke and regression tests |

Despite its name, `dist/` contains the original, editable source files: no compiler or bundler generates them. All required assets are checked in, so the current game runs from this repository without network dependencies.

## Tests

Use Node.js 18 or newer:

```sh
node --test tests/*.test.cjs
```

The tests cover gear selection, continuous H-pattern gestures, statistics, terrain determinism, downshift responsiveness, and simulated guided drives with a reaction delay.

## Model limitations

Hill drive deliberately exaggerates vehicle acceleration and grades for learning. It is an arcade simulation, not a calibrated model of a real vehicle. It does not simulate clutch or brake control, nor replace supervised driving lessons. Practice while parked, with the engine off.

The app uses browser-local storage; scores are scoped to the current browser and site origin. They are not included in this repository.

## Deployment

Serve `dist/` as the web root on a static host. No platform-specific hosting configuration is necessary. If you change the asset list, update the service worker's cache version and precache list in `dist/sw.js`.
