# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

This is a **zero-dependency, no-build-step** browser extension (Manifest V3) for Chrome/Edge that translates web pages using AI APIs. It has no `package.json`, no bundler, no test runner. All JS files are plain ES modules loaded directly by the browser.

## Installing for development

Open `chrome://extensions/` (or `edge://extensions/`), enable Developer mode, then "Load unpacked" → select the project root. After making changes, click the reload icon on the extension card (the content script requires a full page refresh to pick up changes).

## No build step

There is no build pipeline. The extension runs directly from source. `generate-icons.js` is a one-off Node script to generate icon PNGs — not part of a build chain.

## Architecture

### Component responsibilities and message flow

```
Popup (popup/popup.*)
  │  chrome.runtime.sendMessage
  ▼
Background Service Worker (background/background.js)  ◄── imports lib/translators.js
  │  chrome.tabs.sendMessage
  ▼
Content Script (content/content.js + content.css)
```

**Background (`background/background.js`)** — the central hub:
- Message router: dispatches `translate`, `translateBatch`, `getSettings`, `saveSettings`, `getLanguages`, `getEngineInfo`.
- Settings persistence: reads/writes `chrome.storage.sync` with deep-merge for `apiKeys` and `modelSelections` keys.
- Keyboard shortcut handler: `Alt+T` toggles translation, `Alt+B` toggles bilingual/immersion mode. Sends `startTranslation` / `restorePage` / `changeMode` messages to the active tab's content script.
- Engine metadata: `getAllEngines()` defines available engines, their models, default models, and pricing. **Must stay in sync with `lib/translators.js`**.

**Content Script (`content/content.js`)** — injected at `document_end` on all URLs:
- Text collection: `TreeWalker`-based `collectTextNodes()` traverses DOM, skips excluded tags (`SCRIPT`, `STYLE`, `CODE`, `PRE`, inputs, hidden elements, etc.), skips already-translated nodes (tracked via `WeakSet`), deduplicates by parent element.
- Batching: splits collected nodes into batches of 25, sends 3 concurrent batches at a time via `chrome.runtime.sendMessage({ type: 'translateBatch' })` to background.
- Translation application: two modes — `bilingual` (inserts translation alongside original in a styled `<span>`) and `immersion` (replaces `node.textContent`, stores original in `data-ai-original` attribute).
- Restore: queries all `[data-ai-translated]` elements, restores text from `data-ai-original`, removes injected elements.
- Floating toolbar: draggable, minimizable fixed-position toolbar with translate/mode-toggle/restore/settings buttons.
- Inline selection popup: debounced 500ms, translates selected text on `mouseup`, shows popup near selection.
- In-page shortcuts: `Alt+Shift+T` (translate), `Alt+Shift+R` (restore).

**Translators (`lib/translators.js`)** — engine adapter pattern:
- Each engine object implements `buildRequest(text, targetLang, sourceLang, model, apiKey)` → `{ url, headers, body }` and `parseResponse(data)` → `string`.
- `translateText()`: single text → builds request → fetch → parse → return string.
- `translateBatch()`: merges texts with `[N]` prefix + separator, sends one combined request, splits result. On failure, **falls back to individual `translateText()` calls** so partial failures don't lose all results.
- Engine-specific API shapes: DeepSeek/OpenAI use `choices[0].message.content`, Claude uses `content[0].text` with `x-api-key` header, Gemini uses `candidates[0].content.parts[0].text` with API key in URL query string.

### Settings shape

Stored in `chrome.storage.sync` under key `"settings"`, merged with `DEFAULT_SETTINGS` on read:

```js
{
  engine: 'deepseek',
  targetLang: 'zh-CN',
  sourceLang: 'auto',
  mode: 'immersion',        // 'bilingual' | 'immersion'
  enabled: true,
  apiKeys: { deepseek: 'sk-...', openai: 'sk-...', ... },
  modelSelections: { deepseek: 'deepseek-v4-flash', ... },
  bilingualStyle: 'below',  // 'below' | 'side'
  fontSize: '14px',
  translationColor: '#2563eb'
}
```

Deep-merge is used only for `apiKeys` and `modelSelections` — other keys are replaced wholesale.

## Key constraints

- **Content script runs in an IIFE** — variables don't leak to the page. The background worker uses ES module scope.
- **`chrome.runtime.onMessage` must return `true`** synchronously for async `sendResponse` — both background and content script do this.
- **Content script messaging**: background/popup use `chrome.tabs.sendMessage(tabId, ...)` to reach the content script. The content script uses `chrome.runtime.sendMessage(...)` to reach the background.
- **Manifest V3 `"type": "module"`** on the service worker enables static `import` of `lib/translators.js`.
- **`web_accessible_resources`** exposes `icons/*` and `lib/*`.
- **Host permissions** are locked to the four API domains — adding a new engine requires updating `host_permissions` in `manifest.json`.
- **`chrome.storage.sync`** has per-key size limits (~8KB). Large API responses or history should use `chrome.storage.local` instead.

## Adding a new translation engine

1. Add an entry to `TRANSLATORS` in `lib/translators.js` with `buildRequest()` and `parseResponse()`.
2. Add the engine metadata to `getAllEngines()` in `background/background.js`.
3. Add the API host to `host_permissions` in `manifest.json`.
4. Add the engine's API key URL and pricing to the options page info box in `options/options.html`.

## i18n

The extension uses Chrome's `__MSG_*__` i18n system with `_locales/zh_CN/messages.json` as the default locale. Currently only Chinese locale exists. Extension name, description, and shortcut descriptions in `manifest.json` use i18n keys.
