/**
 * Production decoder: mediabunny demuxes the part's `.mka` through a
 * `CustomSource` whose reads are `ReplayAudioSource.read` range reads (the
 * file is never loaded whole), and decodes each Opus track with WebCodecs
 * through an `AudioBufferSink`.
 *
 * Not verified live: jsdom has no WebCodecs, so this file runs only in the
 * Electron renderer. The engine and export tests use a fake decoder.
 */

import {
  AudioBufferSink,
  CustomSource,
  EncodedPacketSink,
  Input,
  MATROSKA,
  WEBM,
  type InputAudioTrack,
} from "mediabunny";
import type { ReplayAudioSource } from "@shared/types/call-audio";
import {
  coalesceBlocks,
  type PcmChunk,
  type ReplayDecoder,
  type ReplayTrackDecoder,
} from "./decoder";
import { BLOCK_MS } from "./scheduler";

/** Demuxer byte cache; small on purpose, reads are local IPC. */
const MAX_CACHE_BYTES = 4 * 1024 * 1024;

export async function openMediabunnyDecoder(source: ReplayAudioSource): Promise<ReplayDecoder> {
  const input = new Input({
    formats: [MATROSKA, WEBM],
    source: new CustomSource({
      getSize: () => source.size(),
      // mediabunny passes an exclusive end.
      read: (start, end) => source.read(start, end - start),
      maxCacheSize: MAX_CACHE_BYTES,
      prefetchProfile: "fileSystem",
    }),
  });
  try {
    const audioTracks = await input.getAudioTracks();
    if (audioTracks.length === 0) throw new Error("The audio file has no audio tracks.");
    for (const track of audioTracks) {
      if (!(await track.canDecode())) {
        throw new Error(
          `This computer cannot decode the call audio (${(await track.getCodec()) ?? "unknown codec"}).`,
        );
      }
    }
    const durationMs = (await input.computeDuration(audioTracks)) * 1000;
    return {
      durationMs,
      tracks: audioTracks.map(trackDecoder),
      dispose: () => input.dispose(),
    };
  } catch (error) {
    input.dispose();
    throw error;
  }
}

function trackDecoder(track: InputAudioTrack): ReplayTrackDecoder {
  const packets = new EncodedPacketSink(track);
  const buffers = new AudioBufferSink(track);
  return {
    async keyframeAtOrBeforeMs(ms) {
      const packet = await packets.getKeyPacket(ms / 1000);
      return packet ? Math.max(0, packet.timestamp * 1000) : 0;
    },
    blocks(startMs) {
      return coalesceBlocks(pcmChunks(buffers, startMs), BLOCK_MS);
    },
  };
}

async function* pcmChunks(
  sink: AudioBufferSink,
  startMs: number,
): AsyncGenerator<PcmChunk, void, undefined> {
  for await (const wrapped of sink.buffers(startMs / 1000)) {
    yield {
      timestampMs: wrapped.timestamp * 1000,
      sampleRate: wrapped.buffer.sampleRate,
      // Tracks are mono; channel 0 is the voice.
      samples: wrapped.buffer.getChannelData(0),
    };
  }
}
