import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function insideDirectory(root: string, path: string) {
  const subpath = relative(root, path);
  return (
    subpath !== ".." && !subpath.startsWith(`..${sep}`) && !isAbsolute(subpath)
  );
}

export async function serviceDirectory(worktree: string, root = ".") {
  const checkout = await realpath(worktree);
  if (isAbsolute(root) || root.includes("\\") || root.includes(":")) {
    throw new Error("Invalid service root");
  }
  const requested = resolve(checkout, root);
  const directory = await realpath(requested);
  if (
    !insideDirectory(checkout, requested) ||
    !insideDirectory(checkout, directory) ||
    !(await lstat(directory)).isDirectory()
  ) {
    throw new Error("Invalid service root");
  }
  return { checkout, directory };
}
