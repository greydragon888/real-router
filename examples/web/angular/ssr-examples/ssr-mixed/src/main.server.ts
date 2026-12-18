import { mergeApplicationConfig } from "@angular/core";
import {
  bootstrapApplication,
  type BootstrapContext,
} from "@angular/platform-browser";
import { startServerRouter } from "@real-router/angular/ssr";
import { ssrDataPluginFactory } from "@real-router/ssr-data-plugin";

import { AppComponent } from "./app.component";
import { serverConfig } from "./app.config.server";
import { createBaseRouter } from "./router/createBaseRouter";
import { loaders } from "./router/loaders";

// Built once, when this module loads; each render starts a clone of it.
const baseRouter = createBaseRouter();

// Every Angular render runs this function: each request server.ts passes on
// to Angular (a "full"-mode page or an unknown route), and the build's route
// extraction and app shell, which have no request. The render's router starts
// before Angular creates the application, so a refusal or a failure of its
// start rejects this function.
const bootstrap = async (context: BootstrapContext) =>
  bootstrapApplication(
    AppComponent,
    mergeApplicationConfig(
      serverConfig,
      await startServerRouter(context, {
        baseRouter,
        plugins: [ssrDataPluginFactory(loaders)],
      }),
    ),
    context,
  );

export default bootstrap;
