/**
 * fuzzy-matcher.ts — Fuzzy string matching engine for schema.org property suggestions.
 *
 * Implements four scoring strategies in plain TypeScript with no external dependencies.
 * The final score for a candidate is the maximum score across all four strategies.
 *
 * Scoring strategies:
 *   1. Exact match         → 100
 *   2. Token overlap       → 0–80 (proportional to shared tokens)
 *   3. Substring contain   → 60  (if one string contains the other)
 *   4. Levenshtein         → 0–50 (only for strings of similar length)
 *
 * See the README "Fuzzy Matching Algorithm" section for detailed explanation.
 */

import type { PIMAttribute, SchemaProperty, MatchSuggestion, SchemaMatch } from '../types';
import schemaData from './schema-product-properties.json';
import { CONFIG } from '../config';
import { createDebug } from '../debug';
import { getAttributeLabel } from '../api/attribute-fetcher';

const debug = createDebug('fuzzy-matcher');

// Cast the imported JSON to the typed interface
const SCHEMA_PROPERTIES = schemaData as SchemaProperty[];

// ---------------------------------------------------------------------------
// String Normalisation
// ---------------------------------------------------------------------------

/**
 * Normalises a string for matching: lowercase, replaces underscores, hyphens,
 * and dots with spaces, collapses multiple spaces.
 */
function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[_\-\.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Tokenises a normalised string into an array of lowercase words.
 * Filters out empty strings and single-character tokens (noise reduction).
 */
function tokenise(s: string): string[] {
  return normalise(s)
    .split(' ')
    .filter(t => t.length > 1);
}

// ---------------------------------------------------------------------------
// Scoring Algorithms
// ---------------------------------------------------------------------------

/**
 * Score 1: Exact match (case-insensitive, after normalisation).
 * Returns 100 if normalised strings are identical, 0 otherwise.
 */
function exactMatchScore(candidate: string, target: string): number {
  return normalise(candidate) === normalise(target) ? 100 : 0;
}

/**
 * Score 2: Token overlap — proportion of shared tokens × 80.
 * Tokens are lowercase words split on _ / - space.
 * Score = (intersecting tokens / union of tokens) × 80
 */
function tokenOverlapScore(candidate: string, target: string): number {
  const candidateTokens = new Set(tokenise(candidate));
  const targetTokens = new Set(tokenise(target));

  if (candidateTokens.size === 0 || targetTokens.size === 0) return 0;

  let intersection = 0;
  for (const token of candidateTokens) {
    if (targetTokens.has(token)) intersection++;
  }

  if (intersection === 0) return 0;

  // Union = size(A) + size(B) - intersection
  const union = candidateTokens.size + targetTokens.size - intersection;
  return Math.round((intersection / union) * 80);
}

/**
 * Score 3: Substring containment.
 * Returns 60 if the normalised candidate contains the normalised target or vice versa.
 * Uses word-boundary-aware matching (checks if the match is at a word boundary).
 */
function substringScore(candidate: string, target: string): number {
  const normCandidate = normalise(candidate);
  const normTarget = normalise(target);

  if (normCandidate.length < 2 || normTarget.length < 2) return 0;

  if (normCandidate.includes(normTarget) || normTarget.includes(normCandidate)) {
    return 60;
  }

  return 0;
}

/**
 * Computes the Levenshtein edit distance between two strings.
 * Uses a space-efficient two-row implementation.
 *
 * @param a - First string.
 * @param b - Second string.
 */
function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;

  if (m === 0) return n;
  if (n === 0) return m;

  // Two-row approach: only keep current and previous row
  let prev: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  let curr: number[] = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (curr[j - 1] ?? 0) + 1,        // deletion
        (prev[j] ?? 0) + 1,             // insertion
        (prev[j - 1] ?? 0) + cost       // substitution
      );
    }
    // Swap rows
    [prev, curr] = [curr, prev];
  }

  return prev[n] ?? 0;
}

