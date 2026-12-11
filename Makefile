UUID := additional-timezone-clock@puyanfar.github.io

.PHONY: typecheck build test pack install enable disable prefs devkit clean

typecheck:
	npm run typecheck

build:
	npm run build

test:
	npm test

pack:
	npm run pack

install:
	npm run install-ext

enable:
	gnome-extensions enable $(UUID)

disable:
	gnome-extensions disable $(UUID)

prefs:
	gnome-extensions prefs $(UUID)

devkit:
	dbus-run-session -- gnome-shell --devkit

clean:
	npm run clean
