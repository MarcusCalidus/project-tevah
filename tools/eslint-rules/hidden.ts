import { resolve } from 'node:path';
import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';
import { layerOf } from './layers.ts';

/**
 * Hidden values stay hidden (docs/tier1-rules.md section 21, CONTRIBUTING section 5).
 *
 * `playerView(state)` is the state without the hidden values (the unity number, the violence level, hidden durations).
 * The interface and the map work from that view only. `src/app` is the one layer that holds the campaign. So, in
 * `src/ui`, `src/render`, `src/art` and `src/audio`:
 *  - the types and functions that hold or advance the whole state may not be imported from anywhere (a re-export from
 *    another file counts): `HOLDERS`;
 *  - a property that is hidden may not be read, named in a destructuring, or indexed: `HIDDEN_PROPERTIES`.
 *
 * The engine in real time: `rtEngine` (what makes and advances its state) and the `Rt…` types that hold its state are
 * holders; `rt` (the calendar, the geometry, the ways and the id list) is allowed.
 *
 * Allowed from the simulation: `PlayerView`, the id lists, the map, the question functions (they take a `Source`).
 * `tests/unit/lint-hidden.test.ts` proves that every name below is a real export of `src/sim/index.ts`.
 */

/** Exports of `src/sim/index.ts` that need the whole state or campaign, or make one. */
export const HOLDERS: readonly string[] = [
  // The state and the campaign.
  'GameState',
  'Campaign',
  'LoadResult',
  // Making and changing them (the season engine's `newCampaign`, `endSeason`, `resolveSeason` and the rest were deleted in step 32d).
  'newGame',
  'setDesign',
  'serializeCampaign',
  'deserializeCampaign',
  // Prepared states: `fixtureState` and `fixtureCampaign` are no longer exports of the index (step 32d's review: their records
  // stay out of the page's import graph); they are read from src/sim/fixtures.ts, which no other layer may import (`tevah/layers`).
  // Step 32a: a fixture's recorded campaign, as the text of a stored game.
  'fixtureText',
  // The engine in real time (step 18): what makes and advances its state, the state itself, the region with its
  // hidden `changeAt`, and the results that carry a state.
  'rtEngine',
  'RtState',
  'RtRegion',
  'RtTickResult',
  'RtActResult',
  // Step 21: the campaign in real time with its restore points, and the results that carry it.
  'RtCampaign',
  'RtCampaignTickResult',
  'RtCampaignActResult',
  'RtLoadResult',
  'rtSaves',
];

/**
 * Properties that exist only on the full state. `unity` and `violence` are not here: PlayerView has `unity` (the word)
 * and `prepared.violence` (yes or no), which the interface shows. The unity number and the violence level are reached
 * through the full state only, and the imports above keep that type out of these layers.
 */
export const HIDDEN_PROPERTIES: readonly string[] = [
  'safeAfter',
  'preparedUntil',
  'lastWarnTurn',
  'changeAt',
  'lastWarnSeason',
  // The engine in real time (step 20): the runs of neglected seasons and the season's yes or no for
  // work near a settlement. Until when the household is prepared and the season of the last warning
  // keep the names above (`preparedUntil`, `lastWarnSeason`, also on each member).
  'worshipNeglect',
  'restNeglect',
  'nearSettlement',
];

const HOLDER_SET = new Set(HOLDERS);
const HIDDEN_SET = new Set(HIDDEN_PROPERTIES);
const SIM_INDEX = /(?:^|\/)sim(?:\/index(?:\.ts)?)?$/;

interface Options {
  readonly root?: string;
}

