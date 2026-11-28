import { Schema } from "effect";

const forbidden = new Set([
  "PATH",
  "HOME",
  "SHELL",
  "ENV",
  "BASH_ENV",
  "SHELLOPTS",
  "BASHOPTS",
  "IFS",
  "CDPATH",
  "GLOBIGNORE",
  "COMSPEC",
  "PATHEXT",
  "NODE_OPTIONS",
  "NODE_PATH",
  "BUN_OPTIONS",
  "PYTHONPATH",
  "PYTHONHOME",
  "PYTHONSTARTUP",
  "RUBYOPT",
  "RUBYLIB",
  "PERL5OPT",
  "PERL5LIB",
  "JAVA_TOOL_OPTIONS",
  "JDK_JAVA_OPTIONS",
  "_JAVA_OPTIONS",
  "RUST_LOG",
  "RUST_BACKTRACE",
  "SSLKEYLOGFILE",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
]);
const unsafePrefix = /^(?:LD_|DYLD_|FNOX_|BASH_FUNC_|GIT_CONFIG_|NPM_CONFIG_)/u;

export function safeEnvironmentName(name: string) {
  const upper = name.toUpperCase();
  return (
    /^[A-Za-z_][A-Za-z0-9_]*$/u.test(name) &&
    !forbidden.has(upper) &&
    !unsafePrefix.test(upper)
  );
}

const bindings = Schema.Record(
  Schema.String,
  Schema.String.check(Schema.isPattern(/^[^\0]*$/u))
).check(
  Schema.makeFilter((environment) =>
    Object.keys(environment).every(safeEnvironmentName)
  )
);

export const bindingEnvironment = Schema.decodeUnknownSync(bindings);
