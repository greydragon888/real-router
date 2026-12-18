import { makeEnvironmentProviders } from "@angular/core";

import { HTTP_STATUS_SINK } from "../utils/createHttpStatusSink";

import type { HttpStatusSink } from "../utils/createHttpStatusSink";
import type { EnvironmentProviders } from "@angular/core";

/**
 * Environment providers for a request-scoped `HttpStatusSink`, equivalent to
 * `{ provide: HTTP_STATUS_SINK, useValue: sink }`: for a render whose sink
 * exists where its configuration is built. With `AngularNodeAppEngine` the
 * sink comes through `REQUEST_CONTEXT` instead, as the docblock of
 * `HTTP_STATUS_SINK` shows.
 */
export function provideHttpStatusSink(
  sink: HttpStatusSink,
): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: HTTP_STATUS_SINK, useValue: sink },
  ]);
}
