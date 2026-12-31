# Third-party notices

Yui Invisible Assistant includes, downloads or runs the third-party software and models listed
below. This file ships inside the app (Settings, then Licenses) and sits in the repository root.
Full license texts that must travel with the software are in [`licenses/`](licenses/).

How each fact was checked is marked on every entry: **verified** means read from the pinned
source, the installed package or a packaged build on the maintainer's machine; **not verified**
means stated from upstream's published terms but not re-read against the pinned artifact.

## Speech recognition model

### NVIDIA Parakeet TDT 0.6B v3 (downloaded, not bundled)

- Credit shown in the app: "Speech recognition: NVIDIA Parakeet (CC-BY-4.0)".
- Model: NVIDIA Parakeet TDT 0.6B v3, by NVIDIA. License: Creative Commons Attribution 4.0
  International (CC-BY-4.0), <https://creativecommons.org/licenses/by/4.0/>.
- Upstream: <https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3>. The model card states "Use of
  this model is governed by the CC-BY-4.0 license" and names no further attribution text
  (verified by fetching the card, 2026-10-27).
- What Yui downloads: the int8 ONNX conversion
  `csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8` at revision
  `2bda32ec70b097a55adaa07d9a7173915b43cc78` (pinned in `docs/provenance-ledger.md`). The
  conversion was made by the sherpa-onnx community; the weights stay NVIDIA's. Yui changes
  nothing in them. The files are fetched at the person's request and stored on their Mac; they
  are not part of the installer.

## Speaker diarization models (downloaded, not bundled)

Pinned in `apps/desktop/src/shared/models/diarization-catalog.json` (ADR-0096). Yui fetches both files only when the
person asks, into `<userData>/models/diarization/sherpa-diarization-v1`; they are not part of the installer.

### 3D-Speaker CAM++ speaker embedding model (downloaded, not bundled)

