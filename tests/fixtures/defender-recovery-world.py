"""Reproduce a stranded, partially disabled defender facing the two boosted weapons in #104."""
owner = next(o['user'] for o in objs if o['type'] == 'spawn')
obj('controller', 27, 30, remote, level=2, user=owner, progress=0, downgradeTime=20000)
weapons = ['ranged_attack'] + ['move'] * 7 if variant == 'legacy' else ['move'] * 7 + ['ranged_attack']
creep('defender', 'defender', weapons + ['heal'] * 6, 20, 23, remote)
unit = objs[-1]
unit['hits'] = 932
for part, hits in zip(unit['body'], [0, 0, 0, 0, 32]):
    part['hits'] = hits
moves = 1 if variant == 'pursuit' else 3
creep('intruder', 'visitor', ['move'] * moves + ['ranged_attack', 'work', 'attack'], 19, 23, remote, foe)
for part, boost in zip(objs[-1]['body'][moves:], ['KO', 'ZH', 'UH']):
    part['boost'] = boost
(dest / 'enemy.js').write_text("""
module.exports.loop = function () {
  const intruder = Game.creeps.intruder;
  const target = intruder && intruder.room.find(FIND_HOSTILE_CREEPS)[0];
  if (!target) return;
  if (PURSUIT && !intruder.pos.isNearTo(target)) intruder.moveTo(target);
  if (intruder.pos.isNearTo(target)) intruder.attack(target);
  if (intruder.pos.inRangeTo(target, 3)) intruder.rangedAttack(target);
};
""".replace('PURSUIT', 'true' if variant == 'pursuit' else 'false'))
(dest / 'observation-hook.cjs').write_text("""
const assert = require('node:assert/strict');
module.exports = (storage, sample) => {
  if (sample.t === 1) assert.equal(sample.weapon, VARIANT_WEAPON);
  if (sample.t >= 45) {
    assert.ok(sample.proof.escaped, 'no resolved withdrawal from melee range');
    assert.ok(sample.proof.recovered > sample.proof.escaped, 'defender did not heal to full');
    assert.ok(sample.proof.reengaged >= sample.proof.recovered, 'no resolved hit after recovery');
    if (PURSUIT) assert.ok(sample.proof.pursued, 'attacker never moved');
  }
};
""".replace('VARIANT_WEAPON', '0' if variant == 'legacy' else '1')
   .replace('PURSUIT', 'true' if variant == 'pursuit' else 'false'))
