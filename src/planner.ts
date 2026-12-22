import type { Plan } from './types.ts';

const loginPattern = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i;

export function usernames(value: string): string[] {
  const names = value
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((name) => name.replace(/^@/, '').toLowerCase());
  if (names.some((name) => !loginPattern.test(name))) {
    throw new Error(
      'Reviewer inputs must contain GitHub usernames, separated by commas or whitespace.',
    );
  }
  return [...new Set(names)];
}

export function integer(value: string, name: string, min: number, max: number): number {
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error(`${name} must be an integer from ${min} to ${max}.`);
  }
  return Number(value);
}

function pick(pool: string[], count: number, random: () => number): string[] {
  const result = [...pool];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.slice(0, count);
}

export function plan({
  author,
  owners,
  candidates,
  requested = [],
  reviewed = [],
  ownerReviewed = [],
  ownerCount = 1,
  additionalCount = 2,
  mode = 'native',
  fallback = false,
  random = Math.random,
}: {
  author: string;
  owners: string[];
  candidates: string[];
  requested?: string[];
  reviewed?: string[];
  ownerReviewed?: string[];
  ownerCount?: number;
  additionalCount?: number;
  mode?: 'native' | 'direct';
  fallback?: boolean;
  random?: () => number;
}): Plan | { waiting: true } {
  const normalize = (values: string[]) =>
    [...new Set(values.map((value) => value.toLowerCase()))].filter(
      (value) => value !== author.toLowerCase(),
    );
  const ownerPool = normalize(owners);
  const occupied = new Set(normalize([...requested, ...reviewed]));
  const ownerParticipation = new Set(normalize([...requested, ...ownerReviewed]));
  const existingOwners = ownerPool.filter((login) => ownerParticipation.has(login));
  const missingOwners = Math.max(0, ownerCount - existingOwners.length);
  const previouslyReviewed = new Set(normalize(reviewed));
  const availableOwners = ownerPool.filter(
    (login) =>
      !ownerParticipation.has(login) &&
      (mode === 'direct' || (fallback && previouslyReviewed.has(login))),
  );
  if (availableOwners.length < missingOwners) {
    if (mode === 'native') return { waiting: true };
    throw new Error('Not enough eligible code-owner candidates.');
  }
  const selectedOwners = pick(availableOwners, missingOwners, random);
  for (const login of selectedOwners) occupied.add(login);
  const missingAdditional = Math.max(0, ownerCount + additionalCount - occupied.size);
  const available = normalize(candidates).filter((login) => !occupied.has(login));
  if (available.length < missingAdditional)
    throw new Error('Not enough distinct additional reviewer candidates.');
  const additional = pick(available, missingAdditional, random);
  return {
    waiting: false,
    owners: [
      ...existingOwners,
      ...selectedOwners,
      ...additional.filter((login) => ownerPool.includes(login)),
    ],
    additional,
    requests: [...selectedOwners, ...additional],
  };
}
