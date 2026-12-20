# Dependency security review (Phase 1.1)

## Remediation update — PR #11 security correction

The dependency remediation completed on 2026-12-20 produced the following production audit state:

- Critical: 0
- High: 0
- Moderate: 41
- Low: 0

Key remediations:

- `tar` is overridden to 8.1.10 through the Expo build chain.
- `@xmldom/xmldom` is overridden to 0.9.12.
- `body-parser` is pinned to 1.20.9 and `multer` to 2.5.0, including a package-scoped override for `@nestjs/platform-express`.
- `postcss` is overridden to 8.5.35.
- `image-size` is overridden to 2.4.0.
- Prisma CLI/client are aligned to 6.12.0 outside the affected advisory range; the repository's existing schema and engine configuration are retained.
- Runtime Nest packages remain on the compatible 10.4.22 line. The Nest CLI is updated independently to 11.0.24 for build tooling.
- Expo remains on SDK 52 with React Native 0.76.9 and compatible mobile web runtime packages.

The remaining 41 moderate advisories are primarily transitive Expo/React Native build tooling and test-tool chains. No critical or high production advisories remain in the final `npm audit --omit=dev` report. Moderate advisories require continued monitoring and future coordinated SDK/toolchain upgrades.

## Summary

Baseline `npm install` audit reported 61 entries: 3 low, 39 moderate, 17 high, 2 critical. After lockfile refresh and upgrading Next.js from 14.x to 15.5.31 with successful web build, current `npm audit --json` reports 75 advisory records: **3 low, 54 moderate, 17 high, 1 critical** (final run on 2026-12-20). npm advisory counts are per affected package, not unique root causes; overlapping dependency chains mean counts differ from unique vulnerabilities. `npm audit fix` was attempted without `--force`; a forced major rewrite was deliberately avoided.

## Direct dependency exposure reported by npm

| Direct package | Severity | Current safe fix indication | Action |
|---|---:|---|---|
| `@nestjs/cli` | High | Nest CLI 12 (major) | Not upgraded; requires Nest tooling major migration. |
| `@nestjs/common` | Moderate | In-range fix indicated | Current Nest 10 package is affected through `file-type`; should update when compatible release is confirmed. |
| `@nestjs/core` | Moderate | Nest 12.7.x (major) | Not upgraded; major framework migration requires compatibility/test work. |
| `@nestjs/platform-express` | High | Nest 12.7.x (major) | Not upgraded; audit traces body-parser/multer and core. |
| `expo` | High | Expo 58 (major SDK) | Not upgraded; it implies coordinated Expo/RN/React Native native module changes. |
| `jest` | Moderate | Jest 30.4.2 (major from installed 30.5.x per registry report) | Test toolchain upgrade deferred to keep ts-jest/test behavior validated. |
| `next` | Moderate | Next 16.5.3 (major) | Upgraded from 14 to 15.5.31; current audit still flags this and requests Next 16. |
| `prisma` | High | npm reports a non-major fix | Current Prisma CLI is 6.19.x due its semver range; fix could not be validated because Prisma engine download was blocked. |
| `react-native` | Moderate | 0.89.1 (major) | Not upgraded; coordinated Expo SDK/native change needed. |
| `ts-jest` | Moderate | Suggested ts-jest 29.1.2 | Audit's suggested version is older than current; no blind downgrade applied. |

Transitive high/critical findings include `tar` (critical; Expo CLI chain), `@xmldom/xmldom`, `body-parser`, `multer`, `postcss`, `glob`, `cacache`, `tmp`, and Prisma config dependencies. Multiple medium/low findings include `uuid`, `qs`, `picomatch`, Jest internals and Expo/React Native packages. Use `npm audit --json` with the committed lockfile to refresh exact advisory URLs and dependency paths at remediation time.

## Remediation and risk

- Upgraded Next.js to 15.5.31 and verified a production build; this reduced the critical count from two to one but Next remains flagged by the current advisory database.
- No `npm audit fix --force` was used. Expo, React Native, Nest 12, and Next 16 upgrades are major migrations and need platform-specific regression testing.
- Do not treat dev-only reachability as zero risk: install/build tooling vulnerabilities can affect CI/developer machines. Keep CI dependencies pinned, use trusted lockfile installs, and avoid processing untrusted archives.
- Before production, schedule coordinated major upgrades for Next/Nest/Expo, then rerun audit, API/web/mobile builds and platform tests. Do not release while critical/high findings remain without documented risk acceptance and mitigation.

## Validation constraints

The workspace has no Docker executable, local PostgreSQL server, or network access to `binaries.prisma.sh`. Prisma CLI `validate` and `generate` could not download the native schema/query engine, and no migrations or live DB tests were run. Prisma's bundled WASM DMMF parser validated the current schema and the official Prisma client generator completed via local Prisma internals with downloads disabled; the API build and unit tests passed with that generated client. No disposable database was created or cleaned up. Expo doctor/mobile native validation was not run.
