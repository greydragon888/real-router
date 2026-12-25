import {
  createRouter,
  errorCodes,
  RouterError,
  UNKNOWN_ROUTE,
} from "@real-router/core";
import { getPluginApi, getRoutesApi } from "@real-router/core/api";
import { afterEach, describe, expect, it } from "vitest";

import { pageTitle, routeChain, routeMeta } from "../src/meta";
import {
  lockNote,
  missingPermissions,
  permissionsPluginFactory,
} from "../src/permissions";
import { rolePermissions } from "../src/roles";
import { createAppRouter, startApp, switchRole } from "../src/router";
import { routerOptions, routes } from "../src/routes";
import { titlePluginFactory } from "../src/title";

import type { AppDependencies } from "../src/permissions";
import type { Role } from "../src/roles";
import type { Router, State } from "@real-router/core";

let router: Router<AppDependencies>;

/** A router of `role`, started on `path`. */
async function startAs(role: Role, path = "/"): Promise<void> {
  router = createAppRouter(role);
  await router.start(path);
}

/** The route a navigation is refused at, or `"allowed"`. */
async function refusedAt(
  name: string,
  params: Record<string, string> = {},
): Promise<string | undefined> {
  try {
    await router.navigate(name, params);

    return "allowed";
  } catch (error) {
    if (
      error instanceof RouterError &&
      error.code === errorCodes.CANNOT_ACTIVATE
    ) {
      return error.segment;
    }

    throw error;
  }
}

function onScreen(): State {
  const state = router.getState();

  if (state === undefined) {
    throw new Error("The router is not on a state");
  }

  return state;
}

describe("the routes' own fields", () => {
  afterEach(() => {
    router.dispose();
  });

  it("getRouteConfig hands them back, and only them", async () => {
    await startAs("viewer");

    const { getRouteConfig } = getPluginApi(router);

    expect(getRouteConfig("reports")).toStrictEqual({
      title: "Reports",
      breadcrumb: "Reports",
      requiredPermissions: ["reports:read"],
    });
    expect(
      routeMeta(router, "admin.audit").requiredPermissions,
    ).toBeUndefined();
    expect(routeMeta(router, "no.such.route")).toStrictEqual({});
  });

  it("a route's chain lists it and its ancestors, outermost first", () => {
    expect(routeChain("projects.project.settings")).toStrictEqual([
      "projects",
      "projects.project",
      "projects.project.settings",
    ]);
  });

  it("a title can be a function of the state", async () => {
    await startAs("editor", "/projects/apollo/settings");

    expect(pageTitle(router, onScreen())).toBe("Apollo settings");

    await router.navigate("projects.project", { id: "gemini" });

    expect(pageTitle(router, onScreen())).toBe("Gemini");
  });

  it("a route without a title shows the nearest one above it", async () => {
    await startAs("viewer");
    getRoutesApi(router).add(
      { name: "history", path: "/history", breadcrumb: "History" },
      { parent: "projects.project" },
    );

    await router.navigate("projects.project.history", { id: "mercury" });

    expect(pageTitle(router, onScreen())).toBe("Mercury");
  });

  it("the title plugin writes the tab's title of every committed state", async () => {
    const tab = { title: "" };

    router = createAppRouter("viewer");
    router.usePlugin(titlePluginFactory(tab));
    await router.start("/projects/apollo");

    expect(tab.title).toBe("Apollo · Route Meta");

    await router.navigate("home");

    expect(tab.title).toBe("Home · Route Meta");

    router.navigateToNotFound("/nowhere");

    expect(onScreen().name).toBe(UNKNOWN_ROUTE);
    expect(tab.title).toBe("Page not found · Route Meta");
  });
});

