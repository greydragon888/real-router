/**
 * The global `Promise` while this module is evaluated. A harness that evaluates
 * core again under a replacement imports it in the same window: what this
 * module captured is what core's modules saw.
 */
export const promiseAtLoad = Promise;
