import { assertInInjectionContext } from "@angular/core";

import { ROUTER } from "../providers";
import { injectOrThrow } from "./injectOrThrow";

import type { Router } from "@real-router/core";

export function injectRouter(): Router {
  assertInInjectionContext(injectRouter);

  return injectOrThrow(ROUTER, "injectRouter");
}
