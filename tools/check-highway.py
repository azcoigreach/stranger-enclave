"""Check contiguous private-engine samples for the highway comparison and recall."""
from collections import Counter
from pathlib import Path
from statistics import mean
import json
import sys


def check(directory, variant):
    rows = [json.loads(line) for line in (directory / 'samples.jsonl').read_text().splitlines()]
    count = 210 if variant == 'recall' else 1500
    assert [s['t'] for s in rows] == list(range(1, count + 1))
    assert not (directory / 'errors.log').exists()
    assert [s['t'] for s in rows if s['cold']] == [1, 71]
    home = 'E47S19'
    inside = {home, 'E48S19', 'E49S19', 'E49S14'}
    ring = {'E47S20', 'E48S20', 'E49S20'} | {f'E50S{n}' for n in range(14, 21)}
    visits = []
    for s in rows:
        assert not (s['alerts'] or s['operations'] or s['outsideEvents'] or s['loops'] or s.get('edges')), s
        assert s['colonies'] == [home] and set(s['sites']) <= {home}, s
        if variant != 'recall':
            assert [c[0] for c in s['scouts']] == ['survey'], s
        room = s['actor'][0]
        assert room in inside | ring
        if not visits or room != visits[-1][1]:
            visits.append((s['t'], room))
        assert set(s['seen']) == {name for _, name in visits}, s
    rooms = [n for _, n in visits]
    crossings = list(zip(rooms, rooms[1:]))
    transitions = Counter(('inside' if a in inside else 'ring', 'inside' if b in inside else 'ring')
                          for a, b in crossings)
    tasks = Counter(s['actor'][3] for s in rows)
    assert not tasks['NO_SAFE_ROUTE']
    if variant == 'dev':
        assert rooms == [home] and tasks['SCOUT_WAIT_ROUTE']
    elif variant == 'candidate':
        assert rooms[:5] == [home, 'E47S20', 'E48S20', 'E48S19', 'E49S19']
        assert set(rooms) == inside | ring and rows[70]['actor'][0] in ring
        assert ('E50S14', 'E49S14') in crossings and ('E49S14', 'E50S14') in crossings
    else:
        assert rooms == [home, 'E47S20', 'E48S20', 'E47S20', home]
        assert rows[70]['actor'][3] == 'MISSION_RETURN'
        assert all(0 < coord < 49 for coord in rows[-1]['actor'][1:3])
    cpu = sorted(s['cpu'] for s in rows)
    print(variant, visits, transitions, tasks)
    print('mean CPU', round(mean(cpu), 3), 'p95', round(cpu[count*95//100-1], 3),
          'final Memory chars', rows[-1]['chars'], 'peak', max(s['chars'] for s in rows))


if __name__ == '__main__':
    for path, mode in zip(sys.argv[1:], ['dev', 'candidate', 'recall'], strict=True):
        check(Path(path), mode)