const rule = {
  meta: {
    type: 'problem' as const,
    schema: [{ type: 'object', properties: { root: { type: 'string' } }, additionalProperties: false }],
    messages: {
      holder: '"{{ name }}" holds or advances the whole state, hidden values included. The interface and the map work from PlayerView (playerView(state)); only src/app holds the campaign.',
      hidden: 'Do not read "{{ name }}": it exists on the full state only (docs/tier1-rules.md section 21). Work from PlayerView.',
      wholeSim: 'Do not re-export the whole simulation ("export *"): it includes the state and the campaign. Name what you export.',
    },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const root = options.root ?? resolve(import.meta.dirname, '..', '..');
    const layer = layerOf(context.filename, root);
    // src/i18n may import the simulation's id types (for the key tables), so it is held to the same rule.
    if (layer !== 'ui' && layer !== 'render' && layer !== 'art' && layer !== 'audio' && layer !== 'i18n') return {};

    const namespaces = new Set<string>();
    const holder = (node: Node, name: string) => context.report({ node, messageId: 'holder', data: { name } });
    const hidden = (node: Node, name: string) => context.report({ node, messageId: 'hidden', data: { name } });
    const nameOf = (node: Node | undefined): string | undefined => (node?.type === 'Identifier' ? (node.name as string) : staticString(node));
    const isImportInit = (init: Node | null | undefined): boolean => init?.type === 'ImportExpression' || (init?.type === 'AwaitExpression' && init.argument?.type === 'ImportExpression');

    return {
      ImportDeclaration(node: Node) {
        for (const spec of node.specifiers as Node[]) {
          if (spec.type === 'ImportSpecifier') {
            const name = nameOf(spec.imported as Node);
            if (name !== undefined && HOLDER_SET.has(name)) holder(spec, name);
          } else if (spec.type === 'ImportNamespaceSpecifier') {
            namespaces.add(spec.local.name as string);
          }
        }
      },
      ExportNamedDeclaration(node: Node) {
        if (!node.source) return;
        for (const spec of node.specifiers as Node[]) {
          const name = nameOf(spec.local as Node);
          if (name !== undefined && HOLDER_SET.has(name)) holder(spec, name);
        }
      },
      ExportAllDeclaration(node: Node) {
        const source = node.source?.value as unknown;
        if (typeof source === 'string' && SIM_INDEX.test(source)) context.report({ node, messageId: 'wholeSim' });
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name === undefined) return;
        if (HIDDEN_SET.has(name)) hidden(node, name);
        const object = node.object as Node;
        if (HOLDER_SET.has(name) && object.type === 'Identifier' && namespaces.has(object.name as string)) holder(node, name);
      },
      TSQualifiedName(node: Node) {
        const left = node.left as Node;
        const name = (node.right as Node).name as string;
        if (HOLDER_SET.has(name) && left.type === 'Identifier' && namespaces.has(left.name as string)) holder(node, name);
      },
      TSImportType(node: Node) {
        const qualifier = node.qualifier as Node | null | undefined;
        const name = qualifier?.type === 'TSQualifiedName' ? ((qualifier.right as Node).name as string) : (qualifier?.name as string | undefined);
        if (name !== undefined && HOLDER_SET.has(name)) holder(node, name);
      },
      TSIndexedAccessType(node: Node) {
        const index = node.indexType as Node;
        const name = index.type === 'TSLiteralType' ? staticString(index.literal as Node) : undefined;
        if (name !== undefined && HIDDEN_SET.has(name)) hidden(node, name);
      },
      Property(node: Node) {
        // const { unity } = state;  const { setDesign } = await import('../sim/index.ts');  const { setDesign } = sim;
        if (node.parent?.type !== 'ObjectPattern') return;
        const name = node.computed ? staticString(node.key as Node) : nameOf(node.key as Node);
        if (name === undefined) return;
        if (HIDDEN_SET.has(name)) hidden(node, name);
        const declarator = node.parent.parent as Node | undefined;
        const init = declarator?.type === 'VariableDeclarator' ? (declarator.init as Node | undefined) : undefined;
        if (HOLDER_SET.has(name) && (isImportInit(init) || (init?.type === 'Identifier' && namespaces.has(init.name as string)))) holder(node, name);
      },
    };
  },
};

export default rule;
