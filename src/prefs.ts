// SPDX-License-Identifier: GPL-3.0-or-later

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import Pango from 'gi://Pango';

import {
    ExtensionPreferences,
    gettext as _,
} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    formatPanelClock,
    formatPopoverDetails,
    formatTimeString,
    getEffectiveTimeFormat,
    toTargetDateTime,
    type ClockFormatOptions,
    type ClockPosition,
    type LabelMode,
    type TimeFormatMode,
} from './lib/clockFormatter.js';
import {
    findTimezoneEntry,
    formatUtcOffset,
    loadTimezoneCatalog,
    type TimezoneEntry,
} from './lib/timezones.js';

const POSITION_VALUES: ClockPosition[] = ['left', 'right'];
const LABEL_MODE_VALUES: LabelMode[] = ['city', 'abbreviation', 'custom'];
const TIME_FORMAT_VALUES: TimeFormatMode[] = ['system', '12h', '24h'];

class TimezoneRowItem extends GObject.Object {
    static {
        GObject.registerClass(this);
    }

    readonly entry: TimezoneEntry;
    readonly searchBlob: string;
    readonly currentOffset: string;

    constructor(entry: TimezoneEntry, nowLocal: GLib.DateTime) {
        super();
        this.entry = entry;
        const targetNow = toTargetDateTime(nowLocal, entry.id);
        this.currentOffset = formatUtcOffset(targetNow.get_utc_offset());
        const abbr = targetNow.get_timezone_abbreviation() ?? '';
        this.searchBlob = `${entry.searchText} ${abbr.toLowerCase()} ${this.currentOffset.toLowerCase()}`;
    }
}

interface RowWidgets {
    titleLabel: Gtk.Label;
    subtitleLabel: Gtk.Label;
    timeLabel: Gtk.Label;
    offsetLabel: Gtk.Label;
    checkIcon: Gtk.Image;
}

