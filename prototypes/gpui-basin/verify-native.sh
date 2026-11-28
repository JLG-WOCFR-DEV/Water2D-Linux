#!/usr/bin/env bash
# Run with Portly on a Linux Wayland workstation with Xwayland and xdotool.
set -euo pipefail
cd "$(dirname "$0")"
bin="${CARGO_TARGET_DIR:-$PWD/target}/debug/water-basin"
evidence="${BASIN_EVIDENCE:-}"
work=$(mktemp -d)
app_pid=
display_pid=
cleanup() {
  for pid in "$app_pid" "$display_pid"; do
    if [[ -n "$pid" ]]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
  done
  rm -rf "$work"
}
trap cleanup EXIT
test "$("$bin" --replay)" = 'false/true/3/23/true/1'

# Each run has its own authenticated display. Pointer actions stay inside it.
for number in {180..249}; do
  [[ -e "/tmp/.X11-unix/X$number" || -e "/tmp/.X$number-lock" ]] || break
done
export XAUTHORITY="$work/auth"
touch "$XAUTHORITY"
xauth add ":$number" . "$(mcookie)"
Xwayland ":$number" -noreset -geometry 940x620 -nolisten tcp -auth "$XAUTHORITY" >"$work/display.log" 2>&1 &
display_pid=$!
export DISPLAY=":$number"
for _ in {1..100}; do
  kill -0 "$display_pid" || { cat "$work/display.log"; exit 1; }
  if xdotool getdisplaygeometry >/dev/null 2>&1; then break; fi
  sleep .1
done
env BASIN_TRACE_PRESENT=1 GPUI_X11_SCALE_FACTOR=1 "$bin" >"$work/app.log" 2>&1 &
app_pid=$!
wait_for_log() {
  local line="$1" offset="$2"
  for _ in {1..180}; do
    kill -0 "$app_pid" || { cat "$work/app.log"; return 1; }
    if tail -n "+$offset" "$work/app.log" | grep -F "$line" >/dev/null; then return; fi
    sleep .2
  done
  cat "$work/app.log"
  echo "Commande absente du journal : $line" >&2
  return 1
}
wait_for_log 'viewport ' 1
win=$(xdotool search --onlyvisible --pid "$app_pid" | head -1)
xdotool windowfocus "$win"
sleep 1
click() {
  local start
  start=$(($(wc -l <"$work/app.log")+1))
  xdotool mousemove --window "$win" "$1" "$2"
  sleep .12
  xdotool click 1
  wait_for_log "commande $3 " "$start"
}
wait_for_present() {
  local revision
  revision=$(sed -n 's/.*révision=\([0-9][0-9]*\)$/\1/p' "$work/app.log" | tail -1)
  wait_for_log "present revision=$revision reset=$1 steps=$2 underwater=$3 settled=true" 1
}
capture() {
  # Wait for the GPUI text associated with this state to reach the X drawable.
  for _ in {1..40}; do
    import -window "$win" "$work/$1.png"
    magick "$work/$1.png" -gravity east -crop 220x580+0+0 +repage -resize 150% "$work/inspector.png"
    if [[ -n "${BASIN_WEB_FRAMES:-}" ]]; then
      case "$1" in
        calm) reference=calm-web ;;
        surface-linux) reference=surface-web ;;
        underwater-linux) reference=underwater-web ;;
      esac
      magick "$work/$1.png" -crop 680x580+0+0 +repage "$work/native-view.png"
      magick "$BASIN_WEB_FRAMES/$reference.png" -crop 680x580+0+0 +repage "$work/web-view.png"
      difference=$(magick compare -metric RMSE "$work/native-view.png" "$work/web-view.png" null: 2>&1 || true)
      if ! awk -F'[()]' '{exit !(NF>=3 && $2+0 < .002)}' <<<"$difference"; then sleep .3; continue; fi
      echo "$1, écart RMS avec la vue WebGPU : $difference"
    fi
    if [[ "$1" == surface-linux ]]; then
      # The stirred run and control have the same camera, seed and tick count.
      magick "$work/$1.png" -crop 680x580+0+0 +repage "$work/stirred.png"
      magick "$work/calm.png" -crop 680x580+0+0 +repage "$work/control.png"
      changed=$(magick "$work/stirred.png" "$work/control.png" -compose difference -composite -colorspace gray -threshold 3% -format '%[fx:round(mean*w*h)]' info:)
      if (( changed < 75 )); then sleep .3; continue; fi
      echo "Pixels modifiés par le remous au-delà de 3 % : $changed"
    fi
    if [[ "$1" == underwater-linux ]]; then
      # The GPUI inspector and the Vulkan drawable present independently.
      # Require the pixels in the basin itself to change before saving this view.
      magick "$work/$1.png" -crop 680x580+0+0 +repage "$work/viewport.png"
      magick "$work/surface-linux.png" -crop 680x580+0+0 +repage "$work/above.png"
      delta=$(magick compare -metric RMSE "$work/above.png" "$work/viewport.png" null: 2>&1 || true)
      if ! awk -F'[()]' '{exit !($2+0 > .09)}' <<<"$delta"; then sleep .3; continue; fi
    fi
    if tesseract "$work/inspector.png" stdout --psm 6 2>/dev/null | grep -iq "$2"; then
      [[ -z "$evidence" ]] || cp "$work/$1.png" "$evidence/$1.png"
      return
    fi
    sleep .3
  done
  [[ -z "$evidence" ]] || cp "$work/$1.png" "$evidence/failed-$1.png"
  tesseract "$work/inspector.png" stdout --psm 6 2>/dev/null
  cat "$work/app.log"
  echo "Affichage attendu : $2" >&2
  return 1
}
if [[ -n "${BASIN_BOTTLE_QA:-}" ]]; then
  click 775 566 Bottle
  for _ in {1..10}; do click 782 110 'Tilt(15)'; done
  # Check visible water at tray height, below every point of the bottle.
  for _ in {1..500}; do
    import -window "$win" "$work/bottle.png"
    pixels=$(magick "$work/bottle.png" -crop 680x32+0+530 +repage -fx 'g-r>.18?1:0' -format '%[fx:round(mean*w*h)]' info:)
    if (( pixels > 100 )); then break; fi
    sleep .2
  done
  (( pixels > 100 ))
  echo "Pixels d’eau au fond du bac : $pixels"
  cp "$work/bottle.png" "$BASIN_BOTTLE_QA/linux.png"
  click 721 110 'Tilt(-15)'
  click 770 150 Upright
  click 770 194 Bottle
  exit 0
