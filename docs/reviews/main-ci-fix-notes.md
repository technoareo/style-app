# Main CI fix — notes

Branch: `style-studio-main-ci-fix` (off `main` at `aac9d8d`). Not pushed.

## What failed

GitHub Actions run 52453244898 (CI, run 48) on `main`, commit `aac9d8d`
("Merge Build 023 premium design into main", 29 Dec 2026) concluded `failure`.
Job `build` failed at its **fifth step, "Audit runtime dependencies (fails on any
vulnerability)"**, which is `npm audit --omit=dev`. The `docker` job was skipped
because it `needs: build`. Every later `build` step never ran.

The failing step's own log needs a GitHub login, so the cause below was
reproduced locally with the same command on the same lock file.

## Cause

Not the design merge. Two advisories were published against runtime
dependencies after the previous green run, and the CI policy (Build 030) fails
on any vulnerability at any level:

| Package | Locked | Advisory | Severity | How it is used here |
|---|---|---|---|---|
| `better-auth` (and its exact-pinned `@better-auth/core`, `@better-auth/kysely-adapter`) | 1.7.7 | GHSA-q747-mqgr-4gh7: phone numbers can be claimed before they are verified (affects 0.4.12-beta.7 to 1.7.15) | high | The phone-number plugin is not used (no `phoneNumber` anywhere in `src/` or `scripts/`), so this is not reachable. CI still fails on it. |
| `semver` | 7.8.5 | GHSA-rfgr-cjwv-66j6: ReDoS in range parsing (7.0.0 to 7.8.5) | moderate | Transitive, through `sharp@0.35.5`. |

## Fix

- `better-auth` `^1.7.7` to `^1.7.32`; `@better-auth/core` and
  `@better-auth/kysely-adapter` `1.7.7` to `1.7.32` (these are pinned exactly and
  `better-auth` pins its adapters to its own version, so all three move together;
  1.7.32 is the newest 1.7.x, same minor line).
- `semver` 7.8.5 to 7.8.6 (lock file only, inside `sharp`'s existing range).
- No new dependency, no code change, no test or CI step changed or loosened.

Files: `package.json`, `package-lock.json`.

## Verification (local, in CI order)

| Step | Result |
|---|---|
| `npm ci` | ok |
| `npm audit --omit=dev` | **found 0 vulnerabilities** (was 1 high, 1 moderate) |
| `npm run typecheck` | clean |
| `npm run lint` | clean |
| saved-look fixture-exception `git grep` | clean |
| `npm test` | 871 tests, 865 pass, 0 fail, 6 skipped |
| `npm run build` | passes, packaging check passes |
| `npm run verify:packaging` | passes |
| `npm run verify:standalone` | passes (3 of 4 runs, see below) |
| `npm run test:e2e` | 170 tests: 167 passed, 3 skipped, 0 failed (own server on port 3400, throwaway data) |

## What is not verified

- The `docker` job (FashionCLIP image, mock-Ollama containers, encrypted backup
  drill, Compose + Caddy smoke) was not run: Docker is not available here. It was
  skipped on GitHub, so it has not run on `aac9d8d` either. It must be watched on
  the first push of this fix.
- The first `npm run build` attempt after `npm ci` failed in this folder with
  `SyntaxError: Unexpected end of JSON input` while copying traced files, and one
  `verify:standalone` run failed with `MODULE_NOT_FOUND`. Neither reproduced on
  the next three runs. The "Failed to copy traced files" warnings appear only in
  this working folder (Windows cannot apply the private-path excludes, see the
  comment in `next.config.mjs`); a fresh Linux checkout in CI does not trace the
  local `.data` and `.runtime` folders. Treated as a local flake, not a code fault.
- The 25 better-auth patch releases between 1.7.7 and 1.7.32 were not read
  line by line. This repo exercises sign-up, email verification, sign-in,
  password reset and sessions through `tests/auth*.test.ts`,
  `tests/e2e/auth.spec.ts` and the standalone check; they pass, but nothing was
  tested against a real SMTP server or a real phone.
- The CRLF failures of two `ciComposeSmoke023` tests only appear in fresh Windows
  worktrees or archives (they also fail on the pre-merge `main`); they pass here.

## Follow-up worth considering (not done)

A scheduled `npm audit` would have shown this the day the advisory was published
instead of on the next push. Adding it is a CI change, so it is left for you to
decide.

## A note on how the first e2e attempt went wrong

The first browser run was started while another `npm start` server (not started
by this work) held port 3000, so my own server failed with `EADDRINUSE` and the
tests ran against that other server's database with a different auth secret. Almost
every signed-in test returned 401. That run was discarded and nothing was
changed because of it. The tests are only meaningful against a server started
with the same `STYLE_DATA_DIR`; the passing run above used its own port and data
folder. That aborted run added one stray `signup-…@example.test` account to the
local `.data` database; the folder already held about 1,000 earlier test accounts.
