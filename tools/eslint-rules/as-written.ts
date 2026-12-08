import type { Node, RuleContext } from './ast.ts';

/**
 * A text shown as written in every language (`AsWritten`, src/i18n/index.ts) comes only from the credits' generated data
 * (src/ui/credits/data.ts, written by `npm run assets:doc` from the manifest, the lock file and the libraries' licence files). The type
 * is a brand; a cast could put any English sentence behind it, and the pseudo-language check would then take it for a name. The config
 * turns this rule off for the generated module and for the tests, which hand the screen data of their own. Everywhere else it refuses:
 *
 *  1. at the call: an argument of `asWritten(...)` (under any local name it is imported as) that is not a plain read of a field
 *     (`work.by`, `library.licenceText`), or that holds a type assertion at any depth (`as`, `<T>`, `satisfies`, a non-null `!`);
 *  2. `asWritten` used other than as the callee of a call (`const show = asWritten`, handing it on as a value);
 *  3. a cast (`as`, `<T>`) to `AsWritten` or to the credits' data types that hold it (`CreditsData`, `CreditWork`, `CreditLibrary`,
 *     `CreditLicence`), under their own names or a local name they are imported as, anywhere in the type;
 *  4. a type that names one of them through another name: a type alias of one, or `typeof asWritten` in a type, outside the files
 *     that define them (src/i18n/index.ts, src/ui/credits/types.ts);
 *  5. in the credits' own folder (src/ui/credits/), any type assertion but `as const`.
 * What it cannot see: a value of type `any` (from `JSON.parse`, say) read through a field and handed to `asWritten`, since `any` needs
 * no cast; the TypeScript settings and the review are the guard there.
 */
export const BRANDED = ['AsWritten', 'CreditsData', 'CreditWork', 'CreditLibrary', 'CreditLicence'];
const ASSERTIONS = new Set(['TSAsExpression', 'TSTypeAssertion', 'TSSatisfiesExpression', 'TSNonNullExpression']);
/** The files that define the brand and the credits' types, where naming them in a type is their definition. */
const DEFINING = /(?:^|\/)src\/(?:i18n\/index\.ts|ui\/credits\/types\.ts)$/;
const CREDITS_FOLDER = /(?:^|\/)src\/ui\/credits\//;

function children(node: Node): Node[] {
  const out: Node[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    if (Array.isArray(value)) for (const item of value) if (item && typeof item === 'object' && typeof (item as Node).type === 'string') out.push(item as Node);
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as Node).type === 'string') out.push(value as Node);
  }
  return out;
}

/** Every node of a subtree. */
function walk(node: Node, visit: (node: Node) => void): void {
  visit(node);
  for (const child of children(node)) walk(child, visit);
}

/** A plain read of a field: `a.b`, `a.b.c`, `a['b']` with a literal key, rooted at a name. */
function isFieldRead(node: Node): boolean {
  if (node.type !== 'MemberExpression' || node.optional) return false;
  if (node.computed && node.property?.type !== 'Literal') return false;
  const object = node.object as Node;
  return object.type === 'Identifier' || isFieldRead(object);
}

const isConst = (node: Node): boolean =>
  node.type === 'TSAsExpression' && node.typeAnnotation?.type === 'TSTypeReference' && node.typeAnnotation.typeName?.type === 'Identifier' && node.typeAnnotation.typeName.name === 'const';

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      cast: 'Do not cast to {{name}}: a text shown as written comes only from the generated credits data (src/ui/credits/data.ts, npm run assets:doc).',
      argument: 'The argument of asWritten() is a plain read of a field of the generated credits data (work.by), with no cast, satisfies or ! in it.',
      handed: 'asWritten is only called, never handed on as a value.',
      alias: 'Do not name {{name}} through another type: write the type itself, so that a cast to it can be seen.',
      folder: 'No type assertion in the credits\' folder (only "as const"): its texts come from the generated data as they are typed.',
    },
  },
  create(context: RuleContext) {
    const filename = context.filename.replace(/\\/g, '/');
    const defining = DEFINING.test(filename);
    const inFolder = CREDITS_FOLDER.test(filename);
    /** The local names of `asWritten` and of the branded types, as this file imports them. */
    const callees = new Set(['asWritten']);
    const branded = new Map(BRANDED.map((name) => [name, name]));

    const namesIn = (node: Node | null | undefined): string[] => {
      const out: string[] = [];
      if (!node) return out;
      walk(node, (n) => {
        if (n.type === 'TSTypeReference') {
          const name = n.typeName?.type === 'Identifier' ? n.typeName.name : n.typeName?.right?.name;
          if (typeof name === 'string' && branded.has(name)) out.push(branded.get(name) as string);
        }
        if (n.type === 'TSTypeQuery' && n.exprName?.type === 'Identifier' && callees.has(n.exprName.name)) out.push('asWritten');
      });
      return out;
    };

    const cast = (node: Node) => {
      const [name] = namesIn(node.typeAnnotation);
      if (name) context.report({ node, messageId: 'cast', data: { name } });
      else if (inFolder && !isConst(node)) context.report({ node, messageId: 'folder' });
    };

    return {
      ImportSpecifier(node: Node) {
        const imported = node.imported?.name as string | undefined;
        const local = node.local?.name as string | undefined;
        if (!imported || !local) return;
        if (imported === 'asWritten') callees.add(local);
        if (BRANDED.includes(imported)) branded.set(local, imported);
      },
      TSAsExpression: cast,
      TSTypeAssertion: cast,
      TSSatisfiesExpression(node: Node) {
        if (inFolder) context.report({ node, messageId: 'folder' });
      },
      TSNonNullExpression(node: Node) {
        if (inFolder) context.report({ node, messageId: 'folder' });
      },
      TSTypeAliasDeclaration(node: Node) {
        if (defining) return;
        const [name] = namesIn(node.typeAnnotation);
        if (name) context.report({ node, messageId: 'alias', data: { name } });
      },
      TSTypeQuery(node: Node) {
        if (defining || node.parent?.type === 'TSTypeAliasDeclaration') return;
        if (node.exprName?.type === 'Identifier' && callees.has(node.exprName.name)) {
          // Inside an alias it is reported once, by the alias; elsewhere here.
          let up: Node | undefined = node.parent;
          while (up && up.type !== 'TSTypeAliasDeclaration') up = up.parent;
          if (!up) context.report({ node, messageId: 'alias', data: { name: 'asWritten' } });
        }
      },
      CallExpression(node: Node) {
        if (node.callee?.type !== 'Identifier' || !callees.has(node.callee.name)) return;
        for (const argument of node.arguments as Node[]) {
          let assertion = false;
          walk(argument, (n) => {
            if (ASSERTIONS.has(n.type)) assertion = true;
          });
          if (assertion || !isFieldRead(argument)) context.report({ node: argument, messageId: 'argument' });
        }
      },
      Identifier(node: Node) {
        if (defining || !callees.has(node.name)) return;
        const parent = node.parent;
        if (!parent) return;
        if (parent.type === 'CallExpression' && parent.callee === node) return;
        if (parent.type === 'ImportSpecifier' || parent.type === 'TSTypeQuery') return;
        if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if (parent.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) return;
        context.report({ node, messageId: 'handed' });
      },
    };
  },
};
