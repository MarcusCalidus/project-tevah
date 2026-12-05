/**
 * The few AST types the project's own ESLint rules need. ESLint hands rules plain
 * objects; the shape is loose on purpose so the rules do not depend on parser packages.
 */
export interface Node {
  type: string;
  parent?: Node;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

export interface Report {
  node: Node;
  messageId: string;
  data?: Record<string, string>;
}

export interface Comment {
  readonly value: string;
  readonly loc: { readonly start: { readonly line: number }; readonly end: { readonly line: number } };
}

export interface RuleContext {
  readonly filename: string;
  readonly sourceCode: { getAllComments(): Comment[] };
  readonly options: readonly unknown[];
  report(descriptor: Report): void;
}

/** The text of a string literal or of a template literal without expressions; otherwise undefined. */
export function staticString(node: Node | null | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node.type === 'TemplateLiteral' && node.expressions.length === 0 && node.quasis.length === 1) {
    const cooked = node.quasis[0]?.value?.cooked;
    return typeof cooked === 'string' ? cooked : undefined;
  }
  return undefined;
}

/** The name of a non-computed property, or the text of a computed one written as a string literal. */
export function propertyName(member: Node): string | undefined {
  const property = member.property as Node | undefined;
  if (!property) return undefined;
  if (!member.computed && property.type === 'Identifier') return property.name as string;
  return member.computed ? staticString(property) : undefined;
}
