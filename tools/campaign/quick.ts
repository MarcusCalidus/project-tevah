export interface QuickCheck {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

export function formatChecks(checks: readonly QuickCheck[]): string {
  return checks.map((c) => `${c.ok ? 'ok  ' : 'FAIL'} ${c.name} (${c.detail})`).join('\n');
}
