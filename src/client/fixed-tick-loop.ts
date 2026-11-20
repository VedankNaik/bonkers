export interface FixedTickLoopOptions {
  readonly tickRate: number;
  /** Advance the simulation by exactly one tick. */
  readonly tick: () => void;
  /** Draw a frame; alpha in [0, 1) is how far we are between the last two ticks. */
  readonly render: (alpha: number) => void;
}

// After a long stall (e.g. a background tab), cap how much time we try to catch up.
const MAX_FRAME_SECONDS = 0.25;

/**
 * Drives the sim at a fixed tick rate from requestAnimationFrame, independent of
 * the display's refresh rate, and renders with an interpolation factor.
 * Returns a function that stops the loop.
 */
export function startFixedTickLoop({ tickRate, tick, render }: FixedTickLoopOptions): () => void {
  const tickSeconds = 1 / tickRate;
  let accumulator = 0;
  let last: number | undefined;
  let frame = 0;

  const onFrame = (now: number) => {
    const elapsed = last === undefined ? 0 : (now - last) / 1000;
    last = now;
    accumulator += Math.min(elapsed, MAX_FRAME_SECONDS);
    while (accumulator >= tickSeconds) {
      tick();
      accumulator -= tickSeconds;
    }
    render(accumulator / tickSeconds);
    frame = requestAnimationFrame(onFrame);
  };

  frame = requestAnimationFrame(onFrame);
  return () => cancelAnimationFrame(frame);
}
