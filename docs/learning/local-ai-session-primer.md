# Local models in a live session — learning guide

> Learning note. This is not yet an approved design or implementation plan.

## Two models, two jobs

```text
live audio → transcription → text → reasoning → answer
              (Whisper)            (Qwen or cloud)
```

| Control            | Job                                                      | When it runs                                          |
| ------------------ | -------------------------------------------------------- | ----------------------------------------------------- |
| **Transcription**  | Turns speech into text.                                  | For every completed speech segment.                   |
| **Language model** | Reads the question and context, then produces an answer. | On **Ask**, or when making an end-of-session summary. |

These are not alternatives. Whisper does not solve a code problem; it makes the
spoken conversation readable. A language model is not the right component for
continuously listening to audio.

## What happens in a meeting

```text
microphone ────────> numeric audio ─┐
                                    ├─> voice detector ─> local Whisper ─> ME
system audio ──────> numeric audio ─┘                                  └> THEM

session text + profile notes + question + optional screenshot
                                  │
                       local model or cloud model
                                  │
                               answer
```

The two audio channels remain separate. Therefore `ME` (microphone) and `THEM`
(system audio) do not require a model to guess who spoke.

## Why `whisper-server`

It is a local program that keeps Whisper loaded once and receives many audio
segments. Without it, a command-line tool would repeatedly start, load a large
model, transcribe a few seconds, and close. That is too slow for a live meeting.

“Server” does not mean Internet. It listens only on the Mac itself
(`127.0.0.1`). Whisper.cpp uses C++ because it can use Apple Silicon, Metal,
and Core ML for the heavy mathematical work. Electron/TypeScript remains in
charge of interface and coordination.

## Model, executable, and download host

| Piece            | What it is                      | Example                   | Appropriate source                                  |
| ---------------- | ------------------------------- | ------------------------- | --------------------------------------------------- |
| Model            | Learned weights.                | `ggml-large-v3-turbo.bin` | Hugging Face, in a compatible format.               |
| Executable       | Program that loads the weights. | `whisper-server`          | Our installer or signed releases.                   |
| Hosting platform | A place that stores files.      | Hugging Face / GitHub     | Does not decide authorship or where inference runs. |

Whisper originates with OpenAI. Whisper.cpp needs the GGML conversion, such as
[`ggerganov/whisper.cpp` on Hugging Face](https://huggingface.co/ggerganov/whisper.cpp/tree/main), rather than an incompatible PyTorch checkpoint.

## Memory: the deliberate trade-off

Keeping the server alive gives responsive transcription, but its model stays in
memory. In the shared snapshot, the Mac has 24 GB physical memory, 21.07 GB
already used, and 8.01 GB of swap. Starting both Whisper and Qwen can cause
compression, more swap, and pauses even if the memory-pressure graph is green.
The associated simulation is an estimate, not a measurement.

| Choice                               | Benefit                               | Cost                                             |
| ------------------------------------ | ------------------------------------- | ------------------------------------------------ |
| Persistent server                    | Fast transcription.                   | Memory throughout the session.                   |
| Load each segment                    | Lower sustained memory.               | Too much latency for live use.                   |
| Local Whisper + cloud language model | Private audio and lower local memory. | Internet and approved context leave the device.  |
| Local Whisper + local Qwen           | Privacy and offline operation.        | More memory and capability limited by the model. |

## Laptop, Mac mini, and cloud

| Where it runs                 | Benefits                                    | Limits                                                 | Best fit                             |
| ----------------------------- | ------------------------------------------- | ------------------------------------------------------ | ------------------------------------ |
| MacBook                       | Privacy and low latency.                    | Uses battery, RAM, and compute.                        | Transcription and private questions. |
| Mac mini on the local network | Frees the laptop and can run larger models. | Network, availability, authentication, and encryption. | Stable desk setup; future option.    |
| Self-hosted cloud server      | Scales and centralizes operations.          | Ongoing cost, security, and maintenance.               | A multi-user product.                |
| AI cloud provider             | Higher capability, vision, and search.      | Internet, per-use cost, and sent data.                 | Complex or current questions.        |

A Mac mini is a private network server, not a magic solution. It still needs
authentication, encryption, an offline fallback, and consent before it receives
content. It is a good future option, not an initial dependency.

## Choosing the model that answers

A local 4B Qwen can solve a bounded task such as “Stock Buy Sell,” especially
with a clear instruction. It should not be presented as a guaranteed equivalent
to a frontier cloud model for large repositories, difficult debugging, ambiguous
requirements, or complex screenshots.

| Visible mode         | Promise                                                      | Good for                                  |
| -------------------- | ------------------------------------------------------------ | ----------------------------------------- |
| **Private — local**  | Chosen context stays on this Mac; it may make more mistakes. | Confidential notes and focused questions. |
| **Powerful — cloud** | Approved context goes to the configured provider.            | Difficult code and demanding screenshots. |
| **Search — cloud**   | It can also use current web search.                          | Changing facts and documentation.         |

A local model can search the Internet only when the app explicitly gives it a
search tool. It does not automatically know the user’s files either: the app
must select and provide relevant excerpts under a clear permission policy.

## Languages

Correction to the earlier shorthand: multilingual support itself does not imply
materially more memory than an English-only model of the same size. Compare
specific variants and architectures, not language counts. Knowing the language
lets us supply it explicitly; it does not unload the other languages from the
weights. Product setup and the benchmark-dependent candidate catalog are recorded
in [the guided setup roadmap](../specs/2026-09-04-guided-transcription-setup-roadmap.md).

| Whisper model   | Benefit                                             | Limit                                                                            |
| --------------- | --------------------------------------------------- | -------------------------------------------------------------------------------- |
| English (`.en`) | May be more efficient for English.                  | Wrong default for mixed-language meetings.                                       |
| Multilingual    | Supports several languages with one set of weights. | Language switching needs evaluation; resource use depends on the specific model. |

The safe initial choice is multilingual. Later, a user can choose English-only
when reducing resource use matters and the meeting will not change languages.
Whisper normally transcribes the language it hears; translation is separate.

## Terms and abbreviations

- **AI** — artificial intelligence.
- **ASR** — _Automatic Speech Recognition_: speech-to-text.
- **LLM** — _Large Language Model_: a model that processes and generates text.
- **CPU** — _Central Processing Unit_: the general-purpose processor.
- **GPU** — _Graphics Processing Unit_: a processor suited to parallel work.
- **PCM** — _Pulse-Code Modulation_: numeric representation of raw audio.
- **VAD** — _Voice Activity Detection_: detects speech versus silence.
- **HTTP** — protocol used for the app to talk to the local process.
- **API** — interface through which one program uses another.
- **GGML** — format and library used by whisper.cpp.
- **GGUF** — model format commonly used by llama.cpp.
- **Q4** — roughly 4-bit quantization: lower memory use, possible quality loss.
- **SHA-256** — cryptographic file-integrity fingerprint.
- **RAM** — fast working memory.
- **Core ML** — Apple platform for running models.
- **MLX** — Apple machine-learning framework for Apple Silicon.

## Sources

- [whisper.cpp model documentation](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md)
- [Qwen 3 4B in GGUF format](https://huggingface.co/Qwen/Qwen3-4B-GGUF)
- [Homebrew whisper-cpp formula](https://github.com/Homebrew/homebrew-core/blob/main/Formula/w/whisper-cpp.rb)