function presentTimezonePicker(
    parentWindow: Adw.PreferencesWindow,
    catalog: TimezoneEntry[],
    selectedTimezoneId: string,
    effectiveFormat: '12h' | '24h',
    onSelect: (tzId: string) => void,
): void {
    const dialog = new Adw.Dialog({
        title: _('Select Timezone'),
        content_width: 500,
        content_height: 600,
    });

    const toolbarView = new Adw.ToolbarView();
    const headerBar = new Adw.HeaderBar();
    toolbarView.add_top_bar(headerBar);

    const searchEntry = new Gtk.SearchEntry({
        placeholder_text: _('Search country, city, region, or timezone…'),
        hexpand: true,
        margin_start: 12,
        margin_end: 12,
        margin_top: 6,
        margin_bottom: 10,
    });
    toolbarView.add_top_bar(searchEntry);

    const nowLocal = GLib.DateTime.new_now_local();
    const listStore = new Gio.ListStore({item_type: TimezoneRowItem.$gtype});
    for (const entry of catalog)
        listStore.append(new TimezoneRowItem(entry, nowLocal));

    let searchTerms: string[] = [];
    const customFilter = Gtk.CustomFilter.new((obj: GObject.Object) => {
        if (searchTerms.length === 0)
            return true;
        const item = obj as TimezoneRowItem;
        return searchTerms.every(term => item.searchBlob.includes(term));
    });

    const filterModel = new Gtk.FilterListModel({
        model: listStore,
        filter: customFilter,
    });

    const selectionModel = new Gtk.NoSelection({model: filterModel});

    const factory = new Gtk.SignalListItemFactory();
    const rowWidgetMap = new WeakMap<Gtk.ListItem, RowWidgets>();

    factory.connect('setup', (_factory, listItemObj) => {
        const listItem = listItemObj as Gtk.ListItem;

        const rowBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 12,
            margin_start: 12,
            margin_end: 12,
            margin_top: 8,
            margin_bottom: 8,
        });

        const leftBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
            hexpand: true,
            valign: Gtk.Align.CENTER,
        });

        const titleLabel = new Gtk.Label({
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.END,
            css_classes: ['heading'],
        });

        const subtitleLabel = new Gtk.Label({
            xalign: 0,
            ellipsize: Pango.EllipsizeMode.END,
            css_classes: ['dim-label', 'caption'],
        });

        leftBox.append(titleLabel);
        leftBox.append(subtitleLabel);

        const rightBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            valign: Gtk.Align.CENTER,
        });

        const timeMetaBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 2,
            valign: Gtk.Align.CENTER,
        });

        const timeLabel = new Gtk.Label({
            xalign: 1,
            css_classes: ['numeric'],
        });

        const offsetLabel = new Gtk.Label({
            xalign: 1,
            css_classes: ['dim-label', 'caption', 'numeric'],
        });

        timeMetaBox.append(timeLabel);
        timeMetaBox.append(offsetLabel);

        const checkIcon = new Gtk.Image({
            icon_name: 'object-select-symbolic',
            valign: Gtk.Align.CENTER,
        });

        rightBox.append(timeMetaBox);
        rightBox.append(checkIcon);

        rowBox.append(leftBox);
        rowBox.append(rightBox);

        listItem.set_child(rowBox);
        rowWidgetMap.set(listItem, {
            titleLabel,
            subtitleLabel,
            timeLabel,
            offsetLabel,
            checkIcon,
        });
    });

    factory.connect('bind', (_factory, listItemObj) => {
        const listItem = listItemObj as Gtk.ListItem;
        const item = listItem.get_item() as TimezoneRowItem | null;
        const widgets = rowWidgetMap.get(listItem);
        if (!item || !widgets)
            return;

        const {entry} = item;
        const countryText = entry.countries.slice(0, 3).join(', ');
        widgets.titleLabel.label = countryText
            ? `${entry.city} — ${countryText}`
            : entry.city;

        const subtitleParts = [entry.regionNote, entry.id].filter(s => s.length > 0);
        widgets.subtitleLabel.label = subtitleParts.join(' · ');

        const currentNow = toTargetDateTime(GLib.DateTime.new_now_local(), entry.id);
        widgets.timeLabel.label = formatTimeString(currentNow, effectiveFormat, false);
        widgets.offsetLabel.label = item.currentOffset;
        widgets.checkIcon.visible = entry.id === selectedTimezoneId;
    });

    const listView = new Gtk.ListView({
        model: selectionModel,
        factory,
        single_click_activate: true,
        css_classes: ['navigation-sidebar'],
    });

    listView.connect('activate', (_view, position: number) => {
        const item = filterModel.get_item(position) as TimezoneRowItem | null;
        if (!item)
            return;
        onSelect(item.entry.id);
        dialog.close();
    });

    const scrolledWindow = new Gtk.ScrolledWindow({
        hscrollbar_policy: Gtk.PolicyType.NEVER,
        vexpand: true,
        child: listView,
    });

    const emptyPage = new Adw.StatusPage({
        icon_name: 'edit-find-symbolic',
        title: _('No Matching Timezones'),
        description: _('Try searching by country name, city, region, or UTC offset.'),
    });

    const stack = new Gtk.Stack();
    stack.add_named(scrolledWindow, 'list');
    stack.add_named(emptyPage, 'empty');
    stack.set_visible_child_name('list');

    toolbarView.set_content(stack);
    dialog.set_child(toolbarView);

    const updateEmptyState = (): void => {
        stack.set_visible_child_name(
            filterModel.get_n_items() > 0 ? 'list' : 'empty',
        );
    };

    searchEntry.connect('search-changed', () => {
        searchTerms = searchEntry.text
            .trim()
            .toLowerCase()
            .split(/\s+/)
            .filter(term => term.length > 0);
        customFilter.changed(Gtk.FilterChange.DIFFERENT);
        updateEmptyState();
    });

    searchEntry.connect('activate', () => {
        if (filterModel.get_n_items() > 0) {
            const firstItem = filterModel.get_item(0) as TimezoneRowItem | null;
            if (firstItem) {
                onSelect(firstItem.entry.id);
                dialog.close();
            }
        }
    });

    dialog.present(parentWindow);
    searchEntry.grab_focus();
}

