import { publicUrl } from "@opentunnel/client";

export const routeName = (deploymentId: string) =>
  `d${deploymentId.replaceAll("-", "")}`;

export const deploymentRoute = (hostname: string, deploymentId: string) =>
  publicUrl(routeName(deploymentId), hostname);

export const routeTarget = (url: string) => new URL(url).host;
