# Project development instructions

- This GitHub repository is the source of truth for Hill Drive Stick Shift Learner. Make all future game changes here, not in a separate hosted-site repository.
- Work from the latest `main` commit. Keep game source and assets in `docs/`, which GitHub Pages serves directly from `main`.
- This is a zero-dependency static web app. Prefer local assets and browser-native APIs; preserve mobile touch support, offline functionality, and the existing localStorage statistics unless the user asks otherwise.
- When changing published game files, bump the shared revision in the versioned CSS/JS URLs in `docs/index.html` and their matching precache URLs and cache name in `docs/sw.js`. Preserve the localStorage keys and statistics.
- Before committing, run `node --test tests/*.test.cjs`, and where practical, test the game in a local browser using `python3 -m http.server 8000 --directory docs`.
- Commit updates to this repository and verify the GitHub Pages deployment, rather than deploying to a separate platform.
