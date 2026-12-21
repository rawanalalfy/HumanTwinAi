#!/usr/bin/env bash
# Runs the five end-to-end flows in order on one device, stopping at the first failure.
# Maestro runs a folder's flows in no fixed order, and these flows build on each other, so run them one by one.
# Usage: JAVA_HOME=<jdk 17+> apps/mobile/.maestro/run.sh <simulator UDID> [maestro binary]
set -euo pipefail
cd "$(dirname "$0")"
DEVICE="${1:?simulator or device id}"
MAESTRO="${2:-maestro}"
for f in 01_sign_up 02_meal 03_suggest 04_twin_lab_body 05_privacy_and_delete; do
  "$MAESTRO" --device "$DEVICE" test "$f.yaml"
done
