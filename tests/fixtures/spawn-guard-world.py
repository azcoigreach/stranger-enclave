"""A lone ranged guard faces a MOVE-only scout crossing the claim to trample its spawn."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
obj('controller', 27, 30, remote, user=owner, level=1, progress=0, downgradeTime=20000)
obj('constructionSite', 37, 33, remote, user=owner, structureType='spawn',
    name='Child', progress=780, progressTotal=15000)
creep('guard', 'spawnGuard', ['ranged_attack', 'move'], 38, 34, remote)
creep('scout', 'visitor', ['move'], 1, 13, remote, foe)
(dest / 'enemy.js').write_text("""
module.exports.loop = function () {
  const scout = Game.creeps.scout;
  if (scout) scout.moveTo(37, 33, {range: 0});
};
""")
(dest / 'observation-hook.cjs').write_text("""
const assert = require('node:assert/strict');
module.exports = (storage, sample) => {
  assert.equal(sample.progress, 780, 'first spawn site lost');
  assert.notEqual(sample.range, 0, 'guard blocked construction');
  if (sample.t >= 55) {
    assert.ok(sample.proof.movedOnSight, 'guard stayed on post');
    assert.ok(sample.proof.firstHitRange > 3, 'opened fire too close to spawn');
    assert.ok(sample.proof.clearTick, 'scout survived');
    assert.equal(sample.range, 1, 'guard failed to return to post');
  }
};
""")
