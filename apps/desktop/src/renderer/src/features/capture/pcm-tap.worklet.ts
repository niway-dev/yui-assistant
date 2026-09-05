import { downmixToMono } from "@invisible-assistant/overlay-core/audio-math";

/**
 * Turns Web Audio's 128-sample render quanta into fixed 320-sample mono
 * frames (20 ms at 16 kHz — `DEFAULT_VAD_CONFIG.frameDurationMs`). Exported
 * for unit tests; the worklet below is the only production caller.
 */
export function createFrameAccumulator(frameSize: number, post: (frame: Float32Array) => void) {
  let buffer = new Float32Array(frameSize);
  let filled = 0;
  return {
    push(inputChannels: readonly Float32Array[]): void {
      if (inputChannels.length === 0) return;
      const mono = downmixToMono(inputChannels);
      let offset = 0;
      while (offset < mono.length) {
        const take = Math.min(frameSize - filled, mono.length - offset);
        buffer.set(mono.subarray(offset, offset + take), filled);
        filled += take;
        offset += take;
        if (filled === frameSize) {
          post(buffer);
          buffer = new Float32Array(frameSize);
          filled = 0;
        }
      }
    },
  };
}

declare const AudioWorkletProcessor: { new (): { port: MessagePort } };
declare function registerProcessor(name: string, processor: unknown): void;

if (typeof registerProcessor === "function") {
  class PcmTapProcessor extends AudioWorkletProcessor {
    private readonly accumulator = createFrameAccumulator(320, (frame) =>
      this.port.postMessage(frame, [frame.buffer]),
    );
    process(inputs: Float32Array[][]): boolean {
      const input = inputs[0];
      if (input) this.accumulator.push(input);
      return true;
    }
  }
  registerProcessor("pcm-tap", PcmTapProcessor);
}
