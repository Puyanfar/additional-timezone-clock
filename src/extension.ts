// SPDX-License-Identifier: GPL-3.0-or-later

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {
    formatPanelClock,
    formatPopoverDetails,
    type ClockFormatOptions,
    type ClockPosition,
    type LabelMode,
    type PanelClockParts,
    type PopoverClockDetails,
    type TimeFormatMode,
} from './lib/clockFormatter.js';
import {loadTimezoneCatalog} from './lib/timezones.js';

class AdditionalTimezoneIndicator extends PanelMenu.Button {
    static {
        GObject.registerClass(this);
    }

    private _placeLabel: St.Label;
    private _timeLabel: St.Label;
    private _dayBadgeLabel: St.Label;

    private _popoverTitleLabel: St.Label;
    private _popoverTimeLabel: St.Label;
    private _popoverDateLabel: St.Label;
    private _popoverMetaLabel: St.Label;

    private _menuOpenSignalId: number | null = null;
    private _onOpenCallback: () => void;

    constructor(onOpenPreferences: () => void, onMenuOpened: () => void) {
        super(0.5, _('Additional Timezone Clock'), false);

        this._onOpenCallback = onMenuOpened;

        const panelBox = new St.BoxLayout({
            style_class: 'atc-panel-box',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._placeLabel = new St.Label({
            style_class: 'atc-place-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._timeLabel = new St.Label({
            style_class: 'atc-time-label',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._dayBadgeLabel = new St.Label({
            style_class: 'atc-day-badge',
            y_align: Clutter.ActorAlign.CENTER,
        });

        panelBox.add_child(this._placeLabel);
        panelBox.add_child(this._timeLabel);
        panelBox.add_child(this._dayBadgeLabel);
        this.add_child(panelBox);

        const infoItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
            style_class: 'atc-popover-item',
        });

        const infoBox = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'atc-popover-box',
            x_expand: true,
        });

        this._popoverTitleLabel = new St.Label({
            style_class: 'atc-popover-title',
            x_expand: true,
        });
        this._popoverTimeLabel = new St.Label({
            style_class: 'atc-popover-time',
            x_expand: true,
        });
        this._popoverDateLabel = new St.Label({
            style_class: 'atc-popover-date',
            x_expand: true,
        });
        this._popoverMetaLabel = new St.Label({
            style_class: 'atc-popover-meta',
            x_expand: true,
        });

        infoBox.add_child(this._popoverTitleLabel);
        infoBox.add_child(this._popoverTimeLabel);
        infoBox.add_child(this._popoverDateLabel);
        infoBox.add_child(this._popoverMetaLabel);
        infoItem.add_child(infoBox);

        const menu = this.menu as PopupMenu.PopupMenu;
        menu.addMenuItem(infoItem);
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        const prefsItem = new PopupMenu.PopupMenuItem(_('Preferences…'));
        prefsItem.connect('activate', () => {
            onOpenPreferences();
        });
        menu.addMenuItem(prefsItem);

        this._menuOpenSignalId = menu.connect('open-state-changed', (_menu, isOpen: boolean) => {
            if (isOpen)
                this._onOpenCallback();
        });
    }

    updatePanel(parts: PanelClockParts): void {
        const hasLabel = parts.label.length > 0;
        this._placeLabel.text = parts.label;
        this._placeLabel.visible = hasLabel;

        this._timeLabel.text = parts.time;

        const hasBadge = parts.dayBadge.length > 0;
        this._dayBadgeLabel.text = parts.dayBadge;
        this._dayBadgeLabel.visible = hasBadge;

        this.accessible_name = parts.fullText;
    }

    updatePopover(details: PopoverClockDetails): void {
        this._popoverTitleLabel.text = details.title;
        this._popoverTimeLabel.text = details.time;
        this._popoverDateLabel.text = details.date;
        this._popoverMetaLabel.text = details.meta;
    }

    isPopoverOpen(): boolean {
        return (this.menu as PopupMenu.PopupMenu).isOpen;
    }

    override destroy(): void {
        if (this._menuOpenSignalId !== null) {
            (this.menu as PopupMenu.PopupMenu).disconnect(this._menuOpenSignalId);
            this._menuOpenSignalId = null;
        }
        super.destroy();
    }
}

export default class AdditionalTimezoneClockExtension extends Extension {
    private _settings: Gio.Settings | null = null;
    private _interfaceSettings: Gio.Settings | null = null;
    private _wallClock: GnomeDesktop.WallClock | null = null;
    private _indicator: AdditionalTimezoneIndicator | null = null;

    private _settingsSignalIds: number[] = [];
    private _interfaceSignalId: number | null = null;
    private _wallClockSignalId: number | null = null;
    private _timeoutId: number | null = null;
    private _cancellable: Gio.Cancellable | null = null;

