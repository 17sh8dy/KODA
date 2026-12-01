/**
 * ISOLATED EXPERIMENTAL BASELINE (ADR 0001): a classical statistical classifier, trained on the
 * train split only, used purely for comparison. Nothing in packages/ may import this file.
 *
 * Multinomial naive Bayes over word unigrams and character trigrams, Laplace smoothing.
 * Deterministic: training and prediction involve no randomness.
 */
export interface NaiveBayesModel {
  readonly labels: readonly string[];
  predict(text: string): { label: string; posterior: number; margin: number };
}

export function features(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const out = words.map((w) => `w:${w}`);
  for (const w of words) {
    const padded = `^${w}$`;
    for (let i = 0; i + 3 <= padded.length; i++) out.push(`c:${padded.slice(i, i + 3)}`);
  }
  return out;
}

export function trainNaiveBayes(examples: readonly { text: string; label: string }[], alpha = 1): NaiveBayesModel {
  const labels = [...new Set(examples.map((e) => e.label))].sort();
  const docCounts = new Map<string, number>();
  const featureCounts = new Map<string, Map<string, number>>();
  const totals = new Map<string, number>();
  const vocabulary = new Set<string>();
  for (const { text, label } of examples) {
    docCounts.set(label, (docCounts.get(label) ?? 0) + 1);
    const counts = featureCounts.get(label) ?? new Map<string, number>();
    featureCounts.set(label, counts);
    for (const f of features(text)) {
      counts.set(f, (counts.get(f) ?? 0) + 1);
      totals.set(label, (totals.get(label) ?? 0) + 1);
      vocabulary.add(f);
    }
  }
  const v = vocabulary.size;
  const n = examples.length;
  return {
    labels,
    predict(text) {
      const fs = features(text);
      const logs = labels.map((label) => {
        const counts = featureCounts.get(label)!;
        const total = totals.get(label) ?? 0;
        let lp = Math.log((docCounts.get(label) ?? 0) / n);
        for (const f of fs) lp += Math.log(((counts.get(f) ?? 0) + alpha) / (total + alpha * v));
        return lp;
      });
      const max = Math.max(...logs);
      const exps = logs.map((l) => Math.exp(l - max));
      const sum = exps.reduce((a, b) => a + b, 0);
      const posteriors = exps.map((e) => e / sum);
      const order = posteriors.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
      const [top, second] = order;
      return { label: labels[top![1]]!, posterior: top![0], margin: top![0] - (second?.[0] ?? 0) };
    },
  };
}