describe("one guard per route reads requiredPermissions", () => {
  afterEach(() => {
    router.dispose();
  });

  it("refuses a route whose permission the role lacks", async () => {
    await startAs("viewer");

    await expect(refusedAt("reports")).resolves.toBe("reports");
    expect(onScreen().name).toBe("home");

    router.dispose();
    await startAs("editor");

    await expect(refusedAt("reports")).resolves.toBe("allowed");
  });

  it("a parent's requirement covers the routes under it", async () => {
    await startAs("viewer");

    // admin.audit requires nothing of its own; admin requires admin:access.
    await expect(refusedAt("admin.audit")).resolves.toBe("admin");

    router.dispose();
    await startAs("auditor");

    await expect(refusedAt("admin.audit")).resolves.toBe("allowed");
    await expect(refusedAt("admin.users")).resolves.toBe("admin.users");
  });

  it("guards the leaf of a route with params", async () => {
    await startAs("viewer", "/projects/apollo");

    await expect(
      refusedAt("projects.project.settings", { id: "apollo" }),
    ).resolves.toBe("projects.project.settings");
  });

  it("canNavigateTo asks the same guards, and the menu says what is missing", async () => {
    await startAs("viewer");

    expect(router.canNavigateTo("admin.users")).toBe(false);
    expect(lockNote(router, "admin.users")).toBe(
      "needs admin:access, users:manage",
    );
    expect(lockNote(router, "projects")).toBeUndefined();

    router.dispose();
    await startAs("auditor");

    expect(lockNote(router, "admin.users")).toBe("needs users:manage");
    expect(lockNote(router, "admin")).toBeUndefined();
  });

  it("reads the permissions the router holds when it runs", async () => {
    await startAs("viewer");

    await switchRole(router, "editor");

    await expect(refusedAt("reports")).resolves.toBe("allowed");
  });

  it("guards a route added later, and reads an updated field", async () => {
    await startAs("editor");
    getRoutesApi(router).add({
      name: "billing",
      path: "/billing",
      requiredPermissions: ["users:manage"],
    });

    await expect(refusedAt("billing")).resolves.toBe("billing");

    getRoutesApi(router).update("billing", {
      requiredPermissions: ["reports:read"],
    });

    await expect(refusedAt("billing")).resolves.toBe("allowed");
  });

  it("keeps a route's own canActivate", async () => {
    await startAs("admin");

    let open = false;

    getRoutesApi(router).add({
      name: "maintenance",
      path: "/maintenance",
      requiredPermissions: ["admin:access"],
      canActivate: () => () => open,
    });

    await expect(refusedAt("maintenance")).resolves.toBe("maintenance");

    open = true;

    await expect(refusedAt("maintenance")).resolves.toBe("allowed");

    await router.navigate("home");
    await switchRole(router, "viewer");

    await expect(refusedAt("maintenance")).resolves.toBe("maintenance");
  });

  it("takes its guards away when it is removed", async () => {
    router = createRouter(routes, routerOptions, {
      permissions: rolePermissions.viewer,
    });

    const unsubscribe = router.usePlugin(permissionsPluginFactory);

    await router.start("/");

    await expect(refusedAt("reports")).resolves.toBe("reports");

    unsubscribe();

    await expect(refusedAt("reports")).resolves.toBe("allowed");
  });

  it("is torn down by dispose() with nothing in the log", async () => {
    const logged: string[] = [];

    router = createRouter(
      routes,
      {
        ...routerOptions,
        logger: {
          level: "all",
          callback: (level, context, message) => {
            logged.push(`${level} ${context} ${message}`);
          },
        },
      },
      { permissions: rolePermissions.viewer },
    );
    router.usePlugin(permissionsPluginFactory);
    await router.start("/");
    router.dispose();

    expect(logged.filter((line) => !line.startsWith("log "))).toStrictEqual([]);
  });
});

describe("an address the role may not open", () => {
  afterEach(() => {
    router.dispose();
  });

  it("refuses the start, and the app starts on Home and says why", async () => {
    router = createAppRouter("viewer");

    const notice = await startApp(router, "/admin/users");

    expect(notice?.kind).toBe("start");
    expect(notice?.missing).toStrictEqual(["admin:access"]);
    // App shows the notice while this very state is on screen.
    expect(notice?.state).toBe(onScreen());
    expect(onScreen().name).toBe("home");
  });

  it("an address the role may open starts there", async () => {
    router = createAppRouter("admin");

    await expect(startApp(router, "/admin/users")).resolves.toBeUndefined();
    expect(onScreen().name).toBe("admin.users");
  });

  it("a failure that is not a refusal fails the start", async () => {
    router = createAppRouter("viewer");
    getRoutesApi(router).add({
      name: "moved",
      path: "/moved",
      forwardTo: () => "nowhere",
    });

    await expect(startApp(router, "/moved")).rejects.toThrow();
    expect(router.getState()).toBeUndefined();
  });

  it("a refusal by a route's own guard starts on Home as well", async () => {
    router = createAppRouter("viewer");
    getRoutesApi(router).add({
      name: "closed",
      path: "/closed",
      canActivate: () => () => false,
    });

    const notice = await startApp(router, "/closed");

    expect(notice?.missing).toStrictEqual([]);
    expect(onScreen().name).toBe("home");
  });
});

describe("a role switch on a page the new role may not open", () => {
  afterEach(() => {
    router.dispose();
  });

  it("leaves the page for Home and says what it lacks", async () => {
    await startAs("editor", "/projects/apollo/settings");

    const notice = await switchRole(router, "viewer");

    expect(notice?.kind).toBe("lost");
    expect(notice?.missing).toStrictEqual(["projects:edit"]);
    expect(notice?.state).toBe(onScreen());
    expect(onScreen().name).toBe("home");
    // In place of the page's history entry.
    expect(onScreen().transition.replace).toBe(true);
  });

  it("a parent's requirement counts too", async () => {
    await startAs("auditor", "/admin/audit");

    const notice = await switchRole(router, "editor");

    expect(notice?.missing).toStrictEqual(["admin:access"]);
  });

  it("stays on a page the new role may open", async () => {
    await startAs("admin", "/reports");

    await expect(switchRole(router, "editor")).resolves.toBeUndefined();
    expect(onScreen().name).toBe("reports");
    expect(
      missingPermissions(router, "reports", ["reports:read"]),
    ).toStrictEqual([]);
  });
});
