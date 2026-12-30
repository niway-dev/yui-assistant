import { defineConfig } from "tsdown";

export default defineConfig({
  entry: {
    "event-log": "src/event-log.ts",
    "session-context": "src/session-context.ts",
    "thread-view": "src/thread-view.ts",
    "audio-math": "src/audio-math.ts",
    wav: "src/wav.ts",
    vad: "src/vad.ts",
    "level-meter": "src/level-meter.ts",
    "echo-filter": "src/echo-filter.ts",
    "transcript-filter": "src/transcript-filter.ts",
    frontmatter: "src/frontmatter.ts",
    checklist: "src/checklist.ts",
    "atomic-file": "src/atomic-file.ts",
    "base-instructions": "src/base-instructions.ts",
    profile: "src/profile.ts",
    bootstrap: "src/bootstrap.ts",
    payload: "src/payload.ts",
    "screenshot-ref": "src/screenshot-ref.ts",
    testing: "src/testing/index.ts",
    "provider-port": "src/provider-port.ts",
    "stream-deadlines": "src/stream-deadlines.ts",
    "confidential-policy": "src/confidential-policy.ts",
    "answering-bridge": "src/answering-bridge.ts",
    "reasoning-selection": "src/reasoning-selection.ts",
    "reasoning-session": "src/reasoning-session.ts",
    "profile-notes-tool": "src/profile-notes-tool.ts",
    "session-store": "src/session-store.ts",
    "session-kind": "src/session-kind.ts",
    scripts: "src/scripts.ts",
    meetings: "src/meetings.ts",
    "transcript-md": "src/transcript-md.ts",
    digest: "src/digest.ts",
    "call-recap": "src/call-recap.ts",
    "call-recap-store": "src/call-recap-store.ts",
    "call-recap-run": "src/call-recap-run.ts",
    "transcription-port": "src/transcription-port.ts",
    "speech-from-transcription": "src/speech-from-transcription.ts",
    wer: "src/wer.ts",
    "free-sessions": "src/free-sessions.ts",
    speakers: "src/speakers.ts",
    "speaker-embedding-port": "src/speaker-embedding-port.ts",
    "kaldi-fbank": "src/kaldi-fbank.ts",
    "speaker-clusterer": "src/speaker-clusterer.ts",
    "diarization-align": "src/diarization-align.ts",
  },

  // NOTE: exports are managed by hand in package.json (not `exports: devExports`)
  // because bench/ needs its own tsconfig include without becoming a publish
  // entry point — see packages/domain/tsdown.config.ts for the devExports
  // alternative used where that isn't a concern.
  format: ["esm"],

  outDir: "dist",
  clean: true,
  sourcemap: true,

  dts: true,

  external: [],

  target: "es2022",

  treeshake: true,
  minify: false,
});
