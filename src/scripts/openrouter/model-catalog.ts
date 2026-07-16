import { CONSTANTS } from "../constants";
import { DEFAULT_OPENROUTER_IMAGE_MODEL, DEFAULT_OPENROUTER_MODEL } from "./models";
import {
  fetchOpenRouterJson,
  OPENROUTER_API_BASE_URL,
} from "./api";

const OPENROUTER_MODELS_ENDPOINT = OPENROUTER_API_BASE_URL + "/models?output_modalities=text";
const OPENROUTER_USER_MODELS_ENDPOINT = OPENROUTER_API_BASE_URL + "/models/user?output_modalities=text";
const OPENROUTER_IMAGE_MODELS_ENDPOINT = OPENROUTER_API_BASE_URL + "/images/models";
const OPENROUTER_MODELS_TIMEOUT_MS = 7000;

const OPENROUTER_STRUCTURED_OUTPUT_PARAMETERS = [
  "structured_outputs",
  "response_format",
 ] as const;

const OPENROUTER_TOOL_SUPPORT_PARAMETERS = [
  "tools",
  "tool_choice",
] as const;

interface OpenRouterModelRecord {
  id?: unknown;
  name?: unknown;
  context_length?: unknown;
  architecture?: {
    input_modalities?: unknown;
    output_modalities?: unknown;
  };
  supported_parameters?: unknown;
  supports_streaming?: unknown;
}

interface OpenRouterModelsResponse {
  data?: unknown;
}

interface ModelChoiceEntry {
  id: string;
  label: string;
}

type CatalogSource = "network" | "partial" | "fallback";
type ModelCatalogKind = "text" | "image";

export interface OpenRouterModelCapabilities {
  id: string;
  label: string;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  imageSupportedParameters: string[];
  contextLength?: number;
  supportsStructuredOutputs: boolean;
  supportsToolCalling: boolean;
  supportsTextGeneration: boolean;
  supportsImageGeneration: boolean;
  supportsImageStreaming: boolean;
}

export interface OpenRouterModelChoiceCatalog {
  textChoices: Record<string, string>;
  imageChoices: Record<string, string>;
  capabilitiesById: Record<string, OpenRouterModelCapabilities>;
  source: CatalogSource;
  loadedAt: number;
}

let cachedCatalog: OpenRouterModelChoiceCatalog | null = null;

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function asSupportedParameterNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    return asStringArray(value);
  }

  if (!value || typeof value !== "object") {
    return [];
  }

  return Object.keys(value)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

function toModelChoiceEntry(model: OpenRouterModelRecord): ModelChoiceEntry | null {
  const id = typeof model.id === "string" ? model.id.trim() : "";
  if (!id) {
    return null;
  }

  const name = typeof model.name === "string" ? model.name.trim() : "";
  const label = name && name !== id ? `${name} (${id})` : id;
  return { id, label };
}

function sortChoicesByLabel(entries: ModelChoiceEntry[]): ModelChoiceEntry[] {
  return [...entries].sort((left, right) => left.label.localeCompare(right.label));
}

function toChoiceRecord(entries: ModelChoiceEntry[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of entries) {
    result[entry.id] = entry.label;
  }
  return result;
}

function ensureChoice(choices: Record<string, string>, modelId: string, label: string): void {
  const trimmed = modelId.trim();
  if (!trimmed) {
    return;
  }

  if (!choices[trimmed]) {
    choices[trimmed] = label;
  }
}

function hasAnyParameter(
  parameters: readonly string[],
  expected: readonly string[],
): boolean {
  return expected.some((value) => parameters.includes(value));
}

