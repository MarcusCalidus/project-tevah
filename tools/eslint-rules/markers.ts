import type { Node, RuleContext } from './ast.ts';

/**
 * The four marker characters of the pseudo-language (⟦ ⟧ ⟪ ⟫) belong to `src/i18n/index.ts`. A string in other
 * code that holds one could fake "this came from the translation" in the browser test. The config turns this
 * rule off for that one file.
 */
const MARKERS = /[⟦⟧⟪⟫]/;

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: { marker: 'The pseudo-language marker characters are produced by src/i18n/index.ts only; do not write them in a string.' },
  },
  create(context: RuleContext) {
    return {
      Literal(node: Node) {
        if (typeof node.value === 'string' && MARKERS.test(node.value)) context.report({ node, messageId: 'marker' });
      },
      TemplateElement(node: Node) {
        if (MARKERS.test((node.value?.raw as string | undefined) ?? '')) context.report({ node, messageId: 'marker' });
      },
    };
  },
};
