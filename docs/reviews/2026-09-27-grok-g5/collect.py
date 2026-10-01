import json
import sys
from pathlib import Path

task_dir, packet_dir = map(Path, sys.argv[1:])
rows = [json.loads(line) for line in (task_dir / 'events.jsonl').read_text().splitlines() if line.strip()]
answer = ''.join(row['data'] for row in rows if row.get('type') == 'text')
end = next(row for row in rows if row.get('type') == 'end')
metadata = {key: end[key] for key in ('sessionId', 'stopReason', 'num_turns', 'modelUsage') if key in end}
(packet_dir / 'response.txt').write_text(answer)
(packet_dir / 'metadata.json').write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n')
print(answer)
print('\nProposition reçue ; relecture Codex requise avant intégration.')
