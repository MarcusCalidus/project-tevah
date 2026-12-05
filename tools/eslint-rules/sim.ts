import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * What the plain `no-restricted-*` rules cannot see in `src/sim`: the global `Math`
 * may be used only as `Math.<something but random>`, never aliased, passed around,
 * destructured or reached through `Reflect.get(Math, ...)`; and `Function` may not be
 * called or constructed, since that is `eval` under another name.
 *
 * Also refused: the way to the Function constructor through `.constructor` (and `__proto__`), also as a
 * string; and the methods whose result depends on the machine's language: `localeCompare`,
 * `toLocaleString` and the other `toLocale*` methods. Text is compared by code point, numbers are formatted
 * by the i18n layer outside `src/sim`.
 */

/** Methods and properties that read the machine's language or reach `Function` by the back door. */
export const FORBIDDEN_MEMBERS = new Set([
  'constructor',
  '__proto__',
  'localeCompare',
  'toLocaleString',
  'toLocaleLowerCase',
  'toLocaleUpperCase',
  'toLocaleDateString',
  'toLocaleTimeString',
]);


export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      math: 'Use Math only as Math.<name> (never Math.random, never an alias or a destructuring): every random draw comes from the campaign seed.',
      func: 'Function() and new Function() compile code at run time; src/sim does not do that.',
      member: '"{{ name }}" is not allowed in src/sim: it reaches the Function constructor, or depends on the language of the machine. Compare text by code point.',
    },
  },
  create(context: RuleContext) {
    const member = (node: Node, name: string | undefined) => {
      if (name !== undefined && FORBIDDEN_MEMBERS.has(name)) context.report({ node, messageId: 'member', data: { name } });
    };
    return {
      MemberExpression(node: Node) {
        member(node, propertyName(node));
      },
      Property(node: Node) {
        // const { localeCompare } = '';  const { ['constructor']: F } = f;
        if (node.parent?.type !== 'ObjectPattern') return;
        const key = node.key as Node;
        member(node, node.computed ? staticString(key) : key.type === 'Identifier' ? (key.name as string) : staticString(key));
      },
      Literal(node: Node) {
        // Reflect.get(f, 'constructor'), Object.getOwnPropertyDescriptor(f, '__proto__')
        if (node.parent?.type === 'MemberExpression' && node.parent.property === node) return;
        if (node.parent?.type === 'Property' && node.parent.key === node && !node.parent.computed) return;
        if (typeof node.value === 'string' && (node.value === 'constructor' || node.value === '__proto__')) {
          context.report({ node, messageId: 'member', data: { name: node.value } });
        }
      },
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
