#!/bin/bash
set -euo pipefail
packet_dir="$(cd -- "$(dirname -- "$0")" && pwd)"
if [[ "${1:-}" == "--worker" ]]; then
  task_dir="$2"
  /Users/legoussejerome/.grok/bin/grok --cwd "$task_dir" --tools "" --deny "*" --permission-mode dontAsk --no-subagents --disable-web-search --verbatim --reasoning-effort low --max-turns 1 --output-format streaming-json --prompt-file "$packet_dir/prompt.txt" > "$task_dir/events.jsonl" 2> "$task_dir/stderr.log"
  python3 "$packet_dir/collect.py" "$task_dir" "$packet_dir"
  exit 0
fi
portly status
task_dir="$(mktemp -d /private/tmp/water2d-aq27-g5.XXXXXX)"
job_id="$(portly temp "bash '$packet_dir/run.sh' --worker '$task_dir'" --name water2d-grok-aq27-g5 --path "$task_dir" --timeout 10m)"
printf '%s\n' "$job_id" > "$packet_dir/job-id.txt"
printf 'Mission AQ27-G5 : %s\n' "$job_id"
portly wait "$job_id"
