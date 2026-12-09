/**
 * Hazırlık skoru (SPEC §5.13): Σ(ağırlık × min(1, mevcut/hedef)) / Σ ağırlık.
 * Ağırlıklar `params.score.weights` (Kritik 3, Önemli 2, İyi olur 1, Doktora sor 0 → hariç).
 * Ayrıca yalnızca Kritik kalemler için ayrı oran. Hiç kalem yoksa 1.
 */
import type { Params } from "./params";
import { fixFloat } from "./round";
import type { ScoreResult, StockLine } from "./types";

export function computeScore(lines: StockLine[], params: Params): ScoreResult {
  const weights = params.score.weights;
  let sum = 0;
  let weightSum = 0;
  let criticalSum = 0;
  let criticalWeightSum = 0;
  for (const line of lines) {
    const w = weights[line.target.priority] ?? 0;
    if (!(w > 0)) continue;
    const ratio = Math.min(1, Math.max(0, line.ratio));
    sum += w * ratio;
    weightSum += w;
    if (line.target.priority === "kritik") {
      criticalSum += w * ratio;
      criticalWeightSum += w;
    }
  }
  return {
    score: weightSum > 0 ? fixFloat(sum / weightSum) : 1,
    criticalScore: criticalWeightSum > 0 ? fixFloat(criticalSum / criticalWeightSum) : 1,
  };
}
