import { propertyName } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * The engine in real time gives the same game on every machine (docs/rtwp-rules.md section 16): in
 * `src/sim/rt` only addition, subtraction, multiplication, division and the square root, never a
 * sine, cosine, power, logarithm or another function whose last digit may differ between browsers.
 *
 * So in `src/sim/rt` every `Math.<name>` other than those below is an error (constants such as
 * `Math.PI` too), and so is the `**` operator (`**=` as well). `tevah/sim` already refuses `Math`
 * used in any other way than `Math.<name>`.
 */
export const ALLOWED_MATH = new Set(['sqrt', 'round', 'floor', 'ceil', 'trunc', 'abs', 'min', 'max', 'sign', 'imul']);

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      math: 'Math.{{ name }} may differ in its last digit between machines. In src/sim/rt use only + − × ÷ and Math.sqrt, round, floor, ceil, trunc, abs, min, max, sign, imul (docs/rtwp-rules.md section 16).',
      power: 'The ** operator may differ in its last digit between machines. In src/sim/rt multiply instead (docs/rtwp-rules.md section 16).',
    },
  },
  create(context: RuleContext) {
    return {
      MemberExpression(node: Node) {
        const object = node.object as Node;
        if (object.type !== 'Identifier' || object.name !== 'Math') return;
        const name = propertyName(node) ?? '[computed]';
        if (!ALLOWED_MATH.has(name)) context.report({ node, messageId: 'math', data: { name } });
      },
      BinaryExpression(node: Node) {
        if (node.operator === '**') context.report({ node, messageId: 'power' });
      },
      AssignmentExpression(node: Node) {
        if (node.operator === '**=') context.report({ node, messageId: 'power' });
      },
    };
  },
};