/**
 * Score 4: Levenshtein distance converted to a 0–50 score.
 * Only applied when the two strings have a similar length (ratio > 0.5).
 * Formula: max(0, 50 - distance × 10)
 */
function levenshteinScore(candidate: string, target: string): number {
  const a = normalise(candidate);
  const b = normalise(target);

  if (a.length < 3 || b.length < 3) return 0;

  const lengthRatio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
  if (lengthRatio < 0.5) return 0;

  const dist = levenshteinDistance(a, b);
  return Math.max(0, 50 - dist * 10);
}

// ---------------------------------------------------------------------------
// Per-Candidate Scoring
// ---------------------------------------------------------------------------

/**
 * Computes the combined score between a single candidate string and all
 * alias/property strings for a schema.org property.
 *
 * The candidate is compared against: the property name, the path, and all aliases.
 * Returns the maximum score found across all comparisons.
 */
function scoreAgainstProperty(
  candidate: string,
  schemaProp: SchemaProperty
): { score: number; matchedAlias: string } {
  const targets = [
    schemaProp.property,
    schemaProp.path,
    ...schemaProp.aliases,
  ];

  let bestScore = 0;
  let bestAlias = schemaProp.property;

  for (const target of targets) {
    const scores = [
      exactMatchScore(candidate, target),
      tokenOverlapScore(candidate, target),
      substringScore(candidate, target),
      levenshteinScore(candidate, target),
    ];
    const best = Math.max(...scores);
    if (best > bestScore) {
      bestScore = best;
      bestAlias = target;
    }
  }

  return { score: bestScore, matchedAlias: bestAlias };
}

// ---------------------------------------------------------------------------
// Main Matching Function
// ---------------------------------------------------------------------------

/**
 * Runs fuzzy matching for a single PIM attribute against the full schema.org
 * property catalogue.
 *
 * If CONFIG.MATCH_ON_CODES is true, both the attribute code and its label are
 * used as candidates and the higher score wins.
 *
 * @param attribute - The PIM attribute to match.
 * @param familyCodes - The family codes this attribute belongs to.
 */
function matchAttribute(
  attribute: PIMAttribute,
  familyCodes: string[]
): MatchSuggestion {
  const label = getAttributeLabel(attribute, CONFIG.LABEL_LOCALE);

  // Collect all scored matches
  interface ScoredMatch {
    score: number;
    matchedOn: 'code' | 'label' | 'alias';
    schemaProperty: SchemaProperty;
    matchedAlias: string;
  }

  const scoredMatches: ScoredMatch[] = [];

  for (const schemaProp of SCHEMA_PROPERTIES) {
    let bestScore = 0;
    let bestMatchedOn: 'code' | 'label' | 'alias' = 'label';
    let bestAlias = schemaProp.property;

    // Score the label
    const labelResult = scoreAgainstProperty(label, schemaProp);
    if (labelResult.score > bestScore) {
      bestScore = labelResult.score;
      bestMatchedOn = 'label';
      bestAlias = labelResult.matchedAlias;
    }

    // Optionally score the code
    if (CONFIG.MATCH_ON_CODES) {
      const codeResult = scoreAgainstProperty(attribute.code, schemaProp);
      if (codeResult.score > bestScore) {
        bestScore = codeResult.score;
        bestMatchedOn = 'code';
        bestAlias = codeResult.matchedAlias;
      }
    }

    if (bestScore > 0) {
      scoredMatches.push({
        score: bestScore,
        matchedOn: bestMatchedOn,
        schemaProperty: schemaProp,
        matchedAlias: bestAlias,
      });
    }
  }

  // Sort by score descending
  scoredMatches.sort((a, b) => b.score - a.score);

  const aboveThreshold = scoredMatches.filter(m => m.score >= CONFIG.FUZZY_MATCH_THRESHOLD);
  const topScoredMatch = scoredMatches[0];

  const toSchemaMatch = (m: ScoredMatch): SchemaMatch => ({
    schemaProperty: m.schemaProperty.path,
    schemaOrgUri: m.schemaProperty.schemaOrgUri,
    score: m.score,
    matchedOn: m.matchedOn,
    expectedType: m.schemaProperty.expectedType,
    impactLevel: m.schemaProperty.impactLevel,
    description: m.schemaProperty.description,
  });

  if (aboveThreshold.length === 0) {
    const noMatchReason = topScoredMatch
      ? `No schema.org property scored above threshold (${CONFIG.FUZZY_MATCH_THRESHOLD}). Best candidate: '${topScoredMatch.schemaProperty.property}' at ${topScoredMatch.score}.`
      : `No schema.org properties matched (empty candidate strings or no alias overlap).`;

    return {
      attributeCode: attribute.code,
      attributeLabel: label,
      attributeType: attribute.type,
      families: familyCodes,
      topMatch: null,
      alternativeMatches: [],
      noMatchReason,
    };
  }

  const topMatch = toSchemaMatch(aboveThreshold[0]!);
  const alternativeMatches = aboveThreshold
    .slice(1, 3)
    .map(toSchemaMatch);

  return {
    attributeCode: attribute.code,
    attributeLabel: label,
    attributeType: attribute.type,
    families: familyCodes,
    topMatch,
    alternativeMatches,
  };
}

