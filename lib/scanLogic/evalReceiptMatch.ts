export interface EvalExpectedItem {
  name: string;
  nameIncludes?: string[];
  nameRequiresAll?: string[];
  nameRejects?: string[];
}

function haystack(name: string): string {
  return name.trim().toLowerCase();
}

export function itemMatchesExpected(actualName: string, expected: EvalExpectedItem): boolean {
  const hay = haystack(actualName);
  const includes = expected.nameIncludes ?? [expected.name];
  if (!includes.some((needle) => hay.includes(String(needle).toLowerCase()))) return false;
  for (const required of expected.nameRequiresAll ?? []) {
    if (!hay.includes(required.toLowerCase())) return false;
  }
  for (const rejected of expected.nameRejects ?? []) {
    if (hay.includes(rejected.toLowerCase())) return false;
  }
  return true;
}

export function unexpectedScanItems(
  actualNames: string[],
  expectedItems: EvalExpectedItem[],
): string[] {
  return actualNames.filter((name) => !expectedItems.some((expected) => itemMatchesExpected(name, expected)));
}
