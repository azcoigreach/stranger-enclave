"""Archive the official bot's rolling economic ledger outside the game checkout."""
import argparse
import base64
import fcntl
import gzip
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import time
from urllib.request import Request, HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def packed(value):
    return gzip.compress(json.dumps(value, separators=(',', ':')).encode(), mtime=0)


def credentials(root):
    config = {}
    for line in (root / '.env').read_text().splitlines():
        key, sep, value = line.strip().partition('=')
        if sep:
            config[key] = value.strip().strip('"').strip("'")
    config.update({k: v for k, v in os.environ.items() if k.startswith('SCREEPS_')})
    if config.get('SCREEPS_SERVER', 'https://screeps.com').rstrip('/') != 'https://screeps.com' or config.get('SCREEPS_SHARD', 'shard0') != 'shard0':
        raise ValueError('Requires the official server and shard0')
    return config['SCREEPS_TOKEN']


def get(token, endpoint):
    req = Request('https://screeps.com/api/' + endpoint, headers={'X-Token': token})
    with build_opener(NoRedirect).open(req, timeout=25) as response:
        result = json.load(response)
    if result.get('ok') != 1:
        raise ValueError('Official API rejected the read')
    return result


def memory(token, path='enclave'):
    data = get(token, 'user/memory?shard=shard0&path=' + path)['data']
    if isinstance(data, str) and data.startswith('gz:'):
        data = gzip.decompress(base64.b64decode(data[3:]))
    return json.loads(data) if isinstance(data, (str, bytes)) else data


def archive(db, mem):
    obs = mem['observation']
    tick = obs['current']['to']
    series = obs['current']['version']
    with db:
        for name in ('current', 'previous'):
            w = obs.get(name)
            if w:
                db.execute('INSERT INTO windows VALUES (?,?,?,?,?) ON CONFLICT(version,start,end) DO UPDATE SET completed=excluded.completed, data=excluded.data WHERE excluded.completed > windows.completed',
                           (w['version'], w['from'], w['to'], int(name == 'previous'), packed(w)))
        # Keep source identities, lifetime delivered/spawn cost, reservations, rates and stall reasons.
        point = {k: mem.get(k) for k in ('home','block','alerts','samples','market','claimDecision','defense','colonies')}
        point['storage'] = obs.get('storage')
        db.execute('INSERT OR IGNORE INTO samples VALUES (?,?,?,NULL)',
                   (tick, series, packed(point)))
    return tick


def database(directory):
    db = sqlite3.connect(directory / 'economic.sqlite', timeout=30)
    db.executescript("""
        PRAGMA journal_mode=WAL;
        CREATE TABLE IF NOT EXISTS windows(version TEXT,start INTEGER,end INTEGER,completed INTEGER,data BLOB,PRIMARY KEY(version,start,end));
        CREATE TABLE IF NOT EXISTS samples(tick INTEGER PRIMARY KEY,version TEXT,data BLOB,live BLOB);
        CREATE TABLE IF NOT EXISTS run(id INTEGER PRIMARY KEY CHECK(id=1),account TEXT,branch TEXT,start INTEGER,stop INTEGER);
        CREATE TABLE IF NOT EXISTS events(time INTEGER,tick INTEGER,detail TEXT);
    """)
    return db


def collect(args):
    token = credentials(args.mcp)
    db = database(args.directory)
    delay = 5
    last_poll = 0
    while True:
        at_deadline = False
        try:
            run = db.execute('SELECT account,branch,start,stop FROM run').fetchone()
            if not run or not getattr(args, 'verified', False):
                account = get(token, 'auth/me')['username']
                branch = next(b['branch'] for b in get(token, 'user/branches')['list'] if b.get('activeWorld'))
                if account != args.account or branch != args.branch or run and tuple(run[:2]) != (account, branch):
                    raise SystemExit('Configured account or active world branch mismatch')
                args.verified = True
            if args.seed and not run:
                with gzip.open(args.seed, 'rt') as f:
                    first = archive(db, json.load(f))
            else:
                first = None
            last = db.execute('SELECT MAX(tick) FROM samples').fetchone()[0]
            if run and (last >= run[3] or db.execute("SELECT 1 FROM events WHERE detail='collection deadline reached' LIMIT 1").fetchone()):
                return
            now = get(token, 'game/time?shard=shard0')['time']
            at_deadline = run is not None and now >= run[3]
            next_tick = min(max(last, last_poll) + args.interval, run[3]) if run else now
            if now < next_tick and not args.once:
                # The server clock is authoritative. Sleep less near the next checkpoint.
                time.sleep(max(3, min(360, (next_tick-now)*4)))
                continue
            mem = memory(token)
            tick = archive(db, mem)
            last_poll = now
            if not run:
                start = first if first is not None else now
                with db:
                    db.execute('INSERT INTO run VALUES (1,?,?,?,?)', (account, branch, start, start+args.ticks))
            if db.execute('SELECT live FROM samples WHERE tick=?', (tick,)).fetchone()[0] is None:
                env = dict(os.environ, SCREEPS_MCP_DIR=str(args.mcp), SCREEPS_TOKEN=token)
                try:
                    query = subprocess.run(['node', Path(__file__).with_name('economy-live.cjs')], env=env,
                                           capture_output=True, check=True, timeout=42)
                    live = json.loads(query.stdout)
                    with db:
                        db.execute('UPDATE samples SET live=? WHERE tick=?', (packed(live),tick))
                except (OSError, ValueError, subprocess.SubprocessError):
                    with db:
                        db.execute('INSERT INTO events VALUES (?,?,?)',(int(time.time()),tick,'live-only fields unavailable'))
            print(f'archived {tick}', flush=True)
            delay = 5
            if at_deadline:
                with db:
                    db.execute('INSERT INTO events VALUES (?,?,?)',(int(time.time()),now,'collection deadline reached'))
                return
            if args.once:
                return
            time.sleep(5)
        except (OSError, ValueError, KeyError, StopIteration) as exc:
            with db:
                db.execute('INSERT INTO events VALUES (?,?,?)',(int(time.time()),None,'read failed: '+type(exc).__name__))
                if at_deadline:
                    db.execute('INSERT INTO events VALUES (?,?,?)',(int(time.time()),now,'collection deadline reached'))
            if at_deadline:
                return
            if args.once:
                raise SystemExit('Official read failed: '+type(exc).__name__)
            time.sleep(delay)
            delay = min(120,delay*2)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory',type=Path)
    parser.add_argument('--mcp',type=Path,default=Path.home()/'repos/screeps-mcp')
    parser.add_argument('--account',required=True)
    parser.add_argument('--branch',default='default')
    parser.add_argument('--ticks',type=int,default=4500)
    parser.add_argument('--interval',type=int,default=100)
    parser.add_argument('--seed',type=Path,help='Optional initial gzipped enclave Memory capture')
    parser.add_argument('--once',action='store_true')
    args = parser.parse_args()
    if min(args.ticks,args.interval)<1:
        parser.error('ticks and interval must be positive')
    os.umask(0o077)
    args.directory.mkdir(parents=True,exist_ok=True)
    with (args.directory/'collector.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX | fcntl.LOCK_NB)
        collect(args)
