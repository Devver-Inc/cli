import { describe, expect, test } from "bun:test";

import { visibleDeployments } from "@devver-inc/cli/tui";

const deployments = [
  {
    deploymentId: "first",
    repositoryId: "checkout-a",
    status: "ready",
    stage: null,
    url: "http://localhost:1234",
  },
  {
    deploymentId: "second",
    repositoryId: "checkout-b",
    status: "failed",
    stage: "process",
  },
  {
    deploymentId: "legacy",
    status: "ready",
    stage: null,
  },
] as const;

describe("local TUI deployment visibility", () => {
  test("shows only the opened checkout, excluding unknown repository IDs", () => {
    expect(visibleDeployments(deployments, "checkout-a")).toEqual([
      deployments[0],
    ]);
    expect(visibleDeployments(deployments, "checkout-c")).toEqual([]);
  });

  test("shows all server deployments outside Git", () => {
    expect(visibleDeployments(deployments, undefined)).toEqual(deployments);
  });

  test("includes the whole app across repositories without matching names or missing app IDs", () => {
    const composed = [
      {
        ...deployments[0],
        appId: "app-a",
        appName: "shop",
        serviceName: "frontend",
      },
      {
        ...deployments[1],
        appId: "app-a",
        appName: "shop",
        serviceName: "backend",
      },
      {
        ...deployments[1],
        deploymentId: "other-app",
        appId: "app-b",
        appName: "shop",
      },
      deployments[2],
      {
        ...deployments[0],
        deploymentId: "legacy-checkout",
        repositoryId: "checkout-c",
      },
    ];
    expect(
      visibleDeployments(composed, "checkout-a").map(
        (entry) => entry.deploymentId
      )
    ).toEqual(["first", "second"]);
    expect(
      visibleDeployments(composed, "checkout-c").map(
        (entry) => entry.deploymentId
      )
    ).toEqual(["legacy-checkout"]);
  });
});
