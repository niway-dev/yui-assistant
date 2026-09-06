import { downmixToMono } from "@invisible-assistant/overlay-core/audio-math";
import { FRAME_SAMPLES } from "./frame-size";

/**
 * Turns Web Audio's 128-sample render quanta into fixed 320-sample mono
 * frames (20 ms at 16 kHz — {@link FRAME_SAMPLES}). Exported for unit tests;
 * the worklet below is the only production caller.
 *
 * `contextTime` travels with every push and is handed to `post` with the frame
 * it completed: the engine anchors each channel's audio clock on the context
 * time of that channel's *first* frame, so the accumulator must carry it
 * rather than let the receiving side read a clock of its own after the trip
 * through the message port.
 */
export function createFrameAccumulator(
  frameSize: number,
  post: (frame: Float32Array, contextTime: number) => void,
) {
  let buffer = new Float32Array(frameSize);
  let filled = 0;
  return {
    push(inputChannels: readonly Float32Array[], contextTime: number): void {
      if (inputChannels.length === 0) return;
      const mono = downmixToMono(inputChannels);
      let offset = 0;
      while (offset < mono.length) {
        const take = Math.min(frameSize - filled, mono.length - offset);
        buffer.set(mono.subarray(offset, offset + take), filled);
        filled += take;
        offset += take;
        if (filled === frameSize) {
          post(buffer, contextTime);
          buffer = new Float32Array(frameSize);
          filled = 0;
        }
      }
    },
  };
}

declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
declare function registerProcessor(name: string, processor: unknown): void;
/**
 * `AudioWorkletGlobalScope.currentTime`: the audio context's own clock, in
 * seconds, at the start of the render quantum being processed. Declared the
 * same way as `registerProcessor` above, because TypeScript's DOM lib does not
 * model the worklet global scope.
 */
declare const currentTime: number;

if (typeof registerProcessor === "function") {
  class PcmTapProcessor extends AudioWorkletProcessor {
    private readonly accumulator = createFrameAccumulator(
      FRAME_SAMPLES,
      // The buffer is still transferred, not copied: the frame is the only
      // transferable in the message and the context time rides along with it.
      (frame, contextTime) =>
        this.port.postMessage({ samples: frame, contextTime }, [frame.buffer]),
    );
    process(inputs: Float32Array[][]): boolean {
      const input = inputs[0];
      if (input) this.accumulator.push(input, currentTime);
      return true;
    }
  }
  registerProcessor("pcm-tap", PcmTapProcessor);
}
