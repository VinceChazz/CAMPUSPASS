# Dependency security audit (PR #11 / `c08da0d`)

## Scope and evidence

- Date (local): 2026-12-20 14:34:46 +05:30
- Branch/commit audited: `arena/907d836e-campuspass` / `c08da0dfc97416aad7dd00e22a3f2e2a691944ef` (PR #11 head)
- Lockfile inspected: `package-lock.json` at the same commit (lockfileVersion 3)
- Commands run (repo root, against committed lockfile; no dependency changes made):
  - `npm audit --json` (exit code 1 because advisories exist)
  - `npm audit --omit=dev --json` (exit code 1 because advisories exist)

## Exact audit totals (reproduced)

| Scope | Total advisories | Critical | High | Moderate | Low | Info |
|---|---:|---:|---:|---:|---:|---:|
| Full (`npm audit`) | 54 | 0 | 0 | 54 | 0 | 0 |
| Production-only (`npm audit --omit=dev`) | 41 | 0 | 0 | 41 | 0 | 0 |

npm audit metadata (both reports): prod 1079, dev 426, optional 86, peer 62, total 1617 dependencies.

> Note: npm audit counts advisory entries (not unique CVEs/root causes). Counts can overlap across dependency chains.

## Production-only affected packages (41 moderate, 0 critical/high/low)

All production-only advisories are moderate.

Affected packages (`npm audit --omit=dev --json`): `@expo/bunyan`, `@expo/cli`, `@expo/config`, `@expo/config-plugins`, `@expo/metro-config`, `@expo/prebuild-config`, `@expo/rudder-sdk-node`, `@jest/transform`, `@nestjs/cli`, `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/testing`, `@react-native/babel-plugin-codegen`, `@react-native/babel-preset`, `@react-native/codegen`, `@react-native/community-cli-plugin`, `@react-native/dev-middleware`, `@react-native/metro-babel-transformer`, `babel-jest`, `babel-plugin-istanbul`, `babel-preset-expo`, `cacache`, `chromium-edge-launcher`, `del`, `expo`, `expo-asset`, `expo-constants`, `file-type`, `glob`, `jscodeshift`, `minimatch`, `qs`, `react-native`, `rimraf`, `sucrase`, `temp`, `tempy`, `test-exclude`, `uuid`, `xcode`.

### Exposure classification

- **API runtime/transitive (moderate):** `@nestjs/common`, `@nestjs/core`, `@nestjs/platform-express`, `@nestjs/testing`, `@nestjs/cli` (build/tooling present in dependency graph), `file-type` (Nest transitive), `qs` (transitive). These are in the server dependency graph. Reported issues are moderate transitive advisories; no critical/high runtime advisory was reproduced. Exposure is limited by server-side validation/auth and normal input handling, but patching is still required.
- **Mobile/Expo/React Native toolchain & build graph (moderate):** `expo`, `react-native`, `@expo/*`, `@react-native/*`, `babel-*`, `sucrase`, `xcode`, `chromium-edge-launcher`, `@expo/rudder-sdk-node`, `@expo/bunyan`, `uuid`, `temp`, `tempy`, `del`, `rimraf`, `cacache`, `glob`, `minimatch`, `jscodeshift`, `test-exclude`. Primarily build/dev/CLI/bundling exposure; some packages are included in the production dependency graph by the Expo/RN ecosystem. Risk is highest in developer/CI environments and when processing untrusted inputs during build.
- **Full-audit-only (not in prod-only) moderate advisories:** the 13 additional advisories in the full audit are dev/test-tooling chain entries; they affect developer/CI environments, not deployed production runtime.

## Remediation already applied (present in lockfile)

- `tar` overridden/pinned to 8.1.10 (Expo build chain)
- `@xmldom/xmldom` overridden to 0.9.12
- `body-parser` pinned to 1.20.9 and `multer` to 2.5.0 (including `@nestjs/platform-express` override)
- `postcss` overridden to 8.5.35
- `image-size` overridden to 2.4.0
- Prisma CLI/client aligned at 6.12.0
- Nest runtime kept on 10.4.22 line; Nest CLI updated independently

## Remaining moderate advisories — realistic remediation plan

1. **Nest 10.x transitive advisories (`@nestjs/common/core/platform-express/cli/testing`, `file-type`)**: plan a tested Nest 12 migration (major). Validate auth, validation pipes, multipart/body parsing, and the full API test suite before/after. Do not force-upgrade blindly.
2. **Expo SDK 52 / React Native 0.76 ecosystem (`expo`, `react-native`, `@expo/*`, `@react-native/*`, `glob/minimatch/cacache/uuid/qs` chains)**: remediate via a coordinated Expo SDK + React Native upgrade (major). Requires mobile regression and native build verification.
3. **Transitive `qs` / `minimatch` / `glob` chains**: reduce by upgrading the parent ecosystems above; avoid broad `npm audit fix --force` which can introduce breaking major changes.
4. **Operational controls until upgrades land**: keep lockfile pinned, use trusted registries/CI, avoid processing untrusted archives/inputs in build tooling, run `npm audit --omit=dev` before releases, and track upstream patched releases.

## Validation notes

- Audit reproduced from the committed lockfile at `c08da0d` in an isolated validation worktree; no dependencies were upgraded.
- No critical or high advisories were reproduced in full or production-only audits.
