import { CONSTANTS } from "../constants";

export const OPENROUTER_API_BASE_URL = "https://openrouter.ai/api/v1";
export const OPENROUTER_APP_URL = "https://github.com/MemelyPepeartly/handy-dandy-conjur";
export const OPENROUTER_APP_CATEGORIES = "game,image-gen";

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
};

function nestedErrorRecord(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) {
    return null;
  }

  return isRecord(payload.error) ? payload.error : payload;
}

export function extractOpenRouterErrorMessage(payload: unknown): string | null {
  if (typeof payload === "string") {
    const trimmed = payload.trim();
    return trimmed || null;
  }

  const error = nestedErrorRecord(payload);
  const message = error?.message;
  return typeof message === "string" && message.trim() ? message.trim() : null;
}

function extractOpenRouterErrorCode(payload: unknown): string | undefined {
  const error = nestedErrorRecord(payload);
  const metadata = isRecord(error?.metadata) ? error.metadata : null;
  const candidates = [
    metadata?.error_type,
    metadata?.provider_code,
    error?.code,
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return String(Math.trunc(candidate));
    }
  }

  return undefined;
}

function extractOpenRouterStatus(response: Response, payload: unknown): number {
  if (!response.ok) {
    return response.status;
  }

  const error = nestedErrorRecord(payload);
  return typeof error?.code === "number" && Number.isFinite(error.code)
    ? Math.trunc(error.code)
    : response.status;
}

function responseContainsError(payload: unknown): boolean {
  return isRecord(payload) && isRecord(payload.error);
}

function parseRetryAfterSeconds(response: Response): number | null {
  const raw = response.headers.get("retry-after")?.trim();
  if (!raw) {
    return null;
  }

  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return seconds;
  }

  const retryAt = Date.parse(raw);
  if (!Number.isFinite(retryAt)) {
    return null;
  }

  const remaining = (retryAt - Date.now()) / 1000;
  return remaining > 0 ? remaining : null;
}

async function readResponsePayload(response: Response): Promise<unknown> {
  const raw = await response.text();
  if (!raw.trim()) {
    return null;
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function createAbortError(): Error {
  const error = new Error("OpenRouter request was aborted.");
  error.name = "AbortError";
  return error;
}

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }

    let timeoutId: ReturnType<typeof globalThis.setTimeout> | undefined;
    const cleanup = (): void => {
      if (timeoutId !== undefined) {
        globalThis.clearTimeout(timeoutId);
      }
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = (): void => {
      cleanup();
      reject(createAbortError());
    };

    timeoutId = globalThis.setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class OpenRouterApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly requestID?: string;
  readonly error: unknown;
  readonly retryAfterSeconds?: number;

  constructor(response: Response, payload: unknown) {
    const status = extractOpenRouterStatus(response, payload);
    const detail = extractOpenRouterErrorMessage(payload);
    super(detail ?? "OpenRouter request failed (" + status + " " + response.statusText + ").");
    this.name = "OpenRouterApiError";
    this.status = status;
    this.code = extractOpenRouterErrorCode(payload);
    this.requestID =
      response.headers.get("x-request-id") ??
      response.headers.get("x-openrouter-request-id") ??
      undefined;
    this.error = payload;
    this.retryAfterSeconds = parseRetryAfterSeconds(response) ?? undefined;
  }
}

export function createOpenRouterAttributionHeaders(): Record<string, string> {
  return {
    "HTTP-Referer": OPENROUTER_APP_URL,
    "X-OpenRouter-Title": CONSTANTS.MODULE_NAME,
    "X-OpenRouter-Categories": OPENROUTER_APP_CATEGORIES,
  };
}

interface OpenRouterFetchOptions {
  apiKey?: string;
  method?: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  retryRateLimits?: boolean;
}

export async function fetchOpenRouterJson<T>(
  url: string,
  options: OpenRouterFetchOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    ...createOpenRouterAttributionHeaders(),
    Accept: "application/json",
  };
  const apiKey = options.apiKey?.trim();
  if (apiKey) {
    headers.Authorization = "Bearer " + apiKey;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const retryRateLimits = options.retryRateLimits ?? true;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetch(url, {
      method: options.method ?? (options.body === undefined ? "GET" : "POST"),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
    const payload = await readResponsePayload(response);

    if (response.ok && !responseContainsError(payload)) {
      return payload as T;
    }

    const error = new OpenRouterApiError(response, payload);
    const shouldRetry =
      retryRateLimits &&
      attempt === 0 &&
      (error.status === 429 || error.status === 503) &&
      typeof error.retryAfterSeconds === "number";
    if (!shouldRetry) {
      throw error;
    }

    await wait(Math.ceil(error.retryAfterSeconds * 1000), options.signal);
  }

  throw new Error("OpenRouter request exhausted its retry budget.");
}
