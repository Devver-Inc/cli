const callTo = (node, method) =>
  node?.type === "CallExpression" &&
  node.callee.type === "MemberExpression" &&
  node.callee.object.type === "Identifier" &&
  node.callee.object.name === "Command" &&
  node.callee.property.type === "Identifier" &&
  node.callee.property.name === method;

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
        return {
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
                  argument.arguments[0]?.type === "Literal" &&
                  typeof argument.arguments[0].value === "string" &&
                  argument.arguments[0].value.trim() !== ""
              );
            if (!described) {
              context.report({
                node,
                message:
                  'Add .pipe(Command.withDescription("...")) to this command',
              });
            }
          },
        };
      },
    },
  },
};
