import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * No text drawn on the canvas, except in the one wrapper `src/render/label.ts`
 * (the config turns this rule off for that file). A browser test cannot read
 * text on a canvas, so the "no text in code" check could not see it. The wrapper
 * takes a typed text key, which the string check does see.
 */

const PIXI_TEXT = new Set(['Text', 'BitmapText', 'HTMLText', 'SplitText']);
const CANVAS_TEXT = new Set(['fillText', 'strokeText']);

const isPixi = (source: unknown): boolean => typeof source === 'string' && (/^pixi\.js(\/|$)/.test(source) || /^@pixi\//.test(source));
const isPixiTextPackage = (source: string): boolean => /^@pixi\/text/.test(source) || /^pixi\.js\/(.*\/)?(text|bitmap-text|html-text)/i.test(source);

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      pixiText: 'Do not draw text with PixiJS ({{ name }}); call label() from src/render/label.ts with a text key. A browser test cannot read canvas text.',
      canvasText: 'Do not draw text with {{ name }}; call label() from src/render/label.ts with a text key. A browser test cannot read canvas text.',
      dynamic: 'Import PixiJS statically, so that the ban on its text classes can be checked.',
    },
  },
  create(context: RuleContext) {
    const namespaces = new Set<string>();
    const reportPixi = (node: Node, name: string) => context.report({ node, messageId: 'pixiText', data: { name } });

    return {
      ImportDeclaration(node: Node) {
        const source = node.source?.value as unknown;
        if (!isPixi(source)) return;
        if (isPixiTextPackage(source as string)) reportPixi(node, source as string);
        for (const spec of node.specifiers as Node[]) {
          if (spec.type === 'ImportSpecifier') {
            const name = (spec.imported?.name ?? spec.imported?.value) as string;
            if (PIXI_TEXT.has(name)) reportPixi(spec, name);
          } else {
            namespaces.add(spec.local.name as string);
          }
        }
      },
      ExportNamedDeclaration(node: Node) {
        if (!isPixi(node.source?.value)) return;
        for (const spec of node.specifiers as Node[]) {
          const name = (spec.local?.name ?? spec.local?.value) as string;
          if (PIXI_TEXT.has(name)) reportPixi(spec, name);
        }
      },
      ExportAllDeclaration(node: Node) {
        if (isPixi(node.source?.value)) reportPixi(node, 'export * from PixiJS');
      },
      ImportExpression(node: Node) {
        const value = staticString(node.source);
        if (value === undefined || isPixi(value)) context.report({ node, messageId: 'dynamic' });
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name === undefined) return;
        if (CANVAS_TEXT.has(name)) context.report({ node, messageId: 'canvasText', data: { name } });
        const object = node.object as Node;
        if (PIXI_TEXT.has(name) && object.type === 'Identifier' && namespaces.has(object.name as string)) reportPixi(node, name);
      },
      Property(node: Node) {
        // const { fillText } = ctx;  const { Text } = PIXI;
        if (node.parent?.type !== 'ObjectPattern' || node.computed) return;
        const key = node.key as Node;
        const name = key.type === 'Identifier' ? (key.name as string) : staticString(key);
        if (name === undefined) return;
        if (CANVAS_TEXT.has(name)) context.report({ node, messageId: 'canvasText', data: { name } });
        const declarator = node.parent.parent;
        if (
          PIXI_TEXT.has(name) &&
          declarator?.type === 'VariableDeclarator' &&
          declarator.init?.type === 'Identifier' &&
          namespaces.has(declarator.init.name as string)
        ) {
          reportPixi(node, name);
        }
      },
    };
  },
};
