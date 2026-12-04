---
"@devver-inc/cli": minor
---

Compose services into apps on local servers. `.devver.yaml` declares `app`, `service`, `depends_on` and build/runtime bindings that inject a producer deployment's URL; `devver deploy --service <name>` deploys one service of a multi-service config. Add `devver remove <deploymentId>`, `devver service list` and `devver service remove <serviceId>`. The service list includes empty services and their removal IDs. Producer selections freeze at deploy time, survive restarts and crashes, and missing dependencies fail with a named error. Process services can decrypt committed age-only fnox configurations at runtime without exposing secrets to install, build, logs or manifests.
