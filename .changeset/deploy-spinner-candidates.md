---
"@devver-inc/cli": patch
---

Remove the repeated local deployment warning from deploy and merge output. Show a shared progress spinner while deploy, merge, remove and `new server` wait: a persistent white bracketed logo with a two-character band sweeping left to right, cyan for local targets and magenta for cloud. It runs only when output is an interactive terminal and follows Effect's terminal capability detection for color.
