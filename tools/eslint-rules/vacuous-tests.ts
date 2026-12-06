import type { Node, RuleContext } from './ast.ts';

/**
 * A browser test that can pass without asserting anything is not a test: it is counted as passed after a few
 * milliseconds, which gets round `tevah/no-skipped-tests`. In `tests/e2e`, on every path through the body of a
 * `test(...)` (and through every `test.step` callback), an `expect(...)` (or a helper whose name starts with `expect`,
 * such as `expectOnlyTranslatedText`) must be reached, and not only under a condition. So the rule refuses
 *
 * - a `return` that comes before the first assertion (also when a helper's result decides: `if (!(await open(page))) return;`),
 * - a test in which every assertion sits in one branch of an `if`, in the right side of `&&`, `||` or `??`, in one arm
 *   of a `?:`, or in a loop that may run zero times, so that another path ends without one.
 *
 * A test that does not apply to a project is left out of that project in `playwright.config.ts` (`testIgnore`), not
 * ended early. A loop over a non-empty array literal, over a module-level constant that is one, or over `languages`
 * counts as running. `test` is followed through `import { test as x }`, `const x = test` and `test.extend(...)`.
 * What it cannot see: an assertion hidden in a helper whose name does not start with `expect`, a condition that is
 * always true, a test that is registered through a function it does not know, and loops over computed lists.
 */

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const TEST_MODULES = /^(?:@playwright\/test|(?:\.\.?\/)+(?:[\w-]+\/)*fixtures(?:\.ts)?)$/;

const unwrap = (node: Node | null | undefined): Node | null | undefined => {
  let current = node;
  while (current && (current.type === 'TSAsExpression' || current.type === 'TSSatisfiesExpression' || current.type === 'TSNonNullExpression' || current.type === 'ChainExpression')) {
    current = current.expression as Node;
  }
  return current;
};

