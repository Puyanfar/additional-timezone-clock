# Additional Timezone Clock

A lightweight, native GNOME Shell extension written in **TypeScript** that adds a customizable second timezone clock directly next to GNOME's default clock in the center of the top bar.

## Features

- **All Countries & Timezones**: Searchable picker covering every country and every IANA timezone within each country (parsed from system tzdata `zone.tab`, `zone1970.tab`, and `iso3166.tab` plus `UTC`, with zero external dependencies). Search by country name, city, region note, IANA identifier, timezone abbreviation, or UTC offset.
- **Left or Right Placement**: Position the additional clock immediately to the **left** or **right** of GNOME's default top-bar clock.
- **Flexible Label Options**: Toggle the label on/off, choose between **City name** (e.g. `New York 04:30 AM`), **Timezone abbreviation** (e.g. `EST 04:30 AM`), or **Custom text** (e.g. `NYC`, `Home`).
- **Smart Time Formatting**: Automatically follows GNOME's system 12-hour/24-hour clock format, with optional overrides for 12h/24h, seconds, and a day-difference badge (`+1d` / `-1d`) when the selected timezone is on a different calendar date.
- **Compact Native Popover**: Click the clock to view the full date, current time, timezone metadata, UTC offset, and a quick **Preferences…** button.
- **Battery-Friendly Updates**: Minute-aligned timer (1-second only when seconds are enabled) paired with `GnomeDesktop.WallClock` for instant updates after suspend/resume or system clock changes.

## Supported GNOME Shell Versions

- GNOME Shell **50** and **51**

## Development & Local Testing

### Prerequisites

- Node.js (v20+) & npm
- GNOME Shell 50 or 51 (`gnome-extensions`, `glib-compile-schemas`, `gjs`)

### Commands

```bash
# Install TypeScript and @girs/gnome-shell type definitions
npm install

# Type-check source and unit tests
npm run typecheck

# Build clean unminified ES modules into build/
npm run build

# Run automated GJS unit tests
npm test

# Create EGO-ready bundle in dist/
npm run pack

# Build, pack, and install locally to ~/.local/share/gnome-shell/extensions/
npm run install-ext
```

Equivalent `Makefile` shortcuts are also provided:

```bash
make build
make test
make pack
make install
make prefs     # Open Preferences window
make devkit    # Launch isolated nested GNOME Shell session for live testing
```

> **Note (Wayland)**: After installing a new extension for the first time in a Wayland session, log out and log back in (or test immediately inside `make devkit`), then enable the extension:
>
> ```bash
> gnome-extensions enable additional-timezone-clock@puyanfar.github.io
> ```

## Publishing to extensions.gnome.org (EGO)

This project follows the [GNOME Extensions Review Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html):
- TypeScript compiles 1-to-1 via `tsc` into clean, unminified, human-readable ES modules with no bundler or obfuscation.
- `npm run pack` produces `dist/additional-timezone-clock@puyanfar.github.io.shell-extension.zip` containing only compiled runtime files, `metadata.json` (without a hardcoded `version` field), `stylesheet.css`, `LICENSE`, and the source GSettings XML schema (excluding `gschemas.compiled` as required for GNOME 44+).

To publish:
1. Run `npm run typecheck && npm test && npm run pack`.
2. Open [https://extensions.gnome.org/upload/](https://extensions.gnome.org/upload/) in your browser.
3. Upload `dist/additional-timezone-clock@puyanfar.github.io.shell-extension.zip`.
4. Add a screenshot of the top bar / preferences window and submit for review.

## License

This project is licensed under the **GNU General Public License v3.0 or later** (`GPL-3.0-or-later`). See [LICENSE](LICENSE) for full terms.
