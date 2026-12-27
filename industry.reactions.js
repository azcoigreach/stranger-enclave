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
/** Expand only the additional shortfall. Stock already allocated to an earlier
 * branch or target is counted exactly once, including intermediate compounds.
 * @param {IndustryRoom} state @param {ResourceConstant} resource @param {number} amount @param {boolean} expand */
function reserve(state,resource,amount,expand) {
  const before = state.demand[resource] || 0;
  stock.add(state.demand,resource,amount);
  const pair = expand && recipes.get(resource);
  if (!pair) return;
  const held = stock.total(state,resource);
  const batches = (/** @type {number} */ target) => Math.ceil(Math.max(0,target-held)/LAB_REACTION_AMOUNT);
  const additional = LAB_REACTION_AMOUNT * (batches(before+amount)-batches(before));
  if (additional) for (const reagent of pair) reserve(state,reagent,additional,true);
}
/** @param {IndustryRoom} state @param {boolean} hasLabs */
function demand(state,hasLabs) {
  state.demand = {};
  const targets = state.targets || (hasLabs ? {OH:500} : {});
  if (hasLabs) loadRecipes();
  for (const [key,target] of Object.entries(targets)) {
    if (Number.isFinite(target) && target>0) reserve(state,/** @type {ResourceConstant} */ (key),target,hasLabs);
  }
}
/** @param {IndustryRoom} state @param {ResourceConstant} product @returns {IndustryBatch|undefined} */
function nextBatch(state,product) {
  const pair = recipes.get(product);
  const held = stock.total(state,product);
  const missing = (state.demand[product] || 0) - held;
  if (!pair || missing<=0) return;
  const wanted = Math.min(500,Math.ceil(missing/LAB_REACTION_AMOUNT)*LAB_REACTION_AMOUNT);
  const available = Math.min(...pair.map(r=>stock.total(state,r)));
  if (available<wanted) {
    for (const reagent of pair) {
      const child = nextBatch(state,reagent);
      if (child) return child;
    }
  }
  const quantity = Math.min(wanted,Math.floor(available/LAB_REACTION_AMOUNT)*LAB_REACTION_AMOUNT);
  if (quantity>0) return {product:/** @type {MineralCompoundConstant} */ (product),reagents:pair,quantity,finishStock:held+quantity};
}
/** The observed product balance includes all usable labs, stores and carriers.
 * Transfers within the room preserve it. An accepted reaction changes it only on resolution.
 * @param {IndustryRoom} state */
function chooseBatch(state) {
  const active = state.batch;
  if (active?.finishStock !== undefined && active.reagents.every(r=>stock.total(state,r)>=LAB_REACTION_AMOUNT)) {
    const goal = Math.min(active.finishStock,state.demand[active.product] || 0);
    const remaining = LAB_REACTION_AMOUNT*Math.ceil((goal-stock.total(state,active.product))/LAB_REACTION_AMOUNT);
    if (remaining>0) return {...active,quantity:remaining};
  }
  for (const key of Object.keys(state.targets || {OH:500})) {
    const batch = nextBatch(state,/** @type {ResourceConstant} */ (key));
    if (batch) return batch;
  }
}
/** @param {IndustryStore} from @param {IndustryStore} to @param {ResourceConstant} resource @param {number} amount @returns {IndustryJob|undefined} */
function job(from,to,resource,amount) {
  const n = Math.min(amount, from.store[resource] || 0, to.store.getFreeCapacity(resource) || 0);
  if (n > 0) return {from:from.id,to:to.id,resource,amount:n,...(resource===RESOURCE_ENERGY &&
    from.structureType===STRUCTURE_STORAGE && to.structureType===STRUCTURE_TERMINAL ? {targetEnergy:(to.store.energy || 0)+n} : {})};
}
/** @param {ColonySnapshot} colony @param {ColonyRecord} record @param {StructureLab[]} labs @param {IndustryRoom} state */
function run(colony, record, labs, state) {
  const bank = colony.room.storage;
  if (!bank) return;
  const targets = state.targets || {OH:500};
  const usable = labs.filter(l => !state.boostLabs?.includes(l.id));
  const previous = state.batch;
  demand(state,labs.length>0);
  const batch = state.batch = labs.length ? chooseBatch(state) : undefined;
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
    const product = batch && outputs.includes(lab) && lab.mineralType === batch.product;
    const completed = previous?.product===lab.mineralType && previous?.finishStock!==undefined &&
      stock.total(state,previous.product)>=previous.finishStock;
    if (product && !completed && lab.store.getFreeCapacity(batch.product)>LAB_REACTION_AMOUNT) continue;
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
module.exports = {run,job,demand};
