# Devver

Terms for local deployment and optional public publishing.

## Language

**Server instance**: A named, independently running Devver server on a developer's machine. _Avoid_: Server package

**CLI target**: The server instance explicitly selected for CLI control. _Avoid_: Public route

**App**: A named group of services that make up one application. An app belongs to the project and can contain services from several repositories. _Avoid_: Package

**Service**: One deployable part of an app, such as a frontend, backend or docs page, declared in `.devver.yaml`. A deployment deploys exactly one service. _Avoid_: App

**Deployment**: A published revision of one service with an identity that persists across amendments. _Avoid_: Server instance

**Root deployment**: A deployment with no earlier ready deployment on the same repository's primary Git history. Git commits without a deployment ancestor remain roots.

**Child deployment**: A deployment linked to an earlier deployed revision on its primary Git history. _Avoid_: Next revision, newer deployment

**Merged deployment**: A new deployment whose code combines two deployments of the same repository and whose lineage names both as parents. Neither source deployment is replaced. _Avoid_: Amended deployment

**Public route**: A stable public address for one deployment, managed by a publishing service. It does not grant access to the server's control interface. _Avoid_: CLI target, control URL

**Devver-managed publishing**: An optional service that issues public routes under a Devver-owned domain. Independently exposing an app through a developer's own service is not a Devver-managed publishing integration. _Avoid_: Remote attachment

**Unpublish**: The deliberate removal of a deployment's public route. A server going offline does not unpublish its deployments. _Avoid_: Stop server, detach

**Suspension**: Devver's restriction of a deployment's public route for a terms-of-use violation. It does not remove the local deployment or change the CLI target. _Avoid_: Unpublish, stop server
