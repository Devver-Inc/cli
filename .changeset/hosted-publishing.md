---
"@devver-inc/cli": minor
---

Publish ready local deployments on public HTTPS URLs with `devver publish` and `devver unpublish`. Each local server keeps one owner-only machine tunnel identity, enrolls it once through the signed-in share resource, and serves each published deployment at its own `https://<deployment>.<tunnel>.share.dev.devver.app` route. Unpublishing removes only that deployment's route and never deletes the tunnel.
