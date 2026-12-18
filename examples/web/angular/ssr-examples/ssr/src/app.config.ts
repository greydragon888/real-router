import {
  Component,
  REQUEST_CONTEXT,
  inject,
  provideZonelessChangeDetection,
  type ApplicationConfig,
} from "@angular/core";
import {
  provideClientHydration,
  withEventReplay,
} from "@angular/platform-browser";
import { provideRouter } from "@angular/router";
import {
  HTTP_STATUS_SINK,
  createHttpStatusSink,
  type HttpStatusSink,
} from "@real-router/angular/ssr";

@Component({ selector: "ng-router-stub", template: "" })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- @angular/ssr requires an @angular/router stub to be present; the class is deliberately empty and exists only to satisfy that peer
class NgRouterStub {}

// The configuration main.ts and main.server.ts share. It provides no router:
// main.ts provides the browser's (provideClientRouter), and main.server.ts
// starts each server render's (startServerRouter). Hydration is provided
// here, for both: the server writes the hydration data that the browser
// hydrates from.
//
// @angular/ssr's withRoutes() validates that every path declared in
// app.routes.server.ts has a matching entry in the @angular/router config
// provided by provideRouter(). Real-Router owns the actual routing — these
// stubs only exist to satisfy that validation.
export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideClientHydration(withEventReplay()),
    provideRouter([
      { path: "marketing", component: NgRouterStub },
      { path: "live", component: NgRouterStub },
      { path: "gone", component: NgRouterStub },
      { path: "**", component: NgRouterStub },
    ]),
    // Per-request HTTP status sink. server.ts passes the sink as the
    // `requestContext` argument to `AngularNodeAppEngine.handle(req, ctx)`
    // — Angular's built-in REQUEST_CONTEXT DI token surfaces it here.
    // `<http-status-code [code]="N"/>` mounted by not-found.component.ts
    // writes through `HTTP_STATUS_SINK` into the same sink the server
    // reads after render. Pure CSR (no REQUEST_CONTEXT) gets a throwaway
    // client-side sink — `<http-status-code>` is a silent no-op anyway
    // because nothing reads it on the client.
    //
    // Why REQUEST_CONTEXT and not REQUEST? `AngularNodeAppEngine.handle`
    // converts the Express IncomingMessage into a fresh Web `Request`
    // object via `createWebRequestFromNodeRequest`, which discards every
    // custom property attached to the Node request. Angular exposes the
    // `requestContext` second arg via REQUEST_CONTEXT exactly to bridge
    // this gap.
    {
      provide: HTTP_STATUS_SINK,
      useFactory: (): HttpStatusSink => {
        const ctx = inject(REQUEST_CONTEXT, { optional: true });
        const fromContext = (ctx as { httpStatusSink?: HttpStatusSink } | null)
          ?.httpStatusSink;

        return fromContext ?? createHttpStatusSink();
      },
    },
  ],
};
