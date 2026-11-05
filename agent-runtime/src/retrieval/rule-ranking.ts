export const RULE_CANDIDATE_LIMIT = 20;
export const RULE_RESULT_LIMIT = 5;
type Document = { id: string; title: string; content: string };

// Chinese bigrams preserve phrases without a segmentation service; Latin words remain intact.
export function ruleTerms(text: string): string[] {
  return (text.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu) ?? []).flatMap(part => {
    if (!/\p{Script=Han}/u.test(part) || part.length === 1) return [part];
    return Array.from({ length: part.length - 1 }, (_, index) => part.slice(index, index + 2));
  });
}

export function rankRulesLexically(query: string, documents: Document[]): string[] {
  if (!documents.length) return [];
  const terms = [...new Set(ruleTerms(query))];
  const corpus = documents.map(document => {
    const tokens = ruleTerms(document.title + '\n' + document.content);
    const counts = new Map<string, number>();
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    return { id: document.id, length: tokens.length, counts };
  });
  const averageLength = corpus.reduce((sum, document) => sum + document.length, 0) / corpus.length;
  if (!averageLength) return [];
  const frequency = new Map(terms.map(term => [term, corpus.filter(document => document.counts.has(term)).length]));
  return corpus.map(document => {
    let score = 0;
    for (const term of terms) {
      const count = document.counts.get(term) ?? 0;
      if (!count) continue;
      const df = frequency.get(term)!;
      const idf = Math.log(1 + (corpus.length - df + 0.5) / (df + 0.5));
      score += idf * count * 2.2 / (count + 1.2 * (0.25 + 0.75 * document.length / averageLength));
    }
    return { id: document.id, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, RULE_CANDIDATE_LIMIT).map(item => item.id);
}

/** Reciprocal rank fusion combines rankings, not raw scores or model confidence. */
export function fuseRuleRanks(rankings: string[][]): string[] {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    if (new Set(ranking).size !== ranking.length) throw new Error('Duplicate ranking identity');
    ranking.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (60 + index + 1)));
  }
  return [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, RULE_CANDIDATE_LIMIT).map(([id]) => id);
}

/** Offline metrics require human-labelled relevant IDs; similarity is not recall. */
export function evaluateRuleRanking(ranked: string[], relevant: string[], k: number) {
  if (!Number.isInteger(k) || k < 1 || new Set(ranked).size !== ranked.length || new Set(relevant).size !== relevant.length)
    throw new Error('Invalid retrieval evaluation');
  const expected = new Set(relevant);
  const top = ranked.slice(0, k);
  const hits = top.filter(id => expected.has(id)).length;
  const first = top.findIndex(id => expected.has(id));
  const dcg = top.reduce((sum, id, index) => sum + (expected.has(id) ? 1 / Math.log2(index + 2) : 0), 0);
  const ideal = Array.from({ length: Math.min(k, expected.size) }, (_, index) => 1 / Math.log2(index + 2))
    .reduce((sum, value) => sum + value, 0);
  return { recallAtK: expected.size ? hits / expected.size : null, reciprocalRank: first < 0 ? 0 : 1 / (first + 1),
    ndcgAtK: ideal ? dcg / ideal : null, correctEmpty: expected.size ? null : top.length === 0 };
}
