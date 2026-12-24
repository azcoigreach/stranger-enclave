import importlib.util
from pathlib import Path
import tempfile
import unittest
import subprocess
import json
import sys
from unittest.mock import patch
from types import SimpleNamespace


def module(name):
    path = Path(__file__).resolve().parents[1] / 'tools' / (name + '.py')
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


collector = module('collect-economy')
summary = module('summarize-economy')


def window(start, stop, harvest, version='A'):
    ticks = stop-start+1
    perf = dict(cpu=ticks, ticks=ticks, busy=0, spawnCapacity=ticks, overLimit=0, bucketChange=0, bucketIntervals=0)
    return dict(version=version, rooms={'R':dict(ticks=ticks,storageDelta=0,flows={'localHarvest':harvest},routes={})},
                to=stop,ticks=ticks,ordinary=perf,regional=dict.fromkeys(perf,0), **{'from':start})


class ArchiveTest(unittest.TestCase):
    def test_resume_rotation_gaps_and_partial_ranges(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=collector.database(Path(tmp))
            def add(w, previous=None):
                collector.archive(db,dict(observation=dict(current=w,previous=previous),colonies={},samples=[]))
            add(window(1,2,4)); add(window(1,4,10)); db.close()
            db=collector.database(Path(tmp))
            add(window(1,4,10)); add(window(5,6,5),window(1,4,10))
            self.assertEqual(db.execute('SELECT count(*) FROM samples').fetchone()[0],3)
            self.assertEqual(db.execute('SELECT completed FROM windows WHERE end=4').fetchone()[0],1)
            add(window(10,11,8,'B'))
            for lo,hi,energy,gaps in [(1,6,15,[]),(3,6,11,[]),(2,5,6,[[2,2],[5,5]]),(1,11,23,[[7,9]])]:
                result=summary.report(db,lo,hi)
                self.assertEqual(result['totals']['production'],energy)
                self.assertEqual(result['missingOrUnresolvable'],gaps)
            self.assertIsNone(summary.report(db,7,9)['totals'])
            db.close()

    def test_default_range_after_interrupted_final_checkpoint(self):
        with tempfile.TemporaryDirectory() as tmp:
            db=collector.database(Path(tmp))
            for stop in (399,405):
                collector.archive(db,dict(observation={'current':window(1,stop,stop)},colonies={},samples=[],alerts={}))
            db.execute("INSERT INTO run VALUES (1,'A','default',100,400)")
            db.commit()
            db.close()
            output=subprocess.check_output([sys.executable,summary.__file__,tmp])
            result=json.loads(output)
            self.assertEqual(result['requested'],[1,400])
            self.assertEqual(result['missingOrUnresolvable'],[[400,400]])
            self.assertEqual(result['totals']['localHarvest'],399)

    def test_stalled_ledger_stops_at_the_official_deadline(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)
            db=collector.database(path)
            mem=dict(observation={'current':window(1,100,7)},colonies={},samples=[],alerts={})
            collector.archive(db,mem)
            db.execute("UPDATE samples SET live=?", (collector.packed({'tick':100,'rooms':{}}),))
            db.execute("INSERT INTO run VALUES (1,'A','default',100,400)")
            db.commit()
            ticks=iter([200,300,400])
            args=SimpleNamespace(account='A',branch='default',directory=path,mcp=path,seed=None,
                                 verified=True,once=False,interval=100,ticks=300)
            with patch.object(collector,'credentials',return_value='token'), \
                 patch.object(collector,'get',side_effect=lambda *_:{'time':next(ticks, None) or self.fail('polled beyond official stop tick')}), \
                 patch.object(collector,'memory',return_value=mem), \
                 patch.object(collector.time,'sleep',side_effect=lambda delay: self.assertGreater(delay,0)), \
                 patch.object(collector.time,'time',return_value=0):
                collector.collect(args)
            self.assertEqual(db.execute('SELECT count(*) FROM samples').fetchone()[0],1)
            self.assertEqual(db.execute("SELECT tick FROM events WHERE detail='collection deadline reached'").fetchone(),(400,))
            self.assertEqual(summary.report(db,101,400)['missingOrUnresolvable'],[[101,400]])
            db.close()


if __name__=='__main__':
    unittest.main()
