import { RouteView } from "@real-router/react";
import { AnimatePresence, motion } from "motion/react";

import { Layout } from "../../../shared/Layout";
import { About } from "./pages/About";
import { Home } from "./pages/Home";
import { ProductDetail } from "./pages/ProductDetail";
import { ProductsList } from "./pages/ProductsList";
import { QueryDemo } from "./pages/QueryDemo";
import { useRouteExitCoordination } from "./use-route-exit-coordination";

import type { JSX } from "react";

const links = [
  { routeName: "home", label: "Home" },
  { routeName: "about", label: "About" },
  { routeName: "products", label: "Products" },
  { routeName: "queryDemo", label: "Query demo" },
];

export function App(): JSX.Element {
  // The hook bridges the router's leave-window with AnimatePresence:
  // `isLeaving` takes the page away, which starts its exit, and `pageRef`
  // unblocks the router once the page has left the screen. URL and UI stay in
  // lock-step. See `use-route-exit-coordination.ts` for the full mechanism.
  const { isLeaving, pageRef } = useRouteExitCoordination();

  return (
    <Layout title="Real-Router — Motion Animations" links={links}>
      <AnimatePresence mode="wait" initial={false}>
        {/*
          AnimatePresence needs a motion component with an `exit` prop here (a
          plain <div> would leave without an animation). During the exit the
          router has not moved yet, so RouteView goes on showing the page that
          leaves. Once that page is off the screen the router commits,
          `isLeaving` turns `false`, and a new <motion.div> comes in with the
          next page.
        */}
        {!isLeaving && (
          <motion.div
            ref={pageRef}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.9, ease: [0.4, 0, 0.2, 1] }}
          >
            <RouteView nodeName="">
              <RouteView.Match segment="home">
                <Home />
              </RouteView.Match>
              <RouteView.Match segment="products">
                <RouteView nodeName="products">
                  <RouteView.Self>
                    <ProductsList />
                  </RouteView.Self>
                  <RouteView.Match segment="detail">
                    <ProductDetail />
                  </RouteView.Match>
                </RouteView>
              </RouteView.Match>
              <RouteView.Match segment="about">
                <About />
              </RouteView.Match>
              <RouteView.Match segment="queryDemo">
                <QueryDemo />
              </RouteView.Match>
              <RouteView.NotFound>
                <h1>404 — Page Not Found</h1>
                <p>The page you are looking for does not exist.</p>
              </RouteView.NotFound>
            </RouteView>
          </motion.div>
        )}
      </AnimatePresence>
    </Layout>
  );
}
