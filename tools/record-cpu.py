"""Checkpoint completed overhead and profile reports from the official shard."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import runpy
import tempfile
import time

api = runpy.run_path(str(Path(__file__).with_name('collect-economy.py')))


class InvalidReport(ValueError):
    """Only fixed diagnostic messages are safe to store."""


def advance(state, cpu):
    history = cpu['history']
    rows = [*history['completed'], *history['partial']]
    active = history.get('current')
    if active:
        rows.append(active)
    rows.sort(key=lambda row: row['from'])
    if not rows or rows[-1]['version'] != state['version']:
        raise InvalidReport('missing history or changed build')
    if rows[-1]['to'] < state['last']:
        raise InvalidReport('stale checkpoint source')

    # Revisit an unfinished window from its first tick. A clock jump beyond
    # the retained summary ring must never look like a successful recovery.
    expected = state.get('pending') or state['last'] + 1
    if not state['last']:
        # A fresh archive starts with the latest uninterrupted build.
        other = max((i for i, w in enumerate(rows) if w['version'] != state['version']), default=-1)
        rows = rows[other + 1:]
        expected = rows[0]['from']
    completed = list(state['completed'])
    partial = list(state['partial'])
    for row in rows:
        if row['to'] < expected:
            continue
        if row['version'] != state['version'] or row['shard'] != 'shard0':
            raise InvalidReport('changed build or shard')
        if row['from'] != expected:
            raise InvalidReport('gap or overlap in CPU history')
        if not 0 < row['ticks'] <= 1500 or row['ticks'] != row['to'] - row['from'] + 1:
            raise InvalidReport('invalid window bounds')
        if row is active:
            break
        if row['point'] != 'afterVisuals' or (row['reason'] == 'complete') != (row['ticks'] == 1500):
            raise InvalidReport('invalid closed window')
        (completed if row['reason'] == 'complete' else partial).append(row)
        expected = row['to'] + 1

    profiles = list(state['profiles'])
    for key in ('previousProfile', 'profile'):
        p = cpu.get(key)
        if p and p.get('complete') and p not in profiles:
            profiles.append(p)
    return dict(state, completed=completed, partial=partial, profiles=profiles,
                pending=active['from'] if active else None, last=rows[-1]['to'],
                status='complete' if len(completed) >= state['windows'] else 'running', error=None)


def checkpoint(path, state):
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as out:
        json.dump(state, out, allow_nan=False)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)
    directory = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


def record(path, account, version, windows, read):
    identity = dict(account=account, version=version, windows=windows)
    state = dict(identity, completed=[], partial=[], profiles=[], last=0)
    if path.exists():
        state = json.loads(path.read_text())
        if any(state[k] != v for k, v in identity.items()):
            raise ValueError('Use a separate checkpoint for a different account, build or goal')
        if state['status'] == 'complete':
            return state
    try:
        state = advance(state, read())
    except InvalidReport as exc:
        state.update(status='failed', error=str(exc))
    except (OSError, ValueError, KeyError, TypeError, EOFError) as exc:
        state.update(status='failed', error=type(exc).__name__)
    state['checkedAt'] = int(time.time())
    checkpoint(path, state)
    return state


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('path', type=Path)
    parser.add_argument('--version', required=True)
    parser.add_argument('--account', required=True)
    parser.add_argument('--windows', type=int, default=1)
    parser.add_argument('--mcp', type=Path, default=Path.home()/'repos/screeps-mcp')
    parser.add_argument('--once', action='store_true', help='Take one checkpoint and exit')
    args = parser.parse_args()
    if args.windows < 1:
        parser.error('windows must be positive')
    os.umask(0o077)
    args.path.parent.mkdir(parents=True, exist_ok=True)
    token = None

    def read():
        nonlocal token
        if token is None:
            token = api['credentials'](args.mcp)
            if api['get'](token, 'auth/me')['username'] != args.account:
                raise InvalidReport('unexpected account')
        return api['memory'](token, 'enclave.cpu')

    with Path(str(args.path) + '.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        while True:
            result = record(args.path, args.account, args.version, args.windows, read)
            print(result['status'], result['last'], len(result['completed']), result['error'], flush=True)
            if result['status'] == 'failed':
                return 1
            if args.once or result['status'] == 'complete':
                return 0
            time.sleep(240)


if __name__ == '__main__':
    raise SystemExit(main())
