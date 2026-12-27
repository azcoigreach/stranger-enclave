'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {phaseTag,developmentSeries}=require('../tools/phase-release');
const phase={number:1,title:'Phase 1 · 0.2 · CPU stabilization and diagnostics',state:'closed',open_issues:0,closed_issues:5};
test('phase closure produces one two-part public tag and retains the PR build',()=>{
  assert.equal(phaseTag('0.2.152',phase),'v0.2');
  assert.equal(phaseTag('0.3.172',{...phase,number:2,title:'Phase 2 · 0.3 · Persistent tasks'}),'v0.3');
  for(const change of [{state:'open'},{open_issues:1},{closed_issues:0},{number:2},{title:'Phase 2 · 0.3 · Wrong'}])
    assert.throws(()=>phaseTag('0.2.152',{...phase,...change}));
  assert.throws(()=>phaseTag('0.2',phase));
});
test('only a published phase advances the dev series, once',()=>{
  const current='0.2.152', released={tag_name:'v0.2',draft:false,prerelease:false};
  for(const r of [{...released,draft:true},{...released,prerelease:true},{...released,tag_name:'v0.2.0'}])
    assert.equal(developmentSeries(current,[r]),'0.2');
  assert.equal(developmentSeries(current,[released]),'0.3');
  assert.equal(developmentSeries('0.3.183',[released]),'0.3');
});
test('publication requires manual main validation and refuses tag drift before retry',()=>{
  const yaml=require('node:fs').readFileSync('.github/workflows/release.yml','utf8');
  assert.doesNotMatch(yaml,/^  push:/m);
  assert.match(yaml,/workflow_dispatch:/);
  assert.match(yaml,/needs: validate/);
  assert.match(yaml,/refs\/heads\/main/);
  assert.match(yaml,/node tools\/phase-release.js/);
  assert.ok(yaml.indexOf('git rev-list')>=0 && yaml.indexOf('git rev-list')<yaml.indexOf('gh release view'));
});
test('the release gate checks actual open work even when the milestone count lags',()=>{
  const yaml=require('node:fs').readFileSync('.github/workflows/release.yml','utf8');
  assert.match(yaml,/issues\?milestone=\$PHASE&state=open&per_page=1/);
  assert.ok(yaml.indexOf('issues?milestone=')<yaml.indexOf('gh release create'));
});

test('drafts and prereleases cannot masquerade as a successful publication',()=>{
  const fs=require('node:fs'), {spawnSync}=require('node:child_process');
  const yaml=fs.readFileSync('.github/workflows/release.yml','utf8');
  const retry=yaml.slice(yaml.indexOf('          if ',yaml.indexOf('tag_args=(--verify-tag)')),yaml.indexOf('          archive='));
  for(const [state,expected] of [['draft',1],['prerelease',1],['published',0],['absent',42]]){
    const result=spawnSync('bash',['-c',`
      set -euo pipefail
      tag=v0.2
      gh() { [[ "$STATE" != absent ]] || return 1; echo "$STATE"; }
      ${retry}
      exit 42
    `],{env:{STATE:state}});
    assert.equal(result.status,expected,state);
  }
});

test('live publication checks milestone membership even when the summary is stale',()=>{
  const {verifiedPhaseTag}=require('../tools/phase-release');
  const stale={...phase,open_issues:2,closed_issues:4};
  const done=[{state:'closed',milestone:{number:1}}];
  const check=(m,open,closed)=>verifiedPhaseTag('0.2.176',m,'1',state=>state==='open'?open:closed);
  assert.equal(check(stale,[],done),'v0.2');
  assert.equal(check({...phase,closed_issues:0},[],done),'v0.2');
  for(const [open,closed] of [[[{state:'open'}],done],[[],[]],[null,done],[[],null],
    [[],[{state:'closed',milestone:{number:2}}]],[[],[{state:'open',milestone:{number:1}}]]])
    assert.throws(()=>check(phase,open,closed));
  for(const change of [{number:2},{state:'open'},{title:'Phase 1 · 0.3 · Wrong series'}])
    assert.throws(()=>check({...phase,...change},[],done));
  assert.throws(()=>verifiedPhaseTag('0.2.176',phase,'2',()=>done));
  assert.throws(()=>verifiedPhaseTag('0.2.176',phase,'1',()=>{throw Error('API failure');}),/API failure/);
});
