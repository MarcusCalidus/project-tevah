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
 * The engine in real time is the frozen object `rt` of `src/sim/index.ts`, and its types are exported there with the
 * prefix `Rt`. Its types that hold the whole state are in `HOLDERS`; its functions that make or advance one
 * (`RT_HOLDERS`) are refused in the same layers however `rt` is reached (`import { rt }`, `sim.rt`, a destructuring,
 * `typeof`), and `rt` may not be re-exported.
 *
 * Allowed from the simulation: `PlayerView`, the id lists, the map, the question functions (they take a `Source`).
 * `tests/unit/lint-hidden.test.ts` proves that every name below is a real export of `src/sim/index.ts`, and every name
 * of `RT_HOLDERS` a real export of `src/sim/rt/index.ts`.
 */

/** Exports of `src/sim/index.ts` that need the whole state or campaign, or make one. */
export const HOLDERS: readonly string[] = [
  // The state and the campaign.
  'GameState',
  'Campaign',
  'EndSeasonResult',
  'LoadResult',
  // Making, advancing and changing them.
  'newGame',
  'newCampaign',
  'campaignFromState',
  'resolveSeason',
  'endSeason',
  'changeDesign',
  'setDesign',
  'restartSeason',
  'returnToYear',
  'serializeCampaign',
  'deserializeCampaign',
  // Prepared states and the scripted player.
  'fixtureState',
  'fixtureCampaign',
  'referenceSeason',
  'referenceTurn',
  // The engine in real time (step 18): its state, the region with its hidden `changeAt`, and the results that carry a state.
  'RtState',
  'RtRegion',
  'RtTickResult',
  'RtActResult',
];

/** The export of `src/sim/index.ts` that holds the functions and values of the engine in real time. */
export const RT_NAMESPACE = 'rt';

/** Members of `rt` that make or advance the whole state in real time. */
export const RT_HOLDERS: readonly string[] = ['newRtGame', 'tick', 'act', 'endSeason'];

/**
 * Properties that exist only on the full state. `unity` and `violence` are not here: PlayerView has `unity` (the word)
 * and `prepared.violence` (yes or no), which the interface shows. The unity number and the violence level are reached
 * through the full state only, and the imports above keep that type out of these layers.
 */
export const HIDDEN_PROPERTIES: readonly string[] = ['safeAfter', 'preparedUntil', 'lastWarnTurn', 'changeAt', 'lastWarnSeason'];

