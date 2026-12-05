---
"@devver-inc/cli": minor
---

Add `devver deploy --watch` for attached local targets: it deploys once, then keeps running and redeploys whenever the committed `.devver.yaml` changes. Saving an edited `.devver.yaml` without committing it is reported instead of deployed, and a failed redeploy keeps the watcher running with the previous deployment still serving.