    override enable(): void {
        this._cancellable = new Gio.Cancellable();
        this._settings = this.getSettings();
        this._interfaceSettings = new Gio.Settings({
            schema_id: 'org.gnome.desktop.interface',
        });
        this._wallClock = new GnomeDesktop.WallClock();

        this._settingsSignalIds = [
            this._settings.connect('changed::position', () => {
                this._rebuildIndicator();
            }),
            this._settings.connect('changed::show-seconds', () => {
                this._refresh();
                this._scheduleNextTick();
            }),
            this._settings.connect('changed::timezone', () => this._refresh()),
            this._settings.connect('changed::show-label', () => this._refresh()),
            this._settings.connect('changed::label-mode', () => this._refresh()),
            this._settings.connect('changed::custom-label', () => this._refresh()),
            this._settings.connect('changed::time-format', () => this._refresh()),
            this._settings.connect('changed::show-day-offset', () => this._refresh()),
        ];

        this._interfaceSignalId = this._interfaceSettings.connect('changed::clock-format', () => {
            this._refresh();
        });

        this._wallClockSignalId = this._wallClock.connect('notify::clock', () => {
            this._refresh();
            this._scheduleNextTick();
        });

        this._addIndicator();
        this._refresh();
        this._scheduleNextTick();

        loadTimezoneCatalog(this._cancellable)
            .then(() => {
                if (this._indicator)
                    this._refresh();
            })
            .catch(() => {
                // Ignore cancellation on disable; fallback city labels remain available.
            });
    }

    override disable(): void {
        if (this._cancellable) {
            this._cancellable.cancel();
            this._cancellable = null;
        }

        if (this._timeoutId !== null) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = null;
        }

        if (this._wallClock && this._wallClockSignalId !== null) {
            this._wallClock.disconnect(this._wallClockSignalId);
            this._wallClockSignalId = null;
        }
        this._wallClock = null;

        if (this._interfaceSettings && this._interfaceSignalId !== null) {
            this._interfaceSettings.disconnect(this._interfaceSignalId);
            this._interfaceSignalId = null;
        }
        this._interfaceSettings = null;

        if (this._settings) {
            for (const signalId of this._settingsSignalIds)
                this._settings.disconnect(signalId);
        }
        this._settingsSignalIds = [];
        this._settings = null;

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    private _getClockOptions(): ClockFormatOptions {
        const settings = this._settings!;
        const systemClockFormat =
            this._interfaceSettings?.get_string('clock-format') === '12h' ? '12h' : '24h';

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
    }

    private _getInsertIndex(position: ClockPosition): number {
        const dateMenu = Main.panel.statusArea['dateMenu'] as PanelMenu.Button | undefined;
        const centerBox = (Main.panel as unknown as {_centerBox?: St.BoxLayout})._centerBox;

        if (dateMenu?.container && centerBox) {
            const children = centerBox.get_children();
            const dateMenuIndex = children.indexOf(dateMenu.container);
            if (dateMenuIndex !== -1)
                return position === 'left' ? dateMenuIndex : dateMenuIndex + 1;
        }

        return position === 'left' ? 0 : -1;
    }

    private _addIndicator(): void {
        if (!this._settings)
            return;

        const position = this._settings.get_string('position') as ClockPosition;
        const insertIndex = this._getInsertIndex(position);

        this._indicator = new AdditionalTimezoneIndicator(
            () => this.openPreferences(),
            () => this._refreshPopover(),
        );

        Main.panel.addToStatusArea(this.uuid, this._indicator, insertIndex, 'center');
    }

    private _rebuildIndicator(): void {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
        this._addIndicator();
        this._refresh();
    }

    private _refresh(): void {
        if (!this._indicator || !this._settings)
            return;

        const options = this._getClockOptions();
        const now = GLib.DateTime.new_now_local();

        this._indicator.updatePanel(formatPanelClock(options, now));
        if (this._indicator.isPopoverOpen())
            this._indicator.updatePopover(formatPopoverDetails(options, now));
    }

    private _refreshPopover(): void {
        if (!this._indicator || !this._settings)
            return;

        const options = this._getClockOptions();
        const now = GLib.DateTime.new_now_local();
        this._indicator.updatePopover(formatPopoverDetails(options, now));
    }

    private _scheduleNextTick(): void {
        if (this._timeoutId !== null) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = null;
        }

        if (!this._settings)
            return;

        const showSeconds = this._settings.get_boolean('show-seconds');
        const now = GLib.DateTime.new_now_local();
        const delaySeconds = showSeconds ? 1 : Math.max(1, 60 - now.get_second());

        this._timeoutId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            delaySeconds,
            () => {
                this._timeoutId = null;
                this._refresh();
                this._scheduleNextTick();
                return GLib.SOURCE_REMOVE;
            },
        );
    }
}