function isAssertion(node: Node): boolean {
  if (node.type !== 'CallExpression') return false;
  let current: Node = node.callee;
  while (current.type === 'MemberExpression' || current.type === 'CallExpression') {
    current = (current.type === 'MemberExpression' ? current.object : current.callee) as Node;
  }
  return current.type === 'Identifier' && /^expect/.test(current.name as string);
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      early: 'This test can return before its first expect, so it passes without testing. Leave the spec out of the project in playwright.config.ts (testIgnore) instead of ending the test early.',
      conditional: 'This test can end without any expect: every assertion sits under a condition (if without else, &&, ?:, a loop that may not run). Assert on every path, or leave the spec out of the project in playwright.config.ts.',
    },
  },
  create(context: RuleContext) {
    if (!context.filename.replaceAll('\\', '/').includes('tests/e2e/')) return {};

    const testNames = new Set(['test', 'it']);
    const nonEmpty = new Set(['languages']);
    let reporting = true;
    const report = (node: Node, messageId: string) => {
      if (reporting) context.report({ node, messageId });
    };

    const isTestRoot = (node: Node | null | undefined): boolean => {
      const n = unwrap(node);
      if (!n) return false;
      if (n.type === 'Identifier') return testNames.has(n.name as string);
      if (n.type === 'MemberExpression') return isTestRoot(n.object as Node);
      if (n.type === 'CallExpression') return isTestRoot(n.callee as Node);
      return false;
    };
    const isStep = (node: Node): boolean => {
      const callee = node.callee as Node;
      return callee.type === 'MemberExpression' && callee.property?.name === 'step' && isTestRoot(callee.object as Node);
    };
    const functionArg = (node: Node): Node | undefined => (node.arguments as Node[]).filter((arg) => FUNCTIONS.has(arg.type)).at(-1);
    const runs = (right: Node | null | undefined): boolean => {
      const n = unwrap(right);
      if (!n) return false;
      if (n.type === 'ArrayExpression') return (n.elements as unknown[]).length > 0;
      return n.type === 'Identifier' && nonEmpty.has(n.name as string);
    };

    /** Does this expression surely call an assertion when evaluated? Not through a function, nor a branch that may not run. */
    const asserts = (node: Node | null | undefined): boolean => {
      if (!node || typeof node !== 'object') return false;
      if (FUNCTIONS.has(node.type)) return false;
      if (isAssertion(node)) return true;
      if (node.type === 'LogicalExpression') return asserts(node.left);
      if (node.type === 'ConditionalExpression') return asserts(node.test) || (asserts(node.consequent) && asserts(node.alternate));
      if (node.type === 'CallExpression' && isStep(node)) {
        const body = functionArg(node);
        const before = reporting;
        reporting = false;
        const inside = body !== undefined && walkBody(body);
        reporting = before;
        return inside;
      }
      for (const key of Object.keys(node)) {
        if (key === 'parent' || key === 'loc' || key === 'range') continue;
        const value = node[key] as unknown;
        if (Array.isArray(value)) {
          if (value.some((item) => asserts(item as Node))) return true;
        } else if (value && typeof value === 'object' && typeof (value as Node).type === 'string' && asserts(value as Node)) return true;
      }
      return false;
    };

    /** Walks statements in order; returns whether an assertion has surely run on every path that reaches the end of this node. */
    const walk = (node: Node | null | undefined, seen: boolean): boolean => {
      if (!node) return seen;
      switch (node.type) {
        case 'ReturnStatement':
          if (!seen && !asserts(node.argument)) report(node, 'early');
          return true;
        case 'ThrowStatement':
          return true;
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
          let all = (node.cases as Node[]).some((c) => c.test === null);
          for (const c of node.cases as Node[]) {
            let now = after || asserts(c.test);
            for (const statement of c.consequent as Node[]) now = walk(statement, now);
            all = all && now;
          }
          return after || all;
        }
        case 'LabeledStatement':
          return walk(node.body, seen);
        default:
          if (LOOPS.has(node.type)) {
            const after = seen || asserts(node.init) || asserts(node.left) || asserts(node.right) || asserts(node.test);
            const inside = walk(node.body, after);
            if (node.type === 'DoWhileStatement' || (node.type === 'ForOfStatement' && runs(node.right))) return inside;
            return after;
          }
          return seen || asserts(node);
      }
    };

    const walkBody = (fn: Node): boolean => (fn.body.type === 'BlockStatement' ? walk(fn.body as Node, false) : asserts(fn.body as Node));

    return {
      Program(program: Node) {
        for (const statement of program.body as Node[]) {
          if (statement.type === 'ImportDeclaration' && TEST_MODULES.test(statement.source?.value as string)) {
            for (const spec of statement.specifiers as Node[]) {
              if (spec.imported?.name === 'test' || spec.imported?.name === 'it') testNames.add(spec.local.name as string);
            }
          }
          const declaration = statement.type === 'ExportNamedDeclaration' ? (statement.declaration as Node | null) : statement;
          if (declaration?.type !== 'VariableDeclaration') continue;
          for (const declarator of declaration.declarations as Node[]) {
            if (declarator.id.type !== 'Identifier') continue;
            const init = unwrap(declarator.init as Node);
            if (isTestRoot(init)) testNames.add(declarator.id.name as string);
            if (declaration.kind === 'const' && init?.type === 'ArrayExpression' && (init.elements as unknown[]).length > 0) nonEmpty.add(declarator.id.name as string);
          }
        }
      },
      CallExpression(node: Node) {
        const callee = node.callee as Node;
        if (isStep(node)) {
          const body = functionArg(node);
          if (body && body.body?.type === 'BlockStatement') walk(body.body as Node, false);
          return;
        }
        const direct = callee.type === 'Identifier' && testNames.has(callee.name as string);
        const only = callee.type === 'MemberExpression' && callee.property?.name === 'only' && callee.object.type === 'Identifier' && testNames.has(callee.object.name as string);
        if (!direct && !only) return;
        const body = functionArg(node);
        if (!body) return;
        if (body.body?.type !== 'BlockStatement') {
          if (!asserts(body.body as Node)) report(node, 'conditional');
          return;
        }
        walk(body.body as Node, false);
        const before = reporting;
        reporting = false;
        const ends = walk(body.body as Node, false);
        reporting = before;
        if (!ends) report(node, 'conditional');
      },
    };
  },
};
