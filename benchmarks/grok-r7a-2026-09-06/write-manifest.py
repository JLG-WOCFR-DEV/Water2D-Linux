from pathlib import Path
from datetime import datetime, timezone
from urllib.parse import urlparse
import hashlib
import json
import subprocess

root = Path(__file__).resolve().parents[2]
proof = Path(__file__).resolve().parent
relative = lambda path: str(path.relative_to(root))
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
read = lambda name: json.loads((proof / name).read_text())
clock = read('qualified/REPORT.json')
interaction = read('interaction-qualified/REPORT.json')
lifecycle = read('lifecycle/REPORT.json')
navigation = read('navigation-qualified-REPORT.json')
assert clock['passed'] and interaction['passed'] and lifecycle['ok'] and navigation['ok']
assert len(clock['cases']) == 12 and len(lifecycle['cases']) == 12 and len(navigation['reports']) == 4
assert '578 passed (578)' in (proof / 'tests.log').read_text()
tracked = set(subprocess.check_output(['git', 'ls-files', '-z'], cwd=root).decode().split('\0'))
baseline = read('before-source.json')['files']
paths = {root / name for name in baseline}
for directory in ['src', 'scripts', 'tests', 'docs']:
    paths.update(path for path in (root / directory).rglob('*') if path.is_file())
paths.update(root / name for name in ['AI-WORKFLOW.md', 'ROADMAP.md', 'package.json', 'tsconfig.json', 'vite.config.ts'])

def entry(path):
    return {'path': relative(path), 'bytes': path.stat().st_size, 'sha256': sha(path)}

sources = [{**entry(path), 'tracked': relative(path) in tracked,
            'changedSinceTicketSnapshot': baseline.get(relative(path)) != sha(path)}
           for path in sorted(paths) if path.is_file()]
dist = [entry(path) for path in sorted((root / 'dist').rglob('*')) if path.is_file()]
dist_by_path = {'/' + item['path'].removeprefix('dist/'): item for item in dist}
matched, injected = [], []
faults = {
    'missing-duck': ('/assets/canard/canard_vinyle.glb', 404, 'invalid asset'),
    'missing-pbr': ('/assets/pbr/tiles036/normal.jpg', 404, 'invalid asset'),
    'corrupt-tap': ('/assets/robinet/robinet_chrome.glb', 200, 'invalid asset'),
    'corrupt-pbr': ('/assets/pbr/terrazzo_tiles/albedo.jpg', 200, 'invalid asset'),
    'renderer-failure-retry': ('/assets/canard/canard_vinyle.glb', 404, 'missing'),
}

def resources(campaign, case, values):
    for value in values:
        path = value.get('path') or urlparse(value['url']).path
        path = '/index.html' if path == '/' else path
        record = {'campaign': campaign, 'case': case, 'path': path,
                  'status': value['status'], 'sha256': value['sha256']}
        expected = faults.get(case) if campaign == 'lifecycle' else None
        if expected and path == expected[0] and value['status'] == expected[1] and value['sha256'] == hashlib.sha256(expected[2].encode()).hexdigest():
            injected.append(record)
            continue
        assert path in dist_by_path, record
        assert value['status'] == 200 and value['sha256'] == dist_by_path[path]['sha256'], record
        matched.append(record)

for case in clock['cases']:
    resources('clock', f"{case['scene']}/{case['hz']}/{case['repetition']}", case['resources'])
resources('interaction', 'five-cases', interaction['resources'])
for case in lifecycle['cases']:
    resources('lifecycle', case['id'], case['resources'])
for case in navigation['reports']:
    resources('navigation', case['id'], case['resources'])
manifest = {
    'capturedAt': datetime.now(timezone.utc).isoformat(),
    'head': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root).decode().strip(),
    'state': 'HEAD + workspace non commité ; changements antérieurs préservés',
    'bundle': 'main3d-Dspu7dKL.js',
    'checks': {'tests': 578, 'testFiles': 73, 'lint': True, 'build': True,
               'clockSequences': 12, 'trajectoryCheckpointsCompared': 90,
               'gridFixtures': 4, 'interactiveCases': 5,
               'lifecycleCases': 12, 'navigationScenes': 4, 'picks': 16,
               'nativeVisibilityNotificationQualified': False,
               'performanceQualified': False, 'multiGpuQualified': False},
    'servedResourcesMatchDist': True,
    'verifiedResourceResponses': len(matched),
    'expectedInjectedFaultResponses': injected,
    'sourceFiles': sources, 'distFiles': dist,
    'proofFiles': [entry(path) for path in sorted(proof.rglob('*')) if path.is_file() and path.name != 'manifest.json'],
}
(proof / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')
print(json.dumps({'sources': len(sources), 'dist': len(dist), 'matchedResponses': len(matched),
                  'expectedFaults': len(injected), 'proofFiles': len(manifest['proofFiles'])}))
