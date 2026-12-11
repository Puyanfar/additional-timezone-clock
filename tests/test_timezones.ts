// SPDX-License-Identifier: GPL-3.0-or-later

import {
    deriveCityName,
    findTimezoneEntry,
    formatUtcOffset,
    loadTimezoneCatalog,
    searchTimezones,
} from '../src/lib/timezones.js';

function assert(condition: unknown, message: string): void {
    if (!condition)
        throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
    if (actual !== expected)
        throw new Error(`Assertion failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}

// 1. Catalog loads all countries & multi-timezone countries asynchronously
const catalog = await loadTimezoneCatalog();
assert(catalog.length >= 400, `Expected >= 400 timezones, got ${catalog.length}`);
assertEqual(catalog[0].id, 'UTC', 'UTC should be the first entry in catalog');

const usZones = searchTimezones(catalog, 'United States');
assert(usZones.length >= 20, `Expected >= 20 United States timezones, got ${usZones.length}`);

const canadaZones = searchTimezones(catalog, 'Canada');
assert(canadaZones.length >= 20, `Expected >= 20 Canada timezones, got ${canadaZones.length}`);

// Verify single-zone countries preserved via zone.tab + zone1970.tab
const omanZones = searchTimezones(catalog, 'Oman');
assert(
    omanZones.some(z => z.id === 'Asia/Muscat' || z.id === 'Asia/Dubai'),
    'Expected Oman to resolve to Asia/Muscat or Asia/Dubai',
);

const norwayZones = searchTimezones(catalog, 'Norway');
assert(
    norwayZones.some(z => z.id === 'Europe/Oslo'),
    'Expected Norway to include Europe/Oslo',
);

const japanZones = searchTimezones(catalog, 'Tokyo');
assert(
    japanZones.some(z => z.id === 'Asia/Tokyo'),
    'Expected searching Tokyo to include Asia/Tokyo',
);

const newYorkZones = searchTimezones(catalog, 'new york');
assert(
    newYorkZones.some(z => z.id === 'America/New_York'),
    'Expected case-insensitive search for "new york" to find America/New_York',
);

// 2. deriveCityName
assertEqual(deriveCityName('America/New_York'), 'New York', 'City name with underscores');
assertEqual(deriveCityName('America/Argentina/Buenos_Aires'), 'Buenos Aires', 'Nested region city name');
assertEqual(deriveCityName('UTC'), 'UTC', 'UTC city name');
assertEqual(deriveCityName('Etc/UTC'), 'UTC', 'Etc/UTC city name');

// 3. findTimezoneEntry
const nyEntry = findTimezoneEntry('America/New_York');
assertEqual(nyEntry.city, 'New York', 'findTimezoneEntry city');
assert(nyEntry.countryCodes.includes('US'), 'America/New_York should include country code US');

const unknownEntry = findTimezoneEntry('Custom/My_City');
assertEqual(unknownEntry.city, 'My City', 'Fallback city derivation for unknown ID');

// 4. formatUtcOffset (standard, zero, negative, half-hour, 45-minute)
assertEqual(formatUtcOffset(0), 'UTC+00:00', 'UTC zero offset');
assertEqual(formatUtcOffset(-5 * 3600 * 1_000_000), 'UTC-05:00', 'EST offset');
assertEqual(formatUtcOffset(9 * 3600 * 1_000_000), 'UTC+09:00', 'JST offset');
assertEqual(formatUtcOffset((5 * 60 + 30) * 60 * 1_000_000), 'UTC+05:30', 'IST half-hour offset');
assertEqual(formatUtcOffset((5 * 60 + 45) * 60 * 1_000_000), 'UTC+05:45', 'Nepal 45-minute offset');
assertEqual(formatUtcOffset(-(3 * 60 + 30) * 60 * 1_000_000), 'UTC-03:30', 'Newfoundland negative half-hour offset');

print(`test_timezones.js passed (${catalog.length} timezones indexed across countries)`);
