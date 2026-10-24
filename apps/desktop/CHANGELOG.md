# Changelog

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
