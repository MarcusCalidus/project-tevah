import type { Node, RuleContext } from './ast.ts';

/**
 * In `tests/e2e/`, `test` and `expect` come from the shared fixture file (`tests/e2e/fixtures.ts`), not from
 * `@playwright/test`. The fixture installs the recorder that judges text appearing later in every test; a spec
 * that imports `test` from Playwright directly would run without it. The config turns this rule off for
 * `fixtures.ts` itself and for `pseudo-check.ts`, which needs only `expect` and is itself re-exported by the fixture.
 * Type imports (`Page`) and other names (`chromium`) are fine.
 */
const PLAYWRIGHT = /^(?:@playwright\/test|playwright\/test)$/;
const GUARDED = new Set(['test', 'expect', 'default']);

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      fixture: 'Import "{{ name }}" from the shared fixture (./fixtures.ts), not from Playwright: the fixture installs the recorder of late text in every test.',
    },
  },
  create(context: RuleContext) {
    const source = (node: Node) => typeof node.source?.value === 'string' && PLAYWRIGHT.test(node.source.value as string);
    return {
      ImportDeclaration(node: Node) {
        if (!source(node) || node.importKind === 'type') return;
        for (const spec of node.specifiers as Node[]) {
          if (spec.importKind === 'type') continue;
          const imported = spec.type === 'ImportSpecifier' ? ((spec.imported?.name ?? spec.imported?.value) as string) : spec.type === 'ImportDefaultSpecifier' ? 'default' : '*';
          if (imported === '*' || GUARDED.has(imported)) context.report({ node: spec, messageId: 'fixture', data: { name: imported === '*' ? 'the namespace' : imported } });
        }
      },
      ExportNamedDeclaration(node: Node) {
        if (!source(node) || node.exportKind === 'type') return;
        for (const spec of node.specifiers as Node[]) {
          const name = (spec.local?.name ?? spec.local?.value) as string;
          if (GUARDED.has(name)) context.report({ node: spec, messageId: 'fixture', data: { name } });
        }
      },
      ExportAllDeclaration(node: Node) {
        if (source(node)) context.report({ node, messageId: 'fixture', data: { name: '*' } });
      },
      ImportExpression(node: Node) {
        if (source(node)) context.report({ node, messageId: 'fixture', data: { name: 'import()' } });
      },
      CallExpression(node: Node) {
        const callee = node.callee as Node;
        const arg = node.arguments?.[0] as Node | undefined;
        if (callee.type === 'Identifier' && callee.name === 'require' && typeof arg?.value === 'string' && PLAYWRIGHT.test(arg.value as string)) {
          context.report({ node, messageId: 'fixture', data: { name: 'require()' } });
        }
      },
    };
  },
};
