import { propertyName, staticString } from './ast.ts';
import type { Node, RuleContext } from './ast.ts';

/**
 * No network request from the game, from a tool or from a test (CONTRIBUTING sections 1 and 4).
 *
 * Everywhere (option `scope: 'tooling'`, the default, for `tools/`, `tests/` and the config files):
 *  - the network APIs (`fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `WebTransport`, `sendBeacon`) may be
 *    used only with an address that is local (`127.0.0.1`, `localhost`, `[::1]`) or relative, so that the
 *    test servers work;
 *  - a call that opens an address (`page.goto`, `http.get`, `request.get`, `window.open`, `new Worker`,
 *    `importScripts`, `location.assign`, `exec('curl ...')`, ...) with a remote literal is an error, and an
 *    address on jw.org or wol.jw.org gets the message that names CONTRIBUTING section 1;
 *  - no import of an http(s) address, and none of the Node or npm modules that only make remote requests.
 *
 * In `src/` (option `scope: 'src'`) the network APIs are banned outright, also as `window.fetch`, and the rest:
 *  - assigning a remote literal to `src`, `href`, `srcset`, `data`, `action`, `poster`, `ping`
 *    (`new Image().src = ...`, `link.href = ...`), also through `setAttribute` or an object literal;
 *  - `navigator.serviceWorker`, whatever is done with it.
 *
 * Anywhere (option `allowJwLiterals` turns it off): a string or template literal that contains `jw.org` is an
 * error, so that `const u = 'https://wol.jw.org/...'; page.goto(u)` is found without following the variable.
 * three.js loaders fetch files for the game (`new GLTFLoader().load('./models/a.glb')`, `new TextureLoader().load(...)`,
 * `loader.setPath(...)`): a relative address, which points into the game's own `assets/`, is fine everywhere; a remote one
 * is an error like any other. `load`, `loadAsync`, `setPath` and `setResourcePath` are therefore openers.
 * Left open: an address assembled from pieces, the `user@host` trick, `node:http` and `node:net` used with a computed host.
 *
 * One deliberate exception (option `allowLinks`, on for `src/content/`): a link that the player opens. The game
 * links to scripture, and an `<a href>` to wol.jw.org or jw.org that `chapterAddress` builds or that the content
 * index lists is how it does that (CONTRIBUTING section 1: "The game links to wol.jw.org instead"). Opening a link
 * is the player's own request, not the game's. So in `src/content/` a `.href` or `href:` that is a jw.org address
 * is allowed; every other use of a jw.org address is not.
 * (A `<link rel=prefetch|preload|preconnect|dns-prefetch>` in `index.html` is refused by `npm run assets`.)
 */

const GLOBALS = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport']);
const PROPERTIES = new Set([...GLOBALS, 'sendBeacon']);
/** Calls whose arguments may be an address. */
const OPENERS = new Set(['load', 'loadAsync', 'setPath', 'setResourcePath', 'fetch', 'goto', 'open', 'sendBeacon', 'importScripts', 'Worker', 'SharedWorker', 'WebSocket', 'EventSource', 'XMLHttpRequest', 'WebTransport', 'navigate']);
const REQUEST_METHODS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'request', 'fetch']);
const REQUEST_OBJECT = /(?:^|\.)(?:https?|axios|got|request|api|client|fetch|undici|superagent)$/i;
const PROCESS_CALLS = new Set(['exec', 'execSync', 'execFile', 'execFileSync', 'spawn', 'spawnSync', 'fork']);
const DOWNLOADERS = new Set(['curl', 'wget', 'lynx', 'aria2c']);
const URL_PROPS = new Set(['src', 'href', 'srcset', 'data', 'action', 'poster', 'ping', 'formAction']);
/** Modules that exist to make remote requests. */
const BANNED_MODULES = /^(?:node:)?(?:https|http2|tls|dns|dgram)(?:\/.*)?$|^(?:node-fetch|cross-fetch|isomorphic-fetch|undici|axios|got|ky|superagent|needle|request|ws|socket\.io-client|eventsource|simple-peer|peerjs)(?:\/.*)?$/;

