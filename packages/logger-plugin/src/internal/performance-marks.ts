// packages/logger-plugin/src/internal/performance-marks.ts

/**
 * Checks if Performance API is supported in the current environment.
 */
export const supportsPerformanceAPI = (): boolean => {
  return (
    typeof performance !== "undefined" &&
    typeof performance.mark === "function" &&
    typeof performance.measure === "function" &&
    typeof performance.getEntriesByName === "function"
  );
};

/**
 * An interval on the User Timing timeline and the marks inside it.
 */
export interface PerformanceSpan {
  /** Marks a moment of the interval. */
  mark: (name: string) => void;
  /** Marks the end, measures the interval and clears its entries. */
  end: (endMark: string, measureName: string) => void;
  /** Clears the marks of an interval that will not end. */
  drop: () => void;
}

/**
 * Performance tracker interface.
 */
export interface PerformanceTracker {
  /** Opens an interval with its start mark; opens none when marks are off. */
  start: (startMark: string) => PerformanceSpan | undefined;
}

/**
 * Creates a tracker for working with the Performance API.
 * Opens no interval if the API is unavailable.
 *
 * @param enabled - Whether the functionality is enabled (from config)
 * @param context - Context for error logging
 * @returns Object with the start method
 */
export const createPerformanceTracker = (
  enabled: boolean,
  context: string,
): PerformanceTracker => {
  const isSupported = enabled && supportsPerformanceAPI();

  return {
    start(startMark: string): PerformanceSpan | undefined {
      if (!isSupported) {
        return undefined;
      }

      const names: string[] = [];
      const mark = (name: string): PerformanceMark => {
        names.push(name);

        return performance.mark(name);
      };
      const drop = (): void => {
        for (const name of names) {
          performance.clearMarks(name);
        }
      };
      // Firefox before 101 returns nothing from `performance.mark()`.
      const start = mark(startMark) as PerformanceMark | undefined;

      return {
        mark,

        /**
         * Measures from the start mark to the end one: by name while the last
         * mark of the start's name is this interval's own, by time when it is
         * another router's — the page shares the names — or the application has
         * cleared it (#3194). Not by time throughout: the engine rounds the
         * times it reports, and a short transition would be zero long in a
         * DevTools recording.
         *
         * The User Timing buffer is unbounded per spec, so leaving entries
         * behind accumulates thousands over a long dev session. Clearing
         * happens in a `finally` (so a failed measure still reclaims the marks)
         * and only targets our own names — the app's marks/measures are never
         * touched. The trace events for an in-progress DevTools recording were
         * already emitted when the mark/measure was created, so clearing does
         * not erase them from the timeline. (#795)
         */
        end(endMark: string, measureName: string): void {
          const end = mark(endMark);

          try {
            const last = performance.getEntriesByName(startMark, "mark").at(-1);

            if (!start || last === start) {
              performance.measure(measureName, startMark, endMark);
            } else {
              performance.measure(measureName, {
                start: start.startTime,
                end: end.startTime,
              });
            }
          } catch (error) {
            console.warn(
              `[${context}] Failed to create performance measure: ${measureName}`,
              error,
            );
          } finally {
            drop();
            performance.clearMeasures(measureName);
          }
        },

        drop,
      };
    },
  };
};
