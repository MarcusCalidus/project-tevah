import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { propertyName } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * A skipped test is a check that does not run (CLAUDE.md: "Never weaken, skip or delete a check"). So
 * `it.skip`, `it.todo`, `it.skipIf`, `it.runIf`, `describe.skip`, `test.skip`, `test.fixme`, `test.describe.skip`,
 * `ctx.skip()`, `info.fixme()` and `x.fail()` on any identifier inside `tests/`, `it.fails`, and the old `xit`, `xtest`, `xdescribe` fail lint. A left-over `.only` is refused by the
 * Vitest and Playwright configs.
 *
 * The one way to allow a skip: a comment on the line directly before it that names an entry of docs/progress.md
 * in quotes, for example
 *
 *     // allowed skip, docs/progress.md: "Open questions for Marco"
 *     it.skip('does the thing', ...)
 *
 * The quoted text (at least eight characters) must occur in docs/progress.md, so that the reason is written
 * down where the lead reads it.
 */

const ROOTS = new Set(['it', 'test', 'describe', 'suite', 'bench', 'testInfo']);
const SKIPS = new Set(['skip', 'todo', 'skipIf', 'runIf', 'fixme', 'fails']);
/** Called on any identifier inside tests/ (`ctx.skip()`, `info.fixme()`, `test.fail()`): the parameter may have any name. */
const CALLED_SKIPS = new Set(['skip', 'fixme', 'fail']);
const OLD = new Set(['xit', 'xtest', 'xdescribe']);
const TEST_MODULES = /^(?:vitest|@playwright\/test|(?:\.\.?\/)+(?:[\w-]+\/)*fixtures(?:\.ts)?)$/;
const ALLOWANCE = /docs\/progress\.md\W+"([^"]{8,})"/;

interface Options {
  readonly root?: string;
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [{ type: 'object', properties: { root: { type: 'string' } }, additionalProperties: false }],
    messages: {
      skipped: '"{{ name }}" skips a test. A skipped test is a check that does not run. To allow one, put a comment on the line before that names an entry of docs/progress.md: // allowed skip, docs/progress.md: "<entry>".',
    },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const root = options.root ?? resolve(import.meta.dirname, '..', '..');
    const names = new Set(ROOTS);
    const inTests = relative(root, context.filename).split(sep)[0] === 'tests';
    const progressPath = join(root, 'docs', 'progress.md');
    const progress = existsSync(progressPath) ? readFileSync(progressPath, 'utf8') : '';

    const allowed = (node: Node): boolean => {
      const line = node.loc.start.line as number;
      return context.sourceCode.getAllComments().some((comment) => {
        if (comment.loc.end.line !== line - 1) return false;
        const entry = ALLOWANCE.exec(comment.value)?.[1];
        return entry !== undefined && progress.includes(entry);
      });
    };
    const rootOf = (node: Node): string | undefined => {
      let current: Node = node;
      while (current.type === 'MemberExpression' || current.type === 'CallExpression') {
        current = (current.type === 'MemberExpression' ? current.object : current.callee) as Node;
      }
      return current.type === 'Identifier' ? (current.name as string) : undefined;
    };
    const report = (node: Node, name: string) => {
      if (!allowed(node)) context.report({ node, messageId: 'skipped', data: { name } });
    };

    return {
      ImportDeclaration(node: Node) {
        if (!TEST_MODULES.test(node.source?.value as string)) return;
        for (const spec of node.specifiers as Node[]) {
          const imported = spec.imported?.name as string | undefined;
          if (imported && ROOTS.has(imported)) names.add(spec.local.name as string);
        }
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name === undefined || !(SKIPS.has(name) || CALLED_SKIPS.has(name))) return;
        const root = rootOf(node.object as Node);
        if (root !== undefined && names.has(root)) {
          report(node, `${root}...${name}`);
          return;
        }
        const called = node.parent?.type === 'CallExpression' && node.parent.callee === node;
        if (inTests && called && CALLED_SKIPS.has(name) && (node.object as Node).type === 'Identifier') report(node, `${root ?? '?'}.${name}()`);
      },
      Identifier(node: Node) {
        if (!OLD.has(node.name as string)) return;
        if (node.parent?.type === 'CallExpression' && node.parent.callee === node) report(node, node.name as string);
      },
    };
  },
};
