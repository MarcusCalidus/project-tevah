import type { Node, RuleContext } from './ast.ts';

/**
 * What the plain `no-restricted-*` rules cannot see in `src/sim`: the global `Math`
 * may be used only as `Math.<something but random>`, never aliased, passed around,
 * destructured or reached through `Reflect.get(Math, ...)`; and `Function` may not be
 * called or constructed, since that is `eval` under another name.
 */

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      math: 'Use Math only as Math.<name> (never Math.random, never an alias or a destructuring): every random draw comes from the campaign seed.',
      func: 'Function() and new Function() compile code at run time; src/sim does not do that.',
    },
  },
  create(context: RuleContext) {
    return {
      Identifier(node: Node) {
        const parent = node.parent;
        if (!parent || parent.type.startsWith('TS')) return;
        if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) return;
        if (parent.type === 'MethodDefinition' || parent.type === 'PropertyDefinition') {
          if (parent.key === node && !parent.computed) return;
        }
        if (node.name === 'Math') {
          const usedAsNamespace =
            parent.type === 'MemberExpression' &&
            parent.object === node &&
            !parent.computed &&
            parent.property?.type === 'Identifier' &&
            parent.property.name !== 'random';
          if (!usedAsNamespace) context.report({ node, messageId: 'math' });
        } else if (node.name === 'Function') {
          context.report({ node, messageId: 'func' });
        }
      },
    };
  },
};
