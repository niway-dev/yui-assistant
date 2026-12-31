# Changelog

## [0.6.0](https://github.com/niway-dev/yui-assistant/compare/api-v0.5.2...api-v0.6.0) (2026-12-31)


### Features

* **api:** add Convex backend foundation and Better Auth ([#371](https://github.com/niway-dev/yui-assistant/issues/371)) (root, 607485f2) ([d314ae8](https://github.com/niway-dev/yui-assistant/commit/d314ae8a19457b28f8701a9ac1627cc732dfb6ef))
* **api:** add yui-ops worker core, shared contracts, and ops-panel feature doc ([#363](https://github.com/niway-dev/yui-assistant/issues/363)) (packages/domain, root, 25a16676) ([5b2c268](https://github.com/niway-dev/yui-assistant/commit/5b2c2681a52c91afcbd37b8692717dfae963791f))
* **api:** claim account trial sessions ([53eeaa4](https://github.com/niway-dev/yui-assistant/commit/53eeaa4700676bfaf9baf133265d48f1bebdcf6e))
* **api:** claim account trial sessions ([ec8d032](https://github.com/niway-dev/yui-assistant/commit/ec8d032e60b364e3d708c3e962bb9a0adc92204a))
* **api:** cut over web proxy, release pipeline, and privacy policy to Convex ([#378](https://github.com/niway-dev/yui-assistant/issues/378)) (packages/infra-env, root, eb321490) ([aedb60c](https://github.com/niway-dev/yui-assistant/commit/aedb60cb91e2f0fd5e994fd16de7d422c92e4cd7))
* **env:** adopt Varlock for api, web, and infra-db ([#410](https://github.com/niway-dev/yui-assistant/issues/410)) ([63e824e](https://github.com/niway-dev/yui-assistant/commit/63e824efc3b8962d81515f343141475464978d2f))


### Bug Fixes

* **api:** migrate legacy ADRs into living feature docs and docs/architecture.md ([#388](https://github.com/niway-dev/yui-assistant/issues/388)) (root, d5ef347e) ([b74bbd9](https://github.com/niway-dev/yui-assistant/commit/b74bbd93d79647bd9bfd943265e978d318fc56eb))
* **api:** open-source under AGPL-3.0-only with CLA and confirmed legal facts ([#367](https://github.com/niway-dev/yui-assistant/issues/367)) (packages/application, packages/config, packages/domain, packages/infra-auth, packages/infra-db, packages/infra-email, packages/infra-env, root, ae292c8e) ([f52779b](https://github.com/niway-dev/yui-assistant/commit/f52779b84d2ad6f438f7aaf78f5efc05802589ed))
* **api:** remove template Todo CRUD example and update root metadata ([#365](https://github.com/niway-dev/yui-assistant/issues/365)) (packages/application, packages/domain, packages/infra-db, root, 4c9f2d2f) ([157a0f7](https://github.com/niway-dev/yui-assistant/commit/157a0f75d42fd7c3b0d6ba6b154abe45880b8084))
* **api:** run the checks on Bun 1.5's built-in tools ([#404](https://github.com/niway-dev/yui-assistant/issues/404)) (packages/application, packages/domain, packages/infra-auth, packages/infra-db, packages/infra-email, packages/infra-env, root, 6313db1f) ([4f2639d](https://github.com/niway-dev/yui-assistant/commit/4f2639da28b199ae9b227006445c5e7a3db29eac))
* **api:** treat one claim id the same in any letter case ([ff06f3a](https://github.com/niway-dev/yui-assistant/commit/ff06f3abb6a4c59f9b4888a61fbb4755c2a9babf))
* **api:** upgrade better-auth to 1.7.32 ([#366](https://github.com/niway-dev/yui-assistant/issues/366)) (packages/infra-auth, root, d6d31da1) ([c7d6bd7](https://github.com/niway-dev/yui-assistant/commit/c7d6bd7e5296cd65a98dc2aa0db9e2f74db68899))

## [0.5.2](https://github.com/csdev19/invisible-assistant/compare/api-v0.5.1...api-v0.5.2) (2026-11-05)


### Bug Fixes

* **api:** rate-limit sign-in email, guard /api/v1 origins, close workers.dev ([67a976d](https://github.com/csdev19/invisible-assistant/commit/67a976d213cb75a2fc6b5eb79860a5c1cbcaec68))
* **api:** rate-limit sign-in email, guard /api/v1 origins, close workers.dev (ADR-0084) ([dae4a29](https://github.com/csdev19/invisible-assistant/commit/dae4a29b291ec18ab9c6187e2e5c9adc2bf93c99))
* **api:** trust only cf-connecting-ip for the sign-in IP limit ([c6bf6d4](https://github.com/csdev19/invisible-assistant/commit/c6bf6d45c7619147225ec37e3bd19924dd0cd751))

## [0.5.1](https://github.com/csdev19/invisible-assistant/compare/api-v0.5.0...api-v0.5.1) (2026-10-25)


### Bug Fixes

* **api:** Own key returns to the vendor it last ran on (packages/domain, e11c9097) ([780edac](https://github.com/csdev19/invisible-assistant/commit/780edacd3ba9c15afc302b2c8f0ae08475c6ef29))

## [0.5.0](https://github.com/csdev19/invisible-assistant/compare/api-v0.4.1...api-v0.5.0) (2026-10-23)


### Features

* **api:** refuse plan selection while billing is closed ([57aa419](https://github.com/csdev19/invisible-assistant/commit/57aa41934bd0dc2452ecd3c069f83c36a2bb3047))
* **web:** close plan selection during early access ([38550a8](https://github.com/csdev19/invisible-assistant/commit/38550a82d69a96e40eb48fee6c4067e76b30ff11))

## [0.4.1](https://github.com/csdev19/invisible-assistant/compare/api-v0.4.0...api-v0.4.1) (2026-10-23)


### Bug Fixes

* **api:** document schema pushes, the yui_ table filter and the direct URL (packages/infra-db, 2b2ae3ee) ([34cc5ee](https://github.com/csdev19/invisible-assistant/commit/34cc5eecdd7e3fb690602343fa373cb52be7d4ea))

## [0.4.0](https://github.com/csdev19/invisible-assistant/compare/api-v0.3.0...api-v0.4.0) (2026-10-22)


### Miscellaneous Chores

* **api:** Synchronize web-api versions

## [0.3.0](https://github.com/csdev19/invisible-assistant/compare/api-v0.2.0...api-v0.3.0) (2026-10-22)


### Features

* **dev:** generate the local .env files from Infisical ([612e60a](https://github.com/csdev19/invisible-assistant/commit/612e60a81bc29ce829df5f68e9a9203abda58460))
* **dev:** name Infisical tags after the app, add the db-scripts file ([cc933a9](https://github.com/csdev19/invisible-assistant/commit/cc933a9b3511f471cb23fabfb9085c8215a2c056))

## [0.2.0](https://github.com/csdev19/invisible-assistant/compare/api-v0.1.0...api-v0.2.0) (2026-10-20)


### Features

* **auth:** add the desktop sign-in plugin on the server ([1e39fb9](https://github.com/csdev19/invisible-assistant/commit/1e39fb9faefa8055839fb6e1bb1aeddb8869449e))
* **auth:** desktop sign-in server plugin and /auth/desktop page ([563d570](https://github.com/csdev19/invisible-assistant/commit/563d570e7d057353f24e37713945a8e428530316))
* **auth:** Google sign-in hardening, GitHub provider, Terms and Privacy pages ([b4005fb](https://github.com/csdev19/invisible-assistant/commit/b4005fb807c33d8a3d41cee64104f90e97b5d9cb))
* **auth:** harden Google sign-in and add the GitHub provider ([a6f4b91](https://github.com/csdev19/invisible-assistant/commit/a6f4b91fc23e6a1838c2da03729d2bebc415e40f))
* **auth:** send the sign-in link by email through Resend ([77cbf2a](https://github.com/csdev19/invisible-assistant/commit/77cbf2a272ef2965211cfbc8919de1f3abefc8d5))
* **auth:** turn email + password sign-in off ([41598b9](https://github.com/csdev19/invisible-assistant/commit/41598b94977ec2757ab03806abab014934cb85a8))
* **auth:** turn email + password sign-in off ([21c7e09](https://github.com/csdev19/invisible-assistant/commit/21c7e0976ffc4083d0f9b17741bfc11f42448ad9))
