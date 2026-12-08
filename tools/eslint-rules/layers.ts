import { dirname, relative, resolve, sep } from 'node:path';
import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * The table "What may import what" of docs/development.md as an ESLint rule.
 * A file's layer is the folder under `src/` (or `tools/campaign`); an import
 * is resolved to a layer too, and must be on the layer's list. A folder under
 * `src/` that is not in the table is an error, not a free-for-all.
 */

export type Layer =
  | 'sim'
  | 'content'
  | 'lang'
  | 'i18n'
  | 'art'
  | 'audio'
  | 'render'
  | 'ui'
  | 'app'
  | 'campaign'
  /** A folder or file under `src/` that the table does not list. */
  | 'unknown'
  /** Everything outside `src/` and `tools/campaign`. */
  | 'other';

type Restricted = Exclude<Layer, 'app' | 'other' | 'unknown'>;

/** Layers a layer may import from (itself is always allowed). `app` and `other` may import everything. */
export const ALLOWED: Readonly<Record<Restricted, readonly Layer[]>> = {
  sim: [],
  content: ['sim'],
  lang: [],
  i18n: ['lang', 'content', 'sim'],
  art: ['sim'],
  audio: ['sim'],
  render: ['sim', 'art', 'i18n'],
  ui: ['sim', 'i18n', 'content', 'app'],
  campaign: ['sim'],
};

/** Packages (besides relative files) a layer may import. Everything else, including `node:` modules, is refused. */
const PACKAGES: Readonly<Partial<Record<Layer, readonly string[]>>> = {
  art: ['pixi.js', 'three'],
  audio: [],
  render: ['pixi.js', 'three'],
  app: ['pixi.js', 'three'],
  campaign: ['node:'],
};

const SRC_LAYERS: readonly Layer[] = ['sim', 'content', 'lang', 'i18n', 'art', 'audio', 'render', 'ui', 'app'];

export function layerOf(path: string, root: string): Layer {
  const rel = relative(root, path).split(sep);
  if (rel[0] === 'src') {
    const name = rel[1];
    const known = SRC_LAYERS.find((layer) => layer === name);
    return known ?? 'unknown';
  }
  if (rel[0] === 'tools' && rel[1] === 'campaign') return 'campaign';
  return 'other';
}

function isRestricted(layer: Layer): layer is Restricted {
  return layer !== 'app' && layer !== 'other' && layer !== 'unknown';
}

export interface Violation {
  readonly message: string;
}

/** The violation of a file that sits under `src/` outside every layer of the table, if it does. */
export function checkFileLayer(file: string, root: string): Violation | undefined {
  if (layerOf(file, root) !== 'unknown') return undefined;
  return {
    message:
      'This file is under src/ but not in a layer of the table in docs/development.md. ' +
      `Use one of: ${SRC_LAYERS.join(', ')}; or add the layer to the table and to tools/eslint-rules/layers.ts.`,
  };
}

/** Checks one import. `file` is the importing file's absolute path; `root` the folder of the ESLint config. */
export function checkImport(specifier: string, file: string, root: string): Violation | undefined {
  const from = layerOf(file, root);
  if (from === 'other' || from === 'unknown') return undefined;

  if (specifier.startsWith('/')) {
    // Vite reads "/src/x.ts" as a path from the project root; an absolute file path is used as it is.
    const target = specifier.startsWith(`${root}/`) || specifier.startsWith(`${root}${sep}`) ? specifier : resolve(root, `.${specifier}`);
    return checkTarget(from, specifier, target, root);
  }
  if (!specifier.startsWith('.')) {
    const allowed = from === 'app' ? undefined : (PACKAGES[from] ?? []);
    if (allowed && !allowed.some((p) => (p.endsWith(':') ? specifier.startsWith(p) : specifier === p || specifier.startsWith(`${p}/`)))) {
      return { message: `Layer "${from}" must not import the package "${specifier}" (docs/development.md, "What may import what").` };
    }
    return undefined;
  }
  return checkTarget(from, specifier, resolve(dirname(file), specifier), root);
}

/** Checks one `import.meta.glob` pattern the same way. */
export function checkGlob(pattern: string, file: string, root: string): Violation | undefined {
  const from = layerOf(file, root);
  if (from === 'other' || from === 'unknown') return undefined;
  if (pattern.startsWith('!')) return undefined;
  if (!pattern.startsWith('.') && !pattern.startsWith('/')) {
    return from === 'app' ? undefined : { message: `Layer "${from}" must not glob "${pattern}": only relative patterns can be checked.` };
  }
  const segments = pattern.split('/');
  const fixed: string[] = [];
  let i = 0;
  for (; i < segments.length; i++) {
    const segment = segments[i] as string;
    if (/[*?[\]{}()!+@]/.test(segment)) break;
    fixed.push(segment);
  }
  if (segments.slice(i).some((segment) => segment.includes('..'))) {
    return { message: `Layer "${from}" must not glob "${pattern}": a pattern that climbs out of its fixed folder cannot be checked.` };
  }
  const base = fixed.join('/');
  const target = pattern.startsWith('/') ? resolve(root, base.slice(1) || '.') : resolve(dirname(file), base || '.');
  return checkTarget(from, pattern, target, root);
}