function getCurrentConfiguredModel(settingKey: "OpenRouterModel" | "OpenRouterImageModel"): string | null {
  try {
    const value = game.settings?.get(CONSTANTS.MODULE_ID as never, settingKey as never) as unknown;
    if (typeof value !== "string") {
      return null;
    }
    const trimmed = value.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

function toCapabilities(
  record: OpenRouterModelRecord,
  kind: ModelCatalogKind,
): OpenRouterModelCapabilities | null {
  const entry = toModelChoiceEntry(record);
  if (!entry) {
    return null;
  }

  const inputModalities = asStringArray(record.architecture?.input_modalities)
    .map((value) => value.toLowerCase());
  const outputModalities = asStringArray(record.architecture?.output_modalities)
    .map((value) => value.toLowerCase());
  const supportedParameters = asSupportedParameterNames(record.supported_parameters)
    .map((value) => value.toLowerCase());

  const supportsTextOutput = outputModalities.includes("text");
  const supportsImageOutput = outputModalities.includes("image");
  const supportsStructuredOutputs = hasAnyParameter(supportedParameters, OPENROUTER_STRUCTURED_OUTPUT_PARAMETERS);
  const supportsToolCalling = hasAnyParameter(supportedParameters, OPENROUTER_TOOL_SUPPORT_PARAMETERS);
  const supportsTextGeneration =
    supportsTextOutput &&
    (supportsStructuredOutputs || supportsToolCalling);
  const supportsImageGeneration = supportsImageOutput && inputModalities.includes("text");

  const contextLength = typeof record.context_length === "number" && Number.isFinite(record.context_length)
    ? Math.trunc(record.context_length)
    : undefined;

  return {
    id: entry.id,
    label: entry.label,
    inputModalities,
    outputModalities,
    supportedParameters,
    imageSupportedParameters: kind === "image" ? supportedParameters : [],
    contextLength,
    supportsStructuredOutputs,
    supportsToolCalling,
    supportsTextGeneration,
    supportsImageGeneration,
    supportsImageStreaming: kind === "image" && record.supports_streaming === true,
  };
}

function mergeStringLists(...lists: readonly string[][]): string[] {
  return [...new Set(lists.flat())];
}

function mergeCapabilities(
  capabilities: readonly OpenRouterModelCapabilities[],
): OpenRouterModelCapabilities[] {
  const merged = new Map<string, OpenRouterModelCapabilities>();

  for (const entry of capabilities) {
    const existing = merged.get(entry.id);
    if (!existing) {
      merged.set(entry.id, { ...entry });
      continue;
    }

    merged.set(entry.id, {
      id: entry.id,
      label: existing.label || entry.label,
      inputModalities: mergeStringLists(existing.inputModalities, entry.inputModalities),
      outputModalities: mergeStringLists(existing.outputModalities, entry.outputModalities),
      supportedParameters: mergeStringLists(existing.supportedParameters, entry.supportedParameters),
      imageSupportedParameters: mergeStringLists(
        existing.imageSupportedParameters,
        entry.imageSupportedParameters,
      ),
      contextLength: existing.contextLength ?? entry.contextLength,
      supportsStructuredOutputs:
        existing.supportsStructuredOutputs || entry.supportsStructuredOutputs,
      supportsToolCalling: existing.supportsToolCalling || entry.supportsToolCalling,
      supportsTextGeneration: existing.supportsTextGeneration || entry.supportsTextGeneration,
      supportsImageGeneration: existing.supportsImageGeneration || entry.supportsImageGeneration,
      supportsImageStreaming: existing.supportsImageStreaming || entry.supportsImageStreaming,
    });
  }

  return [...merged.values()];
}

function buildCatalogFromCapabilities(
  capabilities: readonly OpenRouterModelCapabilities[],
  source: CatalogSource,
): OpenRouterModelChoiceCatalog {
  const mergedCapabilities = mergeCapabilities(capabilities);
  const textEntries = mergedCapabilities
    .filter((entry) => entry.supportsTextGeneration)
    .map((entry) => ({ id: entry.id, label: entry.label }));
  const imageEntries = mergedCapabilities
    .filter((entry) => entry.supportsImageGeneration)
    .map((entry) => ({ id: entry.id, label: entry.label }));

  const textChoices = toChoiceRecord(sortChoicesByLabel(textEntries));
  const imageChoices = toChoiceRecord(sortChoicesByLabel(imageEntries));
  const capabilitiesById: Record<string, OpenRouterModelCapabilities> = {};
  for (const entry of mergedCapabilities) {
    capabilitiesById[entry.id] = entry;
  }

  ensureChoice(
    textChoices,
    DEFAULT_OPENROUTER_MODEL,
    "OpenAI GPT Mini Latest (" + DEFAULT_OPENROUTER_MODEL + ")",
  );
  ensureChoice(imageChoices, DEFAULT_OPENROUTER_IMAGE_MODEL, `OpenAI: GPT-5 Image Mini (${DEFAULT_OPENROUTER_IMAGE_MODEL})`);

  ensureChoice(textChoices, "openrouter/auto", "Auto Router (openrouter/auto)");

  const configuredText = getCurrentConfiguredModel("OpenRouterModel");
  const configuredImage = getCurrentConfiguredModel("OpenRouterImageModel");
  if (configuredText) {
    ensureChoice(textChoices, configuredText, `${configuredText} (currently configured)`);
  }
  if (configuredImage) {
    ensureChoice(imageChoices, configuredImage, `${configuredImage} (currently configured)`);
  }

  return {
    textChoices,
    imageChoices,
    capabilitiesById,
    source,
    loadedAt: Date.now(),
  };
}

function fallbackCatalog(): OpenRouterModelChoiceCatalog {
  const fallbackCapabilities: OpenRouterModelCapabilities[] = [
    {
      id: DEFAULT_OPENROUTER_MODEL,
      label: "OpenAI GPT Mini Latest (" + DEFAULT_OPENROUTER_MODEL + ")",
      inputModalities: ["text"],
      outputModalities: ["text"],
      supportedParameters: ["structured_outputs", "tools", "tool_choice", "response_format", "seed"],
      imageSupportedParameters: [],
      supportsStructuredOutputs: true,
      supportsToolCalling: true,
      supportsTextGeneration: true,
      supportsImageGeneration: false,
      supportsImageStreaming: false,
    },
    {
      id: "openrouter/auto",
      label: "Auto Router (openrouter/auto)",
      inputModalities: ["text", "image"],
      outputModalities: ["text"],
      supportedParameters: [
        "structured_outputs",
        "tools",
        "tool_choice",
        "response_format",
        "seed",
        "temperature",
        "top_p",
      ],
      imageSupportedParameters: [],
      supportsStructuredOutputs: true,
      supportsToolCalling: true,
      supportsTextGeneration: true,
      supportsImageGeneration: false,
      supportsImageStreaming: false,
    },
    {
      id: DEFAULT_OPENROUTER_IMAGE_MODEL,
      label: `OpenAI: GPT-5 Image Mini (${DEFAULT_OPENROUTER_IMAGE_MODEL})`,
      inputModalities: ["text", "image"],
      outputModalities: ["image"],
      supportedParameters: ["quality", "background", "n", "input_references", "output_compression"],
      imageSupportedParameters: ["quality", "background", "n", "input_references", "output_compression"],
      supportsStructuredOutputs: false,
      supportsToolCalling: false,
      supportsTextGeneration: false,
      supportsImageGeneration: true,
      supportsImageStreaming: true,
    },
    {
      id: "openai/gpt-5-image",
      label: "OpenAI: GPT-5 Image (openai/gpt-5-image)",
      inputModalities: ["text", "image"],
      outputModalities: ["image"],
      supportedParameters: ["quality", "background", "n", "input_references", "output_compression"],
      imageSupportedParameters: ["quality", "background", "n", "input_references", "output_compression"],
      supportsStructuredOutputs: false,
      supportsToolCalling: false,
      supportsTextGeneration: false,
      supportsImageGeneration: true,
      supportsImageStreaming: true,
    },
  ];

  return buildCatalogFromCapabilities(fallbackCapabilities, "fallback");
}

function readApiKeyHeader(): string | null {
  try {
    const key = game.settings?.get(CONSTANTS.MODULE_ID as never, "OpenRouterApiKey" as never) as unknown;
    if (typeof key !== "string") {
      return null;
    }
    const trimmed = key.trim();
    return trimmed || null;
  } catch {
    return null;
  }
}

async function fetchOpenRouterModels(
  endpoints: readonly string[],
): Promise<OpenRouterModelRecord[]> {
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timeoutId = controller
    ? globalThis.setTimeout(() => controller.abort(), OPENROUTER_MODELS_TIMEOUT_MS)
    : null;

  try {
    const apiKey = readApiKeyHeader();
    let lastError: Error | null = null;
    for (const endpoint of endpoints) {
      try {
        const payload = await fetchOpenRouterJson<OpenRouterModelsResponse>(endpoint, {
          apiKey: apiKey ?? undefined,
          method: "GET",
          signal: controller?.signal,
        });
        return Array.isArray(payload.data)
          ? (payload.data as OpenRouterModelRecord[])
          : [];
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }

    throw lastError ?? new Error("Unable to load OpenRouter model catalog.");
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }
}

function applyFreshChoicesToSetting(settingKey: "OpenRouterModel" | "OpenRouterImageModel", choices: Record<string, string>): void {
  const settingId = `${CONSTANTS.MODULE_ID}.${settingKey}`;
  const settingRegistry = game.settings?.settings;
  if (!(settingRegistry instanceof Map)) {
    return;
  }

  const config = settingRegistry.get(settingId as never) as { choices?: Record<string, string> } | undefined;
  if (!config) {
    return;
  }

  config.choices = choices;
}

export function applyOpenRouterModelChoicesToSettings(catalog: OpenRouterModelChoiceCatalog): void {
  applyFreshChoicesToSetting("OpenRouterModel", catalog.textChoices);
  applyFreshChoicesToSetting("OpenRouterImageModel", catalog.imageChoices);
}

export function getCachedOpenRouterModelChoiceCatalog(): OpenRouterModelChoiceCatalog | null {
  return cachedCatalog;
}

export async function loadOpenRouterModelChoiceCatalog(
  options: { forceRefresh?: boolean } = {},
): Promise<OpenRouterModelChoiceCatalog> {
  if (!options.forceRefresh && cachedCatalog) {
    return cachedCatalog;
  }

  const fallback = fallbackCatalog();

  const textEndpoints = readApiKeyHeader()
    ? [OPENROUTER_USER_MODELS_ENDPOINT, OPENROUTER_MODELS_ENDPOINT]
    : [OPENROUTER_MODELS_ENDPOINT];
  const [textResult, imageResult] = await Promise.allSettled([
    fetchOpenRouterModels(textEndpoints),
    fetchOpenRouterModels([OPENROUTER_IMAGE_MODELS_ENDPOINT]),
  ]);

  const textModels = textResult.status === "fulfilled" ? textResult.value : [];
  const imageModels = imageResult.status === "fulfilled" ? imageResult.value : [];
  const textLoaded = textModels.length > 0;
  const imageLoaded = imageModels.length > 0;

  if (textResult.status === "rejected") {
    console.warn(
      CONSTANTS.MODULE_NAME + " | Failed to load OpenRouter text model catalog",
      textResult.reason,
    );
  }
  if (imageResult.status === "rejected") {
    console.warn(
      CONSTANTS.MODULE_NAME + " | Failed to load OpenRouter image model catalog",
      imageResult.reason,
    );
  }

  if (!textLoaded && !imageLoaded) {
    cachedCatalog = cachedCatalog ?? fallback;
    return cachedCatalog;
  }

  const capabilities: OpenRouterModelCapabilities[] = [
    ...textModels
      .map((entry) => toCapabilities(entry, "text"))
      .filter((entry): entry is OpenRouterModelCapabilities => Boolean(entry)),
    ...imageModels
      .map((entry) => toCapabilities(entry, "image"))
      .filter((entry): entry is OpenRouterModelCapabilities => Boolean(entry)),
  ];
  const fallbackCapabilities = Object.values(fallback.capabilitiesById);
  if (!textLoaded) {
    capabilities.push(...fallbackCapabilities.filter((entry) => entry.supportsTextGeneration));
  }
  if (!imageLoaded) {
    capabilities.push(...fallbackCapabilities.filter((entry) => entry.supportsImageGeneration));
  }

  const source: CatalogSource = textLoaded && imageLoaded ? "network" : "partial";
  const catalog = buildCatalogFromCapabilities(capabilities, source);
  cachedCatalog = catalog;
  return catalog;
}

export async function refreshOpenRouterModelChoiceCatalog(): Promise<OpenRouterModelChoiceCatalog> {
  const catalog = await loadOpenRouterModelChoiceCatalog({ forceRefresh: true });
  applyOpenRouterModelChoicesToSettings(catalog);
  return catalog;
}
