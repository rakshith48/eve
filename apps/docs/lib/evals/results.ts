import rawResults from "./benchmark-results.json";

export type BenchmarkTreatment = "baseline" | "guided";
export type BenchmarkCellStatus = "current" | "missing" | "stale";

export interface BenchmarkExperiment {
  id: string;
  groupId: string;
  model: string;
  modelDisplayName: string;
  harness: string;
  treatment: BenchmarkTreatment;
}

export interface BenchmarkResult {
  experimentId: string;
  caseId: string;
  status: BenchmarkCellStatus;
  passedRuns?: number;
  validRuns?: number;
  meanDurationMs?: number;
  measuredAt?: string;
}

export interface PublishedBenchmarkResults {
  schemaVersion: 1;
  generatedAt: string | null;
  suite: {
    eveRevision: string | null;
    caseFingerprint: string | null;
    caseCount: number;
    runsPerCell: number;
  };
  experiments: BenchmarkExperiment[];
  results: BenchmarkResult[];
}

export interface BenchmarkCaseRow {
  caseId: string;
  averageDurationMs: number | null;
  baselineSuccessRate: number | null;
  guidedSuccessRate: number | null;
}

export interface BenchmarkRow {
  groupId: string;
  modelDisplayName: string;
  harness: string;
  averageDurationMs: number | null;
  baselineSuccessRate: number | null;
  guidedSuccessRate: number | null;
  delta: number | null;
  cases: BenchmarkCaseRow[];
}

export const benchmarkResults = rawResults as PublishedBenchmarkResults;

export function benchmarkRows(data: PublishedBenchmarkResults): BenchmarkRow[] {
  const groups = Map.groupBy(data.experiments, (experiment) => experiment.groupId);
  return [...groups.entries()].map(([groupId, experiments]) => {
    const baseline = experiments.find((experiment) => experiment.treatment === "baseline");
    const guided = experiments.find((experiment) => experiment.treatment === "guided");
    const groupResults = data.results.filter(
      (result) => baseline?.id === result.experimentId || guided?.id === result.experimentId,
    );
    const currentResults = groupResults.filter(
      (result) =>
        result.status === "current" &&
        result.validRuns !== undefined &&
        result.meanDurationMs !== undefined,
    );
    const baselineSuccessRate = baseline ? successRate(currentResults, baseline.id) : null;
    const guidedSuccessRate = guided ? successRate(currentResults, guided.id) : null;
    const averageDurationMs = weightedAverageDuration(currentResults);
    const experiment = baseline ?? guided;
    if (!experiment) throw new Error(`Benchmark group ${groupId} has no experiments.`);

    const caseIds = [...new Set(groupResults.map((result) => result.caseId))].sort();
    return {
      groupId,
      modelDisplayName: experiment.modelDisplayName,
      harness: experiment.harness,
      averageDurationMs,
      baselineSuccessRate,
      guidedSuccessRate,
      delta:
        baselineSuccessRate === null || guidedSuccessRate === null
          ? null
          : guidedSuccessRate - baselineSuccessRate,
      cases: caseIds.map((caseId) => {
        const caseResults = currentResults.filter((result) => result.caseId === caseId);
        return {
          caseId,
          averageDurationMs: weightedAverageDuration(caseResults),
          baselineSuccessRate: baseline ? successRate(caseResults, baseline.id) : null,
          guidedSuccessRate: guided ? successRate(caseResults, guided.id) : null,
        };
      }),
    };
  });
}

function successRate(results: BenchmarkResult[], experimentId: string): number | null {
  const cells = results.filter((result) => result.experimentId === experimentId);
  const validRuns = cells.reduce((total, result) => total + (result.validRuns ?? 0), 0);
  if (validRuns === 0) return null;
  const passedRuns = cells.reduce((total, result) => total + (result.passedRuns ?? 0), 0);
  return (passedRuns / validRuns) * 100;
}

function weightedAverageDuration(results: BenchmarkResult[]): number | null {
  const validRuns = results.reduce((total, result) => total + (result.validRuns ?? 0), 0);
  if (validRuns === 0) return null;
  const duration = results.reduce(
    (total, result) => total + (result.meanDurationMs ?? 0) * (result.validRuns ?? 0),
    0,
  );
  return duration / validRuns;
}
