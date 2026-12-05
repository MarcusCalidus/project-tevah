import { relative, resolve, sep } from 'node:path';
import { propertyName } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * `import.meta.env` (and every other `import.meta` property that Vite fills in at build time) may be read in
 * one file only: `src/i18n/index.ts`, where the test-only language is switched on. The browser tests run the
 * game built with `--mode e2e`; that build must differ from the published one in that single flag
 * (tests/unit/two-builds.test.ts proves it). A second place that reads the mode would be a second difference.
 * `import.meta.url`, `.dirname`, `.filename`, `.resolve` and `.glob` are not build-time flags and stay allowed.
 */

const ALLOWED_PROPERTIES = new Set(['url', 'dirname', 'filename', 'resolve', 'glob', 'globEager']);

interface Options {
  readonly root?: string;
  /** The one file that may read `import.meta.env`, relative to the root. */
  readonly allowed?: string;
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [{ type: 'object', properties: { root: { type: 'string' }, allowed: { type: 'string' } }, additionalProperties: false }],
    messages: {
      env: '"import.meta.{{ name }}" may be read in {{ allowed }} only: the browser tests\' build must differ from the published build in one flag, and in one place.',
    },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const root = options.root ?? resolve(import.meta.dirname, '..', '..');
    const allowed = options.allowed ?? 'src/i18n/index.ts';
    if (relative(root, context.filename).split(sep).join('/') === allowed) return {};
    return {
      MetaProperty(node: Node) {
        if (node.meta?.name !== 'import' || node.property?.name !== 'meta') return;
        const parent = node.parent;
        const name = parent?.type === 'MemberExpression' && parent.object === node ? propertyName(parent) : undefined;
        if (name !== undefined && ALLOWED_PROPERTIES.has(name)) return;
        context.report({ node, messageId: 'env', data: { name: name ?? '*', allowed } });
      },
    };
  },
};
