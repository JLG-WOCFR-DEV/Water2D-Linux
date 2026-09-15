"""Create a handoff snapshot; run only through Portly in the repository root."""
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile
from datetime import datetime, timezone

ROOT = Path.cwd()
HERE = ROOT / 'docs/reviews/2026-09-13-cursor-handoff'
PREFIX = HERE.relative_to(ROOT).as_posix() + '/'

def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)

def entry(path):
    data = path.read_bytes()
    return {'path': path.relative_to(ROOT).as_posix(), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}

def names(data):
    return [p for p in data.decode().split('\0') if p]

base = git('rev-parse', 'HEAD').decode().strip()
tracked = names(git('diff', 'HEAD', '--name-only', '-z'))
new = [p for p in names(git('ls-files', '--others', '--exclude-standard', '-z'))
       if not p.startswith(('.impeccable/', PREFIX))]
for name in tracked + new:
    if not (ROOT / name).is_file():
        raise RuntimeError('Snapshot requires a regular existing file: ' + name)

patch = git('diff', 'HEAD', '--binary')
(HERE / 'checkpoint.patch.gz').write_bytes(gzip.compress(patch, mtime=0))
with tarfile.open(HERE / 'checkpoint-new-files.tar.gz', 'w:gz') as archive:
    for name in sorted(new):
        archive.add(ROOT / name, arcname=name, recursive=False)
dist = sorted(p for p in (ROOT / 'dist').rglob('*') if p.is_file())
with tarfile.open(HERE / 'checkpoint-dist.tar.gz', 'w:gz') as archive:
    for path in dist:
        archive.add(path, arcname=path.relative_to(ROOT), recursive=False)

files = [entry(ROOT / name) for name in sorted(set(tracked + new))]
dist_files = [entry(path) for path in dist]
with tempfile.TemporaryDirectory(prefix='water2d-handoff-', dir='/private/tmp') as temp:
    target = Path(temp)
    for name in tracked:
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(git('show', base + ':' + name))
    subprocess.run(['git', 'apply', '-'], input=patch, cwd=target, check=True)
    for archive_name in ['checkpoint-new-files.tar.gz', 'checkpoint-dist.tar.gz']:
        with tarfile.open(HERE / archive_name, 'r:gz') as archive:
            # Archives contain only the explicit project file list above.
            for member in archive.getmembers():
                if member.name.startswith('/') or '..' in Path(member.name).parts or not member.isfile():
                    raise RuntimeError('Unsafe archive entry: ' + member.name)
                destination = target / member.name
                destination.parent.mkdir(parents=True, exist_ok=True)
                destination.write_bytes(archive.extractfile(member).read())
    for file in files + dist_files:
        digest = hashlib.sha256((target / file['path']).read_bytes()).hexdigest()
        if digest != file['sha256']:
            raise RuntimeError('Reconstruction mismatch: ' + file['path'])

(HERE / 'git-status.txt').write_bytes(git('status', '--short'))
support = [entry(HERE / name) for name in ['README.md', 'verify-checkpoint.mjs', 'build-checkpoint.py', 'git-status.txt']]
manifest = {
    'schemaVersion': 1,
    'createdAt': datetime.now(timezone.utc).isoformat(),
    'baseHead': base,
    'branch': git('branch', '--show-current').decode().strip(),
    'handoff': 'L3 delivered locally; stop Codex, Cursor/Grok starts L4. L4 has no implementation patch.',
    'excludedPreexisting': ['.impeccable/'],
    'trackedCount': len(tracked), 'newCount': len(new),
    'files': files, 'distFiles': dist_files,
    'archives': [entry(HERE / name) for name in ['checkpoint.patch.gz', 'checkpoint-new-files.tar.gz', 'checkpoint-dist.tar.gz']],
    'supportFiles': support,
    'reconstruction': {'ok': True, 'method': 'git show base files, git apply binary diff, extract explicit new/dist files, compare SHA-256', 'comparedFiles': len(files) + len(dist_files)},
}
(HERE / 'checkpoint-manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
print(f'Checkpoint created and reconstructed: {len(files)} workspace files, {len(dist_files)} dist files.')
