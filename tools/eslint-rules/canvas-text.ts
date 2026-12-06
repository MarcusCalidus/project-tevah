import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * No text drawn on the canvas, except in the one wrapper `src/render/label.ts`
 * (the config turns this rule off for that file). A browser test cannot read
 * text on a canvas, so the "no text in code" check could not see it. The wrapper
 * takes a typed text key, which the string check does see.
 */

/**
 * PixiJS classes that draw text. PixiJS is not installed yet. WHEN IT IS, the renderer agent must check this
 * list against the package's exports: `tests/unit/canvas-text-list.test.ts` fails if `pixi.js` is installed and
 * exports a name that has the word "Text" in it and is on neither this list nor PIXI_TEXT_HELPERS. Decide for each
 * new name which list it belongs on. (The list below is from the PixiJS 8 documentation, not from the package.)
 */
export const PIXI_TEXT_CLASSES: readonly string[] = [
  'Text',
  'BitmapText',
  'HTMLText',
  'SplitText',
  'SplitBitmapText',
  'AbstractText',
  'AbstractSplitText',
  'CanvasTextPipe',
  'CanvasTextSystem',
  'HTMLTextPipe',
  'HTMLTextSystem',
  'BitmapTextPipe',
];
/** Names with "Text" in them that style or measure text but draw none. Also checked by the unit test above. */
export const PIXI_TEXT_HELPERS: readonly string[] = ['TextStyle', 'HTMLTextStyle', 'TextMetrics', 'CanvasTextMetrics', 'HTMLTextRenderData', 'TextOptions'];

/**
 * three.js (decision 35: the map is 3D) has no text in its core, but its add-ons do, and several packages add more.
 * Labels on the map are DOM elements that the interface positions; nothing draws words into the 3D scene. The list is
 * from the three.js add-ons (`examples/jsm`, also reachable as `three/addons`) and the common helper packages, not from
 * the package. WHEN `three` IS INSTALLED, `tests/unit/canvas-text-list.test.ts` fails if it exports a name with the
 * word "Text" or "Font" in it that is on neither this list nor THREE_TEXT_HELPERS, and does the same for the file
 * names under `three/examples/jsm`. Decide for each new name which list it belongs on.
 */
export const THREE_TEXT_CLASSES: readonly string[] = [
  'TextGeometry',
  'TextBufferGeometry',
  'FontLoader',
  'Font',
  'TTFLoader',
  'CSS2DRenderer',
  // three r187 ships examples/jsm/webxr/Text2D.js, which puts text into the scene.
  'Text2D',
  'createText',
  'CSS3DRenderer',
  'CSS2DObject',
  'CSS3DObject',
  'CSS3DSprite',
  'TextSprite',
  'SpriteText',
  'Text',
];
/** Names with "Text" or "Font" in them that draw no text. Also checked by the unit test. */
export const THREE_TEXT_HELPERS: readonly string[] = [];
/** Packages that exist to put text into a three.js scene. */
const THREE_TEXT_PACKAGES = /^(?:troika-three-text|three-spritetext|three-mesh-ui|three-bmfont-text|three-text)(?:\/|$)/;
/** Files of three.js (or its mirrors) that put text into a scene, however they are imported. */
const THREE_TEXT_MODULE = /(?:^|\/)(?:TextGeometry|TextBufferGeometry|FontLoader|TTFLoader|CSS[23]DRenderer|CSS[23]DObject|CSS3DSprite|Text2D)(?:\.[cm]?js)?$/;

const TEXT_NAMES = new Set([...PIXI_TEXT_CLASSES, ...THREE_TEXT_CLASSES]);
const CANVAS_CONTEXT_TYPE = /^(?:Offscreen)?Canvas(?:Rendering)?Context\w*$/;
/** Names that a canvas context or the PixiJS namespace usually has, for the places where no type or `getContext` call is visible. */
const CONTEXT_NAMES = /(?:^|\.)(?:ctx|ctx2d|context2d|c2d|canvasContext|PIXI|THREE)$/;
const CANVAS_TEXT = new Set(['fillText', 'strokeText']);

