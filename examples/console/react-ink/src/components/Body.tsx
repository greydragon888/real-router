import { RouteView } from "@real-router/react/ink";
import { Box, Text } from "ink";

import { UserList } from "./UserList";

import type { FC } from "react";

const HomePage: FC = () => (
  <Box flexDirection="column" marginTop={1}>
    <Text bold>Home</Text>
    <Text dimColor>Welcome to the Ink demo for real-router.</Text>
  </Box>
);

const AboutPage: FC = () => (
  <Box flexDirection="column" marginTop={1}>
    <Text bold>About</Text>
    <Text dimColor>@real-router/react/ink — subpath for terminal UIs.</Text>
  </Box>
);

export const Body: FC = () => (
  <RouteView nodeName="">
    <RouteView.Match segment="home">
      <HomePage />
    </RouteView.Match>
    {/* keepAlive: the highlighted row is still there after a visit to another page */}
    <RouteView.Match segment="users" keepAlive>
      <UserList />
    </RouteView.Match>
    <RouteView.Match segment="about">
      <AboutPage />
    </RouteView.Match>
    <RouteView.NotFound>
      <Text>Unknown route</Text>
    </RouteView.NotFound>
  </RouteView>
);