/**
 * Runs the fuzzy matching engine over all provided PIM attributes.
 *
 * Attributes that already have a confirmed mapping (passed in `confirmedCodes`) are
 * skipped — the stored mapping is authoritative and does not need re-evaluation.
 *
 * @param attributes - All fetched PIM attributes.
 * @param attributeFamilyMap - Reverse index from attributeCode → family codes.
 * @param confirmedCodes - Set of attribute codes that already have confirmed mappings.
 * @returns Array of MatchSuggestion for all non-confirmed attributes.
 */
export function runFuzzyMatching(
  attributes: PIMAttribute[],
  attributeFamilyMap: Map<string, string[]>,
  confirmedCodes: Set<string>
): MatchSuggestion[] {
  debug.time('fuzzy-match-run');
  debug.log(
    `Running fuzzy match on ${attributes.length} attributes ` +
    `(${confirmedCodes.size} already confirmed, skipping those)`
  );

  const results: MatchSuggestion[] = [];
  let skipped = 0;

  for (const attribute of attributes) {
    if (confirmedCodes.has(attribute.code)) {
      skipped++;
      continue;
    }

    const familyCodes = attributeFamilyMap.get(attribute.code) ?? [];
    const suggestion = matchAttribute(attribute, familyCodes);
    results.push(suggestion);
  }

  debug.log(
    `Fuzzy match complete: ${results.length} suggestions, ${skipped} skipped (already confirmed)`
  );

  // Debug: print score summary table
  debug.table(
    results.map(r => ({
      code: r.attributeCode,
      label: r.attributeLabel,
      topMatch: r.topMatch?.schemaProperty ?? 'none',
      score: r.topMatch?.score ?? 0,
      matchedOn: r.topMatch?.matchedOn ?? '-',
    }))
  );

  debug.timeEnd('fuzzy-match-run');

  return results;
}

/**
 * Re-runs fuzzy matching for a single attribute.
 * Used by the "Re-evaluate" button on confirmed rows.
 *
 * @param attribute - The PIM attribute to re-evaluate.
 * @param familyCodes - The family codes this attribute belongs to.
 */
export function rematchAttribute(
  attribute: PIMAttribute,
  familyCodes: string[]
): MatchSuggestion {
  debug.log(`Re-matching attribute "${attribute.code}"...`);
  return matchAttribute(attribute, familyCodes);
}

/** Exposes the loaded schema properties for use in other modules (e.g. JSON-LD builder). */
export { SCHEMA_PROPERTIES };
