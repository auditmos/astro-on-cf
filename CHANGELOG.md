## [3.2.2](https://github.com/auditmos/astro-on-cf/compare/v3.2.1...v3.2.2) (2026-12-29)


### Bug Fixes

* **ci:** request a review on the weekly deps pull request ([1acd461](https://github.com/auditmos/astro-on-cf/commit/1acd4611622fd63972dd3d4b068316d8bd9388f8))

## [3.2.1](https://github.com/auditmos/astro-on-cf/compare/v3.2.0...v3.2.1) (2026-12-22)


### Bug Fixes

* **init-project:** refuse the template's own name ([#46](https://github.com/auditmos/astro-on-cf/issues/46)) ([bfee703](https://github.com/auditmos/astro-on-cf/commit/bfee703e6d68531ebc53c5fce38bc1b0cd8ac0d7))

# [3.2.0](https://github.com/auditmos/astro-on-cf/compare/v3.1.0...v3.2.0) (2026-12-22)


### Features

* **dev:** opt-in dev:portless, with the port read from PORT ([#43](https://github.com/auditmos/astro-on-cf/issues/43)) ([7d28ebf](https://github.com/auditmos/astro-on-cf/commit/7d28ebf1fc0a26aaff84dda6c28fc9625ad79acc))

# [3.1.0](https://github.com/auditmos/astro-on-cf/compare/v3.0.0...v3.1.0) (2026-12-21)


### Features

* **pages:** add a 500 page ([af06ed8](https://github.com/auditmos/astro-on-cf/commit/af06ed8f1b68b7542381c137245af266422bc472))

# [3.0.0](https://github.com/auditmos/astro-on-cf/compare/v2.1.0...v3.0.0) (2026-12-21)


### Features

* **deploy:** call production's mode production ([8a99113](https://github.com/auditmos/astro-on-cf/commit/8a99113a271971b5f57707bd6b519a7ea3344c54))


### BREAKING CHANGES

* **deploy:** `--mode prod` is now `--mode production`, and
`.dev.vars.prod` is now `.dev.vars.production`. Rename the file in existing
projects: under the old name it is no longer read.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

# [2.1.0](https://github.com/auditmos/astro-on-cf/compare/v2.0.1...v2.1.0) (2026-12-21)


### Bug Fixes

* **init-project:** add the database keys to .dev.vars with --with-db ([fab0985](https://github.com/auditmos/astro-on-cf/commit/fab09850265913cb631b90149b3f9539e762ac37))


### Features

* **secrets:** check secret declarations in tests and pnpm dev ([05c0541](https://github.com/auditmos/astro-on-cf/commit/05c05412decd2312f83f3a73941544220e7b64e0))

## [2.0.1](https://github.com/auditmos/astro-on-cf/compare/v2.0.0...v2.0.1) (2026-12-21)

# [2.0.0](https://github.com/auditmos/astro-on-cf/compare/v1.9.4...v2.0.0) (2026-12-21)


### Features

* **cloudflare:** move from Wrangler to cf and the adapter 15 ([b12e652](https://github.com/auditmos/astro-on-cf/commit/b12e652d80776d430dffb399b56e916749bc73d9)), closes [#41](https://github.com/auditmos/astro-on-cf/issues/41)
* **deps:** upgrade to Astro 7 and the Cloudflare adapter 14 ([e642c90](https://github.com/auditmos/astro-on-cf/commit/e642c90e3c22d99c0032312934f46af7cd777460)), closes [#30](https://github.com/auditmos/astro-on-cf/issues/30)


### BREAKING CHANGES

* **cloudflare:** the config is cloudflare.config.ts and the CLI is cf, which
needs its own `pnpm cf auth login`. Secrets must be declared in the config's
`secrets` to reach the Worker. .dev.vars.production is now .dev.vars.prod:
--mode picks the file, and setting CLOUDFLARE_ENV no longer does. Builds and
deploys fail without --mode dev, staging or prod.

## [1.9.4](https://github.com/auditmos/astro-on-cf/compare/v1.9.3...v1.9.4) (2026-12-17)


### Bug Fixes

* **api-errors:** log the error's cause in the unhandled_error record ([e2c2758](https://github.com/auditmos/astro-on-cf/commit/e2c275858e01f8369996b089b8b2db8173854d6a))

## [1.9.3](https://github.com/auditmos/astro-on-cf/compare/v1.9.2...v1.9.3) (2026-12-17)


### Bug Fixes

* **api-errors:** an AppError whose status is not 400–599 is the logged generic 500 ([e57d86b](https://github.com/auditmos/astro-on-cf/commit/e57d86bba64f74004d8aef1b369fa4b90ace307d))

## [1.9.2](https://github.com/auditmos/astro-on-cf/compare/v1.9.1...v1.9.2) (2026-12-17)


### Bug Fixes

* **api-errors:** leave an empty stack out of the log record ([3934b67](https://github.com/auditmos/astro-on-cf/commit/3934b67946348257d73a39b6c20a8b1ba4cd4f3b))

## [1.9.1](https://github.com/auditmos/astro-on-cf/compare/v1.9.0...v1.9.1) (2026-12-17)


### Bug Fixes

* **api-errors:** log an error's class name when its name says nothing ([0288617](https://github.com/auditmos/astro-on-cf/commit/02886170a4558894c3716cceb156cccb1adf55b0))
* **api-errors:** redact overlapping secrets without leaking a tail ([a8a9638](https://github.com/auditmos/astro-on-cf/commit/a8a96387cd9b652e256bcb2ad4dcb47dc63d90d4)), closes [#81](https://github.com/auditmos/astro-on-cf/issues/81)
* **api-errors:** withhold a failed query's parameters from the log ([4190f90](https://github.com/auditmos/astro-on-cf/commit/4190f909c583d989853ce0fa5686af45f4c98b86)), closes [#88](https://github.com/auditmos/astro-on-cf/issues/88)

# [1.9.0](https://github.com/auditmos/astro-on-cf/compare/v1.8.0...v1.9.0) (2026-12-16)


### Bug Fixes

* **api-errors:** redact the URL-encoded form of a secret and error.name ([#36](https://github.com/auditmos/astro-on-cf/issues/36)) ([d468940](https://github.com/auditmos/astro-on-cf/commit/d4689406be4418f87fc5c92d5f53c66676f0dd3c))
* **init-project:** let the project's biome lay out the edited knip.jsonc ([#38](https://github.com/auditmos/astro-on-cf/issues/38)) ([ed80bf5](https://github.com/auditmos/astro-on-cf/commit/ed80bf5f9792d023eb30a5ebc620ca559d5ac4a7))


### Features

* **init-project:** --with-db adds src/db entries to knip.jsonc ([#38](https://github.com/auditmos/astro-on-cf/issues/38)) ([92b7b7e](https://github.com/auditmos/astro-on-cf/commit/92b7b7e8c4ed6fc3a5c34a862c04159b3b2fb791))
* **init-project:** add the data layer's entries to knip.jsonc's entry array ([#38](https://github.com/auditmos/astro-on-cf/issues/38)) ([196428e](https://github.com/auditmos/astro-on-cf/commit/196428e1353cc8941e774a2a6693a2d6fd4d10e4))

# [1.8.0](https://github.com/auditmos/astro-on-cf/compare/v1.7.2...v1.8.0) (2026-12-16)


### Bug Fixes

* **api-errors:** render whatever an /api handler throws ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([97879ad](https://github.com/auditmos/astro-on-cf/commit/97879ad412b54449b4e7e1912ec16816cd5ca21a))
* **core:** recognise an AppError from a reloaded copy of the module ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([521c6b9](https://github.com/auditmos/astro-on-cf/commit/521c6b986a6171b3c1e0dabe02a7144c1f8fcafc))
* **lint:** make [@ts-ignore](https://github.com/ts-ignore) an error and drop plugins that cannot report ([#33](https://github.com/auditmos/astro-on-cf/issues/33)) ([eed8be6](https://github.com/auditmos/astro-on-cf/commit/eed8be6ebc23a1b029f73324cb22940d681b6281))
* **lint:** make no-raw-throw report, scoped to src/ outside tests ([#33](https://github.com/auditmos/astro-on-cf/issues/33)) ([d56bc2b](https://github.com/auditmos/astro-on-cf/commit/d56bc2b1ff1b6255f428709c75111c49a23ab110))
* **lint:** make no-then-chains report everywhere Biome lints ([#33](https://github.com/auditmos/astro-on-cf/issues/33)) ([38af311](https://github.com/auditmos/astro-on-cf/commit/38af311112d54e03b9c14f756908d995aa234d0e))


### Features

* **api-errors:** render /api errors with a request id in one module ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([60cdbd5](https://github.com/auditmos/astro-on-cf/commit/60cdbd5fe5f06081c59a19b347ae6c1c32c42cda))
* **api:** answer /api errors through withApiErrors and unwrap ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([601ddeb](https://github.com/auditmos/astro-on-cf/commit/601ddeb4ace6324e4dafb768a51adc76647ccdce))
* **core:** add AppError, InvariantError, Result and unwrap ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([db82060](https://github.com/auditmos/astro-on-cf/commit/db82060843f9d7155e3228f0a01b457152d4cc1a))
* **init-project:** scaffold InvariantError and src/db/errors.ts with --with-db ([#34](https://github.com/auditmos/astro-on-cf/issues/34)) ([0e74f81](https://github.com/auditmos/astro-on-cf/commit/0e74f811e3a105cb11fcaa8dd5245cd47b4c0600))

## [1.7.2](https://github.com/auditmos/astro-on-cf/compare/v1.7.1...v1.7.2) (2026-12-16)


### Bug Fixes

* **init-project:** encode Neon credentials in generated initDatabase ([074eb3f](https://github.com/auditmos/astro-on-cf/commit/074eb3ffbdb0e3c959f65e869ae7c42089eec630))

## [1.7.1](https://github.com/auditmos/astro-on-cf/compare/v1.7.0...v1.7.1) (2026-11-24)


### Performance Improvements

* trim template CSS and report client asset sizes ([a057d33](https://github.com/auditmos/astro-on-cf/commit/a057d33b3be403a176c812392ba214181a8f942b))

# [1.7.0](https://github.com/auditmos/astro-on-cf/compare/v1.6.0...v1.7.0) (2026-08-08)


### Features

* **deps:** surface pending major upgrades into one tracked issue ([7d77a18](https://github.com/auditmos/astro-on-cf/commit/7d77a18df5eafa0fb0494e1867bcbb00dd60704c)), closes [#27](https://github.com/auditmos/astro-on-cf/issues/27)

# [1.6.0](https://github.com/auditmos/astro-on-cf/compare/v1.5.0...v1.6.0) (2026-08-08)


### Features

* **seo:** scaffold the site URL, sitemap, robots and link-preview tags ([651062b](https://github.com/auditmos/astro-on-cf/commit/651062be6da02cca031cbd70f122cd5b00f11f00)), closes [#26](https://github.com/auditmos/astro-on-cf/issues/26)

# [1.5.0](https://github.com/auditmos/astro-on-cf/compare/v1.4.0...v1.5.0) (2026-08-08)


### Features

* **security:** ship a header baseline as a policy module behind thin middleware ([aaf75a1](https://github.com/auditmos/astro-on-cf/commit/aaf75a1c88de5f152408271ee88161a860bdf4c2)), closes [#25](https://github.com/auditmos/astro-on-cf/issues/25)

# [1.4.0](https://github.com/auditmos/astro-on-cf/compare/v1.3.2...v1.4.0) (2026-08-07)


### Features

* **cloudflare:** make the adapter's implicit decisions explicit ([b90a9fb](https://github.com/auditmos/astro-on-cf/commit/b90a9fbddbc28bffc32823879445ee401baaf08a)), closes [#24](https://github.com/auditmos/astro-on-cf/issues/24)

## [1.3.2](https://github.com/auditmos/astro-on-cf/compare/v1.3.1...v1.3.2) (2026-08-07)


### Bug Fixes

* **repo:** untrack generated types, converge Node, unpin the linter ([e1cad6a](https://github.com/auditmos/astro-on-cf/commit/e1cad6a64d26e68204386f5c1d96759830e159cb)), closes [#23](https://github.com/auditmos/astro-on-cf/issues/23)

## [1.3.1](https://github.com/auditmos/astro-on-cf/compare/v1.3.0...v1.3.1) (2026-08-07)


### Bug Fixes

* **docs:** make the repository's claims about itself true ([190daf8](https://github.com/auditmos/astro-on-cf/commit/190daf8b453942fc30baf05185066fdb08a43fc0)), closes [#21](https://github.com/auditmos/astro-on-cf/issues/21) [#22](https://github.com/auditmos/astro-on-cf/issues/22)

# [1.3.0](https://github.com/auditmos/astro-on-cf/compare/v1.2.0...v1.3.0) (2026-08-07)


### Features

* **api:** ship the exemplar health endpoint and module ([d3f96e3](https://github.com/auditmos/astro-on-cf/commit/d3f96e3d95e238b1edd0c24de1c84b0646a69e3b)), closes [#21](https://github.com/auditmos/astro-on-cf/issues/21)

# [1.2.0](https://github.com/auditmos/astro-on-cf/compare/v1.1.2...v1.2.0) (2026-08-07)


### Features

* **agents:** generate the agent index from the rules tree ([b39b3df](https://github.com/auditmos/astro-on-cf/commit/b39b3dfcd6c30b854c3afbc0b9314729ebf6b502)), closes [#20](https://github.com/auditmos/astro-on-cf/issues/20)

## [1.1.2](https://github.com/auditmos/astro-on-cf/compare/v1.1.1...v1.1.2) (2026-08-07)


### Bug Fixes

* **deploy:** name the environment on every deploy path ([726ab8e](https://github.com/auditmos/astro-on-cf/commit/726ab8e15aae534b92baac2b2a23f7b55c6d03de)), closes [#19](https://github.com/auditmos/astro-on-cf/issues/19)

## [1.1.1](https://github.com/auditmos/astro-on-cf/compare/v1.1.0...v1.1.1) (2026-05-31)

# [1.1.0](https://github.com/auditmos/astro-on-cf/compare/v1.0.0...v1.1.0) (2026-05-25)


### Features

* **lint:** enable Biome noFloatingPromises rule ([#2](https://github.com/auditmos/astro-on-cf/issues/2)) ([14cc774](https://github.com/auditmos/astro-on-cf/commit/14cc774e76351128e8789174b0d45993493e4d1f))

# 1.0.0 (2026-05-19)


### Features

* align template with Auditmos Cloudflare baseline ([81b8cc2](https://github.com/auditmos/astro-on-cf/commit/81b8cc20cc6edde94cdc437a72f0a946963d917f))
