export const authoringTreatments = ["baseline", "guided"] as const;

export type AuthoringTreatment = (typeof authoringTreatments)[number];

export interface AuthoringBenchmarkModel {
  readonly id: string;
  readonly model: string;
  readonly displayName: string;
  readonly harness: "Claude Code";
}

export const publishedBenchmarkModels = [
  {
    id: "claude-sonnet-4-6",
    model: "claude-sonnet-4-6",
    displayName: "Claude Sonnet 4.6",
    harness: "Claude Code",
  },
  {
    id: "kimi-k3",
    model: "moonshotai/kimi-k3",
    displayName: "Kimi K3",
    harness: "Claude Code",
  },
  {
    id: "claude-fable-5",
    model: "anthropic/claude-fable-5",
    displayName: "Claude Fable 5",
    harness: "Claude Code",
  },
  {
    id: "grok-4-6",
    model: "xai/grok-4.6",
    displayName: "Grok 4.6",
    harness: "Claude Code",
  },
  {
    id: "gpt-5-6-sol",
    model: "openai/gpt-5.6-sol",
    displayName: "GPT-5.6 Sol",
    harness: "Claude Code",
  },
  {
    id: "claude-sonnet-5",
    model: "anthropic/claude-sonnet-5",
    displayName: "Claude Sonnet 5",
    harness: "Claude Code",
  },
  {
    id: "glm-5-1",
    model: "zai/glm-5.1",
    displayName: "GLM-5.1",
    harness: "Claude Code",
  },
  {
    id: "claude-opus-5",
    model: "anthropic/claude-opus-5",
    displayName: "Claude Opus 5",
    harness: "Claude Code",
  },
  {
    id: "gemini-3-1-pro-preview",
    model: "google/gemini-3.1-pro-preview",
    displayName: "Gemini 3.1 Pro Preview",
    harness: "Claude Code",
  },
] as const satisfies ReadonlyArray<AuthoringBenchmarkModel>;

export const publishedBenchmark = {
  runs: 3,
} as const;

export function publishedExperimentId(
  benchmark: Pick<AuthoringBenchmarkModel, "id">,
  treatment: AuthoringTreatment,
): string {
  return `${benchmark.id}-claude-code--${treatment}`;
}

export function parseAuthoringTreatment(value: string): AuthoringTreatment {
  if (authoringTreatments.includes(value as AuthoringTreatment)) {
    return value as AuthoringTreatment;
  }
  throw new Error(
    `Unknown treatment ${JSON.stringify(value)}. Expected one of: ${authoringTreatments.join(", ")}.`,
  );
}

export function findPublishedBenchmarkModel(value: string): AuthoringBenchmarkModel {
  const benchmark = publishedBenchmarkModels.find(
    (candidate) => candidate.id === value || candidate.model === value,
  );
  if (benchmark !== undefined) return benchmark;
  throw new Error(
    `Unknown model ${JSON.stringify(value)}. Expected one of: ${publishedBenchmarkModels.map((candidate) => candidate.id).join(", ")}.`,
  );
}
