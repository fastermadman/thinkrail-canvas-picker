# thinkrail-canvas-picker

A ThinkRail extension for multi-viewport preview canvas with a token-aware DOM picker for localhost dev servers.

## Features

- **Multi-viewport preview**: Side-by-side iframes for Mobile (375×812), Desktop (1280×900), and optional A4 Print (794×1123)
- **Token-aware DOM picker**: "Pick element" toggle activates cross-frame element inspection via `postMessage`
- **Design token detection**: Automatically matches computed styles to CSS custom properties (`--*`) from `:root`
- **Agent-ready output**: Formats picked element data into a token-aware instruction for the agent chat
- **Framework-agnostic**: Works with React, Preact, Svelte, Vue, vanilla JS, and any other framework

## Installation

### From local folder (development)

1. **Build the extension:**
   ```bash
   cd thinkrail-canvas-picker
   npm install
   npm run build
   ```

2. **Install in ThinkRail:**
   - Open ThinkRail → **Settings → Extensions**
   - Click **Add extension** → **Install from a link…**
   - Paste the absolute path to this folder (e.g., `/Users/you/thinkrail-canvas-picker`)
   - Choose **All my projects** (or current project)
   - Click **Install**

3. **Verify:** The extension appears in the **Installed** tab with its switch ON.

### From npm (when published)

```bash
# In ThinkRail: Settings → Extensions → Add extension → paste:
npm:thinkrail-canvas-picker
```

## Usage

1. **Start your dev server** (e.g., `npm run dev` on `http://localhost:4321` or `http://localhost:5173`)

2. **Open the canvas picker:**
   - In any chat, ask the agent: *"Open canvas preview for localhost:4321"*
   - Or invoke the `canvas_picker` tool directly

3. **Configure viewports:**
   - The URL field defaults to `http://localhost:4321` — change if needed
   - Toggle **A4 Print** viewport on/off
   - Click **Reload all** to reload all iframes

4. **Pick elements:**
   - Click **"Pick element"** button
   - Hover over any element in any viewport — it highlights with a cyan outline
   - Click an element to pick it
   - The picker deactivates automatically after picking

5. **Inspect & send to agent:**
   - The bottom panel shows:
     - CSS selector (readable, with classes)
     - Text snippet (max 80 chars)
     - Computed styles of interest (`fontSize`, `lineHeight`, `color`, `backgroundColor`, `marginTop`, `marginBottom`, `padding`, `gap`)
     - Matching design tokens from `:root` (CSS custom properties)
   - Enter your **change request** in English (e.g., *"Make text larger and use --color-primary instead of blue"*)
   - Click **"Send to agent"** — copies a formatted, token-aware instruction to clipboard
   - Paste into chat and send

## How it works

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  ThinkRail Chat                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  CanvasPickerCard (React)                           │   │
│  │  - URL input, viewport toggles, picker button       │   │
│  │  - Container for iframes                            │   │
│  │  - Picked element panel                             │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
         │                    │                    │
         ▼                    ▼                    ▼
┌─────────────────┐  ┌─────────────────┐  ┌─────────────────┐
│  Mobile iframe  │  │ Desktop iframe  │  │  A4 Print iframe│
│  375×812        │  │ 1280×900        │  │  794×1123       │
│                 │  │                 │  │                 │
│  preview-picker.js injected via postMessage                │
└─────────────────┘  └─────────────────┘  └─────────────────┘
```

### Picker Script (`preview-picker.js`)

- Injected into each iframe on load (framework-agnostic, vanilla JS)
- Communicates with parent via `postMessage` (origin-safe with `source: "cvp-picker"`)
- On hover: highlights element with `getBoundingClientRect()`, sends selector
- On click: captures selector, text snippet, computed styles, matched tokens
- Design token matching: compares computed values against `:root` CSS custom properties

### Token-Aware Agent Instruction

The "Send til agent" button formats:

```
## Selected element for change

**Selector:** `div.card > h2.title`
**Viewport:** Desktop
**Text:** "Welcome to our site"

### Current computed styles
- fontSize: 24px
- lineHeight: 32px
- color: #1e40af
- marginBottom: 16px

### Matching design tokens (from :root)
- color → --color-primary
- marginBottom → --spacing-4

---

## Change request
Make text larger and use --color-primary instead of blue

---

> **Rule:** Use **only existing design tokens** from the list above. If a required token is missing, **ask** before inventing new values.
```

## Development

### Project Structure

```
thinkrail-canvas-picker/
├── package.json              # Manifest + build config
├── tsconfig.json             # TypeScript config
├── server/
│   └── index.ts              # Server half: tool registration
├── web/
│   ├── index.tsx             # Web entry (exports CanvasPickerCard)
│   ├── CanvasPickerCard.tsx  # Main React card component
│   ├── iframe-loader.ts      # Iframe management + picker script
│   └── preview-picker.js     # Injected picker script (embedded)
└── dist/                     # Built output (web.js, web.css)
```

### Build

```bash
npm run build
# Runs: thinkrail-extension build --prefix cvp
# Outputs: dist/web.js, dist/web.css
```

The `cvp` prefix scopes all Tailwind utilities (e.g., `cvp:flex`, `cvp:gap-4`) to avoid conflicts.

### Type Checking

```bash
npm run typecheck
```

### Testing

```bash
npm test
```

## Requirements

- ThinkRail with extension API 1.0 (v0.5.0+)
- `@thinkrail/extension-sdk` ~1.0.0
- Node 22+ or Bun for building

## License

Apache-2.0