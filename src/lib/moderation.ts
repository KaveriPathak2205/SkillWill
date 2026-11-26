const REFUSAL = "This note can't be checked or formatted. It looks like harassment, hate, or illegal content.";

const BLOCKED = [
  /\bhow\s+to\s+(make|build)\s+(a\s+)?(bomb|explosive|pipe\s+bomb)\b/i,
  /\b(kill|murder)\s+(yourself|all\s+of\s+them|them\s+all)\b/i,
  /\bchild\s+(sexual|porn|exploitation)\b/i,
];

export function moderationMessage(text: string) {
  if (BLOCKED.some((pattern) => pattern.test(text))) return REFUSAL;
  return null;
}
