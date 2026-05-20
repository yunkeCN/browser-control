<!-- Parent: ../AGENTS.md -->
<!-- Generated: 2026-05-19 | Updated: 2026-05-19 -->

# icons

## Purpose

Chrome Extension icons used in `chrome://extensions/`, the toolbar action button, and the Chrome Web Store listing. Three sizes required by Manifest V3: 16px (toolbar favicon), 48px (extensions management page), 128px (installation dialog and Web Store).

## Key Files

| File | Description |
|------|-------------|
| `icon16.png` | 16x16px toolbar action icon |
| `icon48.png` | 48x48px extensions management page icon |
| `icon128.png` | 128x128px installation/Web Store icon |

## For AI Agents

### Working In This Directory

- **Current icons are placeholder** solid-color PNGs (blue, #4285F4). Replace with proper brand icons before distribution.
- **Icon format**: PNG, solid background (no transparency for toolbar visibility)
- **To regenerate**: use any image tool to produce 16x16, 48x48, 128x128 PNG files
- **File names must match** `manifest.json` `icons` field: `icon16.png`, `icon48.png`, `icon128.png`
- **Keep file sizes small** — these load on every Chrome start

### Testing Requirements

- After replacing, verify on `chrome://extensions/`: the extension card should show the icon
- Toolbar: pin the extension to verify toolbar icon renders correctly
- No console errors on extension load related to missing icon resources

## Dependencies

None — static assets, no code dependencies.

<!-- MANUAL: -->
