'use strict';
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');

function phaseTag(version, milestone) {
  const build=/^0\.([2-8])\.[1-9]\d*$/.exec(version);
  if (!build) throw new Error('Expected a PR build in the seven planned phase series.');
  const series='0.'+build[1], phase=Number(build[1])-1;
  if (milestone.number!==phase || !milestone.title.startsWith(`Phase ${phase} · ${series} · `) ||
      milestone.state!=='closed' || milestone.open_issues!==0 || !(milestone.closed_issues>0))
    throw new Error('Select the matching closed phase with completed work and no open items.');
  return 'v'+series;
}

// Milestone counters can lag behind membership changes. One item is
// sufficient to prove that the phase has completed work or an open blocker.
function verifiedPhaseTag(version, milestone, selected, list) {
  if (!/^[1-7]$/.test(selected) || milestone.number!==Number(selected))
    throw new Error('Selected milestone does not match the GitHub response.');
  const closed=list('closed');
  if (!Array.isArray(closed) || closed.length!==1 || closed[0]?.state!=='closed' ||
      closed[0]?.milestone?.number!==milestone.number)
    throw new Error('Cannot verify completed work in this milestone.');
  const open=list('open');
  if (!Array.isArray(open) || open.length!==0)
    throw new Error('Cannot verify that this milestone has no open work.');
  return phaseTag(version,{...milestone,open_issues:open.length,closed_issues:closed.length});
}

function developmentSeries(version, releases) {
  const [major,minor]=version.split('.');
  const series=major+'.'+minor;
  return releases.some(r=>r.tag_name==='v'+series && !r.draft && !r.prerelease)
    ? major+'.'+(Number(minor)+1) : series;
}

if (require.main===module) {
  const {GH_REPO,PHASE}=process.env;
  if (!GH_REPO || !PHASE) throw new Error('Expected GH_REPO and PHASE from the release workflow.');
  const list=state=>JSON.parse(execFileSync('gh',['api',
    `repos/${GH_REPO}/issues?milestone=${PHASE}&state=${state}&per_page=1`],{encoding:'utf8'}));
  console.log(verifiedPhaseTag(process.argv[2],JSON.parse(fs.readFileSync(0,'utf8')),PHASE,list));
}
module.exports={phaseTag,verifiedPhaseTag,developmentSeries};
