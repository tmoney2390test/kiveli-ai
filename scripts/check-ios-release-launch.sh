#!/usr/bin/env bash
set -euo pipefail

app_path=$1
diagnostics="${RUNNER_TEMP:?}/kivelli-launch-diagnostics"
mkdir -p "$diagnostics"

device_id=$(xcrun simctl list devices available --json | jq -r '
  .devices | to_entries | reverse | map(select(.key | contains("SimRuntime.iOS")))[]
  | .value[] | select(.name | startswith("iPad")) | .udid' | sed -n '1p')
if [[ -z "$device_id" ]]; then
  echo 'No available iPad simulator.' >&2
  exit 1
fi

capture_logs() {
  xcrun simctl spawn "$device_id" log show --last 5m --style compact \
    --predicate 'process == "KivelliAI" OR (eventMessage CONTAINS "app.kivelli" AND (process == "SpringBoard" OR process == "runningboardd"))' \
    > "$diagnostics/device.log" 2>&1 || true
}
trap capture_logs EXIT

xcrun simctl boot "$device_id"
xcrun simctl bootstatus "$device_id" -b
xcrun simctl install "$device_id" "$app_path"
xcrun simctl launch "$device_id" app.kivelli

cat > "$RUNNER_TEMP/read-ios-screen.swift" <<'SWIFT'
import Foundation
import Vision

let image = URL(fileURLWithPath: CommandLine.arguments[1])
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(url: image).perform([request])
for result in request.results ?? [] {
    if let text = result.topCandidates(1).first?.string {
        print(text)
    }
}
SWIFT

swiftc "$RUNNER_TEMP/read-ios-screen.swift" -o "$RUNNER_TEMP/read-ios-screen"
deadline=$((SECONDS + 45))
while (( SECONDS < deadline )); do
  xcrun simctl io "$device_id" screenshot "$diagnostics/welcome.png"
  "$RUNNER_TEMP/read-ios-screen" "$diagnostics/welcome.png" > "$diagnostics/screen.txt"
  if rg -qi 'get started' "$diagnostics/screen.txt" && rg -qi 'sign in' "$diagnostics/screen.txt"; then
    echo 'The iPad release reached the signed-out welcome screen.'
    exit 0
  fi
  sleep 3
done

echo 'The iPad release did not reach the welcome screen.' >&2
cat "$diagnostics/screen.txt" >&2
exit 1
