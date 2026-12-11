// SPDX-License-Identifier: GPL-3.0-or-later

import GLib from 'gi://GLib';

import {deriveCityName, findTimezoneEntry, formatUtcOffset} from './timezones.js';

export type ClockPosition = 'left' | 'right';
export type LabelMode = 'city' | 'abbreviation' | 'custom';
export type TimeFormatMode = 'system' | '12h' | '24h';

export interface ClockFormatOptions {
    timezoneId: string;
    showLabel: boolean;
    labelMode: LabelMode;
    customLabel: string;
    timeFormat: TimeFormatMode;
    systemClockFormat: '12h' | '24h';
    showSeconds: boolean;
    showDayOffset: boolean;
}

export interface PanelClockParts {
    label: string;
    time: string;
    dayBadge: string;
    fullText: string;
}

export interface PopoverClockDetails {
    title: string;
    time: string;
    date: string;
    meta: string;
}

export function resolveTimeZone(tzId: string): GLib.TimeZone {
    if (tzId) {
        const tz = GLib.TimeZone.new_identifier(tzId);
        if (tz)
            return tz;
    }
    return GLib.TimeZone.new_utc();
}

export function toTargetDateTime(
    localDateTime: GLib.DateTime,
    tzId: string,
): GLib.DateTime {
    const targetTz = resolveTimeZone(tzId);
    return localDateTime.to_timezone(targetTz) ?? localDateTime;
}

export function getEffectiveTimeFormat(
    timeFormat: TimeFormatMode,
    systemClockFormat: '12h' | '24h',
): '12h' | '24h' {
    if (timeFormat === '12h' || timeFormat === '24h')
        return timeFormat;
    return systemClockFormat === '12h' ? '12h' : '24h';
}

export function getDayOffset(
    localDateTime: GLib.DateTime,
    targetDateTime: GLib.DateTime,
): number {
    const localMidnight = Date.UTC(
        localDateTime.get_year(),
        localDateTime.get_month() - 1,
        localDateTime.get_day_of_month(),
    );
    const targetMidnight = Date.UTC(
        targetDateTime.get_year(),
        targetDateTime.get_month() - 1,
        targetDateTime.get_day_of_month(),
    );
    return Math.round((targetMidnight - localMidnight) / 86_400_000);
}

export function formatDayOffsetBadge(dayDelta: number): string {
    if (dayDelta === 0)
        return '';
    return dayDelta > 0 ? `+${dayDelta}d` : `${dayDelta}d`;
}

export function formatTimeString(
    targetDateTime: GLib.DateTime,
    effectiveFormat: '12h' | '24h',
    showSeconds: boolean,
): string {
    let pattern: string;
    if (effectiveFormat === '12h')
        pattern = showSeconds ? '%I:%M:%S %p' : '%I:%M %p';
    else
        pattern = showSeconds ? '%H:%M:%S' : '%H:%M';

    return targetDateTime.format(pattern) ?? '';
}

function resolvePlaceLabel(
    options: ClockFormatOptions,
    targetDateTime: GLib.DateTime,
): string {
    if (!options.showLabel)
        return '';

    if (options.labelMode === 'custom') {
        const trimmed = options.customLabel.trim();
        if (trimmed.length > 0)
            return trimmed;
        return deriveCityName(options.timezoneId);
    }

    if (options.labelMode === 'abbreviation') {
        const abbr = targetDateTime.get_timezone_abbreviation();
        if (abbr && abbr.length > 0)
            return abbr;
        return deriveCityName(options.timezoneId);
    }

    return deriveCityName(options.timezoneId);
}

export function formatPanelClock(
    options: ClockFormatOptions,
    nowLocal?: GLib.DateTime,
): PanelClockParts {
    const localNow = nowLocal ?? GLib.DateTime.new_now_local();
    const targetNow = toTargetDateTime(localNow, options.timezoneId);

    const effectiveFormat = getEffectiveTimeFormat(
        options.timeFormat,
        options.systemClockFormat,
    );
    const label = resolvePlaceLabel(options, targetNow);
    const time = formatTimeString(targetNow, effectiveFormat, options.showSeconds);

    let dayBadge = '';
    if (options.showDayOffset) {
        const delta = getDayOffset(localNow, targetNow);
        dayBadge = formatDayOffsetBadge(delta);
    }

    const parts = [label, time, dayBadge].filter(part => part.length > 0);
    return {
        label,
        time,
        dayBadge,
        fullText: parts.join(' '),
    };
}

export function formatPopoverDetails(
    options: ClockFormatOptions,
    nowLocal?: GLib.DateTime,
): PopoverClockDetails {
    const localNow = nowLocal ?? GLib.DateTime.new_now_local();
    const targetNow = toTargetDateTime(localNow, options.timezoneId);
    const entry = findTimezoneEntry(options.timezoneId);

    const effectiveFormat = getEffectiveTimeFormat(
        options.timeFormat,
        options.systemClockFormat,
    );
    const time = formatTimeString(targetNow, effectiveFormat, options.showSeconds);
    const date = targetNow.format('%A, %B %-d, %Y') ?? '';

    const abbr = targetNow.get_timezone_abbreviation() ?? '';
    const utcOffset = formatUtcOffset(targetNow.get_utc_offset());

    let title: string;
    if (options.labelMode === 'custom' && options.customLabel.trim().length > 0) {
        title = options.customLabel.trim();
    } else if (entry.id === 'UTC') {
        title = 'Coordinated Universal Time';
    } else if (entry.countries.length > 0) {
        const countrySummary = entry.countries.slice(0, 2).join(', ');
        title = `${entry.city}, ${countrySummary}`;
    } else {
        title = entry.city;
    }

    const metaParts = [entry.id];
    if (abbr && abbr !== entry.id && !utcOffset.endsWith(abbr))
        metaParts.push(abbr);
    metaParts.push(utcOffset);

    return {
        title,
        time,
        date,
        meta: metaParts.join(' · '),
    };
}