export default class AdditionalTimezoneClockPreferences extends ExtensionPreferences {
    override async fillPreferencesWindow(window: Adw.PreferencesWindow): Promise<void> {
        const cancellable = new Gio.Cancellable();
        const catalog = await loadTimezoneCatalog(cancellable);

        const settings = this.getSettings();
        const interfaceSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.interface',
        });

        const page = new Adw.PreferencesPage({
            title: _('Clock'),
            icon_name: 'preferences-system-time-symbolic',
        });
        window.add(page);

        // 1. Live Preview Group
        const previewGroup = new Adw.PreferencesGroup({
            title: _('Top Bar Preview'),
        });
        page.add(previewGroup);

        const previewBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            halign: Gtk.Align.CENTER,
            margin_top: 14,
            margin_bottom: 14,
            margin_start: 16,
            margin_end: 16,
        });

        const previewPillLabel = new Gtk.Label({
            css_classes: ['title-3', 'numeric'],
            selectable: false,
        });

        const previewMetaLabel = new Gtk.Label({
            css_classes: ['dim-label', 'caption'],
            selectable: false,
        });

        previewBox.append(previewPillLabel);
        previewBox.append(previewMetaLabel);

        const previewFrame = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            css_classes: ['card'],
        });
        previewFrame.append(previewBox);
        previewGroup.add(previewFrame);

        // 2. Location & Timezone Group
        const locationGroup = new Adw.PreferencesGroup({
            title: _('Location'),
            description: _('Choose any country and timezone to display in the top bar.'),
        });
        page.add(locationGroup);

        const timezoneRow = new Adw.ActionRow({
            title: _('Timezone'),
            activatable: true,
            use_markup: false,
        });
        timezoneRow.add_suffix(new Gtk.Image({
            icon_name: 'go-next-symbolic',
            valign: Gtk.Align.CENTER,
        }));
        locationGroup.add(timezoneRow);

        // 3. Top Bar Placement Group
        const placementGroup = new Adw.PreferencesGroup({
            title: _('Top Bar Placement'),
        });
        page.add(placementGroup);

        const positionRow = new Adw.ComboRow({
            title: _('Position'),
            subtitle: _('Place the additional clock next to GNOME’s default clock'),
            model: Gtk.StringList.new([
                _('Left of default clock'),
                _('Right of default clock'),
            ]),
        });
        const initialPosIndex = Math.max(
            0,
            POSITION_VALUES.indexOf(settings.get_string('position') as ClockPosition),
        );
        positionRow.selected = initialPosIndex;
        placementGroup.add(positionRow);

        // 4. Display & Formatting Group
        const formatGroup = new Adw.PreferencesGroup({
            title: _('Display and Formatting'),
        });
        page.add(formatGroup);

        const showLabelRow = new Adw.SwitchRow({
            title: _('Show Place or Timezone Label'),
            subtitle: _('Display a label alongside the time (e.g. New York 04:30 AM)'),
        });
        settings.bind('show-label', showLabelRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        formatGroup.add(showLabelRow);

        const labelModeRow = new Adw.ComboRow({
            title: _('Label Style'),
            model: Gtk.StringList.new([
                _('City name (e.g. New York)'),
                _('Timezone abbreviation (e.g. EST)'),
                _('Custom text'),
            ]),
        });
        const initialLabelModeIndex = Math.max(
            0,
            LABEL_MODE_VALUES.indexOf(settings.get_string('label-mode') as LabelMode),
        );
        labelModeRow.selected = initialLabelModeIndex;
        formatGroup.add(labelModeRow);

        const customLabelRow = new Adw.EntryRow({
            title: _('Custom Label'),
            text: settings.get_string('custom-label'),
        });
        formatGroup.add(customLabelRow);

        const timeFormatRow = new Adw.ComboRow({
            title: _('Time Format'),
            model: Gtk.StringList.new([
                _('Follow System'),
                _('12-hour (AM/PM)'),
                _('24-hour'),
            ]),
        });
        const initialTimeFormatIndex = Math.max(
            0,
            TIME_FORMAT_VALUES.indexOf(settings.get_string('time-format') as TimeFormatMode),
        );
        timeFormatRow.selected = initialTimeFormatIndex;
        formatGroup.add(timeFormatRow);

        const showSecondsRow = new Adw.SwitchRow({
            title: _('Show Seconds'),
        });
        settings.bind('show-seconds', showSecondsRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        formatGroup.add(showSecondsRow);

        const showDayOffsetRow = new Adw.SwitchRow({
            title: _('Show Day Difference Badge'),
            subtitle: _('Append +1d or -1d when the timezone is on a different date'),
        });
        settings.bind('show-day-offset', showDayOffsetRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        formatGroup.add(showDayOffsetRow);

        // Helpers & live synchronization
        const getClockOptions = (): ClockFormatOptions => {
            const systemClockFormat =
                interfaceSettings.get_string('clock-format') === '12h' ? '12h' : '24h';
            return {
                timezoneId: settings.get_string('timezone'),
                showLabel: settings.get_boolean('show-label'),
                labelMode: settings.get_string('label-mode') as LabelMode,
                customLabel: settings.get_string('custom-label'),
                timeFormat: settings.get_string('time-format') as TimeFormatMode,
                systemClockFormat,
                showSeconds: settings.get_boolean('show-seconds'),
                showDayOffset: settings.get_boolean('show-day-offset'),
            };
        };

        const syncControlsSensitivity = (): void => {
            const showLabel = settings.get_boolean('show-label');
            const labelMode = settings.get_string('label-mode') as LabelMode;
            labelModeRow.sensitive = showLabel;
            customLabelRow.visible = showLabel && labelMode === 'custom';
        };

        const refreshPreviewAndRow = (): void => {
            const options = getClockOptions();
            const now = GLib.DateTime.new_now_local();
            const panelParts = formatPanelClock(options, now);
            const popoverDetails = formatPopoverDetails(options, now);

            previewPillLabel.label = panelParts.fullText;
            previewMetaLabel.label = `${popoverDetails.date} · ${popoverDetails.meta}`;

            const entry = findTimezoneEntry(options.timezoneId);
            const targetNow = toTargetDateTime(now, options.timezoneId);
            const offset = formatUtcOffset(targetNow.get_utc_offset());
            const countrySummary = entry.countries.slice(0, 2).join(', ');

            timezoneRow.subtitle = countrySummary
                ? `${entry.city}, ${countrySummary} · ${entry.id} (${offset})`
                : `${entry.id} (${offset})`;
        };

        let previewTimeoutId: number | null = null;
        const schedulePreviewTick = (): void => {
            if (previewTimeoutId !== null) {
                GLib.Source.remove(previewTimeoutId);
                previewTimeoutId = null;
            }

            const showSeconds = settings.get_boolean('show-seconds');
            const now = GLib.DateTime.new_now_local();
            const delaySeconds = showSeconds ? 1 : Math.max(1, 60 - now.get_second());

            previewTimeoutId = GLib.timeout_add_seconds(
                GLib.PRIORITY_DEFAULT,
                delaySeconds,
                () => {
                    previewTimeoutId = null;
                    refreshPreviewAndRow();
                    schedulePreviewTick();
                    return GLib.SOURCE_REMOVE;
                },
            );
        };

        // UI -> GSettings bindings
        timezoneRow.connect('activated', () => {
            const options = getClockOptions();
            const effectiveFormat = getEffectiveTimeFormat(
                options.timeFormat,
                options.systemClockFormat,
            );
            presentTimezonePicker(window, catalog, options.timezoneId, effectiveFormat, tzId => {
                settings.set_string('timezone', tzId);
            });
        });

        positionRow.connect('notify::selected', () => {
            const selected = POSITION_VALUES[positionRow.selected] ?? 'right';
            if (settings.get_string('position') !== selected)
                settings.set_string('position', selected);
        });

        labelModeRow.connect('notify::selected', () => {
            const selected = LABEL_MODE_VALUES[labelModeRow.selected] ?? 'city';
            if (settings.get_string('label-mode') !== selected)
                settings.set_string('label-mode', selected);
        });

        customLabelRow.connect('changed', () => {
            if (settings.get_string('custom-label') !== customLabelRow.text)
                settings.set_string('custom-label', customLabelRow.text);
        });

        timeFormatRow.connect('notify::selected', () => {
            const selected = TIME_FORMAT_VALUES[timeFormatRow.selected] ?? 'system';
            if (settings.get_string('time-format') !== selected)
                settings.set_string('time-format', selected);
        });

        // GSettings -> UI sync
        const settingsSignalId = settings.connect('changed', (_s, key: string) => {
            if (key === 'position') {
                const idx = POSITION_VALUES.indexOf(settings.get_string('position') as ClockPosition);
                if (idx >= 0 && positionRow.selected !== idx)
                    positionRow.selected = idx;
            } else if (key === 'label-mode') {
                const idx = LABEL_MODE_VALUES.indexOf(settings.get_string('label-mode') as LabelMode);
                if (idx >= 0 && labelModeRow.selected !== idx)
                    labelModeRow.selected = idx;
            } else if (key === 'custom-label') {
                const val = settings.get_string('custom-label');
                if (customLabelRow.text !== val)
                    customLabelRow.text = val;
            } else if (key === 'time-format') {
                const idx = TIME_FORMAT_VALUES.indexOf(settings.get_string('time-format') as TimeFormatMode);
                if (idx >= 0 && timeFormatRow.selected !== idx)
                    timeFormatRow.selected = idx;
            } else if (key === 'show-seconds') {
                schedulePreviewTick();
            }

            syncControlsSensitivity();
            refreshPreviewAndRow();
        });

        const interfaceSignalId = interfaceSettings.connect('changed::clock-format', () => {
            refreshPreviewAndRow();
        });

        window.connect('close-request', () => {
            cancellable.cancel();
            if (previewTimeoutId !== null) {
                GLib.Source.remove(previewTimeoutId);
                previewTimeoutId = null;
            }
            settings.disconnect(settingsSignalId);
            interfaceSettings.disconnect(interfaceSignalId);
            return false;
        });

        syncControlsSensitivity();
        refreshPreviewAndRow();
        schedulePreviewTick();
    }
}
