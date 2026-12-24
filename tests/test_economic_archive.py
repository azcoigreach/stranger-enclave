import importlib.util
from pathlib import Path
import tempfile
import unittest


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


if __name__=='__main__':
    unittest.main()
