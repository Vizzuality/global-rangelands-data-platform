# Security Deferrals — Dependency Vulnerabilities

This document records dependency vulnerabilities that were **knowingly deferred** during
the audit of **2026-07-02**, together with the reason for deferral, a reachability
assessment, and the concrete remediation path for each. It is the companion to the fixes
applied on branch `fix/deps/audit-2026-07-02` (see the `fix(deps): …` commits).

Deferrals follow the project's vulnerability guidelines: a fix may be deferred when the
only available remediation is a **major-version upgrade** (which requires explicit
sign-off and dedicated testing) or when the contextual **reachability** of the flagged
code path is low. Each entry below states which applies.

---

## Summary

| Area | Deferred advisories | Root cause | Remediation |
|------|--------------------|------------|-------------|
| `client` — orval | ✅ **Resolved 2026-07-07** (was 3: 1 critical, 1 high, 1 moderate) | orval 6→8 is a breaking major upgrade | Done — bumped to orval [8.20.0](https://github.com/orval-labs/orval/releases/tag/v8.20.0); see §1 |
| `cms` — Strapi tree | ✅ **Resolved 2026-07-08** (post-4.26.2 was 5 critical, 51 high) | transitive deps pinned by Strapi's dependency tree | Done — upgraded to Strapi [5.50.0](https://github.com/strapi/strapi/releases/tag/v5.50.0); see §2 |
| `client` — `image-size` | 2 (high) | `deck.gl` → `@loaders.gl/textures` → `texture-compressor` pins `image-size@2.0.2`; both advisories publish `patched: <0.0.0` — no fixed release exists | await an upstream `image-size` fix; see §5 |
| `cms` — `react-router` / `uuid` / `@ai-sdk/provider-utils` | 6 (5 moderate, 1 low) | `@strapi/admin@5.52.0` peer-pins `react-router-dom@^6.30.3` and no 6.x patch exists; `uuid` path unreachable; `@ai-sdk/provider-utils` unpatched | Strapi 5 must adopt react-router 7; see §2 |
| `cloud_functions/earth_engine_tiler` — googleapis tree | 6 (moderate) | pinned by `@google/earthengine@0.1.x` → `googleapis@92`, and by `@google-cloud/functions-framework@3.4.0` → `cloudevents` → `uuid` | `@google/earthengine` 0.x→1.x and `@google-cloud/functions-framework` 3→5 major upgrades |
| `data-processing` — global `uv` tool | 5 | outdated **local** `uv` install, not a repo dependency | `uv self update` (developer/CI environment) |

Everything **not** listed here was fixed on the branch (Python tornado/jupyter-server/
jupyterlab/bleach; tiler express/validator/node-forge/jws; client axios/form-data/qs/
js-yaml/@babel/core).

---

## 1. `client` — orval upgrade (✅ RESOLVED 2026-07-07)

**Status:** Resolved by bumping `orval` `6.29.1 → 8.20.0` (exact) — the latest stable as of
2026-07-07. All three advisories below are cleared: `pnpm audit` reports zero remaining
advisory paths through `orval`. The "Why deferred / Reachability / Remediation path" sections
below are retained as the historical record of the deferral.

**Advisories cleared**

| Package | Severity | Advisory | Path |
|---------|----------|----------|------|
| `@orval/core` | **Critical** | [GHSA-h526-wf6g-67jv](https://github.com/advisories/GHSA-h526-wf6g-67jv) | `orval > @orval/core` |
| `@orval/mock` | **High** | [GHSA-f456-rf33-4626](https://github.com/advisories/GHSA-f456-rf33-4626) | `orval > @orval/mock` |
| `js-yaml` (3.x) | Moderate | [GHSA-h67p-54hq-rp68](https://github.com/advisories/GHSA-h67p-54hq-rp68) | `orval > @apidevtools/swagger-parser > … > js-yaml` |

### Resolution (what was actually done)

Bumped `orval` to **8.20.0** — the latest stable as of 2026-07-07 — for security reasons.
orval 8's stricter codegen needed some accompanying config changes:

1. Bumped `orval` to `8.20.0` (exact) in `client/package.json`.
2. Added `input.override.transformer` (`client/orval-transform.ts`) doing **two** spec
   repairs orval 8 needs (v6 tolerated both): widen `populate` to also accept `string[]`
   (orval 8's default object type moved `any`→`unknown`, which rejects the arrays that
   compiled by accident under v6), and force URL-templated params to `in: "path"` so orval
   8's new pre-generation spec validation accepts `/upload?id={id}`.
3. Set `httpClient: "axios"` — orval 8's default httpClient changed to `fetch`, whose call
   shape is incompatible with the custom axios mutator.
4. Switched `prettier: true` → `formatter: "prettier"` (the legacy flag is a no-op in v8).
5. Regenerated `src/types/generated/`; `pnpm check-types` green; map + datasets smoke-tested
   (array `populate[]=…` serialization confirmed on the wire, relations populate).

The arrays remain arrays on the wire, so runtime behavior is unchanged (see the disproven
comma-join workaround below).

### Why deferred

Upgrading `orval` 6→7 is a **breaking major upgrade**. orval 7 regenerates the API client
with stricter parameter types derived from the OpenAPI spec, which breaks **6 call sites**:
the app passes `populate` as a `string[]` (e.g. `populate: ["layers", "layers.layer"]`),
but orval 7 types `populate` as `string | { [k: string]: unknown }` (no array member).

- `src/app/[locale]/map/page.tsx`
- `src/components/map/tooltip/components/rangelands.tsx`
- `src/containers/datasets/index.tsx`
- `src/containers/datasets/item.tsx`
- `src/containers/map/legends/item.tsx`
- `src/hooks/use-sync-layers-order.tsx`

The obvious "fix" — converting the arrays to comma-joined strings — was **empirically
disproven** as a safe workaround. The API client uses a plain axios instance with **no
custom `paramsSerializer`**, so:

| App code | axios wire format | Strapi (`qs.parse`) receives | Result |
|----------|-------------------|------------------------------|--------|
| `["layers","layers.layer"]` (current) | `populate[]=layers&populate[]=layers.layer` | `{ populate: ["layers","layers.layer"] }` | ✅ both relations populate |
| `"layers,layers.layer"` (comma) | `populate=layers,layers.layer` | `{ populate: "layers,layers.layer" }` | ❌ single invalid relation name — population silently breaks |

So the arrays are load-bearing and must stay arrays on the wire.

### Reachability — low

- **Build-time only.** orval runs solely via the `types` npm script (codegen). The deployed
  app ships the *generated* code, not orval. Nothing in the production runtime path executes
  the vulnerable code.
- **`@orval/mock` path is disabled.** `orval.config.ts` sets `mock: false`, so mock
  generation — the entire trigger for GHSA-f456-rf33-4626 — never runs.
- **`@orval/core` trigger field is absent.** The critical injection requires
  `x-enum-descriptions` in the spec. The input spec
  (`cms/src/extensions/documentation/documentation/1.0.0/full_documentation.json`) contains
  **0** occurrences of `x-enum-descriptions` (and 0 `x-enum-varnames`), so even running
  codegen against today's spec does not exercise the vulnerable path.
- **First-party, local input.** orval reads a committed spec generated by our own Strapi,
  not a remote/untrusted URL. Exploitation would require writing a malicious
  `x-enum-descriptions` into that committed file — i.e. an insider/supply-chain vector, not
  an external attacker.

**Caveat:** low ≠ zero. The pre-commit hook runs `pnpm types` on every commit (and CI
regenerates), so a poisoned spec *would* execute in developer/CI environments. The absence
of `x-enum-descriptions` is a snapshot, not a guarantee.

### Remediation path

Do this as a dedicated, tested piece of work:

1. Upgrade `orval` to the latest 7.x (pin exact).
2. Add an `input.override.transformer` in `orval.config.ts` that retypes every `populate`
   parameter as `string | string[]`, so generated types match the arrays the app passes.
   This preserves runtime behavior with no per-call-site casts.
3. Run `pnpm types` to regenerate `src/types/generated/`, then `pnpm check-types` — expect
   green with no source changes.
4. Smoke-test the map and datasets views against a live Strapi to confirm population still
   works end-to-end.

> **Update 2026-07-21** (branch `fix/deps/audit-2026-07-21`): `client` swept to **0 advisories**
> (was 4 high / 2 low) via within-major pnpm overrides: `orval>js-yaml`→4.3.0
> ([GHSA-52cp-r559-cp3m](https://github.com/advisories/GHSA-52cp-r559-cp3m)), `brace-expansion`
> 1/2/5→1.1.16/2.1.2/5.0.7 ([GHSA-3jxr-9vmj-r5cp](https://github.com/advisories/GHSA-3jxr-9vmj-r5cp)),
> `express>body-parser`→1.20.6 ([GHSA-v422-hmwv-36x6](https://github.com/advisories/GHSA-v422-hmwv-36x6)),
> `eslint-plugin-react-hooks>@babel/core`→7.29.7
> ([GHSA-4x5r-pxfx-6jf8](https://github.com/advisories/GHSA-4x5r-pxfx-6jf8)). `pnpm check-types`,
> `eslint`, and `next build` all green. No client deferrals remain.

---

## 2. `cms` — Strapi 5 upgrade (✅ RESOLVED 2026-07-08)

**Status:** Upgraded all `@strapi/*` packages `4.26.2 → 5.50.0` (exact) — the latest stable
as of 2026-07-08 — for security reasons. The runtime-reachable, unauthenticated
**relational-filter data leak** (`GHSA-rjg2-95x7-8qmx`, patched ≥5.37.0) is cleared, and
`pnpm audit` now reports **0 critical** in `cms` — down from **5 critical / 51 high** at
`4.26.2` to **0 critical / 12 high / 16 moderate / 8 low**. The remaining high/moderate/low
items are build-time, CLI, install-time and admin-bundle transitives not on the production
runtime attack surface. The "why deferred" record is retained below as history.

### Resolution (what was done)

Coordinated CMS + client upgrade (PR [#167](https://github.com/Vizzuality/global-rangelands-data-platform/pull/167)):

1. `@strapi/*` (`strapi`, `plugin-users-permissions`, `plugin-documentation`, `plugin-cloud`)
   → `5.50.0`; removed `@strapi/plugin-i18n` (i18n is core in v5). CMS Node runtime → `24.15.0`
   (Strapi 5 requires Node ≥20).
2. Replaced `strapi-plugin-slugify` (no v5 release) with a document-service middleware
   (`cms/src/index.ts`) that slugs every `api::*` type with `title` + `slug`; slug lookups
   moved to standard `filters[slug][$eq]` queries.
3. Replaced `strapi-plugin-import-export-entries` (no v5 release) with
   [`import-export-data`](https://github.com/newproweb/strapi-plugin-import-export-data)
   `5.4.4` (per-collection CSV/JSON/XLSX from the admin); bumped `strapi-plugin-config-sync`
   → `3.2.0`.
4. Pinned `shell-quote` → `1.9.0` via a pnpm override, clearing the last critical (a
   `concurrently` dev-tooling transitive, `GHSA-w7jw-789q-3m8p`).
5. Migrated the client to the v5 flat API response shape and regenerated the orval types.

> **Update 2026-08-17** (branch `fix/deps/audit-2026-08-17`): `@strapi/*`
> 5.50.0→[5.52.0](https://github.com/strapi/strapi/releases/tag/v5.52.0) plus scoped pnpm
> overrides took `cms` from 45 → 6 advisories, **0 high**. The parent bump alone cleared
> `js-yaml`, `nodemailer` ([GHSA-p6gq-j5cr-w38f](https://github.com/advisories/GHSA-p6gq-j5cr-w38f),
> the 8→9 major deferred on 2026-07-17 — Strapi's sendmail provider now ships it),
> `sharp`, `dompurify` and `elliptic`. Overrides then pinned `vite` →6.4.3
> ([GHSA-fx2h-pf6j-xcff](https://github.com/advisories/GHSA-fx2h-pf6j-xcff), which also carries
> `esbuild` ^0.25.0 and clears the coupled build-time deferral from 2026-07-21), `undici` →7.29.0,
> `postcss` →8.5.26 under both `css-loader` and `vite`, `hono` →4.13.2, `@hono/node-server`
> →1.19.17, `ip-address` →10.5.0, `tar` →7.5.22, `ajv > fast-uri` →3.1.5 and `brace-expansion`
> →1.1.18 / 2.1.4 / 5.0.9. `strapi build` verified (admin panel bundles).
>
> **Newly deferred here:** `react-router` ×2 +
> `react-router-dom` ([GHSA-jjmj-jmhj-qwj2](https://github.com/advisories/GHSA-jjmj-jmhj-qwj2),
> which publishes `patched: <0.0.0` for the 6.x line). `@strapi/admin@5.52.0` declares
> `peerDependencies.react-router-dom: ^6.30.3`, so 7.x cannot be adopted until Strapi 5 migrates;
> `react-router-dom` is declared in `cms/package.json` solely to satisfy that peer and is imported
> nowhere in `cms/src`. `uuid` remains deferred on reachability grounds
> ([GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) affects `v3`/`v5`/`v6`
> with an explicit `buf` argument; `gaxios` and `exceljs` both call `v4`), and
> `@ai-sdk/provider-utils` still has no published patch.
>
> A stale nested `node_modules` directory can survive a Strapi bump under this project's
> `node-linker=hoisted` setting and surface as a rollup build error
> (`"lazyValidator" is not exported by @ai-sdk/provider-utils`) even when `pnpm-lock.yaml` is
> correct. `rm -rf node_modules && pnpm install` resolves it; the lockfile needs no change.

### Why deferred (historical)

Before the upgrade, all `@strapi/*` packages were bumped within major 4 (`4.24.2 → 4.26.2`,
the terminal 4.x release), clearing 32 advisories (5 critical + 12 high) — including the
Content-Type-Builder SQL injection and the koa ReDoS/Host-Header criticals. The remainder
required Strapi 5 because:

- **Strapi 4 is end-of-life** (`4.26.2`, June 2026, is the last 4.x release) — the remaining
  transitive advisories would never be patched on the 4.x line, and scoped overrides are
  fragile against Strapi's pinned old majors.
- The remaining items were either **Strapi-5-only fixes** (the data-leak critical, patched in
  `5.37.0`) or **low runtime reachability** (admin/CLI/build/install-time).

Full reachability tiering and the migration record are in **`CMS-VULN-ASSESSMENT.md`** (repo root).

> **Update 2026-07-17** (branch `fix/deps-braces-minimatch-advisories`): a fresh Peek batch
> flagged two `cms` items post-dating the Strapi 5 upgrade.
> - **`braces` cleared** — [CVE-2024-4068](https://github.com/advisories/GHSA-grv7-fg5c-xmjg):
>   `braces@3.0.2` (pulled by `chokidar@3.6.0` + `micromatch@4.0.5`, Strapi admin build/watch
>   tooling) pinned to **3.0.3** via pnpm override. Within-major patch, build-time only.
> - **`nodemailer` deferred** — [GHSA-p6gq-j5cr-w38f](https://github.com/advisories/GHSA-p6gq-j5cr-w38f)
>   (message-level `raw` option bypasses `disableFileAccess`/`disableUrlAccess` → arbitrary
>   file read + SSRF; patched **9.0.1**). Installed `nodemailer@8.0.9` is pinned by
>   `@strapi/provider-email-sendmail@5.50.0` (Strapi's **default** email provider — no custom
>   provider is configured in `config/plugins.js`). Deferred because the fix is an **8→9 major
>   bump** of a transitive pinned by the Strapi provider; forcing it risks the provider.
>   **Reachability — low:** the vulnerable path requires a caller passing an untrusted
>   message-level `raw` option; Strapi's email service API never exposes `raw` to external
>   input, and `email_confirmation` is `false` / `email_reset_password` is `null`, so the
>   sendmail paths are barely exercised. **Remediation:** bump nodemailer to ≥9.0.1 once
>   `@strapi/provider-email-sendmail` declares compatibility (verify email send in a dedicated
>   change), or swap to a provider on a patched nodemailer line.

> **Update 2026-07-21** (branch `fix/deps/audit-2026-07-21`): full audit sweep. `cms` went
> from **1 critical / 14 high / 18 moderate / 8 low (41)** to **0 critical / 2 high / 4
> moderate / 3 low (9)** via within-major pnpm overrides. **Cleared:** `tar`→7.5.20
> ([GHSA-23hp-3jrh-7fpw](https://github.com/advisories/GHSA-23hp-3jrh-7fpw) critical +
> [GHSA-8x88-c5mf-7j5w](https://github.com/advisories/GHSA-8x88-c5mf-7j5w) high + 2 moderate),
> `jws`→3.2.3/4.0.1 ([GHSA-869p-cjfg-cm3x](https://github.com/advisories/GHSA-869p-cjfg-cm3x)),
> `adm-zip`→0.6.0 ([GHSA-xcpc-8h2w-3j85](https://github.com/advisories/GHSA-xcpc-8h2w-3j85)),
> `ws`→8.21.1 ([GHSA-96hv-2xvq-fx4p](https://github.com/advisories/GHSA-96hv-2xvq-fx4p)),
> `lodash-es`→4.18.1, `validator`→13.15.35
> ([GHSA-vghf-hv5q-vc2g](https://github.com/advisories/GHSA-vghf-hv5q-vc2g)), `minimatch`→3.1.5,
> `picomatch`→2.3.2, `micromatch`→4.0.8, `brace-expansion`→1.1.16, `bn.js`→4.12.5, `ajv`→6.15.0/8.20.0,
> `qs`→6.15.3, `yaml`→1.10.3, `diff`→3.5.1/5.2.2, `@babel/runtime`→7.29.7, `@babel/core`→7.29.7.
> Strapi build + admin panel build verified green. **Newly deferred (5):**
> - **`vite`** ([GHSA-fx2h-pf6j-xcff](https://github.com/advisories/GHSA-fx2h-pf6j-xcff) high +
>   2 moderate; patched ≥6.4.3). Installed `5.4.21`, pinned by `@strapi/strapi@5.50.0`; the fix is
>   only on the **6.x line** — a major bump of Strapi's admin bundler. Build-time/admin-only, not
>   on the production runtime surface. Remediation: bump when Strapi ships vite 6, or in a dedicated
>   admin-build change.
> - **`esbuild`** ([GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)
>   moderate via `vite>esbuild`; [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr)
>   low via `esbuild-loader>esbuild`, Windows dev-server file read). Both are build-time; forcing the
>   patched minor conflicts with vite/esbuild-loader's declared esbuild range. Deferred with vite;
>   Linux CI/build unaffected.
> - **`uuid`** ([GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) moderate).
>   Installed `8.3.2` via `grant>request-oauth>uuid`; patched **≥11.1.1** — an 8→11 major bump.
>   **Reachability — low:** the flaw needs a caller passing `buf`; `request-oauth` calls `uuid.v4()`
>   with no buffer. Remediation: bump when `grant`/`request-oauth` move off uuid 8.
> - **`elliptic`** ([GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84) low)
>   via `@strapi/plugin-users-permissions>jwk-to-pem>elliptic`. **No patched version published**
>   (advisory `patched: <0.0.0`) — nothing to bump to. Monitor for a fix.
> - **`@ai-sdk/provider-utils`** ([GHSA-866g-f22w-33x8](https://github.com/advisories/GHSA-866g-f22w-33x8)
>   low) via `@strapi/content-type-builder`'s AI feature. **No patched version published**
>   (`patched: <0.0.0`); admin-only. Monitor for a fix.
>
> `nodemailer` remains deferred as recorded above. `client` was also swept the same day — see §1.

---

## 3. `cloud_functions/earth_engine_tiler` — googleapis tree (deferred)

**Deferred advisories**

| Package | Severity | Path |
|---------|----------|------|
| `@google/earthengine` | Moderate | direct (pulls `googleapis`) |
| `googleapis` | Moderate | `@google/earthengine > googleapis` |
| `googleapis-common` | Moderate | `googleapis > googleapis-common` |
| `uuid` | Moderate | `googleapis-common > uuid` |

All four are pinned by `@google/earthengine@0.1.405`, which depends on the old
`googleapis@92` → `google-auth-library@7` → `googleapis-common@5` → `uuid@8` chain.

> **Update 2026-07-09** (branch `fix/deps/audit-2026-07-09`): the tiler's newly-surfaced
> dev-tooling advisories were cleared — `shell-quote` 1.8.1→1.9.0 (critical, GHSA #626, via
> `concurrently`), `form-data` 4.0.0→4.0.6 (via `@types/node-fetch`), `tmp` 0.0.33→0.2.6
> (scoped override on `external-editor`), `js-yaml` 4.1.0→4.3.0 (via `eslint`). The
> googleapis-tree deferrals below (incl. `uuid`) are unaffected and remain deferred.
>
> **Update 2026-07-16** (branch `fix/deps/audit-2026-07-16`): three more dev-tooling
> advisories cleared via scoped overrides — `flatted` 3.2.7→3.4.2
> ([GHSA-rf6f-7fwh-wjgh](https://github.com/advisories/GHSA-rf6f-7fwh-wjgh)), `lodash`
> 4.17.21→4.18.1 ([GHSA-r5fr-rjxr-66jc](https://github.com/advisories/GHSA-r5fr-rjxr-66jc)
> + 2 moderate), and `tmp` bumped 0.2.6→0.2.7
> ([GHSA-7c78-jf6q-g5cm](https://github.com/advisories/GHSA-7c78-jf6q-g5cm)). All are
> `development`-scope (eslint/gts/glob tooling), not shipped in the deployed function; `tsc`
> compile verified. `lodash` is pinned to **4.18.1**, not the deprecated (pulled) 4.18.0.
> **Still deferred:** `minimatch`→10.2.3, `picomatch`→4.0.4 and `uuid`→12.0.1 are
> major-version bumps of transitives pinned by `googleapis`/`gts`; `minimatch`/`picomatch`
> are dev-only and unreachable, `uuid` stays as in the googleapis-tree section below.
>
> **Update 2026-07-17** (branch `fix/deps-braces-minimatch-advisories`): **`minimatch`
> cleared** — [CVE-2026-27903](https://nvd.nist.gov/vuln/detail/CVE-2026-27903) (unbounded
> recursive backtracking in `matchOne()` on multiple non-adjacent `**` segments). The two
> resolved copies were bumped **within their majors** via npm overrides — top-level
> `minimatch@3.1.2 → 3.1.3`, and `@typescript-eslint/typescript-estree`'s `9.0.4 → 9.0.7`.
> Both are patch-level, so this supersedes the earlier "minimatch→10.2.3 major, deferred"
> note above: the CVE fix does **not** need the 10.x major. Both copies are `development`
> scope (eslint/gts tooling), not shipped in the deployed function; `tsc` compile unaffected.

> **Update 2026-08-17** (branch `fix/deps/audit-2026-08-17`): the tiler's dev chain was
> cleared, 16 → 6 advisories. `gts` 5.3.0→[5.3.1](https://github.com/google/gts/releases/tag/v5.3.1)
> and `nodemon` 3.1.3→[3.1.14](https://github.com/remy/nodemon/releases/tag/v3.1.14) as direct
> bumps; scoped npm overrides for `minimatch` 3.1.3→3.1.5 and 9.0.7→9.0.9, `brace-expansion`
> →1.1.18 ([GHSA-rgw5-rvv9-x895](https://github.com/advisories/GHSA-rgw5-rvv9-x895),
> [GHSA-mh99-v99m-4gvg](https://github.com/advisories/GHSA-mh99-v99m-4gvg)), `ajv` →6.15.0 /
> 8.20.0, `js-yaml` →4.3.1, `picomatch` →2.3.2, `micromatch` →4.0.8, `cross-spawn` →7.0.6,
> `semver` →5.7.2 / 6.3.1 / 7.8.5, `@babel/runtime` →7.29.7, and `express > body-parser`
> →1.20.6. All are `development` scope except `body-parser`; `tsc` compile verified. `gts lint`
> remains red (607 prettier errors) identically on the pre-change dependency tree — pre-existing,
> unrelated to this branch.
>
> **Newly deferred here:** `@google-cloud/functions-framework` 3.4.0→**5.0.5** is the only route
> to a patched `cloudevents` → `uuid`, and it is a major upgrade of the function runtime itself.
> It joins the `@google/earthengine` deferral below; the remaining 6 advisories are all in these
> two chains (`uuid`, `googleapis`, `googleapis-common`, `cloudevents`).

### Why deferred

- The clean fix is upgrading `@google/earthengine` to its current release, which is a
  **0.x → 1.x major upgrade** of the core Earth Engine SDK — a breaking change to the
  tiler's GEE usage that needs dedicated testing.
- Overriding the transitives instead would require forcing `googleapis-common` (5→8) and
  `uuid` (8→11) to their patched majors, which would break `googleapis@92`.

### Reachability — low/moderate

`uuid` (GHSA: missing buffer bounds check in v3/v5/v6 when `buf` is provided) is not
reachable: `googleapis-common` uses `uuid.v4()` without a `buf` argument. The `googleapis`/
`googleapis-common` advisories are moderate DoS/parsing issues on the GCP client path.

### Remediation path

Upgrade `@google/earthengine` to the latest 1.x in a dedicated change; verify service-
account auth and tile generation still work, then re-run `npm audit --omit=dev`.

---

## 4. `data-processing` — global `uv` tool (not a repo dependency)

`uvx uv-secure` flags the **globally installed `uv` tool** (v0.5.18, 5 advisories:
GHSA-8qf3-x8v5-2pj8, GHSA-w476-p2h3-79g9, GHSA-pqhf-p39g-3x64, GHSA-pjjw-68hj-v9mw,
GHSA-4gg8-gxpx-9rph). This is the **developer's local `uv` install**, not a dependency
declared by this repository, so it is not fixable via the lockfile.

**Action (per environment, not per repo):** `uv self update` (patched in uv ≥0.11.15).

> Note for maintainers: `uv 0.5.18` also writes an **older lockfile format** (`version = 1`
> without `revision`). Running `uv lock` with it downgrades `data-processing/uv.lock` and
> produces a ~2900-line spurious diff. Until the local `uv` is updated, run lockfile
> operations with a modern uv, e.g. `uvx uv@latest lock --upgrade-package <pkg>`.

---

## 5. `client` — `image-size` (deferred)

**Deferred advisories**

| Package | Severity | Advisory | Path |
|---------|----------|----------|------|
| `image-size` | **High** | [GHSA-w3rx-r6r6-pgpr](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr) — ICNS parser infinite loop | `@deck.gl/geo-layers > @deck.gl/mesh-layers > @loaders.gl/gltf > @loaders.gl/textures > texture-compressor > image-size` |
| `image-size` | **High** | [GHSA-5p2g-fcmc-qvqq](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) — JXL and HEIF parsers infinite loop | same path |

### Why deferred

Both advisories publish `patched: <0.0.0` — **no fixed `image-size` release exists**, so neither
a direct upgrade nor an override can clear them. The version is pinned by
`texture-compressor@1.6.2`, an unmaintained transitive of `@loaders.gl/textures`.

### Reachability — low

`image-size` is reached only through `texture-compressor`'s image-dimension probing for
compressed-texture conversion. The advisories are denial-of-service loops in the **ICNS, JXL and
HEIF** parsers; the client's deck.gl layers render MVT and raster tiles and never feed
attacker-supplied files of those formats into that path.

### Remediation path

Track upstream `image-size` for a patched release, then override it. Alternatively drop the
`@loaders.gl/textures` path if the mesh/glTF layers stay unused — `@deck.gl/geo-layers` pulls it
in transitively, so this needs confirmation that no scene requires compressed textures.

---

## 6. Current deferrals (2026-10-15)

Audit sweep on branch `fix/deps/audit-2026-10-15`: **0 critical** across the three Node projects. This list supersedes the per-section deferral notes above; `image-size` (§5) was cleared on 2026-09-15 via a `texture-compressor>image-size` 2.0.4 override.

**Cleared this round**

- `@strapi/*` 5.52.0 → [5.58.0](https://github.com/strapi/strapi/releases/tag/v5.58.0): `handlebars` 4.7.10 ([GHSA-8r5x-fm3f-whwj](https://github.com/advisories/GHSA-8r5x-fm3f-whwj), [GHSA-p8wg-vrv2-v86f](https://github.com/advisories/GHSA-p8wg-vrv2-v86f), [GHSA-xw65-4hp5-5hc7](https://github.com/advisories/GHSA-xw65-4hp5-5hc7)), `sharp` 0.35.5, and `@modelcontextprotocol/sdk` ([GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h), dependency dropped by Strapi). Seven `cms` overrides made redundant or dead by the bump were removed.
- `proxy-addr` 2.0.8 ([GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h)) — `client`, tiler.
- `shell-quote` 1.12.0 ([GHSA-pqg4-j6r4-53mv](https://github.com/advisories/GHSA-pqg4-j6r4-53mv)) — tiler.
- `sharp` 0.35.5 ([GHSA-wq5f-xc86-pv6w](https://github.com/advisories/GHSA-wq5f-xc86-pv6w)) — `client`.
- `source-map-js` 1.2.2 ([GHSA-68fv-2mgg-jv7q](https://github.com/advisories/GHSA-68fv-2mgg-jv7q)) — `client`, `cms`.
- `fast-copy` 3.1.0 ([GHSA-jggr-w7fw-pc2j](https://github.com/advisories/GHSA-jggr-w7fw-pc2j)) — `client`.
- `postcss-selector-parser` 6 → 7.1.6 ([GHSA-rj75-hqrm-r3gf](https://github.com/advisories/GHSA-rj75-hqrm-r3gf)) — scoped overrides under `tailwindcss`, `postcss-nested`, `postcss-modules-local-by-default` and `postcss-modules-scope`; the client's compiled CSS is byte-identical to the 6.x output.

**Deferred**

| Package | Area | Advisory | Reason |
|---------|------|----------|--------|
| `braces` 3.0.3 | all three | [GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) | No patched release (latest is 3.0.3). Dev/build tooling only. Drives the tiler's `@typescript-eslint` / `gts` / `nodemon` cascade. |
| `node-forge` 1.4.0 | tiler | [GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv) | No patched release (latest is 1.4.0). Drives the `googleapis` cascade (§3). |
| `sprintf-js` 1.0.3 | `client` | [GHSA-hp3w-g68c-fv3c](https://github.com/advisories/GHSA-hp3w-g68c-fv3c) | No patched release (affects ≤1.1.3, the latest). Reached only via `texture-compressor`, which this app never runs (see §5). |
| `stream-json` 1.9.1 | `cms` | [GHSA-528h-pc64-c93x](https://github.com/advisories/GHSA-528h-pc64-c93x), [GHSA-hqr4-qq8f-hg3x](https://github.com/advisories/GHSA-hqr4-qq8f-hg3x), [GHSA-mjw6-4jj6-33hc](https://github.com/advisories/GHSA-mjw6-4jj6-33hc) | Patched only in 3.x, whose `exports` map breaks `strapi build`. Pinned by `@strapi/data-transfer` 5.58.0. |
| `react-router` 6.30.6 | `cms` | [GHSA-wrjc-x8rr-h8h6](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6), [GHSA-337j-9hxr-rhxg](https://github.com/advisories/GHSA-337j-9hxr-rhxg) | Patched only in 7.x. Strapi 5.58.0 still peer-pins `react-router-dom@^6.30.3`. |
| ~~`webpack-dev-middleware` 6.1.3~~ | `cms` | [GHSA-g84c-rxfj-3j2c](https://github.com/advisories/GHSA-g84c-rxfj-3j2c) | Cleared 2026-10-19 — see §7. |

---

## 7. Update (2026-10-19)

Branch `fix/deps/audit-2026-10-19`. Audits against the committed lockfiles: `client` 2, `cms` 6, `earth_engine_tiler` 19 advisories, all of them the §6 deferrals (`braces`, `node-forge`, `sprintf-js` have no patched release; `stream-json` and `react-router` are pinned by Strapi behind major bumps; the tiler's 19 are the `braces` and `node-forge` cascades through `googleapis`, `gts`, `@typescript-eslint` and `nodemon`). No new patchable advisory since 2026-10-15.

**Cleared**

- `webpack-dev-middleware` 6.1.3 → 7.4.6 ([GHSA-g84c-rxfj-3j2c](https://github.com/advisories/GHSA-g84c-rxfj-3j2c)) — `cms`, via a scoped `@strapi/strapi>webpack-dev-middleware` override. §6 deferred this as a major bump pinned by Strapi; it is safe here because `@strapi/strapi` only loads the middleware from `dist/src/node/webpack/watch.js` when `strapi develop --bundler=webpack` is used, and this project runs the default Vite bundler (`cms/src/admin/vite.config.ts`). The four calls Strapi makes — `wdm(compiler)`, `waitUntilValid`, `context.outputFileSystem.createReadStream` and `close` — were exercised against 7.4.6 with webpack 5.109.2 and behave as before; `strapi build` is green. The bump adds `memfs` 4.80.0 next to the `memfs` 3.6.0 that `fork-ts-checker-webpack-plugin` keeps.

**Open on GitHub but already fixed on `develop`**

As of 2026-10-19 the repository's Dependabot alerts still list the advisories cleared by PR #218 on 2026-10-15 — `handlebars`, `proxy-addr`, `shell-quote`, `sharp`, `source-map-js`, `fast-copy`, `postcss-selector-parser`, `@modelcontextprotocol/sdk` — as open. GitHub's dependency graph for `develop` (its SBOM export) still matches the three lockfiles package-for-package as they were *before* #218 and contains none of the versions #218 introduced, so those alerts are stale: `pnpm audit` and `npm audit` against the committed lockfiles report none of them. They should close once the dependency graph re-parses the lockfiles, which GitHub does on a push to the default branch that changes them.

## 8. Update (2026-10-30)

Branch `fix/deps/audit-2026-10-30`, from `develop` at `afb45bc`. Audits against the committed lockfiles before the sweep: `client` 13 (2 critical), `cms` 34 (2 critical), `earth_engine_tiler` 7, `data-processing` 3. After: `client` 2, `cms` 7, `earth_engine_tiler` 0, `data-processing` 0 — **0 critical / 0 high with a published patch** remaining. Twenty atomic `fix(deps):` commits, one per advisory group and workspace.

**Cleared**

- `next` 16.3.8 → [16.4.3](https://github.com/vercel/next.js/releases/tag/v16.4.3) ([GHSA-2464-fhr4-w9xw](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [GHSA-673q-mjm6-r5xr](https://github.com/advisories/GHSA-673q-mjm6-r5xr), [GHSA-p3m5-59mp-jv5r](https://github.com/advisories/GHSA-p3m5-59mp-jv5r)) — `client`. `next build`, `vitest`, `tsc` and `eslint` green.
- `@strapi/*` 5.58.0 → [5.60.0](https://github.com/strapi/strapi/releases/tag/v5.60.0) — `cms`. Clears `dompurify` 3.4.17 ([GHSA-cg2g-xh64-v4q7](https://github.com/advisories/GHSA-cg2g-xh64-v4q7), [GHSA-mrv2-3pqr-j5jr](https://github.com/advisories/GHSA-mrv2-3pqr-j5jr), [GHSA-c6gr-qvv4-5v3f](https://github.com/advisories/GHSA-c6gr-qvv4-5v3f)). Five overrides the bump made redundant were removed: `@strapi/content-manager>dompurify`, `@strapi/content-manager>markdown-it`, `@strapi/strapi>vite`, `@strapi/core>undici` (core moved to undici 8.x) and `@strapi/data-transfer>ws` (it pinned 8.21.1 below the 8.21.2 Strapi already declared). `strapi build` green.
- `git-diff` 2.0.6 → 2.0.7 ([GHSA-6wfj-92cw-88vg](https://github.com/advisories/GHSA-6wfj-92cw-88vg), command injection, CVSS 9.8) — `cms`, transitive via `strapi-plugin-config-sync`; `pnpm update git-diff` moved the lockfile within the plugin's `^2.0.6` range, no override needed.
- `undici` 7.30.0 → 7.30.1 and 6.29.0 → 6.29.1 ([GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx), [GHSA-4w7w-5xrc-9h26](https://github.com/advisories/GHSA-4w7w-5xrc-9h26), [GHSA-xjj6-f33q-929c](https://github.com/advisories/GHSA-xjj6-f33q-929c), [GHSA-qrxm-fqhp-jwvm](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm) and four moderate) — `cms`. The `cheerio>undici` override moved to 7.30.1; a new scoped `@ai-sdk/provider-utils>undici` 6.29.1 override covers the `@strapi/content-type-builder > @ai-sdk/react` path.
- `body-parser` 1.20.6 → 1.20.9 ([GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828)) via `express` 4.22.2 → 4.22.3 — `client`, tiler. The `express>body-parser` overrides moved with it.
- `node-forge` 1.4.0 → 1.4.2 ([GHSA-86w9-cpqp-85rv](https://github.com/advisories/GHSA-86w9-cpqp-85rv)) — tiler. Deferred in §6 because no patched release existed; 1.4.1 shipped the fix, so the `google-auth-library>node-forge` override moved. This also collapses the `googleapis` / `gtoken` / `google-p12-pem` cascade (§3) to zero.
- `zod` → 4.6.7 ([GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5)) where a 4.x consumer exists: `client` dev paths via scoped `eslint-plugin-react-hooks>zod` and `@eslint-react/shared>zod` overrides (both inside the parents' `^4` ranges); `cms` via a version-keyed `zod@4` override, because Strapi 5.60.0 pins 4.4.3 exactly across `@strapi/admin`, `core`, `content-type-builder`, `types` and `utils`, and the AI SDK / MCP packages accept `^4.1.8` / `^4.2.0`. `strapi build` bundles the admin against 4.6.7 and is green. See the deferral below for the 3.x paths.
- `nodemailer` 10.0.14 → 10.3.1 ([GHSA-8c8m-p3m8-cjg8](https://github.com/advisories/GHSA-8c8m-p3m8-cjg8), [GHSA-m943-m63m-w62w](https://github.com/advisories/GHSA-m943-m63m-w62w), [GHSA-85x2-q946-cp5h](https://github.com/advisories/GHSA-85x2-q946-cp5h)) — `cms`, existing `@strapi/provider-email-sendmail>nodemailer` override moved.
- `@hono/node-server` 1.19.17 → 2.1.5 ([GHSA-rmxm-3fg6-px4f](https://github.com/advisories/GHSA-rmxm-3fg6-px4f)) — `cms`. `@strapi/core` 5.60.0 pins `@modelcontextprotocol/node` 2.1.1, whose dependency range only allows hono 1.x; 2.1.2 widens it to `^2.1.3`, so two scoped overrides (`@strapi/core>@modelcontextprotocol/node` 2.1.2, `@modelcontextprotocol/node>@hono/node-server` 2.1.5) keep everything inside declared ranges. The 2.1.2 tarball is code-identical to 2.1.1 (only `package.json` differs), so the unmet-peer warning it raises for `@modelcontextprotocol/server@^2.4.0` (Strapi pins 2.3.1) is cosmetic. Reachability was low anyway: `@strapi/core` never calls hono's `serveStatic`, and its MCP server only starts when `strapi.ai.mcp.isEnabled()` is true, which this project does not configure.
- `qs` 6.16.0 → 6.16.2 ([GHSA-6pq8-jhm2-2vcw](https://github.com/advisories/GHSA-6pq8-jhm2-2vcw)) — all three Node projects, existing overrides moved.
- `fast-uri` 3.1.8 → 3.1.9 ([GHSA-w74x-v6f9-j3xg](https://github.com/advisories/GHSA-w74x-v6f9-j3xg), [GHSA-wjr9-j795-jxcr](https://github.com/advisories/GHSA-wjr9-j795-jxcr), [GHSA-xhq7-xmqj-769h](https://github.com/advisories/GHSA-xhq7-xmqj-769h), [GHSA-333x-w4r6-6crp](https://github.com/advisories/GHSA-333x-w4r6-6crp)) — all three Node projects, existing `ajv>fast-uri` / `fast-uri@3` overrides moved.
- `tornado` 6.5.10 → 6.6 ([GHSA-pcg2-g6cj-q92c](https://github.com/advisories/GHSA-pcg2-g6cj-q92c), [GHSA-r4j5-9xpp-3985](https://github.com/advisories/GHSA-r4j5-9xpp-3985), [GHSA-pw9p-v7r6-gx4p](https://github.com/advisories/GHSA-pw9p-v7r6-gx4p)) — `data-processing`, transitive via `jupyter`; `uv lock --upgrade-package tornado` (the lockfile `revision` moved 3 → 5 under current uv).
- Override hygiene: `orval` 8.30.0 → [8.45.0](https://github.com/orval-labs/orval/releases/tag/v8.45.0) pins `js-yaml` 4.3.2 itself, so the `orval>js-yaml` override was dropped (`client`); regenerated API types are byte-identical.
- No longer reported by any audit: the `braces` 3.0.3 ([GHSA-vfj7-8cjw-p6xm](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm)) and `sprintf-js` ([GHSA-hp3w-g68c-fv3c](https://github.com/advisories/GHSA-hp3w-g68c-fv3c)) deferrals from §6 — both advisories appear to have been withdrawn; nothing was changed for them.

**Deferred**

| Package | Area | Advisory | Reason |
|---------|------|----------|--------|
| `zod` 3.23.8 (direct) | `client` | [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) | Patched only in 4.6.6+. Used once, in `client/src/env.mjs` through `@t3-oss/env-core` 0.10.1, which peer-pins zod `^3`; the fix is a zod 3→4 plus env-core 0.10→0.13 major bump. Reachability nil: the schema validates `process.env` at boot, never request input, so the oversized-collection memory exhaustion cannot be triggered externally. |
| `zod` 3.25.76 | `cms` | same | Reached only through `@strapi/types > koa-body` 6.0.1 (`^3.19.1`). No 3.x patch; forcing 4.x would bypass koa-body's range. koa-body uses zod for its own option validation, not request bodies. |
| `deepmerge` 4.3.1 | `client`, `cms` | [GHSA-gcqx-w48m-w2h4](https://github.com/advisories/GHSA-gcqx-w48m-w2h4) | No patched release (`patched: <0.0.0`). Build tooling only (`@svgr/plugin-svgo`, `fork-ts-checker-webpack-plugin`). |
| `stream-json` 1.9.1 | `cms` | as §6 | Unchanged — still pinned by `@strapi/data-transfer` 5.60.0; 3.x breaks `strapi build`. |
| `react-router` 6.30.6 | `cms` | as §6 | Unchanged — `@strapi/admin` 5.60.0 still peer-pins `react-router-dom@^6.30.3`. |

**Not exercised this round**

`strapi start` needs the local Postgres (port 5456), which was down, so the runtime paths touched by the `nodemailer`, `@hono/node-server`, `undici` and `zod@4` overrides were verified by `strapi build` only. The staging deploy is the first runtime check; watch the Strapi boot log for the `[MCP]` and email-provider lines.

## 9. Update (2026-11-02)

Same branch, rebased onto `develop` at `202ba1d` (which brings `nbconvert` 7.17.2 into `data-processing`). Three advisories published 2026-10-30, after the §8 sweep, showed up in the audits: `client` 7, `cms` 14, `earth_engine_tiler` 21 (all one `minimatch` advisory across its eslint/gts tree), `data-processing` 0. After: `client` 6, `cms` 13, tiler 21, `data-processing` 0. Every remaining advisory is either below or deferred in §8.

**Cleared**

- `follow-redirects` 1.16.1 → 1.16.2 ([GHSA-mrwp-f3q8-3g9p](https://github.com/advisories/GHSA-mrwp-f3q8-3g9p), high, CVSS 5.9) — `client` (via `axios` 1.20.0) and `cms` (via the `@strapi/admin>axios` 1.20.0 override). Both `axios` ranges are `^1.16.0`, so this is a lockfile-only change with no override. The bug needs a `sensitiveHeaders` array created in another JS realm, which nothing here passes, so reachability was nil. `client` `tsc` and `vitest` pass, and `cms` `strapi build` passes.

**Deferred**

| Package | Area | Advisory | Reason |
|---------|------|----------|--------|
| `minimatch` 3.1.5 / 5.1.9 / 9.0.9 / 10.2.x | `client`, `cms`, tiler | [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | Patched only in 11.0.1, with no backport to any earlier major. Every consumer declares `^3`, `^5`, `^9` or `^10` (eslint, typescript-eslint, typedoc, rimraf, `archiver-utils`, gts, nodemon), so a fix would mean cross-major overrides. The amplification needs an attacker-controlled glob pattern; every caller here passes fixed patterns from config or code. The only runtime path, `cms` `import-export-data > archiver`, is never loaded: `import-export-data` 5.4.4 declares `archiver` but its server code never requires it. |
| `glob` 10.5.0 / 13.0.6 | `client`, `cms` | [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | Patched only in 14.0.2 (major). Reached through `tailwindcss > sucrase` (build), `@strapi/admin > rimraf` and the same unused `archiver-utils`. The bug is that an aborted walk keeps going after its `AbortSignal` fires. None of these callers passes a `signal`. |

## 10. Update (2026-11-16)

Branch `fix/deps/audit-2026-11-16`, from `develop` at `676e2ee`. Thirteen advisories published 2026-11-10 / 2026-11-12 showed up in the audits: `client` 6, `cms` 19, `earth_engine_tiler` 7. After: `client` 5, `cms` 11, tiler 6. Every remaining advisory is a §8 or §9 deferral.

**Cleared**

- `hono` 4.13.13 → 4.13.18 ([GHSA-4m76-xfj5-7975](https://github.com/advisories/GHSA-4m76-xfj5-7975), [GHSA-h7mg-cq63-vhpq](https://github.com/advisories/GHSA-h7mg-cq63-vhpq), [GHSA-46wx-v44x-9hh2](https://github.com/advisories/GHSA-46wx-v44x-9hh2), [GHSA-4h7h-rv7c-7m2v](https://github.com/advisories/GHSA-4h7h-rv7c-7m2v), [GHSA-3gg2-335m-rxc6](https://github.com/advisories/GHSA-3gg2-335m-rxc6)) and `@hono/node-server` 2.1.5 → 2.1.8 ([GHSA-qv5m-9pm6-hqp3](https://github.com/advisories/GHSA-qv5m-9pm6-hqp3), [GHSA-jpvv-r467-5p4w](https://github.com/advisories/GHSA-jpvv-r467-5p4w)) — `cms`, via `@strapi/core > @modelcontextprotocol/node`. The §8 `@modelcontextprotocol/node>@hono/node-server` override moved to 2.1.8; `hono` is a lockfile-only bump inside `@modelcontextprotocol/node`'s `^4.11.4`. Strapi [5.62.0](https://github.com/strapi/strapi/releases/tag/v5.62.0) does not help: `@strapi/core` still pins `@modelcontextprotocol/node` 2.1.1. Reachability as in §8: the MCP server only starts when `strapi.ai.mcp.isEnabled()` is true, which this project does not configure.
- `node-forge` 1.4.2 → 1.4.3 ([GHSA-w4xr-hqv8-ch44](https://github.com/advisories/GHSA-w4xr-hqv8-ch44), [GHSA-6cv4-p8m7-4r25](https://github.com/advisories/GHSA-6cv4-p8m7-4r25), [GHSA-j8rw-jp99-435v](https://github.com/advisories/GHSA-j8rw-jp99-435v), [GHSA-6889-vf6x-f3g5](https://github.com/advisories/GHSA-6889-vf6x-f3g5)) — tiler, existing `google-auth-library>node-forge` override moved. `tsc` green.
- `fast-xml-parser` 5.7.3 / 5.10.1 → 5.12.1 ([GHSA-474x-hrwr-fgx4](https://github.com/advisories/GHSA-474x-hrwr-fgx4), low) — `client` (via `@deck.gl/geo-layers > @loaders.gl/wms > @loaders.gl/xml`, `^5.3.6`) and `cms` (via `@google-cloud/storage`, `^5.3.4`). Lockfile-only, no override. `client` `tsc`, `vitest` and `eslint` green; `cms` `strapi build` green.

**Deferred**

No new deferrals. One correction to §8: the `cms` `zod` 3.25.76 path has a second consumer, `koa-session` 7.0.2, alongside `koa-body` 6.0.1. Both call `.parse()` only on their own options when the middleware is constructed, never on request data, so the §8 reachability assessment holds.

**Not exercised this round**

`strapi start` was not run (local Postgres down). The `hono` / `@hono/node-server` and `fast-xml-parser` consumers were load-tested with `require` / `import` (`@modelcontextprotocol/node`, `@google-cloud/storage`, a `Hono` request round-trip, `XMLParser` and `@loaders.gl/xml` `XMLLoader` parsing), plus `strapi build`.

## 11. Update (2026-11-19)

Branch `fix/deps/audit-2026-11-19`, from `develop` at `44692aa`. Three advisories published 2026-11-13 / 2026-11-16 / 2026-11-17 showed up in the audits: `client` 5, `cms` 8, `earth_engine_tiler` 6, `data-processing` 1. After: `client` 3, `cms` 5, tiler 6, `data-processing` 0. Every remaining advisory is a §8 or §9 deferral.

**Cleared**

- `next` 16.4.3 → 16.4.6 ([GHSA-mfr8-8qww-v76h](https://github.com/advisories/GHSA-mfr8-8qww-v76h), [GHSA-vc7v-qv4w-wrv8](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8), medium, CVSS 6.3) — `client`, direct. Both concern cache leaks across root params in `use cache` functions, which the client does not use. Only `@next/env` moves with it. `tsc`, `vitest` (19/19), `eslint` (0 errors) and `next build` green.
- `tornado` 6.6 → 6.6.1 ([GHSA-5cjw-f85j-cv6r](https://github.com/advisories/GHSA-5cjw-f85j-cv6r), low, CVSS 3.1) — `data-processing`, transitive via the Jupyter stack. Lockfile-only.
- `stream-json` 1.9.1 ([GHSA-528h-pc64-c93x](https://github.com/advisories/GHSA-528h-pc64-c93x), [GHSA-hqr4-qq8f-hg3x](https://github.com/advisories/GHSA-hqr4-qq8f-hg3x), [GHSA-mjw6-4jj6-33hc](https://github.com/advisories/GHSA-mjw6-4jj6-33hc)) — `cms`, deferred since §6, cleared as a side effect of the Strapi upgrade below: `@strapi/data-transfer` 5.63.0 no longer depends on it at all.

**Override hygiene**

- `cms` Strapi 5.60.0 → [5.63.0](https://github.com/strapi/strapi/releases/tag/v5.63.0). 5.63.0 declares `axios` 1.20.0 in `@strapi/admin` and `@strapi/cloud-cli` and `webpack-dev-middleware` 7.4.6 in `@strapi/strapi`, so those three overrides are gone. `@strapi/core>@modelcontextprotocol/node` stays (still pinned to 2.1.1 upstream). Verified with `strapi build` and `strapi start` against an empty Postgres 16: 77 tables, both repo migrations applied, `/_health` 204, `/documentation` 200. The documentation plugin regenerated `full_documentation.json` (same 35 paths / 47 schemas, minus the `localizations` blocks) and `public/index.html` (relative asset URLs). **Gotcha:** 5.63.0 fails boot on an inverse relation with no owner, and a stale `cms/dist/` from before the story → feature rename trips it (`mappedBy attribute story in api::dataset.dataset must be a relation to api::story.story`). Delete `cms/dist` and rebuild; production images are unaffected.
- `client` `@eslint-react/eslint-plugin` 5.7.5 → 5.30.5 retires `@eslint-react/shared>zod` (5.30.5 declares `^4.6.7`). Dev-only; lint output identical (106 warnings, 0 errors).
- Three dead overrides removed, parents no longer in the tree: `@stoplight/spectral-core>minimatch` (`client`), `grant>jws` and `z-schema>validator` (`cms`). No resolution change.
- Checked and kept: every other scoped override. Where a newer same-major parent exists, its declared range still has a minimum below the override (e.g. `tailwindcss` 3.4.19 still wants `postcss-selector-parser` `^6`, `core-js-compat` 3.51.0 wants `browserslist` `^4.29.3`), so the override still does the forcing.

**Deferred**

No new deferrals. The §8 `zod` 3.x, §9 `minimatch` / `glob` and §2/§6 `react-router` entries are unchanged, and the tiler's six `minimatch` findings are the §9 deferral seen through its eslint tree.

---

## 12. Update (2026-11-23)

Branch `fix/deps/GHSA-mrhx-c7xc-m3w5`, from `develop` at `45745fd`. Scope: the three open `zod` alerts for [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).

**Cleared**

- `zod` 3.23.8 → 4.6.7 (direct) with `@t3-oss/env-core` 0.10.1 → [0.13.11](https://github.com/t3-oss/t3-env/releases/tag/%40t3-oss%2Fenv-core%400.13.11) — `client`. env-core 0.13 accepts `zod ^3.24.0 || ^4.0.0`, which unblocks the §8 deferral. `client/src/env.mjs` is unchanged: `z.string().url()` is deprecated in zod 4 but still validates. `client` has no `zod` 3.x left in the lockfile. `tsc`, `vitest` and `eslint` green; `env.mjs` accepts an absolute and a root-relative `NEXT_PUBLIC_API_URL` and throws on an invalid one.

**Deferred**

- `zod` 3.25.76 — `cms`, unchanged from §8, §10 and §11. `koa-body` [8.0.1](https://www.npmjs.com/package/koa-body/v/8.0.1) now depends on `zod ^4.5.4`, but `koa-session` 7.0.2 is still the latest release and depends on `zod ^3.24.1`, so the path stays on 3.x until `koa-session` moves. Both packages are pulled in by `@strapi/types` and only parse their own options. The Dependabot alert is dismissed as tolerable risk.

---

## 13. Update (2026-12-03 / 2026-12-04 / 2026-12-11)

Branch `fix/deps/audit-2026-12-03`, from `develop` at `7946877`. Audits against the committed lockfiles: `client` 6 (1 critical), `cms` 37 (1 critical, 23 high), `earth_engine_tiler` 8 (1 critical), `data-processing` 0. Re-audited on 2026-12-04, when three more advisories had been published: `client` 7, `cms` 40 (1 critical, 25 high), tiler 12. After: `client` 5, `cms` 31 (20 high), tiler 6, `data-processing` 0 — **0 critical**. Every remaining high is `tar`, `react-router`, `zod` or `unzipper`, deferred below. Re-audited on 2026-12-11 against this branch: the only new patchable advisory was `minimatch` in `client`; the others are added to the deferrals below. Counts on this branch after that: `client` 9 (moderate), `cms` 41 (24 high), tiler 12 (moderate), `data-processing` 0 — still **0 critical**.

**Cleared**

- `cross-spawn` 7.0.6 → 7.1.2 ([GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m), critical, and [GHSA-m6qr-m48x-3xhh](https://github.com/advisories/GHSA-m6qr-m48x-3xhh), high, published 2026-12-04 and patched in 7.1.0) — all three Node projects. Lockfile-only in `client` and `cms` (eslint, execa and `@strapi/admin > cross-env` all declare `^7.0.x`); the tiler's `cross-spawn@7` override moved. The injection needs a Windows host spawning a `.bat`/`.cmd`, so neither was reachable on our Linux runtimes.
- `tar` 7.5.22 → 7.5.24 ([GHSA-ph3c-p786-j4rp](https://github.com/advisories/GHSA-ph3c-p786-j4rp)) — `cms`, existing `tar@7` override moved. 7.5.24 is the last 7.x release; see the deferral below for the rest.
- `ws` 8.21.2 → 8.23.1 ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)) — `cms`. `@strapi/data-transfer` 5.63.0 pins 8.21.2 exactly, so it gets a scoped `@strapi/data-transfer>ws` override; `webpack-bundle-analyzer` (`^8.19.0`) dedupes onto the same version without one.
- `minimatch` 11.0.1 → 11.0.10 ([GHSA-cf2h-pxjq-68xw](https://github.com/advisories/GHSA-cf2h-pxjq-68xw), and [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) on that path) — `cms`. `@strapi/cloud-cli` 5.63.0 pins 11.0.1 exactly, so it gets a scoped `@strapi/cloud-cli>minimatch` override. It is only used by `cloud-cli`'s `compress-files` for `strapi deploy`, which this project does not run.
- `terser` 5.48.0 → 5.51.4 ([GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44)) — `cms`, lockfile-only inside `html-minifier-terser`'s `^5.15.1`. `strapi build` green.
- `node-forge` 1.4.3 → 1.4.4 ([GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p), low) — tiler, existing `google-auth-library>node-forge` override moved. RSA sign/verify and PKCS#12 key round-trips behave the same as on 1.4.3.
- `dompurify` 3.4.17 → 3.5.1 ([GHSA-hrxw-jjj6-2g2j](https://github.com/advisories/GHSA-hrxw-jjj6-2g2j), high, and [GHSA-qm7q-q8h9-jg8q](https://github.com/advisories/GHSA-qm7q-q8h9-jg8q), both published 2026-12-04) — `cms`. `@strapi/content-manager` 5.63.0 pins 3.4.17 exactly, so the scoped `@strapi/content-manager>dompurify` override that §8 removed is back. Both advisories bypass `SAFE_FOR_TEMPLATES`, which Strapi's only caller (the Wysiwyg `sanitizer`) never sets. That sanitizer gives identical output on 3.4.17 and 3.5.1, and `strapi build` is green.
- `minimatch` 11.0.9 → 11.0.10 ([GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w), low, published 2026-12-11) — `client`, dev-only via `@typescript-eslint/typescript-estree` (`^11.0.1`). Lockfile-only; `tsc` and `eslint` unchanged.

Strapi [5.65.0](https://github.com/strapi/strapi/releases/tag/v5.65.0) was checked and does not help: it still pins `tar` 7.5.22 and `ws` 8.21.2 in `@strapi/data-transfer`, `minimatch` 11.0.1 in `@strapi/cloud-cli`, `dompurify` 3.4.17 in `@strapi/content-manager`, and peer-pins `react-router-dom@^6.30.3`.

**Deferred**

| Package | Area | Advisory | Reason |
|---------|------|----------|--------|
| `tar` 7.5.24 | `cms` | 22 advisories patched only in 8.x (3 added 2026-12-11: [GHSA-9239-v992-p74f](https://github.com/advisories/GHSA-9239-v992-p74f), [GHSA-5qxq-cgm8-6j7r](https://github.com/advisories/GHSA-5qxq-cgm8-6j7r), [GHSA-343g-5v7x-x325](https://github.com/advisories/GHSA-343g-5v7x-x325)), e.g. [GHSA-25mm-r35j-6hgm](https://github.com/advisories/GHSA-25mm-r35j-6hgm), [GHSA-hqgx-p3r3-2cfg](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg), [GHSA-7c32-79xj-j3jp](https://github.com/advisories/GHSA-7c32-79xj-j3jp) | 8.x is a major (ESM-first, Node ≥22) and `@strapi/data-transfer` pins 7.5.22 exactly. The only consumer is the file source provider of the `strapi import` CLI, and it uses `tar.Parser` to stream entries — it never extracts to disk, so the symlink / path-escape advisories cannot apply. The parsing DoS ones need an operator to run `strapi import` on a hostile archive. |
| `react-router` 6.30.6 | `cms` | [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) (high), [GHSA-7m2v-44vx-v55w](https://github.com/advisories/GHSA-7m2v-44vx-v55w), plus the §6 pair | Patched only in 7.18.3+; `@strapi/admin` still peer-pins `react-router-dom@^6.30.3`. Admin UI only, behind login. |
| `minimatch` 9.0.9 / 10.2.5 | `client`, `cms`, tiler | [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | Patched only in 11.0.8+. Same consumers and reasoning as the §9 `minimatch` deferral: fixed patterns from config or code, never `minimatch.escape()` on user input. |
| `glob` 13.0.6 | `cms` | [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | Patched only in 14.0.6 (major). Same `@strapi/admin > rimraf` path as the §9 `glob` deferral; no caller passes user-controlled `ignore` patterns. |
| `glob` 7.2.3 / 10.5.0 / 13.0.6 | `client`, `cms`, tiler | [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) (2026-12-11) | Patched only in 14.0.6 (major). Same rimraf / sucrase / gts tooling paths; the bypass needs an absolute `ignore` pattern combined with `root`/`cwd`, which no caller passes. |
| `unzipper` 0.10.14 | `cms` | [GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464) (high, 2026-12-11) | Patched only in 0.12.4, outside `exceljs` 4.4.0's `^0.10.11` (latest exceljs, pulled by `import-export-data`). The Zip Slip is in `unzipper.Extract`; exceljs only calls `unzip.Parse` in memory, in its streaming `WorkbookReader`, and `import-export-data` reads xlsx with `xlsx.load`, which does not use unzipper. |
| `css-what` 6.1.0 | `client`, `cms` | [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff) (2026-12-11) | Patched only in 8.1.0; `css-select` 5 (via `svgo`) and `cheerio-select` 2.1.0 (latest, via `@strapi/plugin-documentation > cheerio`) both declare `^6.1.0`. The parsers only see our own SVGs at build time and the documentation plugin's own HTML. |

The §8/§12 `zod` 3.x and §9 `minimatch` / `glob` deferrals are unchanged.

---

## 14. Update (2026-12-17)

Branch `fix/deps-audit-2026-12-17`, from `develop` at `11e1ee6`. After it: `client` 7 (moderate), `cms` 13 (2 high), tiler 3 (moderate), **0 critical**. The two remaining highs are `react-router` and `zod` 3.x in `cms`.

**Cleared**

- `vite` 8.3.5 → 8.3.8 in `client` ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), critical) — direct devDependency, used by vitest only. The RCE needs a dev server exposed with `--host`.
- `cms` Strapi 5.63.0 → [5.67.0](https://github.com/strapi/strapi/releases/tag/v5.67.0). It ships `tar` 8.1.5, which clears all 22 `tar` advisories deferred in §13, and `vite` 6.4.6 ([GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7)). Its own pins also make the `tar@7`, `@strapi/data-transfer>ws`, `@strapi/cloud-cli>minimatch`, `@strapi/content-manager>dompurify` and `zod@4` overrides redundant, so they are gone.
- `unzipper` 0.10.14 → 0.12.5 in `cms` ([GHSA-2756-j7rr-9464](https://github.com/advisories/GHSA-2756-j7rr-9464), high) — scoped `exceljs>unzipper` override, outside `exceljs` 4.4.0's `^0.10.11`. `exceljs` only calls `unzip.Parse`, in its streaming `WorkbookReader`; reading a 10,000-row workbook gives the same output on both versions.
- `semver` → 7.8.6 / 6.3.2 / 5.7.3 in all three Node projects ([GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)). `@strapi/*` pins 7.7.4 exactly, so `cms` gets a `semver@7` override; the tiler's existing overrides moved; `client` is lockfile-only.

Strapi was verified with `strapi build`, a 5.63.0 → 5.67.0 boot on the same Postgres 16 database, and a `strapi export` / `strapi import` round trip through `tar` 8.

**`react-router` 6.30.6 in `cms` — still deferred, v7 evaluated**

- No 6.x patch exists for [GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87) (high); the fix starts at 7.18.3. Strapi 5.67.0, the latest release, peer-pins `react-router-dom@^6.30.3`.
- Forcing 7.18.8 installs, clears the four `react-router` advisories and passes `strapi build`, but the build warns it is incompatible with Strapi, and the admin was not tested at runtime. `import-export-data` and `strapi-plugin-config-sync` expect v6 too.
- Risk accepted: the advisory is a ReDoS in route matching, and the router only runs in the Strapi admin, in the browser. A crafted link can hang the tab that opens it, not the server. The public client does not use `react-router`.
- Revisit when `@strapi/admin` accepts `react-router-dom` 7. Strapi is preparing it in [strapi#28262](https://github.com/strapi/strapi/pull/28262). Dependabot alert [#1103](https://github.com/Vizzuality/global-rangelands-data-platform/security/dependabot/1103) is dismissed as tolerable risk until then.

**Other deferrals**, reasons unchanged: `zod` 3.x (§8/§12), and `glob`, `minimatch` and `css-what` (§9/§13).

---

## 15. Update (2026-12-30)

Branch `fix/deps-audit-2026-12-30`, from `develop` at `973f081`. Re-audited on 2026-12-31, after five more high advisories (`js-yaml`, `ws`) were published. After it: `client` 0, `cms` 8 (3 high), tiler 0, **0 critical**. The `cms` highs are `domutils` (2) and `zod` 3.x (1), deferred below.

**Cleared**

- `node-forge` 1.4.4 → [1.7.0](https://www.npmjs.com/package/node-forge/v/1.7.0) in the tiler (13 high, e.g. [GHSA-6jp5-wpxx-g65c](https://github.com/advisories/GHSA-6jp5-wpxx-g65c)) — existing `google-auth-library>node-forge` override moved. Extracting a private key through `google-p12-pem` gives a working key on both versions.
- `axios` 1.20.0 → [1.23.0](https://www.npmjs.com/package/axios/v/1.23.0) ([GHSA-6746-99mh-37fc](https://github.com/advisories/GHSA-6746-99mh-37fc), high, and [GHSA-26pv-57r2-4g6r](https://github.com/advisories/GHSA-26pv-57r2-4g6r)) — direct in `client`; scoped `@strapi/admin>axios` and `@strapi/cloud-cli>axios` overrides in `cms`, since Strapi 5.68.0 still pins 1.20.0.
- `es-toolkit` 1.46.1 → [1.54.0](https://www.npmjs.com/package/es-toolkit/v/1.54.0) ([GHSA-mc5p-3gj7-h877](https://github.com/advisories/GHSA-mc5p-3gj7-h877), high) — `client`, lockfile-only.
- `parse5` 7 → [8.1.1](https://www.npmjs.com/package/parse5/v/8.1.1) ([GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84), high) — `client` through `hast-util-raw` 9.2.2, lockfile-only; `cms` with overrides scoped to `cheerio` and its two `parse5` adapters, outside their `^7` ranges. Parser output is identical on a set of HTML samples.
- `domutils` 3.1.0 → 4.1.2 ([GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf) and [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr), high, plus four moderate) and `css-what` 6.1.0 → [8.1.0](https://www.npmjs.com/package/css-what/v/8.1.0) ([GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff)) in `client` — scoped `svgo>css-select` 7.0.0 and `svgo>css-what` overrides, outside `svgo` 3's ranges. `css-select` 5 cannot run on `domutils` 4 with its default adapter; 7.0.0 can. The optimized output of the 47 SVGs is identical.
- `tar` 8.1.5 → [8.2.3](https://www.npmjs.com/package/tar/v/8.2.3) in `cms` ([GHSA-4fq2-59rh-c7cw](https://github.com/advisories/GHSA-4fq2-59rh-c7cw), [GHSA-2h56-6pjq-xv8m](https://github.com/advisories/GHSA-2h56-6pjq-xv8m), [GHSA-q375-c72j-q2hj](https://github.com/advisories/GHSA-q375-c72j-q2hj)) — overrides scoped to `@strapi/data-transfer` and `@strapi/cloud-cli`. `tar.entries()`, the call behind `strapi import`, reads the same archive identically.
- `minimatch` → 11.0.31 ([GHSA-p9q2-3w37-w9wr](https://github.com/advisories/GHSA-p9q2-3w37-w9wr), [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249), [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4)) — `client` through `eslint` 10.17.0, `typescript-eslint` 8.79.0 and `eslint-plugin-import-x` 4.20.5, plus a `typedoc>minimatch` override; tiler with the existing `@typescript-eslint/typescript-estree` override moved; `cms` with a scoped `@strapi/cloud-cli>minimatch` override. This closes the §9/§13 deferral. The `brace-expansion@5` overrides move to 5.1.6, the minimum `minimatch` 11.0.31 declares. `eslint` and `gts lint` report the same problems as before.
- `postcss-selector-parser` 7.1.6 → 7.2.1 ([GHSA-67xj-gfww-g738](https://github.com/advisories/GHSA-67xj-gfww-g738)) — `client` and `cms`, existing overrides moved.
- `hono` 4.13.18 → 4.13.28 ([GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m)) — `cms`, lockfile-only.
- `@vaadin/*` 24.9.14 → 24.9.23 ([GHSA-gwfx-7pfc-xg68](https://github.com/advisories/GHSA-gwfx-7pfc-xg68), [GHSA-4j9p-q6f9-vmwg](https://github.com/advisories/GHSA-4j9p-q6f9-vmwg)) — `client`, lockfile-only.
- `js-yaml` 4.3.2 → 4.3.3 ([GHSA-2xrw-5p2q-h55j](https://github.com/advisories/GHSA-2xrw-5p2q-h55j), high) — all three projects; existing overrides moved, plus `orval>js-yaml` in `client`, since `orval` pins 4.3.2.
- `ws` 8.23.0 / 8.23.1 → 8.23.4 ([GHSA-rx28-c24h-x234](https://github.com/advisories/GHSA-rx28-c24h-x234), [GHSA-w7p6-25gg-jppr](https://github.com/advisories/GHSA-w7p6-25gg-jppr), [GHSA-25qv-j4h4-x525](https://github.com/advisories/GHSA-25qv-j4h4-x525), [GHSA-8862-65x6-997w](https://github.com/advisories/GHSA-8862-65x6-997w), high) — `cms`, with a scoped `@strapi/data-transfer>ws` override. `strapi transfer` between two local instances works.
- `glob` 10.5.0 / 13.0.x ([GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4), [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c), [GHSA-ph72-6qx5-m2gq](https://github.com/advisories/GHSA-ph72-6qx5-m2gq), [GHSA-w4g8-mp59-hhc3](https://github.com/advisories/GHSA-w4g8-mp59-hhc3)) — gone from `client` with `sucrase` 3.35.1, which no longer uses it. In `cms`, 15.0.20 through `@strapi/core>glob` and `@strapi/admin>rimraf` 6.1.7 overrides, and `import-export-data>archiver` removed (`"-"`), because the plugin declares it and never loads it. This closes the §9/§13 deferral.
- `css-what` 6.1.0 → 8.1.0 in `cms`, same advisories as `client` — `css-select>css-what` and `cheerio-select>css-what` overrides. `cheerio` returns the same results for a set of selectors.
- `html-minifier-terser` 6.1.0 ([GHSA-fqqw-8w82-9whr](https://github.com/advisories/GHSA-fqqw-8w82-9whr) and [GHSA-8hjf-fpv2-qp3w](https://github.com/advisories/GHSA-8hjf-fpv2-qp3w), high, plus six moderate, no patched release) and `domutils` 2.8.0 — `cms`, by removing `@strapi/strapi>html-webpack-plugin` (`"-"`). Strapi only loads it with `--bundler=webpack`; this project uses Vite. **Running `strapi build` or `strapi develop` with `--bundler=webpack` no longer works**; delete the override to restore it.
- `react-router` 6.30.6 → [7.18.8](https://www.npmjs.com/package/react-router/v/7.18.8) ([GHSA-x8j4-g9rr-8j87](https://github.com/advisories/GHSA-x8j4-g9rr-8j87), high, [GHSA-7m2v-44vx-v55w](https://github.com/advisories/GHSA-7m2v-44vx-v55w), [GHSA-wrjc-x8rr-h8h6](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6), [GHSA-337j-9hxr-rhxg](https://github.com/advisories/GHSA-337j-9hxr-rhxg)) — `cms`, `react-router-dom` bumped with an override. Strapi still declares `^6` and warns at build time. The admin was compared page by page in a browser against 6.30.6: login and logout, redirects, content manager, settings, plugins, back/forward and the unsaved-changes dialog behave the same. This closes the §2/§6/§14 deferral; recheck the admin on every Strapi upgrade.

`cms` `engines.node` now starts at 22.12.0: `parse5` 8 is ESM-only and `cheerio` loads it with `require()`, which fails on older 22.x releases.

Verified with `next build`, `tsc`, `eslint` and `vitest` in `client`, and `tsc` in the tiler. `cms` was built and booted on an empty Postgres 16: the API, documentation login, uploads, `strapi export`, `import` and `transfer` work. The tiler was not run against Earth Engine.

**Deferred**

| Package | Area | Advisory | Reason |
|---------|------|----------|--------|
| `domutils` 3.2.2 | `cms` | [GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf) and [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) (high), plus four moderate | Patched only in 4.1.0. `cheerio` 1.2.0 and `cheerio-select` 2.1.0, both the latest, call `isTag` from `domutils` and `_compileToken` from `css-select`, which the compatible majors removed. `@strapi/plugin-documentation` uses `cheerio` on its own login template, never on user input. Revisit when `cheerio` moves to `domutils` 4. |
| `zod` 3.25.76 | `cms` | [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) (high) | Forcing 4.6.7 stops Strapi from starting: `koa-session` 7.0.2, the latest, calls `z.function().args()`, removed in `zod` 4. `koa-session` and `koa-body` only parse their own options (§8/§10). |
| `koa` 2.16.4 | `cms` | [GHSA-hmmp-q352-cg4j](https://github.com/advisories/GHSA-hmmp-q352-cg4j) (low) | No 2.x patch, and `@strapi/*` 5.67.0 depends on `koa` 2. |

---

_Last updated: 2026-12-31 — see §15 (`client` and tiler at 0 advisories; `node-forge` 1.7.0 in the tiler; `js-yaml` 4.3.3 and `minimatch` 11.0.31 in all three Node projects; `axios` 1.23.0, `parse5` 8.1.1 and `css-what` 8.1.0 in `client` and `cms`; `ws` 8.23.4, `tar` 8.2.3, `glob` 15.0.20 and `react-router` 7.18.8 in `cms`; `html-webpack-plugin` removed from `cms`; `domutils`, `zod` 3.x and `koa` deferred in `cms`). Prior: 2026-12-17 — see §14 (`vite` 8.3.8 in `client`; Strapi 5.67.0 and `unzipper` 0.12.5 in `cms`; `semver` in all three Node projects). Prior: 2026-12-11 — see §13 (`cross-spawn` 7.1.2 in all three Node projects; `minimatch` 11.0.10 in `client`; `tar` 7.5.24, `ws` 8.23.1, `minimatch` 11.0.10, `terser` 5.51.4 and `dompurify` 3.5.1 in `cms`; `node-forge` 1.4.4 in the tiler; `tar` 8.x, `react-router` 7.x, `minimatch` 11, `glob` 14, `unzipper` 0.12 and `css-what` 8 deferred). Prior: 2026-11-23 — see §12 (`zod` 4.6.7 / `@t3-oss/env-core` 0.13.11 in `client`; `cms` `zod` 3.x still deferred behind `koa-session`). Prior: 2026-11-19 — see §11 (`next` 16.4.6 in `client`, `tornado` 6.6.1 in `data-processing`; Strapi 5.63.0 in `cms` clears `stream-json` and three overrides; `@eslint-react/eslint-plugin` 5.30.5 clears one; three dead overrides removed; no new deferrals). Prior: 2026-11-16 — see §10 (`hono` 4.13.18 / `@hono/node-server` 2.1.8 in `cms`, `node-forge` 1.4.3 in the tiler, `fast-xml-parser` 5.12.1 in `client` and `cms`; no new deferrals). Prior: 2026-11-02 — see §9 (`follow-redirects` 1.16.2 in `client` and `cms`; `minimatch` 11 / `glob` 14 deferred, major-only fixes and unreachable). Prior: 2026-10-30 — see §8 (full sweep: 57 → 9 advisories across the four projects, 0 critical/high with a published patch; Strapi 5.60.0, next 16.4.3, six overrides removed). Prior: 2026-10-19 — see §7 (`webpack-dev-middleware` cleared in `cms`; stale Dependabot alerts explained). Prior: 2026-10-15 — see §6. Prior: 2026-08-17 — full audit sweep (branch `fix/deps/audit-2026-08-17`): 88 → 14 advisories across the three Node projects, **0 critical / 0 high** remaining. `client` 27 → 2 (`next` [16.3.1](https://github.com/vercel/next.js/releases/tag/v16.3.1) clearing 9 advisories, `postcss` 8.5.26, `sharp` 0.35.3, plus refreshed `brace-expansion` / `js-yaml` overrides and new `ajv > fast-uri` / `svgo` pins; the stale `next>postcss` override forcing 8.5.14 was removed — `next` 16.3.1 pins 8.5.23 itself); `cms` 45 → 6 (§2 update); `earth_engine_tiler` 16 → 6 (§3 update); newly deferred: `image-size` ×2 in `client` (§5, no patch published), `react-router`/`react-router-dom` ×3 in `cms` (§2, blocked by `@strapi/admin` peer range), `@google-cloud/functions-framework` 3→5 major in the tiler (§3). Prior: 2026-07-21 — full audit sweep (branch `fix/deps/audit-2026-07-21`): `client` → 0 advisories (§1 update); `cms` 41 → 9, critical `tar` cleared (§2 update); newly deferred in `cms`: `vite`/`esbuild` (build-time, major/coupled), `uuid` (8→11 major, unreachable), `elliptic` + `@ai-sdk/provider-utils` (no patch published). Prior: 2026-07-17 — Peek batch: §2 (cms) `braces` cleared (CVE-2024-4068, pnpm override 3.0.3) and `nodemailer` deferred (GHSA-p6gq-j5cr-w38f, 8→9 major pinned by Strapi's sendmail provider, low reachability); §3 (earth_engine_tiler) `minimatch` cleared (CVE-2026-27903, within-major overrides 3.1.3 / 9.0.7) on branch `fix/deps-braces-minimatch-advisories`. Prior: 2026-07-16 §3 dev-tooling (flatted, lodash, tmp); §2 (Strapi) resolved via Strapi 5.50.0 (PR #167); §1 (orval) resolved 2026-07-07 via orval 8.20.0. Original audit: 2026-07-02, branch `fix/deps/audit-2026-07-02`._