- Model: `3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx`, from the `speaker-recongition-models` release
  (upstream's spelling) of the sherpa-onnx project: <https://github.com/k2-fsa/sherpa-onnx>.
- License: Apache-2.0. The full text is in [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt).
- SHA-256: `53cab20ba8f2eb2f6e2d89ecc18e88ef3222169b61b4419cbc13666744a4574b`.
- Credit shown in the app: "Voice models: 3D-Speaker CAM++ (Apache-2.0) & Pyannote 3.0 (MIT)".

### Pyannote Segmentation 3.0 int8 (downloaded, not bundled)

- Model: `pyannote-segmentation-3-0.int8.onnx`, converted from Pyannote Segmentation 3.0 at revision
  `9403a6902bb58e3d5ae8c7e77c3422de279db2e0` and hosted at
  <https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0>.
- License: MIT. Copyright (c) 2022 CNRS. The MIT permission notice above applies.
- SHA-256: `d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d`.

## Bundled engines (inside the signed app, `Contents/Resources/engines/`)

These are copied in by `apps/desktop/scripts/stage-engines.sh` and shipped through
`extraResources` in `apps/desktop/electron-builder.yml`. Versions come from
`LLAMA_SERVER_VERSION` (`src/main/transcription/runtime-locator.ts`) and `SHERPA_VERSION`
(`src/main/transcription/sherpa-process.ts`). Yui runs them as separate processes.

### llama.cpp `llama-server`, release `b10865`

- License: MIT. Copyright (c) 2023-2026 The ggml authors (verified against the `b10865` tag's
  `LICENSE`, 2026-10-27).
- Upstream: <https://github.com/ggml-org/llama.cpp>
- Pinned commit: `d4389a4dd920d24c9592f1dc3badbd69be23bd09` (`docs/provenance-ledger.md`).

The MIT permission notice:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions: The above copyright notice
> and this permission notice shall be included in all copies or substantial portions of the
> Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
> INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
> PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR
> ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
> ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

### sherpa-onnx offline websocket server, `v1.13.8`

- License: Apache-2.0. The full text is in [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt).
- Upstream: <https://github.com/k2-fsa/sherpa-onnx>. Copyright is held by the sherpa-onnx
  authors.
- NOTICE file: none seen in the root listing of the `v1.13.8` tag (checked 2026-10-27 from the
  repository page, so a hidden file is not fully ruled out). If upstream has a NOTICE, its
  content must be added here.
- Binary used: built from the `v1.13.8` source with a one-line patch that binds the websocket
  server to 127.0.0.1 (`apps/desktop/scripts/patches/sherpa-onnx-v1.13.8-loopback.patch`),
  not the upstream prebuilt release.

### ONNX Runtime `libonnxruntime.dylib`

- License: MIT. Copyright (c) Microsoft Corporation. Upstream:
  <https://github.com/microsoft/onnxruntime>. The MIT permission notice above applies.
- Version: `1.28.2`. sherpa-onnx `v1.13.8`'s `cmake/onnxruntime-osx-arm64.cmake` downloads
  `onnxruntime-osx-arm64-1.28.2.zip` from `csukuangfj/onnxruntime-libs` and checks it against a
  pinned SHA-256 (verified 2026-10-27). The MIT terms are **not verified** against the exact tag.

## Fonts (bundled into the renderer by Vite)

Both packages are licensed under the SIL Open Font License 1.1. The license text, which must
accompany the fonts, is in [`licenses/OFL-1.1-Geist.txt`](licenses/OFL-1.1-Geist.txt) (verified
as the `LICENSE` file of `@fontsource-variable/geist@5.3.0`; Geist Mono's package carries the
same text with its own copyright line).

| Font       | Package                           | Version | Copyright                                                                         |
| ---------- | --------------------------------- | ------- | --------------------------------------------------------------------------------- |
| Geist      | `@fontsource-variable/geist`      | 5.3.0   | Copyright 2024 The Geist Project Authors (<https://github.com/vercel/geist-font>) |
| Geist Mono | `@fontsource-variable/geist-mono` | 5.3.0   | Copyright 2024 The Geist Project Authors (<https://github.com/vercel/geist-font>) |

Instrument Serif (also OFL-1.1) is used by the website only (`apps/web`) and is not in the
desktop app, so it is not listed here.

## Local language models (downloaded on demand, not bundled)

Listed in `apps/desktop/src/shared/models/llm-catalog.json` (revision 4). Each file is fetched
from Hugging Face when the person asks and stored on their Mac.

| Model                                | Source                                                    | License                                                         |
| ------------------------------------ | --------------------------------------------------------- | --------------------------------------------------------------- |
| Qwen3.5 2B, 4B, 9B Instruct (Q4_K_M) | `bartowski/Qwen_Qwen3.5-*-GGUF`, Alibaba Qwen models      | Apache-2.0 (per the catalog; text in `licenses/Apache-2.0.txt`) |
| Phi-3.5 Mini Instruct (Q4_K_M)       | `bartowski/Phi-3.5-mini-instruct-GGUF`, a Microsoft model | MIT (per the catalog)                                           |
| Llama 3.1 8B Instruct (Q4_K_M)       | Meta Llama 3.1                                            | Llama 3.1 Community License                                     |

The Qwen and Phi licenses come from the catalog and the provenance ledger; they were **not
re-read** from the upstream model cards for this file.

### Built with Llama

Built with Llama. Llama 3.1 is licensed under the Llama 3.1 Community License, Copyright (c)
Meta Platforms, Inc. All Rights Reserved. Use of the model is subject to Meta's Acceptable Use
Policy. Terms: <https://www.llama.com/llama3_1/license/>; policy:
<https://www.llama.com/llama3_1/use-policy/>. These URLs and the "Built with Llama" requirement
are stated from Meta's published license and are **not verified** by fetching in this change. The
catalog marks this model `"verified": false`, so the app does not offer it as a runnable choice
today; the credit appears wherever it is listed.

## Electron and Chromium

Yui is built on Electron 44.1.1 (MIT, Copyright (c) Electron contributors and GitHub Inc.). The
packaged app already carries Electron's `LICENSE.electron.txt` and Chromium's
`LICENSES.chromium.html` (which covers Chromium's third-party code, including FFmpeg) in
`Contents/Resources/`. Verified by listing the installed 0.6.2 build on the maintainer's Mac;
electron-builder adds them with no configuration here. The Electron 44.1.1 download also
contains both files at its root.

## npm dependencies that ship in the app

[`licenses/npm-dependencies.txt`](licenses/npm-dependencies.txt) lists every installed package that
reaches the app (the `dependencies` of `apps/desktop` plus the runtime libraries Vite bundles into
`out/`, with their transitive dependencies): name, version, license and source, then each
package's own license text. It is generated from the packages' `package.json` and license files;
do not edit it by hand. Regenerate it with:

```sh
bun install
bun run --cwd apps/desktop notices          # rewrite both files
bun run --cwd apps/desktop notices --check  # exit 1 when they are stale
```

Notes on specific entries:

- `mediabunny` is MPL-2.0 (file-level copyleft). Yui uses it unmodified; its source is at
  <https://github.com/Vanilagy/mediabunny>.
- `@better-auth/utils`, `@schummar/icu-type-parser`, `data-uri-to-buffer`, `lazy-val` and
  `standardwebhooks` ship no license file in the installed package. Their MIT license comes from
  the `license` field in `package.json`, so their copyright lines are not reproduced.
- DOMPurify was named as a dependency to cover, but no DOMPurify package is in the installed
  dependency closure of the desktop app, so it is not listed.
