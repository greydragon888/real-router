import { afterEach, describe, it, expect, vi } from "vitest";

import { RxObservable, debounceTime } from "@real-router/rx";

describe("debounceTime()", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should not emit on complete when no value was ever received (hasValue starts false)", () => {
    const next = vi.fn();
    const source = new RxObservable<number>((observer) => {
      observer.complete?.();

      return;
    });

    source.pipe(debounceTime(100)).subscribe({ next, complete: () => {} });

    // hasValue defaults to false → a complete() with no prior next() must flush
    // nothing. A `hasValue = true` init would emit the (undefined) latestValue.
    expect(next).not.toHaveBeenCalled();
  });

  it("should clear the pending timer and unsubscribe the source on teardown", () => {
    const teardown = vi.fn();
    const source = new RxObservable<number>((observer) => {
      observer.next?.(1); // arms a pending debounce timer

      return teardown;
    });

    const sub = source.pipe(debounceTime(100)).subscribe({ next: () => {} });

    sub.unsubscribe();

    // The teardown must release the source subscription; an emptied teardown
    // block leaves it (and the timer) dangling.
    expect(teardown).toHaveBeenCalledTimes(1);
  });

  it("should debounce rapid emissions and emit only the last value", async () => {
    const values: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      observer.next?.(3);
      setTimeout(() => observer.complete?.(), 100);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
    });

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(values).toStrictEqual([3]);
  });

  it("should emit multiple values if they are spaced apart", async () => {
    vi.useFakeTimers();

    const values: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      setTimeout(() => observer.next?.(2), 100);
      setTimeout(() => observer.next?.(3), 200);
      setTimeout(() => observer.complete?.(), 300);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
    });

    await vi.advanceTimersByTimeAsync(400);

    expect(values).toStrictEqual([1, 2, 3]);
  });

  it("should work with duration 0 (still async via setTimeout)", async () => {
    vi.useFakeTimers();

    const values: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      observer.next?.(3);
      setTimeout(() => observer.complete?.(), 50);

      return;
    });

    source.pipe(debounceTime(0)).subscribe({
      next: (value) => values.push(value),
    });

    await vi.advanceTimersByTimeAsync(100);

    expect(values).toStrictEqual([3]);
  });

  it("should clear timeout on unsubscribe", async () => {
    const values: number[] = [];
    let emitFn: ((value: number) => void) | undefined;

    const source = new RxObservable<number>((observer) => {
      emitFn = (value) => observer.next?.(value);

      return;
    });

    const subscription = source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
    });

    emitFn?.(1);
    emitFn?.(2);

    subscription.unsubscribe();

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(values).toStrictEqual([]);
  });

  it("should clear timeout on error", async () => {
    vi.useFakeTimers();

    const values: number[] = [];
    const errors: unknown[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      setTimeout(() => observer.error?.(new Error("test error")), 30);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
      error: (error) => errors.push(error),
    });

    await vi.advanceTimersByTimeAsync(100);

    expect(values).toStrictEqual([]);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("test error");
  });

  it("should flush pending value on complete", async () => {
    vi.useFakeTimers();

    const values: number[] = [];
    const completeCalls: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      setTimeout(() => observer.complete?.(), 30);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
      complete: () => completeCalls.push(1),
    });

    await vi.advanceTimersByTimeAsync(100);

    expect(values).toStrictEqual([2]);
    expect(completeCalls).toStrictEqual([1]);
  });

  it("should propagate error from source", async () => {
    vi.useFakeTimers();

    const errors: unknown[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      setTimeout(() => observer.error?.(new Error("source error")), 20);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      error: (error) => errors.push(error),
    });

    await vi.advanceTimersByTimeAsync(100);

    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe("source error");
  });

  it("should handle multiple rapid subscriptions", async () => {
    const values1: number[] = [];
    const values2: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      observer.next?.(3);
      setTimeout(() => observer.complete?.(), 100);

      return;
    });

    const debounced = source.pipe(debounceTime(50));

    debounced.subscribe({
      next: (value) => values1.push(value),
    });

    debounced.subscribe({
      next: (value) => values2.push(value),
    });

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(values1).toStrictEqual([3]);
    expect(values2).toStrictEqual([3]);
  });

  it("should emit last value before complete", async () => {
    const values: number[] = [];
    const completeCalls: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      observer.next?.(3);
      setTimeout(() => observer.complete?.(), 100);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
      complete: () => completeCalls.push(1),
    });

    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(values).toStrictEqual([3]);
    expect(completeCalls).toStrictEqual([1]);
  });

  it("should handle synchronous source", async () => {
    const values: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      observer.next?.(3);
      observer.complete?.();

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
    });

    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(values).toStrictEqual([3]);
  });

  it("should NOT flush if no pending value on complete", async () => {
    const values: number[] = [];
    const completeCalls: number[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      setTimeout(() => {
        observer.complete?.();
      }, 100);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => values.push(value),
      complete: () => completeCalls.push(1),
    });

    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(values).toStrictEqual([1]);
    expect(completeCalls).toStrictEqual([1]);
  });

  it("should flush then complete in correct order", async () => {
    vi.useFakeTimers();

    const events: string[] = [];

    const source = new RxObservable<number>((observer) => {
      observer.next?.(1);
      observer.next?.(2);
      setTimeout(() => observer.complete?.(), 30);

      return;
    });

    source.pipe(debounceTime(50)).subscribe({
      next: (value) => events.push(`next:${value}`),
      complete: () => events.push("complete"),
    });

    await vi.advanceTimersByTimeAsync(100);

    expect(events).toStrictEqual(["next:2", "complete"]);
  });

  it("should not emit if hasValue is false when timeout fires", async () => {
    const values: number[] = [];
    let emitFn: ((value: number) => void) | undefined;

    const source = new RxObservable<number>((observer) => {
      emitFn = (value) => observer.next?.(value);

      return;
    });

    source.pipe(debounceTime(30)).subscribe({
      next: (value) => values.push(value),
    });

    emitFn?.(1);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(values).toStrictEqual([1]);

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(values).toStrictEqual([1]);
  });

  describe("edge cases", () => {
    it("should handle error without prior emit (no pending timer)", async () => {
      const errors: unknown[] = [];

      const source = new RxObservable<number>((observer) => {
        // Error immediately without any next() calls
        observer.error?.(new Error("immediate error"));

        return;
      });

      source.pipe(debounceTime(50)).subscribe({
        error: (error) => errors.push(error),
      });

      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(errors).toHaveLength(1);
      expect((errors[0] as Error).message).toBe("immediate error");
    });

    it("should handle unsubscribe without prior emit (no pending timer)", async () => {
      const values: number[] = [];

      const source = new RxObservable<number>(() => {
        // Don't emit anything
        return;
      });

      const subscription = source.pipe(debounceTime(50)).subscribe({
        next: (value) => values.push(value),
      });

      // Unsubscribe immediately without any emissions
      subscription.unsubscribe();

      await new Promise((resolve) => setTimeout(resolve, 100));

      expect(values).toStrictEqual([]);
    });
  });

  describe("validation", () => {
    it("should throw RangeError on negative duration", () => {
      expect(() => {
        debounceTime(-100);
      }).toThrow(
        new RangeError(
          "debounceTime: duration must be a non-negative finite number, got -100",
        ),
      );
    });

    it("should throw RangeError on NaN duration", () => {
      expect(() => {
        debounceTime(Number.NaN);
      }).toThrow(
        new RangeError(
          "debounceTime: duration must be a non-negative finite number, got NaN",
        ),
      );
    });

    it("should throw RangeError on Infinity duration", () => {
      expect(() => {
        debounceTime(Number.POSITIVE_INFINITY);
      }).toThrow(
        new RangeError(
          "debounceTime: duration must be a non-negative finite number, got Infinity",
        ),
      );
    });

    it("should accept zero duration", () => {
      expect(() => {
        debounceTime(0);
      }).not.toThrow();
    });

    it("should accept positive finite duration", () => {
      expect(() => {
        debounceTime(100);
      }).not.toThrow();
    });
  });
});
