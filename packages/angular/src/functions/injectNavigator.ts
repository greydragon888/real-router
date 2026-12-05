import { assertInInjectionContext } from "@angular/core";

import { NAVIGATOR } from "../providers";
import { injectOrThrow } from "./injectOrThrow";

import type { Navigator } from "@real-router/core";

export function injectNavigator(): Navigator {
  assertInInjectionContext(injectNavigator);

  return injectOrThrow(NAVIGATOR, "injectNavigator");
}
