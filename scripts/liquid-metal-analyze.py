#!/usr/bin/env python3
"""Analyze xctrace XML exports; run via Portly. All native timestamps are nanoseconds.

Usage: liquid-metal-analyze.py XML_DIRECTORY RECORD.json CPU.json OUTPUT.json
The ledger partitions a common wall-time window, without summing overlapping GPU spans.
"""
import collections
import json
import pathlib
import re
import statistics
import sys
import xml.etree.ElementTree as ET


def read_table(file):
    root = ET.parse(file).getroot()
    refs = {e.get('id'): e for e in root.iter() if e.get('id')}

    def decode(e):
        while e.get('ref'):
            e = refs[e.get('ref')]
        result = {'value': e.text or '', 'fmt': e.get('fmt', ''), 'type': e.tag}
        if e.tag == 'tagged-backtrace' and len(e):
            leaf = e[0]
            while leaf.get('ref'):
                leaf = refs[leaf.get('ref')]
            result['leaf'] = leaf.get('name', '')
        return result

    nodes = [n for n in root.findall('node') if n.find('schema') is not None]
    if len(nodes) != 1:
        raise ValueError(f'Expected exactly one schema in {file}')
    node = nodes[0]
    cols = [c.findtext('mnemonic') for c in node.find('schema').findall('col')]
    return [{k: decode(e) for k, e in zip(cols, row)} for row in node.findall('row')]


def value(row, key):
    return row.get(key, {}).get('value', '')


def fmt(row, key):
    return row.get(key, {}).get('fmt', '')


def pid(row):
    match = re.search(r'\((\d+)\)$', fmt(row, 'process'))
    return int(match[1]) if match else None


def union_ns(intervals):
    total, end = 0, None
    for lo, hi in sorted(intervals):
        total += max(0, hi - max(lo, end if end is not None else lo))
        end = max(hi, end if end is not None else hi)
    return total


def partition(intervals, left, right):
    """Each category is a set, even when encoders, stages or frames overlap within it."""
    events = collections.defaultdict(collections.Counter)
    for lo, hi, category in intervals:
        lo, hi = max(lo, left), min(hi, right)
        if hi > lo:
            events[lo][category] += 1
            events[hi][category] -= 1
    events[left]
    events[right]
    active, totals, previous = collections.Counter(), collections.Counter(), left
    for time, changes in sorted(events.items()):
        categories = tuple(sorted(k for k, count in active.items() if count > 0))
        totals[categories] += time - previous
        active.update(changes)
        previous = time
    assert sum(totals.values()) == right - left
    return totals


def summarize(values):
    values = sorted(values)
    if not values:
        return {'count': 0}
    return {'count': len(values), 'mean': statistics.mean(values), 'p50': statistics.median(values),
            'p95': values[min(len(values) - 1, int(len(values) * .95))], 'max': max(values)}


def category(label):
    for text, name in [('apic substep', 'APIC'), ('water density volume', 'Volume + diffuse'),
                       ('water composite', 'Composite'), ('water splashes', 'Splashes'),
                       ('water taa', 'TAA'), ('water post', 'Post'), ('water tap', 'Tap')]:
        if text in label:
            return name
    return 'Transfers + clears'


