#!/bin/bash
# Abre la app en un iPhone simulado, lee la foto de prueba y guarda capturas y resultado.
set -euo pipefail
mkdir -p capturas
xcodebuild -project Cesta.xcodeproj -scheme Cesta -configuration Debug -sdk iphonesimulator \
  -destination "generic/platform=iOS Simulator" -derivedDataPath build-sim CODE_SIGNING_ALLOWED=NO -quiet build
id=$(xcrun simctl list devices available | grep -E '^ +iPhone' | grep -oE '[0-9A-F-]{36}' | tail -1)
xcrun simctl bootstatus "$id" -b
xcrun simctl install "$id" build-sim/Build/Products/Debug-iphonesimulator/Cesta.app
app=com.aezefla.cesta
xcrun simctl launch "$id" $app; sleep 12; xcrun simctl io "$id" screenshot capturas/1-inicio.png
xcrun simctl launch --terminate-running-process "$id" $app -demo; sleep 8; xcrun simctl io "$id" screenshot capturas/2-ejemplo.png
xcrun simctl ui "$id" appearance dark
xcrun simctl launch --terminate-running-process "$id" $app; sleep 6; xcrun simctl io "$id" screenshot capturas/2b-oscuro.png
xcrun simctl launch --terminate-running-process "$id" $app -demo -graficos; sleep 8; xcrun simctl io "$id" screenshot capturas/2c-graficos.png
xcrun simctl launch --terminate-running-process "$id" $app -ticket "$PWD/tests/ticket.jpg"; sleep 40
xcrun simctl io "$id" screenshot capturas/3-ticket.png
cp "$(xcrun simctl get_app_container "$id" $app data)/Documents/prueba.json" capturas/ && cat capturas/prueba.json
xcrun simctl launch --terminate-running-process "$id" $app -ticket "$PWD/tests/ticket.pdf"; sleep 30
cp "$(xcrun simctl get_app_container "$id" $app data)/Documents/prueba.json" capturas/prueba-pdf.json && cat capturas/prueba-pdf.json
xcrun simctl io "$id" screenshot capturas/4-pdf.png
