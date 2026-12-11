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
let pendingCatalogLoad: Promise<TimezoneEntry[]> | null = null;

function readTextFileAsync(
    path: string,
    cancellable: Gio.Cancellable | null = null,
): Promise<string | null> {
    return new Promise((resolve, reject) => {
        const file = Gio.File.new_for_path(path);
        file.load_contents_async(cancellable, (source, result) => {
            if (!source) {
                resolve(null);
                return;
            }
            try {
                const [ok, contents] = source.load_contents_finish(result);
                if (!ok) {
                    resolve(null);
                    return;
                }
                resolve(new TextDecoder('utf-8').decode(contents));
            } catch (err) {
                if (err instanceof GLib.Error && err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) {
                    resolve(null);
                    return;
                }
                if (err instanceof GLib.Error && err.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)) {
                    reject(err);
                    return;
                }
                resolve(null);
            }
        });
    });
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

function parseIsoCountryNames(content: string | null): Map<string, string> {
    const map = new Map<string, string>();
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
    content: string | null,
    entriesById: Map<string, {
        id: string;
        countryCodes: Set<string>;
        regionNote: string;
    }>,
): void {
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

export function getLoadedTimezoneCatalog(): TimezoneEntry[] {
    return cachedCatalog ?? [];
}

export async function loadTimezoneCatalog(
    cancellable: Gio.Cancellable | null = null,
): Promise<TimezoneEntry[]> {
    if (cachedCatalog)
        return cachedCatalog;

    if (!pendingCatalogLoad) {
        pendingCatalogLoad = (async () => {
            const [isoContent, zoneTabContent, zone1970Content] = await Promise.all([
                readTextFileAsync(`${ZONEINFO_DIR}/iso3166.tab`, cancellable),
                readTextFileAsync(`${ZONEINFO_DIR}/zone.tab`, cancellable),
                readTextFileAsync(`${ZONEINFO_DIR}/zone1970.tab`, cancellable),
            ]);

            const isoMap = parseIsoCountryNames(isoContent);
            const regionDisplayNames = createRegionDisplayNames();
            const entriesById = new Map<string, {
                id: string;
                countryCodes: Set<string>;
                regionNote: string;
            }>();

            // Parse zone.tab first so every country preserves its own canonical city entry,
            // then merge zone1970.tab for multi-country mappings and newer zones.
            parseZoneTab(zoneTabContent, entriesById);
            parseZoneTab(zone1970Content, entriesById);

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
        })().finally(() => {
            pendingCatalogLoad = null;
        });
    }

    return pendingCatalogLoad;
}

export function findTimezoneEntry(tzId: string): TimezoneEntry {
    const match = cachedCatalog?.find(entry => entry.id === tzId);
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