const HOLDER_SET = new Set(HOLDERS);
const RT_HOLDER_SET = new Set(RT_HOLDERS);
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
      wholeRt: 'Do not re-export "rt": it includes what makes and advances the state in real time.',
    },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const root = options.root ?? resolve(import.meta.dirname, '..', '..');
    const layer = layerOf(context.filename, root);
    // src/i18n may import the simulation's id types (for the key tables), so it is held to the same rule.
    if (layer !== 'ui' && layer !== 'render' && layer !== 'art' && layer !== 'audio' && layer !== 'i18n') return {};

    const namespaces = new Set<string>();
    /** Local names bound to the namespace `rt`. */
    const rtLocals = new Set<string>();
    const holder = (node: Node, name: string) => context.report({ node, messageId: 'holder', data: { name } });
    const hidden = (node: Node, name: string) => context.report({ node, messageId: 'hidden', data: { name } });
    const nameOf = (node: Node | undefined): string | undefined => (node?.type === 'Identifier' ? (node.name as string) : staticString(node));
    const isImportInit = (init: Node | null | undefined): boolean => init?.type === 'ImportExpression' || (init?.type === 'AwaitExpression' && init.argument?.type === 'ImportExpression');
    /** `rt` as imported or destructured, or `sim.rt` on a namespace of the simulation. */
    const isRt = (node: Node | null | undefined): boolean => {
      if (!node) return false;
      if (node.type === 'Identifier') return rtLocals.has(node.name as string);
      if (node.type === 'MemberExpression') {
        const object = node.object as Node;
        return propertyName(node) === RT_NAMESPACE && object.type === 'Identifier' && namespaces.has(object.name as string);
      }
      return false;
    };
    /** `rt` or `sim.rt` in a type query (`typeof rt.tick`). */
    const isRtType = (node: Node | null | undefined): boolean => {
      if (!node) return false;
      if (node.type === 'Identifier') return rtLocals.has(node.name as string);
      if (node.type === 'TSQualifiedName') {
        const left = node.left as Node;
        return (node.right as Node).name === RT_NAMESPACE && left.type === 'Identifier' && namespaces.has(left.name as string);
      }
      return false;
    };
    const rtHolder = (node: Node, name: string) => context.report({ node, messageId: 'holder', data: { name: `${RT_NAMESPACE}.${name}` } });

    return {
      ImportDeclaration(node: Node) {
        for (const spec of node.specifiers as Node[]) {
          if (spec.type === 'ImportSpecifier') {
            const name = nameOf(spec.imported as Node);
            if (name !== undefined && HOLDER_SET.has(name)) holder(spec, name);
            if (name === RT_NAMESPACE) rtLocals.add(spec.local.name as string);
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
          if (name === RT_NAMESPACE) context.report({ node: spec, messageId: 'wholeRt' });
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
        if (RT_HOLDER_SET.has(name) && isRt(object)) rtHolder(node, name);
      },
      TSQualifiedName(node: Node) {
        const left = node.left as Node;
        const name = (node.right as Node).name as string;
        if (HOLDER_SET.has(name) && left.type === 'Identifier' && namespaces.has(left.name as string)) holder(node, name);
        if (RT_HOLDER_SET.has(name) && isRtType(left)) rtHolder(node, name);
      },
      TSImportType(node: Node) {
        const qualifier = node.qualifier as Node | null | undefined;
        const name = qualifier?.type === 'TSQualifiedName' ? ((qualifier.right as Node).name as string) : (qualifier?.name as string | undefined);
        if (name !== undefined && HOLDER_SET.has(name)) holder(node, name);
        // typeof import('../sim/index.ts').rt.tick
        const left = qualifier?.type === 'TSQualifiedName' ? (qualifier.left as Node) : undefined;
        if (name !== undefined && RT_HOLDER_SET.has(name) && left?.type === 'Identifier' && left.name === RT_NAMESPACE) rtHolder(node, name);
      },
      TSIndexedAccessType(node: Node) {
        const index = node.indexType as Node;
        const name = index.type === 'TSLiteralType' ? staticString(index.literal as Node) : undefined;
        if (name !== undefined && HIDDEN_SET.has(name)) hidden(node, name);
      },
      Property(node: Node) {
        // const { unity } = state;  const { endSeason } = await import('../sim/index.ts');  const { endSeason } = sim;
        if (node.parent?.type !== 'ObjectPattern') return;
        const name = node.computed ? staticString(node.key as Node) : nameOf(node.key as Node);
        if (name === undefined) return;
        if (HIDDEN_SET.has(name)) hidden(node, name);
        const declarator = node.parent.parent as Node | undefined;
        const init = declarator?.type === 'VariableDeclarator' ? (declarator.init as Node | undefined) : undefined;
        const fromSim = isImportInit(init) || (init?.type === 'Identifier' && namespaces.has(init.name as string));
        if (HOLDER_SET.has(name) && fromSim) holder(node, name);
        // const { rt } = await import(SIM);  const { rt: r } = sim;
        const value = node.value as Node | undefined;
        if (name === RT_NAMESPACE && fromSim && value?.type === 'Identifier') rtLocals.add(value.name as string);
        // const { tick } = rt;  const { tick } = sim.rt;  const { rt: { tick } } = sim;
        const outer = node.parent.parent as Node | undefined;
        const nested = outer?.type === 'Property' && outer.parent?.type === 'ObjectPattern' && nameOf(outer.key as Node) === RT_NAMESPACE;
        if (RT_HOLDER_SET.has(name) && (isRt(init) || nested)) rtHolder(node, name);
      },
    };
  },
};

export default rule;
