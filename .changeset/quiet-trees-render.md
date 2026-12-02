---
"@devver-inc/cli": patch
---

Upgrade Effect and its platform and SQLite packages to 4.2.0 and OpenTUI to 0.9.12. Report SQLite journal setup failures as deployment startup errors. Serialize Pitchfork manifest writes so concurrent publishes, such as restoring deployments while an interrupted one resumes, no longer fail.
