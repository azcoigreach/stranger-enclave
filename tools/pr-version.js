'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {validateVersions} = require('./check-version');

function checkBuild(version, number, base) {
  if (!/^[1-9]\d*$/.test(String(number)) || version.split('.')[2] !== String(number)) {
    throw new Error(`Expected build ${number} for PR #${number}, found ${version}. Run npm run pr:stamp.`);
  }
  const current = version.split('.').map(BigInt), previous = base.split('.').map(BigInt);
  const changed = current.findIndex((value, i) => value !== previous[i]);
  if (changed < 0 || current[changed] < previous[changed]) {
    throw new Error(`PR version ${version} must advance target version ${base}. Update from the target and check merge order.`);
  }
}

function stamp(root, pr, series) {
  const read = file => fs.readFileSync(path.join(root, file), 'utf8');
  const pkg = JSON.parse(read('package.json')), lock = JSON.parse(read('package-lock.json'));
  const source = read('version.js');
  const exportLine = /^module\.exports = '(\d+\.\d+\.\d+)';$/m;
  const current = validateVersions(source.match(exportLine)?.[1], pkg, lock);
  series ??= current.split('.').slice(0, 2).join('.');
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(series)) throw new Error('Expected MAJOR.MINOR.');
  if (!Number.isSafeInteger(pr.number) || pr.number < 1) throw new Error('Invalid PR number.');
  const version = `${series}.${pr.number}`;
  const notesFile = `docs/releases/${version}.md`;
  const changelog = read('CHANGELOG.md');
  const pending = /^## \[Unreleased\][^\S\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(changelog);
  if (!pending) throw new Error('Missing Unreleased section.');
  const heading = `## [${version}]`;
  const summary = pending[1].trim() || `- ${pr.title}`;
  const link = `[PR #${pr.number}](${pr.url})`;
  const alreadyListed = changelog.split('\n').includes(heading);
  const files = new Map();
  if (!alreadyListed) {
    files.set('CHANGELOG.md', changelog.slice(0, pending.index) + `## [Unreleased]\n\n${heading}\n\n${summary}\n\n${link}\n\n` + changelog.slice(pending.index + pending[0].length));
  } else if (pending[1].trim()) {
    throw new Error(`Move pending entries into ${heading} and its release notes before restamping.`);
  }
  if (!fs.existsSync(path.join(root, notesFile))) {
    files.set(notesFile, `# Stranger Enclave v${version}\n\n${summary}\n\n${link}\n`);
  }
  pkg.version = lock.version = lock.packages[''].version = version;
  files.set('version.js', source.replace(exportLine, `module.exports = '${version}';`));
  files.set('package.json', JSON.stringify(pkg, null, 2) + '\n');
  files.set('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
  for (const [file, content] of files) fs.writeFileSync(path.join(root, file), content);
  return version;
}

function run(args) {
  const exec = (cmd, ...argv) => execFileSync(cmd, argv, {encoding:'utf8'}).trim();
  const root = exec('git', 'rev-parse', '--show-toplevel');
  process.chdir(root);
  if (args[0] === '--check' || args[0] === '--check-commit') {
    const [, number, baseSHA, sha] = args;
    if (!/^[a-f0-9]{40}$/.test(baseSHA || '')) throw new Error('Expected a base commit SHA.');
    let version;
    if (args[0] === '--check-commit') {
      if (!/^[a-f0-9]{40}$/.test(sha || '')) throw new Error('Expected the pushed commit SHA.');
      const read = file => exec('git', 'show', sha + ':' + file);
      version = validateVersions(read('version.js').match(/^module\.exports = '(\d+\.\d+\.\d+)';$/m)?.[1],
        JSON.parse(read('package.json')), JSON.parse(read('package-lock.json')));
      if (!read('CHANGELOG.md').split('\n').includes(`## [${version}]`)) throw new Error('Missing build changelog entry.');
      exec('git','cat-file','-e',sha + ':docs/releases/' + version + '.md');
    } else {
      version = require('./check-version').check(root);
    }
    const base = JSON.parse(exec('git', 'show', baseSHA + ':package.json')).version;
    checkBuild(version, number, base);
    console.log(`Verified PR #${number} as ${version} against ${base}.`);
    return;
  }
  const branch = exec('git', 'branch', '--show-current');
  if (!branch || /^(dev|main|release\/.*)$/.test(branch)) throw new Error('Stamp from a topic worktree.');
  const pr = JSON.parse(exec('gh', 'pr', 'view', '--json', 'number,title,url,state,headRefName,baseRefName'));
  if (pr.state !== 'OPEN' || pr.headRefName !== branch) throw new Error('Expected an open PR for the checked-out branch.');
  let series = args[0];
  if (args.length > 1) throw new Error('Usage: npm run pr:stamp -- [MAJOR.MINOR]');
  const base = JSON.parse(exec('gh', 'api', `repos/{owner}/{repo}/contents/package.json?ref=${encodeURIComponent(pr.baseRefName)}`));
  const baseVersion = JSON.parse(Buffer.from(base.content, 'base64').toString()).version;
  const current = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  if (pr.baseRefName === 'dev') {
    const pages = JSON.parse(exec('gh','api','--paginate','--slurp','repos/{owner}/{repo}/releases?per_page=100'));
    const next = require('./phase-release').developmentSeries(baseVersion,pages.flat());
    if (series && series !== next) throw new Error('Expected dev series ' + next);
    series = next;
  }
  checkBuild(`${series ?? current.split('.').slice(0,2).join('.')}.${pr.number}`, pr.number, baseVersion);
  console.log(`Stamped ${stamp(root, pr, series)} for ${pr.url}`);
}

if (require.main === module) run(process.argv.slice(2));
module.exports = {checkBuild, stamp};
