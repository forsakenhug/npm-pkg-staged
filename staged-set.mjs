import * as fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export function stagedSet({ cwd, npmCli, edits, json = false, run = spawnSync }) {
  if (!edits.length || edits.some(x => x.startsWith('-') || x.indexOf('=') < 1))
    throw Error('Give one or more key=value arguments.');
  const target = path.join(cwd, 'package.json');
  const meta = fs.lstatSync(target);
  if (!meta.isFile() || meta.nlink !== 1)
    throw Error('Expected a regular package.json, not a link.');
  const before = fs.readFileSync(target);
  const parse = b => JSON.parse(b.toString('utf8').replace(/^\uFEFF/, ''));
  const manifest = parse(before);
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) || 'workspaces' in manifest)
    throw Error('Only a standalone package with a JSON object is supported.');
  const stage = fs.mkdtempSync(path.join(cwd, '.npm-pkg-stage-'));
  const candidate = path.join(stage, 'package.json');
  try {
    fs.writeFileSync(candidate, before, { flag: 'wx', mode: 0o600 });
    const env = Object.fromEntries(Object.entries(process.env).filter(([k])=> !/^npm_config_/i.test(k)));
    const result = run(process.execPath, [npmCli, 'pkg', 'set', ...edits, ...(json?['--json']:[])], {
      cwd: stage, stdio: 'inherit', env: {
        ...env, npm_config_cache: path.join(stage, 'cache'),
        npm_config_userconfig: path.join(stage, 'user.npmrc'),
        npm_config_globalconfig: path.join(stage, 'global.npmrc'),
        npm_config_offline: 'true', npm_config_update_notifier: 'false',
        npm_config_workspaces: 'false',
      },
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error('npm did not complete; original manifest was not replaced.');
    const next = fs.readFileSync(candidate);
    parse(next);
    if (next.equals(before)) return false;
    if (process.platform !== 'win32') fs.chmodSync(candidate, meta.mode & 0o777);
    const handle = fs.openSync(candidate, 'r+');
    try {fs.fsyncSync(handle);} finally {fs.closeSync(handle);}
    const now = fs.lstatSync(target);
    if (!now.isFile() || now.nlink !== 1 || now.ino !== meta.ino || now.dev !== meta.dev ||
        now.mode !== meta.mode || !fs.readFileSync(target).equals(before))
      throw Error('Manifest changed during staging; not replacing it.');
    fs.renameSync(candidate, target);
    return true;
  } finally {
    try {fs.rmSync(stage, {recursive:true, force:true});} catch (error) {
      console.error('Warning: could not remove the temporary staging directory:', error.code);
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let [npmCli, ...edits] = process.argv.slice(2);
    if (!npmCli) throw Error('Usage: node staged-set.mjs /path/to/npm-cli.js [--json] key=value ...');
    npmCli = path.resolve(npmCli);
    const json = edits[0] === '--json';
    if (json) edits.shift();
    stagedSet({cwd:process.cwd(), npmCli, edits, json});
  } catch (e) {console.error(e.message); process.exitCode=1;}
}
