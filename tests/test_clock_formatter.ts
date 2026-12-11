// SPDX-License-Identifier: GPL-3.0-or-later

import GLib from 'gi://GLib';

import {
    formatDayOffsetBadge,
    formatPanelClock,
    formatPopoverDetails,
    getDayOffset,
    resolveTimeZone,
    toTargetDateTime,
    type ClockFormatOptions,
} from '../src/lib/clockFormatter.js';
import {loadTimezoneCatalog} from '../src/lib/timezones.js';

await loadTimezoneCatalog();

function assert(condition: unknown, message: string): void {
    if (!condition)
        throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected)
        throw new Error(`Assertion failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

function makeDateTime(
    tzId: string,
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second: number,
): GLib.DateTime {
    const tz = resolveTimeZone(tzId);
    const dt = GLib.DateTime.new(tz, year, month, day, hour, minute, second);
    assert(dt !== null, `Failed to construct DateTime for ${tzId}`);
    return dt!;
}

// Reference local instant: 2026-12-11 22:30:15 EST (America/New_York, UTC-5)
const nyEvening = makeDateTime('America/New_York', 2026, 12, 11, 22, 30, 15);

const baseOptions: ClockFormatOptions = {
    timezoneId: 'America/New_York',
    showLabel: true,
    labelMode: 'city',
    customLabel: '',
    timeFormat: '12h',
    systemClockFormat: '24h',
    showSeconds: false,
    showDayOffset: true,
};

// 1. 12-hour formatting with city label
const nyMorning = makeDateTime('America/New_York', 2026, 12, 11, 4, 30, 0);
const ny12h = formatPanelClock(baseOptions, nyMorning);
assertEqual(ny12h.label, 'New York', 'City label');
assertEqual(ny12h.time, '04:30 AM', '12h formatted time');
assertEqual(ny12h.dayBadge, '', 'Same-day badge should be empty');
assertEqual(ny12h.fullText, 'New York 04:30 AM', 'Full panel text matches example');

// 2. Follow system format (24h) + seconds
const nySystem24 = formatPanelClock(
    {
        ...baseOptions,
        timeFormat: 'system',
        systemClockFormat: '24h',
        showSeconds: true,
    },
    nyEvening,
);
assertEqual(nySystem24.time, '22:30:15', 'System 24h with seconds');

// 3. Abbreviation label mode & hidden label mode & custom label mode
const nyAbbr = formatPanelClock(
    {
        ...baseOptions,
        labelMode: 'abbreviation',
        timeFormat: '24h',
    },
    nyEvening,
);
assertEqual(nyAbbr.label, 'EST', 'Timezone abbreviation in winter');

const nyHidden = formatPanelClock(
    {
        ...baseOptions,
        showLabel: false,
        timeFormat: '24h',
    },
    nyEvening,
);
assertEqual(nyHidden.label, '', 'Hidden label should be empty');
assertEqual(nyHidden.fullText, '22:30', 'Full text without label');

const nyCustom = formatPanelClock(
    {
        ...baseOptions,
        labelMode: 'custom',
        customLabel: '  NYC Office  ',
        timeFormat: '24h',
    },
    nyEvening,
);
assertEqual(nyCustom.label, 'NYC Office', 'Trimmed custom label');

const nyBlankCustom = formatPanelClock(
    {
        ...baseOptions,
        labelMode: 'custom',
        customLabel: '   ',
        timeFormat: '24h',
    },
    nyEvening,
);
assertEqual(nyBlankCustom.label, 'New York', 'Blank custom label falls back to city');

// 4. Day offset across midnight (+1d) and across year boundary (Dec 31 -> Jan 1)
// 2026-12-11 22:30 EST -> 2026-12-12 12:30 JST (Asia/Tokyo, UTC+9) => +1d
const tokyoFromNy = formatPanelClock(
    {
        ...baseOptions,
        timezoneId: 'Asia/Tokyo',
        timeFormat: '24h',
        showDayOffset: true,
    },
    nyEvening,
);
assertEqual(tokyoFromNy.label, 'Tokyo', 'Tokyo city label');
assertEqual(tokyoFromNy.time, '12:30', 'Tokyo converted time');
assertEqual(tokyoFromNy.dayBadge, '+1d', 'Tokyo next-day badge');
assertEqual(tokyoFromNy.fullText, 'Tokyo 12:30 +1d', 'Full text with +1d badge');

// Year boundary: 2026-12-31 23:00 EST -> 2027-01-01 04:00 UTC (+1d)
const nyeLocal = makeDateTime('America/New_York', 2026, 12, 31, 23, 0, 0);
const utcNewYear = toTargetDateTime(nyeLocal, 'UTC');
assertEqual(getDayOffset(nyeLocal, utcNewYear), 1, 'Year boundary forward should be +1');
assertEqual(getDayOffset(utcNewYear, nyeLocal), -1, 'Year boundary backward should be -1');
assertEqual(formatDayOffsetBadge(-1), '-1d', 'Negative day badge');

// Day offset disabled
const tokyoNoBadge = formatPanelClock(
    {
        ...baseOptions,
        timezoneId: 'Asia/Tokyo',
        timeFormat: '24h',
        showDayOffset: false,
    },
    nyEvening,
);
assertEqual(tokyoNoBadge.dayBadge, '', 'Day badge hidden when disabled');

// 5. Invalid timezone falls back gracefully to UTC
const invalidTzClock = formatPanelClock(
    {
        ...baseOptions,
        timezoneId: 'Invalid/Nonexistent',
        timeFormat: '24h',
        showDayOffset: false,
    },
    nyMorning,
);
assertEqual(invalidTzClock.time, '09:30', 'Invalid timezone falls back to UTC (04:30 EST -> 09:30 UTC)');

// 6. Popover details
const popover = formatPopoverDetails(
    {
        ...baseOptions,
        timezoneId: 'Asia/Kolkata',
        timeFormat: '24h',
    },
    nyMorning,
);
assert(popover.title.includes('Kolkata'), `Popover title should contain Kolkata, got ${popover.title}`);
assertEqual(popover.time, '15:00', 'Kolkata UTC+5:30 from 04:30 EST (09:30 UTC)');
assert(popover.meta.includes('Asia/Kolkata'), `Popover meta should include IANA ID, got ${popover.meta}`);
assert(popover.meta.includes('UTC+05:30'), `Popover meta should include UTC+05:30, got ${popover.meta}`);

print('test_clock_formatter.js passed');
