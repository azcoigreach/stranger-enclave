'use strict';
const fs=require('node:fs');

function phaseTag(version, milestone) {
  const build=/^0\.([2-8])\.[1-9]\d*$/.exec(version);
  if (!build) throw new Error('Expected a PR build in the seven planned phase series.');
  const series='0.'+build[1], phase=Number(build[1])-1;
  if (milestone.number!==phase || !milestone.title.startsWith(`Phase ${phase} · ${series} · `) ||
      milestone.state!=='closed' || milestone.open_issues!==0 || !(milestone.closed_issues>0))
    throw new Error('Select the matching closed phase with completed work and no open items.');
  return 'v'+series;
}

function developmentSeries(version, releases) {
  const [major,minor]=version.split('.');
  const series=major+'.'+minor;
  return releases.some(r=>r.tag_name==='v'+series && !r.draft && !r.prerelease)
    ? major+'.'+(Number(minor)+1) : series;
}

if (require.main===module) {
  console.log(phaseTag(process.argv[2],JSON.parse(fs.readFileSync(0,'utf8'))));
}
module.exports={phaseTag,developmentSeries};