def analyze(directory, record, cpu):
    directory = pathlib.Path(directory)
    gpu_pid = next(p['id'] for p in record['processes']['processInfo'] if p['type'] == 'GPU')
    encoders = read_table(directory / 'metal-application-encoders-list.xml')
    encoders = {(pid(r), value(r, 'encoder-id')): r for r in encoders}
    app = read_table(directory / 'metal-application-intervals.xml')
    frame_of_buffer = {}
    for row in app:
        match = re.search(r'P12 frame (\d+)', fmt(row, 'event-label'))
        if pid(row) == gpu_pid and match and value(row, 'cmdbuffer-id') not in ('', '0'):
            key = value(row, 'cmdbuffer-id')
            frame = int(match[1])
            if key in frame_of_buffer and frame_of_buffer[key] != frame:
                raise ValueError('Multiple product frames in one native command buffer')
            frame_of_buffer[key] = frame
    rows = read_table(directory / 'metal-gpu-intervals.xml')
    states = collections.Counter(value(r, 'state') for r in rows)
    depths = collections.Counter(value(r, 'event-depth') for r in rows)
    frames, intervals, native = collections.defaultdict(list), [], []
    missing = collections.Counter()
    for row in rows:
        # Depth also represents overlapping tracks (e.g. a real finish fragment at depth 1).
        # Keep every active interval; category unions below remove nested/duplicate durations.
        if value(row, 'state') != 'Active':
            continue
        lo = int(value(row, 'start'))
        hi = lo + int(value(row, 'duration'))
        process = pid(row)
        encoder = encoders.get((process, value(row, 'encoder-id')))
        frame = frame_of_buffer.get(value(row, 'cmdbuffer-id')) if process == gpu_pid else None
        label = value(encoder, 'encoder-label') if encoder else ''
        if process == gpu_pid:
            name = (category(label) if encoder else 'Unattributed product GPU') if frame is not None else 'Chromium composition / other'
            if not encoder:
                missing['product encoder'] += 1
        else:
            name = 'Other GPU processes' if process else 'Unattributed GPU'
        intervals.append((lo, hi, name))
        detail = {'lo': lo, 'hi': hi, 'category': name, 'channel': value(row, 'channel-name'),
                  'label': label, 'frame': frame, 'buffer': value(row, 'cmdbuffer-id'),
                  'startLatencyNs': int(value(row, 'start-latency') or 0)}
        native.append(detail)
        if frame is not None:
            frames[frame].append(detail)
    watched = {f['id'] for f in cpu['frames']}
    complete = sorted(f for f, events in frames.items() if f in watched and any(
        'finishFs' in e['label'] and e['channel'] == 'Fragment' for e in events))
    if len(complete) < 3:
        raise ValueError('Fewer than three complete watched product frames')
    # Drop trace edges. Frame starts delimit N complete image cycles; native clocks are used throughout.
    selected = complete[1:-1]
    first, last = selected[0], selected[-1]
    if selected != list(range(first, last + 1)):
        raise ValueError('Product frame IDs are not contiguous')
    left = min(e['lo'] for e in frames[first])
    right = min(e['lo'] for e in frames[last])
    count = len(selected) - 1
    totals = partition(intervals, left, right)
    ledger = [{'categories': list(k), 'msPerFrame': n / count / 1e6, 'totalNs': n}
              for k, n in sorted(totals.items(), key=lambda item: -item[1]) if n]
    aggregate = collections.Counter()
    for r in ledger:
        cats = r['categories']
        name = cats[0] if len(cats) == 1 else 'Overlaps' if cats else 'GPU inactive'
        aggregate[name] += r['msPerFrame']
    native_product = [e for e in native if e['frame'] in selected[:-1]]
    inclusive = {name: union_ns([(max(left, e['lo']), min(right, e['hi'])) for e in native
                                if e['category'] == name and e['hi'] > left and e['lo'] < right]) / count / 1e6
                 for name in sorted({e['category'] for e in native})}
    channels = collections.defaultdict(dict)
    for name, channel in sorted({(e['category'], e['channel']) for e in native}):
        channels[name][channel] = union_ns([(max(left, e['lo']), min(right, e['hi'])) for e in native
          if e['category'] == name and e['channel'] == channel and e['hi'] > left and e['lo'] < right]) / count / 1e6
    # Signed gaps distinguish bubbles from overlap; stages are deliberately explicit.
    dependencies = collections.defaultdict(list)
    latencies = collections.defaultdict(list)
    spans = []
    frame_details = []
    for f in selected[:-1]:
        ev = frames[f]
        by_category = collections.defaultdict(list)
        for e in ev:
            by_category[e['category']].append(e)
            latencies[e['category']].append(e['startLatencyNs'] / 1e6)
        stages = [('APIC', None), ('Volume + diffuse', None), ('Composite', 'Fragment'),
                  ('Splashes', 'Fragment'), ('TAA', 'Fragment'), ('Post', 'Fragment')]
        bounds = []
        for name, channel in stages:
            filtered = [e for e in by_category[name] if channel is None or e['channel'] == channel]
            if filtered:
                bounds.append((name, min(e['lo'] for e in filtered), max(e['hi'] for e in filtered)))
        for a, b in zip(bounds, bounds[1:]):
            dependencies[a[0] + ' → ' + b[0]].append((b[1] - a[2]) / 1e6)
        spans.append((max(e['hi'] for e in ev) - min(e['lo'] for e in ev)) / 1e6)
        frame_details.append({'id': f, 'stages': [{'category': n, 'startNs': a, 'endNs': b} for n, a, b in bounds],
                              'activeUnionMs': union_ns([(e['lo'], e['hi']) for e in ev]) / 1e6})
    cpu_frames = [f for f in cpu['frames'] if first <= f['id'] < last]
    cpu_left, cpu_right = cpu_frames[0]['start'], next(f['start'] for f in cpu['frames'] if f['id'] == last)
    reads = [r for r in cpu['reads'] if cpu_left <= r['start'] < cpu_right]
    read_cpu = [r for r in cpu['readCpu'] if cpu_left <= r['start'] < cpu_right]
    cpu_passes = collections.defaultdict(list)
    for f in cpu_frames:
        for p in f['passes']:
            cpu_passes[p['label']].append(p['end'] - p['start'])
    profiles = read_table(directory / 'time-profile.xml')
    process_ids = {p['id'] for p in record['processes']['processInfo']}
    cpu_weights, cpu_leaves = collections.Counter(), collections.Counter()
    for r in profiles:
        if pid(r) in process_ids and left <= int(value(r, 'time')) < right and value(r, 'thread-state') == 'Running':
            weight = int(value(r, 'weight'))
            cpu_weights[(pid(r), fmt(r, 'thread'))] += weight
            cpu_leaves[(pid(r), r['stack'].get('leaf', ''))] += weight
    native_encoders = [r for (p, _), r in encoders.items() if p == gpu_pid and
                       first <= frame_of_buffer.get(value(r, 'cmdbuffer-id'), -1) < last]
    native_cpu_encoding = union_ns([(int(value(r, 'start')), int(value(r, 'start')) + int(value(r, 'duration')))
                                    for r in native_encoders]) / count / 1e6
    return {'gpuPid': gpu_pid, 'window': {'firstFrame': first, 'lastFrameExclusive': last, 'frames': count,
             'startNs': left, 'endNs': right, 'msPerFrame': (right - left) / count / 1e6},
            'exclusiveMsPerFrame': dict(aggregate), 'ledger': ledger, 'inclusiveUnionMsPerFrame': inclusive,
            'inclusiveChannelUnionMsPerFrame': dict(channels),
            'productSpanMs': summarize(spans), 'signedDependencyGapsMs': {k: summarize(v) for k, v in dependencies.items()},
            'nativeStartLatencyMs': {k: summarize(v) for k, v in latencies.items()},
            'cpuElapsedMs': {k: summarize([f[k] for f in cpu_frames]) for k in ['encodingMs', 'finishMs', 'submitMs']},
            'cpuPassElapsedMs': {k: summarize(v) for k, v in cpu_passes.items()},
            'asyncReads': {k: summarize([r[k] for r in reads]) for k in ['issueMs', 'latencyMs']},
            'readHandlingElapsedMs': summarize([r['elapsedMs'] for r in read_cpu]),
            'nativeCpuEncodingMsPerFrame': native_cpu_encoding,
            'nativeCpuSampledRunningMsPerFrame': [{'pid': p, 'thread': t, 'ms': n / count / 1e6}
                                                 for (p, t), n in cpu_weights.most_common()],
            'nativeCpuTopLeavesMsPerFrame': [{'pid': p, 'leaf': t, 'ms': n / count / 1e6}
                                           for (p, t), n in cpu_leaves.most_common(12)],
            'diagnostics': {'states': dict(states), 'depths': dict(depths), 'missing': dict(missing),
                            'nativeProductIntervals': len(native_product), 'completeWatchedFrames': len(complete)},
            'frameDetails': frame_details}


if __name__ == '__main__':
    directory, record_file, cpu_file, output = sys.argv[1:]
    result = analyze(directory, json.loads(pathlib.Path(record_file).read_text()), json.loads(pathlib.Path(cpu_file).read_text()))
    pathlib.Path(output).write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({k: v for k, v in result.items() if k not in ['frameDetails', 'ledger']}))
