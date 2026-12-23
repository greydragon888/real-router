import { format } from "node:util";

/**
 * Node's `console.error` short of the stream: it formats the line, throws what
 * formatting throws — on an `Error` whose `cause` is a revoked `Proxy`, for
 * one — and otherwise keeps the line in `written`. A stub that ignores its
 * arguments passes a report no Node process can print.
 */
export const printsAsNode =
  (written: unknown[][]) =>
  (...line: unknown[]): void => {
    format(...line);
    written.push(line);
  };
