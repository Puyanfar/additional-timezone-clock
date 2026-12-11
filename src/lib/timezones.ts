// SPDX-License-Identifier: GPL-3.0-or-later

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export interface TimezoneEntry {
    id: string;
    city: string;
    countryCodes: string[];
    countries: string[];
    regionNote: string;
    searchText: string;
}

const ZONEINFO_DIR = '/usr/share/zoneinfo';

let cachedCatalog: TimezoneEntry[] | null = null;

function readTextFile(path: string): string | null {
    const file = Gio.File.new_for_path(path);
    if (!file.query_exists(null))
        return null;

    const [ok, contents] = file.load_contents(null);
    if (!ok)
        return null;

    return new TextDecoder('utf-8').decode(contents);
}

export function deriveCityName(tzId: string): string {
    if (!tzId || tzId === 'UTC' || tzId === 'Etc/UTC' || tzId === 'Etc/GMT')
        return 'UTC';

    const parts = tzId.split('/');
    const leaf = parts[parts.length - 1] ?? tzId;
    return leaf.replace(/_/g, ' ');
}

export function formatUtcOffset(offsetMicroseconds: number | bigint): string {
    const totalMinutes = Math.round(Number(offsetMicroseconds) / 60_000_000);
    const sign = totalMinutes >= 0 ? '+' : '-';
    const absMinutes = Math.abs(totalMinutes);
    const hours = Math.floor(absMinutes / 60);
    const minutes = absMinutes % 60;
    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    return `UTC${sign}${hh}:${mm}`;
}

function loadIsoCountryNames(): Map<string, string> {
    const map = new Map<string, string>();
    const content = readTextFile(`${ZONEINFO_DIR}/iso3166.tab`);
    if (!content)
        return map;

    for (const rawLine of content.split('\n')) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#'))
            continue;

        const tabIndex = line.indexOf('\t');
        if (tabIndex <= 0)
            continue;

        const code = line.slice(0, tabIndex).trim();
        const name = line.slice(tabIndex + 1).trim();
        if (code && name)
            map.set(code, name);
    }

    return map;
}

function resolveCountryName(
    code: string,
    isoMap: Map<string, string>,
    regionDisplayNames: Intl.DisplayNames | null,
): string {
    const localized = regionDisplayNames?.of(code);
    if (localized && localized !== code)
        return localized;

    return isoMap.get(code) ?? code;
}

function parseZoneTab(
    filename: string,
    entriesById: Map<string, {
        id: string;
        countryCodes: Set<string>;
        regionNote: string;
    }>,
): void {
    const content = readTextFile(`${ZONEINFO_DIR}/${filename}`);
    if (!content)
        return;

    for (const rawLine of content.split('\n')) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#'))
            continue;

        const columns = line.split('\t');
        if (columns.length < 3)
            continue;

        const codes = columns[0]
            .split(',')
            .map(c => c.trim())
            .filter(c => c.length > 0);
        const tzId = columns[2].trim();
        const comment = columns[3]?.trim() ?? '';

        if (!tzId)
            continue;

        const existing = entriesById.get(tzId);
        if (existing) {
            for (const code of codes)
                existing.countryCodes.add(code);
            if (!existing.regionNote && comment)
                existing.regionNote = comment;
        } else {
            entriesById.set(tzId, {
                id: tzId,
                countryCodes: new Set(codes),
                regionNote: comment,
            });
        }
    }
}

function createRegionDisplayNames(): Intl.DisplayNames | null {
    const langs = GLib.get_language_names();
    const candidates = langs
        .map(lang => lang.split('.')[0].replace(/_/g, '-'))
        .filter(lang => lang.length > 0 && lang !== 'C' && lang !== 'POSIX');

    for (const locale of [...candidates, 'en']) {
        try {
            return new Intl.DisplayNames([locale], {type: 'region'});
        } catch {
            continue;
        }
    }

    return null;
}

function buildSearchText(
    id: string,
    city: string,
    countryCodes: string[],
    countries: string[],
    regionNote: string,
): string {
    const regionPrefix = id.includes('/') ? id.split('/')[0].replace(/_/g, ' ') : '';
    return [
        id,
        city,
        regionPrefix,
        ...countryCodes,
        ...countries,
        regionNote,
    ]
        .join(' ')
        .toLowerCase();
}

export function getTimezoneCatalog(): TimezoneEntry[] {
    if (cachedCatalog)
        return cachedCatalog;

    const isoMap = loadIsoCountryNames();
    const regionDisplayNames = createRegionDisplayNames();
    const entriesById = new Map<string, {
        id: string;
        countryCodes: Set<string>;
        regionNote: string;
    }>();

    // Parse zone.tab first so every country preserves its own canonical city entry,
    // then merge zone1970.tab for multi-country mappings and newer zones.
    parseZoneTab('zone.tab', entriesById);
    parseZoneTab('zone1970.tab', entriesById);

    // Ensure all runtime-supported IANA zones are also present as a fallback.
    if (typeof Intl.supportedValuesOf === 'function') {
        for (const tzId of Intl.supportedValuesOf('timeZone')) {
            if (!entriesById.has(tzId) && tzId !== 'UTC') {
                entriesById.set(tzId, {
                    id: tzId,
                    countryCodes: new Set(),
                    regionNote: '',
                });
            }
        }
    }

    const catalog: TimezoneEntry[] = [
        {
            id: 'UTC',
            city: 'UTC',
            countryCodes: [],
            countries: ['Coordinated Universal Time'],
            regionNote: 'Universal Standard Time (GMT)',
            searchText: 'utc gmt coordinated universal time greenwich +00:00',
        },
    ];

    for (const raw of entriesById.values()) {
        if (raw.id === 'UTC')
            continue;

        const countryCodes = Array.from(raw.countryCodes);
        const countries = countryCodes.map(code =>
            resolveCountryName(code, isoMap, regionDisplayNames),
        );
        const city = deriveCityName(raw.id);

        catalog.push({
            id: raw.id,
            city,
            countryCodes,
            countries,
            regionNote: raw.regionNote,
            searchText: buildSearchText(raw.id, city, countryCodes, countries, raw.regionNote),
        });
    }

    const utcEntry = catalog[0];
    const rest = catalog.slice(1).sort((a, b) => {
        const countryA = a.countries[0] ?? a.id;
        const countryB = b.countries[0] ?? b.id;
        const countryCmp = countryA.localeCompare(countryB);
        if (countryCmp !== 0)
            return countryCmp;
        return a.city.localeCompare(b.city);
    });

    cachedCatalog = [utcEntry, ...rest];
    return cachedCatalog;
}

export function findTimezoneEntry(tzId: string): TimezoneEntry {
    const catalog = getTimezoneCatalog();
    const match = catalog.find(entry => entry.id === tzId);
    if (match)
        return match;

    const city = deriveCityName(tzId);
    return {
        id: tzId,
        city,
        countryCodes: [],
        countries: [],
        regionNote: '',
        searchText: `${tzId} ${city}`.toLowerCase(),
    };
}

export function searchTimezones(catalog: TimezoneEntry[], query: string): TimezoneEntry[] {
    const terms = query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter(term => term.length > 0);

    if (terms.length === 0)
        return catalog;

    return catalog.filter(entry =>
        terms.every(term => entry.searchText.includes(term)),
    );
}
