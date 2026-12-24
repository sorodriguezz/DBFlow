#!/usr/bin/env bash
# Runs a command on Linux with a credential store open, for a machine that has no desktop session.
#   scripts/with-keyring.sh <command> [arguments]
set -euo pipefail

exec dbus-run-session -- bash -euo pipefail -c '
  printf "\n" | gnome-keyring-daemon --unlock --components=secrets > /dev/null
  "$@"' with-keyring "$@"
