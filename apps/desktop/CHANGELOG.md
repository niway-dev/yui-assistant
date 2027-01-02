# Changelog

## [0.9.0](https://github.com/niway-dev/yui-assistant/compare/desktop-v0.8.0...desktop-v0.9.0) (2027-01-02)


### Features

* **desktop:** migrate Admin Kit to niway-admin-kit-convex@1.5.0 ([#420](https://github.com/niway-dev/yui-assistant/issues/420)) (root, 5f921c67) ([4af6725](https://github.com/niway-dev/yui-assistant/commit/4af6725590f896596f3d5d11704d71cc5bfffb9d))

## [0.8.0](https://github.com/niway-dev/yui-assistant/compare/desktop-v0.7.2...desktop-v0.8.0) (2026-12-31)


### Features

* **bench,docs:** add diarization benchmark harness & living speaker-diarization feature doc ([#402](https://github.com/niway-dev/yui-assistant/issues/402)) ([d02dd45](https://github.com/niway-dev/yui-assistant/commit/d02dd45a37424363c236ebe74dacb03ac2dd3c27))
* **desktop:** add Call Replay speaker labels, filters and controls ([#406](https://github.com/niway-dev/yui-assistant/issues/406)) ([119ea8c](https://github.com/niway-dev/yui-assistant/commit/119ea8c823d8a63d85edd45fa58163889bbafbd5))
* **desktop:** add diarization model download and Settings row ([#394](https://github.com/niway-dev/yui-assistant/issues/394)) ([0178d0d](https://github.com/niway-dev/yui-assistant/commit/0178d0da858913aa8d7d3cf602e01863273d2162))
* **desktop:** add non-blocking background speaker attribution to live captions ([#398](https://github.com/niway-dev/yui-assistant/issues/398)) ([d256f23](https://github.com/niway-dev/yui-assistant/commit/d256f2341015ad451301e43e2c1c5e8f8f602797))
* **desktop:** add speaker labels i18n and diarization catalog ([#384](https://github.com/niway-dev/yui-assistant/issues/384)) ([c468ec0](https://github.com/niway-dev/yui-assistant/commit/c468ec0f0fd3296ffc8e04b0b5ce3c4727399037))
* **desktop:** add speakers.json atomic store, IPC, preload & speakerDiarizationEnabled schema ([#392](https://github.com/niway-dev/yui-assistant/issues/392)) ([e000379](https://github.com/niway-dev/yui-assistant/commit/e00037982ab406f07804fc60a7965104cb4cd7c6))
* **desktop:** add Stage A live speaker clustering via CAM++ WASM worker ([#397](https://github.com/niway-dev/yui-assistant/issues/397)) ([e5a8120](https://github.com/niway-dev/yui-assistant/commit/e5a812079b387aacf8b56693a164fa771d8d64b7))
* **desktop:** add Stage B post-call offline diarization refinement & redetect IPC ([#401](https://github.com/niway-dev/yui-assistant/issues/401)) ([0576f42](https://github.com/niway-dev/yui-assistant/commit/0576f42fc1bb3e58f450ca0cfa27f2f7bdd31017))
* **desktop:** add the Remotion project and Yui's product demo ([#407](https://github.com/niway-dev/yui-assistant/issues/407)) (root, c5abed62) ([9f89dc9](https://github.com/niway-dev/yui-assistant/commit/9f89dc94a7617084325065280e9db5c81efac764))
* **desktop:** add yui-ops worker core, shared contracts, and ops-panel feature doc ([#363](https://github.com/niway-dev/yui-assistant/issues/363)) (packages/domain, root, 25a16676) ([2a8d052](https://github.com/niway-dev/yui-assistant/commit/2a8d052a758f1ff2cd58cc07c1155af7a1465c28))
* **desktop:** adopt Varlock for api, web, and infra-db ([#410](https://github.com/niway-dev/yui-assistant/issues/410)) (root, 63e824ef) ([dcdd6da](https://github.com/niway-dev/yui-assistant/commit/dcdd6da8b4a39877684298629e6fc407fa0e2ef4))
* **desktop:** check and charge free sessions in main (step 2 of 3, desktop stack) ([74dace0](https://github.com/niway-dev/yui-assistant/commit/74dace050d53da8426b5a9452ac55d08f88e57d2))
* **desktop:** claim account trial sessions (packages/domain, ec8d032e) ([3862f6c](https://github.com/niway-dev/yui-assistant/commit/3862f6cdafaf6291e4c025b7e848a6c2581383d2))
* **desktop:** cut over web proxy, release pipeline, and privacy policy to Convex ([#378](https://github.com/niway-dev/yui-assistant/issues/378)) (root, eb321490) ([bd51717](https://github.com/niway-dev/yui-assistant/commit/bd517178788dd76d32f95e17ddd7297660fde745))
* **desktop:** decode the open segment for a provisional live caption ([a4db9fe](https://github.com/niway-dev/yui-assistant/commit/a4db9feef6e28396664bc06bd2778eec45e58f50))
* **desktop:** decode the open segment for a provisional live caption ([8b79dea](https://github.com/niway-dev/yui-assistant/commit/8b79dea8bfcd10becb81e08b4b9cbe6774899c11))
* **desktop:** enable live captions by default ([#382](https://github.com/niway-dev/yui-assistant/issues/382)) ([7273f76](https://github.com/niway-dev/yui-assistant/commit/7273f764b28df358a1614d24cd13d625813fce32))
* **desktop:** every answer through TanStack AI 1.x — local Qwen gains usage, Claude keeps its effort ([#316](https://github.com/niway-dev/yui-assistant/issues/316)) ([c735ff3](https://github.com/niway-dev/yui-assistant/commit/c735ff33fc00f3adedb7a718c24221cecef72207))
* **desktop:** explain free sessions on landing and plan tab (packages/i18n, 89fc6cbd) ([2118f9d](https://github.com/niway-dev/yui-assistant/commit/2118f9d8a9949a9480f2a7046b09d63e3fbc274a))
* **desktop:** free sessions policy and local ledger (step 1 of 3, desktop stack) ([fe81bfc](https://github.com/niway-dev/yui-assistant/commit/fe81bfc1a5d9d104bd8ea40ffe06a6b322a2cc41))
* **desktop:** open Yui without signing in ([#359](https://github.com/niway-dev/yui-assistant/issues/359)) ([65fda8f](https://github.com/niway-dev/yui-assistant/commit/65fda8f5c9587193baa82751fbd901cd5ad778be))
* **desktop:** show a provisional live caption under the thread ([047644b](https://github.com/niway-dev/yui-assistant/commit/047644b243fc41b0026971b3b38569ecf4a2e0ee))
* **desktop:** show free sessions in the app screens ([95591db](https://github.com/niway-dev/yui-assistant/commit/95591db892d621ba1de67dfc51ad57b30bd52273))
* **desktop:** show live captions in the Thread tab ([87886d5](https://github.com/niway-dev/yui-assistant/commit/87886d5b7e0f80c4ca057132d2e9fa07298eeec5))
* **free-sessions:** add access policy and local ledger store ([5e89cf4](https://github.com/niway-dev/yui-assistant/commit/5e89cf4f5e34931f4c30fe115f3b40f3627508c4))
* **free-sessions:** gate Ask, Explain, Recap and manual History actions ([ad53757](https://github.com/niway-dev/yui-assistant/commit/ad537576ac3eb457631e0ce49965e90683651080))
* **free-sessions:** keep account trial and claims in desktop main ([03093c5](https://github.com/niway-dev/yui-assistant/commit/03093c55983192d2f9e4f2d7a1e381ccb5975942))
* **free-sessions:** show counts, gate, refusals and notice in the desktop screens ([e3d6519](https://github.com/niway-dev/yui-assistant/commit/e3d651983ab2744fc224b6c3610510f40c63edbb))
* **sync:** add Cloud Sync Slice 2 (meetings, finalized sessions, recaps, local history rebuild) ([#396](https://github.com/niway-dev/yui-assistant/issues/396)) ([801dbcb](https://github.com/niway-dev/yui-assistant/commit/801dbcb139145b8d5db0c525d5e28ce83f6a5ad4))
* **sync:** add Convex Cloud Sync ADR and Slice 1 (profiles, notes, checklists, scripts) ([#390](https://github.com/niway-dev/yui-assistant/issues/390)) ([428888c](https://github.com/niway-dev/yui-assistant/commit/428888cda91ccbba2c38b998a707202b5de14ee6))


### Bug Fixes

* **desktop:** build sherpa-onnx from source so its server listens on loopback only ([#322](https://github.com/niway-dev/yui-assistant/issues/322)) ([e210c41](https://github.com/niway-dev/yui-assistant/commit/e210c4132bc26d1cf3807d43a683bd3ecf5be1ff))
* **desktop:** hold a caption for its final and refuse previews while paused ([b4bc029](https://github.com/niway-dev/yui-assistant/commit/b4bc029256aabdb7ac2e4d144d190016e2216b3b))
* **desktop:** migrate legacy ADRs into living feature docs and docs/architecture.md ([#388](https://github.com/niway-dev/yui-assistant/issues/388)) (packages/overlay-core, root, d5ef347e) ([94c9971](https://github.com/niway-dev/yui-assistant/commit/94c997123d98a612f9ef05fba3471597e2ff808d))
* **desktop:** open-source under AGPL-3.0-only with CLA and confirmed legal facts ([#367](https://github.com/niway-dev/yui-assistant/issues/367)) (packages/domain, packages/i18n, packages/overlay-core, packages/tokens, root, ae292c8e) ([819bbeb](https://github.com/niway-dev/yui-assistant/commit/819bbeb49fd8a73490e41a459715e2a6d85f5147))
* **desktop:** remove template Todo CRUD example and update root metadata ([#365](https://github.com/niway-dev/yui-assistant/issues/365)) (packages/domain, root, 4c9f2d2f) ([f5e2a10](https://github.com/niway-dev/yui-assistant/commit/f5e2a10f0e3277f129fa71d5852ddba9002a9468))
* **desktop:** remove the api release unit ([#412](https://github.com/niway-dev/yui-assistant/issues/412)) (root, afe1ddbe) ([bc7b216](https://github.com/niway-dev/yui-assistant/commit/bc7b216ae7ce7d07701027cc9f13c43a4a2e688f))
* **desktop:** run the checks on Bun 1.5's built-in tools ([#404](https://github.com/niway-dev/yui-assistant/issues/404)) (packages/domain, packages/i18n, packages/overlay-core, packages/tokens, root, 6313db1f) ([c0299ee](https://github.com/niway-dev/yui-assistant/commit/c0299ee985fc3508e4712c95878cf8aa798d73ff))
* **desktop:** upgrade better-auth to 1.7.32 ([#366](https://github.com/niway-dev/yui-assistant/issues/366)) (root, d6d31da1) ([5b6ece7](https://github.com/niway-dev/yui-assistant/commit/5b6ece770d0c796e1845f8c2ed9ac91daf98a8d9))
* **free-sessions:** deliver refusals after the run id and close the no-session path ([2e407ac](https://github.com/niway-dev/yui-assistant/commit/2e407acdfe029b5373393ffe526f0981c1f75879))
* **free-sessions:** keep an unreadable ledger file and tighten the record ([1e08680](https://github.com/niway-dev/yui-assistant/commit/1e08680f212f917881249f0e0a805b1e20584e8e))
* **free-sessions:** keep the sign-in card while the browser waits and fix stale refusals ([d316969](https://github.com/niway-dev/yui-assistant/commit/d3169690a9ccf958fcee5467198feafdf10ea98c))
* **free-sessions:** wait for the account before drawing the spent Home line ([d06c191](https://github.com/niway-dev/yui-assistant/commit/d06c191c2285823afd2c1109698c465c1261ce3a))

## [0.7.2](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.7.1...desktop-v0.7.2) (2026-11-05)


### Bug Fixes

* **desktop:** overlay windows are non-activating panels on macOS ([9a0b540](https://github.com/csdev19/invisible-assistant/commit/9a0b540083dd1ab3c525c0c0597e216c81ac46fa))
* **desktop:** overlay windows are non-activating panels on macOS ([258a3ed](https://github.com/csdev19/invisible-assistant/commit/258a3ed8d42be56ef508f7b80dc44587c5f43b44))
* **desktop:** refuse the native save dialog while a session runs ([7d1ec82](https://github.com/csdev19/invisible-assistant/commit/7d1ec8224fc725b2bc37f1327a6e1805f4873ccb))
* **desktop:** refuse the native save dialog while a session runs ([240dfd8](https://github.com/csdev19/invisible-assistant/commit/240dfd86da6168168ff0ab51d2e5ab8b819e6012))
* **desktop:** report "cannot hide" on Windows builds before 19041 ([da2a0e8](https://github.com/csdev19/invisible-assistant/commit/da2a0e826799533564d9f7e04e6de988eb13db2d))
* **desktop:** report "cannot hide" on Windows builds before 19041 ([b968599](https://github.com/csdev19/invisible-assistant/commit/b96859915fa8e143f9e6c9fbec36f29f22497a1c))
* **desktop:** turn off the macOS press-and-hold accent popover for Yui ([21205a9](https://github.com/csdev19/invisible-assistant/commit/21205a916395b2c618cf9bdeba5c23f5c905b385))
* **desktop:** turn off the macOS press-and-hold accent popover for Yui ([7bf9c5a](https://github.com/csdev19/invisible-assistant/commit/7bf9c5a97b9b9bf1a16e43e52fdf5109ff40f43f))

## [0.7.1](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.7.0...desktop-v0.7.1) (2026-11-05)


### Bug Fixes

* **desktop:** drop the OS window shadow while hidden from screen share ([#337](https://github.com/csdev19/invisible-assistant/issues/337)) ([7cdee89](https://github.com/csdev19/invisible-assistant/commit/7cdee8929148aebb4a8f7db7c20e7c42ded8aea6))

## [0.7.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.6.2...desktop-v0.7.0) (2026-11-05)


### Features

* **desktop:** a session records its kind; solo starts microphone only ([00671f7](https://github.com/csdev19/invisible-assistant/commit/00671f79aca0c5b639740b23f0d5d276e0ab2028))
* **desktop:** add the script panel tab to the shared tab list ([1854b01](https://github.com/csdev19/invisible-assistant/commit/1854b01e9f3434841ea60830fe7e7d27ceed483d))
* **desktop:** app-wide Markdown scripts, kept out of the model ([ba3b84a](https://github.com/csdev19/invisible-assistant/commit/ba3b84ac5f57d5c95311728293ebd9977f964735))
* **desktop:** Assist answers the person's own words in a solo session ([43efff8](https://github.com/csdev19/invisible-assistant/commit/43efff81176a15e99e21a5042811fa57dc77e218))
* **desktop:** expose app-wide scripts over IPC ([bc1d351](https://github.com/csdev19/invisible-assistant/commit/bc1d351f011b3a2f4a4ff21deb684af5c0f23764))
* **desktop:** History marks solo calls ([a6fbf0b](https://github.com/csdev19/invisible-assistant/commit/a6fbf0b6997d57ba02f99c707fd0d28d1e8091a2))
* **desktop:** read scripts in the Script tab and add a Scripts screen ([d9b87cf](https://github.com/csdev19/invisible-assistant/commit/d9b87cf871e120daa2051fe77d2e6fcb19e7b8f9))
* **desktop:** record and rehearse alone with a solo session, where Help me answers your own questions ([03a551f](https://github.com/csdev19/invisible-assistant/commit/03a551f2ada598ca150161499436214e883e05f9))
* **desktop:** Script row on the rail opens the panel's Script tab ([e8109da](https://github.com/csdev19/invisible-assistant/commit/e8109dacb87a48f2c1c2a6e6d58b9681770652a0))
* **desktop:** Script tab in the panel, badged with the note count ([908f942](https://github.com/csdev19/invisible-assistant/commit/908f942202d93a5988b2a51a7f983cb74f8aa29a))
* **desktop:** ScriptTab reads one profile note at a time in reading type ([81a7cc4](https://github.com/csdev19/invisible-assistant/commit/81a7cc44a293bafa49da671f85e3ef0c77467ce9))
* **desktop:** ship third-party notices and show them in Settings ([9fc33b2](https://github.com/csdev19/invisible-assistant/commit/9fc33b25668789a81e501a3d9236327e371cae89))
* **desktop:** ship third-party notices and show them in Settings ([56bebc9](https://github.com/csdev19/invisible-assistant/commit/56bebc959e50211383b37e7ea0886a3d8004d254))
* **desktop:** show what a screen share sees, and which apps Yui was checked on (packages/i18n, 9c8afedf) ([0fb6a0d](https://github.com/csdev19/invisible-assistant/commit/0fb6a0dbe62025798c71160f29fe7337acba3a39))
* **desktop:** Start solo on Home starts a microphone-only solo session ([f270ea9](https://github.com/csdev19/invisible-assistant/commit/f270ea9bfedef7fef9a8ba20cbc1e787ac659020))
* **desktop:** the composer says Help me in a solo session ([652a89f](https://github.com/csdev19/invisible-assistant/commit/652a89fdaf80100d427bb2e1687b3fdb8c3aeb9f))
* **desktop:** the rail shows only the person's audio in a solo session ([3b4220c](https://github.com/csdev19/invisible-assistant/commit/3b4220c915e4f719abf3847db4e2696e8c51871f))


### Bug Fixes

* **desktop:** fail the desktop test run when the third-party notices are stale ([d0d223f](https://github.com/csdev19/invisible-assistant/commit/d0d223f37bc7a3b6b2e7882118d45d39098c573e))
* **desktop:** first run is visible, with a share switch in the setup wizard ([#336](https://github.com/csdev19/invisible-assistant/issues/336)) ([ab96d32](https://github.com/csdev19/invisible-assistant/commit/ab96d32f869855c4c5ce670e95a52540f82259a1))
* **desktop:** keep node:fs out of the renderer by giving the session kind its own module ([5f90fcd](https://github.com/csdev19/invisible-assistant/commit/5f90fcdab2319792c7b64e52070d1ad0b5bddb20))
* **desktop:** keep the Script tab's note, size and scroll across tab switches ([148ee73](https://github.com/csdev19/invisible-assistant/commit/148ee73030639d2d127545b927b00a177b040c9a))
* **desktop:** log notices read errors in main and tell them apart from a missing file ([f21e73f](https://github.com/csdev19/invisible-assistant/commit/f21e73f19ab61253e34107e5def249cad50af17f))
* **desktop:** make Start solo a call to action beside Start ([b90d2e8](https://github.com/csdev19/invisible-assistant/commit/b90d2e8cc3d60c75dd3c42bf69424c6fe97f7f1f))
* **desktop:** make Start solo a call to action beside Start ([7ab0621](https://github.com/csdev19/invisible-assistant/commit/7ab0621fa6232a7428484bed57e10e7a2037b412))
* **desktop:** open a new session's script on its first note ([815b903](https://github.com/csdev19/invisible-assistant/commit/815b9034558c812ffbff7c862650549a6f695cf7))
* **desktop:** read the session kind once at the start of an ask ([fbaf22c](https://github.com/csdev19/invisible-assistant/commit/fbaf22c9b2c9d6ca689c1436222bffff517fa845))
* **desktop:** restore the Script pane's scroll when the tab shows again ([ee689f5](https://github.com/csdev19/invisible-assistant/commit/ee689f516a729236a637034245903646a1d75ed9))
* **desktop:** show whole words in the panel tabs and an ellipsis on long Script note names ([366d815](https://github.com/csdev19/invisible-assistant/commit/366d815ed1217026e53e1a13fa2c9b548c975690))
* **desktop:** stop the Script picker and the panel tabs from cutting their text ([75b54ec](https://github.com/csdev19/invisible-assistant/commit/75b54ec3b836b5062f704e2ffa507af7cd13d66d))
* **desktop:** word the verified status as one translatable message (packages/i18n, eb795089) ([4c39caf](https://github.com/csdev19/invisible-assistant/commit/4c39caff00f92121192c01e1330fd82d1e418b6a))

## [0.6.2](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.6.1...desktop-v0.6.2) (2026-10-25)


### Bug Fixes

* **desktop:** the thread-name draft follows a rename during render, not in a mount effect ([d0c12c3](https://github.com/csdev19/invisible-assistant/commit/d0c12c3d7af2075eb674b7049769048426ef747f))
* **desktop:** the thread-name draft follows a rename during render, not in a mount effect ([25e9441](https://github.com/csdev19/invisible-assistant/commit/25e9441f3ce1b808475ed5e8eb613b2d87aac08d))

## [0.6.1](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.6.0...desktop-v0.6.1) (2026-10-25)


### Bug Fixes

* **desktop:** Home's ⌘⏎ listener follows the Start button in the same commit ([c84be0b](https://github.com/csdev19/invisible-assistant/commit/c84be0bab5d6bbb17a6fb675a78f65222f330309))
* **desktop:** Home's ⌘⏎ listener follows the Start button in the same commit ([12441b9](https://github.com/csdev19/invisible-assistant/commit/12441b9e6e01e05ee7df7a6fe6f354db81207af3))
* **desktop:** the consent sheet's Escape listener is live from the commit that draws it ([46f086a](https://github.com/csdev19/invisible-assistant/commit/46f086a6fe7d20d4c9d3cf0c9f3e1b54b18c0b72))

## [0.6.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.5.0...desktop-v0.6.0) (2026-10-25)


### Features

* **desktop:** a call continues in parts inside one session ([f22397a](https://github.com/csdev19/invisible-assistant/commit/f22397af564c9ca1eff970cbb1a9b153e555d918))
* **desktop:** a call continues in parts, with Continue and auto-close (phase 4) ([96dc1e8](https://github.com/csdev19/invisible-assistant/commit/96dc1e85f79078d14eb1712d253cf9b470873156))
* **desktop:** add a track position helper for single-track call audio ([03d3708](https://github.com/csdev19/invisible-assistant/commit/03d37080cdbcc8aa0e885c783a97869d2a3c078e))
* **desktop:** call audio replay engine and audio exports ([8a802d7](https://github.com/csdev19/invisible-assistant/commit/8a802d79d6b14fd13ae0d5b893fb7af428db3f39))
* **desktop:** call replay page in History ([f7cbfe1](https://github.com/csdev19/invisible-assistant/commit/f7cbfe134bb7cd632352d20fa842621795bc6bcf))
* **desktop:** call replay page plays through the real engine ([61700dc](https://github.com/csdev19/invisible-assistant/commit/61700dc589b04555d4e1f1a2be9b1b1435d9a100))
* **desktop:** Call replay plays a resumed call's parts as one timeline ([72c6e97](https://github.com/csdev19/invisible-assistant/commit/72c6e97d82618cea7ae6a95cdca3a0f87ea368c1))
* **desktop:** Continue a call from Home and from its History page ([63e76b0](https://github.com/csdev19/invisible-assistant/commit/63e76b039f58739fd644357e473c5719b87650eb))
* **desktop:** export each call voice as its own Ogg Opus file ([99ab505](https://github.com/csdev19/invisible-assistant/commit/99ab5054c9b4b0b8e13cd1d1e905f7032722bb1e))
* **desktop:** one call-audio facts component and the Settings On/Off badge ([2459f46](https://github.com/csdev19/invisible-assistant/commit/2459f4642a3c9d17d6ac794d0d8ebd169941c5e1))
* **desktop:** one-time rail note on the first call that saves audio ([4059ce5](https://github.com/csdev19/invisible-assistant/commit/4059ce57b96a51828047b45acb7f35392eaeeaa7))
* **desktop:** one-time Save call audio sheet on Home for people who updated ([8d25b24](https://github.com/csdev19/invisible-assistant/commit/8d25b24b7ecda7dd5732ac0792fc1549621abcf7))
* **desktop:** Profiles v2 screen from the Settings v2 design ([12fa300](https://github.com/csdev19/invisible-assistant/commit/12fa3004113a5a91811302da5c7cc83f950d747b))
* **desktop:** Profiles v2 screen from the Settings v2 design ([92d4518](https://github.com/csdev19/invisible-assistant/commit/92d45184f137ea8d70cc9f4a4a99cbb2a2d97389))
* **desktop:** recap card with evidence chips on the call page ([9a552f5](https://github.com/csdev19/invisible-assistant/commit/9a552f504153ebcb53ff474241bd23f3fad83fda))
* **desktop:** record call audio as two Opus tracks in the rail window ([d7592e1](https://github.com/csdev19/invisible-assistant/commit/d7592e19bd0fa617bb50ad41cc1f81c97b713720))
* **desktop:** record each call audio file's size in the manifest ([6d52ead](https://github.com/csdev19/invisible-assistant/commit/6d52ead0a2150661e13b7e6a6b277774eeaf6b68))
* **desktop:** record per-file sizes in the call audio manifest ([f644c0d](https://github.com/csdev19/invisible-assistant/commit/f644c0d49193018e590cb6554673b5dea4218433))
* **desktop:** review by stored confidence and karaoke by word time ([4cc84e1](https://github.com/csdev19/invisible-assistant/commit/4cc84e1bb3e2d942637ba928d5cea1158cadaa62))
* **desktop:** run call recaps after the digest, with IPC and resume ([23a4de6](https://github.com/csdev19/invisible-assistant/commit/23a4de671cbdf0f952b8aa4c33a49c0b1261d38e))
* **desktop:** Save call audio as stage 3 of 4 in the setup wizard ([3a9f229](https://github.com/csdev19/invisible-assistant/commit/3a9f229ca9d72b10fe84f219444330f2847a8687))
* **desktop:** save call audio from the session and show it on the rail ([08a0b7b](https://github.com/csdev19/invisible-assistant/commit/08a0b7b802f0d03228bc21a1268a5ffe1cc819c7))
* **desktop:** Save call audio meets people on day one, preselected on (App 7) ([c4fe3d0](https://github.com/csdev19/invisible-assistant/commit/c4fe3d0e9c8e6fa8bd172011f855771967c8805b))
* **desktop:** save-call-audio settings, consent sheet, retention, profile override and Home tile ([e3c50e9](https://github.com/csdev19/invisible-assistant/commit/e3c50e9d6cffc7c887e92023b0a513a93697bc40))
* **desktop:** session review IPC over review.json ([5c88549](https://github.com/csdev19/invisible-assistant/commit/5c8854937529d90dd5bb00f2fa54e537279be6ea))
* **desktop:** Settings shows the On badge only while audio is kept ([d57b484](https://github.com/csdev19/invisible-assistant/commit/d57b484578f31f0e57566b5713202f950551f421))
* **desktop:** Settings v2 design for the Answers section ([23ccbec](https://github.com/csdev19/invisible-assistant/commit/23ccbecde3a118094cd14f74a0a30e46fdc24e67))
* **desktop:** Settings v2 design for the This Mac model list ([da49926](https://github.com/csdev19/invisible-assistant/commit/da499262ac3f01d56f69ccf7fe204e9dbaebfa35))
* **desktop:** Settings v2 design for the This Mac model list ([7ccf29d](https://github.com/csdev19/invisible-assistant/commit/7ccf29d50316e310ff9e55bc0e4bfa9599b34e2b))
* **desktop:** shared contract for call audio recording and replay ([300a7d3](https://github.com/csdev19/invisible-assistant/commit/300a7d38a5bd04c001e30fbbb0c8447deb6ce4e1))
* **desktop:** store call audio per session and serve it over IPC ([a3ce0da](https://github.com/csdev19/invisible-assistant/commit/a3ce0da4a1280e97d34fa4fe224aae929cd09129))
* **desktop:** store confidence and word times on speech events ([da75e0e](https://github.com/csdev19/invisible-assistant/commit/da75e0e9398a35d102f1cfd38756a1220749e7dc))
* **desktop:** tee capture frames to a second consumer on the speech clock ([3e15676](https://github.com/csdev19/invisible-assistant/commit/3e15676ce8c05f2b0753c7aee177c0d215042914))


### Bug Fixes

* **desktop:** drop the duplicate callAudioTrackPosition re-export ([fd5f7a9](https://github.com/csdev19/invisible-assistant/commit/fd5f7a918fc82c645172e7990d344e09cb0f8113))
* **desktop:** keep dev and production sign-ins in separate session files ([0b61d08](https://github.com/csdev19/invisible-assistant/commit/0b61d08c755440e2e46123a8b341cd54c24c22c0))
* **desktop:** keep one session file per web origin ([2f526ad](https://github.com/csdev19/invisible-assistant/commit/2f526adc0ae501314b31ce3329222ec8907f9acf))
* **desktop:** Own key returns to its last vendor; Settings v2 design for Answers ([68be236](https://github.com/csdev19/invisible-assistant/commit/68be2360f57c3b872ac63b18a70c9b8bb070e346))
* **desktop:** Own key returns to the vendor it last ran on ([e11c909](https://github.com/csdev19/invisible-assistant/commit/e11c9097765ca4fa11c402ab91259dabffbd2b9c))
* **desktop:** rail chips wrap instead of pushing Pause off the rail ([b5ac168](https://github.com/csdev19/invisible-assistant/commit/b5ac1683e71ed6ecc28bce8e80f87fc44e3c4194))
* **desktop:** rail chips wrap instead of pushing Pause off the rail ([3aab3e5](https://github.com/csdev19/invisible-assistant/commit/3aab3e5aac9e99f3988957e0f0038ca167426f5a))
* **desktop:** the first-save note's clock runs only while the expanded rail shows it ([4097afe](https://github.com/csdev19/invisible-assistant/commit/4097afe222b8ca08be3977652e0a3d75e2f8d441))

## [0.5.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.4.0...desktop-v0.5.0) (2026-10-24)


### Features

* **desktop:** name the app bundle "Yui Invisible Assistant" ([52a2af8](https://github.com/csdev19/invisible-assistant/commit/52a2af89443d368b0d8b674216b854bc5b68d085))
* **desktop:** name the app bundle "Yui Invisible Assistant" ([23ebb85](https://github.com/csdev19/invisible-assistant/commit/23ebb851a525c526ebce79d3d68d739fc40b4616))

## [0.4.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.3.2...desktop-v0.4.0) (2026-10-24)


### Features

* **desktop:** mute the microphone from the live-session rail ([9bf82bc](https://github.com/csdev19/invisible-assistant/commit/9bf82bc5e584cf90a8b2c7cc8b08aad2ea983d73))
* **desktop:** mute the microphone from the live-session rail ([fb21fe3](https://github.com/csdev19/invisible-assistant/commit/fb21fe3ec0f46422781920ae2d38af57f8342812))
* **desktop:** refuse plan selection while billing is closed (packages/domain, 57aa4193) ([e9d054a](https://github.com/csdev19/invisible-assistant/commit/e9d054a725f4b83f07f76bacecb49f3ec388fd6c))
* **desktop:** seat the mute toggle in the ME meter row, as the design does ([fe7eca4](https://github.com/csdev19/invisible-assistant/commit/fe7eca4e08d29475bbc0fa6b44425fdb4498c264))


### Bug Fixes

* **desktop:** cancel drags while hidden from screen share ([00b1d53](https://github.com/csdev19/invisible-assistant/commit/00b1d53974ca1fdee0ebe5febfdc7e461aa6295d))
* **desktop:** default cursor and locked edges while hidden from screen share ([2dbe537](https://github.com/csdev19/invisible-assistant/commit/2dbe537d1f71af7077edc7f5c37e471a8174ac16))
* **desktop:** default cursor and locked edges while hidden from screen share ([7487b6f](https://github.com/csdev19/invisible-assistant/commit/7487b6ff2f61c63f557958fe83e440c7da9d4a74)), closes [#279](https://github.com/csdev19/invisible-assistant/issues/279)
* **desktop:** raise overlay ghost glass opacity to 0.85 ([98b9832](https://github.com/csdev19/invisible-assistant/commit/98b9832846140b3a15ec4a1641d18613130aff08))
* **desktop:** raise overlay ghost glass opacity to 0.85 ([2433224](https://github.com/csdev19/invisible-assistant/commit/243322481d1084b0ad3d20112a60890901ae9cc8))
* **desktop:** set the capture-hidden attribute when the status arrives ([5117145](https://github.com/csdev19/invisible-assistant/commit/51171454fd11a8ee5afebaf5273a44caa4ca2870))
* **desktop:** take the tray icon off the menu bar for the whole session ([c34d2ca](https://github.com/csdev19/invisible-assistant/commit/c34d2ca6cf30d809a35915ff933453e274f381cd))
* **desktop:** take the tray icon off the menu bar for the whole session ([cdf1f42](https://github.com/csdev19/invisible-assistant/commit/cdf1f42f1a0ab9536352651a095b94164b91114e))

## [0.3.2](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.3.1...desktop-v0.3.2) (2026-10-23)


### Bug Fixes

* **desktop:** give the DMG install window the Yui design ([77a6a25](https://github.com/csdev19/invisible-assistant/commit/77a6a2569322d5c8c110b89dc24113c175f67d14))
* **desktop:** give the DMG install window the Yui design ([28e7ebd](https://github.com/csdev19/invisible-assistant/commit/28e7ebd449424fa0583c79e1e584fc53254fbbfb))
* **desktop:** the dead-child transcription test no longer races its restart backoff ([f7c06c3](https://github.com/csdev19/invisible-assistant/commit/f7c06c31f7c661655a980a025485439284594aa5))
* **desktop:** the dead-child transcription test no longer races its restart backoff ([a1e9507](https://github.com/csdev19/invisible-assistant/commit/a1e95075714f3f229cc6c74cd298a4224f91fd1d))
* **desktop:** use the Yui artwork for the app, Dock and menu-bar icons ([d2df22a](https://github.com/csdev19/invisible-assistant/commit/d2df22a714d04f5b580db13792888a9015188e26))
* **desktop:** use the Yui artwork for the app, Dock and menu-bar icons ([6f91ef1](https://github.com/csdev19/invisible-assistant/commit/6f91ef140d00cc273dd45fbf6ae58d8821b58714))

## [0.3.1](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.3.0...desktop-v0.3.1) (2026-10-22)


### Bug Fixes

* **desktop:** raise electron-builder to 26.16.1+ so CI signing unlocks its keychain ([1e126a3](https://github.com/csdev19/invisible-assistant/commit/1e126a3869b2412b341c5d20a7dc24382e9ecbe2))
* **desktop:** raise electron-builder to 26.16.1+ so CI signing unlocks its keychain ([94102a6](https://github.com/csdev19/invisible-assistant/commit/94102a6abdd167ae64d478d5b2d618f64a6d75aa))

## [0.3.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.2.0...desktop-v0.3.0) (2026-10-22)


### Features

* **desktop:** answering tiers, vendors and models; BYOK available, Cloud coming soon ([a51c668](https://github.com/csdev19/invisible-assistant/commit/a51c6688a93dbe3cdb66e60e9bdac184e8fd1461))
* **desktop:** answers run locally until the hosted cloud model ships ([1d2eb8a](https://github.com/csdev19/invisible-assistant/commit/1d2eb8a022eb8711f6b2803cc266412b2f2369ae))
* **desktop:** answers run locally until the hosted cloud model ships ([f9542c5](https://github.com/csdev19/invisible-assistant/commit/f9542c522dc2d771e736e1423093ea2d18d51c6f))
* **desktop:** AppSettings.answers replaces reasoningMode; main enforces the answering tree ([180120d](https://github.com/csdev19/invisible-assistant/commit/180120dfe987478defa243f6ab2f60a6fb50931a))
* **desktop:** effort per request kind comes from the answering registry; Explain runs at high ([708af06](https://github.com/csdev19/invisible-assistant/commit/708af0606a38b8242e265ec7c5cf57eed5ee3b99))
* **desktop:** in-DOM Select behind the native select's API ([2500b86](https://github.com/csdev19/invisible-assistant/commit/2500b86f37dd20464fe1b20359e3473f93065ccd))
* **desktop:** main window takes the rail's exact ghost-glass tint while hidden ([75416cf](https://github.com/csdev19/invisible-assistant/commit/75416cf87181facef91eadef211f4a65aa24e29d))
* **desktop:** main window wears the OS glass material while hidden from screen share ([89568b3](https://github.com/csdev19/invisible-assistant/commit/89568b34063c7040ae5a693ea491b420c54fcabd))
* **desktop:** make "Visible in screen share" an official mode with an always-on indicator ([b9dc1cf](https://github.com/csdev19/invisible-assistant/commit/b9dc1cfdf17ccd5452d961a5a7791781705315bd))
* **desktop:** make "Visible in screen share" an official mode with an always-on indicator ([16a63f5](https://github.com/csdev19/invisible-assistant/commit/16a63f5206a76c1d7e9b3de09bdba19da86c6e55))
* **desktop:** move Shortcuts out of the main sidebar into Settings ([8795025](https://github.com/csdev19/invisible-assistant/commit/8795025bcb0612f971e4c1d0e26c17bbb110d873))
* **desktop:** name the current answer model in the panel composer ([f91865a](https://github.com/csdev19/invisible-assistant/commit/f91865a5db6113193422426a2b6108b62277bee9))
* **desktop:** onboarding and Home read the answering tree; BYOK selectable on a first run ([e322e96](https://github.com/csdev19/invisible-assistant/commit/e322e96c816df6240a3dfb35d881b32566860412))
* **desktop:** redesign Settings into seven sections ([d2748d6](https://github.com/csdev19/invisible-assistant/commit/d2748d6d6128365e168b32343ef8093b4cf655f8))
* **desktop:** redesign the Account settings section ([6187976](https://github.com/csdev19/invisible-assistant/commit/61879768f190ee08a7775ef09a28a2ae2ffa1cb6))
* **desktop:** redesign the Answers settings section ([87a2bce](https://github.com/csdev19/invisible-assistant/commit/87a2bce37c7fbac737b8d2a1f58b8d3c41032252))
* **desktop:** redesign the Audio and screen settings section ([ccc6ecc](https://github.com/csdev19/invisible-assistant/commit/ccc6ecc1dbe41a7743e5feb32460b9accc860fbc))
* **desktop:** redesign the General settings section ([e483bdb](https://github.com/csdev19/invisible-assistant/commit/e483bdb4ef07d7febb6ae33917d7fb70b1a61bb5))
* **desktop:** redesign the Shortcuts settings section ([4e66a59](https://github.com/csdev19/invisible-assistant/commit/4e66a592bfc8691ea44251cf814d93da7029628d))
* **desktop:** redesign the Transcription settings section ([56233f1](https://github.com/csdev19/invisible-assistant/commit/56233f1440ab806730d858cb58a834c680f1f734))
* **desktop:** restyle the Privacy and data settings section ([d4b6cb0](https://github.com/csdev19/invisible-assistant/commit/d4b6cb0b0c53615a861a0d290e88f5cea2f9678f))
* **desktop:** Settings › Answers draws Cloud, This Mac and Own key from the answering tree ([94b26dd](https://github.com/csdev19/invisible-assistant/commit/94b26ddeca9c32ee3aa0a698cf3d39afe7c2258b))
* **desktop:** show which reasoning model answers, and which one will ([ceb8f48](https://github.com/csdev19/invisible-assistant/commit/ceb8f483f160e00ecfff5ae791622f80f1e7f335))
* **desktop:** show which reasoning model answers, and which one will ([f395f53](https://github.com/csdev19/invisible-assistant/commit/f395f537b847eb1cf6a69d658d68d5228438cd75))
* **desktop:** status-only share indicators, ghost/solid materials, visible-start confirm ([8cd67ea](https://github.com/csdev19/invisible-assistant/commit/8cd67eaf896c6fa60d4ddc5ad606bf36e721ba8a))
* **desktop:** VITE_YUI_CLOUD_ANSWERS=on re-enables cloud answers in dev only ([9fd0361](https://github.com/csdev19/invisible-assistant/commit/9fd0361faa6ffd5fe32d6a9ec978a77e5d192050))
* **domain:** AnswerPreferences.localModelId; session:start records rebuilt answers ([0bb708b](https://github.com/csdev19/invisible-assistant/commit/0bb708bc30c006a3d22ea89f223623a603bf2591))
* **home:** a top bar across the content column, and "This call uses" tiles in Home's footer ([d18ea25](https://github.com/csdev19/invisible-assistant/commit/d18ea250cb0159a7a589042097648a830ce89c29))
* **home:** a top bar across the content column, and "This call uses" tiles in Home's footer ([6a2988a](https://github.com/csdev19/invisible-assistant/commit/6a2988a3d4b569af971e2086d78d4fcb3154a0e3))
* **home:** greet the signed-in person, give profiles an icon, and tighten the footer tiles ([892a303](https://github.com/csdev19/invisible-assistant/commit/892a3037b8aa89bbc90ea9bb40238d9d3e80eacd))
* **home:** greeting, profile icons and tighter footer tiles (Home v2) ([fc1b529](https://github.com/csdev19/invisible-assistant/commit/fc1b529baa184b009ae7c8495e3e233e89713450))
* **overlay-core:** bridge an AnswerSelection to ReasoningMode; desktop reads the answering registry ([a586589](https://github.com/csdev19/invisible-assistant/commit/a586589859f086099c5e3969793943497025592c))


### Bug Fixes

* **answering:** a disabled tier is not drawn; Home reads the tree's effective choice; drop the dead Home setters ([dc3b3ae](https://github.com/csdev19/invisible-assistant/commit/dc3b3ae6898852bdf742a605136e8ea6ea5bcc37))
* **answering:** a legacy file keeps a local recap; a stale recap model is corrected, not dropped ([71b7628](https://github.com/csdev19/invisible-assistant/commit/71b7628216d5995b34bba976117d7d63cd0f2ec6))
* **answering:** a migrated or chosen recap is kept even when it equals the main selection ([355d960](https://github.com/csdev19/invisible-assistant/commit/355d96078f7fb835eb0b2f3bf24e3cdc89e03cb6))
* **credentials:** scrub key fragments from vendor error text before it is stored or shown ([556616c](https://github.com/csdev19/invisible-assistant/commit/556616c909ebb6983e2fe726a5cfb2cc3e444811))
* **desktop:** a repeated sign-in code no longer signs the app out ([d8ca7d0](https://github.com/csdev19/invisible-assistant/commit/d8ca7d0a5fa301e541f68a07682d328d1d1ecc32))
* **desktop:** a repeated sign-in code no longer signs the app out ([ff12e8f](https://github.com/csdev19/invisible-assistant/commit/ff12e8fb048b12da8f8f61abe3bda762fbdd4642))
* **desktop:** icon-only dock button in the panel header ([46246de](https://github.com/csdev19/invisible-assistant/commit/46246def7c5b8b9ad794e0457b265a94a6be7c61))
* **desktop:** judge a failed code by the state when it arrived ([f28041b](https://github.com/csdev19/invisible-assistant/commit/f28041b59ab3d2f17400f6d8c8ecea51f30d9aa9))
* **desktop:** keep the main window's blur under lighter tints; drop every violet edge ([39d73d3](https://github.com/csdev19/invisible-assistant/commit/39d73d35e5fcdf1f5242883557e74bcfb8077078))
* **desktop:** make the panel's dock button icon-only, with no native tooltip ([225a71a](https://github.com/csdev19/invisible-assistant/commit/225a71a0ea7f12ba7c6da0f1a4d9f793e341ee0a))
* **desktop:** remove native tooltips, which leak into screen share ([dc3909e](https://github.com/csdev19/invisible-assistant/commit/dc3909e5e976c98f9ee7a19cb623194ffb7f5151))
* **desktop:** remove native tooltips, which leak into screen share ([cc5612f](https://github.com/csdev19/invisible-assistant/commit/cc5612f0c0e696c6b7b2b186a5184d077412c7f1))
* **desktop:** reset:onboarding writes settings.json through a temp file and a rename ([5e5a8aa](https://github.com/csdev19/invisible-assistant/commit/5e5a8aa3dab2e129fbd965f7fffdf94819a2ce60))
* **desktop:** see-through main window without blur; visible strip matches the design ([18eb754](https://github.com/csdev19/invisible-assistant/commit/18eb75407348a488b32927d121def6e71254da51))
* **desktop:** show no answer model until the session's profile has loaded ([e271a11](https://github.com/csdev19/invisible-assistant/commit/e271a113b11f5e1e5d8cfcdc45c707273f639995))
* **digest:** record the confidential mark on the session; a legacy record digests on this Mac ([9b3d8f1](https://github.com/csdev19/invisible-assistant/commit/9b3d8f104f8ba5e4cc56cf948b0cbc13bde9f245))
* **select:** a list placed above its trigger no longer keeps the stylesheet's top: 0 ([4a5858b](https://github.com/csdev19/invisible-assistant/commit/4a5858b8b313ee4dbccb254d4371af72a25b6b43))
* **select:** a list placed above its trigger no longer sticks to the window's top edge ([529b418](https://github.com/csdev19/invisible-assistant/commit/529b418345d84a311087a9e576dd5866ee272d12))
* **share-chip:** the main window's share chip sits beside the traffic lights, off the scrolling page ([91253b5](https://github.com/csdev19/invisible-assistant/commit/91253b570d29605088116e7f49922f8c041fd633))

## [0.2.0](https://github.com/csdev19/invisible-assistant/compare/desktop-v0.1.0...desktop-v0.2.0) (2026-10-20)


### Features

* **desktop:** auto-update from R2, reusing Kaipu's updater ([ccb5f1e](https://github.com/csdev19/invisible-assistant/commit/ccb5f1eef00d8ec19768b1700a7e54e9d03a7717))
* **desktop:** auto-update from R2, reusing Kaipu's updater ([c9fbcab](https://github.com/csdev19/invisible-assistant/commit/c9fbcab970cbcddfb575785f278951e9c092ec74))
* **desktop:** sign in first, then onboarding ([669ace1](https://github.com/csdev19/invisible-assistant/commit/669ace1c52181b4aa1bf24b0b34402f70285fb1e))
* **desktop:** sign in first, then onboarding ([43c4bf3](https://github.com/csdev19/invisible-assistant/commit/43c4bf3099d12c20380f82a4583566b53bc3e16a))
* **desktop:** sign in through the browser with the real account adapter ([f1b179a](https://github.com/csdev19/invisible-assistant/commit/f1b179aa46f89f0cd79d9130a8aebabaea537553))
* **desktop:** sign in through the browser with the real account adapter ([e61d38b](https://github.com/csdev19/invisible-assistant/commit/e61d38b49e50884047eb39a1aa9d38f443c25b58))
* **desktop:** suggest the local model from the Mac's memory ([70abc1a](https://github.com/csdev19/invisible-assistant/commit/70abc1a42629b1cf7b95680b6428fbb64596146c))
* **desktop:** suggest the local model from the Mac's memory ([c9d06c2](https://github.com/csdev19/invisible-assistant/commit/c9d06c26914443484fb2242799a89044297185c6))
