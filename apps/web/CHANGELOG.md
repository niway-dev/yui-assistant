# Changelog

## [0.13.0](https://github.com/niway-dev/yui-assistant/compare/web-v0.12.0...web-v0.13.0) (2027-01-02)


### Features

* **cloud:** migrate Admin Kit to niway-admin-kit-convex@1.5.0 ([#420](https://github.com/niway-dev/yui-assistant/issues/420)) ([5f921c6](https://github.com/niway-dev/yui-assistant/commit/5f921c67f88a52c42fe2431cf83dc5b4a6a041d7))

## [0.12.0](https://github.com/niway-dev/yui-assistant/compare/web-v0.11.1...web-v0.12.0) (2026-12-31)


### Features

* **cloud:** cut over web proxy, release pipeline, and privacy policy to Convex ([#378](https://github.com/niway-dev/yui-assistant/issues/378)) ([eb32149](https://github.com/niway-dev/yui-assistant/commit/eb3214909ef650531f3ff717ce66784979c54bc1))
* **desktop:** open Yui without signing in ([#359](https://github.com/niway-dev/yui-assistant/issues/359)) ([65fda8f](https://github.com/niway-dev/yui-assistant/commit/65fda8f5c9587193baa82751fbd901cd5ad778be))
* **env:** adopt Varlock for api, web, and infra-db ([#410](https://github.com/niway-dev/yui-assistant/issues/410)) ([63e824e](https://github.com/niway-dev/yui-assistant/commit/63e824efc3b8962d81515f343141475464978d2f))
* **sync:** add Cloud Sync Slice 2 (meetings, finalized sessions, recaps, local history rebuild) ([#396](https://github.com/niway-dev/yui-assistant/issues/396)) ([801dbcb](https://github.com/niway-dev/yui-assistant/commit/801dbcb139145b8d5db0c525d5e28ce83f6a5ad4))
* **sync:** add Convex Cloud Sync ADR and Slice 1 (profiles, notes, checklists, scripts) ([#390](https://github.com/niway-dev/yui-assistant/issues/390)) ([428888c](https://github.com/niway-dev/yui-assistant/commit/428888cda91ccbba2c38b998a707202b5de14ee6))
* **video:** add the Remotion project and Yui's product demo ([#407](https://github.com/niway-dev/yui-assistant/issues/407)) ([c5abed6](https://github.com/niway-dev/yui-assistant/commit/c5abed6231d1d35102e54f6ec6b8d8600355d40c))
* **web:** add Call Replay speaker labels, filters and controls ([#406](https://github.com/niway-dev/yui-assistant/issues/406)) (packages/i18n, 119ea8c8) ([17e1e09](https://github.com/niway-dev/yui-assistant/commit/17e1e0904388338c0953166853607bb3bbd20e4b))
* **web:** add speaker labels i18n and diarization catalog ([#384](https://github.com/niway-dev/yui-assistant/issues/384)) (packages/i18n, c468ec0f) ([a8ac0cc](https://github.com/niway-dev/yui-assistant/commit/a8ac0ccaebceedde919c1b51e2095640c8f7c707))
* **web:** add Stage A live speaker clustering via CAM++ WASM worker ([#397](https://github.com/niway-dev/yui-assistant/issues/397)) (root, e5a81207) ([ab386c2](https://github.com/niway-dev/yui-assistant/commit/ab386c2a766dffae779045b21d55f1950f838f75))
* **web:** add Stage B post-call offline diarization refinement & redetect IPC ([#401](https://github.com/niway-dev/yui-assistant/issues/401)) (root, 0576f42f) ([fa14795](https://github.com/niway-dev/yui-assistant/commit/fa14795d191b4a021d997408978b8d0e5f083980))
* **web:** add yui-ops worker core, shared contracts, and ops-panel feature doc ([#363](https://github.com/niway-dev/yui-assistant/issues/363)) (root, 25a16676) ([2094861](https://github.com/niway-dev/yui-assistant/commit/2094861c709f9ee86bf20e7f6124e30030b50210))
* **web:** every answer through TanStack AI 1.x — local Qwen gains usage, Claude keeps its effort ([#316](https://github.com/niway-dev/yui-assistant/issues/316)) (root, c735ff33) ([80e9df0](https://github.com/niway-dev/yui-assistant/commit/80e9df0ac6f3a1c2ae39e64367a2f9b812f0d568))
* **web:** explain free sessions on landing and plan tab ([89fc6cb](https://github.com/niway-dev/yui-assistant/commit/89fc6cbd4fae8f5780ba3fb1a0bcd14a44ae2a76))
* **web:** explain free sessions on the landing and plan tab ([eeef265](https://github.com/niway-dev/yui-assistant/commit/eeef2650fcda987a0f35c00c130944f9c8360e99))
* **web:** show a provisional live caption under the thread (packages/i18n, 047644b2) ([617484b](https://github.com/niway-dev/yui-assistant/commit/617484bf0383ea37647e472212cd75893102ca15))
* **web:** show counts, gate, refusals and notice in the desktop screens (packages/i18n, e3d65198) ([4d412b1](https://github.com/niway-dev/yui-assistant/commit/4d412b1c121389737af5eab3eee10dc8a81869dd))


### Bug Fixes

* **web:** leave the lockfile as main has it (root, bd7bece2) ([5fed4d8](https://github.com/niway-dev/yui-assistant/commit/5fed4d80d9178f5e981949ed9e3defb0d0b50a2d))
* **web:** migrate legacy ADRs into living feature docs and docs/architecture.md ([#388](https://github.com/niway-dev/yui-assistant/issues/388)) (root, d5ef347e) ([92ebeab](https://github.com/niway-dev/yui-assistant/commit/92ebeab8a70407cbc582f8891f771a6c65cf78ca))
* **web:** open-source under AGPL-3.0-only with CLA and confirmed legal facts ([#367](https://github.com/niway-dev/yui-assistant/issues/367)) (packages/config, packages/i18n, packages/infra-cloudflare, packages/infra-env, packages/web-ui, root, ae292c8e) ([03750db](https://github.com/niway-dev/yui-assistant/commit/03750dbaa7182f21800be490d90fbeb8edff0e3e))
* **web:** remove template Todo CRUD example and update root metadata ([#365](https://github.com/niway-dev/yui-assistant/issues/365)) (root, 4c9f2d2f) ([0f3cee1](https://github.com/niway-dev/yui-assistant/commit/0f3cee1d1fee4eb7416949bc6b56bd8eb344215a))
* **web:** remove the api release unit ([#412](https://github.com/niway-dev/yui-assistant/issues/412)) (root, afe1ddbe) ([477b50f](https://github.com/niway-dev/yui-assistant/commit/477b50f940649b371c7245817cc0ee1100e55391))
* **web:** renumber the live captions ADR to 0094 (root, 47fba314) ([be83442](https://github.com/niway-dev/yui-assistant/commit/be834425fadfff943238f1c0e9375c95ad626d9e))
* **web:** run the checks on Bun 1.5's built-in tools ([#404](https://github.com/niway-dev/yui-assistant/issues/404)) (packages/i18n, packages/infra-cloudflare, packages/infra-env, packages/web-ui, root, 6313db1f) ([633cba8](https://github.com/niway-dev/yui-assistant/commit/633cba815a8c4157e54c9435055f143dcdf0fa48))
* **web:** say when a live caption stops changing and what delays a final (packages/i18n, bc57d8d2) ([382ec82](https://github.com/niway-dev/yui-assistant/commit/382ec8287d8e49906ed1842192de8a381727ab89))
* **web:** upgrade better-auth to 1.7.32 ([#366](https://github.com/niway-dev/yui-assistant/issues/366)) (root, d6d31da1) ([ae10a93](https://github.com/niway-dev/yui-assistant/commit/ae10a933d3c6b8f04cd9296094fe2f706438d9f6))

## [0.11.1](https://github.com/csdev19/invisible-assistant/compare/web-v0.11.0...web-v0.11.1) (2026-11-05)


### Bug Fixes

* **web:** refuse the native save dialog while a session runs (packages/i18n, 240dfd86) ([ef9aa3e](https://github.com/csdev19/invisible-assistant/commit/ef9aa3eddd048539af92c6e2ec879376e140a17b))

## [0.11.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.10.0...web-v0.11.0) (2026-11-05)


### Features

* **web:** copy for the Script tab and the rail's Script row (packages/i18n, 6c8de3ac) ([6093200](https://github.com/csdev19/invisible-assistant/commit/6093200f71eec16037f90ef6d1b7e13fbfb58473))
* **web:** History marks solo calls (packages/i18n, a6fbf0b6) ([da517af](https://github.com/csdev19/invisible-assistant/commit/da517af158fc871a1ee867292eefc409fe2a2d41))
* **web:** list every tested app, but show each only once its video is linked ([acd7293](https://github.com/csdev19/invisible-assistant/commit/acd7293b215561a2a9478435561b29809bfd100a))
* **web:** read scripts in the Script tab and add a Scripts screen (packages/i18n, d9b87cf8) ([ee79038](https://github.com/csdev19/invisible-assistant/commit/ee790382c80a5a80c7af45d8d36f949f4dad1d69))
* **web:** ship third-party notices and show them in Settings (packages/i18n, 56bebc95) ([928fcd0](https://github.com/csdev19/invisible-assistant/commit/928fcd0f3c23ecafdb1a5d6d9914d04ac62cf24a))
* **web:** show visitors what a screen share sees, and which apps Yui was checked on ([c89453c](https://github.com/csdev19/invisible-assistant/commit/c89453c52e7f816c43b8deadb3458e538dcc440e))
* **web:** show what a screen share sees, and which apps Yui was checked on ([9c8afed](https://github.com/csdev19/invisible-assistant/commit/9c8afedf10aa74ed5fef12cb1c974e96a8cd45b7))
* **web:** Start solo on Home starts a microphone-only solo session (packages/i18n, f270ea9b) ([41c054e](https://github.com/csdev19/invisible-assistant/commit/41c054ebd61fa59c19fab67965b9f45cf8e422be))
* **web:** the composer says Help me in a solo session (packages/i18n, 652a89fd) ([38c7241](https://github.com/csdev19/invisible-assistant/commit/38c72410d3402a9d296a3f1a6ee46d0cbea2f5d6))
* **web:** the rail shows only the person's audio in a solo session (packages/i18n, 3b4220c9) ([19ea744](https://github.com/csdev19/invisible-assistant/commit/19ea7447c7b4317ad43ba8de74c1ef5c8d126cf5))


### Bug Fixes

* **web:** first run is visible, with a share switch in the setup wizard ([#336](https://github.com/csdev19/invisible-assistant/issues/336)) (packages/i18n, ab96d32f) ([9353482](https://github.com/csdev19/invisible-assistant/commit/9353482f95f1d108db5150936f8262dd56c8b70c))
* **web:** make Start solo a call to action beside Start (packages/i18n, 7ab0621f) ([064ab37](https://github.com/csdev19/invisible-assistant/commit/064ab37e9d3173b36ef5b7697cd07d25eccd483a))
* **web:** tell the Spanish solo Help me apart from Assist me (packages/i18n, 09d7606c) ([d0190a8](https://github.com/csdev19/invisible-assistant/commit/d0190a80eb48db3f093bbde60518007f4a2a2599))
* **web:** word the verified status as one translatable message ([eb79508](https://github.com/csdev19/invisible-assistant/commit/eb7950893303b16b77a46c1fee89589016d429d5))

## [0.10.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.9.0...web-v0.10.0) (2026-10-25)


### Features

* **web:** social preview cards, X large card, sitemap and structured data ([3b83a59](https://github.com/csdev19/invisible-assistant/commit/3b83a5986e29865f8ed938d566c9ee0f9fc81637))
* **web:** social preview cards, X large card, sitemap and structured data ([e8d1fe3](https://github.com/csdev19/invisible-assistant/commit/e8d1fe3e60002548ca6d83dfae6698666d2a55e6))


### Bug Fixes

* **web:** og:render fails loudly on missing fonts or Chrome; test catches stale cards ([791fb5d](https://github.com/csdev19/invisible-assistant/commit/791fb5de81a95fdff92e544f53343249dd1e1763))
* **web:** tie the structured data's macOS and price claims to the page copy ([27d8d39](https://github.com/csdev19/invisible-assistant/commit/27d8d396e624ab80c75f505b5eac6612190bcefd))

## [0.9.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.8.0...web-v0.9.0) (2026-10-25)


### Features

* **web:** a call continues in parts inside one session (packages/i18n, f22397af) ([4f719bb](https://github.com/csdev19/invisible-assistant/commit/4f719bb4bef9870478201d83aa44328c6f957bd6))
* **web:** call recap contract, pipeline and run with evidence ids (root, 45b0b879) ([aa4bda3](https://github.com/csdev19/invisible-assistant/commit/aa4bda3779208e4d0960477cae3390ee45fa8463))
* **web:** call replay page in History (packages/i18n, f7cbfe13) ([1373d59](https://github.com/csdev19/invisible-assistant/commit/1373d59892e135ad04d174970e3a3b1781142772))
* **web:** export each call voice as its own Ogg Opus file (packages/i18n, 99ab5054) ([06288f3](https://github.com/csdev19/invisible-assistant/commit/06288f33268bf0e7cb6c6635ffc371b745f0aa16))
* **web:** one call-audio facts component and the Settings On/Off badge (packages/i18n, 2459f464) ([86aa9e2](https://github.com/csdev19/invisible-assistant/commit/86aa9e22cc4c86a96da752cdb938292f121d0f92))
* **web:** Profiles v2 screen from the Settings v2 design (packages/i18n, 92d45184) ([c67212c](https://github.com/csdev19/invisible-assistant/commit/c67212cd25df587e3279278215af5fd742df65fc))
* **web:** recap card with evidence chips on the call page (packages/i18n, 9a552f50) ([9c5e31d](https://github.com/csdev19/invisible-assistant/commit/9c5e31d0230bb12806854945b7c255f833ac4a81))
* **web:** record call audio as two Opus tracks in the rail window (root, d7592e19) ([755d179](https://github.com/csdev19/invisible-assistant/commit/755d1790b3430f657c2b02133ffbcaa163d24318))
* **web:** review by stored confidence and karaoke by word time (packages/i18n, 4cc84e1b) ([f75ba3e](https://github.com/csdev19/invisible-assistant/commit/f75ba3ece8bd99a0e5c772f72984e1404f0f1cb6))
* **web:** save call audio from the session and show it on the rail (packages/i18n, 08a0b7b8) ([bea6d19](https://github.com/csdev19/invisible-assistant/commit/bea6d19da52667938e7b3b7948fbb545147e5386))
* **web:** save-call-audio settings, consent sheet, retention, profile override and Home tile (packages/i18n, e3c50e9d) ([59fe9b3](https://github.com/csdev19/invisible-assistant/commit/59fe9b34df6a793408d722540c69f7837f2e52ed))
* **web:** session review IPC over review.json (root, 5c885493) ([3816534](https://github.com/csdev19/invisible-assistant/commit/3816534f7eb26a66cbec517c11c9720e88092f45))
* **web:** Settings shows the On badge only while audio is kept (packages/i18n, d57b4845) ([a659bb0](https://github.com/csdev19/invisible-assistant/commit/a659bb0e064bcb78d12c57e78370c7b6daa02c7b))
* **web:** Settings v2 design for the Answers section (packages/i18n, 23ccbecd) ([f9c02be](https://github.com/csdev19/invisible-assistant/commit/f9c02be694d2a25a8c8241c2d0f4916faf363886))
* **web:** Settings v2 design for the This Mac model list (packages/i18n, 7ccf29d5) ([2ae78a9](https://github.com/csdev19/invisible-assistant/commit/2ae78a99984b42ef8155ce1a68b3581817f1e1ca))


### Bug Fixes

* **web:** account adapter tests pass the web origin to the session store (root, dba8fe2d) ([b7e6e15](https://github.com/csdev19/invisible-assistant/commit/b7e6e15bec2bc8772c7e38683ed76df09c18fc80))
* **web:** add mediabunny for replay decoding (root, 1c394dc5) ([540ae42](https://github.com/csdev19/invisible-assistant/commit/540ae42bb43a195c956f82214132262db599e0b2))
* **web:** describe the call replay as built and retire the plan (packages/i18n, 8f5fc5bc) ([25a0b95](https://github.com/csdev19/invisible-assistant/commit/25a0b952719cfc1ff61d1ab608a000025138d101))
* **web:** keep the dashboard session alive and stop false sign-outs ([368e55c](https://github.com/csdev19/invisible-assistant/commit/368e55c0c5724158d7daad3e1de4aa0d2a0fc5d8))
* **web:** keep the dashboard session alive and stop false sign-outs ([395e08e](https://github.com/csdev19/invisible-assistant/commit/395e08e141628e6072a9b5ec394e842ab487b286))
* **web:** scaffold Profiles v2 contracts and strings (packages/i18n, root, bce741d6) ([cc3047f](https://github.com/csdev19/invisible-assistant/commit/cc3047f7861bcfcdd67df849240b2d6509c7caea))

## [0.8.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.7.0...web-v0.8.0) (2026-10-24)


### Features

* **web:** mute the microphone from the live-session rail (packages/i18n, fb21fe3e) ([41bd1bc](https://github.com/csdev19/invisible-assistant/commit/41bd1bc35d3c2e245980a7e3267bdb60f3acc202))
* **web:** seat the mute toggle in the ME meter row, as the design does (packages/i18n, fe7eca4e) ([77b8ae6](https://github.com/csdev19/invisible-assistant/commit/77b8ae63dc68b44de9cd59e287aba790b9e1bcc3))

## [0.7.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.6.0...web-v0.7.0) (2026-10-23)


### Features

* **web:** close plan selection during early access ([38550a8](https://github.com/csdev19/invisible-assistant/commit/38550a82d69a96e40eb48fee6c4067e76b30ff11))
* **web:** close plan selection during early access ([587bf55](https://github.com/csdev19/invisible-assistant/commit/587bf5548c107545d8ad6a6d3a09c69c4f19302b))


### Bug Fixes

* **web:** label the early-access badge "Free" and keep the account doc at 100 lines ([6141245](https://github.com/csdev19/invisible-assistant/commit/6141245f0e9347bf6289f00e72153cde705c2cde))

## [0.6.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.5.1...web-v0.6.0) (2026-10-23)


### Features

* **web:** sign in with Google first, email behind a button, no GitHub or Apple yet ([1f17164](https://github.com/csdev19/invisible-assistant/commit/1f1716462bea43931d02f381085de8bbec9c229f))
* **web:** sign in with Google first, email behind a button, no GitHub or Apple yet ([afcafc5](https://github.com/csdev19/invisible-assistant/commit/afcafc57e643561cd9d57f9d32b4ee01eb20ab1e))

## [0.5.1](https://github.com/csdev19/invisible-assistant/compare/web-v0.5.0...web-v0.5.1) (2026-10-23)


### Bug Fixes

* **web:** use the Yui artwork for the favicon and the Apple touch icon ([e24b18f](https://github.com/csdev19/invisible-assistant/commit/e24b18f6d4358b1e94bed1dc07409fbd05b4a88e))
* **web:** use the Yui artwork for the favicon and the Apple touch icon ([ffebbe9](https://github.com/csdev19/invisible-assistant/commit/ffebbe962322a6ce4fd4f4237b2ae33c31815862))

## [0.5.0](https://github.com/csdev19/invisible-assistant/compare/web-v0.4.0...web-v0.5.0) (2026-10-22)


### Features

* **web:** enable Download for Mac with the verified 0.3.1 installer ([58ff0f6](https://github.com/csdev19/invisible-assistant/commit/58ff0f60d08431f5dd0b347003c4615136553bfb))
* **web:** enable Download for Mac with the verified 0.3.1 installer ([5134c43](https://github.com/csdev19/invisible-assistant/commit/5134c431fa56b25beca458c4935a7878039ecfae))
* **web:** say "free during early access" and show Yui Cloud without a price ([3911b28](https://github.com/csdev19/invisible-assistant/commit/3911b288cae2ce0fd793cea011b22b7fbdd43a90))
* **web:** say "free during early access" and show Yui Cloud without a price ([042665e](https://github.com/csdev19/invisible-assistant/commit/042665e736141707397af9bed77a7c9297296cae))

## [0.4.0](https://github.com/csdev19/invisible-assistant/compare/web-api-v0.3.0...web-api-v0.4.0) (2026-10-22)


### Features

* **web:** enable Download for Mac with the verified 0.3.1 installer ([58ff0f6](https://github.com/csdev19/invisible-assistant/commit/58ff0f60d08431f5dd0b347003c4615136553bfb))
* **web:** enable Download for Mac with the verified 0.3.1 installer ([5134c43](https://github.com/csdev19/invisible-assistant/commit/5134c431fa56b25beca458c4935a7878039ecfae))
* **web:** say "free during early access" and show Yui Cloud without a price ([3911b28](https://github.com/csdev19/invisible-assistant/commit/3911b288cae2ce0fd793cea011b22b7fbdd43a90))
* **web:** say "free during early access" and show Yui Cloud without a price ([042665e](https://github.com/csdev19/invisible-assistant/commit/042665e736141707397af9bed77a7c9297296cae))

## [0.3.0](https://github.com/csdev19/invisible-assistant/compare/web-api-v0.2.0...web-api-v0.3.0) (2026-10-22)


### Miscellaneous Chores

* **web-api:** Synchronize web-api versions

## [0.2.0](https://github.com/csdev19/invisible-assistant/compare/web-api-v0.1.0...web-api-v0.2.0) (2026-10-20)


### Features

* **auth:** desktop sign-in server plugin and /auth/desktop page ([563d570](https://github.com/csdev19/invisible-assistant/commit/563d570e7d057353f24e37713945a8e428530316))
* **auth:** Google sign-in hardening, GitHub provider, Terms and Privacy pages ([b4005fb](https://github.com/csdev19/invisible-assistant/commit/b4005fb807c33d8a3d41cee64104f90e97b5d9cb))
* **auth:** turn email + password sign-in off ([41598b9](https://github.com/csdev19/invisible-assistant/commit/41598b94977ec2757ab03806abab014934cb85a8))
* **auth:** turn email + password sign-in off ([21c7e09](https://github.com/csdev19/invisible-assistant/commit/21c7e0976ffc4083d0f9b17741bfc11f42448ad9))
* **web:** add /auth/desktop for signing in the Yui app ([5215b3c](https://github.com/csdev19/invisible-assistant/commit/5215b3c71a621b7ca22b994eae10fd66c076e5e1))
* **web:** hand the desktop sign-in code over on /auth/desktop/done ([36c72af](https://github.com/csdev19/invisible-assistant/commit/36c72af4d7271736c89cde1180f101e2b5868978))
* **web:** make Google the primary sign-in button on /login ([911aaa5](https://github.com/csdev19/invisible-assistant/commit/911aaa5b50ea41176f383e44c6f4429443363766))
* **web:** make Google the primary sign-in button on /login ([2ad1a13](https://github.com/csdev19/invisible-assistant/commit/2ad1a1355628cce5ace62f142797c48ac36b5e4d))
* **web:** Terms of Service and Privacy Policy pages, GitHub button on /login ([3faf0c5](https://github.com/csdev19/invisible-assistant/commit/3faf0c5a146b5725274bae927dd7ae0175997af8))


### Bug Fixes

* **auth:** align desktop sign-in with the auth playbook ([b4f2ffd](https://github.com/csdev19/invisible-assistant/commit/b4f2ffd264231775ddc31b225b754812ad748d2d))
