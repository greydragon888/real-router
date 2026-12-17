import { mergeApplicationConfig } from "@angular/core";
import {
  bootstrapApplication,
  type BootstrapContext,
} from "@angular/platform-browser";
import { startServerRouter } from "@real-router/angular/ssr";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import { getCurrentUserFromRequest } from "./_auth";
import { AppComponent } from "./app.component";
import { serverConfig } from "./app.config.server";
import { createBaseRouter } from "./router/createBaseRouter";
import { loaders } from "./router/loaders";

// Built once, when this module loads; each render starts a clone of it.
const baseRouter = createBaseRouter();

// Every server render runs this function: each request of a
// `RenderMode.Server` route (app.routes.server.ts), and the build's route
// extraction and app shell, which have no request. The render's router starts
// before Angular creates the application, so a guard's refusal or a loader's
// error rejects this function, and server.ts turns it into the response.
const bootstrap = async (context: BootstrapContext) =>
  bootstrapApplication(
    AppComponent,
    mergeApplicationConfig(
      serverConfig,
      await startServerRouter(context, {
        baseRouter,
        plugins: [ssrDataPluginFactory(loaders)],
        // `abortSignal` is not returned here: startServerRouter gives the
        // router the request's own `signal` under that name, and the `slow`
        // loader reads it.
        deps: (request) => ({
          currentUser: getCurrentUserFromRequest(request),
        }),
      }),
    ),
    context,
  );

export default bootstrap;
