import {
  Component,
  provideZonelessChangeDetection,
  type ApplicationConfig,
} from "@angular/core";
import {
  provideClientHydration,
  withEventReplay,
} from "@angular/platform-browser";
import { provideRouter } from "@angular/router";

@Component({ selector: "ng-router-stub", template: "" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- @angular/ssr requires an @angular/router stub to be present; the class is deliberately empty and exists only to satisfy that peer
class NgRouterStub {}

// The configuration main.ts and main.server.ts share. It provides no router:
// main.ts provides the browser's (provideClientRouter), and main.server.ts
// starts each server render's (startServerRouter). Hydration is provided
// here, for both: the server writes the hydration data that the browser
// hydrates from.
//
// @angular/ssr's withRoutes() requires every server-route path to exist in
// @angular/router's config too. Real-Router owns the actual routing — these
// stubs only satisfy that validator.
export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideClientHydration(withEventReplay()),
    provideRouter([{ path: "**", component: NgRouterStub }]),
  ],
};