function checkTarget(from: Layer, specifier: string, target: string, root: string): Violation | undefined {
  const to = layerOf(target, root);
  if (to === 'unknown') {
    return { message: `"${specifier}" is under src/ but not in a layer of the table (docs/development.md).` };
  }
  if (to === 'other') {
    return from === 'app' ? undefined : { message: `Layer "${from}" must not import "${specifier}", which is outside the layers it may use.` };
  }
  if (to === from) {
    return undefined;
  }
  if (from === 'app') return checkIndexOnly(to, target, root);
  if (!isRestricted(from)) return undefined;
  if (!ALLOWED[from].includes(to)) {
    return { message: `Layer "${from}" must not import from layer "${to}" (docs/development.md, "What may import what").` };
  }
  if (from === 'ui' && to === 'app' && !/(controller|rt)-interface(\.ts)?$/.test(target)) {
    return { message: 'Layer "ui" may import only the controllers\' interfaces (src/app/controller-interface.ts, src/app/rt-interface.ts) from "app".' };
  }
  return checkIndexOnly(to, target, root);
}

/** Everything outside `src/sim` reaches it through `src/sim/index.ts` only. */
function checkIndexOnly(to: Layer, target: string, root: string): Violation | undefined {
  if (to !== 'sim') return undefined;
  const index = resolve(root, 'src', 'sim', 'index');
  if (target === index || target === `${index}.ts`) return undefined;
  return { message: 'Other layers import from src/sim/index.ts only, not from a file inside src/sim.' };
}

interface Options {
  /** The folder that holds the ESLint config; layers are resolved against it, not against the working folder. */
  readonly root?: string;
}

const rule = {
  meta: {
    type: 'problem' as const,
    schema: [{ type: 'object', properties: { root: { type: 'string' } }, additionalProperties: false }],
    messages: { forbidden: '{{ message }}' },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const root = options.root ?? resolve(import.meta.dirname, '..', '..');
    const file = context.filename;
    const from = layerOf(file, root);
    const flag = (node: Node, violation: Violation | undefined) => {
      if (violation) context.report({ node, messageId: 'forbidden', data: { message: violation.message } });
    };
    /** A path that is computed at run time cannot be checked; the restricted layers must not use one. */
    const unchecked = (node: Node, what: string) => {
      if (isRestricted(from)) flag(node, { message: `Layer "${from}" must not use ${what} with a computed path: the layer rule cannot check it.` });
    };
    const checkSource = (node: Node) => {
      const value = node.source?.value;
      if (typeof value === 'string') flag(node, checkImport(value, file, root));
    };
    const checkDynamic = (node: Node, argument: Node | undefined, what: string) => {
      const value = staticString(argument);
      if (value === undefined) unchecked(node, what);
      else flag(node, checkImport(value, file, root));
    };

    return {
      Program(node: Node) {
        flag(node, checkFileLayer(file, root));
      },
      ImportDeclaration: checkSource,
      ExportAllDeclaration: checkSource,
      ExportNamedDeclaration(node: Node) {
        if (node.source) checkSource(node);
      },
      ImportExpression(node: Node) {
        checkDynamic(node, node.source, 'import()');
      },
      TSImportType(node: Node) {
        // typescript-eslint renamed `argument` to `source`; read the new name first to avoid its warning.
        const source = (node.source ?? node.argument) as Node | undefined;
        checkDynamic(node, source?.type === 'TSLiteralType' ? source.literal : source, 'import()');
      },
      NewExpression(node: Node) {
        const callee = node.callee as Node;
        if (callee.type !== 'Identifier') return;
        const first = node.arguments[0] as Node | undefined;
        /** A path in a string that has no scheme: Vite reads it relative to the file, like an import. */
        const asImport = (value: string): string => (/^(?:\.|\/)/.test(value) ? value : `./${value}`);
        const withScheme = (value: string): boolean => /^[a-z][a-z0-9+.-]*:|^\/\//i.test(value);
        if (callee.name === 'URL') {
          // new URL('../x', import.meta.url) is an import to Vite.
          const base = node.arguments[1] as Node | undefined;
          const isBase = base?.type === 'MemberExpression' && base.object?.type === 'MetaProperty' && propertyName(base) === 'url';
          if (!isBase) return;
          const value = staticString(first);
          if (value === undefined) unchecked(node, 'new URL(..., import.meta.url)');
          else if (!withScheme(value)) flag(node, checkImport(asImport(value), file, root));
        } else if (callee.name === 'Worker' || callee.name === 'SharedWorker') {
          if (first?.type === 'NewExpression') return; // new Worker(new URL(...)): the URL is checked on its own
          const value = staticString(first);
          if (value === undefined) unchecked(node, `new ${callee.name as string}()`);
          else if (!withScheme(value)) flag(node, checkImport(asImport(value), file, root));
        }
      },
      CallExpression(node: Node) {
        const callee = node.callee as Node;
        if (callee.type === 'Identifier' && callee.name === 'require') {
          checkDynamic(node, node.arguments[0], 'require()');
          return;
        }
        if (
          callee.type === 'MemberExpression' &&
          callee.object?.type === 'MetaProperty' &&
          callee.object.meta?.name === 'import' &&
          callee.object.property?.name === 'meta' &&
          (propertyName(callee) === 'glob' || propertyName(callee) === 'globEager')
        ) {
          const first = node.arguments[0] as Node | undefined;
          const patterns: (string | undefined)[] =
            first?.type === 'ArrayExpression' ? (first.elements as Node[]).map((e) => staticString(e)) : [staticString(first)];
          if (patterns.length === 0 || patterns.some((p) => p === undefined)) {
            unchecked(node, 'import.meta.glob');
            return;
          }
          for (const pattern of patterns) if (pattern !== undefined) flag(node, checkGlob(pattern, file, root));
        }
      },
    };
  },
};

export default rule;
