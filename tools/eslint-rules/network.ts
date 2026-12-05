import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * The game makes no network request of its own (CONTRIBUTING section 4): no fetch,
 * XMLHttpRequest, WebSocket, EventSource, sendBeacon, and no import of an http(s) address.
 * The ban covers the identifier and the property, so `window.fetch` and `globalThis.fetch` are found too.
 */

const GLOBALS = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']);
const PROPERTIES = new Set([...GLOBALS, 'sendBeacon']);
const REMOTE = /^\s*(?:https?:)?\/\//i;

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      network: '"{{ name }}" is a network request. The game makes none of its own (CONTRIBUTING section 4).',
      remote: 'Do not import from a remote address ("{{ name }}").',
    },
  },
  create(context: RuleContext) {
    const remote = (node: Node, source: Node | null | undefined) => {
      const value = staticString(source);
      if (value !== undefined && REMOTE.test(value)) context.report({ node, messageId: 'remote', data: { name: value } });
    };
    return {
      Identifier(node: Node) {
        const name = node.name as string;
        if (!GLOBALS.has(name)) return;
        const parent = node.parent;
        // A property name is judged by MemberExpression below; a key in an object literal is not a use.
        if (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if (parent?.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) return;
        if (parent?.type?.startsWith('TS')) return;
        context.report({ node, messageId: 'network', data: { name } });
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name !== undefined && PROPERTIES.has(name)) context.report({ node, messageId: 'network', data: { name } });
      },
      ImportExpression(node: Node) {
        remote(node, node.source);
      },
      ImportDeclaration(node: Node) {
        remote(node, node.source);
      },
      ExportAllDeclaration(node: Node) {
        remote(node, node.source);
      },
      ExportNamedDeclaration(node: Node) {
        if (node.source) remote(node, node.source);
      },
    };
  },
};