const SCHEME_AND_HOST = /^\s*(?:(?:https?|wss?|ftp):)?\/\/(\[[^\]]*\]|[^/:?#\s\\]*)/i;
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const JW = /(?:^|[^a-z0-9-])(?:[a-z0-9-]+\.)*jw\.org(?![a-z0-9-])/i;

/** The address that a string starts with, if it starts with one: `{ host }`, host empty when only the scheme is known. */
function address(value: string): { host: string } | undefined {
  const match = SCHEME_AND_HOST.exec(value);
  if (match) return { host: (match[1] ?? '').toLowerCase() };
  return JW.test(value) ? { host: 'jw.org' } : undefined;
}
const isRemote = (value: string): boolean => {
  const found = address(value);
  return found !== undefined && !LOCAL_HOSTS.has(found.host);
};
/** Local or relative: the only addresses a tool or a test may pass to the network APIs. */
const isLocalOrRelative = (value: string): boolean => {
  const found = address(value);
  if (found) return LOCAL_HOSTS.has(found.host);
  return !/^\s*[a-z][a-z0-9+.-]*:/i.test(value) || /^\s*(?:blob|data):/i.test(value);
};

/** The text a node starts with, when that is known: a literal, a template's first part, the left side of a `+`. */
function prefixOf(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  const whole = staticString(node);
  if (whole !== undefined) return whole;
  if (node.type === 'TemplateLiteral') return typeof node.quasis[0]?.value?.cooked === 'string' ? (node.quasis[0].value.cooked as string) : undefined;
  if (node.type === 'BinaryExpression' && node.operator === '+') return prefixOf(node.left as Node);
  return undefined;
}

/** `window.location` for `window.location.assign`, `page.request` for `page.request.get`; '' when it is not a plain chain. */
function chain(node: Node | null | undefined): string {
  if (!node) return '';
  if (node.type === 'Identifier') return node.name as string;
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'MemberExpression' && !node.computed && node.property?.type === 'Identifier') {
    const left = chain(node.object as Node);
    return left ? `${left}.${node.property.name as string}` : (node.property.name as string);
  }
  return '';
}

interface Options {
  readonly scope?: 'src' | 'tooling';
  readonly allowLinks?: boolean;
  /** `src/content/` and the tests of that code may hold a literal that names jw.org. */
  readonly allowJwLiterals?: boolean;
}

