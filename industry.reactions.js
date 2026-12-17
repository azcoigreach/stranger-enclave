'use strict';
const stock = require('industry.stock');
/** @type {Map<string,IndustryBatch['reagents']>} */
const recipes = new Map();
function loadRecipes() {
  if (recipes.size) return;
  for (const [a, reactions] of Object.entries(REACTIONS)) {
    for (const [b, product] of Object.entries(reactions)) {
      if (!recipes.has(product)) recipes.set(product, /** @type {IndustryBatch['reagents']} */ ([a,b]));
    }
  }
}
/** Resolve requirements from observed inventory each tick, including material in the carrier and labs.
 * @param {IndustryRoom} state @param {ResourceConstant} product @param {number} target @returns {IndustryBatch|undefined} */
function plan(state, product, target) {
  const missing = target - stock.total(state, product);
  if (missing <= 0) return;
  const pair = recipes.get(product);
  if (!pair) { state.demand[product] = Math.max(state.demand[product] || 0, target); return; }
  const quantity = Math.min(500, Math.ceil(missing / LAB_REACTION_AMOUNT) * LAB_REACTION_AMOUNT);
  let intermediate;
  for (const reagent of pair) {
    const child = plan(state, reagent, quantity);
    intermediate ||= child;
    // Reserve available reagents against exports even when no additional stock is needed.
    state.demand[reagent] = Math.max(state.demand[reagent] || 0, quantity);
  }
  if (intermediate) return intermediate;
  if (pair.every(r => stock.total(state,r) >= LAB_REACTION_AMOUNT)) {
    return {product:/** @type {MineralCompoundConstant} */(product),reagents:pair,quantity};
  }
}
/** @param {IndustryStore} from @param {IndustryStore} to @param {ResourceConstant} resource @param {number} amount @returns {IndustryJob|undefined} */
function job(from,to,resource,amount) {
  const n = Math.min(amount, from.store[resource] || 0, to.store.getFreeCapacity(resource) || 0);
  if (n > 0) return {from:from.id,to:to.id,resource,amount:n};
}
/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {StructureLab[]} labs @param {IndustryRoom} state */
function run(colony, record, labs, state) {
  const bank = colony.room.storage;
  if (!bank) return;
  const targets = state.targets || {OH:500};
  const usable = labs.filter(l => !state.boostLabs?.includes(l.id));
  delete state.batch;
  if (labs.length || state.targets) {
    loadRecipes();
    for (const [key, target] of Object.entries(targets)) {
      const resource = /** @type {ResourceConstant} */ (key);
      if (!Number.isFinite(target) || target <= 0) continue;
      state.demand[resource] = Math.max(state.demand[resource] || 0,target);
      const batch = labs.length ? plan(state,resource,target) : undefined;
      if (batch && !state.batch) state.batch = batch;
    }
  }
  const batch = state.batch;
  const preferred = record.mature?.labInputs || [];
  const rank = (/** @type {StructureLab} */ lab) => preferred.some(p=>lab.pos.x===p.x && lab.pos.y===p.y) ? 0 : 1;
  usable.sort((a,b)=>rank(a)-rank(b) || a.id.localeCompare(b.id));
  // Choose the pair serving the largest group. Preserve the validated inputs on ties.
  let inputs = /** @type {StructureLab[]} */ ([]), outputs = /** @type {StructureLab[]} */ ([]);
  for (let i=0; i<usable.length; i++) for (let j=i+1; j<usable.length; j++) {
    const group = usable.filter(l=>l!==usable[i] && l!==usable[j] && l.pos.inRangeTo(usable[i],2) && l.pos.inRangeTo(usable[j],2));
    if (group.length > outputs.length) { inputs = [usable[i],usable[j]]; outputs = group; }
  }
  state.reaction = !outputs.length ? 'WAIT_LAB_GEOMETRY' : batch ? 'WAIT_REAGENTS' :
    Object.entries(targets).some(([r,n]) => stock.total(state,/** @type {ResourceConstant} */ (r)) < n) ? 'WAIT_STOCK' : 'TARGET_MET';
  state.inputs = Object.fromEntries(inputs.flatMap((lab,i)=>batch ? [[lab.id,batch.reagents[i]]] : []));
  for (const lab of usable) {
    const reagent = batch?.reagents[inputs.indexOf(lab)];
    if (lab.mineralType && lab.mineralType !== reagent) {
      state.haul ||= job(lab,bank,lab.mineralType,lab.store[lab.mineralType]);
    }
  }
  if (!batch || !outputs.length) return;
  for (const [i, lab] of inputs.entries()) {
    const r = batch.reagents[i];
    if (lab.mineralType && lab.mineralType !== r) return;
    for (const source of [bank,colony.room.terminal]) {
      if (source?.isActive()) state.haul ||= job(source,lab,r,batch.quantity - (lab.store[r] || 0));
    }
  }
  let remaining = Math.min(batch.quantity, ...inputs.map((lab,i)=>lab.store[batch.reagents[i]] || 0));
  if (remaining < LAB_REACTION_AMOUNT) return;
  state.reaction = 'WAIT_OUTPUT';
  for (const output of outputs) {
    if (remaining < LAB_REACTION_AMOUNT) break;
    if (output.cooldown || (output.mineralType && output.mineralType !== batch.product) ||
        output.store.getFreeCapacity(batch.product) < LAB_REACTION_AMOUNT) continue;
    const result = output.runReaction(inputs[0], inputs[1]);
    if (result === OK) { remaining -= LAB_REACTION_AMOUNT; state.reaction = 'REACTING'; }
    else state.reaction = 'REACTION_FAILED_' + result;
  }
}
module.exports = {run,job};
