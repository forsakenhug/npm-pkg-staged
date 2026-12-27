# npm-pkg-staged

Stage an npm `pkg set` edit before replacing a standalone project's
`package.json`. Useful when a partial write would otherwise destroy the
original manifest, as reported in [npm/cli#10564](https://github.com/npm/cli/issues/10564).

Run from the directory holding the manifest, with Node 20+ and the path
to your own trusted npm CLI entry point:

```text
node /path/to/staged-set.mjs /path/to/npm/bin/npm-cli.js license=MIT
node /path/to/staged-set.mjs /path/to/npm/bin/npm-cli.js --json private=true
```

The tool runs npm offline on a sibling staging copy. Only a successful
process and parseable JSON can reach the final rename. A failed write or
rename does not trigger an in-place fallback. Do not run this alongside
other writers. The stale-content check is not a lock. It does not cover
workspace roots, `.npmrc`, ACL/extended-attribute preservation, bind-mounted
files, or crash/power-loss durability. This is not an npm patch.

Tests: `node --test staged-set.test.mjs`. To include both npm integration
tests, set TEST_NPM_CLI to the absolute path of your npm CLI first.
Verified with Node 24.20.0 and npm 11.19.0 on Windows with an injected
EFBIG after the first 4096 bytes. No real disk was filled.