export default {
  meta: {
    type: 'problem' as const,
    schema: [
      {
        type: 'object',
        properties: { scope: { enum: ['src', 'tooling'] }, allowLinks: { type: 'boolean' }, allowJwLiterals: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    messages: {
      network: '"{{ name }}" is a network request. The game makes none of its own (CONTRIBUTING section 4).',
      unchecked: '"{{ name }}" may be used in tools and tests only with a local ("127.0.0.1", "localhost") or relative address that can be read in the code.',
      remote: 'Do not use a remote address ("{{ name }}"): no tool, no test and not the game makes a request to a remote host (CONTRIBUTING section 4).',
      jw: 'A request to jw.org or wol.jw.org ("{{ name }}"). No tool, no test and not the game makes one: CONTRIBUTING section 1, "Terms of use of jw.org" ("Do not build or ship a tool that collects, copies or scrapes data from jw.org or wol.jw.org. The game makes no request to those sites; it only shows links").',
      jwLiteral: 'A string that names jw.org or wol.jw.org ("{{ name }}"). Only src/content/ (the links that the player opens) and the tests of that code may hold one: CONTRIBUTING section 1, "Terms of use of jw.org". An address in a variable is still an address that something may request.',
      module: 'Do not import "{{ name }}": it exists to make remote requests (CONTRIBUTING section 4).',
      worker: 'navigator.serviceWorker is not used: the game works from its own files and caches nothing outside the browser\'s own cache.',
    },
  },
  create(context: RuleContext) {
    const options = (context.options[0] ?? {}) as Options;
    const inSrc = options.scope === 'src';
    const allowLinks = options.allowLinks === true;

    const flagAddress = (node: Node, value: string) => {
      if (JW.test(value) && isRemote(value)) context.report({ node, messageId: 'jw', data: { name: value.slice(0, 60) } });
      else if (isRemote(value)) context.report({ node, messageId: 'remote', data: { name: value.slice(0, 60) } });
    };
    const flagArguments = (node: Node, args: readonly Node[]) => {
      for (const arg of args) {
        const prefix = prefixOf(arg);
        if (prefix !== undefined) flagAddress(arg, prefix);
        if (arg.type === 'ArrayExpression') flagArguments(node, arg.elements as Node[]);
      }
    };
    const checkModule = (node: Node, source: Node | null | undefined) => {
      const value = staticString(source);
      if (value === undefined) return;
      if (isRemote(value)) flagAddress(node, value);
      else if (BANNED_MODULES.test(value)) context.report({ node, messageId: 'module', data: { name: value } });
    };

    /** A network API used with a first argument that is not provably local or relative. */
    const checkApi = (node: Node, name: string, args: readonly Node[]) => {
      if (inSrc) {
        context.report({ node, messageId: 'network', data: { name } });
        return;
      }
      const first = prefixOf(args[0]);
      if (first === undefined || first === '' || !isLocalOrRelative(first)) context.report({ node, messageId: 'unchecked', data: { name } });
    };

    const call = (node: Node) => {
      const callee = node.callee as Node;
      const args = (node.arguments ?? []) as Node[];
      const name = callee.type === 'Identifier' ? (callee.name as string) : callee.type === 'MemberExpression' ? propertyName(callee) : undefined;
      if (name === undefined) return;
      const object = callee.type === 'MemberExpression' ? chain(callee.object as Node) : '';
      if (GLOBALS.has(name) || (name === 'sendBeacon' && callee.type === 'MemberExpression')) {
        // In src/ the identifier and member visitors report it; in tooling, the arguments decide.
        if (!inSrc) checkApi(node, name, args);
        flagArguments(node, args);
        return;
      }
      if (
        OPENERS.has(name) ||
        (callee.type === 'MemberExpression' && REQUEST_METHODS.has(name) && REQUEST_OBJECT.test(object)) ||
        (callee.type === 'MemberExpression' && (name === 'assign' || name === 'replace') && /(?:^|\.)location$/.test(object))
      ) {
        flagArguments(node, args);
        return;
      }
      if (PROCESS_CALLS.has(name)) {
        for (const arg of args.flatMap((a) => (a.type === 'ArrayExpression' ? (a.elements as Node[]) : [a]))) {
          const value = prefixOf(arg);
          if (value === undefined) continue;
          const words = value.trim().split(/\s+/);
          const url = /\b(?:https?|wss?|ftp):\/\/\S*/i.exec(value)?.[0];
          if (words.some((word) => DOWNLOADERS.has(word.replace(/^.*\//, '')))) {
            context.report({ node: arg, messageId: 'remote', data: { name: `${value.slice(0, 40)}: a download tool` } });
          } else if (url !== undefined || JW.test(value)) {
            flagAddress(arg, url ?? value);
          }
        }
      }
    };

    const checkUrlProperty = (node: Node, name: string, value: Node | null | undefined) => {
      if (!inSrc || !URL_PROPS.has(name)) return;
      const prefix = prefixOf(value);
      if (prefix === undefined || !isRemote(prefix)) return;
      if (allowLinks && name === 'href' && JW.test(prefix)) return;
      flagAddress(node, prefix);
    };

    const jwLiteral = (node: Node, value: string) => {
      if (!options.allowJwLiterals && JW.test(value)) context.report({ node, messageId: 'jwLiteral', data: { name: value.slice(0, 60) } });
    };
    return {
      Literal(node: Node) {
        if (typeof node.value === 'string') jwLiteral(node, node.value);
      },
      TemplateElement(node: Node) {
        jwLiteral(node, (node.value?.cooked as string | undefined) ?? '');
      },
      Identifier(node: Node) {
        const name = node.name as string;
        if (!inSrc || !GLOBALS.has(name)) return;
        const parent = node.parent;
        // A property name is judged by MemberExpression below; a key in an object literal is not a use.
        if (parent?.type === 'MemberExpression' && parent.property === node && !parent.computed) return;
        if (parent?.type === 'Property' && parent.key === node && !parent.computed && !parent.shorthand) return;
        if (parent?.type?.startsWith('TS')) return;
        context.report({ node, messageId: 'network', data: { name } });
      },
      MemberExpression(node: Node) {
        const name = propertyName(node);
        if (name === undefined) return;
        if (inSrc && PROPERTIES.has(name)) context.report({ node, messageId: 'network', data: { name } });
        if (inSrc && name === 'serviceWorker') context.report({ node, messageId: 'worker' });
        if (!inSrc && PROPERTIES.has(name)) {
          // Used as a value and not called (`const f = window.fetch`): the address cannot be known.
          const parent = node.parent;
          if (!(parent?.type === 'CallExpression' && parent.callee === node)) context.report({ node, messageId: 'unchecked', data: { name } });
        }
      },
      CallExpression: call,
      NewExpression: call,
      AssignmentExpression(node: Node) {
        const left = node.left as Node;
        if (left.type === 'MemberExpression') {
          const name = propertyName(left);
          if (name !== undefined) checkUrlProperty(node, name, node.right as Node);
        }
      },
      Property(node: Node) {
        if (node.parent?.type !== 'ObjectExpression') return;
        const key = node.key as Node;
        const name = node.computed ? staticString(key) : key.type === 'Identifier' ? (key.name as string) : staticString(key);
        if (name !== undefined) checkUrlProperty(node, name, node.value as Node);
      },
      'CallExpression[callee.property.name="setAttribute"]'(node: Node) {
        const name = staticString(node.arguments[0] as Node);
        if (name !== undefined) checkUrlProperty(node, name.toLowerCase() === 'formaction' ? 'formAction' : name.toLowerCase(), node.arguments[1] as Node);
      },
      ImportExpression(node: Node) {
        checkModule(node, node.source);
      },
      ImportDeclaration(node: Node) {
        checkModule(node, node.source);
      },
      ExportAllDeclaration(node: Node) {
        checkModule(node, node.source);
      },
      ExportNamedDeclaration(node: Node) {
        if (node.source) checkModule(node, node.source);
      },
    };
  },
};