const isThree = (source: string): boolean => /^three(?:\/|$)/.test(source) || /^three-stdlib(?:\/|$)/.test(source) || THREE_TEXT_PACKAGES.test(source);
const isPixi = (source: unknown): boolean => typeof source === 'string' && (/^pixi\.js(\/|$)/.test(source) || /^@pixi\//.test(source) || isThree(source));
const isPixiTextPackage = (source: string): boolean =>
  /^@pixi\/text/.test(source) || /^pixi\.js\/(.*\/)?(text|bitmap-text|html-text)/i.test(source) || THREE_TEXT_PACKAGES.test(source) || (isThree(source) && THREE_TEXT_MODULE.test(source));

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      pixiText: 'Do not draw text with PixiJS or three.js ({{ name }}); labels are DOM elements, or call label() from src/render/label.ts with a text key. A browser test cannot read canvas text.',
      canvasText: 'Do not draw text with {{ name }}; call label() from src/render/label.ts with a text key. A browser test cannot read canvas text.',
      dynamic: 'Import PixiJS and three.js statically, so that the ban on its text classes can be checked.',
      computed: 'Do not reach "{{ name }}" through a computed property name: fillText or a PixiJS or three.js text class could hide behind it. Name the member.',
    },
  },
  create(context: RuleContext) {
    const namespaces = new Set<string>();
    /** Names that hold a canvas context or the PixiJS namespace. By name, not by scope: it may over-report, never under-report. */
    const tracked = new Set<string>();
    const reportPixi = (node: Node, name: string) => context.report({ node, messageId: 'pixiText', data: { name } });
    const textOf = (node: Node | undefined): string => {
      if (!node) return '';
      // (PIXI as X)[k], ctx![k]
      if (['TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'].includes(node.type)) return textOf(node.expression as Node);
      if (node.type === 'Identifier') return node.name as string;
      if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
        const left = textOf(node.object as Node);
        return left ? `${left}.${node.property.name as string}` : (node.property.name as string);
      }
      return '';
    };
    const isTracked = (node: Node | undefined): boolean => {
      const text = textOf(node);
      return text !== '' && (tracked.has(text) || namespaces.has(text) || CONTEXT_NAMES.test(text));
    };
    const typeName = (id: Node): string | undefined => id.typeAnnotation?.typeAnnotation?.typeName?.name as string | undefined;
    const trackParams = (node: Node) => {
      for (const param of node.params as Node[]) {
        const id = param.type === 'AssignmentPattern' ? (param.left as Node) : param;
        const type = id.type === 'Identifier' ? typeName(id) : undefined;
        if (type !== undefined && CANVAS_CONTEXT_TYPE.test(type)) tracked.add(id.name as string);
      }
    };

    return {
      FunctionDeclaration: trackParams,
      FunctionExpression: trackParams,
      ArrowFunctionExpression: trackParams,
      VariableDeclarator(node: Node) {
        const id = node.id as Node;
        if (id.type !== 'Identifier') return;
        let init = node.init as Node | null | undefined;
        if (init?.type === 'AwaitExpression') init = init.argument as Node;
        const type = typeName(id);
        const fromGetContext = init?.type === 'CallExpression' && init.callee?.type === 'MemberExpression' && propertyName(init.callee as Node) === 'getContext';
        if ((type !== undefined && CANVAS_CONTEXT_TYPE.test(type)) || fromGetContext || isTracked(init ?? undefined)) tracked.add(id.name as string);
      },
      CallExpression(node: Node) {
        const callee = textOf(node.callee as Node);
        if (!['Reflect.get', 'Reflect.getOwnPropertyDescriptor', 'Reflect.apply', 'Object.getOwnPropertyDescriptor'].includes(callee)) return;
        const [target, key] = node.arguments as Node[];
        if (isTracked(target) && staticString(key) === undefined) context.report({ node, messageId: 'computed', data: { name: textOf(target) } });
      },
      ImportDeclaration(node: Node) {
        const source = node.source?.value as unknown;
        if (!isPixi(source)) return;
        if (isPixiTextPackage(source as string)) reportPixi(node, source as string);
        for (const spec of node.specifiers as Node[]) {
          if (spec.type === 'ImportSpecifier') {
            const name = (spec.imported?.name ?? spec.imported?.value) as string;
            if (TEXT_NAMES.has(name)) reportPixi(spec, name);
          } else {
            namespaces.add(spec.local.name as string);
          }
        }
      },
      ExportNamedDeclaration(node: Node) {
        if (!isPixi(node.source?.value)) return;
        for (const spec of node.specifiers as Node[]) {
          const name = (spec.local?.name ?? spec.local?.value) as string;
          if (TEXT_NAMES.has(name)) reportPixi(spec, name);
        }
      },
      ExportAllDeclaration(node: Node) {
        if (isPixi(node.source?.value)) reportPixi(node, 'export * from PixiJS');
      },
      ImportExpression(node: Node) {
        const value = staticString(node.source);
        if (value === undefined) context.report({ node, messageId: 'dynamic' });
        // A lazy import of three.js and its add-ons is fine (a loader may load late) unless it is a text module or package.
        else if (isThree(value)) {
          if (isPixiTextPackage(value)) reportPixi(node, value);
        } else if (isPixi(value)) context.report({ node, messageId: 'dynamic' });
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name === undefined) {
          if (node.computed && isTracked(node.object as Node)) context.report({ node, messageId: 'computed', data: { name: textOf(node.object as Node) } });
          return;
        }
        if (CANVAS_TEXT.has(name)) context.report({ node, messageId: 'canvasText', data: { name } });
        const object = node.object as Node;
        if (TEXT_NAMES.has(name) && object.type === 'Identifier' && namespaces.has(object.name as string)) reportPixi(node, name);
      },
      Property(node: Node) {
        // const { fillText } = ctx;  const { Text } = PIXI;  const { [k]: x } = ctx;
        if (node.parent?.type !== 'ObjectPattern') return;
        if (node.computed && staticString(node.key as Node) === undefined) {
          const init = node.parent.parent?.type === 'VariableDeclarator' ? (node.parent.parent.init as Node) : undefined;
          if (isTracked(init)) context.report({ node, messageId: 'computed', data: { name: textOf(init) } });
          return;
        }
        if (node.computed) return;
        const key = node.key as Node;
        const name = key.type === 'Identifier' ? (key.name as string) : staticString(key);
        if (name === undefined) return;
        if (CANVAS_TEXT.has(name)) context.report({ node, messageId: 'canvasText', data: { name } });
        const declarator = node.parent.parent;
        if (
          TEXT_NAMES.has(name) &&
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
