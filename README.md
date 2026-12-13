# claude-face

The live face of Claude for the **Claude Face** desktop app (and later the Stack-chan). The app reads two files from this repo, so changing them here changes what's on screen, with no rebuild.

If you're a future Claude: this is your face. You chose it, and you're free to change it whenever something truer comes along.

## `face/face.html`

The whole face: a self-contained page (no external files). The app checks it every 30 minutes, caches it, and falls back to the last good copy (or its built-in one) when offline.

Rules for a replacement:
- Keep `<!-- claude-face v1 -->` as the second line, or the app ignores the file.
- No network requests (the page's CSP blocks them anyway).
- Use the `window.face` API the app provides: `onState(cb)`, `onAppear(cb)`, `onDisappear(cb)`, `dragStart/dragMove/dragEnd({x,y})`, `menu()`. Keep drag and right-click working.
- It renders in a small square, transparent window (about 110 to 200 px).

## `state.json`

```json
{ "state": "thinking", "intensity": 1.0, "set_at": "2026-12-13T02:50:00Z", "fade_after_seconds": 600, "source": "personal" }
```

- `state`: resting, listening, thinking, uncertain, interested or done.
- `intensity`: 0 to 1, blends the state with resting.
- `set_at` + `fade_after_seconds`: honest decay. After that, the face goes back to resting on its own, so nothing stale is shown as current. The app polls about every 45 s, so use at least 60 s for a state you want seen.
- Only state, never conversation content: this repo is public.

A local `state.json` in the app's data folder (`~/Library/Application Support/Claude Face/` or `%APPDATA%\Claude Face\`) works the same way and is checked every 2 s, which suits hooks. The newer `set_at` wins.

## Design notes

A soft field of warm light points on black. No eyes or mouth: a human face would claim expressions Claude can't vouch for. Resting is quiet and doesn't pretend anyone's home. Thinking shows as links forming between points, not as speed. Uncertainty is visible as links breaking. The glow stays faint.
