import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { ALLOWED_MATH } from '../../../../tools/eslint-rules/sim-rt.ts';

/*
 * docs/rtwp-rules.md section 16: a tick gives the same result on every machine. The lint rule
 * `tevah/sim-rt` holds src/sim/rt to exact arithmetic; a tick also runs through other files of
 * src/sim. This test walks the import closure of src/sim/rt/index.ts (every relative import and
 * re-export of a .ts file, type-only ones included) and holds every file of it to the same rule.
 */

const ROOT = process.cwd();
const ENTRY = resolve(ROOT, 'src/sim/rt/index.ts');

/**
 * Occurrences outside the allowed ten on a path the tick never takes, by file and line. Each is
 * named with its reason; nothing else is exempt.
 */
const EXEMPT: readonly { readonly file: string; readonly line: number; readonly what: string; readonly why: string }[] = [];

interface Finding {
  readonly file: string;
  readonly line: number;
  readonly what: string;
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

/** The relative .ts files a file imports or re-exports from. */
function importsOf(source: ts.SourceFile): string[] {
  const out: string[] = [];
  const add = (spec: ts.Expression | undefined) => {
    if (spec && ts.isStringLiteral(spec) && spec.text.startsWith('.') && spec.text.endsWith('.ts')) out.push(resolve(dirname(source.fileName), spec.text));
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) add(node.moduleSpecifier);
    else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Every Math member outside the allowed ten, and every ** and **=, in a file. */
function findingsOf(source: ts.SourceFile): Finding[] {
  const out: Finding[] = [];
  const file = relative(ROOT, source.fileName);
  const at = (node: ts.Node, what: string) => out.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, what });
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math') {
      if (!ALLOWED_MATH.has(node.name.text)) at(node, `Math.${node.name.text}`);
    } else if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Math') {
      at(node, 'Math[…]');
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskToken) at(node, '**');
      if (node.operatorToken.kind === ts.SyntaxKind.AsteriskAsteriskEqualsToken) at(node, '**=');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function closure(entry = ENTRY): string[] {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  for (let k = 0; k < queue.length; k++) {
    for (const next of importsOf(parse(queue[k] as string))) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return [...seen].map((f) => relative(ROOT, f)).sort();
}

describe('rules section 16: exact arithmetic in every file a tick runs through', () => {
  const files = closure();

  it('walks the import closure of src/sim/rt/index.ts', () => {
    // The files the engine is built on are in it, and it stays inside src/sim.
    for (const f of ['src/sim/world.ts', 'src/sim/hex.ts', 'src/sim/design.ts', 'src/sim/random.ts', 'src/sim/mapgen.ts', 'src/sim/paths.ts', 'src/sim/newgame.ts', 'src/sim/work.ts', 'src/sim/status.ts', 'src/sim/data/rt.ts', 'src/sim/rt/tick.ts', 'src/sim/rt/walk.ts', 'src/sim/rt/loops.ts', 'src/sim/rt/members.ts', 'src/sim/rt/ark.ts', 'src/sim/rt/stages.ts', 'src/sim/rt/view.ts']) {
      expect(files).toContain(f);
    }
    // The season's resolution, with its forecast, stays out of it.
    expect(files).not.toContain('src/sim/resolve.ts');
    expect(files).not.toContain('src/sim/queries.ts');
    expect(files.filter((f) => !f.startsWith('src/sim/'))).toEqual([]);
  });

  it('finds the rule broken by a snippet, so that the scan is not empty by mistake', () => {
    const probe = ts.createSourceFile(resolve(ROOT, 'probe.ts'), "export const a = Math.sin(1) + 2 ** 3 + Math.sqrt(4);\nlet b = 2;\nb **= 2;\nexport const c = Math['sin'](1);", ts.ScriptTarget.Latest, true);
    expect(findingsOf(probe).map((f) => f.what)).toEqual(['Math.sin', '**', '**=', 'Math[…]']);
  });

  it('uses no Math function outside the allowed ten and no power in any file of the closure', () => {
    const findings = files.flatMap((f) => findingsOf(parse(resolve(ROOT, f))));
    const open = findings.filter((f) => !EXEMPT.some((e) => e.file === f.file && e.line === f.line && e.what === f.what));
    expect(open).toEqual([]);
    // Every exemption still stands where it says.
    for (const e of EXEMPT) expect(findings, `${e.file}:${e.line} ${e.why}`).toContainEqual({ file: e.file, line: e.line, what: e.what });
  });
});

describe('step 32a: loading a save of the season engine runs through none of the season’s resolution', () => {
  it('walks the import closure of src/sim/rt/saves.ts: the loader and its migrations are in it, the season engine is not', () => {
    const files = closure(resolve(ROOT, 'src/sim/rt/saves.ts'));
    for (const f of ['src/sim/campaign.ts', 'src/sim/validate.ts', 'src/sim/reseat.ts', 'src/sim/data/map-format3.ts', 'src/sim/data/stages-format4.ts', 'src/sim/rt/validate.ts']) {
      expect(files).toContain(f);
    }
    for (const f of ['src/sim/resolve.ts', 'src/sim/season-campaign.ts', 'src/sim/queries.ts', 'src/sim/strategy.ts', 'src/sim/fixtures.ts', 'src/sim/outlook.ts', 'src/sim/orders.ts', 'src/sim/api.ts', 'src/sim/view.ts']) {
      expect(files).not.toContain(f);
    }
    expect(files.filter((f) => !f.startsWith('src/sim/'))).toEqual([]);
  });
});
