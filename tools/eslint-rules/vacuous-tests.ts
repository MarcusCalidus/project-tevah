import type { Node, RuleContext } from './ast.ts';

/**
 * A browser test that can end before its first assertion passes without testing anything (it is counted as
 * passed after a few milliseconds, which gets round `tevah/no-skipped-tests`). In `tests/e2e`, the body of a
 * `test(...)` must not `return` on a path that has not yet met an `expect(...)` (or a helper whose name starts with
 * `expect`, such as `expectOnlyTranslatedText`). A test that does not apply to a project is left out of that project
 * in `playwright.config.ts` (`testIgnore`), not ended early.
 *
 * A branch counts as having asserted only if every branch of it did; a loop body may run zero times.
 */

const TEST_NAMES = new Set(['test', 'it']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);

function isAssertion(node: Node): boolean {
  if (node.type !== 'CallExpression') return false;
  let current: Node = node.callee;
  while (current.type === 'MemberExpression' || current.type === 'CallExpression') {
    current = (current.type === 'MemberExpression' ? current.object : current.callee) as Node;
  }
  return current.type === 'Identifier' && /^expect/.test(current.name as string);
}

/** Does this code, outside nested functions, call an assertion? */
function asserts(node: Node | null | undefined): boolean {
  if (!node || typeof node !== 'object') return false;
  if (FUNCTIONS.has(node.type)) return false;
  if (isAssertion(node)) return true;
  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    const value = node[key] as unknown;
    if (Array.isArray(value)) {
      if (value.some((item) => asserts(item as Node))) return true;
    } else if (value && typeof value === 'object' && typeof (value as Node).type === 'string' && asserts(value as Node)) return true;
  }
  return false;
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      early: 'This test can return before its first expect, so it passes without testing. Leave the spec out of the project in playwright.config.ts (testIgnore) instead of ending the test early.',
    },
  },
  create(context: RuleContext) {
    if (!context.filename.replaceAll('\\', '/').includes('tests/e2e/')) return {};

    /** Walks statements in order; returns whether an assertion has surely run by the end of this node. */
    const walk = (node: Node | null | undefined, seen: boolean): boolean => {
      if (!node) return seen;
      switch (node.type) {
        case 'ReturnStatement':
          if (!seen && !asserts(node.argument)) context.report({ node, messageId: 'early' });
          return seen;
        case 'BlockStatement':
        case 'StaticBlock': {
          let now = seen;
          for (const statement of node.body as Node[]) now = walk(statement, now);
          return now;
        }
        case 'IfStatement': {
          const after = seen || asserts(node.test);
          const a = walk(node.consequent, after);
          const b = walk(node.alternate, after);
          return a && b;
        }
        case 'TryStatement': {
          const after = walk(node.block, seen);
          if (node.handler) walk(node.handler.body, seen);
          if (node.finalizer) return walk(node.finalizer, after);
          return after;
        }
        case 'SwitchStatement': {
          const after = seen || asserts(node.discriminant);
          for (const c of node.cases as Node[]) {
            let now = after || asserts(c.test);
            for (const statement of c.consequent as Node[]) now = walk(statement, now);
          }
          return after;
        }
        case 'LabeledStatement':
          return walk(node.body, seen);
        default:
          if (LOOPS.has(node.type)) {
            const after = seen || asserts(node.init) || asserts(node.left) || asserts(node.right) || asserts(node.test);
            walk(node.body, after);
            return node.type === 'DoWhileStatement' ? walk(node.body, after) : after;
          }
          return seen || asserts(node);
      }
    };

    return {
      CallExpression(node: Node) {
        const callee = node.callee as Node;
        if (callee.type !== 'Identifier' || !TEST_NAMES.has(callee.name as string)) return;
        const body = (node.arguments as Node[]).filter((arg) => FUNCTIONS.has(arg.type)).at(-1);
        if (body && body.body?.type === 'BlockStatement') walk(body.body as Node, false);
      },
    };
  },
};
