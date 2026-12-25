import { errorCodes, RouterError } from "@real-router/core";
import {
  RouterErrorBoundary,
  RouteView,
  useRoute,
  useRouter,
} from "@real-router/react";
import { useState } from "react";

import { Layout } from "../../shared/Layout";
import { AccessAlert } from "./components/AccessAlert";
import { Breadcrumbs } from "./components/Breadcrumbs";
import { RoleCard } from "./components/RoleCard";
import { pageTitle, routeMeta } from "./meta";
import { Admin } from "./pages/Admin";
import { Audit } from "./pages/Audit";
import { Home } from "./pages/Home";
import { Project } from "./pages/Project";
import { Projects } from "./pages/Projects";
import { ProjectSettings } from "./pages/ProjectSettings";
import { Reports } from "./pages/Reports";
import { Users } from "./pages/Users";
import { lockNote, missingPermissions } from "./permissions";
import { INITIAL_ROLE, rolePermissions } from "./roles";
import { switchRole } from "./router";

import type { Role } from "./roles";
import type { AccessNotice } from "./router";
import type { JSX } from "react";

const menu = ["home", "projects", "reports", "admin"];

export function App({
  startNotice,
}: Readonly<{ startNotice: AccessNotice | undefined }>): JSX.Element {
  const router = useRouter();
  const { route } = useRoute();
  const [role, setRole] = useState<Role>(INITIAL_ROLE);
  const [notice, setNotice] = useState(startNotice);

  // The menu reads each route's title, and what it needs when it is closed.
  const links = menu.map((name) => {
    const title = routeMeta(router, name).title;
    const label = typeof title === "string" ? title : name;
    const note = lockNote(router, name);

    return {
      routeName: name,
      label: note === undefined ? label : `${label} — ${note}`,
    };
  });

  const refusal = (error: Error, dismiss: () => void) => {
    if (
      !(error instanceof RouterError) ||
      error.code !== errorCodes.CANNOT_ACTIVATE ||
      !error.segment
    ) {
      return null;
    }

    const missing = missingPermissions(
      router,
      error.segment,
      rolePermissions[role],
    );

    return (
      <AccessAlert onDismiss={dismiss}>
        {missing.length === 0
          ? "That page refused to open."
          : `That page needs ${missing.join(", ")}, which the ${role} role lacks.`}
      </AccessAlert>
    );
  };

  return (
    <Layout title="Real-Router — Route Meta" links={links}>
      <RoleCard
        role={role}
        onChange={(next) => {
          // The guards read the new permissions from the call on.
          const leaving = switchRole(router, next);

          setRole(next);
          void leaving.then(setNotice);
        }}
      />
      {notice?.state === route && (
        <AccessAlert
          onDismiss={() => {
            setNotice(undefined);
          }}
        >
          {notice.kind === "start"
            ? `The address you opened needs ${notice.missing.join(", ")}, which the ${role} role lacks: the app opened Home instead.`
            : `The ${role} role lacks ${notice.missing.join(", ")}, which that page needs: the app left it for Home.`}
        </AccessAlert>
      )}
      <RouterErrorBoundary fallback={refusal}>
        <Breadcrumbs />
        <h1>{pageTitle(router, route)}</h1>
        <RouteView nodeName="">
          <RouteView.Match segment="home">
            <Home />
          </RouteView.Match>
          <RouteView.Match segment="projects">
            <RouteView nodeName="projects">
              <RouteView.Self>
                <Projects />
              </RouteView.Self>
              <RouteView.Match segment="project">
                <RouteView nodeName="projects.project">
                  <RouteView.Self>
                    <Project />
                  </RouteView.Self>
                  <RouteView.Match segment="settings">
                    <ProjectSettings />
                  </RouteView.Match>
                </RouteView>
              </RouteView.Match>
            </RouteView>
          </RouteView.Match>
          <RouteView.Match segment="reports">
            <Reports />
          </RouteView.Match>
          <RouteView.Match segment="admin">
            <RouteView nodeName="admin">
              <RouteView.Self>
                <Admin />
              </RouteView.Self>
              <RouteView.Match segment="users">
                <Users />
              </RouteView.Match>
              <RouteView.Match segment="audit">
                <Audit />
              </RouteView.Match>
            </RouteView>
          </RouteView.Match>
          <RouteView.NotFound>
            <p>No route matches this address.</p>
          </RouteView.NotFound>
        </RouteView>
      </RouterErrorBoundary>
    </Layout>
  );
}
