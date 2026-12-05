const callTo = (node, method) =>
  node?.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "Command" &&
  node.callee.property.type === "Identifier" &&
  node.callee.property.name === method;

const isNonblank = (node) =>
  node?.type === "Literal" &&
  typeof node.value === "string" &&
  node.value.trim() !== "";

const isCatalogDescription = (node, imports) => {
  if (
    node?.type !== "MemberExpression" ||
    node.computed ||
    node.property.type !== "Identifier" ||
    node.property.name !== "description"
  ) {
    return false;
  }
  let owner = node.object;
  while (owner.type === "MemberExpression") {
    if (owner.computed || owner.property.type !== "Identifier") {
      return false;
    }
    owner = owner.object;
  }
  return owner.type === "Identifier" && imports.has(owner.name);
};

const directivePattern =
  /^\s*(?:oxlint-(?:disable|enable)|eslint-(?:disable|enable)|@effect-diagnostics)/u;
const leakingTagPattern = /^[\s*]*@effect-expect-leaking\s+\S+[\s*]*$/u;

const isAllowed = (comment) =>
  comment.type === "Shebang" ||
  directivePattern.test(comment.value) ||
  (comment.type === "Block" &&
    comment.value.includes("@effect-expect-leaking") &&
    comment.value
      .split("\n")
      .filter((line) => line.replaceAll("*", "").trim() !== "")
      .every((line) => leakingTagPattern.test(line)));

export default {
  meta: { name: "devver" },
  rules: {
    "no-comments": {
      meta: {
        type: "suggestion",
        docs: { description: "Forbid comments other than tool directives" },
        schema: [],
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              if (!isAllowed(comment)) {
                context.report({
                  loc: comment.loc,
                  message:
                    "Remove this comment; only lint and Effect directives are allowed",
                });
              }
            }
          },
        };
      },
    },
    "command-description": {
      meta: {
        type: "problem",
        docs: { description: "Require descriptions for Effect CLI commands" },
        schema: [],
      },
      create(context) {
        const catalogImports = new Set();
        return {
          ImportDeclaration(node) {
            if (!node.source.value.endsWith("/core/messages/cli")) {
              return;
            }
            for (const specifier of node.specifiers) {
              if (
                specifier.type === "ImportSpecifier" &&
                specifier.imported.name === "cliMessages"
              ) {
                catalogImports.add(specifier.local.name);
              }
            }
          },
          Property(node) {
            if (
              context.filename
                .replaceAll("\\", "/")
                .endsWith("/core/messages/cli.ts") &&
              node.key.type === "Identifier" &&
              node.key.name === "description" &&
              !isNonblank(node.value)
            ) {
              context.report({
                node,
                message:
                  "Catalog command descriptions must be nonblank string literals",
              });
            }
          },
          CallExpression(node) {
            if (!callTo(node, "make")) {
              return;
            }
            const pipe = node.parent;
            const chained = pipe?.parent;
            const described =
              pipe?.type === "MemberExpression" &&
              pipe.object === node &&
              pipe.property.type === "Identifier" &&
              pipe.property.name === "pipe" &&
              chained?.type === "CallExpression" &&
              chained.callee === pipe &&
              chained.arguments.some(
                (argument) =>
                  callTo(argument, "withDescription") &&
                  (isNonblank(argument.arguments[0]) ||
                    isCatalogDescription(argument.arguments[0], catalogImports))
              );
            if (!described) {
              context.report({
                node,
                message:
                  "Add .pipe(Command.withDescription(...)) with a nonblank literal or catalog description to this command",
              });
            }
          },
        };
      },
    },
  },
};
