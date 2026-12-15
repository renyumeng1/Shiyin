# musicdown Windows Desktop UI (Tauri 2 Frontend)

React 19 + TypeScript + Vite frontend implementing `docs/desktop-contract.md` (verified against core commit `58d78fb`) for the Windows Rust + Tauri 2 desktop client.

## Scripts

```powershell
npm install
npm run dev       # Vite dev server at http://127.0.0.1:1420
npm run test      # Vitest + React Testing Library suite
npm run build     # Type-check and build production bundle to dist/
```

## Tauri 2 & Core (`58d78fb`) Integration Points

- Backend core crate path: `desktop/core` (Python worker: `python -m desktop.worker`)
- In `src-tauri/tauri.conf.json`:
  - `build.devUrl`: `http://127.0.0.1:1420`
  - `build.frontendDist`: `../desktop-ui/dist` (adjust relative depth if `src-tauri` is nested under `desktop/`)
- Real Tauri runtime automatically binds `@tauri-apps/api/core` `invoke` & `Channel` when `window.__TAURI_INTERNALS__` is present.
- Contract guarantees covered in UI & tests:
  - Commands: `session_get`, `logout`, `login_start`, `login_poll`, `login_verify`, `login_cancel`, `favorites_page`, `search`, `collection_page`, `destination_choose`, `download_start`, `download_list`, `download_watch`
  - Empty-MID (`mid: ""`) records: preserved in original order & total count, uncheckable, skipped by `全选`, never sent to `download_start`
  - Retry semantics:
    - Pagination failure resends exact original `cursor`
    - Retryable `download_start` submission failure reuses the exact original `requestId`
    - Retrying failed tasks submits ONLY failed songs with a brand-new `requestId` while preserving original batch results
