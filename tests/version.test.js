'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./harness');
const releaseVersion=require('../package.json').version;
const banners=h=>h.logs.filter(line=>line.startsWith('[enclave:startup] '));
test('runtime announces its version once on the first tick, not every tick or Memory serialization',()=>{
 const h=harness();h.addRoom();h.tick();
 assert.deepEqual(banners(h),[`[enclave:startup] Stranger Enclave v${releaseVersion} (tick 1)`]);
 for(let i=0;i<3;i++){h.Game.time++;h.persistMemory();h.tick();}
 assert.equal(banners(h).length,1);
});
test('a global restart announces the same version again without clearing persistent state',()=>{
 const h=harness();h.addRoom();h.tick();h.Memory.userNote='keep';
 h.reset();h.Game.time=10;h.tick();assert.equal(banners(h).length,2);
 assert.equal(banners(h)[1],`[enclave:startup] Stranger Enclave v${releaseVersion} (tick 10)`);assert.equal(h.Memory.userNote,'keep');
});
test('startup version is visible even when initialization fails and uses the deployed module',()=>{
 const h=harness({}, {sources:{version:"module.exports='0.2.3';"}});
 h.tick();h.Game.time++;h.tick();assert.deepEqual(banners(h),['[enclave:startup] Stranger Enclave v0.2.3 (tick 1)']);
 assert.equal(h.Memory.enclave,undefined);
});

const {validateVersions}=require('../tools/check-version');
test('release metadata matches the runtime version and rejects mismatches in every metadata field',()=>{
 const make=()=>({version:'0.1.0',packages:{'':{version:'0.1.0'}}});
 assert.equal(validateVersions('0.1.0',make(),make()),'0.1.0');
 for(const field of ['package','lock','root']){
  const pkg=make(),lock=make();if(field==='package')pkg.version='0.2.0';if(field==='lock')lock.version='0.2.0';if(field==='root')lock.packages[''].version='0.2.0';
  assert.throws(()=>validateVersions('0.1.0',pkg,lock),/Version mismatch/);
 }
 for(const invalid of ['v0.1.0','01.1.0','0.1','0.1.0\n',2,null])assert.throws(()=>validateVersions(invalid,make(),make()),/stable MAJOR/);
});

const {stamp,checkBuild}=require('../tools/pr-version');
test('PR build must match GitHub and advance the target series numerically',()=>{
  checkBuild('0.2.100',100,'0.2.99');
  checkBuild('1.0.80',80,'0.9.99');
  assert.throws(()=>checkBuild('0.2.3',100,'0.2.2'),/Expected build/);
  assert.throws(()=>checkBuild('0.2.80',80,'0.2.100'),/advance/);
  assert.throws(()=>checkBuild('0.1.110',110,'0.2.100'),/advance/);
});
test('stamping synchronizes metadata and retains history and authored notes on rerun',t=>{
  const fs=require('node:fs'), path=require('node:path');
  const root=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'pr-version-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'docs/releases'),{recursive:true});
  for(const file of ['version.js','package.json','package-lock.json'])fs.copyFileSync(path.join(__dirname,'..',file),path.join(root,file));
  const file=name=>path.join(root,name);
  fs.writeFileSync(file('CHANGELOG.md'),'## [Unreleased]\n\n- Feature\n\n## [0.1.0]\n\n- History\n');
  const pr={number:123,title:'Test',url:'https://example.com/pull/123'};
  assert.equal(stamp(root,pr,'1.2'),'1.2.123');
  assert.equal(require('../tools/check-version').check(root),'1.2.123');
  const changelog=fs.readFileSync(file('CHANGELOG.md'),'utf8');
  assert.match(changelog,/## \[1\.2\.123\]\n\n- Feature/);
  assert.match(changelog,/- History/);
  fs.appendFileSync(file('docs/releases/1.2.123.md'),'Reviewed.\n');
  stamp(root,pr);
  assert.equal(fs.readFileSync(file('CHANGELOG.md'),'utf8'),changelog);
  assert.match(fs.readFileSync(file('docs/releases/1.2.123.md'),'utf8'),/Reviewed/);
});