fi
if [[ -n "${BASIN_SLOSH_QA:-}" ]]; then
  click 770 529 Slosh
  click 780 241 TogglePause
  click 780 241 TogglePause
  # A full twelve seconds of simulated tank time on the workstation.
  for _ in {1..2000}; do
    kill -0 "$app_pid" || { cat "$work/app.log"; exit 1; }
    if grep -q '^slosh samples ' "$work/app.log"; then break; fi
    sleep .2
  done
  wait_for_log 'slosh samples ' 1
  for _ in {1..25}; do
    import -window "$win" "$work/tank.png"
    magick "$work/tank.png" -crop 220x580+680+0 +repage -resize 150% "$work/inspector.png"
    if tesseract "$work/inspector.png" stdout --psm 6 2>/dev/null | grep -qi '12.00'; then break; fi
    sleep .25
  done
  tesseract "$work/inspector.png" stdout --psm 6 2>/dev/null | grep -i '12.00'
  if [[ -n "$evidence" ]]; then
    cp "$work/tank.png" "$evidence/tank-linux.png"
    sed -n 's/^slosh samples //p' "$work/app.log" | tail -1 > "$evidence/tank-native.json"
  fi
  click 780 285 ReplaySlosh
  click 780 328 Slosh
  exit 0
fi
click 20 20 'Pick(false)'
click 340 290 'Pick(true)'
click 750 256 'Waves(1)'
click 720 356 'Orbit(-1)'
click 720 398 TogglePause
click 820 486 ResetWater
for _ in {1..4}; do click 830 398 SingleStep; done
wait_for_present 1 8 false
capture calm 'Canard en vinyle'
click 820 486 ResetWater
wait_for_present 2 0 false
click 725 486 Splash
for _ in {1..4}; do click 830 398 SingleStep; done
wait_for_present 2 8 false
capture surface-linux 'Canard en vinyle'
click 780 441 Dive
wait_for_present 2 8 true
capture underwater-linux 'Revenir en surface'
click 780 441 Dive
click 20 20 'Pick(false)'
xdotool windowsize "$win" 780 510
sleep 1
click 280 255 'Pick(true)'
click 605 397 TogglePause
cat "$work/app.log"
