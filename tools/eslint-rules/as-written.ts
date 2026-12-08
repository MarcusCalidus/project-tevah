import type { Node, RuleContext } from './ast.ts';

/**
 * A text shown as written in every language (`AsWritten`, src/i18n/index.ts) comes only from the credits' generated data
 * (src/ui/credits/data.ts, written by `npm run assets:doc` from the manifest, the lock file and the libraries' licence files). The type
 * is a brand; a cast could put any English sentence behind it, and the pseudo-language check would then take it for a name. So no
 * code casts to `AsWritten`, nor to the credits' data types that hold it (`CreditsData`, `CreditWork`, `CreditLibrary`,
 * `CreditLicence`), with `as` or with an angle-bracket assertion, anywhere in a type: the config turns this rule off for the
 * generated module and for the tests, which hand the screen data of their own.
 */
export const BRANDED = ['AsWritten', 'CreditsData', 'CreditWork', 'CreditLibrary', 'CreditLicence'];

/** The branded names a type annotation names anywhere inside it (`X`, `X[]`, `readonly X[]`, `Foo<X>`, `X | null`, `{ a: X }`). */
function namesIn(node: Node | null | undefined, out: string[] = []): string[] {
  if (!node || typeof node !== 'object') return out;
  if (node.type === 'TSTypeReference') {
    const name = node.typeName?.type === 'Identifier' ? node.typeName.name : node.typeName?.right?.name;
    if (typeof name === 'string' && BRANDED.includes(name)) out.push(name);
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range') continue;
    if (Array.isArray(value)) for (const item of value) namesIn(item as Node, out);
    else if (value && typeof value === 'object' && typeof (value as Node).type === 'string') namesIn(value as Node, out);
  }
  return out;
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [],
    messages: {
      cast: 'Do not cast to {{name}}: a text shown as written comes only from the generated credits data (src/ui/credits/data.ts, npm run assets:doc).',
    },
  },
  create(context: RuleContext) {
    const check = (node: Node) => {
      const [name] = namesIn(node.typeAnnotation);
      if (name) context.report({ node, messageId: 'cast', data: { name } });
    };
    return { TSAsExpression: check, TSTypeAssertion: check };
  },
};
