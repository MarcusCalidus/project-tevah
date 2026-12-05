import { dirname, relative, resolve, sep } from 'node:path';

/**
 * The table "What may import what" of docs/development.md as an ESLint rule.
 * A file's layer is the folder under `src/` (or `tools/campaign`); an import
 * is resolved to a layer too, and must be on the layer's list.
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
  | 'other';

/** Layers a layer may import from (itself is always allowed). `app` and `other` may import everything. */
export const ALLOWED: Readonly<Record<Exclude<Layer, 'app' | 'other'>, readonly Layer[]>> = {
  sim: [],
  content: ['sim'],
  lang: [],
  i18n: ['lang', 'content'],
  art: ['sim'],
  audio: ['sim'],
  render: ['sim', 'art', 'i18n'],
  ui: ['sim', 'i18n', 'content', 'app'],
  campaign: ['sim'],
};

/** Packages (besides relative files) a layer may import. Everything else, including `node:` modules, is refused. */
const PACKAGES: Readonly<Partial<Record<Layer, readonly string[]>>> = {
  art: ['pixi.js'],
  audio: [],
  render: ['pixi.js'],
  app: ['pixi.js'],
  campaign: ['node:'],
};

export function layerOf(path: string, root: string): Layer {
  const rel = relative(root, path).split(sep);
  if (rel[0] === 'src') {
    const name = rel[1];
    switch (name) {
      case 'sim':
      case 'content':
      case 'lang':
      case 'i18n':
      case 'art':
      case 'audio':
      case 'render':
      case 'ui':
      case 'app':
        return name;
    }
  }
  if (rel[0] === 'tools' && rel[1] === 'campaign') return 'campaign';
  return 'other';
}

export interface Violation {
  readonly message: string;
}

/** Checks one import. `file` is the importing file's absolute path. */
export function checkImport(specifier: string, file: string, root: string): Violation | undefined {
  const from = layerOf(file, root);
  if (from === 'other') return undefined;

  const isRelative = specifier.startsWith('.');
  if (!isRelative) {
    const allowed = from === 'app' ? undefined : (PACKAGES[from] ?? []);
    if (allowed && !allowed.some((p) => (p.endsWith(':') ? specifier.startsWith(p) : specifier === p || specifier.startsWith(`${p}/`)))) {
      return { message: `Layer "${from}" must not import the package "${specifier}" (docs/development.md, "What may import what").` };
    }
    return undefined;
  }

  const target = resolve(dirname(file), specifier);
  const to = layerOf(target, root);
  if (to === 'other') {
    return from === 'app' ? undefined : { message: `Layer "${from}" must not import "${specifier}", which is outside the layers it may use.` };
  }
  if (to === from) {
    return undefined;
  }
  if (from === 'app') return checkIndexOnly(to, target, root);
  if (!ALLOWED[from].includes(to)) {
    return { message: `Layer "${from}" must not import from layer "${to}" (docs/development.md, "What may import what").` };
  }
  if (from === 'ui' && to === 'app' && !/controller-interface(\.ts)?$/.test(target)) {
    return { message: 'Layer "ui" may import only the controller\'s interface (src/app/controller-interface.ts) from "app".' };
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

interface ImportLike {
  source: { value: unknown };
}

const rule = {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: { forbidden: '{{ message }}' },
  },
  create(context: {
    filename: string;
    cwd: string;
    report: (d: { node: unknown; messageId: string; data: Record<string, string> }) => void;
  }) {
    const check = (node: ImportLike) => {
      const value = node.source.value;
      if (typeof value !== 'string') return;
      const violation = checkImport(value, context.filename, context.cwd);
      if (violation) context.report({ node, messageId: 'forbidden', data: { message: violation.message } });
    };
    return {
      ImportDeclaration: check,
      ExportAllDeclaration: check,
      ExportNamedDeclaration(node: ImportLike) {
        if (node.source) check(node);
      },
      ImportExpression(node: { source: { type: string; value?: unknown } }) {
        if (node.source.type === 'Literal') check({ source: { value: node.source.value } });
      },
    };
  },
};

export default rule;
