import { basename } from "node:path";

if (
  basename(process.execPath) === "devver-server" ||
  basename(process.execPath) === "devver-server.exe" ||
  process.argv[2] === "--devver-server"
) {
  if (process.argv[2] === "--devver-server") {
    process.argv.splice(2, 1);
  }
  await import("@devver/server/main");
} else {
  await import("./index");
}
